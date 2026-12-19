import { and, eq, sql } from "drizzle-orm";
import { agentsTable, fieldAgentsTable, usersTable } from "@workspace/db";
import { db } from "@workspace/db";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function syncTechnicalFieldAgent(
  tx: Transaction,
  agent: Pick<typeof agentsTable.$inferSelect, "id" | "name" | "email" | "department">,
) {
  if (agent.department !== "technical_support") return null;

  const [user] = await tx.select({
    id: usersTable.id,
  }).from(usersTable)
    .where(and(
      sql`lower(${usersTable.email}) = ${agent.email.trim().toLowerCase()}`,
      eq(usersTable.role, "agent"),
      eq(usersTable.isArchived, false),
    ))
    .limit(1);

  const [fieldAgent] = await tx.select().from(fieldAgentsTable)
    .where(eq(fieldAgentsTable.agentId, agent.id))
    .for("update")
    .limit(1);

  const [existingUserLink] = user
    ? await tx.select().from(fieldAgentsTable)
      .where(eq(fieldAgentsTable.userId, user.id))
      .limit(1)
    : [];
  const linkedLegacyFieldAgent = !fieldAgent && existingUserLink?.agentId == null
    ? existingUserLink
    : null;
  const existing = fieldAgent ?? linkedLegacyFieldAgent;
  const userId = user && (!existingUserLink || existingUserLink.id === existing?.id)
    ? user.id
    : null;

  if (existing) {
    const [updated] = await tx.update(fieldAgentsTable)
      .set({ agentId: agent.id, name: agent.name, userId, updatedAt: new Date() })
      .where(eq(fieldAgentsTable.id, existing.id))
      .returning();
    return updated;
  }

  const [created] = await tx.insert(fieldAgentsTable).values({
    agentId: agent.id,
    name: agent.name,
    userId,
  }).returning();
  return created;
}
