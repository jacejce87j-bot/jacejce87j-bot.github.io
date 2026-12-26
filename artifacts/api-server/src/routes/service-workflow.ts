import { Router, type Request, type Response } from "express";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  contactsTable,
  db,
  fieldAgentStockTable,
  fieldAgentsTable,
  organizationSitesTable,
  organizationsTable,
  serviceJobCardEventsTable,
  serviceJobCardSignaturesTable,
  serviceJobCardsTable,
  serviceTicketEventsTable,
  serviceTicketWorkflowsTable,
  stockItemsTable,
  stockMovementsTable,
  ticketTemplatesTable,
  ticketStockUsageTable,
  ticketsTable,
  usersTable,
  agentsTable,
} from "@workspace/db";

const router = Router();
const managerRoles = new Set(["admin", "supervisor"]);
const serviceTypes = ["new_install", "repair", "removal", "additional_unit", "maintenance", "other"] as const;
const platforms = ["pilot", "cms", "pilot_cms"] as const;
const activeCardStatuses = ["awaiting_scheduling", "assigned", "in_progress", "completed", "signed_off"] as const;

function mapTemplateDataToTicketFields(
  templateData?: Array<{ key: string; label: string; value: string }>,
) {
  const fieldByKey: Record<string, string> = {
    fleetnum: "fleetNum",
    fleetno: "fleetNum",
    fleetnumber: "fleetNum",
    reg: "reg",
    regno: "reg",
    registration: "reg",
    vehicleregistration: "reg",
    numberplate: "reg",
    vin: "vin",
    vinnumber: "vin",
    engine: "engine",
    engineno: "engine",
    make: "make",
    vehiclemake: "make",
    model: "model",
    vehiclemodel: "model",
    colour: "colour",
    color: "colour",
    vehiclecolour: "colour",
    vehiclecolor: "colour",
    odo: "odo",
    odometer: "odo",
    deviceid: "deviceId",
    cameraid: "deviceId",
    devicetype: "deviceType",
    cameratype: "deviceType",
    devicecell: "deviceCellNo",
    devicecellno: "deviceCellNo",
    cameracell: "deviceCellNo",
    cameracellno: "deviceCellNo",
    cameracellnumber: "deviceCellNo",
    trackingimei: "trackingImei",
    trackerimei: "trackingImei",
    trackingtype: "trackingType",
    trackertype: "trackingType",
    trackingcellnum: "trackingCellNum",
    trackingcellno: "trackingCellNum",
    trackingcellnumber: "trackingCellNum",
    trackercell: "trackingCellNum",
    vesa: "vesaNum",
    vesanum: "vesaNum",
    hours: "hours",
    hrs: "hours",
  };
  const mapped: Record<string, string | null> = {};
  for (const field of templateData ?? []) {
    const key = String(field.key || field.label).trim().toLowerCase().replace(/[^a-z0-9]/g, "");
    const ticketField = fieldByKey[key];
    if (ticketField) mapped[ticketField] = field.value || null;
  }
  return mapped;
}

const serviceTicketSchema = z.object({
  organizationId: z.number().int().positive(),
  contactId: z.number().int().positive(),
  serviceType: z.enum(serviceTypes),
  priority: z.enum(["low", "medium", "high", "urgent"]),
  channel: z.enum(["phone", "email", "whatsapp", "field", "system"]),
  description: z.string().trim().min(1).max(20_000),
  siteId: z.number().int().positive().nullable().optional(),
  fleetNum: z.string().trim().max(120).nullable().optional(),
  reg: z.string().trim().max(120).nullable().optional(),
  deviceId: z.string().trim().max(160).nullable().optional(),
  deviceType: z.string().trim().max(160).nullable().optional(),
  deviceCell: z.string().trim().max(120).nullable().optional(),
  trackingImei: z.string().trim().max(160).nullable().optional(),
  trackingType: z.string().trim().max(160).nullable().optional(),
  trackingCellNum: z.string().trim().max(120).nullable().optional(),
  make: z.string().trim().max(120).nullable().optional(),
  model: z.string().trim().max(120).nullable().optional(),
  colour: z.string().trim().max(120).nullable().optional(),
  vin: z.string().trim().max(120).nullable().optional(),
  engine: z.string().trim().max(120).nullable().optional(),
  odo: z.string().trim().max(120).nullable().optional(),
  cameraChannels: z.string().trim().max(120).nullable().optional(),
});

const jobCardFieldsSchema = z.object({
  fleetNum: z.string().trim().max(120).nullable().optional(),
  reg: z.string().trim().max(120).nullable().optional(),
  deviceId: z.string().trim().min(1).max(160),
  deviceType: z.string().trim().min(1).max(160),
  deviceCell: z.string().trim().min(1).max(120),
  trackingImei: z.string().trim().max(160).nullable().optional(),
  trackingType: z.string().trim().max(160).nullable().optional(),
  trackingCellNum: z.string().trim().max(120).nullable().optional(),
  make: z.string().trim().min(1).max(120),
  model: z.string().trim().min(1).max(120),
  colour: z.string().trim().min(1).max(120),
  vesa: z.string().trim().max(120).nullable().optional(),
});

const createJobCardSchema = jobCardFieldsSchema.extend({
  fieldAgentId: z.number().int().positive(),
  scheduledAt: z.string().datetime(),
}).refine((value) => Boolean(value.reg?.trim() || value.fleetNum?.trim()), {
  path: ["reg"],
  message: "Reg / Fleet Number is required.",
});

const assignJobCardSchema = z.object({
  fieldAgentId: z.number().int().positive(),
  scheduledAt: z.string().datetime(),
});

const editJobCardSchema = z.object({
  fieldAgentId: z.number().int().positive().nullable().optional(),
  scheduledAt: z.string().datetime().nullable().optional(),
  fleetNum: z.string().trim().max(120).nullable().optional(),
  reg: z.string().trim().max(120).nullable().optional(),
  deviceId: z.string().trim().max(160).nullable().optional(),
  deviceType: z.string().trim().max(160).nullable().optional(),
  deviceCell: z.string().trim().max(120).nullable().optional(),
  trackingImei: z.string().trim().max(160).nullable().optional(),
  trackingType: z.string().trim().max(160).nullable().optional(),
  trackingCellNum: z.string().trim().max(120).nullable().optional(),
  make: z.string().trim().max(120).nullable().optional(),
  model: z.string().trim().max(120).nullable().optional(),
  colour: z.string().trim().max(120).nullable().optional(),
  vesa: z.string().trim().max(120).nullable().optional(),
  hours: z.string().trim().max(20).nullable().optional(),
  installNotes: z.string().trim().max(20_000).nullable().optional(),
  failureReason: z.string().trim().max(2_000).nullable().optional(),
  reworkReason: z.string().trim().max(2_000).nullable().optional(),
  ticketTemplateId: z.number().int().positive().nullable().optional(),
  templateData: z.array(z.object({
    key: z.string().trim().min(1).max(200),
    label: z.string().trim().min(1).max(200),
    value: z.string().max(20_000),
  })).max(200).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "Change at least one Job Card detail.");

const photoSchema = z.object({
  name: z.string().min(1).max(255),
  size: z.number().int().nonnegative(),
  contentType: z.string().min(1).max(120),
  objectPath: z.string().min(1).max(2048),
  previewObjectPath: z.string().max(2048).optional(),
  uploadedAt: z.string().datetime(),
});

const stockUseSchema = z.array(z.object({
  stockItemId: z.number().int().positive(),
  quantity: z.number().int().positive().max(100_000),
})).max(100);

const completeJobCardSchema = z.object({
  hours: z.number().finite().positive().max(100),
  installNotes: z.string().trim().min(1).max(20_000),
  stockUsed: stockUseSchema,
  noStockUsed: z.boolean(),
  photos: z.array(photoSchema).max(30).default([]),
});

const failedJobCardSchema = z.object({
  reason: z.string().trim().min(1).max(2_000),
  hours: z.number().finite().positive().max(100).optional(),
  installNotes: z.string().trim().max(20_000).optional(),
  stockUsed: stockUseSchema.default([]),
  photos: z.array(photoSchema).max(30).default([]),
});

const signatureSchema = z.object({
  objectPath: z.string().trim().min(1).max(2048)
    .refine((path) => !path.includes("..") && !/[\u0000-\u001f]/.test(path), "Invalid signature image path."),
});

const softwareSchema = z.discriminatedUnion("result", [
  z.object({
    result: z.literal("done"),
    platform: z.enum(platforms),
    notes: z.string().trim().max(20_000).optional(),
    vin: z.string().trim().max(120).optional(),
    engine: z.string().trim().max(120).optional(),
    odo: z.string().trim().max(120).optional(),
    cameraChannels: z.string().trim().max(120).optional(),
  }),
  z.object({
    result: z.literal("not_updating"),
    reason: z.string().trim().min(1).max(2_000),
    notes: z.string().trim().max(20_000).optional(),
  }),
]);

const closeTicketSchema = z.object({
  resolutionNote: z.string().trim().min(1).max(20_000),
});

const unlockSchema = z.object({
  reason: z.string().trim().min(1).max(2_000),
});

const linkTechnicianSchema = z.object({
  userId: z.string().trim().min(1).nullable(),
});

function isManager(req: Request) {
  return managerRoles.has(req.user?.role ?? "");
}

function rejectUnlessManager(req: Request, res: Response) {
  if (isManager(req)) return false;
  res.status(403).json({ error: "Only Admins and Supervisors can manage service tickets." });
  return true;
}

function isServiceTechnician(req: Request) {
  return req.user?.role === "agent" && !req.isSalesperson;
}

async function getTechnicianFieldAgent(userId: string) {
  const [fieldAgent] = await db.select().from(fieldAgentsTable).where(eq(fieldAgentsTable.userId, userId)).limit(1);
  return fieldAgent ?? null;
}

async function getJobCard(id: number) {
  const [jobCard] = await db.select().from(serviceJobCardsTable).where(eq(serviceJobCardsTable.id, id)).limit(1);
  return jobCard ?? null;
}

async function ensureJobCardAccess(req: Request, res: Response, jobCardId: number) {
  const jobCard = await getJobCard(jobCardId);
  if (!jobCard) {
    res.status(404).json({ error: "Job Card not found." });
    return null;
  }
  if (isManager(req)) return jobCard;
  if (!isServiceTechnician(req) || !req.user?.id) {
    res.status(403).json({ error: "Technician access required." });
    return null;
  }
  const fieldAgent = await getTechnicianFieldAgent(req.user.id);
  if (!fieldAgent || fieldAgent.id !== jobCard.fieldAgentId) {
    res.status(404).json({ error: "Job Card not found." });
    return null;
  }
  return jobCard;
}

async function appendTicketEvent(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  ticketId: number,
  eventType: string,
  fromStage: string | null,
  toStage: string | null,
  description: string,
  actorUserId: string | null,
) {
  await tx.insert(serviceTicketEventsTable).values({
    ticketId,
    eventType,
    fromStage,
    toStage,
    description,
    actorUserId,
  });
}

async function moveTicketStage(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  ticketId: number,
  fromStage: string,
  toStage: string,
  description: string,
  actorUserId: string | null,
) {
  await tx.update(serviceTicketWorkflowsTable)
    .set({ stage: toStage, updatedAt: new Date() })
    .where(eq(serviceTicketWorkflowsTable.ticketId, ticketId));
  await tx.update(ticketsTable)
    .set({
      status: toStage === "closed" ? "closed" : "open",
      resolvedAt: toStage === "closed" ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(eq(ticketsTable.id, ticketId));
  await appendTicketEvent(tx, ticketId, "stage_changed", fromStage, toStage, description, actorUserId);
}

async function appendJobCardEvent(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  jobCardId: number,
  eventType: string,
  fromStatus: string | null,
  toStatus: string | null,
  description: string,
  actorUserId: string | null,
) {
  await tx.insert(serviceJobCardEventsTable).values({
    jobCardId,
    eventType,
    fromStatus,
    toStatus,
    description,
    actorUserId,
  });
}

async function validateTechnician(fieldAgentId: number) {
  const [fieldAgent] = await db.select().from(fieldAgentsTable).where(eq(fieldAgentsTable.id, fieldAgentId)).limit(1);
  if (!fieldAgent?.userId) return null;
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, fieldAgent.userId)).limit(1);
  if (!user || user.isArchived || user.role !== "agent") return null;
  const [agent] = user.email
    ? await db.select().from(agentsTable).where(sql`lower(${agentsTable.email}) = ${user.email.trim().toLowerCase()}`).limit(1)
    : [];
  if (agent?.isSalesperson || agent?.isArchived) return null;
  return fieldAgent;
}

async function recordJobCardStock(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  options: {
    ticketId: number;
    jobCardId: number;
    fieldAgentId: number;
    items: Array<{ stockItemId: number; quantity: number }>;
    userId: string;
  },
): Promise<
  | { error: null }
  | { error: "invalid_stock" | "insufficient_stock"; message: string }
> {
  const quantityByItem = new Map<number, number>();
  for (const item of options.items) {
    quantityByItem.set(item.stockItemId, (quantityByItem.get(item.stockItemId) ?? 0) + item.quantity);
  }
  if (!quantityByItem.size) return { error: null };

  const stockIds = [...quantityByItem.keys()].sort((left, right) => left - right);
  const stockRows = await tx.select().from(stockItemsTable)
    .where(inArray(stockItemsTable.id, stockIds))
    .orderBy(asc(stockItemsTable.id));
  if (stockRows.length !== stockIds.length) {
    return { error: "invalid_stock", message: "One or more stock items do not exist." };
  }

  const balances = await tx.select().from(fieldAgentStockTable)
    .where(and(
      eq(fieldAgentStockTable.fieldAgentId, options.fieldAgentId),
      inArray(fieldAgentStockTable.stockItemId, stockIds),
    ))
    .orderBy(asc(fieldAgentStockTable.stockItemId))
    .for("update");
  const balanceById = new Map(balances.map((balance) => [balance.stockItemId, balance]));
  const stockById = new Map(stockRows.map((stock) => [stock.id, stock]));
  const shortages = stockIds.flatMap((stockId) => {
    const stock = stockById.get(stockId)!;
    const required = quantityByItem.get(stockId)!;
    const available = balanceById.get(stockId)?.quantityOnHand ?? 0;
    return available >= required ? [] : [`${stock.name}: need ${required}, technician has ${available}`];
  });
  if (shortages.length) return { error: "insufficient_stock", message: `Insufficient stock: ${shortages.join("; ")}.` };

  const deductedAt = new Date();
  for (const stockId of stockIds) {
    const balance = balanceById.get(stockId)!;
    const quantity = quantityByItem.get(stockId)!;
    await tx.update(fieldAgentStockTable)
      .set({ quantityOnHand: balance.quantityOnHand - quantity, updatedAt: deductedAt })
      .where(and(
        eq(fieldAgentStockTable.fieldAgentId, options.fieldAgentId),
        eq(fieldAgentStockTable.stockItemId, stockId),
      ));
    await tx.insert(ticketStockUsageTable).values({
      ticketId: options.ticketId,
      stockItemId: stockId,
      fieldAgentId: options.fieldAgentId,
      jobCardId: options.jobCardId,
      quantity,
      recordedBy: options.userId,
      deductedAt,
    });
    await tx.insert(stockMovementsTable).values({
      stockItemId: stockId,
      fieldAgentId: options.fieldAgentId,
      ticketId: options.ticketId,
      jobCardId: options.jobCardId,
      movementType: "field_agent_job_card_usage",
      quantityDelta: -quantity,
      reason: `Used on Job Card ${options.jobCardId} for ticket TKT-${options.ticketId}`,
      recordedBy: options.userId,
      createdAt: deductedAt,
    });
  }
  return { error: null };
}

async function getJobCardDetails(jobCardId: number) {
  const [jobCard] = await db.select().from(serviceJobCardsTable)
    .where(eq(serviceJobCardsTable.id, jobCardId)).limit(1);
  if (!jobCard) return null;
  const [ticket] = await db.select({
    id: ticketsTable.id,
    subject: ticketsTable.subject,
    description: ticketsTable.description,
    requesterId: ticketsTable.requesterId,
    ticketTemplateId: ticketsTable.ticketTemplateId,
    templateData: ticketsTable.templateData,
    department: ticketsTable.department,
    organizationName: organizationsTable.name,
    contactName: contactsTable.name,
    contactEmail: contactsTable.email,
    contactPhone: contactsTable.phone,
    siteName: ticketsTable.siteName,
    siteAddress: ticketsTable.siteAddress,
  }).from(ticketsTable)
    .leftJoin(organizationsTable, eq(ticketsTable.organizationId, organizationsTable.id))
    .leftJoin(contactsTable, eq(ticketsTable.requesterId, contactsTable.id))
    .where(eq(ticketsTable.id, jobCard.ticketId)).limit(1);
  const [workflow] = await db.select().from(serviceTicketWorkflowsTable)
    .where(eq(serviceTicketWorkflowsTable.ticketId, jobCard.ticketId)).limit(1);
  const [fieldAgent] = jobCard.fieldAgentId
    ? await db.select().from(fieldAgentsTable).where(eq(fieldAgentsTable.id, jobCard.fieldAgentId)).limit(1)
    : [];
  const usages = await db.select({
    id: ticketStockUsageTable.id,
    stockItemId: ticketStockUsageTable.stockItemId,
    name: stockItemsTable.name,
    unit: stockItemsTable.unit,
    quantity: ticketStockUsageTable.quantity,
    deductedAt: ticketStockUsageTable.deductedAt,
  }).from(ticketStockUsageTable)
    .innerJoin(stockItemsTable, eq(ticketStockUsageTable.stockItemId, stockItemsTable.id))
    .where(eq(ticketStockUsageTable.jobCardId, jobCardId))
    .orderBy(asc(ticketStockUsageTable.id));
  const signatures = await db.select().from(serviceJobCardSignaturesTable)
    .where(eq(serviceJobCardSignaturesTable.jobCardId, jobCardId))
    .orderBy(asc(serviceJobCardSignaturesTable.signedAt));
  const events = await db.select().from(serviceJobCardEventsTable)
    .where(eq(serviceJobCardEventsTable.jobCardId, jobCardId))
    .orderBy(asc(serviceJobCardEventsTable.createdAt));
  const inventory = jobCard.fieldAgentId
    ? await db.select({
      stockItemId: fieldAgentStockTable.stockItemId,
      name: stockItemsTable.name,
      unit: stockItemsTable.unit,
      quantityOnHand: fieldAgentStockTable.quantityOnHand,
    }).from(fieldAgentStockTable)
      .innerJoin(stockItemsTable, eq(fieldAgentStockTable.stockItemId, stockItemsTable.id))
      .where(eq(fieldAgentStockTable.fieldAgentId, jobCard.fieldAgentId))
      .orderBy(asc(stockItemsTable.name))
    : [];
  return { ...jobCard, ticket, workflow, fieldAgent, usages, signatures, events, inventory };
}

router.get("/technicians", async (req, res) => {
  if (rejectUnlessManager(req, res)) return;
  const [fieldAgents, allUsers, salesProfiles] = await Promise.all([
    db.select().from(fieldAgentsTable).orderBy(asc(fieldAgentsTable.name)),
    db.select({
      id: usersTable.id,
      email: usersTable.email,
      firstName: usersTable.firstName,
      lastName: usersTable.lastName,
    }).from(usersTable)
      .where(and(eq(usersTable.role, "agent"), eq(usersTable.isArchived, false)))
      .orderBy(asc(usersTable.email)),
    db.select({ email: agentsTable.email }).from(agentsTable)
      .where(and(eq(agentsTable.isSalesperson, true), eq(agentsTable.isArchived, false))),
  ]);
  const salesEmails = new Set(salesProfiles.map((agent) => agent.email.trim().toLowerCase()));
  const users = allUsers.filter((user) => !user.email || !salesEmails.has(user.email.trim().toLowerCase()));
  res.json({ fieldAgents, users });
});

router.patch("/technicians/:id/user", async (req, res) => {
  if (rejectUnlessManager(req, res)) return;
  const fieldAgentId = Number(req.params.id);
  const parsed = linkTechnicianSchema.safeParse(req.body);
  if (!Number.isSafeInteger(fieldAgentId) || fieldAgentId < 1 || !parsed.success) {
    return res.status(400).json({ error: "Select a valid technician account or clear the link." });
  }
  if (parsed.data.userId) {
    const [user] = await db.select().from(usersTable).where(eq(usersTable.id, parsed.data.userId)).limit(1);
    if (!user || user.isArchived || user.role !== "agent") {
      return res.status(400).json({ error: "Technicians must be active Agent accounts." });
    }
    const [agent] = user.email
      ? await db.select().from(agentsTable).where(sql`lower(${agentsTable.email}) = ${user.email.trim().toLowerCase()}`).limit(1)
      : [];
    if (agent?.isSalesperson || agent?.isArchived) {
      return res.status(400).json({ error: "SalesDesk-only or archived accounts cannot be technicians." });
    }
    const [existingLink] = await db.select().from(fieldAgentsTable)
      .where(eq(fieldAgentsTable.userId, parsed.data.userId)).limit(1);
    if (existingLink && existingLink.id !== fieldAgentId) {
      return res.status(409).json({ error: "That account is already linked to another Field Agent." });
    }
  }
  const updateResult = await db.transaction(async (tx) => {
    const [existing] = await tx.select().from(fieldAgentsTable)
      .where(eq(fieldAgentsTable.id, fieldAgentId)).for("update");
    if (!existing) return { error: "not_found" as const };
    if (existing.userId !== parsed.data.userId) {
      const activeCards = await tx.select({ id: serviceJobCardsTable.id })
        .from(serviceJobCardsTable)
        .where(and(
          eq(serviceJobCardsTable.fieldAgentId, fieldAgentId),
          inArray(serviceJobCardsTable.status, [...activeCardStatuses]),
        ))
        .limit(1);
      if (activeCards.length) return { error: "active_cards" as const };
    }
    const [fieldAgent] = await tx.update(fieldAgentsTable)
      .set({ userId: parsed.data.userId, updatedAt: new Date() })
      .where(eq(fieldAgentsTable.id, fieldAgentId))
      .returning();
    return { fieldAgent };
  });
  if ("error" in updateResult) {
    if (updateResult.error === "not_found") return res.status(404).json({ error: "Field Agent not found." });
    return res.status(409).json({ error: "Cannot change the login while this Technician has active Job Cards." });
  }
  const fieldAgent = updateResult.fieldAgent;
  if (!fieldAgent) return res.status(404).json({ error: "Field Agent not found." });
  res.json({ fieldAgent });
});

router.get("/", async (req, res) => {
  if (isManager(req)) {
    const rows = await db.select({
      workflow: serviceTicketWorkflowsTable,
      ticket: ticketsTable,
      organizationName: organizationsTable.name,
      contactName: contactsTable.name,
    }).from(serviceTicketWorkflowsTable)
      .innerJoin(ticketsTable, eq(serviceTicketWorkflowsTable.ticketId, ticketsTable.id))
      .leftJoin(organizationsTable, eq(ticketsTable.organizationId, organizationsTable.id))
      .leftJoin(contactsTable, eq(ticketsTable.requesterId, contactsTable.id))
      .orderBy(desc(serviceTicketWorkflowsTable.updatedAt))
      .limit(500);
    const cardRows = rows.length
      ? await db.select().from(serviceJobCardsTable)
        .where(inArray(serviceJobCardsTable.ticketId, rows.map((row) => row.ticket.id)))
        .orderBy(desc(serviceJobCardsTable.cardNumber))
      : [];
    const fieldAgentIds = [...new Set(
      cardRows.flatMap((card) => card.fieldAgentId == null ? [] : [card.fieldAgentId]),
    )];
    const fieldAgentRows = fieldAgentIds.length
      ? await db.select({ id: fieldAgentsTable.id, name: fieldAgentsTable.name })
        .from(fieldAgentsTable)
        .where(inArray(fieldAgentsTable.id, fieldAgentIds))
      : [];
    const fieldAgentNames = new Map(fieldAgentRows.map((agent) => [agent.id, agent.name]));
    const lastCardByTicket = new Map<number, typeof cardRows[number]>();
    for (const card of cardRows) {
      if (!lastCardByTicket.has(card.ticketId)) lastCardByTicket.set(card.ticketId, card);
    }
    const data = rows.map((row) => {
      const lastCard = lastCardByTicket.get(row.ticket.id);
      return {
        ticketId: row.ticket.id,
        source: row.workflow.source,
        subject: row.ticket.subject,
        organizationName: row.organizationName,
        contactName: row.contactName,
        priority: row.ticket.priority === "normal" ? "medium" : row.ticket.priority,
        serviceType: row.workflow.serviceType,
        stage: row.workflow.stage,
        softwareStatus: row.workflow.softwareStatus,
        updatedAt: row.workflow.updatedAt,
        lastJobCard: lastCard ? {
          id: lastCard.id,
          cardNumber: lastCard.cardNumber,
          status: lastCard.status,
          scheduledAt: lastCard.scheduledAt,
          fieldAgentId: lastCard.fieldAgentId,
          fieldAgentName: lastCard.fieldAgentId == null
            ? null
            : fieldAgentNames.get(lastCard.fieldAgentId) ?? null,
        } : null,
      };
    });
    return res.json({ mode: "manager", data });
  }

  if (!isServiceTechnician(req) || !req.user?.id) {
    return res.status(403).json({ error: "Service workflow access required." });
  }
  const fieldAgent = await getTechnicianFieldAgent(req.user.id);
  if (!fieldAgent) return res.json({ mode: "technician", data: [] });
  const rows = await db.select({
    jobCard: serviceJobCardsTable,
    ticket: ticketsTable,
    organizationName: organizationsTable.name,
    contactName: contactsTable.name,
  }).from(serviceJobCardsTable)
    .innerJoin(serviceTicketWorkflowsTable, eq(serviceJobCardsTable.ticketId, serviceTicketWorkflowsTable.ticketId))
    .innerJoin(ticketsTable, eq(serviceJobCardsTable.ticketId, ticketsTable.id))
    .leftJoin(organizationsTable, eq(ticketsTable.organizationId, organizationsTable.id))
    .leftJoin(contactsTable, eq(ticketsTable.requesterId, contactsTable.id))
    .where(and(
      eq(serviceJobCardsTable.fieldAgentId, fieldAgent.id),
      inArray(serviceJobCardsTable.status, ["assigned", "in_progress", "completed"]),
    ))
    .orderBy(asc(serviceJobCardsTable.scheduledAt), asc(serviceJobCardsTable.id));
  res.json({
    mode: "technician",
    technician: { id: fieldAgent.id, name: fieldAgent.name },
    data: rows.map((row) => ({
      ...row.jobCard,
      ticket: {
        id: row.ticket.id,
        subject: row.ticket.subject,
        description: row.ticket.description,
        organizationName: row.organizationName,
        contactName: row.contactName,
        siteName: row.ticket.siteName,
        siteAddress: row.ticket.siteAddress,
      },
    })),
  });
});

router.post("/", async (req, res) => {
  if (rejectUnlessManager(req, res)) return;
  const parsed = serviceTicketSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Complete the required service ticket fields.", details: parsed.error.issues });
  }
  const input = parsed.data;
  const [organization] = await db.select().from(organizationsTable)
    .where(eq(organizationsTable.id, input.organizationId)).limit(1);
  const [contact] = await db.select().from(contactsTable)
    .where(and(eq(contactsTable.id, input.contactId), eq(contactsTable.organizationId, input.organizationId))).limit(1);
  if (!organization) return res.status(400).json({ error: "Select an existing Organisation." });
  if (!contact) return res.status(400).json({ error: "Select a Contact belonging to the selected Organisation." });
  let site = null;
  if (input.siteId) {
    const [selectedSite] = await db.select().from(organizationSitesTable)
      .where(and(
        eq(organizationSitesTable.id, input.siteId),
        eq(organizationSitesTable.organizationId, input.organizationId),
      )).limit(1);
    if (!selectedSite) return res.status(400).json({ error: "Select a site belonging to the Organisation." });
    site = selectedSite;
  }
  const userId = req.user?.id ?? null;
  const result = await db.transaction(async (tx) => {
    const [ticket] = await tx.insert(ticketsTable).values({
      subject: `Service request - ${organization.name}`,
      description: input.description,
      status: "open",
      priority: input.priority === "medium" ? "normal" : input.priority,
      type: "task",
      channel: input.channel,
      requesterId: input.contactId,
      organizationId: input.organizationId,
      siteId: site?.id ?? null,
      siteName: site?.name ?? null,
      siteAddress: site?.address ?? organization.address ?? null,
      fleetNum: input.fleetNum || null,
      reg: input.reg || null,
      deviceId: input.deviceId || null,
      deviceType: input.deviceType || null,
      deviceCellNo: input.deviceCell || null,
      trackingImei: input.trackingImei || null,
      trackingType: input.trackingType || null,
      trackingCellNum: input.trackingCellNum || null,
      make: input.make || null,
      model: input.model || null,
      colour: input.colour || null,
      vin: input.vin || null,
      engine: input.engine || null,
      odo: input.odo || null,
    }).returning();
    const subject = `TKT-${ticket.id} - ${organization.name}`;
    await tx.update(ticketsTable).set({ subject }).where(eq(ticketsTable.id, ticket.id));
    await tx.insert(serviceTicketWorkflowsTable).values({
      ticketId: ticket.id,
      serviceType: input.serviceType,
      stage: "open",
      createdByUserId: userId,
      softwareVin: input.vin || null,
      softwareEngineNo: input.engine || null,
      softwareOdo: input.odo || null,
      softwareCameraChannels: input.cameraChannels || null,
    });
    await appendTicketEvent(tx, ticket.id, "created", null, "open", "Service ticket created.", userId);
    return ticket.id;
  });
  res.status(201).json({ ticketId: result, message: "Service ticket created." });
});

router.get("/:ticketId", async (req, res) => {
  if (rejectUnlessManager(req, res)) return;
  const ticketId = Number(req.params.ticketId);
  if (!Number.isSafeInteger(ticketId) || ticketId < 1) return res.status(400).json({ error: "Invalid ticket ID." });
  const [ticket] = await db.select().from(ticketsTable).where(eq(ticketsTable.id, ticketId)).limit(1);
  const [workflow] = await db.select().from(serviceTicketWorkflowsTable)
    .where(eq(serviceTicketWorkflowsTable.ticketId, ticketId)).limit(1);
  if (!ticket || !workflow) return res.status(404).json({ error: "Service ticket not found." });
  const [organization] = ticket.organizationId
    ? await db.select().from(organizationsTable).where(eq(organizationsTable.id, ticket.organizationId)).limit(1)
    : [];
  const [contact] = ticket.requesterId
    ? await db.select().from(contactsTable).where(eq(contactsTable.id, ticket.requesterId)).limit(1)
    : [];
  const cards = await db.select().from(serviceJobCardsTable)
    .where(eq(serviceJobCardsTable.ticketId, ticketId))
    .orderBy(asc(serviceJobCardsTable.cardNumber));
  const cardDetails = await Promise.all(cards.map((card) => getJobCardDetails(card.id)));
  const ticketEvents = await db.select().from(serviceTicketEventsTable)
    .where(eq(serviceTicketEventsTable.ticketId, ticketId))
    .orderBy(asc(serviceTicketEventsTable.createdAt));
  res.json({
    ticket,
    workflow,
    organization,
    contact,
    jobCards: cardDetails.filter(Boolean),
    events: ticketEvents,
  });
});

router.post("/:ticketId/job-cards", async (req, res) => {
  if (rejectUnlessManager(req, res)) return;
  const ticketId = Number(req.params.ticketId);
  const parsed = createJobCardSchema.safeParse(req.body);
  if (!Number.isSafeInteger(ticketId) || ticketId < 1 || !parsed.success) {
    return res.status(400).json({ error: "Provide all mandatory Job Card details, a linked Technician, and a scheduled date.", details: parsed.success ? undefined : parsed.error.issues });
  }
  const input = parsed.data;
  const [workflow] = await db.select().from(serviceTicketWorkflowsTable)
    .where(eq(serviceTicketWorkflowsTable.ticketId, ticketId)).limit(1);
  if (!workflow) return res.status(404).json({ error: "Service ticket not found." });
  if ((workflow.serviceType === "new_install" || workflow.serviceType === "additional_unit") && !input.vesa?.trim()) {
    return res.status(400).json({ error: "VESA is required for installs and additional units." });
  }
  const fieldAgent = await validateTechnician(input.fieldAgentId);
  if (!fieldAgent) return res.status(400).json({ error: "Select a Field Agent linked to an active Technician login." });
  const result = await db.transaction(async (tx) => {
    const [lockedWorkflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, ticketId)).for("update");
    if (!lockedWorkflow || lockedWorkflow.stage === "closed" || lockedWorkflow.stage === "ready_to_close") {
      return { error: "Ticket is not open for another Job Card." as const };
    }
    const [lockedFieldAgent] = await tx.select().from(fieldAgentsTable)
      .where(eq(fieldAgentsTable.id, fieldAgent.id)).for("update");
    if (!lockedFieldAgent?.userId || lockedFieldAgent.userId !== fieldAgent.userId) {
      return { error: "Technician account link changed; reload and select an active Technician." as const };
    }
    const active = await tx.select({ id: serviceJobCardsTable.id }).from(serviceJobCardsTable)
      .where(and(
        eq(serviceJobCardsTable.ticketId, ticketId),
        inArray(serviceJobCardsTable.status, [...activeCardStatuses]),
      )).limit(1);
    if (active.length) return { error: "Resolve the active Job Card before scheduling another visit." as const };
    if (!["open", "assigned"].includes(lockedWorkflow.stage)) {
      return { error: "A new Job Card cannot be scheduled at this workflow stage." as const };
    }
    const [last] = await tx.select({ cardNumber: serviceJobCardsTable.cardNumber })
      .from(serviceJobCardsTable).where(eq(serviceJobCardsTable.ticketId, ticketId))
      .orderBy(desc(serviceJobCardsTable.cardNumber)).limit(1);
    const cardNumber = (last?.cardNumber ?? 0) + 1;
    const [jobCard] = await tx.insert(serviceJobCardsTable).values({
      ticketId,
      cardNumber,
      fieldAgentId: fieldAgent.id,
      status: "assigned",
      scheduledAt: new Date(input.scheduledAt),
      fleetNum: input.fleetNum || null,
      reg: input.reg?.trim() || null,
      deviceId: input.deviceId,
      deviceType: input.deviceType,
      deviceCell: input.deviceCell,
      trackingImei: input.trackingImei || null,
      trackingType: input.trackingType || null,
      trackingCellNum: input.trackingCellNum || null,
      make: input.make,
      model: input.model,
      colour: input.colour,
      vesa: input.vesa || null,
      createdByUserId: req.user?.id ?? null,
    }).returning();
    if (lockedWorkflow.stage === "open") {
      await moveTicketStage(tx, ticketId, "open", "assigned", `JC-${String(cardNumber).padStart(3, "0")} assigned to ${fieldAgent.name}.`, req.user?.id ?? null);
      await moveTicketStage(tx, ticketId, "assigned", "in_hardware", "Technician visit scheduled.", req.user?.id ?? null);
    } else {
      await moveTicketStage(tx, ticketId, "assigned", "in_hardware", "Revisit scheduled.", req.user?.id ?? null);
    }
    await appendJobCardEvent(tx, jobCard.id, "assigned", null, "assigned", `Assigned to ${fieldAgent.name}.`, req.user?.id ?? null);
    return { jobCard };
  });
  if ("error" in result) return res.status(409).json({ error: result.error });
  res.status(201).json({ jobCard: await getJobCardDetails(result.jobCard.id) });
});

router.patch("/job-cards/:jobCardId/assign", async (req, res) => {
  if (rejectUnlessManager(req, res)) return;
  const jobCardId = Number(req.params.jobCardId);
  const parsed = assignJobCardSchema.safeParse(req.body);
  if (!Number.isSafeInteger(jobCardId) || jobCardId < 1 || !parsed.success) {
    return res.status(400).json({ error: "Select a linked Technician and scheduled date." });
  }
  const fieldAgent = await validateTechnician(parsed.data.fieldAgentId);
  if (!fieldAgent) return res.status(400).json({ error: "Select a Field Agent linked to an active Technician login." });
  const result = await db.transaction(async (tx) => {
    const [jobCard] = await tx.select().from(serviceJobCardsTable)
      .where(eq(serviceJobCardsTable.id, jobCardId)).for("update");
    if (!jobCard) return { error: "not_found" as const };
    if (!["awaiting_scheduling", "assigned"].includes(jobCard.status)) {
      return { error: "Only unstarted Job Cards can be assigned." as const };
    }
    const [workflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, jobCard.ticketId)).for("update");
    if (!workflow || workflow.stage === "closed") {
      return { error: "The parent Service Ticket is closed." as const };
    }
    const [lockedFieldAgent] = await tx.select().from(fieldAgentsTable)
      .where(eq(fieldAgentsTable.id, fieldAgent.id)).for("update");
    if (!lockedFieldAgent?.userId || lockedFieldAgent.userId !== fieldAgent.userId) {
      return { error: "Technician account link changed; reload and select an active Technician." as const };
    }
    const oldAgentId = jobCard.fieldAgentId;
    await tx.update(serviceJobCardsTable).set({
      fieldAgentId: fieldAgent.id,
      scheduledAt: new Date(parsed.data.scheduledAt),
      status: "assigned",
      updatedAt: new Date(),
    }).where(eq(serviceJobCardsTable.id, jobCardId));
    await appendJobCardEvent(
      tx,
      jobCardId,
      oldAgentId === fieldAgent.id ? "rescheduled" : "assigned",
      jobCard.status,
      "assigned",
      `${oldAgentId === fieldAgent.id ? "Scheduled" : `Assigned to ${fieldAgent.name}`} for ${new Date(parsed.data.scheduledAt).toISOString()}.`,
      req.user?.id ?? null,
    );
    if (workflow.stage !== "in_hardware") {
      await moveTicketStage(tx, jobCard.ticketId, workflow.stage, "in_hardware", "Technician visit scheduled.", req.user?.id ?? null);
    }
    return { jobCardId };
  });
  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "Job Card not found." });
    return res.status(409).json({ error: result.error });
  }
  res.json({ jobCard: await getJobCardDetails(result.jobCardId) });
});

router.patch("/job-cards/:jobCardId", async (req, res) => {
  if (rejectUnlessManager(req, res)) return;
  const jobCardId = Number(req.params.jobCardId);
  const parsed = editJobCardSchema.safeParse(req.body);
  if (!Number.isSafeInteger(jobCardId) || jobCardId < 1 || !parsed.success) {
    return res.status(400).json({ error: "Provide valid Job Card details.", details: parsed.success ? undefined : parsed.error.issues });
  }

  const result = await db.transaction(async (tx) => {
    const [cardReference] = await tx.select({ ticketId: serviceJobCardsTable.ticketId })
      .from(serviceJobCardsTable)
      .where(eq(serviceJobCardsTable.id, jobCardId))
      .limit(1);
    if (!cardReference) return { error: "not_found" as const };
    const [parentTicket] = await tx.select({
      id: ticketsTable.id,
      ticketTemplateId: ticketsTable.ticketTemplateId,
    })
      .from(ticketsTable)
      .where(eq(ticketsTable.id, cardReference.ticketId))
      .for("update");
    if (!parentTicket) return { error: "not_found" as const };
    const [jobCard] = await tx.select().from(serviceJobCardsTable)
      .where(eq(serviceJobCardsTable.id, jobCardId)).for("update");
    if (!jobCard) return { error: "not_found" as const };

    if (parsed.data.ticketTemplateId != null) {
      const [template] = await tx.select({ id: ticketTemplatesTable.id }).from(ticketTemplatesTable)
        .where(eq(ticketTemplatesTable.id, parsed.data.ticketTemplateId)).limit(1);
      if (!template) return { error: "The linked ticket template no longer exists." as const };
    }

    const assignmentChanged = parsed.data.fieldAgentId !== undefined || parsed.data.scheduledAt !== undefined;
    const updates: Partial<typeof serviceJobCardsTable.$inferInsert> = {
      ...Object.fromEntries(
        Object.entries(parsed.data)
          .filter(([key, value]) => !["fieldAgentId", "scheduledAt", "ticketTemplateId", "templateData"].includes(key) && value !== undefined)
          .map(([key, value]) => [key, value === "" ? null : value]),
      ),
      updatedAt: new Date(),
    };

    let assignmentDescription = "";
    if (assignmentChanged) {
      if (!["awaiting_scheduling", "assigned"].includes(jobCard.status)) {
        return { error: "Technician and schedule can only be changed before the Job Card is started." as const };
      }
      const fieldAgentId = parsed.data.fieldAgentId === undefined ? jobCard.fieldAgentId : parsed.data.fieldAgentId;
      const scheduledAt = parsed.data.scheduledAt === undefined
        ? jobCard.scheduledAt
        : parsed.data.scheduledAt === null ? null : new Date(parsed.data.scheduledAt);
      if (Boolean(fieldAgentId) !== Boolean(scheduledAt)) {
        return { error: "Select both a Technician and a scheduled date, or leave both unassigned." as const };
      }
      if (jobCard.status === "assigned" && !fieldAgentId) {
        return { error: "An assigned Job Card must have a Technician and scheduled date." as const };
      }

      if (fieldAgentId) {
        const [fieldAgent] = await tx.select().from(fieldAgentsTable)
          .where(eq(fieldAgentsTable.id, fieldAgentId)).for("update");
        const technician = fieldAgent ? await validateTechnician(fieldAgent.id) : null;
        if (!technician || technician.userId !== fieldAgent?.userId) {
          return { error: "Select an active Field Agent linked to a Technician login." as const };
        }
      }
      updates.fieldAgentId = fieldAgentId;
      updates.scheduledAt = scheduledAt;
      if (jobCard.status === "awaiting_scheduling" && fieldAgentId && scheduledAt) {
        updates.status = "assigned";
      } else if (jobCard.status === "assigned" && !fieldAgentId && !scheduledAt) {
        updates.status = "awaiting_scheduling";
      }
      assignmentDescription = " Technician or schedule updated.";
    }

    const changedDetails = Object.keys(parsed.data).filter((key) => {
      if (key === "fieldAgentId" || key === "scheduledAt") return assignmentChanged;
      return parsed.data[key as keyof typeof parsed.data] !== undefined;
    });
    await tx.update(serviceJobCardsTable).set(updates).where(eq(serviceJobCardsTable.id, jobCardId));
    if (parsed.data.ticketTemplateId !== undefined || parsed.data.templateData !== undefined) {
      const templateTicketFields = mapTemplateDataToTicketFields(parsed.data.templateData);
      const templateChanged = parsed.data.ticketTemplateId !== undefined
        && parsed.data.ticketTemplateId !== parentTicket.ticketTemplateId;
      const clearTemplateFields = templateChanged
        || (parsed.data.templateData !== undefined
          && parsed.data.templateData.length === 0
          && parentTicket.ticketTemplateId !== null);
      await tx.update(ticketsTable).set({
        ...(clearTemplateFields ? {
          fleetNum: null,
          reg: null,
          vin: null,
          engine: null,
          make: null,
          model: null,
          colour: null,
          odo: null,
          deviceId: null,
          deviceCellNo: null,
          deviceType: null,
          trackingImei: null,
          trackingCellNum: null,
          trackingType: null,
          vesaNum: null,
          hours: null,
        } : {}),
        ...templateTicketFields,
        ...(parsed.data.ticketTemplateId === undefined ? {} : { ticketTemplateId: parsed.data.ticketTemplateId }),
        ...(parsed.data.templateData === undefined ? {} : { templateData: parsed.data.templateData }),
        updatedAt: new Date(),
      }).where(eq(ticketsTable.id, jobCard.ticketId));
    }
    await appendJobCardEvent(
      tx,
      jobCardId,
      "details_updated",
      jobCard.status,
      typeof updates.status === "string" ? updates.status : jobCard.status,
      `Job Card details updated: ${changedDetails.join(", ")}.${assignmentDescription}`,
      req.user?.id ?? null,
    );
    return { jobCardId };
  });

  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "Job Card not found." });
    return res.status(409).json({ error: result.error });
  }
  res.json({ jobCard: await getJobCardDetails(result.jobCardId) });
});

router.get("/job-cards/:jobCardId", async (req, res) => {
  const jobCardId = Number(req.params.jobCardId);
  if (!Number.isSafeInteger(jobCardId) || jobCardId < 1) return res.status(400).json({ error: "Invalid Job Card ID." });
  const jobCard = await ensureJobCardAccess(req, res, jobCardId);
  if (!jobCard) return;
  const details = await getJobCardDetails(jobCardId);
  if (!details) return res.status(404).json({ error: "Job Card not found." });
  if (!isManager(req)) {
    const { workflow: _workflow, ticket, ...card } = details;
    return res.json({
      jobCard: {
        ...card,
        ticket: ticket ? {
          id: ticket.id,
          subject: ticket.subject,
          description: ticket.description,
          requesterId: ticket.requesterId,
          ticketTemplateId: ticket.ticketTemplateId,
          organizationName: ticket.organizationName,
          contactName: ticket.contactName,
          contactEmail: ticket.contactEmail,
          contactPhone: ticket.contactPhone,
          templateData: ticket.templateData,
          siteName: ticket.siteName,
          siteAddress: ticket.siteAddress,
        } : null,
      },
    });
  }
  res.json({ jobCard: details });
});

router.post("/job-cards/:jobCardId/start", async (req, res) => {
  const jobCardId = Number(req.params.jobCardId);
  if (!Number.isSafeInteger(jobCardId) || jobCardId < 1) return res.status(400).json({ error: "Invalid Job Card ID." });
  if (!isServiceTechnician(req) || !req.user?.id) return res.status(403).json({ error: "Only the assigned Technician can start this Job Card." });
  const result = await db.transaction(async (tx) => {
    const [jobCard] = await tx.select().from(serviceJobCardsTable)
      .where(eq(serviceJobCardsTable.id, jobCardId)).for("update");
    const [fieldAgent] = await tx.select().from(fieldAgentsTable)
      .where(eq(fieldAgentsTable.userId, req.user!.id)).for("update");
    if (!jobCard || !fieldAgent || jobCard.fieldAgentId !== fieldAgent.id) return { error: "not_found" as const };
    if (jobCard.status !== "assigned") return { error: "Only an assigned Job Card can be started." as const };
    const startedAt = new Date();
    await tx.update(serviceJobCardsTable).set({ status: "in_progress", startedAt, updatedAt: startedAt })
      .where(eq(serviceJobCardsTable.id, jobCardId));
    await appendJobCardEvent(tx, jobCardId, "started", "assigned", "in_progress", "Technician started the site visit.", req.user?.id ?? null);
    return { jobCardId };
  });
  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "Job Card not found." });
    return res.status(409).json({ error: result.error });
  }
  res.json({ jobCard: await getJobCardDetails(result.jobCardId) });
});

router.post("/job-cards/:jobCardId/complete", async (req, res) => {
  const jobCardId = Number(req.params.jobCardId);
  const parsed = completeJobCardSchema.safeParse(req.body);
  if (!Number.isSafeInteger(jobCardId) || jobCardId < 1 || !parsed.success) {
    return res.status(400).json({ error: "Enter hours and installation notes, record stock used or confirm no stock was used.", details: parsed.success ? undefined : parsed.error.issues });
  }
  if (!parsed.data.stockUsed.length && !parsed.data.noStockUsed) {
    return res.status(400).json({ error: "Record the stock used, or confirm that no stock was used." });
  }
  if (parsed.data.stockUsed.length && parsed.data.noStockUsed) {
    return res.status(400).json({ error: "Choose stock used or no stock used, not both." });
  }
  if (!isServiceTechnician(req) || !req.user?.id) return res.status(403).json({ error: "Only the assigned Technician can complete this Job Card." });
  const result = await db.transaction(async (tx) => {
    const [jobCard] = await tx.select().from(serviceJobCardsTable)
      .where(eq(serviceJobCardsTable.id, jobCardId)).for("update");
    const [fieldAgent] = await tx.select().from(fieldAgentsTable)
      .where(eq(fieldAgentsTable.userId, req.user!.id)).for("update");
    if (!jobCard || !fieldAgent || jobCard.fieldAgentId !== fieldAgent.id) return { error: "not_found" as const };
    if (jobCard.status !== "in_progress") return { error: "Only an in-progress Job Card can be completed." as const };
    if (parsed.data.stockUsed.length) {
      await tx.select().from(fieldAgentsTable).where(eq(fieldAgentsTable.id, fieldAgent.id)).for("update");
      const stockResult = await recordJobCardStock(tx, {
        ticketId: jobCard.ticketId,
        jobCardId,
        fieldAgentId: fieldAgent.id,
        items: parsed.data.stockUsed,
        userId: req.user!.id,
      });
      if (stockResult.error) return stockResult;
    }
    const completedAt = new Date();
    await tx.update(serviceJobCardsTable).set({
      status: "completed",
      hours: String(parsed.data.hours),
      installNotes: parsed.data.installNotes,
      photos: parsed.data.photos,
      completedAt,
      updatedAt: completedAt,
    }).where(eq(serviceJobCardsTable.id, jobCardId));
    await appendJobCardEvent(tx, jobCardId, "completed", "in_progress", "completed", "Hardware work completed; awaiting client signature.", req.user?.id ?? null);
    return { jobCardId };
  });
  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "Job Card not found." });
    if (result.error === "invalid_stock") return res.status(400).json({ error: result.message });
    if (result.error === "insufficient_stock") return res.status(409).json({ error: result.message });
    return res.status(409).json({ error: result.error });
  }
  res.json({ jobCard: await getJobCardDetails(result.jobCardId) });
});

router.post("/job-cards/:jobCardId/signature", async (req, res) => {
  const jobCardId = Number(req.params.jobCardId);
  const parsed = signatureSchema.safeParse(req.body);
  if (!Number.isSafeInteger(jobCardId) || jobCardId < 1 || !parsed.success) {
    return res.status(400).json({ error: "Provide the client's signature image." });
  }
  if (!isServiceTechnician(req) || !req.user?.id) return res.status(403).json({ error: "Only the assigned Technician can capture this signature." });
  const result = await db.transaction(async (tx) => {
    const [jobCard] = await tx.select().from(serviceJobCardsTable)
      .where(eq(serviceJobCardsTable.id, jobCardId)).for("update");
    const [fieldAgent] = await tx.select().from(fieldAgentsTable)
      .where(eq(fieldAgentsTable.userId, req.user!.id)).for("update");
    if (!jobCard || !fieldAgent || jobCard.fieldAgentId !== fieldAgent.id) return { error: "not_found" as const };
    if (jobCard.status !== "completed") return { error: "Complete the Job Card before collecting sign-off." as const };
    const [workflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, jobCard.ticketId)).for("update");
    if (!workflow || workflow.stage === "closed") return { error: "The parent ticket is closed." as const };
    const now = new Date();
    await tx.insert(serviceJobCardSignaturesTable).values({
      jobCardId,
      objectPath: parsed.data.objectPath,
      signedAt: now,
      signedByUserId: req.user!.id,
    });
    await tx.update(serviceJobCardsTable).set({ status: "signed_off", updatedAt: now })
      .where(eq(serviceJobCardsTable.id, jobCardId));
    await appendJobCardEvent(tx, jobCardId, "signed_off", "completed", "signed_off", "Client signature captured.", req.user?.id ?? null);
    await tx.update(serviceJobCardsTable).set({ status: "solved", updatedAt: now })
      .where(eq(serviceJobCardsTable.id, jobCardId));
    await appendJobCardEvent(tx, jobCardId, "solved", "signed_off", "solved", "Job Card locked after client sign-off.", req.user?.id ?? null);

    const cards = await tx.select({ status: serviceJobCardsTable.status }).from(serviceJobCardsTable)
      .where(eq(serviceJobCardsTable.ticketId, jobCard.ticketId));
    const allVisitsResolved = cards.length > 0
      && cards.some((card) => card.status === "solved")
      && cards.every((card) => card.status === "solved" || card.status === "failed");
    if (allVisitsResolved && workflow.stage === "in_hardware") {
      await moveTicketStage(tx, jobCard.ticketId, "in_hardware", "in_software", "Hardware visit signed off; Software action required.", req.user?.id ?? null);
      await tx.update(serviceTicketWorkflowsTable).set({
        softwareStatus: "pending",
        softwarePlatform: null,
        softwareUpdatedAt: null,
        unitUpdating: null,
        updatedAt: now,
      }).where(eq(serviceTicketWorkflowsTable.ticketId, jobCard.ticketId));
    }
    return { jobCardId };
  });
  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "Job Card not found." });
    return res.status(409).json({ error: result.error });
  }
  res.json({ jobCard: await getJobCardDetails(result.jobCardId) });
});

router.post("/job-cards/:jobCardId/fail", async (req, res) => {
  const jobCardId = Number(req.params.jobCardId);
  const parsed = failedJobCardSchema.safeParse(req.body);
  if (!Number.isSafeInteger(jobCardId) || jobCardId < 1 || !parsed.success) {
    return res.status(400).json({ error: "A failure or client-unavailable reason is required.", details: parsed.success ? undefined : parsed.error.issues });
  }
  if (!isServiceTechnician(req) || !req.user?.id) return res.status(403).json({ error: "Only the assigned Technician can fail this Job Card." });
  const result = await db.transaction(async (tx) => {
    const [jobCard] = await tx.select().from(serviceJobCardsTable)
      .where(eq(serviceJobCardsTable.id, jobCardId)).for("update");
    const [fieldAgent] = await tx.select().from(fieldAgentsTable)
      .where(eq(fieldAgentsTable.userId, req.user!.id)).for("update");
    if (!jobCard || !fieldAgent || jobCard.fieldAgentId !== fieldAgent.id) return { error: "not_found" as const };
    if (!["assigned", "in_progress"].includes(jobCard.status)) {
      return { error: "Only an assigned or in-progress visit can be marked failed." as const };
    }
    if (parsed.data.stockUsed.length) {
      await tx.select().from(fieldAgentsTable).where(eq(fieldAgentsTable.id, fieldAgent.id)).for("update");
      const stockResult = await recordJobCardStock(tx, {
        ticketId: jobCard.ticketId,
        jobCardId,
        fieldAgentId: fieldAgent.id,
        items: parsed.data.stockUsed,
        userId: req.user!.id,
      });
      if (stockResult.error) return stockResult;
    }
    const previousStatus = jobCard.status;
    const failedAt = new Date();
    await tx.update(serviceJobCardsTable).set({
      status: "failed",
      hours: parsed.data.hours === undefined ? jobCard.hours : String(parsed.data.hours),
      installNotes: parsed.data.installNotes ?? jobCard.installNotes,
      photos: parsed.data.photos.length ? parsed.data.photos : jobCard.photos,
      failureReason: parsed.data.reason,
      failedAt,
      updatedAt: failedAt,
    }).where(eq(serviceJobCardsTable.id, jobCardId));
    await appendJobCardEvent(tx, jobCardId, "failed", previousStatus, "failed", parsed.data.reason, req.user?.id ?? null);
    const [workflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, jobCard.ticketId)).for("update");
    if (workflow && workflow.stage !== "open" && workflow.stage !== "closed") {
      await moveTicketStage(tx, jobCard.ticketId, workflow.stage, "open", "Site visit failed; returned to Scheduling for a new visit.", req.user?.id ?? null);
    }
    return { jobCardId };
  });
  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "Job Card not found." });
    if (result.error === "invalid_stock") return res.status(400).json({ error: result.message });
    if (result.error === "insufficient_stock") return res.status(409).json({ error: result.message });
    return res.status(409).json({ error: result.error });
  }
  res.json({ jobCard: await getJobCardDetails(result.jobCardId) });
});

router.post("/:ticketId/software", async (req, res) => {
  if (rejectUnlessManager(req, res)) return;
  const ticketId = Number(req.params.ticketId);
  const parsed = softwareSchema.safeParse(req.body);
  if (!Number.isSafeInteger(ticketId) || ticketId < 1 || !parsed.success) {
    return res.status(400).json({ error: "Provide a valid Software outcome.", details: parsed.success ? undefined : parsed.error.issues });
  }
  const result = await db.transaction(async (tx) => {
    const [workflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, ticketId)).for("update");
    if (!workflow) return { error: "not_found" as const };
    if (workflow.stage !== "in_software") return { error: "Ticket is not waiting for Software." as const };
    const [latestCard] = await tx.select().from(serviceJobCardsTable)
      .where(eq(serviceJobCardsTable.ticketId, ticketId))
      .orderBy(desc(serviceJobCardsTable.cardNumber)).limit(1);
    if (!latestCard || latestCard.status !== "solved") return { error: "The latest Job Card must be solved before Software can proceed." as const };
    const [signature] = await tx.select().from(serviceJobCardSignaturesTable)
      .where(eq(serviceJobCardSignaturesTable.jobCardId, latestCard.id))
      .orderBy(desc(serviceJobCardSignaturesTable.signedAt)).limit(1);
    if (!signature) return { error: "The latest Job Card must have a client signature." as const };

    if (parsed.data.result === "done") {
      const now = new Date();
      await tx.update(serviceTicketWorkflowsTable).set({
        softwareStatus: "done",
        softwarePlatform: parsed.data.platform,
        softwareUpdatedAt: now,
        unitUpdating: true,
        softwareNotes: parsed.data.notes || null,
        softwareVin: parsed.data.vin || workflow.softwareVin,
        softwareEngineNo: parsed.data.engine || workflow.softwareEngineNo,
        softwareOdo: parsed.data.odo || workflow.softwareOdo,
        softwareCameraChannels: parsed.data.cameraChannels || workflow.softwareCameraChannels,
        updatedAt: now,
      }).where(eq(serviceTicketWorkflowsTable.ticketId, ticketId));
      await moveTicketStage(tx, ticketId, "in_software", "ready_to_close", "Software confirmed the unit is updating.", req.user?.id ?? null);
      await appendTicketEvent(tx, ticketId, "software_done", "in_software", "ready_to_close", `Platform: ${parsed.data.platform}.`, req.user?.id ?? null);
      return { ticketId };
    }

    const [next] = await tx.select({ cardNumber: serviceJobCardsTable.cardNumber })
      .from(serviceJobCardsTable).where(eq(serviceJobCardsTable.ticketId, ticketId))
      .orderBy(desc(serviceJobCardsTable.cardNumber)).limit(1);
    const cardNumber = (next?.cardNumber ?? 0) + 1;
    const [reworkCard] = await tx.insert(serviceJobCardsTable).values({
      ticketId,
      cardNumber,
      status: "awaiting_scheduling",
      fleetNum: latestCard.fleetNum,
      reg: latestCard.reg,
      deviceId: latestCard.deviceId,
      deviceType: latestCard.deviceType,
      deviceCell: latestCard.deviceCell,
      trackingImei: latestCard.trackingImei,
      trackingType: latestCard.trackingType,
      trackingCellNum: latestCard.trackingCellNum,
      make: latestCard.make,
      model: latestCard.model,
      colour: latestCard.colour,
      vesa: latestCard.vesa,
      reworkReason: parsed.data.reason,
      createdByUserId: req.user?.id ?? null,
    }).returning();
    await tx.update(serviceTicketWorkflowsTable).set({
      softwareStatus: "issue",
      softwarePlatform: null,
      softwareUpdatedAt: new Date(),
      unitUpdating: false,
      softwareNotes: parsed.data.notes || null,
      updatedAt: new Date(),
    }).where(eq(serviceTicketWorkflowsTable.ticketId, ticketId));
    await moveTicketStage(tx, ticketId, "in_software", "in_hardware", "Software requested a new revisit; original solved Job Card remains locked.", req.user?.id ?? null);
    await appendTicketEvent(tx, ticketId, "rework_requested", "in_software", "in_hardware", parsed.data.reason, req.user?.id ?? null);
    await appendJobCardEvent(tx, reworkCard.id, "rework_requested", null, "awaiting_scheduling", parsed.data.reason, req.user?.id ?? null);
    return { ticketId, reworkCardId: reworkCard.id };
  });
  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "Service ticket not found." });
    return res.status(409).json({ error: result.error });
  }
  res.json({
    ticketId: result.ticketId,
    reworkJobCard: "reworkCardId" in result && typeof result.reworkCardId === "number"
      ? await getJobCardDetails(result.reworkCardId)
      : null,
  });
});

router.post("/:ticketId/close", async (req, res) => {
  if (rejectUnlessManager(req, res)) return;
  const ticketId = Number(req.params.ticketId);
  const parsed = closeTicketSchema.safeParse(req.body);
  if (!Number.isSafeInteger(ticketId) || ticketId < 1 || !parsed.success) {
    return res.status(400).json({ error: "A resolution note is required." });
  }
  const result = await db.transaction(async (tx) => {
    const [workflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, ticketId)).for("update");
    if (!workflow) return { error: "not_found" as const };
    if (workflow.stage !== "ready_to_close"
      || workflow.softwareStatus !== "done"
      || workflow.unitUpdating !== true) {
      return { error: "Software must be Done and the unit confirmed updating before closure." as const };
    }
    const cards = await tx.select().from(serviceJobCardsTable)
      .where(eq(serviceJobCardsTable.ticketId, ticketId));
    const signedSolvedCardIds = cards.filter((card) => card.status === "solved").map((card) => card.id);
    if (!signedSolvedCardIds.length) return { error: "At least one solved and signed-off Job Card is required." as const };
    const [signature] = await tx.select().from(serviceJobCardSignaturesTable)
      .where(inArray(serviceJobCardSignaturesTable.jobCardId, signedSolvedCardIds)).limit(1);
    if (!signature) return { error: "At least one solved and signed-off Job Card is required." as const };
    if (cards.some((card) => (activeCardStatuses as readonly string[]).includes(card.status))) {
      return { error: "All active Job Cards must be resolved before closing the Ticket." as const };
    }
    await tx.update(serviceTicketWorkflowsTable).set({
      stage: "closed",
      resolutionNote: parsed.data.resolutionNote,
      updatedAt: new Date(),
    }).where(eq(serviceTicketWorkflowsTable.ticketId, ticketId));
    await tx.update(ticketsTable).set({
      status: "closed",
      resolvedAt: new Date(),
      updatedAt: new Date(),
    }).where(eq(ticketsTable.id, ticketId));
    await appendTicketEvent(tx, ticketId, "closed", "ready_to_close", "closed", parsed.data.resolutionNote, req.user?.id ?? null);
    return { ticketId };
  });
  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "Service ticket not found." });
    return res.status(409).json({ error: result.error });
  }
  res.json({ ticketId, stage: "closed" });
});

router.post("/job-cards/:jobCardId/unlock", async (req, res) => {
  if (req.user?.role !== "admin") return res.status(403).json({ error: "Only an Admin can unlock a solved Job Card." });
  const jobCardId = Number(req.params.jobCardId);
  const parsed = unlockSchema.safeParse(req.body);
  if (!Number.isSafeInteger(jobCardId) || jobCardId < 1 || !parsed.success) {
    return res.status(400).json({ error: "Provide an unlock reason." });
  }
  const result = await db.transaction(async (tx) => {
    const [jobCard] = await tx.select().from(serviceJobCardsTable)
      .where(eq(serviceJobCardsTable.id, jobCardId)).for("update");
    if (!jobCard) return { error: "not_found" as const };
    if (jobCard.status !== "solved") return { error: "Only a solved Job Card can be unlocked." as const };
    const [workflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, jobCard.ticketId)).for("update");
    if (!workflow) return { error: "not_found" as const };
    await tx.update(serviceJobCardsTable).set({
      status: "awaiting_scheduling",
      fieldAgentId: null,
      scheduledAt: null,
      startedAt: null,
      completedAt: null,
      updatedAt: new Date(),
    })
      .where(eq(serviceJobCardsTable.id, jobCardId));
    await appendJobCardEvent(tx, jobCardId, "admin_unlocked", "solved", "awaiting_scheduling", `Returned to Scheduling: ${parsed.data.reason}`, req.user?.id ?? null);
    if (workflow.stage !== "in_hardware") {
      await moveTicketStage(tx, jobCard.ticketId, workflow.stage, "in_hardware", `Job Card unlocked by Admin: ${parsed.data.reason}`, req.user?.id ?? null);
    } else {
      await appendTicketEvent(tx, jobCard.ticketId, "job_card_unlocked", workflow.stage, workflow.stage, parsed.data.reason, req.user?.id ?? null);
    }
    await tx.update(serviceTicketWorkflowsTable).set({
      softwareStatus: "pending",
      softwarePlatform: null,
      softwareUpdatedAt: null,
      unitUpdating: null,
      resolutionNote: null,
      updatedAt: new Date(),
    }).where(eq(serviceTicketWorkflowsTable.ticketId, jobCard.ticketId));
    return { jobCardId };
  });
  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "Job Card not found." });
    return res.status(409).json({ error: result.error });
  }
  res.json({ jobCard: await getJobCardDetails(result.jobCardId) });
});

export default router;
