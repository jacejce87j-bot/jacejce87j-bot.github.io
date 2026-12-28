import { Router, type Request, type Response } from "express";
import { and, asc, count, desc, eq, exists, ilike, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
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
const workflowStages = [
  "intake",
  "triage",
  "awaiting_scheduling",
  "scheduled",
  "in_hardware",
  "hardware_complete",
  "software_verification",
  "software_verification_pending",
  "client_signoff",
  "accounts",
  "closed",
] as const;
const platforms = ["pilot", "cms", "pilot_cms"] as const;
const activeCardStatuses = ["scheduled", "in_hardware", "hardware_complete"] as const;
const visitStatuses = [
  "awaiting_scheduling",
  "scheduled",
  "in_hardware",
  "hardware_complete",
  "client_signed_off",
  "visit_failed",
  "follow_up_required",
  "cancelled",
] as const;
const workTypes = ["remote", "software_only", "field_visit"] as const;
const softwareStatuses = ["not_required", "pending", "verified", "post_visit_pending", "risk_accepted", "failed"] as const;
const softwarePreparationStatuses = ["not_required", "pending", "prepared"] as const;
const accountsStatuses = ["not_required", "pending", "cleared", "no_charge", "waived"] as const;
const isWorkflowStage = (value: string): value is typeof workflowStages[number] =>
  workflowStages.some((stage) => stage === value);
const isServiceType = (value: string): value is typeof serviceTypes[number] =>
  serviceTypes.some((serviceType) => serviceType === value);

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

const triageSchema = z.object({
  workType: z.enum(workTypes),
  serviceType: z.enum(serviceTypes),
  workScope: z.string().trim().min(1).max(20_000),
  conversionReason: z.string().trim().min(1).max(2_000),
  siteId: z.number().int().positive().nullable().optional(),
  siteName: z.string().trim().max(200).nullable().optional(),
  siteAddress: z.string().trim().max(2_000).nullable().optional(),
  fleetNum: z.string().trim().max(120).nullable().optional(),
  reg: z.string().trim().max(120).nullable().optional(),
  deviceId: z.string().trim().max(160).nullable().optional(),
  deviceType: z.string().trim().max(160).nullable().optional(),
  deviceCell: z.string().trim().max(120).nullable().optional(),
  vin: z.string().trim().max(120).nullable().optional(),
  engine: z.string().trim().max(120).nullable().optional(),
  odo: z.string().trim().max(120).nullable().optional(),
  cameraChannels: z.string().trim().max(120).nullable().optional(),
  trackingImei: z.string().trim().max(160).nullable().optional(),
  trackingType: z.string().trim().max(160).nullable().optional(),
  trackingCellNum: z.string().trim().max(120).nullable().optional(),
  make: z.string().trim().max(120).nullable().optional(),
  model: z.string().trim().max(120).nullable().optional(),
  colour: z.string().trim().max(120).nullable().optional(),
  vesa: z.string().trim().max(120).nullable().optional(),
  softwarePreparationStatus: z.enum(softwarePreparationStatuses).default("pending"),
  softwarePreparationNotes: z.string().trim().max(2_000).optional(),
});

const softwarePreparationSchema = z.object({
  status: z.enum(softwarePreparationStatuses),
  notes: z.string().trim().max(2_000).optional(),
});

const softwareVerificationSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("verified"),
    platform: z.enum(platforms),
    notes: z.string().trim().max(20_000).optional(),
  }),
  z.object({
    action: z.literal("not_required"),
    reason: z.string().trim().min(1).max(2_000),
    notes: z.string().trim().max(20_000).optional(),
  }),
  z.object({
    action: z.literal("failed"),
    reason: z.string().trim().min(1).max(2_000),
    notes: z.string().trim().max(20_000).optional(),
  }),
]);

const softwareExceptionSchema = z.object({
  reason: z.string().trim().min(1).max(2_000),
  ownerUserId: z.string().trim().min(1),
  dueAt: z.string().datetime(),
});

const softwareRiskAcceptanceSchema = z.object({
  reason: z.string().trim().min(1).max(2_000),
});

const accountsChecklistSchema = z.object({
  stockReconciled: z.enum(["done", "not_applicable"]),
  pricingPresent: z.enum(["done", "not_applicable"]),
  recurringBillingHandled: z.enum(["done", "not_applicable"]),
  invoiceIssuedOrScheduled: z.enum(["done", "not_applicable"]),
});

const accountsUpdateSchema = z.object({
  status: z.enum(accountsStatuses),
  reason: z.string().trim().max(2_000).optional(),
  checklist: accountsChecklistSchema.optional(),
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

const closeTicketSchema = z.object({
  resolutionNote: z.string().trim().min(1).max(20_000),
});

const unlockSchema = z.object({
  reason: z.string().trim().min(1).max(2_000),
});

const conversionReversalSchema = z.object({
  reason: z.string().trim().min(1).max(2_000),
  department: z.enum(["technical_support", "software_support", "scheduling", "administrators", "sales", "accounts"]),
});

const linkTechnicianSchema = z.object({
  userId: z.string().trim().min(1).nullable(),
});

function isManager(req: Request) {
  return managerRoles.has(req.user?.role ?? "");
}

function isDepartmentAgent(req: Request, department: string) {
  return req.user?.role === "agent"
    && !req.isSalesperson
    && req.agent?.department === department;
}

function canTriage(req: Request) {
  return isManager(req) || isDepartmentAgent(req, "scheduling");
}

function canManageSoftware(req: Request) {
  return isManager(req) || isDepartmentAgent(req, "software_support");
}

function canManageAccounts(req: Request) {
  return isManager(req) || isDepartmentAgent(req, "accounts");
}

function canOperateWorkflow(req: Request) {
  return canTriage(req) || canManageSoftware(req) || canManageAccounts(req);
}

function workflowStagesForOperator(req: Request) {
  if (isManager(req)) return null;
  if (isDepartmentAgent(req, "scheduling")) return ["triage", "awaiting_scheduling", "scheduled"];
  if (isDepartmentAgent(req, "software_support")) {
    return ["awaiting_scheduling", "software_verification", "software_verification_pending"];
  }
  if (isDepartmentAgent(req, "accounts")) return ["accounts"];
  return [];
}

function canAccessWorkflowStage(req: Request, stage: string) {
  const stages = workflowStagesForOperator(req);
  return stages === null || stages.includes(stage);
}

function rejectUnlessManager(req: Request, res: Response) {
  if (isManager(req)) return false;
  res.status(403).json({ error: "Only Admins and Supervisors can manage service tickets." });
  return true;
}

function rejectUnlessTriage(req: Request, res: Response) {
  if (canTriage(req)) return false;
  res.status(403).json({ error: "Triage access required." });
  return true;
}

function rejectUnlessSoftware(req: Request, res: Response) {
  if (canManageSoftware(req)) return false;
  res.status(403).json({ error: "Software Support access required." });
  return true;
}

function rejectUnlessAccounts(req: Request, res: Response) {
  if (canManageAccounts(req)) return false;
  res.status(403).json({ error: "Accounts access required." });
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
  if (canOperateWorkflow(req)) {
    const [workflow] = await db.select({ stage: serviceTicketWorkflowsTable.stage })
      .from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, jobCard.ticketId)).limit(1);
    if (workflow && canAccessWorkflowStage(req, workflow.stage)) return jobCard;
    res.status(404).json({ error: "Job Card not found." });
    return null;
  }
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
  if (rejectUnlessTriage(req, res)) return;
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
  const eligibleUserIds = new Set(users.map((user) => user.id));
  const technicians = fieldAgents.filter((fieldAgent) =>
    fieldAgent.userId !== null && eligibleUserIds.has(fieldAgent.userId),
  );
  res.json({ fieldAgents, technicians, users });
});

router.get("/software-exception-owners", async (req, res) => {
  if (!canManageSoftware(req)) return res.status(403).json({ error: "Software Support access required." });
  const users = await db.select({
    id: usersTable.id,
    firstName: usersTable.firstName,
    lastName: usersTable.lastName,
    email: usersTable.email,
  }).from(usersTable)
    .where(and(
      eq(usersTable.isArchived, false),
      inArray(usersTable.role, ["agent", "admin", "supervisor"]),
    ))
    .orderBy(asc(usersTable.firstName), asc(usersTable.lastName));
  res.json({ users });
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
  if (canOperateWorkflow(req)) {
    const operatorStages = workflowStagesForOperator(req);
    const operatorAccess = operatorStages
      ? inArray(serviceTicketWorkflowsTable.stage, operatorStages)
      : undefined;
    if (req.query.summary === "true") {
      const [activeCount] = await db.select({ count: count() })
        .from(serviceTicketWorkflowsTable)
        .where(and(ne(serviceTicketWorkflowsTable.stage, "closed"), operatorAccess));
      return res.json({ mode: "manager", count: Number(activeCount?.count ?? 0) });
    }
    const sortBy = typeof req.query.sortBy === "string" ? req.query.sortBy : "updatedAt";
    const sortDir = typeof req.query.sortDir === "string" ? req.query.sortDir : "desc";
    const limit = req.query.limit === undefined ? 500 : Number(req.query.limit);
    const excludeClosed = req.query.excludeClosed === "true";
    const stage = typeof req.query.stage === "string" ? req.query.stage : undefined;
    const serviceType = typeof req.query.type === "string" ? req.query.type : undefined;
    const assigneeId = typeof req.query.assigneeId === "string" ? req.query.assigneeId : undefined;
    const search = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 120) : "";
    if (req.query.excludeClosed !== undefined && !excludeClosed) {
      return res.status(400).json({ error: "excludeClosed must be true when provided." });
    }
    if (stage && !isWorkflowStage(stage)) {
      return res.status(400).json({ error: "Choose a valid Service Ticket stage." });
    }
    if (serviceType && !isServiceType(serviceType)) {
      return res.status(400).json({ error: "Choose a valid Service Ticket type." });
    }
    if (assigneeId && assigneeId !== "unassigned" && (!/^\d+$/.test(assigneeId) || Number(assigneeId) < 1)) {
      return res.status(400).json({ error: "assigneeId must be a positive Technician ID or unassigned." });
    }
    if (!["createdAt", "updatedAt"].includes(sortBy)) {
      return res.status(400).json({ error: "sortBy must be createdAt or updatedAt." });
    }
    if (!["asc", "desc"].includes(sortDir)) {
      return res.status(400).json({ error: "sortDir must be asc or desc." });
    }
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
      return res.status(400).json({ error: "limit must be between 1 and 500." });
    }
    const stageCountRows = await db.select({
      stage: serviceTicketWorkflowsTable.stage,
      count: count(),
    }).from(serviceTicketWorkflowsTable)
      .where(and(
        operatorAccess,
        or(
          isNotNull(serviceTicketWorkflowsTable.workType),
          eq(serviceTicketWorkflowsTable.source, "service"),
        ),
      ))
      .groupBy(serviceTicketWorkflowsTable.stage);
    const latestFieldAgentId = sql`(${db.select({ fieldAgentId: serviceJobCardsTable.fieldAgentId })
      .from(serviceJobCardsTable)
      .where(eq(serviceJobCardsTable.ticketId, serviceTicketWorkflowsTable.ticketId))
      .orderBy(desc(serviceJobCardsTable.cardNumber))
      .limit(1)})`;
    const jobCardMatchesSearch = search
      ? exists(db.select({ id: serviceJobCardsTable.id }).from(serviceJobCardsTable).where(and(
        eq(serviceJobCardsTable.ticketId, serviceTicketWorkflowsTable.ticketId),
        or(
          ilike(sql`concat('JC-', lpad(${serviceJobCardsTable.cardNumber}::text, 3, '0'))`, `%${search}%`),
          ilike(sql`${serviceJobCardsTable.cardNumber}::text`, `%${search}%`),
        ),
      )))
      : undefined;
    const rows = await db.select({
      workflow: serviceTicketWorkflowsTable,
      ticket: ticketsTable,
      organizationName: organizationsTable.name,
      contactName: contactsTable.name,
    }).from(serviceTicketWorkflowsTable)
      .innerJoin(ticketsTable, eq(serviceTicketWorkflowsTable.ticketId, ticketsTable.id))
      .leftJoin(organizationsTable, eq(ticketsTable.organizationId, organizationsTable.id))
      .leftJoin(contactsTable, eq(ticketsTable.requesterId, contactsTable.id))
      .where(and(
        operatorAccess,
        or(
          isNotNull(serviceTicketWorkflowsTable.workType),
          eq(serviceTicketWorkflowsTable.source, "service"),
        ),
        excludeClosed ? ne(serviceTicketWorkflowsTable.stage, "closed") : undefined,
        stage ? eq(serviceTicketWorkflowsTable.stage, stage) : undefined,
        serviceType ? eq(serviceTicketWorkflowsTable.serviceType, serviceType) : undefined,
        assigneeId === "unassigned" ? sql`${latestFieldAgentId} IS NULL` : undefined,
        assigneeId && assigneeId !== "unassigned" ? sql`${latestFieldAgentId} = ${Number(assigneeId)}` : undefined,
        search ? or(
          ilike(ticketsTable.subject, `%${search}%`),
          ilike(organizationsTable.name, `%${search}%`),
          ilike(contactsTable.name, `%${search}%`),
          jobCardMatchesSearch,
        ) : undefined,
      ))
      .orderBy(
        sortBy === "createdAt"
          ? sortDir === "asc" ? asc(serviceTicketWorkflowsTable.createdAt) : desc(serviceTicketWorkflowsTable.createdAt)
          : sortDir === "asc" ? asc(serviceTicketWorkflowsTable.updatedAt) : desc(serviceTicketWorkflowsTable.updatedAt),
      )
      .limit(limit);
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
        workType: row.workflow.workType,
        workScope: row.workflow.workScope,
        stage: row.workflow.stage,
        softwareStatus: row.workflow.softwareStatus,
        softwarePreparationStatus: row.workflow.softwarePreparationStatus,
        accountsStatus: row.workflow.accountsStatus,
        createdAt: row.workflow.createdAt.toISOString(),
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
    return res.json({
      mode: "manager",
      data,
      stageCounts: stageCountRows.map((row) => ({ stage: row.stage, count: Number(row.count) })),
    });
  }

  if (!isServiceTechnician(req) || !req.user?.id) {
    return res.status(403).json({ error: "Service workflow access required." });
  }
  const fieldAgent = await getTechnicianFieldAgent(req.user.id);
  if (!fieldAgent) return res.json({ mode: "technician", data: [] });
  if (req.query.summary === "true") {
    const [activeCount] = await db.select({
      count: sql<number>`count(distinct ${serviceJobCardsTable.ticketId})`,
    }).from(serviceJobCardsTable)
      .where(and(
        eq(serviceJobCardsTable.fieldAgentId, fieldAgent.id),
        inArray(serviceJobCardsTable.status, ["scheduled", "in_hardware", "hardware_complete"]),
      ));
    return res.json({ mode: "technician", count: Number(activeCount?.count ?? 0) });
  }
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
      inArray(serviceJobCardsTable.status, ["scheduled", "in_hardware", "hardware_complete"]),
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
  if (rejectUnlessTriage(req, res)) return;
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
      department: "scheduling",
    }).returning();
    const subject = `TKT-${ticket.id} - ${organization.name}`;
    await tx.update(ticketsTable).set({ subject }).where(eq(ticketsTable.id, ticket.id));
    await tx.insert(serviceTicketWorkflowsTable).values({
      ticketId: ticket.id,
      serviceType: input.serviceType,
      stage: "triage",
      workType: null,
      workScope: input.description,
      softwareVerificationRequired: true,
      createdByUserId: userId,
      softwareVin: input.vin || null,
      softwareEngineNo: input.engine || null,
      softwareOdo: input.odo || null,
      softwareCameraChannels: input.cameraChannels || null,
    });
    await appendTicketEvent(tx, ticket.id, "created", null, "triage", "Ticket created for unified triage.", userId);
    return ticket.id;
  });
  res.status(201).json({ ticketId: result, message: "Service ticket created." });
});

router.post("/:ticketId/triage", async (req, res) => {
  if (rejectUnlessTriage(req, res)) return;
  const ticketId = Number(req.params.ticketId);
  const parsed = triageSchema.safeParse(req.body);
  if (!Number.isSafeInteger(ticketId) || ticketId < 1 || !parsed.success) {
    return res.status(400).json({ error: "Provide the triage outcome, work scope, and reason.", details: parsed.success ? undefined : parsed.error.issues });
  }
  const input = parsed.data;
  const result = await db.transaction(async (tx) => {
    const [ticket] = await tx.select().from(ticketsTable)
      .where(eq(ticketsTable.id, ticketId)).for("update");
    if (!ticket) return { error: "not_found" as const };
    const [existingWorkflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, ticketId)).for("update");
    if (existingWorkflow && !["intake", "triage"].includes(existingWorkflow.stage)) {
      return { error: "already_triaged" as const };
    }

    const [organization] = ticket.organizationId
      ? await tx.select().from(organizationsTable)
        .where(eq(organizationsTable.id, ticket.organizationId)).limit(1)
      : [];
    let selectedSite: typeof organizationSitesTable.$inferSelect | null = null;
    if (input.workType === "field_visit") {
      if (!organization || !ticket.requesterId) {
        return { error: "customer_required" as const };
      }
      if (input.siteId) {
        const [site] = await tx.select().from(organizationSitesTable)
          .where(and(
            eq(organizationSitesTable.id, input.siteId),
            eq(organizationSitesTable.organizationId, organization.id),
          )).limit(1);
        if (!site) return { error: "invalid_site" as const };
        selectedSite = site;
      } else if (!(input.siteName?.trim() || ticket.siteName?.trim())
        || !(input.siteAddress?.trim() || ticket.siteAddress?.trim() || organization.address?.trim())) {
        return { error: "site_required" as const };
      }
      if (input.serviceType !== "removal" && input.serviceType !== "other"
        && !(input.reg?.trim() || ticket.reg?.trim() || input.fleetNum?.trim() || ticket.fleetNum?.trim()
          || input.deviceId?.trim() || ticket.deviceId?.trim())) {
        return { error: "asset_required" as const };
      }
    }

    const stage = input.workType === "field_visit" ? "awaiting_scheduling" : "software_verification";
    const softwareStatus = input.workType === "field_visit" || input.workType === "software_only" || input.workType === "remote"
      ? "pending"
      : "not_required";
    await tx.update(ticketsTable).set({
      department: input.workType === "field_visit" ? "scheduling" : "software_support",
      assigneeId: null,
      siteId: input.siteId === undefined ? ticket.siteId : input.siteId,
      siteName: selectedSite?.name ?? input.siteName ?? ticket.siteName,
      siteAddress: selectedSite?.address ?? input.siteAddress ?? ticket.siteAddress ?? organization?.address ?? null,
      fleetNum: input.fleetNum === undefined ? ticket.fleetNum : input.fleetNum,
      reg: input.reg === undefined ? ticket.reg : input.reg,
      deviceId: input.deviceId === undefined ? ticket.deviceId : input.deviceId,
      deviceType: input.deviceType === undefined ? ticket.deviceType : input.deviceType,
      deviceCellNo: input.deviceCell === undefined ? ticket.deviceCellNo : input.deviceCell,
      vin: input.vin === undefined ? ticket.vin : input.vin,
      engine: input.engine === undefined ? ticket.engine : input.engine,
      odo: input.odo === undefined ? ticket.odo : input.odo,
      trackingImei: input.trackingImei === undefined ? ticket.trackingImei : input.trackingImei,
      trackingType: input.trackingType === undefined ? ticket.trackingType : input.trackingType,
      trackingCellNum: input.trackingCellNum === undefined ? ticket.trackingCellNum : input.trackingCellNum,
      make: input.make === undefined ? ticket.make : input.make,
      model: input.model === undefined ? ticket.model : input.model,
      colour: input.colour === undefined ? ticket.colour : input.colour,
      vesaNum: input.vesa === undefined ? ticket.vesaNum : input.vesa,
      updatedAt: new Date(),
    }).where(eq(ticketsTable.id, ticketId));

    const workflowValues = {
      serviceType: input.serviceType,
      source: existingWorkflow?.source ?? "ticket_conversion",
      stage,
      workType: input.workType,
      workScope: input.workScope,
      conversionReason: input.conversionReason,
      softwarePreparationStatus: input.workType === "field_visit" ? input.softwarePreparationStatus : "not_required",
      softwarePreparationNotes: input.softwarePreparationNotes || null,
      softwareVerificationRequired: true,
      softwareVerificationReason: null,
      softwareStatus,
      softwareVin: input.vin ?? ticket.vin ?? null,
      softwareEngineNo: input.engine ?? ticket.engine ?? null,
      softwareOdo: input.odo ?? ticket.odo ?? null,
      softwareCameraChannels: input.cameraChannels ?? null,
      updatedAt: new Date(),
    };
    if (existingWorkflow) {
      await tx.update(serviceTicketWorkflowsTable).set(workflowValues)
        .where(eq(serviceTicketWorkflowsTable.ticketId, ticketId));
    } else {
      await tx.insert(serviceTicketWorkflowsTable).values({
        ticketId,
        ...workflowValues,
        createdByUserId: req.user?.id ?? null,
      });
    }
    await appendTicketEvent(
      tx,
      ticketId,
      input.workType === "field_visit" ? "field_work_converted" : "triage_completed",
      existingWorkflow?.stage ?? null,
      stage,
      `${input.workType} triage decision: ${input.conversionReason}. Scope: ${input.workScope}.`,
      req.user?.id ?? null,
    );
    return { stage, workType: input.workType };
  });
  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "Ticket not found." });
    const messages = {
      already_triaged: "This ticket has progressed beyond triage.",
      customer_required: "Field work requires a Customer Organisation and Contact.",
      invalid_site: "Select a site belonging to the ticket Organisation.",
      site_required: "Field work requires a confirmed site name and service address.",
      asset_required: "Field work requires a vehicle or asset identifier.",
    } as const;
    const errorMessage = result.error
      ? messages[result.error as keyof typeof messages]
      : undefined;
    return res.status(409).json({ error: errorMessage ?? "Unable to complete ticket triage." });
  }
  res.json({ ticketId, ...result });
});

router.post("/:ticketId/reverse-conversion", async (req, res) => {
  const ticketId = Number(req.params.ticketId);
  const parsed = conversionReversalSchema.safeParse(req.body);
  if (!Number.isSafeInteger(ticketId) || ticketId < 1 || !parsed.success) {
    return res.status(400).json({ error: "Provide a reason and the destination department.", details: parsed.success ? undefined : parsed.error.issues });
  }
  const result = await db.transaction(async (tx) => {
    const [workflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, ticketId)).for("update");
    if (!workflow) return { error: "not_found" as const };
    if (workflow.source !== "ticket_conversion" || workflow.workType !== "field_visit") {
      return { error: "Only a ticket converted to field work can be returned to the standard ticket queue." as const };
    }
    const cards = await tx.select().from(serviceJobCardsTable)
      .where(eq(serviceJobCardsTable.ticketId, ticketId)).for("update");
    if (workflow.stage === "awaiting_scheduling" && cards.length === 0) {
      if (!canTriage(req)) return { error: "triage_required" as const };
    } else if (workflow.stage === "scheduled" && cards.length > 0 && cards.every((card) => card.status === "scheduled")) {
      if (!isManager(req)) return { error: "manager_required" as const };
      const now = new Date();
      for (const card of cards) {
        await tx.update(serviceJobCardsTable).set({ status: "cancelled", updatedAt: now })
          .where(eq(serviceJobCardsTable.id, card.id));
        await appendJobCardEvent(
          tx,
          card.id,
          "visit_cancelled",
          "scheduled",
          "cancelled",
          `Scheduled visit cancelled as part of conversion reversal: ${parsed.data.reason}`,
          req.user?.id ?? null,
        );
      }
    } else {
      return { error: "A field-work conversion cannot be reversed after a visit has started or completed." as const };
    }
    await tx.update(serviceTicketWorkflowsTable).set({
      stage: "triage",
      workType: null,
      workScope: null,
      softwarePreparationStatus: "not_required",
      softwarePreparationNotes: null,
      softwareStatus: "pending",
      softwareVerificationRequired: true,
      updatedAt: new Date(),
    }).where(eq(serviceTicketWorkflowsTable.ticketId, ticketId));
    await tx.update(ticketsTable).set({
      department: parsed.data.department,
      assigneeId: null,
      updatedAt: new Date(),
    }).where(eq(ticketsTable.id, ticketId));
    await moveTicketStage(
      tx,
      ticketId,
      workflow.stage,
      "triage",
      `Field-work conversion reversed to ${parsed.data.department}: ${parsed.data.reason}`,
      req.user?.id ?? null,
    );
    await appendTicketEvent(
      tx,
      ticketId,
      "field_work_conversion_reversed",
      workflow.stage,
      "triage",
      `Returned to ${parsed.data.department}. Reason: ${parsed.data.reason}`,
      req.user?.id ?? null,
    );
    return { ticketId, stage: "triage" as const };
  });
  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "Service ticket not found." });
    if (result.error === "triage_required") return res.status(403).json({ error: "Triage access required." });
    if (result.error === "manager_required") return res.status(403).json({ error: "Only a manager can reverse a scheduled field-work conversion." });
    return res.status(409).json({ error: result.error });
  }
  res.json(result);
});

router.post("/:ticketId/software-preparation", async (req, res) => {
  if (rejectUnlessSoftware(req, res)) return;
  const ticketId = Number(req.params.ticketId);
  const parsed = softwarePreparationSchema.safeParse(req.body);
  if (!Number.isSafeInteger(ticketId) || ticketId < 1 || !parsed.success) {
    return res.status(400).json({ error: "Provide a valid Software preparation outcome.", details: parsed.success ? undefined : parsed.error.issues });
  }
  if (parsed.data.status === "not_required" && !parsed.data.notes?.trim()) {
    return res.status(400).json({ error: "A reason is required when Software preparation is not required." });
  }
  const result = await db.transaction(async (tx) => {
    const [workflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, ticketId)).for("update");
    if (!workflow) return { error: "not_found" as const };
    if (workflow.workType !== "field_visit" || workflow.stage !== "awaiting_scheduling") {
      return { error: "wrong_stage" as const };
    }
    const now = new Date();
    await tx.update(serviceTicketWorkflowsTable).set({
      softwarePreparationStatus: parsed.data.status,
      softwarePreparationNotes: parsed.data.notes?.trim() || null,
      updatedAt: now,
    }).where(eq(serviceTicketWorkflowsTable.ticketId, ticketId));
    await appendTicketEvent(
      tx,
      ticketId,
      "software_preparation_updated",
      workflow.stage,
      workflow.stage,
      `Software preparation marked ${parsed.data.status}.${parsed.data.notes?.trim() ? ` ${parsed.data.notes.trim()}` : ""}`,
      req.user?.id ?? null,
    );
    return { status: parsed.data.status };
  });
  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "Ticket workflow not found." });
    return res.status(409).json({ error: "Software preparation can only be updated before scheduling." });
  }
  res.json({ ticketId, ...result });
});

router.get("/:ticketId", async (req, res) => {
  if (!canOperateWorkflow(req) && !isServiceTechnician(req)) {
    return res.status(403).json({ error: "Service workflow access required." });
  }
  const ticketId = Number(req.params.ticketId);
  if (!Number.isSafeInteger(ticketId) || ticketId < 1) return res.status(400).json({ error: "Invalid ticket ID." });
  const [ticket] = await db.select().from(ticketsTable).where(eq(ticketsTable.id, ticketId)).limit(1);
  const [workflow] = await db.select().from(serviceTicketWorkflowsTable)
    .where(eq(serviceTicketWorkflowsTable.ticketId, ticketId)).limit(1);
  if (!ticket || !workflow) return res.status(404).json({ error: "Service ticket not found." });
  if (canOperateWorkflow(req) && !canAccessWorkflowStage(req, workflow.stage)) {
    return res.status(404).json({ error: "Service ticket not found." });
  }
  if (!canOperateWorkflow(req)) {
    if (!req.user?.id) return res.status(403).json({ error: "Technician access required." });
    const fieldAgent = await getTechnicianFieldAgent(req.user.id);
    const assignedCard = fieldAgent
      ? await db.select({ id: serviceJobCardsTable.id }).from(serviceJobCardsTable)
        .where(and(
          eq(serviceJobCardsTable.ticketId, ticketId),
          eq(serviceJobCardsTable.fieldAgentId, fieldAgent.id),
        )).limit(1)
      : [];
    if (!assignedCard.length) return res.status(404).json({ error: "Service ticket not found." });
  }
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
  if (rejectUnlessTriage(req, res)) return;
  const ticketId = Number(req.params.ticketId);
  const parsed = createJobCardSchema.safeParse(req.body);
  if (!Number.isSafeInteger(ticketId) || ticketId < 1 || !parsed.success) {
    return res.status(400).json({ error: "Provide all mandatory Job Card details, a linked Technician, and a scheduled date.", details: parsed.success ? undefined : parsed.error.issues });
  }
  const input = parsed.data;
  const [workflow] = await db.select().from(serviceTicketWorkflowsTable)
    .where(eq(serviceTicketWorkflowsTable.ticketId, ticketId)).limit(1);
  if (!workflow) return res.status(404).json({ error: "Service ticket not found." });
  if (workflow.workType !== "field_visit" || workflow.stage !== "awaiting_scheduling") {
    return res.status(409).json({ error: "Only field-work tickets awaiting scheduling can receive a Job Card." });
  }
  if (workflow.softwarePreparationStatus === "pending") {
    return res.status(409).json({ error: "Software preparation must be completed or explicitly marked not required before scheduling." });
  }
  if ((workflow.serviceType === "new_install" || workflow.serviceType === "additional_unit") && !input.vesa?.trim()) {
    return res.status(400).json({ error: "VESA is required for installs and additional units." });
  }
  const fieldAgent = await validateTechnician(input.fieldAgentId);
  if (!fieldAgent) return res.status(400).json({ error: "Select a Field Agent linked to an active Technician login." });
  const result = await db.transaction(async (tx) => {
    const [lockedWorkflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, ticketId)).for("update");
    if (!lockedWorkflow || lockedWorkflow.stage !== "awaiting_scheduling") {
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
    const [last] = await tx.select({ cardNumber: serviceJobCardsTable.cardNumber })
      .from(serviceJobCardsTable).where(eq(serviceJobCardsTable.ticketId, ticketId))
      .orderBy(desc(serviceJobCardsTable.cardNumber)).limit(1);
    const cardNumber = (last?.cardNumber ?? 0) + 1;
    const [jobCard] = await tx.insert(serviceJobCardsTable).values({
      ticketId,
      cardNumber,
      fieldAgentId: fieldAgent.id,
      status: "scheduled",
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
    await tx.update(serviceTicketWorkflowsTable).set({
      ...(lockedWorkflow.softwareVerificationRequired ? {
        softwareStatus: "pending",
        softwareUpdatedAt: null,
        softwareVerifiedAt: null,
        softwareVerifiedByUserId: null,
        unitUpdating: null,
      } : {}),
      ...(last ? {
        accountsStatus: "pending",
        accountsReason: null,
        accountsChecklist: {},
        accountsUpdatedByUserId: req.user?.id ?? null,
      } : {}),
      updatedAt: new Date(),
    }).where(eq(serviceTicketWorkflowsTable.ticketId, ticketId));
    await moveTicketStage(tx, ticketId, "awaiting_scheduling", "scheduled", `Visit scheduled with ${fieldAgent.name}.`, req.user?.id ?? null);
    await appendJobCardEvent(tx, jobCard.id, "scheduled", null, "scheduled", `Scheduled with ${fieldAgent.name}.`, req.user?.id ?? null);
    return { jobCard };
  });
  if ("error" in result) return res.status(409).json({ error: result.error });
  res.status(201).json({ jobCard: await getJobCardDetails(result.jobCard.id) });
});

router.patch("/job-cards/:jobCardId/assign", async (req, res) => {
  if (rejectUnlessTriage(req, res)) return;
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
    if (!["awaiting_scheduling", "scheduled"].includes(jobCard.status)) {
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
      status: "scheduled",
      updatedAt: new Date(),
    }).where(eq(serviceJobCardsTable.id, jobCardId));
    await appendJobCardEvent(
      tx,
      jobCardId,
      oldAgentId === fieldAgent.id ? "rescheduled" : "assigned",
      jobCard.status,
      "scheduled",
      `${oldAgentId === fieldAgent.id ? "Scheduled" : `Assigned to ${fieldAgent.name}`} for ${new Date(parsed.data.scheduledAt).toISOString()}.`,
      req.user?.id ?? null,
    );
    if (workflow.stage !== "scheduled") {
      await moveTicketStage(tx, jobCard.ticketId, workflow.stage, "scheduled", "Technician visit scheduled.", req.user?.id ?? null);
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

    const assignmentChanged = parsed.data.fieldAgentId !== undefined
      || parsed.data.scheduledAt !== undefined;
    const updates: Partial<typeof serviceJobCardsTable.$inferInsert> = {
      ...Object.fromEntries(
        Object.entries(parsed.data)
          .filter(([key, value]) => ![
            "fieldAgentId",
            "scheduledAt",
            "ticketTemplateId",
            "templateData",
          ].includes(key) && value !== undefined)
          .map(([key, value]) => [key, value === "" ? null : value]),
      ),
      updatedAt: new Date(),
    };

    let assignmentDescription = "";
    if (assignmentChanged) {
      if (!["awaiting_scheduling", "scheduled"].includes(jobCard.status)) {
        return { error: "Technician and schedule can only be changed before the Job Card is started." as const };
      }
      const fieldAgentId = parsed.data.fieldAgentId === undefined ? jobCard.fieldAgentId : parsed.data.fieldAgentId;
      const scheduledAt = parsed.data.scheduledAt === undefined
        ? jobCard.scheduledAt
        : parsed.data.scheduledAt === null ? null : new Date(parsed.data.scheduledAt);
      if (!fieldAgentId || !scheduledAt) {
        return { error: "A scheduled Job Card must have both a Technician and a scheduled date." as const };
      }

      const [fieldAgent] = await tx.select().from(fieldAgentsTable)
        .where(eq(fieldAgentsTable.id, fieldAgentId)).for("update");
      const technician = fieldAgent ? await validateTechnician(fieldAgent.id) : null;
      if (!technician || technician.userId !== fieldAgent?.userId) {
        return { error: "Select an active Field Agent linked to a Technician login." as const };
      }
      updates.fieldAgentId = fieldAgentId;
      updates.scheduledAt = scheduledAt;
      updates.status = "scheduled";
      assignmentDescription = " Technician or schedule updated.";
    }

    const nextVisitStatus = updates.status ?? jobCard.status;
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
      const jobCardTemplateFields: Partial<typeof serviceJobCardsTable.$inferInsert> = {
        ...(clearTemplateFields ? {
          fleetNum: null,
          reg: null,
          deviceId: null,
          deviceType: null,
          deviceCell: null,
          trackingImei: null,
          trackingType: null,
          trackingCellNum: null,
          make: null,
          model: null,
          colour: null,
          vesa: null,
          hours: null,
        } : {}),
        ...(templateTicketFields.fleetNum === undefined ? {} : { fleetNum: templateTicketFields.fleetNum }),
        ...(templateTicketFields.reg === undefined ? {} : { reg: templateTicketFields.reg }),
        ...(templateTicketFields.deviceId === undefined ? {} : { deviceId: templateTicketFields.deviceId }),
        ...(templateTicketFields.deviceType === undefined ? {} : { deviceType: templateTicketFields.deviceType }),
        ...(templateTicketFields.deviceCellNo === undefined ? {} : { deviceCell: templateTicketFields.deviceCellNo }),
        ...(templateTicketFields.trackingImei === undefined ? {} : { trackingImei: templateTicketFields.trackingImei }),
        ...(templateTicketFields.trackingType === undefined ? {} : { trackingType: templateTicketFields.trackingType }),
        ...(templateTicketFields.trackingCellNum === undefined ? {} : { trackingCellNum: templateTicketFields.trackingCellNum }),
        ...(templateTicketFields.make === undefined ? {} : { make: templateTicketFields.make }),
        ...(templateTicketFields.model === undefined ? {} : { model: templateTicketFields.model }),
        ...(templateTicketFields.colour === undefined ? {} : { colour: templateTicketFields.colour }),
        ...(templateTicketFields.vesaNum === undefined ? {} : { vesa: templateTicketFields.vesaNum }),
        ...(templateTicketFields.hours === undefined ? {} : { hours: templateTicketFields.hours }),
      };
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
      await tx.update(serviceJobCardsTable).set({
        ...jobCardTemplateFields,
        updatedAt: new Date(),
      }).where(eq(serviceJobCardsTable.id, jobCardId));
    }
    if (changedDetails.length || assignmentDescription) {
      await appendJobCardEvent(
        tx,
        jobCardId,
        "details_updated",
        jobCard.status,
        typeof updates.status === "string" ? updates.status : jobCard.status,
        `Job Card details updated: ${changedDetails.join(", ")}.${assignmentDescription}`,
        req.user?.id ?? null,
      );
    }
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
    if (jobCard.status !== "scheduled" || !jobCard.scheduledAt) {
      return { error: "Only a scheduled Job Card can be started." as const };
    }
    const [workflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, jobCard.ticketId)).for("update");
    if (!workflow || workflow.stage !== "scheduled") {
      return { error: "The parent ticket is not in the Scheduled stage." as const };
    }
    const startedAt = new Date();
    await tx.update(serviceJobCardsTable).set({ status: "in_hardware", startedAt, updatedAt: startedAt })
      .where(eq(serviceJobCardsTable.id, jobCardId));
    await moveTicketStage(tx, jobCard.ticketId, "scheduled", "in_hardware", "Technician started the site visit.", req.user?.id ?? null);
    await appendJobCardEvent(tx, jobCardId, "started", "scheduled", "in_hardware", "Technician started the site visit.", req.user?.id ?? null);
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
    if (jobCard.status !== "in_hardware") return { error: "Only a visit in progress can be completed." as const };
    const [workflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, jobCard.ticketId)).for("update");
    if (!workflow || workflow.stage !== "in_hardware") {
      return { error: "The parent ticket is not in the In Hardware stage." as const };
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
      await tx.update(serviceTicketWorkflowsTable).set({
        accountsStatus: "pending",
        accountsReason: null,
        accountsUpdatedByUserId: req.user!.id,
        updatedAt: new Date(),
      }).where(eq(serviceTicketWorkflowsTable.ticketId, jobCard.ticketId));
      await appendTicketEvent(
        tx,
        jobCard.ticketId,
        "accounts_pending",
        workflow.stage,
        workflow.stage,
        "Stock was recorded; Accounts clearance is required before closure.",
        req.user!.id,
      );
    }
    const completedAt = new Date();
    await tx.update(serviceJobCardsTable).set({
      status: "hardware_complete",
      hours: String(parsed.data.hours),
      installNotes: parsed.data.installNotes,
      photos: parsed.data.photos,
      completedAt,
      updatedAt: completedAt,
    }).where(eq(serviceJobCardsTable.id, jobCardId));
    const nextStage = workflow.softwareVerificationRequired ? "software_verification" : "client_signoff";
    await moveTicketStage(tx, jobCard.ticketId, "in_hardware", nextStage, "Technician recorded hardware completion.", req.user?.id ?? null);
    await appendJobCardEvent(tx, jobCardId, "hardware_completed", "in_hardware", "hardware_complete", "Hardware work completed; Software verification and client sign-off are separate gates.", req.user?.id ?? null);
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
    if (jobCard.status !== "hardware_complete") return { error: "Complete the Job Card before collecting sign-off." as const };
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
    await tx.update(serviceJobCardsTable).set({
      status: "client_signed_off",
      updatedAt: now,
    })
      .where(eq(serviceJobCardsTable.id, jobCardId));
    await appendJobCardEvent(tx, jobCardId, "client_signed_off", "hardware_complete", "client_signed_off", "Client sign-off recorded for the completed visit.", req.user?.id ?? null);
    const softwareComplete = !workflow.softwareVerificationRequired
      || ["verified", "not_required", "risk_accepted"].includes(workflow.softwareStatus);
    if (softwareComplete) {
      await moveTicketStage(tx, jobCard.ticketId, workflow.stage, "accounts", "Client sign-off recorded; Accounts disposition is the remaining closure gate.", req.user?.id ?? null);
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
    if (!["scheduled", "in_hardware"].includes(jobCard.status)) {
      return { error: "Only a scheduled or active visit can be marked failed." as const };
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
    await tx.update(serviceTicketWorkflowsTable).set({
      accountsStatus: "pending",
      accountsReason: null,
      accountsChecklist: {},
      accountsUpdatedByUserId: req.user!.id,
      updatedAt: new Date(),
    }).where(eq(serviceTicketWorkflowsTable.ticketId, jobCard.ticketId));
    const previousStatus = jobCard.status;
    const failedAt = new Date();
    await tx.update(serviceJobCardsTable).set({
      status: "visit_failed",
      hours: parsed.data.hours === undefined ? jobCard.hours : String(parsed.data.hours),
      installNotes: parsed.data.installNotes ?? jobCard.installNotes,
      photos: parsed.data.photos.length ? parsed.data.photos : jobCard.photos,
      failureReason: parsed.data.reason,
      failedAt,
      updatedAt: failedAt,
    }).where(eq(serviceJobCardsTable.id, jobCardId));
    await appendJobCardEvent(tx, jobCardId, "visit_failed", previousStatus, "visit_failed", parsed.data.reason, req.user?.id ?? null);
    const [workflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, jobCard.ticketId)).for("update");
    if (workflow && workflow.stage !== "closed") {
      await moveTicketStage(tx, jobCard.ticketId, workflow.stage, "awaiting_scheduling", "Visit failed; a new visit must be scheduled on a new Job Card.", req.user?.id ?? null);
      await appendTicketEvent(
        tx,
        jobCard.ticketId,
        "visit_failed",
        workflow.stage,
        "awaiting_scheduling",
        `Visit failed: ${parsed.data.reason}`,
        req.user?.id ?? null,
      );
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
  if (rejectUnlessSoftware(req, res)) return;
  const ticketId = Number(req.params.ticketId);
  const parsed = softwareVerificationSchema.safeParse(req.body);
  if (!Number.isSafeInteger(ticketId) || ticketId < 1 || !parsed.success) {
    return res.status(400).json({ error: "Provide a valid Software verification outcome.", details: parsed.success ? undefined : parsed.error.issues });
  }
  const result = await db.transaction(async (tx) => {
    const [workflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, ticketId)).for("update");
    if (!workflow) return { error: "not_found" as const };
    if (!["software_verification", "software_verification_pending"].includes(workflow.stage)) {
      return { error: "Ticket is not waiting for Software verification." as const };
    }
    const cards = await tx.select().from(serviceJobCardsTable)
      .where(eq(serviceJobCardsTable.ticketId, ticketId))
      .orderBy(desc(serviceJobCardsTable.cardNumber));
    const latestCard = cards[0];
    const now = new Date();

    if (parsed.data.action === "verified") {
      if (workflow.workType === "field_visit"
        && (!latestCard || !["hardware_complete", "client_signed_off"].includes(latestCard.status))) {
        return { error: "Hardware work must be recorded before Software can verify it." as const };
      }
      await tx.update(serviceTicketWorkflowsTable).set({
        softwareStatus: "verified",
        softwareVerificationRequired: true,
        softwarePlatform: parsed.data.platform,
        softwareUpdatedAt: now,
        softwareVerifiedAt: now,
        softwareVerifiedByUserId: req.user?.id ?? null,
        unitUpdating: true,
        softwareVerificationReason: null,
        softwareNotes: parsed.data.notes?.trim() || null,
        updatedAt: now,
      }).where(eq(serviceTicketWorkflowsTable.ticketId, ticketId));
      const signedOff = cards.some((card) => card.status === "client_signed_off");
      const nextStage = workflow.workType === "field_visit"
        ? signedOff ? "accounts" : "client_signoff"
        : "accounts";
      await moveTicketStage(tx, ticketId, workflow.stage, nextStage, "Software confirmed the unit is reporting correctly.", req.user?.id ?? null);
      await appendTicketEvent(tx, ticketId, "software_verified", workflow.stage, nextStage, `Platform: ${parsed.data.platform}.`, req.user?.id ?? null);
      return { ticketId, stage: nextStage, softwareStatus: "verified" };
    }

    if (parsed.data.action === "not_required") {
      await tx.update(serviceTicketWorkflowsTable).set({
        softwareStatus: "not_required",
        softwareVerificationRequired: false,
        softwareVerificationReason: parsed.data.reason,
        softwareVerifiedAt: now,
        softwareVerifiedByUserId: req.user?.id ?? null,
        softwareUpdatedAt: now,
        unitUpdating: null,
        softwareNotes: parsed.data.notes?.trim() || null,
        updatedAt: now,
      }).where(eq(serviceTicketWorkflowsTable.ticketId, ticketId));
      const signedOff = cards.some((card) => card.status === "client_signed_off");
      const nextStage = workflow.workType === "field_visit" && !signedOff ? "client_signoff" : "accounts";
      await moveTicketStage(tx, ticketId, workflow.stage, nextStage, "Software recorded that live verification is not required.", req.user?.id ?? null);
      await appendTicketEvent(tx, ticketId, "software_verification_not_required", workflow.stage, nextStage, parsed.data.reason, req.user?.id ?? null);
      return { ticketId, stage: nextStage, softwareStatus: "not_required" };
    }

    if (workflow.workType === "field_visit" && latestCard?.status === "hardware_complete") {
      await tx.update(serviceJobCardsTable).set({
        status: "in_hardware",
        completedAt: null,
        updatedAt: now,
      }).where(eq(serviceJobCardsTable.id, latestCard.id));
      await appendJobCardEvent(
        tx,
        latestCard.id,
        "software_failed_on_site",
        "hardware_complete",
        "in_hardware",
        parsed.data.reason,
        req.user?.id ?? null,
      );
      await moveTicketStage(tx, ticketId, workflow.stage, "in_hardware", "Software could not verify reporting; Technician returned to hardware troubleshooting on site.", req.user?.id ?? null);
      await tx.update(serviceTicketWorkflowsTable).set({
        softwareStatus: "failed",
        softwareUpdatedAt: now,
        softwareVerifiedByUserId: req.user?.id ?? null,
        unitUpdating: false,
        softwareNotes: parsed.data.notes?.trim() || parsed.data.reason,
        accountsStatus: "pending",
        accountsReason: null,
        accountsChecklist: {},
        accountsUpdatedByUserId: req.user?.id ?? null,
        updatedAt: now,
      }).where(eq(serviceTicketWorkflowsTable.ticketId, ticketId));
      await appendTicketEvent(tx, ticketId, "software_verification_failed_on_site", workflow.stage, "in_hardware", parsed.data.reason, req.user?.id ?? null);
      return { ticketId, stage: "in_hardware", softwareStatus: "failed" };
    }
    if (workflow.workType === "field_visit" && latestCard?.status === "client_signed_off") {
      await appendJobCardEvent(
        tx,
        latestCard.id,
        "follow_up_required",
        "client_signed_off",
        "client_signed_off",
        `Software verification failed after the visit: ${parsed.data.reason}`,
        req.user?.id ?? null,
      );
      await tx.update(serviceTicketWorkflowsTable).set({
        softwareStatus: "failed",
        softwareUpdatedAt: now,
        softwareVerifiedByUserId: req.user?.id ?? null,
        unitUpdating: false,
        softwareNotes: parsed.data.notes?.trim() || parsed.data.reason,
        accountsStatus: "pending",
        accountsReason: null,
        accountsChecklist: {},
        accountsUpdatedByUserId: req.user?.id ?? null,
        updatedAt: now,
      }).where(eq(serviceTicketWorkflowsTable.ticketId, ticketId));
      await moveTicketStage(
        tx,
        ticketId,
        workflow.stage,
        "awaiting_scheduling",
        "Software verification failed after the signed-off visit; a new follow-up Job Card is required.",
        req.user?.id ?? null,
      );
      await appendTicketEvent(
        tx,
        ticketId,
        "software_follow_up_required",
        workflow.stage,
        "awaiting_scheduling",
        parsed.data.reason,
        req.user?.id ?? null,
      );
      return { ticketId, stage: "awaiting_scheduling", softwareStatus: "failed" };
    }
    return { error: "Software failure must be handled while the Technician is on site or by scheduling a follow-up visit." as const };
  });
  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "Service ticket not found." });
    return res.status(409).json({ error: result.error });
  }
  res.json(result);
});

router.post("/:ticketId/software-exception", async (req, res) => {
  if (!canManageSoftware(req)) return res.status(403).json({ error: "Only a manager or authorised Software user can approve post-visit verification." });
  const ticketId = Number(req.params.ticketId);
  const parsed = softwareExceptionSchema.safeParse(req.body);
  if (!Number.isSafeInteger(ticketId) || ticketId < 1 || !parsed.success) {
    return res.status(400).json({ error: "A reason, named owner, and due time are required.", details: parsed.success ? undefined : parsed.error.issues });
  }
  const [owner] = await db.select({ id: usersTable.id })
    .from(usersTable)
    .where(and(eq(usersTable.id, parsed.data.ownerUserId), eq(usersTable.isArchived, false)))
    .limit(1);
  if (!owner) return res.status(400).json({ error: "Select an active user as the verification owner." });
  const result = await db.transaction(async (tx) => {
    const [workflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, ticketId)).for("update");
    if (!workflow) return { error: "not_found" as const };
    if (workflow.workType !== "field_visit" || workflow.stage !== "software_verification") {
      return { error: "A post-visit exception is only available during field-work Software verification." as const };
    }
    const now = new Date();
    await tx.update(serviceTicketWorkflowsTable).set({
      softwareStatus: "post_visit_pending",
      softwareExceptionReason: parsed.data.reason,
      softwareExceptionOwnerUserId: parsed.data.ownerUserId,
      softwareExceptionDueAt: new Date(parsed.data.dueAt),
      softwareExceptionApprovedByUserId: req.user?.id ?? null,
      softwareExceptionApprovedAt: now,
      updatedAt: now,
    }).where(eq(serviceTicketWorkflowsTable.ticketId, ticketId));
    await moveTicketStage(tx, ticketId, "software_verification", "software_verification_pending", "Post-visit Software verification exception approved.", req.user?.id ?? null);
    await appendTicketEvent(
      tx,
      ticketId,
      "software_exception_approved",
      "software_verification",
      "software_verification_pending",
      `Reason: ${parsed.data.reason}. Owner: ${parsed.data.ownerUserId}. Due: ${parsed.data.dueAt}.`,
      req.user?.id ?? null,
    );
    return { ticketId, stage: "software_verification_pending" };
  });
  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "Service ticket not found." });
    return res.status(409).json({ error: result.error });
  }
  res.json(result);
});

router.post("/:ticketId/software-risk-acceptance", async (req, res) => {
  if (rejectUnlessManager(req, res)) return;
  const ticketId = Number(req.params.ticketId);
  const parsed = softwareRiskAcceptanceSchema.safeParse(req.body);
  if (!Number.isSafeInteger(ticketId) || ticketId < 1 || !parsed.success) {
    return res.status(400).json({ error: "A formal risk-acceptance reason is required.", details: parsed.success ? undefined : parsed.error.issues });
  }
  const result = await db.transaction(async (tx) => {
    const [workflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, ticketId)).for("update");
    if (!workflow) return { error: "not_found" as const };
    if (workflow.stage !== "software_verification_pending" || workflow.softwareStatus !== "post_visit_pending") {
      return { error: "Only an approved post-visit verification can be risk-accepted." as const };
    }
    const now = new Date();
    await tx.update(serviceTicketWorkflowsTable).set({
      softwareStatus: "risk_accepted",
      softwareRiskAcceptanceReason: parsed.data.reason,
      softwareRiskAcceptedByUserId: req.user?.id ?? null,
      softwareRiskAcceptedAt: now,
      updatedAt: now,
    }).where(eq(serviceTicketWorkflowsTable.ticketId, ticketId));
    const cards = await tx.select().from(serviceJobCardsTable)
      .where(eq(serviceJobCardsTable.ticketId, ticketId));
    const signedOff = cards.some((card) => card.status === "client_signed_off");
    const nextStage = signedOff ? "accounts" : "client_signoff";
    await moveTicketStage(tx, ticketId, workflow.stage, nextStage, "Manager accepted the documented Software verification risk.", req.user?.id ?? null);
    await appendTicketEvent(tx, ticketId, "software_risk_accepted", workflow.stage, nextStage, parsed.data.reason, req.user?.id ?? null);
    return { ticketId, stage: nextStage };
  });
  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "Service ticket not found." });
    return res.status(409).json({ error: result.error });
  }
  res.json(result);
});

router.post("/:ticketId/accounts", async (req, res) => {
  if (!canManageAccounts(req)) return res.status(403).json({ error: "Only Accounts or a manager can update Accounts clearance." });
  const ticketId = Number(req.params.ticketId);
  const parsed = accountsUpdateSchema.safeParse(req.body);
  if (!Number.isSafeInteger(ticketId) || ticketId < 1 || !parsed.success) {
    return res.status(400).json({ error: "Provide a valid Accounts disposition.", details: parsed.success ? undefined : parsed.error.issues });
  }
  if (["no_charge", "waived"].includes(parsed.data.status) && !parsed.data.reason?.trim()) {
    return res.status(400).json({ error: "No Charge and Waived require a reason." });
  }
  if (parsed.data.status === "cleared" && !parsed.data.checklist) {
    return res.status(400).json({ error: "Accounts clearance requires confirmation of each applicable billing check." });
  }
  if (parsed.data.status === "waived" && !isManager(req)) {
    return res.status(403).json({ error: "Only Admins or Supervisors can waive Accounts clearance." });
  }
  const result = await db.transaction(async (tx) => {
    const [workflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, ticketId)).for("update");
    if (!workflow) return { error: "not_found" as const };
    if (workflow.stage !== "accounts") return { error: "Ticket is not at the Accounts gate." as const };
    const now = new Date();
    await tx.update(serviceTicketWorkflowsTable).set({
      accountsStatus: parsed.data.status,
      accountsReason: parsed.data.reason?.trim() || null,
      accountsChecklist: parsed.data.checklist ?? {},
      accountsUpdatedByUserId: req.user?.id ?? null,
      updatedAt: now,
    }).where(eq(serviceTicketWorkflowsTable.ticketId, ticketId));
    await appendTicketEvent(
      tx,
      ticketId,
      `accounts_${parsed.data.status}`,
      workflow.stage,
      workflow.stage,
      `Accounts marked ${parsed.data.status}.${parsed.data.reason?.trim() ? ` ${parsed.data.reason.trim()}` : ""}`,
      req.user?.id ?? null,
    );
    return { ticketId, status: parsed.data.status };
  });
  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "Service ticket not found." });
    return res.status(409).json({ error: result.error });
  }
  res.json(result);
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
    if (workflow.stage !== "accounts") {
      return { error: "Complete the work and required verification gates before closure." as const };
    }
    if (workflow.softwareVerificationRequired
      && !["verified", "risk_accepted"].includes(workflow.softwareStatus)) {
      return { error: "Software verification must pass or receive formal manager risk acceptance before closure." as const };
    }
    if (workflow.softwareStatus === "post_visit_pending") {
      return { error: "Software Verification Pending tickets cannot close." as const };
    }
    const cards = await tx.select().from(serviceJobCardsTable)
      .where(eq(serviceJobCardsTable.ticketId, ticketId));
    if (workflow.workType === "field_visit" && !cards.some((card) => card.status === "client_signed_off")) {
      return { error: "Client sign-off is required before field-work closure." as const };
    }
    if (cards.some((card) => (activeCardStatuses as readonly string[]).includes(card.status))) {
      return { error: "All active Job Cards must be resolved before closing the Ticket." as const };
    }
    if (!workflow.accountsStatus || workflow.accountsStatus === "pending") {
      return { error: "Accounts must set Not Required, Cleared, No Charge, or Waived before closure." as const };
    }
    if (["no_charge", "waived"].includes(workflow.accountsStatus) && !workflow.accountsReason?.trim()) {
      return { error: "No Charge and Waived require an audit reason." as const };
    }
    if (workflow.accountsStatus === "cleared") {
      const requiredChecks = ["stockReconciled", "pricingPresent", "recurringBillingHandled", "invoiceIssuedOrScheduled"];
      const checklist = workflow.accountsChecklist ?? {};
      if (requiredChecks.some((key) => !["done", "not_applicable"].includes(checklist[key]))) {
        return { error: "Accounts clearance requires each applicable billing check to be confirmed." as const };
      }
    }
    await tx.update(serviceTicketWorkflowsTable).set({
      resolutionNote: parsed.data.resolutionNote,
      updatedAt: new Date(),
    }).where(eq(serviceTicketWorkflowsTable.ticketId, ticketId));
    await moveTicketStage(tx, ticketId, "accounts", "closed", parsed.data.resolutionNote, req.user?.id ?? null);
    return { ticketId };
  });
  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "Service ticket not found." });
    return res.status(409).json({ error: result.error });
  }
  res.json({ ticketId, stage: "closed" });
});

router.post("/job-cards/:jobCardId/unlock", async (req, res) => {
  if (!isManager(req)) return res.status(403).json({ error: "Only Admins and Supervisors can request a follow-up visit." });
  const jobCardId = Number(req.params.jobCardId);
  const parsed = unlockSchema.safeParse(req.body);
  if (!Number.isSafeInteger(jobCardId) || jobCardId < 1 || !parsed.success) {
    return res.status(400).json({ error: "Provide an unlock reason." });
  }
  const result = await db.transaction(async (tx) => {
    const [jobCard] = await tx.select().from(serviceJobCardsTable)
      .where(eq(serviceJobCardsTable.id, jobCardId)).for("update");
    if (!jobCard) return { error: "not_found" as const };
    if (jobCard.status !== "client_signed_off") return { error: "Only a signed-off visit can be marked for follow-up." as const };
    const [workflow] = await tx.select().from(serviceTicketWorkflowsTable)
      .where(eq(serviceTicketWorkflowsTable.ticketId, jobCard.ticketId)).for("update");
    if (!workflow) return { error: "not_found" as const };
    if (workflow.workType !== "field_visit" || workflow.stage === "closed") {
      return { error: "A follow-up visit can only be requested for an open field-work ticket." as const };
    }
    await appendJobCardEvent(tx, jobCardId, "follow_up_required", "client_signed_off", "client_signed_off", parsed.data.reason, req.user?.id ?? null);
    await moveTicketStage(tx, jobCard.ticketId, workflow.stage, "awaiting_scheduling", `A new follow-up visit is required: ${parsed.data.reason}`, req.user?.id ?? null);
    await tx.update(serviceTicketWorkflowsTable).set({
      softwareStatus: workflow.softwareVerificationRequired ? "pending" : "not_required",
      softwarePlatform: null,
      softwareUpdatedAt: null,
      softwareVerifiedAt: null,
      softwareVerifiedByUserId: null,
      softwareVerificationReason: null,
      softwareExceptionReason: null,
      softwareExceptionOwnerUserId: null,
      softwareExceptionDueAt: null,
      softwareExceptionApprovedByUserId: null,
      softwareExceptionApprovedAt: null,
      softwareRiskAcceptanceReason: null,
      softwareRiskAcceptedByUserId: null,
      softwareRiskAcceptedAt: null,
      unitUpdating: null,
      resolutionNote: null,
      accountsStatus: "pending",
      accountsReason: null,
      accountsChecklist: {},
      updatedAt: new Date(),
    }).where(eq(serviceTicketWorkflowsTable.ticketId, jobCard.ticketId));
    await appendTicketEvent(
      tx,
      jobCard.ticketId,
      "follow_up_required",
      workflow.stage,
      "awaiting_scheduling",
      `A new Job Card is required. Reason: ${parsed.data.reason}`,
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

export default router;
