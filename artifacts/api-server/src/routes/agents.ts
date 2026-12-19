import { Router } from "express";
import { db } from "@workspace/db";
import { agentPushTokensTable, agentsTable, ticketsTable } from "@workspace/db";
import { eq, count, sql } from "drizzle-orm";
import { CreateAgentBody, UpdateAgentBody, UpdateAgentParams, GetAgentParams } from "@workspace/api-zod";
import { z } from "zod";
import { departmentValues } from "../lib/ticket-job-cards";
import { syncTechnicalFieldAgent } from "../lib/agent-field-agents";

const router = Router();
const pushTokenSchema = z.object({
  token: z.string().regex(/^(Exponent|Expo)PushToken\[[^\]]+\]$/, "Invalid Expo push token"),
});

router.post("/push-token", async (req, res) => {
  const parsed = pushTokenSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "A valid Expo push token is required." });
  }

  const email = req.user?.email?.trim().toLowerCase();
  if (!email) return res.status(401).json({ error: "Authentication required." });

  const [agent] = await db
    .select({ id: agentsTable.id })
    .from(agentsTable)
    .where(sql`lower(${agentsTable.email}) = ${email}`)
    .limit(1);
  if (!agent) return res.status(404).json({ error: "No agent profile is linked to this account." });

  await db
    .insert(agentPushTokensTable)
    .values({ agentId: agent.id, token: parsed.data.token })
    .onConflictDoUpdate({
      target: agentPushTokensTable.token,
      set: { agentId: agent.id, updatedAt: new Date() },
    });

  return res.status(204).send();
});

router.delete("/push-token", async (req, res) => {
  const parsed = pushTokenSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "A valid Expo push token is required." });
  }

  const email = req.user?.email?.trim().toLowerCase();
  if (!email) return res.status(401).json({ error: "Authentication required." });

  const [agent] = await db
    .select({ id: agentsTable.id })
    .from(agentsTable)
    .where(sql`lower(${agentsTable.email}) = ${email}`)
    .limit(1);
  if (!agent) return res.status(404).json({ error: "No agent profile is linked to this account." });

  await db
    .delete(agentPushTokensTable)
    .where(sql`${agentPushTokensTable.agentId} = ${agent.id} AND ${agentPushTokensTable.token} = ${parsed.data.token}`);

  return res.status(204).send();
});

router.get("/manage", async (req, res) => {
  if (req.user?.role !== "admin") return res.status(403).json({ error: "Administrator access required." });
  const includeArchived = req.query.includeArchived === "true";
  const agents = await db.select().from(agentsTable)
    .where(includeArchived ? undefined : eq(agentsTable.isArchived, false))
    .orderBy(agentsTable.name);
  const openCounts = await db
    .select({ assigneeId: ticketsTable.assigneeId, cnt: count() })
    .from(ticketsTable)
    .where(eq(ticketsTable.status, "open"))
    .groupBy(ticketsTable.assigneeId);
  const countMap = new Map(openCounts.map((row) => [row.assigneeId, Number(row.cnt)]));
  res.json(agents.map((agent) => ({
    id: agent.id,
    name: agent.name,
    email: agent.email,
    role: agent.role,
    department: agent.department,
    avatarUrl: agent.avatarUrl,
    isOnline: agent.isOnline,
    openTicketCount: countMap.get(agent.id) ?? 0,
    isSalesperson: agent.isSalesperson,
    isArchived: agent.isArchived,
    createdAt: agent.createdAt.toISOString(),
  })));
});

router.patch("/:id/salesperson", async (req, res) => {
  if (req.user?.role !== "admin") return res.status(403).json({ error: "Administrator access required." });
  const id = Number(req.params.id);
  const parsed = z.object({ isSalesperson: z.boolean() }).strict().safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) {
    return res.status(400).json({ error: "A valid agent and salesperson flag are required." });
  }
  const [agent] = await db.update(agentsTable)
    .set({ isSalesperson: parsed.data.isSalesperson })
    .where(eq(agentsTable.id, id))
    .returning({ id: agentsTable.id, isSalesperson: agentsTable.isSalesperson });
  if (!agent) return res.status(404).json({ error: "Agent not found." });
  res.json({ data: agent });
});

router.patch("/:id/archive", async (req, res) => {
  if (req.user?.role !== "admin") return res.status(403).json({ error: "Administrator access required." });
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "Invalid agent id." });
  const [agent] = await db.update(agentsTable).set({
    isArchived: true,
    archivedAt: new Date(),
    archivedByUserId: req.user.id,
  }).where(eq(agentsTable.id, id)).returning({ id: agentsTable.id });
  if (!agent) return res.status(404).json({ error: "Agent not found." });
  res.json({ data: agent });
});

router.patch("/:id/unarchive", async (req, res) => {
  if (req.user?.role !== "admin") return res.status(403).json({ error: "Administrator access required." });
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "Invalid agent id." });
  const [agent] = await db.update(agentsTable).set({
    isArchived: false,
    archivedAt: null,
    archivedByUserId: null,
  }).where(eq(agentsTable.id, id)).returning({ id: agentsTable.id });
  if (!agent) return res.status(404).json({ error: "Agent not found." });
  res.json({ data: agent });
});

router.get("/", async (req, res) => {
  const includeArchived = req.query.includeArchived === "true";
  if (includeArchived && req.user?.role !== "admin") {
    return res.status(403).json({ error: "Administrator access required." });
  }
  const agents = await db.select().from(agentsTable)
    .where(includeArchived ? undefined : eq(agentsTable.isArchived, false))
    .orderBy(agentsTable.name);
  const openCounts = await db
    .select({ assigneeId: ticketsTable.assigneeId, cnt: count() })
    .from(ticketsTable)
    .where(eq(ticketsTable.status, "open"))
    .groupBy(ticketsTable.assigneeId);
  const countMap = new Map(openCounts.map((r) => [r.assigneeId, Number(r.cnt)]));
  const result = agents.map((a) => ({
    id: a.id,
    name: a.name,
    email: a.email,
    role: a.role,
    department: a.department,
    avatarUrl: a.avatarUrl,
    isOnline: a.isOnline,
    openTicketCount: countMap.get(a.id) ?? 0,
    createdAt: a.createdAt.toISOString(),
  }));
  res.json(result);
});

router.post("/", async (req, res) => {
  const body = CreateAgentBody.parse(req.body);
  const agent = await db.transaction(async (tx) => {
    const [created] = await tx.insert(agentsTable).values(body).returning();
    if (created.department === "technical_support") {
      await syncTechnicalFieldAgent(tx, created);
    }
    return created;
  });
  res.status(201).json({
    ...agent,
    openTicketCount: 0,
    createdAt: agent.createdAt.toISOString(),
  });
});

router.patch("/:id/department", async (req, res) => {
  if (!["admin", "supervisor"].includes(req.user?.role ?? "")) {
    return res.status(403).json({ error: "Admin or Supervisor access required." });
  }
  const id = Number(req.params.id);
  const parsed = z.object({ department: z.enum(departmentValues) }).strict().safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) {
    return res.status(400).json({ error: "Select a valid department for this staff member." });
  }
  const agent = await db.transaction(async (tx) => {
    const [updated] = await tx.update(agentsTable)
      .set({ department: parsed.data.department, updatedAt: new Date() })
      .where(eq(agentsTable.id, id))
      .returning();
    if (updated?.department === "technical_support") {
      await syncTechnicalFieldAgent(tx, updated);
    }
    return updated;
  });
  if (!agent) return res.status(404).json({ error: "Agent not found." });
  res.json({ data: agent });
});

router.get("/:id", async (req, res) => {
  const { id } = GetAgentParams.parse({ id: Number(req.params.id) });
  const [agent] = await db.select().from(agentsTable).where(eq(agentsTable.id, id));
  if (!agent) return res.status(404).json({ error: "Agent not found" });
  const [openRow] = await db
    .select({ cnt: count() })
    .from(ticketsTable)
    .where(sql`${ticketsTable.assigneeId} = ${id} AND ${ticketsTable.status} = 'open'`);
  res.json({
    ...agent,
    openTicketCount: Number(openRow?.cnt ?? 0),
    createdAt: agent.createdAt.toISOString(),
  });
});

router.patch("/:id", async (req, res) => {
  const { id } = UpdateAgentParams.parse({ id: Number(req.params.id) });
  const body = UpdateAgentBody.parse(req.body);
  const agent = await db.transaction(async (tx) => {
    const [updated] = await tx.update(agentsTable).set(body).where(eq(agentsTable.id, id)).returning();
    if (updated?.department === "technical_support") {
      await syncTechnicalFieldAgent(tx, updated);
    }
    return updated;
  });
  if (!agent) return res.status(404).json({ error: "Agent not found" });
  res.json({ ...agent, createdAt: agent.createdAt.toISOString() });
});

router.delete("/:id", async (req, res) => {
  return res.status(405).json({ error: "Agents are archived instead of deleted." });
});

export default router;