import { Router, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  max,
  min,
  ne,
  or,
  sql,
  sum,
} from "drizzle-orm";
import { z } from "zod";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import nodemailer from "nodemailer";
import {
  decryptCrmMailCredential,
  encryptCrmMailCredential,
  isCrmMailCredentialEncryptionConfigured,
} from "../lib/crm-mail-credentials";
import {
  agentsTable,
  contactsTable,
  db,
  organizationsTable,
  salesCustomFieldsTable,
  salesCustomerLeadCompaniesTable,
  salesDealCustomFieldValuesTable,
  salesActivitiesTable,
  salesDealAssignmentHistoryTable,
  salesCrmDealStockAllocationsTable,
  salesCrmStockItemsTable,
  salesCrmStockMovementsTable,
  salesCrmStockPriceHistoryTable,
  salesDealsTable,
  salesDealStockAllocationsTable,
  salesDealStageHistoryTable,
  salesGoalsTable,
  salesLeadActivitiesTable,
  salesLeadsTable,
  salesMailAccountsTable,
  salesMailMessagesTable,
  salesMailTemplatesTable,
  salesPipelineStagesTable,
  salesPipelinesTable,
  stockItemsTable,
  usersTable,
  type SalesActivityType,
  type SalesDealStage,
  type SalesGoalPeriod,
  type SalesPipelineStageKind,
} from "@workspace/db";

const router = Router();

const activityTypes = ["call", "meeting", "email", "whatsapp", "site_visit", "follow_up", "quote_sent"] as const satisfies readonly SalesActivityType[];
const goalPeriods = ["weekly", "monthly", "quarterly"] as const satisfies readonly SalesGoalPeriod[];
const pipelineStageKinds = ["active", "won", "lost"] as const satisfies readonly SalesPipelineStageKind[];
const isLeadership = (role: string | undefined) => role === "admin" || role === "supervisor";
const isAdmin = (role: string | undefined) => role === "admin";
const maxDealValue = 9_999_999_999.99;

function calculatePricedStockTotal(
  estimate: number,
  allocations: Array<{ stockItemId: number; quantity: number }>,
  items: Array<Pick<typeof salesCrmStockItemsTable.$inferSelect, "id" | "unitPriceExclVat" | "priceStatus">>,
) {
  const itemsById = new Map(items.map((item) => [item.id, item]));
  let totalCents = 0;
  for (const allocation of allocations) {
    const item = itemsById.get(allocation.stockItemId);
    if (!item || item.priceStatus !== "fixed" || item.unitPriceExclVat === null) return estimate;
    totalCents += Math.round(item.unitPriceExclVat * 100) * allocation.quantity;
  }
  const total = totalCents / 100;
  return Number.isFinite(total) && total <= maxDealValue ? total : estimate;
}

const dealStockAllocationSchema = z.object({
  stockItemId: z.number().int().positive(),
  quantity: z.number().int().positive().max(100_000),
}).strict();

const createDealSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  customerLeadCompanyId: z.number().int().positive().optional(),
  contactId: z.number().int().positive().nullable().optional(),
  ownerAgentId: z.number().int().positive().optional(),
  pipelineId: z.number().int().positive().optional(),
  stageId: z.number().int().positive().optional(),
  title: z.string().trim().min(1).max(240),
  label: z.enum(["New", "Warm Lead", "Hot"]).default("New"),
  vehicleCount: z.number().int().min(0).max(1_000_000),
  stockAllocations: z.array(dealStockAllocationSchema).min(1).max(100),
  value: z.number().finite().min(0).max(9999999999.99).default(0),
  currency: z.literal("ZAR").default("ZAR"),
  expectedCloseDate: z.string().date().nullable().optional(),
}).strict().refine(
  (value) => Boolean(value.organizationId) !== Boolean(value.customerLeadCompanyId),
  { message: "Choose either an existing organization or a customer lead company." },
).refine(
  (value) => new Set(value.stockAllocations.map((allocation) => allocation.stockItemId)).size === value.stockAllocations.length,
  { message: "Each stock item can only be selected once." },
);

const updateDealSchema = z.object({
  title: z.string().trim().min(1).max(240).optional(),
  value: z.number().finite().min(0).max(9999999999.99).optional(),
  contactId: z.number().int().positive().nullable().optional(),
  expectedCloseDate: z.string().date().nullable().optional(),
  label: z.enum(["New", "Warm Lead", "Hot"]).optional(),
  stage: z.string().trim().min(1).max(80).optional(),
  stageId: z.number().int().positive().optional(),
  pipelineId: z.number().int().positive().optional(),
  note: z.string().trim().max(1000).optional(),
}).strict();

const createPipelineSchema = z.object({
  name: z.string().trim().min(1).max(120),
}).strict();

const createPipelineStageSchema = z.object({
  name: z.string().trim().min(1).max(80),
  stageKind: z.enum(["active"]),
  probability: z.number().int().min(0).max(100).default(0),
  rottingDays: z.number().int().positive().nullable().optional(),
}).strict();

const updatePipelineStageSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  probability: z.number().int().min(0).max(100).optional(),
  rottingDays: z.number().int().positive().nullable().optional(),
  position: z.number().int().min(0).optional(),
}).strict();

const createLeadSchema = z.object({
  name: z.string().trim().min(1).max(240),
  company: z.string().trim().min(1).max(240),
  email: z.string().trim().email().max(320).nullable().optional(),
  cellphone: z.string().trim().max(80).nullable().optional(),
  landline: z.string().trim().max(80).nullable().optional(),
  phone: z.string().trim().max(80).nullable().optional(),
  source: z.string().trim().max(120).nullable().optional(),
  vehicleCountEstimate: z.number().int().min(0).max(1_000_000).nullable().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
  ownerAgentId: z.number().int().positive().optional(),
}).strict();

const updateLeadSchema = z.object({
  name: z.string().trim().min(1).max(240).optional(),
  company: z.string().trim().min(1).max(240).optional(),
  email: z.string().trim().email().max(320).nullable().optional(),
  cellphone: z.string().trim().max(80).nullable().optional(),
  landline: z.string().trim().max(80).nullable().optional(),
  source: z.string().trim().max(120).nullable().optional(),
  vehicleCountEstimate: z.number().int().min(0).max(1_000_000).nullable().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
  status: z.enum(["new", "contacted", "qualified", "disqualified"]).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: "Provide at least one lead field to update.",
});

const createLeadActivitySchema = z.object({
  activityType: z.enum(activityTypes),
  subject: z.string().trim().max(240).nullable().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
  occurredAt: z.string().datetime({ offset: true }).optional(),
}).strict();

const convertLeadSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  contactId: z.number().int().positive().nullable().optional(),
  ownerAgentId: z.number().int().positive().optional(),
  pipelineId: z.number().int().positive().optional(),
  stageId: z.number().int().positive().optional(),
  title: z.string().trim().min(1).max(240).optional(),
  label: z.enum(["New", "Warm Lead", "Hot"]).default("New"),
  vehicleCount: z.number().int().min(0).max(1_000_000),
  stockAllocations: z.array(dealStockAllocationSchema).min(1).max(100),
  value: z.number().finite().min(0).max(9999999999.99).default(0),
  expectedCloseDate: z.string().date().nullable().optional(),
}).strict().refine(
  (value) => new Set(value.stockAllocations.map((allocation) => allocation.stockItemId)).size === value.stockAllocations.length,
  { message: "Each stock item can only be selected once." },
);

const customFieldSchema = z.object({
  name: z.string().trim().min(1).max(100),
  fieldType: z.enum(["text", "number", "date", "single_select", "multi_select"]),
  options: z.array(z.string().trim().min(1).max(100)).max(50).default([]),
  isRequired: z.boolean().default(false),
}).strict();

const dealImportRowSchema = z.object({
  title: z.string().trim().min(1).max(240),
  organization: z.string().trim().min(1).max(240),
  label: z.enum(["New", "Warm Lead", "Hot"]).default("New"),
  value: z.number().finite().min(0).max(9999999999.99),
  vehicleCount: z.number().int().min(0).max(1_000_000),
  stockAllocations: z.array(dealStockAllocationSchema).min(1).max(100),
  expectedCloseDate: z.string().date().nullable().optional(),
  ownerAgentId: z.number().int().positive().optional(),
}).strict().refine(
  (value) => new Set(value.stockAllocations.map((allocation) => allocation.stockItemId)).size === value.stockAllocations.length,
  { message: "Each stock item can only be selected once." },
);

const createActivitySchema = z.object({
  dealId: z.number().int().positive().nullable().optional(),
  organizationId: z.number().int().positive().optional(),
  salespersonAgentId: z.number().int().positive().optional(),
  activityType: z.enum(activityTypes),
  subject: z.string().trim().max(240).nullable().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
  durationMinutes: z.number().int().min(0).max(1440).default(0),
  outcome: z.string().trim().max(1000).nullable().optional(),
  nextStep: z.string().trim().min(1).max(1000).nullable().optional(),
  nextStepDueAt: z.string().datetime({ offset: true }).nullable().optional(),
  occurredAt: z.string().datetime({ offset: true }).optional(),
}).strict();

const mailMessageSchema = z.object({
  to: z.array(z.string().trim().email().max(320)).max(50),
  cc: z.array(z.string().trim().email().max(320)).max(50).optional(),
  bcc: z.array(z.string().trim().email().max(320)).max(50).optional(),
  subject: z.string().trim().max(500).default("(No subject)"),
  textBody: z.string().max(100_000).default(""),
  htmlBody: z.string().max(500_000).nullable().optional(),
  dealId: z.number().int().positive().nullable().optional(),
  leadId: z.number().int().positive().nullable().optional(),
  organizationId: z.number().int().positive().nullable().optional(),
  inReplyTo: z.string().trim().max(500).nullable().optional(),
}).strict();

const mailTemplateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  subject: z.string().trim().min(1).max(500),
  bodyText: z.string().trim().min(1).max(100_000),
}).strict();

const mailAccountSchema = z.object({
  emailAddress: z.string().trim().email().max(320),
  smtpUsername: z.string().trim().min(1).max(320),
  smtpPassword: z.string().min(1).max(4096),
  imapUsername: z.string().trim().min(1).max(320),
  imapPassword: z.string().min(1).max(4096),
}).strict();

const crmStockAdjustmentSchema = z.object({
  quantityDelta: z.number().int().min(-1_000_000).max(1_000_000).refine((value) => value !== 0),
  reason: z.string().trim().min(1).max(500),
}).strict();

const crmStockPriceSchema = z.object({
  priceStatus: z.enum(["fixed", "on_request", "not_listed"]),
  unitPriceExclVat: z.number().finite().min(0).max(maxDealValue).nullable(),
  reason: z.string().trim().min(1).max(500),
}).strict().refine(
  (value) => value.priceStatus === "fixed"
    ? value.unitPriceExclVat !== null
      && Math.abs(value.unitPriceExclVat * 100 - Math.round(value.unitPriceExclVat * 100)) < 0.000001
    : value.unitPriceExclVat === null,
  { message: "A fixed price must have a value to two decimal places; other price statuses must not have a value." },
);

const createGoalSchema = z.object({
  agentId: z.number().int().positive().optional(),
  period: z.enum(goalPeriods),
  periodStart: z.string().date(),
  periodEnd: z.string().date(),
  targetActivities: z.number().int().min(0).max(100000),
  targetDealsCreated: z.number().int().min(0).max(100000),
  targetDealsWon: z.number().int().min(0).max(100000),
  targetValue: z.number().finite().min(0).max(9999999999.99),
}).strict();

function actorId(req: Express.Request): string {
  if (!req.user?.id) throw new Error("Authenticated user identity is unavailable.");
  return req.user.id;
}

function rejectSalespersonOverrides(req: Express.Request, body: Record<string, unknown>, fields: string[]) {
  if (!req.isSalesperson) return null;
  const field = fields.find((name) => Object.prototype.hasOwnProperty.call(body, name));
  return field ? `${field} is not allowed; ownership is derived from your account.` : null;
}

async function findActiveSalesperson(agentId: number) {
  const [agent] = await db.select({
    id: agentsTable.id,
    name: agentsTable.name,
    email: agentsTable.email,
    isSalesperson: agentsTable.isSalesperson,
    isArchived: agentsTable.isArchived,
  }).from(agentsTable).where(eq(agentsTable.id, agentId)).limit(1);
  return agent && agent.isSalesperson && !agent.isArchived ? agent : null;
}

async function resolveOwnerAgentId(req: Express.Request, requestedId?: number) {
  if (req.isSalesperson) {
    if (!req.agent || req.agent.isArchived || !req.agent.isSalesperson) return { error: "Salesperson profile is unavailable." as const };
    return { agentId: req.agent.id };
  }

  if (requestedId) {
    const agent = await findActiveSalesperson(requestedId);
    if (!agent) return { error: "Choose an active salesperson." as const };
    return { agentId: agent.id };
  }

  if (req.agent?.isSalesperson && !req.agent.isArchived) return { agentId: req.agent.id };
  return { error: "ownerAgentId is required." as const };
}

function sastDateParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { year: Number(values.year), month: Number(values.month), day: Number(values.day) };
}

function dateString({ year, month, day }: { year: number; month: number; day: number }) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function shiftCalendarDate(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return dateString({ year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() });
}

function sastMidnight(date: string) {
  return new Date(`${date}T00:00:00+02:00`);
}

function getSastPeriodBounds(period: SalesGoalPeriod, reference = new Date()) {
  const local = sastDateParts(reference);
  const today = dateString(local);
  let start = today;

  if (period === "weekly") {
    const dayOfWeek = new Date(Date.UTC(local.year, local.month - 1, local.day)).getUTCDay();
    start = shiftCalendarDate(today, -(dayOfWeek === 0 ? 6 : dayOfWeek - 1));
  } else if (period === "monthly") {
    start = `${local.year}-${String(local.month).padStart(2, "0")}-01`;
  } else {
    const firstMonth = Math.floor((local.month - 1) / 3) * 3 + 1;
    start = `${local.year}-${String(firstMonth).padStart(2, "0")}-01`;
  }

  const endExclusiveDate = period === "weekly"
    ? shiftCalendarDate(start, 7)
    : period === "monthly"
      ? (() => {
        const [year, month] = start.split("-").map(Number);
        const next = new Date(Date.UTC(year, month, 1));
        return dateString({ year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: 1 });
      })()
      : (() => {
        const [year, month] = start.split("-").map(Number);
        const next = new Date(Date.UTC(year, month - 1 + 3, 1));
        return dateString({ year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: 1 });
      })();

  return {
    startDate: start,
    endDate: shiftCalendarDate(endExclusiveDate, -1),
    startInclusive: sastMidnight(start),
    endExclusive: sastMidnight(endExclusiveDate),
  };
}

function getSastMonthBounds(month: string) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) return null;
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  const startDate = `${match[1]}-${match[2]}-01`;
  const nextMonth = new Date(Date.UTC(year, monthNumber, 1));
  const endExclusiveDate = dateString({
    year: nextMonth.getUTCFullYear(),
    month: nextMonth.getUTCMonth() + 1,
    day: 1,
  });
  return {
    startDate,
    endDate: shiftCalendarDate(endExclusiveDate, -1),
    startInclusive: sastMidnight(startDate),
    endExclusive: sastMidnight(endExclusiveDate),
  };
}

function getCustomSastBounds(periodStart: string, periodEnd: string) {
  return {
    startInclusive: sastMidnight(periodStart),
    endExclusive: sastMidnight(shiftCalendarDate(periodEnd, 1)),
  };
}

function validGoalRange(period: SalesGoalPeriod, start: string, end: string) {
  const bounds = getSastPeriodBounds(period, sastMidnight(start));
  return bounds.startDate === start && bounds.endDate === end;
}

function validStageMove(
  from: typeof salesPipelineStagesTable.$inferSelect,
  to: typeof salesPipelineStagesTable.$inferSelect,
  role: string | undefined,
  note?: string,
) {
  if (from.id === to.id) return "The deal is already in that stage.";
  if (from.stageKind !== "active" && to.stageKind !== "active") {
    return "Won and Lost deals must be reopened to an active stage before changing outcome.";
  }
  if (from.stageKind !== "active") {
    if (!isLeadership(role)) return "Only Admins and Supervisors can reopen a closed deal.";
    if (!note?.trim()) return "A reason is required to reopen a closed deal.";
  } else if (to.stageKind === "active" && to.position < from.position && !note?.trim()) {
    return "A note is required when moving a deal to an earlier stage.";
  }
  return null;
}

function stageKey(name: string) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `${slug || "stage"}-${randomUUID().slice(0, 8)}`;
}

function validateCustomFieldValue(
  field: typeof salesCustomFieldsTable.$inferSelect,
  value: unknown,
) {
  if (value === null || value === undefined || value === "") {
    return field.isRequired ? `${field.name} is required.` : null;
  }
  if (field.fieldType === "text" || field.fieldType === "date") {
    if (typeof value !== "string") return `${field.name} must be text.`;
    if (field.fieldType === "date" && !z.string().date().safeParse(value).success) return `${field.name} must be a valid date.`;
  } else if (field.fieldType === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) return `${field.name} must be a number.`;
  } else if (field.fieldType === "single_select") {
    if (typeof value !== "string" || !field.options.includes(value)) return `Choose a valid ${field.name} option.`;
  } else if (field.fieldType === "multi_select") {
    if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string" || !field.options.includes(entry))) {
      return `Choose valid ${field.name} options.`;
    }
  }
  return null;
}

async function serializeDeals(rows: Array<typeof salesDealsTable.$inferSelect>) {
  if (rows.length === 0) return [];
  const orgIds = [...new Set(rows.map((row) => row.organizationId).filter((id): id is number => id !== null))];
  const customerLeadCompanyIds = [...new Set(rows.map((row) => row.customerLeadCompanyId).filter((id): id is number => id !== null))];
  const contactIds = [...new Set(rows.map((row) => row.contactId).filter((id): id is number => id !== null))];
  const ownerIds = [...new Set(rows.map((row) => row.ownerAgentId))];
  const creatorIds = [...new Set(rows.map((row) => row.createdByUserId).filter((id): id is string => id !== null))];
  const dealIds = rows.map((row) => row.id);
  const pipelineIds = [...new Set(rows.map((row) => row.pipelineId))];
  const stageIds = [...new Set(rows.map((row) => row.pipelineStageId))];
  const [orgs, customerLeadCompanies, contacts, owners, creators, pipelines, pipelineStages, lastActivityStats, upcomingFollowUps, stageHistory, legacyStockAllocations, crmStockAllocations] = await Promise.all([
    orgIds.length
      ? db.select({ id: organizationsTable.id, name: organizationsTable.name, isArchived: organizationsTable.isArchived })
        .from(organizationsTable).where(inArray(organizationsTable.id, orgIds))
      : Promise.resolve([]),
    customerLeadCompanyIds.length
      ? db.select({
        id: salesCustomerLeadCompaniesTable.id,
        name: salesCustomerLeadCompaniesTable.name,
      }).from(salesCustomerLeadCompaniesTable)
        .where(inArray(salesCustomerLeadCompaniesTable.id, customerLeadCompanyIds))
      : Promise.resolve([]),
    contactIds.length
      ? db.select({ id: contactsTable.id, name: contactsTable.name }).from(contactsTable).where(inArray(contactsTable.id, contactIds))
      : Promise.resolve([]),
    db.select({ id: agentsTable.id, name: agentsTable.name, isArchived: agentsTable.isArchived })
      .from(agentsTable).where(inArray(agentsTable.id, ownerIds)),
    creatorIds.length
      ? db.select({ id: usersTable.id, firstName: usersTable.firstName, lastName: usersTable.lastName, email: usersTable.email })
        .from(usersTable).where(inArray(usersTable.id, creatorIds))
      : Promise.resolve([]),
    db.select({ id: salesPipelinesTable.id, name: salesPipelinesTable.name, isArchived: salesPipelinesTable.isArchived })
      .from(salesPipelinesTable).where(inArray(salesPipelinesTable.id, pipelineIds)),
    db.select().from(salesPipelineStagesTable).where(inArray(salesPipelineStagesTable.id, stageIds)),
    db.select({
      dealId: salesActivitiesTable.dealId,
      lastActivityAt: max(salesActivitiesTable.occurredAt),
    }).from(salesActivitiesTable)
      .where(inArray(salesActivitiesTable.dealId, dealIds))
      .groupBy(salesActivitiesTable.dealId),
    db.select({
      dealId: salesActivitiesTable.dealId,
      nextStepDueAt: min(salesActivitiesTable.nextStepDueAt),
    }).from(salesActivitiesTable)
      .where(and(
        inArray(salesActivitiesTable.dealId, dealIds),
        isNotNull(salesActivitiesTable.nextStepDueAt),
        gte(salesActivitiesTable.nextStepDueAt, new Date()),
      ))
      .groupBy(salesActivitiesTable.dealId),
    db.select({
      dealId: salesDealStageHistoryTable.dealId,
      toPipelineStageId: salesDealStageHistoryTable.toPipelineStageId,
      changedAt: salesDealStageHistoryTable.changedAt,
    }).from(salesDealStageHistoryTable)
      .where(inArray(salesDealStageHistoryTable.dealId, dealIds))
      .orderBy(desc(salesDealStageHistoryTable.changedAt), desc(salesDealStageHistoryTable.id)),
    db.select({
      dealId: salesDealStockAllocationsTable.dealId,
      stockItemId: salesDealStockAllocationsTable.stockItemId,
      quantity: salesDealStockAllocationsTable.quantity,
      name: stockItemsTable.name,
      sku: stockItemsTable.sku,
      unit: stockItemsTable.unit,
    }).from(salesDealStockAllocationsTable)
      .innerJoin(stockItemsTable, eq(salesDealStockAllocationsTable.stockItemId, stockItemsTable.id))
      .where(inArray(salesDealStockAllocationsTable.dealId, dealIds))
      .orderBy(asc(salesDealStockAllocationsTable.id)),
    db.select({
      dealId: salesCrmDealStockAllocationsTable.dealId,
      stockItemId: salesCrmDealStockAllocationsTable.stockItemId,
      quantity: salesCrmDealStockAllocationsTable.quantity,
      name: salesCrmStockItemsTable.name,
      sku: salesCrmStockItemsTable.code,
      unit: salesCrmStockItemsTable.unit,
    }).from(salesCrmDealStockAllocationsTable)
      .innerJoin(salesCrmStockItemsTable, eq(salesCrmDealStockAllocationsTable.stockItemId, salesCrmStockItemsTable.id))
      .where(inArray(salesCrmDealStockAllocationsTable.dealId, dealIds))
      .orderBy(asc(salesCrmDealStockAllocationsTable.id)),
  ]);
  const stockAllocations = [
    ...legacyStockAllocations.map((allocation) => ({ ...allocation, stockSource: "legacy" as const })),
    ...crmStockAllocations.map((allocation) => ({ ...allocation, stockSource: "crm" as const })),
  ];
  const orgMap = new Map(orgs.map((row) => [row.id, row]));
  const customerLeadCompanyMap = new Map(customerLeadCompanies.map((row) => [row.id, row]));
  const contactMap = new Map(contacts.map((row) => [row.id, row]));
  const ownerMap = new Map(owners.map((row) => [row.id, row]));
  const creatorMap = new Map(creators.map((row) => [row.id, row]));
  const pipelineMap = new Map(pipelines.map((row) => [row.id, row]));
  const pipelineStageMap = new Map(pipelineStages.map((row) => [row.id, row]));
  const lastActivityMap = new Map(lastActivityStats.filter((row) => row.dealId !== null).map((row) => [row.dealId, row.lastActivityAt]));
  const followUpMap = new Map(upcomingFollowUps.filter((row) => row.dealId !== null).map((row) => [row.dealId, row.nextStepDueAt]));
  const stockAllocationsByDealId = new Map<number, typeof stockAllocations>();
  for (const allocation of stockAllocations) {
    const current = stockAllocationsByDealId.get(allocation.dealId) ?? [];
    current.push(allocation);
    stockAllocationsByDealId.set(allocation.dealId, current);
  }
  const currentStageByDealId = new Map(rows.map((row) => [row.id, row.pipelineStageId]));
  const stageEnteredAtMap = new Map<number, Date>();
  for (const entry of stageHistory) {
    if (
      entry.toPipelineStageId === currentStageByDealId.get(entry.dealId)
      && !stageEnteredAtMap.has(entry.dealId)
    ) {
      stageEnteredAtMap.set(entry.dealId, entry.changedAt);
    }
  }

  return rows.map((row) => {
    const creator = row.createdByUserId ? creatorMap.get(row.createdByUserId) : null;
    return {
      ...row,
      expectedCloseDate: row.expectedCloseDate,
      stockAllocations: stockAllocationsByDealId.get(row.id) ?? [],
      organization: row.organizationId ? orgMap.get(row.organizationId) ?? null : null,
      customerLeadCompany: row.customerLeadCompanyId ? customerLeadCompanyMap.get(row.customerLeadCompanyId) ?? null : null,
      contact: row.contactId ? contactMap.get(row.contactId) ?? null : null,
      owner: ownerMap.get(row.ownerAgentId) ?? null,
      pipeline: pipelineMap.get(row.pipelineId) ?? null,
      stageName: pipelineStageMap.get(row.pipelineStageId)?.name ?? row.stage,
      stageKind: pipelineStageMap.get(row.pipelineStageId)?.stageKind ?? "active",
      stagePosition: pipelineStageMap.get(row.pipelineStageId)?.position ?? 0,
      stageProbability: pipelineStageMap.get(row.pipelineStageId)?.probability ?? 0,
      stageRottingDays: pipelineStageMap.get(row.pipelineStageId)?.rottingDays ?? null,
      stageEnteredAt: (stageEnteredAtMap.get(row.id) ?? row.createdAt).toISOString(),
      createdBy: creator ? {
        id: creator.id,
        name: [creator.firstName, creator.lastName].filter(Boolean).join(" ") || creator.email || "Unknown user",
        email: creator.email,
      } : null,
      ownerArchived: ownerMap.get(row.ownerAgentId)?.isArchived ?? false,
      lastActivityAt: lastActivityMap.get(row.id)?.toISOString() ?? null,
      nextStepDueAt: followUpMap.get(row.id)?.toISOString() ?? null,
    };
  });
}

async function serializeLeads(rows: Array<typeof salesLeadsTable.$inferSelect>) {
  if (rows.length === 0) return [];
  const ownerIds = [...new Set(rows.map((row) => row.ownerAgentId))];
  const organizationIds = [...new Set(rows.map((row) => row.organizationId).filter((id): id is number => id !== null))];
  const customerLeadCompanyIds = [...new Set(rows.map((row) => row.customerLeadCompanyId).filter((id): id is number => id !== null))];
  const contactIds = [...new Set(rows.map((row) => row.contactId).filter((id): id is number => id !== null))];
  const leadIds = rows.map((row) => row.id);
  const [owners, organizations, customerLeadCompanies, contacts, activityStats] = await Promise.all([
    db.select({ id: agentsTable.id, name: agentsTable.name, isArchived: agentsTable.isArchived })
      .from(agentsTable).where(inArray(agentsTable.id, ownerIds)),
    organizationIds.length
      ? db.select({ id: organizationsTable.id, name: organizationsTable.name, isArchived: organizationsTable.isArchived })
        .from(organizationsTable).where(inArray(organizationsTable.id, organizationIds))
      : Promise.resolve([]),
    customerLeadCompanyIds.length
      ? db.select({ id: salesCustomerLeadCompaniesTable.id, name: salesCustomerLeadCompaniesTable.name })
        .from(salesCustomerLeadCompaniesTable).where(inArray(salesCustomerLeadCompaniesTable.id, customerLeadCompanyIds))
      : Promise.resolve([]),
    contactIds.length
      ? db.select({ id: contactsTable.id, name: contactsTable.name }).from(contactsTable).where(inArray(contactsTable.id, contactIds))
      : Promise.resolve([]),
    db.select({
      leadId: salesLeadActivitiesTable.leadId,
      count: count(),
      lastActivityAt: max(salesLeadActivitiesTable.occurredAt),
    }).from(salesLeadActivitiesTable)
      .where(inArray(salesLeadActivitiesTable.leadId, leadIds))
      .groupBy(salesLeadActivitiesTable.leadId),
  ]);
  const ownerMap = new Map(owners.map((row) => [row.id, row]));
  const organizationMap = new Map(organizations.map((row) => [row.id, row]));
  const customerLeadCompanyMap = new Map(customerLeadCompanies.map((row) => [row.id, row]));
  const contactMap = new Map(contacts.map((row) => [row.id, row]));
  const activityMap = new Map(activityStats.map((row) => [row.leadId, row]));
  return rows.map((row) => ({
    ...row,
    owner: ownerMap.get(row.ownerAgentId) ?? null,
    organization: row.organizationId ? organizationMap.get(row.organizationId) ?? null : null,
    customerLeadCompany: row.customerLeadCompanyId ? customerLeadCompanyMap.get(row.customerLeadCompanyId) ?? null : null,
    contact: row.contactId ? contactMap.get(row.contactId) ?? null : null,
    activityCount: Number(activityMap.get(row.id)?.count ?? 0),
    lastActivityAt: activityMap.get(row.id)?.lastActivityAt?.toISOString() ?? null,
  }));
}

router.get("/access", (req, res) => {
  res.json({
    role: req.user?.role ?? null,
    isSalesperson: req.isSalesperson ?? false,
    agentId: req.agent?.id ?? null,
    canViewAll: isLeadership(req.user?.role),
  });
});

router.get("/pipelines", async (req, res) => {
  const includeArchived = req.query.includeArchived === "true";
  if (includeArchived && !isLeadership(req.user?.role)) {
    return res.status(403).json({ error: "Archived pipelines are not available to this account." });
  }
  const pipelines = await db.select().from(salesPipelinesTable)
    .where(includeArchived ? undefined : eq(salesPipelinesTable.isArchived, false))
    .orderBy(desc(salesPipelinesTable.isDefault), asc(salesPipelinesTable.name));
  const ids = pipelines.map((pipeline) => pipeline.id);
  const stageRows = ids.length
    ? await db.select().from(salesPipelineStagesTable)
      .where(and(inArray(salesPipelineStagesTable.pipelineId, ids), includeArchived ? undefined : eq(salesPipelineStagesTable.isArchived, false)))
      .orderBy(asc(salesPipelineStagesTable.position))
    : [];
  res.json({
    data: pipelines.map((pipeline) => ({
      ...pipeline,
      stages: stageRows.filter((stage) => stage.pipelineId === pipeline.id),
    })),
  });
});

router.post("/pipelines", async (req, res) => {
  if (!isAdmin(req.user?.role)) return res.status(403).json({ error: "Only Admins can create pipelines." });
  const parsed = createPipelineSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "A pipeline name is required.", details: parsed.error.issues });
  const pipeline = await db.transaction(async (tx) => {
    const [created] = await tx.insert(salesPipelinesTable).values({
      name: parsed.data.name,
      createdByUserId: actorId(req),
    }).returning();
    const definitions = [
      { name: "Qualified", stageKey: "qualified", stageKind: "active" as const, probability: 50 },
      { name: "Demo Scheduled", stageKey: "demo-scheduled", stageKind: "active" as const, probability: 75 },
      { name: "Proposal Made", stageKey: "proposal-made", stageKind: "active" as const, probability: 90 },
      { name: "Invoice", stageKey: "invoice", stageKind: "active" as const, probability: 95 },
      { name: "Won", stageKey: "won", stageKind: "won" as const, probability: 100 },
      { name: "Lost", stageKey: "lost", stageKind: "lost" as const, probability: 0 },
    ];
    const stages = await tx.insert(salesPipelineStagesTable).values(definitions.map((stage, position) => ({
      pipelineId: created.id,
      ...stage,
      position,
    }))).returning();
    return { ...created, stages };
  });
  res.status(201).json({ data: pipeline });
});

router.patch("/pipelines/:id", async (req, res) => {
  if (!isAdmin(req.user?.role)) return res.status(403).json({ error: "Only Admins can update pipelines." });
  const id = Number(req.params.id);
  const parsed = createPipelineSchema.safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) {
    return res.status(400).json({ error: "A valid pipeline id and name are required." });
  }
  const [pipeline] = await db.update(salesPipelinesTable)
    .set({ name: parsed.data.name, updatedAt: new Date() })
    .where(and(eq(salesPipelinesTable.id, id), eq(salesPipelinesTable.isArchived, false)))
    .returning();
  if (!pipeline) return res.status(404).json({ error: "Pipeline not found." });
  res.json({ data: pipeline });
});

router.post("/pipelines/:id/stages", async (req, res) => {
  if (!isAdmin(req.user?.role)) return res.status(403).json({ error: "Only Admins can add pipeline stages." });
  const pipelineId = Number(req.params.id);
  const parsed = createPipelineStageSchema.safeParse(req.body);
  if (!Number.isSafeInteger(pipelineId) || pipelineId < 1 || !parsed.success) {
    return res.status(400).json({ error: "A valid pipeline and active stage name are required.", details: parsed.success ? undefined : parsed.error.issues });
  }
  const result = await db.transaction(async (tx) => {
    const [pipeline] = await tx.select({ id: salesPipelinesTable.id })
      .from(salesPipelinesTable)
      .where(and(eq(salesPipelinesTable.id, pipelineId), eq(salesPipelinesTable.isArchived, false)))
      .for("update");
    if (!pipeline) return { error: "not_found" as const };
    const allStages = await tx.select().from(salesPipelineStagesTable)
      .where(eq(salesPipelineStagesTable.pipelineId, pipelineId))
      .orderBy(asc(salesPipelineStagesTable.position));
    const existing = allStages.filter((stage) => !stage.isArchived);
    const position = existing.find((stage) => stage.stageKind !== "active")?.position ?? existing.length;
    const offset = allStages.length + 100;
    for (const stage of allStages.filter((item) => item.position >= position)) {
      await tx.update(salesPipelineStagesTable).set({ position: stage.position + offset }).where(eq(salesPipelineStagesTable.id, stage.id));
    }
    for (const stage of allStages.filter((item) => item.position >= position)) {
      await tx.update(salesPipelineStagesTable).set({ position: stage.position - offset + 1 }).where(eq(salesPipelineStagesTable.id, stage.id));
    }
    const [created] = await tx.insert(salesPipelineStagesTable).values({
      pipelineId,
      name: parsed.data.name,
      stageKey: stageKey(parsed.data.name),
      stageKind: "active",
      position,
      probability: parsed.data.probability,
      rottingDays: parsed.data.rottingDays ?? null,
    }).returning();
    return { stage: created };
  });
  if ("error" in result) return res.status(404).json({ error: "Pipeline not found." });
  res.status(201).json({ data: result.stage });
});

router.patch("/pipelines/:id/stages/reorder", async (req, res) => {
  if (!isAdmin(req.user?.role)) return res.status(403).json({ error: "Only Admins can reorder pipeline stages." });
  const pipelineId = Number(req.params.id);
  const parsed = z.object({ stageIds: z.array(z.number().int().positive()).min(1).max(100) }).strict().safeParse(req.body);
  if (!Number.isSafeInteger(pipelineId) || pipelineId < 1 || !parsed.success) {
    return res.status(400).json({ error: "A valid pipeline and ordered stage id list are required." });
  }
  const result = await db.transaction(async (tx) => {
    const rows = await tx.select().from(salesPipelineStagesTable)
      .where(and(eq(salesPipelineStagesTable.pipelineId, pipelineId), eq(salesPipelineStagesTable.isArchived, false)))
      .orderBy(asc(salesPipelineStagesTable.position))
      .for("update");
    const requestedIds = parsed.data.stageIds;
    if (rows.length !== requestedIds.length || new Set(requestedIds).size !== requestedIds.length
      || rows.some((row) => !requestedIds.includes(row.id))) {
      return { error: "invalid_ids" as const };
    }
    const ordered = requestedIds.map((id) => rows.find((row) => row.id === id)!);
    if (ordered[0]?.stageKind !== "active" || ordered[ordered.length - 2]?.stageKind !== "won" || ordered[ordered.length - 1]?.stageKind !== "lost") {
      return { error: "terminal_order" as const };
    }
    const offset = rows.length + 100;
    for (const row of rows) {
      await tx.update(salesPipelineStagesTable).set({ position: row.position + offset }).where(eq(salesPipelineStagesTable.id, row.id));
    }
    for (const [position, row] of ordered.entries()) {
      await tx.update(salesPipelineStagesTable).set({ position, updatedAt: new Date() }).where(eq(salesPipelineStagesTable.id, row.id));
    }
    return { stages: ordered };
  });
  if ("error" in result) {
    const message = result.error === "terminal_order"
      ? "Won and Lost must remain the final two pipeline stages, in that order."
      : "Provide every active pipeline stage exactly once.";
    return res.status(400).json({ error: message });
  }
  res.json({ data: result.stages });
});

router.patch("/pipelines/:id/stages/:stageId", async (req, res) => {
  if (!isAdmin(req.user?.role)) return res.status(403).json({ error: "Only Admins can update pipeline stages." });
  const pipelineId = Number(req.params.id);
  const stageId = Number(req.params.stageId);
  const parsed = updatePipelineStageSchema.safeParse(req.body);
  if (!Number.isSafeInteger(pipelineId) || pipelineId < 1 || !Number.isSafeInteger(stageId) || stageId < 1
    || !parsed.success || Object.keys(parsed.data ?? {}).length === 0 || parsed.data.position !== undefined) {
    return res.status(400).json({ error: "Provide valid pipeline stage fields.", details: parsed.success ? undefined : parsed.error.issues });
  }
  const [stage] = await db.update(salesPipelineStagesTable)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(and(
      eq(salesPipelineStagesTable.id, stageId),
      eq(salesPipelineStagesTable.pipelineId, pipelineId),
      eq(salesPipelineStagesTable.isArchived, false),
    ))
    .returning();
  if (!stage) return res.status(404).json({ error: "Pipeline stage not found." });
  res.json({ data: stage });
});

router.patch("/pipelines/:id/stages/:stageId/archive", async (req, res) => {
  if (!isAdmin(req.user?.role)) return res.status(403).json({ error: "Only Admins can archive pipeline stages." });
  const pipelineId = Number(req.params.id);
  const stageId = Number(req.params.stageId);
  if (!Number.isSafeInteger(pipelineId) || pipelineId < 1 || !Number.isSafeInteger(stageId) || stageId < 1) {
    return res.status(400).json({ error: "Invalid pipeline or stage id." });
  }
  const result = await db.transaction(async (tx) => {
    const [stage] = await tx.select().from(salesPipelineStagesTable)
      .where(and(eq(salesPipelineStagesTable.id, stageId), eq(salesPipelineStagesTable.pipelineId, pipelineId)))
      .for("update");
    if (!stage) return { error: "not_found" as const };
    if (stage.stageKind !== "active") return { error: "terminal" as const };
    const [used] = await tx.select({ total: count() }).from(salesDealsTable)
      .where(eq(salesDealsTable.pipelineStageId, stageId));
    if (Number(used.total) > 0) return { error: "in_use" as const };
    const [activeCount] = await tx.select({ total: count() }).from(salesPipelineStagesTable)
      .where(and(eq(salesPipelineStagesTable.pipelineId, pipelineId), eq(salesPipelineStagesTable.stageKind, "active"), eq(salesPipelineStagesTable.isArchived, false)));
    if (Number(activeCount.total) <= 1) return { error: "last_active" as const };
    const [maximum] = await tx.select({ position: max(salesPipelineStagesTable.position) })
      .from(salesPipelineStagesTable).where(eq(salesPipelineStagesTable.pipelineId, pipelineId));
    const [archived] = await tx.update(salesPipelineStagesTable).set({
      isArchived: true,
      position: Number(maximum.position ?? stage.position) + 1,
      updatedAt: new Date(),
    })
      .where(eq(salesPipelineStagesTable.id, stageId)).returning();
    return { stage: archived };
  });
  if ("error" in result) {
    const message = result.error === "not_found"
      ? "Pipeline stage not found."
      : result.error === "terminal"
        ? "Won and Lost stages cannot be archived."
        : result.error === "in_use"
          ? "Move or archive deals in this stage before archiving it."
          : "A pipeline must retain at least one active stage.";
    return res.status(result.error === "not_found" ? 404 : 409).json({ error: message });
  }
  res.json({ data: result.stage });
});

router.get("/options", async (req, res) => {
  const [organizations, customerLeadCompanies, contacts, agents, stockItems] = await Promise.all([
    db.select({ id: organizationsTable.id, name: organizationsTable.name })
      .from(organizationsTable).where(eq(organizationsTable.isArchived, false)).orderBy(asc(organizationsTable.name)),
    db.selectDistinct({
      id: salesCustomerLeadCompaniesTable.id,
      name: salesCustomerLeadCompaniesTable.name,
    }).from(salesCustomerLeadCompaniesTable)
      .innerJoin(salesLeadsTable, eq(salesLeadsTable.customerLeadCompanyId, salesCustomerLeadCompaniesTable.id))
      .where(and(
        isNull(salesCustomerLeadCompaniesTable.convertedOrganizationId),
        eq(salesLeadsTable.isArchived, false),
        ne(salesLeadsTable.status, "disqualified"),
        req.isSalesperson && req.agent ? eq(salesLeadsTable.ownerAgentId, req.agent.id) : undefined,
      ))
      .orderBy(asc(salesCustomerLeadCompaniesTable.name)),
    db.select({ id: contactsTable.id, name: contactsTable.name, organizationId: contactsTable.organizationId })
      .from(contactsTable).orderBy(asc(contactsTable.name)),
    req.isSalesperson && req.agent
      ? db.select({ id: agentsTable.id, name: agentsTable.name, email: agentsTable.email })
        .from(agentsTable).where(eq(agentsTable.id, req.agent.id))
      : db.select({ id: agentsTable.id, name: agentsTable.name, email: agentsTable.email })
        .from(agentsTable)
        .where(and(eq(agentsTable.isSalesperson, true), eq(agentsTable.isArchived, false)))
        .orderBy(asc(agentsTable.name)),
    db.select({
      id: salesCrmStockItemsTable.id,
      name: salesCrmStockItemsTable.name,
      sku: salesCrmStockItemsTable.code,
      code: salesCrmStockItemsTable.code,
      category: salesCrmStockItemsTable.category,
      itemType: salesCrmStockItemsTable.itemType,
      unit: salesCrmStockItemsTable.unit,
      quantityOnHand: salesCrmStockItemsTable.quantityOnHand,
      unitPriceExclVat: salesCrmStockItemsTable.unitPriceExclVat,
      priceStatus: salesCrmStockItemsTable.priceStatus,
    }).from(salesCrmStockItemsTable).where(and(
      eq(salesCrmStockItemsTable.isDiscontinued, false),
    )).orderBy(asc(salesCrmStockItemsTable.name)),
  ]);
  res.json({ organizations, customerLeadCompanies, contacts, agents, stockItems });
});

router.get("/crm-stock", async (_req, res) => {
  const items = await db.select().from(salesCrmStockItemsTable)
    .orderBy(asc(salesCrmStockItemsTable.category), asc(salesCrmStockItemsTable.code));
  res.json({ data: items });
});

router.get("/crm-stock/items/:id/price-history", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ error: "Invalid CRM stock item." });
  }
  const item = await db.select({
    id: salesCrmStockItemsTable.id,
    code: salesCrmStockItemsTable.code,
    name: salesCrmStockItemsTable.name,
  }).from(salesCrmStockItemsTable)
    .where(eq(salesCrmStockItemsTable.id, id))
    .limit(1);
  if (!item.length) return res.status(404).json({ error: "CRM stock item not found." });
  const history = await db.select({
    id: salesCrmStockPriceHistoryTable.id,
    previousUnitPriceExclVat: salesCrmStockPriceHistoryTable.previousUnitPriceExclVat,
    previousPriceStatus: salesCrmStockPriceHistoryTable.previousPriceStatus,
    newUnitPriceExclVat: salesCrmStockPriceHistoryTable.newUnitPriceExclVat,
    newPriceStatus: salesCrmStockPriceHistoryTable.newPriceStatus,
    reason: salesCrmStockPriceHistoryTable.reason,
    recordedByUserId: salesCrmStockPriceHistoryTable.recordedByUserId,
    createdAt: salesCrmStockPriceHistoryTable.createdAt,
  }).from(salesCrmStockPriceHistoryTable)
    .where(eq(salesCrmStockPriceHistoryTable.stockItemId, id))
    .orderBy(desc(salesCrmStockPriceHistoryTable.createdAt), desc(salesCrmStockPriceHistoryTable.id));
  res.json({
    data: {
      item: item[0],
      history: history.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
    },
  });
});

router.patch("/crm-stock/items/:id/price", async (req, res) => {
  if (!isLeadership(req.user?.role)) {
    return res.status(403).json({ error: "Only Admins and Supervisors can adjust CRM catalog prices." });
  }
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ error: "Invalid CRM stock item." });
  }
  const parsed = crmStockPriceSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: "Enter a valid selling price or price status and a reason for the change.",
      details: parsed.error.issues,
    });
  }

  const result = await db.transaction(async (tx) => {
    const [item] = await tx.select({
      id: salesCrmStockItemsTable.id,
      isDiscontinued: salesCrmStockItemsTable.isDiscontinued,
      unitPriceExclVat: salesCrmStockItemsTable.unitPriceExclVat,
      priceStatus: salesCrmStockItemsTable.priceStatus,
    }).from(salesCrmStockItemsTable)
      .where(eq(salesCrmStockItemsTable.id, id))
      .for("update")
      .limit(1);
    if (!item) return { error: "not_found" as const };
    if (item.isDiscontinued) return { error: "discontinued" as const };
    if (
      item.priceStatus === parsed.data.priceStatus
      && item.unitPriceExclVat === parsed.data.unitPriceExclVat
    ) {
      return { error: "unchanged" as const };
    }

    const [updated] = await tx.update(salesCrmStockItemsTable)
      .set({
        unitPriceExclVat: parsed.data.unitPriceExclVat,
        priceStatus: parsed.data.priceStatus,
        updatedAt: new Date(),
      })
      .where(eq(salesCrmStockItemsTable.id, id))
      .returning();

    await tx.insert(salesCrmStockPriceHistoryTable).values({
      stockItemId: id,
      previousUnitPriceExclVat: item.unitPriceExclVat,
      previousPriceStatus: item.priceStatus,
      newUnitPriceExclVat: parsed.data.unitPriceExclVat,
      newPriceStatus: parsed.data.priceStatus,
      reason: parsed.data.reason,
      recordedByUserId: actorId(req),
    });
    return { data: updated };
  });

  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "CRM stock item not found." });
    if (result.error === "discontinued") return res.status(400).json({ error: "Discontinued catalog items cannot be repriced." });
    return res.status(409).json({ error: "The submitted price is already current." });
  }
  return res.json({ data: result.data });
});

router.post("/crm-stock/items/:id/adjust", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "Invalid CRM stock item." });
  const parsed = crmStockAdjustmentSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a non-zero whole-number adjustment and a reason." });

  const result = await db.transaction(async (tx) => {
    const [item] = await tx.select({
      id: salesCrmStockItemsTable.id,
      itemType: salesCrmStockItemsTable.itemType,
      isDiscontinued: salesCrmStockItemsTable.isDiscontinued,
      quantityOnHand: salesCrmStockItemsTable.quantityOnHand,
    }).from(salesCrmStockItemsTable)
      .where(eq(salesCrmStockItemsTable.id, id))
      .for("update")
      .limit(1);
    if (!item) return { error: "not_found" as const };
    if (item.itemType !== "physical" || item.isDiscontinued) return { error: "not_stock_item" as const };

    const nextQuantity = item.quantityOnHand + parsed.data.quantityDelta;
    if (nextQuantity < 0) return { error: "insufficient_stock" as const };
    if (nextQuantity > 1_000_000) return { error: "quantity_limit" as const };

    const [updated] = await tx.update(salesCrmStockItemsTable)
      .set({ quantityOnHand: nextQuantity, updatedAt: new Date() })
      .where(eq(salesCrmStockItemsTable.id, id))
      .returning();
    await tx.insert(salesCrmStockMovementsTable).values({
      stockItemId: id,
      quantityDelta: parsed.data.quantityDelta,
      reason: parsed.data.reason,
      recordedByUserId: actorId(req),
    });
    return { data: updated };
  });

  if ("error" in result) {
    if (result.error === "not_found") return res.status(404).json({ error: "CRM stock item not found." });
    if (result.error === "not_stock_item") return res.status(400).json({ error: "Only active physical stock items can be adjusted." });
    if (result.error === "quantity_limit") return res.status(400).json({ error: "CRM stock quantity cannot exceed 1,000,000." });
    return res.status(409).json({ error: "The adjustment would make on-hand stock negative." });
  }
  res.json({ data: result.data });
});

router.get("/leads", async (req, res) => {
  if (req.query.summary === "true") {
    const [activeCount] = await db.select({ count: count() }).from(salesLeadsTable).where(and(
      eq(salesLeadsTable.isArchived, false),
      inArray(salesLeadsTable.status, ["new", "contacted", "qualified"]),
      req.isSalesperson && req.agent ? eq(salesLeadsTable.ownerAgentId, req.agent.id) : undefined,
    ));
    return res.json({ count: Number(activeCount?.count ?? 0) });
  }
  const includeArchived = req.query.includeArchived === "true";
  if (includeArchived && !isLeadership(req.user?.role)) {
    return res.status(403).json({ error: "Archived leads are not available to this account." });
  }
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  if (status && !["new", "contacted", "qualified", "disqualified", "converted"].includes(status)) {
    return res.status(400).json({ error: "Choose a valid lead status." });
  }
  const sortBy = typeof req.query.sortBy === "string" ? req.query.sortBy : "updatedAt";
  const sortDir = typeof req.query.sortDir === "string" ? req.query.sortDir : "desc";
  const limit = req.query.limit === undefined ? 500 : Number(req.query.limit);
  if (!["createdAt", "updatedAt"].includes(sortBy)) {
    return res.status(400).json({ error: "sortBy must be createdAt or updatedAt." });
  }
  if (!["asc", "desc"].includes(sortDir)) {
    return res.status(400).json({ error: "sortDir must be asc or desc." });
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
    return res.status(400).json({ error: "limit must be between 1 and 500." });
  }
  const search = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 120) : "";
  const rows = await db.select().from(salesLeadsTable).where(and(
    includeArchived ? undefined : eq(salesLeadsTable.isArchived, false),
    status ? eq(salesLeadsTable.status, status) : undefined,
    req.isSalesperson && req.agent ? eq(salesLeadsTable.ownerAgentId, req.agent.id) : undefined,
    search ? or(
      ilike(salesLeadsTable.name, `%${search}%`),
      ilike(salesLeadsTable.company, `%${search}%`),
      ilike(salesLeadsTable.email, `%${search}%`),
      ilike(salesLeadsTable.cellphone, `%${search}%`),
      ilike(salesLeadsTable.landline, `%${search}%`),
    ) : undefined,
  )).orderBy(
    sortBy === "createdAt"
      ? sortDir === "asc" ? asc(salesLeadsTable.createdAt) : desc(salesLeadsTable.createdAt)
      : sortDir === "asc" ? asc(salesLeadsTable.updatedAt) : desc(salesLeadsTable.updatedAt),
  ).limit(limit);
  res.json({ data: await serializeLeads(rows) });
});

router.post("/leads", async (req, res) => {
  if (req.isSalesperson) {
    const override = rejectSalespersonOverrides(req, req.body ?? {}, ["ownerAgentId", "owner_agent_id", "createdByUserId", "status", "isArchived"]);
    if (override) return res.status(400).json({ error: override });
  }
  const parsed = createLeadSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid lead details.", details: parsed.error.issues });
  const owner = await resolveOwnerAgentId(req, parsed.data.ownerAgentId);
  if ("error" in owner) return res.status(400).json({ error: owner.error });
  const companyName = parsed.data.company.trim();
  const cellphone = parsed.data.cellphone ?? parsed.data.phone ?? null;
  const result = await db.transaction(async (tx) => {
    await tx.insert(salesCustomerLeadCompaniesTable).values({ name: companyName }).onConflictDoNothing();
    const [customerLeadCompany] = await tx.select({
      id: salesCustomerLeadCompaniesTable.id,
      name: salesCustomerLeadCompaniesTable.name,
    }).from(salesCustomerLeadCompaniesTable)
      .where(sql`lower(btrim(${salesCustomerLeadCompaniesTable.name})) = ${companyName.toLowerCase()}`)
      .limit(1);
    if (!customerLeadCompany) throw new Error("Unable to resolve the customer lead company.");

    const [lead] = await tx.insert(salesLeadsTable).values({
      name: parsed.data.name,
      email: parsed.data.email ?? null,
      cellphone,
      landline: parsed.data.landline ?? null,
      phone: cellphone,
      company: customerLeadCompany.name,
      customerLeadCompanyId: customerLeadCompany.id,
      source: parsed.data.source ?? null,
      vehicleCountEstimate: parsed.data.vehicleCountEstimate ?? null,
      notes: parsed.data.notes ?? null,
      ownerAgentId: owner.agentId,
      createdByUserId: actorId(req),
    }).returning();
    return { lead };
  });
  const lead = result.lead;
  res.status(201).json({ data: (await serializeLeads([lead]))[0] });
});

router.patch("/leads/:id", async (req, res) => {
  const id = Number(req.params.id);
  const parsed = updateLeadSchema.safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) {
    return res.status(400).json({ error: "Provide valid lead details.", details: parsed.success ? undefined : parsed.error.issues });
  }
  const result = await db.transaction(async (tx) => {
    const [existing] = await tx.select().from(salesLeadsTable).where(eq(salesLeadsTable.id, id)).for("update");
    if (!existing) return { error: "not_found" as const };
    if (existing.isArchived || existing.status === "converted") return { error: "closed" as const };
    if (req.isSalesperson && (!req.agent || existing.ownerAgentId !== req.agent.id)) return { error: "forbidden" as const };

    let customerLeadCompanyId = existing.customerLeadCompanyId;
    let company = existing.company;
    if (parsed.data.company !== undefined) {
      company = parsed.data.company.trim();
      await tx.insert(salesCustomerLeadCompaniesTable).values({ name: company }).onConflictDoNothing();
      const [customerLeadCompany] = await tx.select({ id: salesCustomerLeadCompaniesTable.id, name: salesCustomerLeadCompaniesTable.name })
        .from(salesCustomerLeadCompaniesTable)
        .where(sql`lower(btrim(${salesCustomerLeadCompaniesTable.name})) = ${company.toLowerCase()}`)
        .limit(1);
      if (!customerLeadCompany) throw new Error("Unable to resolve the customer lead company.");
      customerLeadCompanyId = customerLeadCompany.id;
      company = customerLeadCompany.name;
    }

    const updates = {
      ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
      ...(parsed.data.email !== undefined ? { email: parsed.data.email } : {}),
      ...(parsed.data.cellphone !== undefined ? { cellphone: parsed.data.cellphone, phone: parsed.data.cellphone } : {}),
      ...(parsed.data.landline !== undefined ? { landline: parsed.data.landline } : {}),
      ...(parsed.data.source !== undefined ? { source: parsed.data.source } : {}),
      ...(parsed.data.vehicleCountEstimate !== undefined ? { vehicleCountEstimate: parsed.data.vehicleCountEstimate } : {}),
      ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
      ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
      ...(parsed.data.company !== undefined ? { company, customerLeadCompanyId } : {}),
      updatedAt: new Date(),
    };
    const [lead] = await tx.update(salesLeadsTable)
      .set(updates)
      .where(eq(salesLeadsTable.id, id))
      .returning();
    return { lead };
  });
  if ("error" in result) {
    const message = result.error === "not_found"
      ? "Lead not found."
      : result.error === "closed"
        ? "Archived or converted leads cannot be changed."
        : "You can only change your own leads.";
    return res.status(result.error === "not_found" ? 404 : result.error === "forbidden" ? 403 : 409)
      .json({ error: message });
  }
  res.json({ data: (await serializeLeads([result.lead]))[0] });
});

router.get("/leads/:id/activities", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "Invalid lead id." });
  const [lead] = await db.select().from(salesLeadsTable).where(eq(salesLeadsTable.id, id)).limit(1);
  if (!lead) return res.status(404).json({ error: "Lead not found." });
  if (req.isSalesperson && req.agent?.id !== lead.ownerAgentId) return res.status(403).json({ error: "You can only view your own leads." });
  const activities = await db.select().from(salesLeadActivitiesTable)
    .where(eq(salesLeadActivitiesTable.leadId, id))
    .orderBy(asc(salesLeadActivitiesTable.occurredAt));
  res.json({ data: activities });
});

router.post("/leads/:id/activities", async (req, res) => {
  const id = Number(req.params.id);
  const parsed = createLeadActivitySchema.safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) {
    return res.status(400).json({ error: "Provide a valid lead activity.", details: parsed.success ? undefined : parsed.error.issues });
  }
  const [lead] = await db.select().from(salesLeadsTable).where(eq(salesLeadsTable.id, id)).limit(1);
  if (!lead) return res.status(404).json({ error: "Lead not found." });
  if (lead.isArchived) return res.status(409).json({ error: "Archived leads are read-only." });
  if (lead.status === "disqualified" || lead.status === "converted") return res.status(409).json({ error: "Disqualified or converted leads cannot receive new activities." });
  if (req.isSalesperson && req.agent?.id !== lead.ownerAgentId) return res.status(403).json({ error: "You can only log activity on your own leads." });
  const [activity] = await db.insert(salesLeadActivitiesTable).values({
    leadId: id,
    activityType: parsed.data.activityType,
    subject: parsed.data.subject ?? null,
    notes: parsed.data.notes ?? null,
    occurredAt: parsed.data.occurredAt ? new Date(parsed.data.occurredAt) : new Date(),
    createdByUserId: actorId(req),
  }).returning();
  await db.update(salesLeadsTable).set({ updatedAt: new Date() }).where(eq(salesLeadsTable.id, id));
  res.status(201).json({ data: activity });
});

router.post("/leads/:id/convert", async (req, res) => {
  const id = Number(req.params.id);
  const parsed = convertLeadSchema.safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) {
    return res.status(400).json({ error: "Provide valid deal conversion details.", details: parsed.success ? undefined : parsed.error.issues });
  }
  if (req.isSalesperson) {
    const override = rejectSalespersonOverrides(req, req.body ?? {}, ["ownerAgentId", "owner_agent_id"]);
    if (override) return res.status(400).json({ error: override });
  }
  const owner = await resolveOwnerAgentId(req, parsed.data.ownerAgentId);
  if ("error" in owner) return res.status(400).json({ error: owner.error });

  const result = await db.transaction(async (tx) => {
    const [lead] = await tx.select().from(salesLeadsTable).where(eq(salesLeadsTable.id, id)).for("update");
    if (!lead) return { error: "not_found" as const };
    if (lead.isArchived || lead.status === "converted" || lead.status === "disqualified" || lead.convertedDealId !== null) return { error: "already_converted" as const };
    if (req.isSalesperson && (!req.agent || lead.ownerAgentId !== req.agent.id)) return { error: "forbidden" as const };

    const [pipeline] = await tx.select().from(salesPipelinesTable)
      .where(and(
        eq(salesPipelinesTable.isArchived, false),
        parsed.data.pipelineId ? eq(salesPipelinesTable.id, parsed.data.pipelineId) : eq(salesPipelinesTable.isDefault, true),
      )).limit(1);
    if (!pipeline) return { error: "invalid_pipeline" as const };
    const [pipelineStage] = parsed.data.stageId
      ? await tx.select().from(salesPipelineStagesTable).where(and(
        eq(salesPipelineStagesTable.id, parsed.data.stageId),
        eq(salesPipelineStagesTable.pipelineId, pipeline.id),
        eq(salesPipelineStagesTable.isArchived, false),
      )).limit(1)
      : await tx.select().from(salesPipelineStagesTable).where(and(
        eq(salesPipelineStagesTable.pipelineId, pipeline.id),
        eq(salesPipelineStagesTable.isArchived, false),
        eq(salesPipelineStagesTable.stageKind, "active"),
      )).orderBy(asc(salesPipelineStagesTable.position)).limit(1);
    if (!pipelineStage || pipelineStage.stageKind !== "active") return { error: "invalid_stage" as const };

    let organizationId = parsed.data.organizationId ?? lead.organizationId ?? undefined;
    let customerLeadCompanyId = organizationId ? null : lead.customerLeadCompanyId;
    let contactId = parsed.data.contactId ?? lead.contactId ?? null;
    if (contactId !== null) {
      if (organizationId === undefined) return { error: "invalid_contact" as const };
      const [contact] = await tx.select({ id: contactsTable.id, organizationId: contactsTable.organizationId })
        .from(contactsTable).where(eq(contactsTable.id, contactId)).limit(1);
      if (!contact || contact.organizationId !== organizationId) return { error: "invalid_contact" as const };
    }
    if (organizationId !== undefined) {
      const [organization] = await tx.select({ id: organizationsTable.id }).from(organizationsTable)
        .where(and(eq(organizationsTable.id, organizationId), eq(organizationsTable.isArchived, false))).limit(1);
      if (!organization) return { error: "invalid_organization" as const };
    } else if (!customerLeadCompanyId && lead.company?.trim()) {
      await tx.insert(salesCustomerLeadCompaniesTable).values({ name: lead.company.trim() }).onConflictDoNothing();
      const [company] = await tx.select({ id: salesCustomerLeadCompaniesTable.id })
        .from(salesCustomerLeadCompaniesTable)
        .where(sql`lower(btrim(${salesCustomerLeadCompaniesTable.name})) = ${lead.company.trim().toLowerCase()}`)
        .limit(1);
      customerLeadCompanyId = company?.id ?? null;
    }
    if (organizationId === undefined && customerLeadCompanyId === null) {
      return { error: "organization_required" as const };
    }

    let dealValue = parsed.data.value;
    if (parsed.data.stockAllocations.length) {
      const stockItemIds = parsed.data.stockAllocations.map((allocation) => allocation.stockItemId);
      const stockItems = await tx.select({
        id: salesCrmStockItemsTable.id,
        unitPriceExclVat: salesCrmStockItemsTable.unitPriceExclVat,
        priceStatus: salesCrmStockItemsTable.priceStatus,
      }).from(salesCrmStockItemsTable)
        .where(and(
          inArray(salesCrmStockItemsTable.id, stockItemIds),
          eq(salesCrmStockItemsTable.isDiscontinued, false),
        ));
      if (stockItems.length !== stockItemIds.length) return { error: "invalid_stock_item" as const };
      dealValue = calculatePricedStockTotal(dealValue, parsed.data.stockAllocations, stockItems);
    }

    if (contactId === null && lead.email && organizationId !== undefined) {
      const [contact] = await tx.insert(contactsTable).values({
        name: lead.name,
        email: lead.email,
        phone: lead.cellphone ?? lead.phone,
        organizationId,
      }).returning({ id: contactsTable.id });
      contactId = contact.id;
    }

    const [deal] = await tx.insert(salesDealsTable).values({
      pipelineId: pipeline.id,
      pipelineStageId: pipelineStage.id,
      organizationId: organizationId ?? null,
      customerLeadCompanyId,
      contactId,
      ownerAgentId: owner.agentId,
      createdByUserId: actorId(req),
      title: parsed.data.title ?? `${lead.name} opportunity`,
      label: parsed.data.label,
      vehicleCount: parsed.data.vehicleCount,
      value: dealValue,
      currency: "ZAR",
      expectedCloseDate: parsed.data.expectedCloseDate ?? null,
      stage: pipelineStage.stageKey,
    }).returning();
    if (parsed.data.stockAllocations.length) {
      await tx.insert(salesCrmDealStockAllocationsTable).values(parsed.data.stockAllocations.map((allocation) => ({
        dealId: deal.id,
        stockItemId: allocation.stockItemId,
        quantity: allocation.quantity,
      })));
    }
    await tx.insert(salesDealStageHistoryTable).values({
      dealId: deal.id,
      fromStage: null,
      toStage: pipelineStage.stageKey,
      fromPipelineStageId: null,
      toPipelineStageId: pipelineStage.id,
      changedByUserId: actorId(req),
      note: `Deal created from lead ${lead.id}`,
    });
    if (req.agent?.id !== owner.agentId) {
      await tx.insert(salesDealAssignmentHistoryTable).values({
        dealId: deal.id,
        fromAgentId: null,
        toAgentId: owner.agentId,
        changedByUserId: actorId(req),
        reason: "Deal created from lead on behalf of salesperson",
      });
    }
    return { deal, lead };
  });
  if ("error" in result) {
    const message = result.error === "not_found"
      ? "Lead not found."
      : result.error === "already_converted"
        ? "This lead is disqualified, already converted, or archived."
        : result.error === "forbidden"
          ? "You can only convert your own leads."
          : result.error === "invalid_organization"
            ? "Choose an active organization."
            : result.error === "organization_required"
              ? "Choose an organization or add a company before converting this lead."
              : result.error === "invalid_contact"
                ? "Choose a contact belonging to the selected organization."
                : result.error === "invalid_stock_item"
                  ? "Choose active items from the CRM Stock catalog."
                : result.error === "invalid_pipeline"
                  ? "Choose an active sales pipeline."
                  : "Choose an active stage in the selected pipeline.";
    const status = result.error === "not_found" ? 404 : result.error === "forbidden" ? 403 : 400;
    return res.status(status).json({ error: message });
  }
  res.status(201).json({
    data: {
      lead: (await serializeLeads([result.lead]))[0],
      deal: (await serializeDeals([result.deal]))[0],
    },
  });
});

router.get("/overview", async (req, res) => {
  const period = goalPeriods.includes(req.query.period as SalesGoalPeriod)
    ? req.query.period as SalesGoalPeriod
    : "monthly";
  const bounds = getSastPeriodBounds(period);
  const agentId = req.isSalesperson ? req.agent?.id : Number(req.query.agentId) || undefined;
  const dealFilters = [
    eq(salesDealsTable.isArchived, false),
    eq(salesPipelineStagesTable.stageKind, "active"),
    req.isSalesperson && agentId ? eq(salesDealsTable.ownerAgentId, agentId) : undefined,
  ];
  const activityFilters = [
    gte(salesActivitiesTable.occurredAt, bounds.startInclusive),
    lt(salesActivitiesTable.occurredAt, bounds.endExclusive),
    req.isSalesperson && agentId ? eq(salesActivitiesTable.salespersonAgentId, agentId) : undefined,
  ];
  const [activeDeals, activityCountRow, overdueRow, activeValueRow, wonDealsRow] = await Promise.all([
    db.select({ id: salesDealsTable.id, value: salesDealsTable.value })
      .from(salesDealsTable)
      .innerJoin(salesPipelineStagesTable, eq(salesDealsTable.pipelineStageId, salesPipelineStagesTable.id))
      .where(and(...dealFilters)),
    db.select({ total: count() }).from(salesActivitiesTable).where(and(...activityFilters)),
    db.select({ total: count() }).from(salesActivitiesTable).where(and(
      isNotNull(salesActivitiesTable.nextStepDueAt),
      lt(salesActivitiesTable.nextStepDueAt, new Date()),
      req.isSalesperson && agentId ? eq(salesActivitiesTable.salespersonAgentId, agentId) : undefined,
    )),
    db.select({ total: sum(salesDealsTable.value) }).from(salesDealsTable)
      .innerJoin(salesPipelineStagesTable, eq(salesDealsTable.pipelineStageId, salesPipelineStagesTable.id))
      .where(and(
      eq(salesDealsTable.isArchived, false),
      eq(salesPipelineStagesTable.stageKind, "active"),
      req.isSalesperson && agentId ? eq(salesDealsTable.ownerAgentId, agentId) : undefined,
    )),
    db.select({ total: count() }).from(salesDealsTable)
      .innerJoin(salesPipelineStagesTable, eq(salesDealsTable.pipelineStageId, salesPipelineStagesTable.id))
      .where(and(
      eq(salesDealsTable.isArchived, false),
      eq(salesPipelineStagesTable.stageKind, "won"),
      gte(salesDealsTable.wonAt, bounds.startInclusive),
      lt(salesDealsTable.wonAt, bounds.endExclusive),
      req.isSalesperson && agentId ? eq(salesDealsTable.ownerAgentId, agentId) : undefined,
    )),
  ]);
  res.json({
    period,
    periodStart: bounds.startDate,
    periodEnd: bounds.endDate,
    activeDeals: activeDeals.length,
    pipelineValue: Number(activeDeals.reduce((total, deal) => total + deal.value, 0)),
    activities: Number(activityCountRow[0]?.total ?? 0),
    overdueFollowUps: Number(overdueRow[0]?.total ?? 0),
    openPipelineValue: Number(activeValueRow[0]?.total ?? 0),
    wonDeals: Number(wonDealsRow[0]?.total ?? 0),
  });
});

router.get("/reports", async (req, res) => {
  const period = goalPeriods.includes(req.query.period as SalesGoalPeriod)
    ? req.query.period as SalesGoalPeriod
    : "monthly";
  const requestedAgentId = req.query.agentId === undefined ? undefined : Number(req.query.agentId);
  if (requestedAgentId !== undefined && (!Number.isSafeInteger(requestedAgentId) || requestedAgentId < 1)) {
    return res.status(400).json({ error: "Agent filter must be a positive id." });
  }
  if (req.isSalesperson && !req.agent) {
    return res.status(403).json({ error: "Salesperson identity could not be resolved." });
  }

  const bounds = getSastPeriodBounds(period);
  const agentId = req.isSalesperson ? req.agent?.id : requestedAgentId;
  const dealOwnerFilter = agentId ? eq(salesDealsTable.ownerAgentId, agentId) : undefined;
  const activityOwnerFilter = agentId ? eq(salesActivitiesTable.salespersonAgentId, agentId) : undefined;
  const [
    stageRows,
    createdRows,
    wonRows,
    activityRows,
    terminalRows,
    salesAgents,
    agentActivityRows,
    agentCreatedRows,
    agentWonRows,
    agentPipelineRows,
  ] = await Promise.all([
    db.select({
      pipelineId: salesPipelinesTable.id,
      pipelineName: salesPipelinesTable.name,
      stageId: salesPipelineStagesTable.id,
      stageName: salesPipelineStagesTable.name,
      stageKind: salesPipelineStagesTable.stageKind,
      position: salesPipelineStagesTable.position,
      probability: salesPipelineStagesTable.probability,
      dealCount: count(salesDealsTable.id),
      value: sum(salesDealsTable.value),
    })
      .from(salesPipelineStagesTable)
      .innerJoin(salesPipelinesTable, eq(salesPipelineStagesTable.pipelineId, salesPipelinesTable.id))
      .leftJoin(salesDealsTable, and(
        eq(salesDealsTable.pipelineStageId, salesPipelineStagesTable.id),
        eq(salesDealsTable.isArchived, false),
        dealOwnerFilter,
      ))
      .where(and(
        eq(salesPipelineStagesTable.isArchived, false),
        eq(salesPipelinesTable.isArchived, false),
      ))
      .groupBy(
        salesPipelinesTable.id,
        salesPipelinesTable.name,
        salesPipelineStagesTable.id,
        salesPipelineStagesTable.name,
        salesPipelineStagesTable.stageKind,
        salesPipelineStagesTable.position,
        salesPipelineStagesTable.probability,
      )
      .orderBy(asc(salesPipelinesTable.name), asc(salesPipelineStagesTable.position)),
    db.select({ total: count() }).from(salesDealsTable).where(and(
      eq(salesDealsTable.isArchived, false),
      gte(salesDealsTable.createdAt, bounds.startInclusive),
      lt(salesDealsTable.createdAt, bounds.endExclusive),
      dealOwnerFilter,
    )),
    db.select({
      total: count(),
      value: sum(salesDealsTable.value),
    }).from(salesDealsTable).where(and(
      eq(salesDealsTable.isArchived, false),
      isNotNull(salesDealsTable.wonAt),
      gte(salesDealsTable.wonAt, bounds.startInclusive),
      lt(salesDealsTable.wonAt, bounds.endExclusive),
      dealOwnerFilter,
    )),
    db.select({
      activityType: salesActivitiesTable.activityType,
      total: count(),
    }).from(salesActivitiesTable).where(and(
      gte(salesActivitiesTable.occurredAt, bounds.startInclusive),
      lt(salesActivitiesTable.occurredAt, bounds.endExclusive),
      activityOwnerFilter,
    )).groupBy(salesActivitiesTable.activityType).orderBy(asc(salesActivitiesTable.activityType)),
    db.select({
      dealId: salesDealStageHistoryTable.dealId,
      stageKind: salesPipelineStagesTable.stageKind,
    })
      .from(salesDealStageHistoryTable)
      .innerJoin(salesPipelineStagesTable, eq(salesDealStageHistoryTable.toPipelineStageId, salesPipelineStagesTable.id))
      .innerJoin(salesDealsTable, eq(salesDealStageHistoryTable.dealId, salesDealsTable.id))
      .where(and(
        inArray(salesPipelineStagesTable.stageKind, ["won", "lost"]),
        gte(salesDealStageHistoryTable.changedAt, bounds.startInclusive),
        lt(salesDealStageHistoryTable.changedAt, bounds.endExclusive),
        eq(salesDealsTable.isArchived, false),
        dealOwnerFilter,
      ))
      .orderBy(desc(salesDealStageHistoryTable.changedAt), desc(salesDealStageHistoryTable.id)),
    db.select({ id: agentsTable.id, name: agentsTable.name, isArchived: agentsTable.isArchived })
      .from(agentsTable)
      .where(and(
        eq(agentsTable.isSalesperson, true),
        agentId ? eq(agentsTable.id, agentId) : undefined,
      ))
      .orderBy(asc(agentsTable.name)),
    db.select({
      agentId: salesActivitiesTable.salespersonAgentId,
      total: count(),
    }).from(salesActivitiesTable).where(and(
      gte(salesActivitiesTable.occurredAt, bounds.startInclusive),
      lt(salesActivitiesTable.occurredAt, bounds.endExclusive),
      agentId ? eq(salesActivitiesTable.salespersonAgentId, agentId) : undefined,
    )).groupBy(salesActivitiesTable.salespersonAgentId),
    db.select({
      agentId: salesDealsTable.ownerAgentId,
      total: count(),
    }).from(salesDealsTable).where(and(
      eq(salesDealsTable.isArchived, false),
      gte(salesDealsTable.createdAt, bounds.startInclusive),
      lt(salesDealsTable.createdAt, bounds.endExclusive),
      dealOwnerFilter,
    )).groupBy(salesDealsTable.ownerAgentId),
    db.select({
      agentId: salesDealsTable.ownerAgentId,
      total: count(),
      value: sum(salesDealsTable.value),
    }).from(salesDealsTable).where(and(
      eq(salesDealsTable.isArchived, false),
      isNotNull(salesDealsTable.wonAt),
      gte(salesDealsTable.wonAt, bounds.startInclusive),
      lt(salesDealsTable.wonAt, bounds.endExclusive),
      dealOwnerFilter,
    )).groupBy(salesDealsTable.ownerAgentId),
    db.select({
      agentId: salesDealsTable.ownerAgentId,
      value: sum(salesDealsTable.value),
    })
      .from(salesDealsTable)
      .innerJoin(salesPipelineStagesTable, eq(salesDealsTable.pipelineStageId, salesPipelineStagesTable.id))
      .innerJoin(salesPipelinesTable, eq(salesDealsTable.pipelineId, salesPipelinesTable.id))
      .where(and(
        eq(salesDealsTable.isArchived, false),
        eq(salesPipelineStagesTable.stageKind, "active"),
        eq(salesPipelinesTable.isArchived, false),
        dealOwnerFilter,
      ))
      .groupBy(salesDealsTable.ownerAgentId),
  ]);
  const latestTerminalByDeal = new Map<number, "won" | "lost">();
  for (const transition of terminalRows) {
    if (
      !latestTerminalByDeal.has(transition.dealId)
      && (transition.stageKind === "won" || transition.stageKind === "lost")
    ) {
      latestTerminalByDeal.set(transition.dealId, transition.stageKind);
    }
  }
  const wonTransitions = [...latestTerminalByDeal.values()].filter((kind) => kind === "won").length;
  const lostTransitions = [...latestTerminalByDeal.values()].filter((kind) => kind === "lost").length;
  const terminalTotal = wonTransitions + lostTransitions;
  const activityCountByAgent = new Map(agentActivityRows.map((row) => [row.agentId, Number(row.total)]));
  const createdByAgent = new Map(agentCreatedRows.map((row) => [row.agentId, Number(row.total)]));
  const wonByAgent = new Map(agentWonRows.map((row) => [row.agentId, { total: Number(row.total), value: Number(row.value ?? 0) }]));
  const pipelineByAgent = new Map(agentPipelineRows.map((row) => [row.agentId, Number(row.value ?? 0)]));
  const stageBreakdown = stageRows.map((row) => ({
    pipelineId: row.pipelineId,
    pipelineName: row.pipelineName,
    stageId: row.stageId,
    stageName: row.stageName,
    stageKind: row.stageKind,
    position: row.position,
    probability: row.probability,
    dealCount: Number(row.dealCount),
    value: Number(row.value ?? 0),
    weightedValue: Number(row.value ?? 0) * row.probability / 100,
  }));
  const activityBreakdown = activityRows.map((row) => ({ activityType: row.activityType, total: Number(row.total) }));
  res.json({
    period,
    periodStart: bounds.startDate,
    periodEnd: bounds.endDate,
    summary: {
      dealsCreated: Number(createdRows[0]?.total ?? 0),
      dealsWon: Number(wonRows[0]?.total ?? 0),
      wonValue: Number(wonRows[0]?.value ?? 0),
      wonTransitions,
      lostTransitions,
      winRate: terminalTotal === 0 ? null : wonTransitions / terminalTotal,
      activities: activityBreakdown.reduce((total, row) => total + row.total, 0),
      activePipelineValue: stageBreakdown
        .filter((stage) => stage.stageKind === "active")
        .reduce((total, stage) => total + stage.value, 0),
      weightedPipelineValue: stageBreakdown
        .filter((stage) => stage.stageKind === "active")
        .reduce((total, stage) => total + stage.weightedValue, 0),
    },
    stageBreakdown,
    activityBreakdown,
    agentPerformance: salesAgents.map((agent) => {
      const won = wonByAgent.get(agent.id);
      return {
        agentId: agent.id,
        name: agent.name,
        isArchived: agent.isArchived,
        activities: activityCountByAgent.get(agent.id) ?? 0,
        dealsCreated: createdByAgent.get(agent.id) ?? 0,
        dealsWon: won?.total ?? 0,
        wonValue: won?.value ?? 0,
        activePipelineValue: pipelineByAgent.get(agent.id) ?? 0,
      };
    }),
  });
});

router.get("/deals", async (req, res) => {
  const includeArchived = req.query.includeArchived === "true";
  if (includeArchived && !isLeadership(req.user?.role)) {
    return res.status(403).json({ error: "Archived deals are not available to this account." });
  }
  const pipelineId = req.query.pipelineId === undefined ? undefined : Number(req.query.pipelineId);
  const stageId = req.query.stageId === undefined ? undefined : Number(req.query.stageId);
  if ((pipelineId !== undefined && (!Number.isSafeInteger(pipelineId) || pipelineId < 1))
    || (stageId !== undefined && (!Number.isSafeInteger(stageId) || stageId < 1))) {
    return res.status(400).json({ error: "Pipeline and stage filters must be positive ids." });
  }
  const search = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 120) : "";
  const conditions = [
    includeArchived ? undefined : eq(salesDealsTable.isArchived, false),
    req.isSalesperson && req.agent ? eq(salesDealsTable.ownerAgentId, req.agent.id) : undefined,
    pipelineId ? eq(salesDealsTable.pipelineId, pipelineId) : undefined,
    stageId ? eq(salesDealsTable.pipelineStageId, stageId) : undefined,
    search ? or(
      ilike(salesDealsTable.title, `%${search}%`),
      ilike(organizationsTable.name, `%${search}%`),
      ilike(salesCustomerLeadCompaniesTable.name, `%${search}%`),
    ) : undefined,
    req.query.ownerAgentId && isLeadership(req.user?.role)
      ? eq(salesDealsTable.ownerAgentId, Number(req.query.ownerAgentId))
      : undefined,
  ];
  const rows = await db.select({ deal: salesDealsTable }).from(salesDealsTable)
    .leftJoin(organizationsTable, eq(salesDealsTable.organizationId, organizationsTable.id))
    .leftJoin(salesCustomerLeadCompaniesTable, eq(salesDealsTable.customerLeadCompanyId, salesCustomerLeadCompaniesTable.id))
    .where(and(...conditions))
    .orderBy(desc(salesDealsTable.updatedAt)).limit(500)
    .then((joined) => joined.map((row) => row.deal));
  res.json({ data: await serializeDeals(rows) });
});

router.post("/deals", async (req, res) => {
  if (req.isSalesperson) {
    const override = rejectSalespersonOverrides(req, req.body ?? {}, ["ownerAgentId", "owner_agent_id", "stage", "wonAt", "createdByUserId", "isArchived"]);
    if (override) return res.status(400).json({ error: override });
  }
  const parsed = createDealSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid deal details.", details: parsed.error.issues });
  const owner = await resolveOwnerAgentId(req, parsed.data.ownerAgentId);
  if ("error" in owner) return res.status(400).json({ error: owner.error });
  let pricedItems: Array<Pick<typeof salesCrmStockItemsTable.$inferSelect, "id" | "unitPriceExclVat" | "priceStatus">> = [];
  if (parsed.data.stockAllocations.length) {
    const stockItemIds = parsed.data.stockAllocations.map((allocation) => allocation.stockItemId);
    pricedItems = await db.select({
      id: salesCrmStockItemsTable.id,
      unitPriceExclVat: salesCrmStockItemsTable.unitPriceExclVat,
      priceStatus: salesCrmStockItemsTable.priceStatus,
    }).from(salesCrmStockItemsTable)
      .where(and(
        inArray(salesCrmStockItemsTable.id, stockItemIds),
        eq(salesCrmStockItemsTable.isDiscontinued, false),
      ));
    if (pricedItems.length !== stockItemIds.length) {
      return res.status(400).json({ error: "Choose active items from the CRM Stock catalog." });
    }
  }
  const dealValue = calculatePricedStockTotal(parsed.data.value, parsed.data.stockAllocations, pricedItems);

  const [pipeline] = await db.select().from(salesPipelinesTable)
    .where(and(
      eq(salesPipelinesTable.isArchived, false),
      parsed.data.pipelineId ? eq(salesPipelinesTable.id, parsed.data.pipelineId) : eq(salesPipelinesTable.isDefault, true),
    ))
    .limit(1);
  if (!pipeline) return res.status(400).json({ error: "Choose an active sales pipeline." });
  const [pipelineStage] = await db.select().from(salesPipelineStagesTable)
    .where(and(
      eq(salesPipelineStagesTable.pipelineId, pipeline.id),
      eq(salesPipelineStagesTable.isArchived, false),
      parsed.data.stageId ? eq(salesPipelineStagesTable.id, parsed.data.stageId) : eq(salesPipelineStagesTable.stageKind, "active"),
    ))
    .orderBy(asc(salesPipelineStagesTable.position))
    .limit(1);
  if (!pipelineStage || pipelineStage.stageKind !== "active") {
    return res.status(400).json({ error: "Choose an active starting stage in the selected pipeline." });
  }

  let organization: typeof organizationsTable.$inferSelect | undefined;
  let customerLeadCompany: typeof salesCustomerLeadCompaniesTable.$inferSelect | undefined;
  if (parsed.data.organizationId) {
    [organization] = await db.select().from(organizationsTable)
      .where(and(eq(organizationsTable.id, parsed.data.organizationId), eq(organizationsTable.isArchived, false))).limit(1);
    if (!organization) return res.status(400).json({ error: "Choose an active customer organization." });
  } else if (parsed.data.customerLeadCompanyId) {
    [customerLeadCompany] = await db.select().from(salesCustomerLeadCompaniesTable)
      .where(and(
        eq(salesCustomerLeadCompaniesTable.id, parsed.data.customerLeadCompanyId),
        isNull(salesCustomerLeadCompaniesTable.convertedOrganizationId),
      )).limit(1);
    if (!customerLeadCompany) return res.status(400).json({ error: "Choose an active customer lead company." });
    const [activeLead] = await db.select({ id: salesLeadsTable.id }).from(salesLeadsTable)
      .where(and(
        eq(salesLeadsTable.customerLeadCompanyId, customerLeadCompany.id),
        eq(salesLeadsTable.isArchived, false),
        ne(salesLeadsTable.status, "disqualified"),
        req.isSalesperson && req.agent ? eq(salesLeadsTable.ownerAgentId, req.agent.id) : undefined,
      )).limit(1);
    if (!activeLead) {
      return res.status(400).json({ error: "Choose a company with an active, non-disqualified lead." });
    }
  }

  if (parsed.data.contactId) {
    if (!organization) return res.status(400).json({ error: "A contact can only be selected for an existing organization." });
    const [contact] = await db.select({ id: contactsTable.id, organizationId: contactsTable.organizationId })
      .from(contactsTable).where(eq(contactsTable.id, parsed.data.contactId)).limit(1);
    if (!contact || contact.organizationId !== organization.id) {
      return res.status(400).json({ error: "The selected contact must belong to the selected organization." });
    }
  }

  const deal = await db.transaction(async (tx) => {
    const [created] = await tx.insert(salesDealsTable).values({
      pipelineId: pipeline.id,
      pipelineStageId: pipelineStage.id,
      organizationId: organization?.id ?? null,
      customerLeadCompanyId: customerLeadCompany?.id ?? null,
      contactId: parsed.data.contactId ?? null,
      ownerAgentId: owner.agentId,
      createdByUserId: actorId(req),
      title: parsed.data.title,
      label: parsed.data.label,
      vehicleCount: parsed.data.vehicleCount,
      value: dealValue,
      currency: parsed.data.currency,
      expectedCloseDate: parsed.data.expectedCloseDate ?? null,
      stage: pipelineStage.stageKey,
    }).returning();
    if (parsed.data.stockAllocations.length) {
      await tx.insert(salesCrmDealStockAllocationsTable).values(parsed.data.stockAllocations.map((allocation) => ({
        dealId: created.id,
        stockItemId: allocation.stockItemId,
        quantity: allocation.quantity,
      })));
    }
    await tx.insert(salesDealStageHistoryTable).values({
      dealId: created.id,
      fromStage: null,
      toStage: pipelineStage.stageKey,
      fromPipelineStageId: null,
      toPipelineStageId: pipelineStage.id,
      changedByUserId: actorId(req),
      note: "Deal created",
    });
    if (req.agent?.id !== owner.agentId) {
      await tx.insert(salesDealAssignmentHistoryTable).values({
        dealId: created.id,
        fromAgentId: null,
        toAgentId: owner.agentId,
        changedByUserId: actorId(req),
        reason: "Deal created on behalf of salesperson",
      });
    }
    return created;
  });
  res.status(201).json({ data: (await serializeDeals([deal]))[0] });
});

router.post("/deals/bulk/archive", async (req, res) => {
  const parsed = z.object({ ids: z.array(z.number().int().positive()).min(1).max(200) }).strict().safeParse(req.body);
  if (!parsed.success || new Set(parsed.data?.ids ?? []).size !== parsed.data?.ids.length) {
    return res.status(400).json({ error: "Provide up to 200 unique deal ids." });
  }
  const result = await db.transaction(async (tx) => {
    const rows = await tx.select().from(salesDealsTable)
      .where(inArray(salesDealsTable.id, parsed.data.ids))
      .for("update");
    if (rows.length !== parsed.data.ids.length) return { error: "not_found" as const };
    if (!isLeadership(req.user?.role) && (!req.isSalesperson || rows.some((row) => row.ownerAgentId !== req.agent?.id))) {
      return { error: "forbidden" as const };
    }
    const archived = await tx.update(salesDealsTable).set({
      isArchived: true,
      archivedAt: new Date(),
      archivedByUserId: actorId(req),
      updatedAt: new Date(),
    }).where(inArray(salesDealsTable.id, parsed.data.ids)).returning();
    return { deals: archived };
  });
  if ("error" in result) {
    return res.status(result.error === "not_found" ? 404 : 403).json({
      error: result.error === "not_found" ? "One or more deals were not found." : "You can only archive your own deals.",
    });
  }
  res.json({ data: await serializeDeals(result.deals) });
});

router.post("/deals/bulk/update", async (req, res) => {
  const parsed = z.object({
    ids: z.array(z.number().int().positive()).min(1).max(200),
    ownerAgentId: z.number().int().positive().optional(),
    stageId: z.number().int().positive().optional(),
    value: z.number().finite().min(0).max(9999999999.99).optional(),
    reason: z.string().trim().max(1000).optional(),
    note: z.string().trim().max(1000).optional(),
  }).strict().refine(
    (data) => data.ownerAgentId !== undefined || data.stageId !== undefined || data.value !== undefined,
    { message: "Choose an owner, stage, or value to update." },
  ).refine(
    (data) => new Set(data.ids).size === data.ids.length,
    { message: "Deal ids must be unique." },
  ).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Provide valid bulk deal updates.", details: parsed.error.issues });
  }
  if (parsed.data.ownerAgentId !== undefined && !isLeadership(req.user?.role)) {
    return res.status(403).json({ error: "Only Admins and Supervisors can reassign deals." });
  }
  const targetOwner = parsed.data.ownerAgentId !== undefined
    ? await findActiveSalesperson(parsed.data.ownerAgentId)
    : undefined;
  if (parsed.data.ownerAgentId !== undefined && !targetOwner) {
    return res.status(400).json({ error: "Choose an active salesperson as the new owner." });
  }

  const result = await db.transaction(async (tx) => {
    const rows = await tx.select().from(salesDealsTable)
      .where(inArray(salesDealsTable.id, parsed.data.ids))
      .for("update");
    if (rows.length !== parsed.data.ids.length) return { error: "not_found" as const };
    if (rows.some((deal) => deal.isArchived)) return { error: "archived" as const };
    if (!isLeadership(req.user?.role) && (!req.isSalesperson || rows.some((deal) => deal.ownerAgentId !== req.agent?.id))) {
      return { error: "forbidden" as const };
    }

    const ownerChanges = targetOwner
      ? rows.filter((deal) => deal.ownerAgentId !== targetOwner.id)
      : [];
    if (ownerChanges.length && !parsed.data.reason?.trim()) {
      return { error: "reason_required" as const };
    }

    let targetStage: typeof salesPipelineStagesTable.$inferSelect | undefined;
    if (parsed.data.stageId !== undefined) {
      [targetStage] = await tx.select().from(salesPipelineStagesTable)
        .where(and(
          eq(salesPipelineStagesTable.id, parsed.data.stageId),
          eq(salesPipelineStagesTable.isArchived, false),
          eq(salesPipelineStagesTable.stageKind, "active"),
        )).limit(1);
      if (!targetStage) return { error: "invalid_stage" as const };
      if (rows.some((deal) => deal.pipelineId !== targetStage!.pipelineId)) {
        return { error: "mixed_pipelines" as const };
      }
    }

    const currentStages = new Map<number, typeof salesPipelineStagesTable.$inferSelect>();
    if (targetStage) {
      for (const deal of rows) {
        const [currentStage] = await tx.select().from(salesPipelineStagesTable)
          .where(eq(salesPipelineStagesTable.id, deal.pipelineStageId)).limit(1);
        if (!currentStage || currentStage.stageKind !== "active") {
          return { error: "closed_deal" as const };
        }
        if (currentStage.id !== targetStage.id) {
          const transitionError = validStageMove(currentStage, targetStage, req.user?.role, parsed.data.note);
          if (transitionError) return { error: "invalid_transition" as const, details: transitionError };
        }
        currentStages.set(deal.id, currentStage);
      }
    }

    for (const deal of rows) {
      const updates: Partial<typeof salesDealsTable.$inferInsert> = { updatedAt: new Date() };
      if (parsed.data.value !== undefined) updates.value = parsed.data.value;
      if (targetOwner && deal.ownerAgentId !== targetOwner.id) updates.ownerAgentId = targetOwner.id;

      const currentStage = currentStages.get(deal.id);
      if (targetStage && currentStage) {
        if (currentStage.id !== targetStage.id) {
          updates.pipelineStageId = targetStage.id;
          updates.stage = targetStage.stageKey;
          await tx.insert(salesDealStageHistoryTable).values({
            dealId: deal.id,
            fromStage: currentStage.stageKey,
            toStage: targetStage.stageKey,
            fromPipelineStageId: currentStage.id,
            toPipelineStageId: targetStage.id,
            changedByUserId: actorId(req),
            note: parsed.data.note?.trim() || null,
          });
        }
      }

      if (targetOwner && deal.ownerAgentId !== targetOwner.id) {
        await tx.insert(salesDealAssignmentHistoryTable).values({
          dealId: deal.id,
          fromAgentId: deal.ownerAgentId,
          toAgentId: targetOwner.id,
          changedByUserId: actorId(req),
          reason: parsed.data.reason!.trim(),
        });
      }
      await tx.update(salesDealsTable).set(updates).where(eq(salesDealsTable.id, deal.id));
    }
    const updated = await tx.select().from(salesDealsTable)
      .where(inArray(salesDealsTable.id, parsed.data.ids));
    return { deals: updated };
  });

  if ("error" in result) {
    const errors: Record<string, { status: number; message: string }> = {
      not_found: { status: 404, message: "One or more deals were not found." },
      archived: { status: 409, message: "Archived deals cannot be bulk edited." },
      forbidden: { status: 403, message: "You can only edit deals assigned to you." },
      reason_required: { status: 400, message: "A reason is required when changing deal owners." },
      invalid_stage: { status: 400, message: "Choose an active stage." },
      mixed_pipelines: { status: 400, message: "Stage changes require selected deals to be in the same pipeline." },
      closed_deal: { status: 400, message: "Closed deals must be reopened individually before changing their stage." },
    };
    const error = result.error === "invalid_transition"
      ? { status: 400, message: result.details ?? "The stage change is not valid." }
      : result.error
        ? errors[result.error]
        : undefined;
    if (!error) return res.status(400).json({ error: "Unable to bulk update the selected deals." });
    return res.status(error.status).json({ error: error.message });
  }
  res.json({ data: await serializeDeals(result.deals) });
});

router.post("/deals/import", async (req, res) => {
  const parsedRequest = z.object({
    dryRun: z.boolean().default(true),
    pipelineId: z.number().int().positive().optional(),
    stageId: z.number().int().positive().optional(),
    rows: z.array(z.unknown()).min(1).max(500),
  }).strict().safeParse(req.body);
  if (!parsedRequest.success) {
    return res.status(400).json({ error: "Provide 1–500 deal rows.", details: parsedRequest.error.issues });
  }
  if (req.isSalesperson && parsedRequest.data.rows.some((row) =>
    Boolean(row && typeof row === "object" && "ownerAgentId" in row))) {
    return res.status(400).json({ error: "Salespeople cannot import deals on behalf of another owner." });
  }
  const rowErrors: Array<{ row: number; errors: string[] }> = [];
  const validRows: Array<{ row: number; data: z.infer<typeof dealImportRowSchema> }> = [];
  parsedRequest.data.rows.forEach((value, index) => {
    const row = dealImportRowSchema.safeParse(value);
    if (!row.success) {
      rowErrors.push({ row: index + 2, errors: row.error.issues.map((issue) => `${issue.path.join(".") || "row"}: ${issue.message}`) });
    } else {
      validRows.push({ row: index + 2, data: row.data });
    }
  });

  const pipelineId = parsedRequest.data.pipelineId;
  const [pipeline] = await db.select().from(salesPipelinesTable).where(and(
    eq(salesPipelinesTable.isArchived, false),
    pipelineId ? eq(salesPipelinesTable.id, pipelineId) : eq(salesPipelinesTable.isDefault, true),
  )).limit(1);
  if (!pipeline) return res.status(400).json({ error: "Choose an active sales pipeline." });
  const [pipelineStage] = parsedRequest.data.stageId
    ? await db.select().from(salesPipelineStagesTable).where(and(
      eq(salesPipelineStagesTable.id, parsedRequest.data.stageId),
      eq(salesPipelineStagesTable.pipelineId, pipeline.id),
      eq(salesPipelineStagesTable.isArchived, false),
    )).limit(1)
    : await db.select().from(salesPipelineStagesTable).where(and(
      eq(salesPipelineStagesTable.pipelineId, pipeline.id),
      eq(salesPipelineStagesTable.isArchived, false),
      eq(salesPipelineStagesTable.stageKind, "active"),
    )).orderBy(asc(salesPipelineStagesTable.position)).limit(1);
  if (!pipelineStage || pipelineStage.stageKind !== "active") {
    return res.status(400).json({ error: "Choose an active starting stage in the selected pipeline." });
  }

  const organizationNames = [...new Set(validRows.map(({ data }) => data.organization.toLowerCase()))];
  const organizationPredicates = organizationNames.map((name) => sql`lower(${organizationsTable.name}) = ${name}`);
  const organizations = organizationPredicates.length
    ? await db.select({ id: organizationsTable.id, name: organizationsTable.name }).from(organizationsTable)
      .where(and(eq(organizationsTable.isArchived, false), or(...organizationPredicates)))
    : [];
  const organizationMap = new Map(organizations.map((organization) => [organization.name.toLowerCase(), organization]));
  const stockItemIds = [...new Set(validRows.flatMap(({ data }) => data.stockAllocations.map((allocation) => allocation.stockItemId)))];
  const availableStockItems = stockItemIds.length
    ? await db.select({ id: salesCrmStockItemsTable.id }).from(salesCrmStockItemsTable).where(and(
      inArray(salesCrmStockItemsTable.id, stockItemIds),
      eq(salesCrmStockItemsTable.isDiscontinued, false),
    ))
    : [];
  const availableStockItemIds = new Set(availableStockItems.map((item) => item.id));
  const prepared: Array<{
    row: number;
    data: z.infer<typeof dealImportRowSchema>;
    organization: (typeof organizations)[number];
    ownerAgentId: number;
  }> = [];
  const inputKeys = new Set<string>();
  for (const item of validRows) {
    const organization = organizationMap.get(item.data.organization.toLowerCase());
    const errors: string[] = [];
    if (!organization) errors.push(`Organization “${item.data.organization}” was not found or is archived.`);
    const invalidStockItems = item.data.stockAllocations.filter((allocation) => !availableStockItemIds.has(allocation.stockItemId));
    if (invalidStockItems.length) errors.push("Choose active items from the CRM Stock catalog.");
    const owner = await resolveOwnerAgentId(req, item.data.ownerAgentId);
    if ("error" in owner) errors.push(owner.error ?? "Choose an active salesperson.");
    if (organization) {
      const key = `${organization.id}:${item.data.title.toLowerCase()}`;
      if (inputKeys.has(key)) errors.push("This deal title and organization appear more than once in the import.");
      inputKeys.add(key);
    }
    if (errors.length) {
      rowErrors.push({ row: item.row, errors });
    } else if (organization && !("error" in owner)) {
      prepared.push({ ...item, organization, ownerAgentId: owner.agentId });
    }
  }

  if (prepared.length) {
    const organizationIds = [...new Set(prepared.map((item) => item.organization.id))];
    const titles = [...new Set(prepared.map((item) => item.data.title.toLowerCase()))];
    const titlePredicates = titles.map((title) => sql`lower(${salesDealsTable.title}) = ${title}`);
    const existing = await db.select({
      organizationId: salesDealsTable.organizationId,
      title: salesDealsTable.title,
    }).from(salesDealsTable).where(and(
      eq(salesDealsTable.isArchived, false),
      inArray(salesDealsTable.organizationId, organizationIds),
      or(...titlePredicates),
    ));
    const existingKeys = new Set(existing.map((deal) => `${deal.organizationId}:${deal.title.toLowerCase()}`));
    for (const item of prepared) {
      const key = `${item.organization.id}:${item.data.title.toLowerCase()}`;
      if (existingKeys.has(key) && !rowErrors.some((entry) => entry.row === item.row)) {
        rowErrors.push({ row: item.row, errors: ["A deal with this title already exists for this organization."] });
      }
    }
  }

  if (parsedRequest.data.dryRun) {
    return res.json({ valid: rowErrors.length === 0, rowsChecked: parsedRequest.data.rows.length, errors: rowErrors });
  }
  if (rowErrors.length) {
    return res.status(400).json({ error: "Resolve import validation errors before importing.", errors: rowErrors });
  }

  const created = await db.transaction(async (tx) => {
    const deals = [];
    for (const item of prepared) {
      const [deal] = await tx.insert(salesDealsTable).values({
        pipelineId: pipeline.id,
        pipelineStageId: pipelineStage.id,
        organizationId: item.organization.id,
        ownerAgentId: item.ownerAgentId,
        createdByUserId: actorId(req),
        title: item.data.title,
        label: item.data.label,
        vehicleCount: item.data.vehicleCount,
        value: item.data.value,
        currency: "ZAR",
        expectedCloseDate: item.data.expectedCloseDate ?? null,
        stage: pipelineStage.stageKey,
      }).returning();
      await tx.insert(salesCrmDealStockAllocationsTable).values(item.data.stockAllocations.map((allocation) => ({
        dealId: deal.id,
        stockItemId: allocation.stockItemId,
        quantity: allocation.quantity,
      })));
      await tx.insert(salesDealStageHistoryTable).values({
        dealId: deal.id,
        fromStage: null,
        toStage: pipelineStage.stageKey,
        fromPipelineStageId: null,
        toPipelineStageId: pipelineStage.id,
        changedByUserId: actorId(req),
        note: `Imported from row ${item.row}`,
      });
      if (req.agent?.id !== item.ownerAgentId) {
        await tx.insert(salesDealAssignmentHistoryTable).values({
          dealId: deal.id,
          fromAgentId: null,
          toAgentId: item.ownerAgentId,
          changedByUserId: actorId(req),
          reason: "Deal imported on behalf of salesperson",
        });
      }
      deals.push(deal);
    }
    return deals;
  });
  res.status(201).json({ imported: created.length, data: await serializeDeals(created) });
});

router.patch("/deals/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "Invalid deal id." });
  const parsed = updateDealSchema.safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
    return res.status(400).json({ error: "Provide valid deal fields.", details: parsed.success ? undefined : parsed.error.issues });
  }
  if (req.isSalesperson) {
    const override = rejectSalespersonOverrides(req, req.body, ["ownerAgentId", "owner_agent_id", "salespersonAgentId", "createdByUserId", "wonAt", "isArchived"]);
    if (override) return res.status(400).json({ error: override });
  }

  const result = await db.transaction(async (tx) => {
    const [existing] = await tx.select().from(salesDealsTable).where(eq(salesDealsTable.id, id)).for("update");
    if (!existing) return { error: "not_found" as const };
    if (existing.isArchived) return { error: "archived" as const };
    if (req.isSalesperson && (!req.agent || existing.ownerAgentId !== req.agent.id)) return { error: "forbidden" as const };
    const [owner] = await tx.select({ isArchived: agentsTable.isArchived }).from(agentsTable)
      .where(eq(agentsTable.id, existing.ownerAgentId)).limit(1);
    if (owner?.isArchived) return { error: "archived_owner" as const };

    const update: Partial<typeof salesDealsTable.$inferInsert> = {};
    let targetStage: typeof salesPipelineStagesTable.$inferSelect | undefined;
    const targetPipelineId = parsed.data.pipelineId ?? existing.pipelineId;
    if (parsed.data.stageId !== undefined || parsed.data.stage !== undefined
      || (parsed.data.pipelineId !== undefined && targetPipelineId !== existing.pipelineId)) {
      if (parsed.data.pipelineId !== undefined) {
        const [targetPipeline] = await tx.select({ id: salesPipelinesTable.id }).from(salesPipelinesTable)
          .where(and(eq(salesPipelinesTable.id, targetPipelineId), eq(salesPipelinesTable.isArchived, false))).limit(1);
        if (!targetPipeline) return { error: "invalid_pipeline" as const };
      }
      if (parsed.data.stageId !== undefined) {
        [targetStage] = await tx.select().from(salesPipelineStagesTable)
          .where(and(
            eq(salesPipelineStagesTable.id, parsed.data.stageId),
            eq(salesPipelineStagesTable.pipelineId, targetPipelineId),
            eq(salesPipelineStagesTable.isArchived, false),
          )).limit(1);
      } else if (parsed.data.stage !== undefined) {
        [targetStage] = await tx.select().from(salesPipelineStagesTable)
          .where(and(
            eq(salesPipelineStagesTable.stageKey, parsed.data.stage),
            eq(salesPipelineStagesTable.pipelineId, targetPipelineId),
            eq(salesPipelineStagesTable.isArchived, false),
          )).limit(1);
      } else if (targetPipelineId !== existing.pipelineId) {
        [targetStage] = await tx.select().from(salesPipelineStagesTable)
          .where(and(
            eq(salesPipelineStagesTable.pipelineId, targetPipelineId),
            eq(salesPipelineStagesTable.isArchived, false),
            eq(salesPipelineStagesTable.stageKind, "active"),
          )).orderBy(asc(salesPipelineStagesTable.position)).limit(1);
      }
      if (!targetStage) return { error: "invalid_stage" as const, details: "Choose an active stage in the selected pipeline." };
      const [currentStage] = await tx.select().from(salesPipelineStagesTable)
        .where(eq(salesPipelineStagesTable.id, existing.pipelineStageId)).limit(1);
      if (!currentStage) return { error: "invalid_stage" as const, details: "The current pipeline stage is unavailable." };
      const transitionError = validStageMove(currentStage, targetStage, req.user?.role, parsed.data.note);
      if (transitionError) return { error: "invalid_stage" as const, details: transitionError };
      if (targetStage.stageKind === "won" && existing.organizationId === null && existing.customerLeadCompanyId === null) {
        return { error: "company_required" as const };
      }
      update.pipelineId = targetPipelineId;
      update.pipelineStageId = targetStage.id;
      update.stage = targetStage.stageKey;
      update.wonAt = targetStage.stageKind === "won" ? new Date() : null;
      if (targetStage.stageKind === "won" && existing.organizationId === null && existing.customerLeadCompanyId !== null) {
        const [customerLeadCompany] = await tx.select().from(salesCustomerLeadCompaniesTable)
          .where(eq(salesCustomerLeadCompaniesTable.id, existing.customerLeadCompanyId))
          .for("update");
        if (!customerLeadCompany) return { error: "customer_lead_company_not_found" as const };

        let [organization] = customerLeadCompany.convertedOrganizationId
          ? await tx.select({ id: organizationsTable.id }).from(organizationsTable)
            .where(and(
              eq(organizationsTable.id, customerLeadCompany.convertedOrganizationId),
              eq(organizationsTable.isArchived, false),
            )).limit(1)
          : [];
        if (!organization) {
          [organization] = await tx.select({ id: organizationsTable.id }).from(organizationsTable)
            .where(and(
              sql`lower(btrim(${organizationsTable.name})) = ${customerLeadCompany.name.trim().toLowerCase()}`,
              eq(organizationsTable.isArchived, false),
            )).limit(1);
        }
        if (!organization) {
          [organization] = await tx.insert(organizationsTable).values({ name: customerLeadCompany.name })
            .returning({ id: organizationsTable.id });
        }

        update.organizationId = organization.id;
        update.customerLeadCompanyId = null;
        await tx.update(salesCustomerLeadCompaniesTable).set({
          convertedOrganizationId: organization.id,
          updatedAt: new Date(),
        }).where(eq(salesCustomerLeadCompaniesTable.id, customerLeadCompany.id));
        await tx.update(salesLeadsTable).set({
          organizationId: organization.id,
          status: "converted",
          convertedDealId: existing.id,
          updatedAt: new Date(),
        }).where(and(
          eq(salesLeadsTable.customerLeadCompanyId, customerLeadCompany.id),
          eq(salesLeadsTable.isArchived, false),
          ne(salesLeadsTable.status, "disqualified"),
        ));
      }
    }
    if (parsed.data.title !== undefined) update.title = parsed.data.title;
    if (parsed.data.label !== undefined) update.label = parsed.data.label;
    if (parsed.data.value !== undefined) update.value = parsed.data.value;
    if (parsed.data.contactId !== undefined) {
      if (parsed.data.contactId !== null) {
        const [contact] = await tx.select({ organizationId: contactsTable.organizationId }).from(contactsTable)
          .where(eq(contactsTable.id, parsed.data.contactId)).limit(1);
        if (!contact || contact.organizationId !== existing.organizationId) return { error: "invalid_contact" as const };
      }
      update.contactId = parsed.data.contactId;
    }
    if (parsed.data.expectedCloseDate !== undefined) {
      update.expectedCloseDate = parsed.data.expectedCloseDate;
    }
    update.updatedAt = new Date();
    const [updated] = await tx.update(salesDealsTable).set(update).where(eq(salesDealsTable.id, id)).returning();
    if (targetStage) {
      const [currentStage] = await tx.select().from(salesPipelineStagesTable)
        .where(eq(salesPipelineStagesTable.id, existing.pipelineStageId)).limit(1);
      await tx.insert(salesDealStageHistoryTable).values({
        dealId: id,
        fromStage: currentStage?.stageKey ?? existing.stage,
        toStage: targetStage.stageKey,
        fromPipelineStageId: currentStage?.id ?? null,
        toPipelineStageId: targetStage.id,
        changedByUserId: actorId(req),
        note: parsed.data.note ?? null,
      });
    }
    return { deal: updated };
  });
  if ("error" in result) {
    const status = result.error === "not_found" ? 404 : result.error === "forbidden" ? 403 : 400;
    const messages: Record<string, string> = {
      archived: "Archived deals cannot be changed.",
      archived_owner: "This deal is read-only until reassigned from its archived owner.",
      customer_lead_company_not_found: "The customer lead company could not be found.",
      company_required: "Link this deal to an existing customer or a Customer Lead company before marking it Won.",
      invalid_contact: "Choose a contact belonging to this customer.",
      invalid_pipeline: "Choose an active sales pipeline.",
      not_found: "Deal not found.",
      forbidden: "You can only change your own deals.",
    };
    return res.status(status).json({
      error: result.details ?? (result.error ? messages[result.error] : undefined) ?? "Unable to update deal.",
    });
  }
  res.json({ data: (await serializeDeals([result.deal]))[0] });
});

router.patch("/deals/:id/reassign", async (req, res) => {
  if (!isLeadership(req.user?.role)) return res.status(403).json({ error: "Only Admins and Supervisors can reassign deals." });
  const id = Number(req.params.id);
  const bodySchema = z.object({
    ownerAgentId: z.number().int().positive(),
    reason: z.string().trim().min(1).max(1000),
  }).strict();
  const parsed = bodySchema.safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) {
    return res.status(400).json({ error: "A valid deal, new owner, and reassignment reason are required." });
  }
  const target = await findActiveSalesperson(parsed.data.ownerAgentId);
  if (!target) return res.status(400).json({ error: "Choose an active salesperson." });

  const result = await db.transaction(async (tx) => {
    const [deal] = await tx.select().from(salesDealsTable).where(eq(salesDealsTable.id, id)).for("update");
    if (!deal) return { error: "not_found" as const };
    if (deal.isArchived) return { error: "archived" as const };
    if (deal.ownerAgentId === target.id) return { error: "same_owner" as const };
    await tx.update(salesDealsTable).set({ ownerAgentId: target.id, updatedAt: new Date() }).where(eq(salesDealsTable.id, id));
    await tx.insert(salesDealAssignmentHistoryTable).values({
      dealId: id,
      fromAgentId: deal.ownerAgentId,
      toAgentId: target.id,
      changedByUserId: actorId(req),
      reason: parsed.data.reason,
    });
    return { ok: true as const };
  });
  if ("error" in result) {
    const messages: Record<string, string> = {
      not_found: "Deal not found.",
      archived: "Archived deals cannot be reassigned.",
      same_owner: "Choose a different owner.",
    };
    return res.status(result.error === "not_found" ? 404 : 400).json({ error: result.error ? messages[result.error] : "Unable to reassign deal." });
  }
  const [deal] = await db.select().from(salesDealsTable).where(eq(salesDealsTable.id, id));
  res.json({ data: (await serializeDeals([deal]))[0] });
});

router.patch("/deals/:id/archive", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "Invalid deal id." });
  const [deal] = await db.select().from(salesDealsTable).where(eq(salesDealsTable.id, id)).limit(1);
  if (!deal) return res.status(404).json({ error: "Deal not found." });
  if (!isLeadership(req.user?.role) && (!req.isSalesperson || req.agent?.id !== deal.ownerAgentId)) {
    return res.status(403).json({ error: "You cannot archive this deal." });
  }
  const [updated] = await db.update(salesDealsTable).set({
    isArchived: true,
    archivedAt: new Date(),
    archivedByUserId: actorId(req),
    updatedAt: new Date(),
  }).where(eq(salesDealsTable.id, id)).returning();
  res.json({ data: (await serializeDeals([updated]))[0] });
});

router.patch("/deals/:id/unarchive", async (req, res) => {
  if (!isLeadership(req.user?.role)) return res.status(403).json({ error: "Only Admins and Supervisors can restore deals." });
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "Invalid deal id." });
  const [updated] = await db.update(salesDealsTable).set({
    isArchived: false,
    archivedAt: null,
    archivedByUserId: null,
    updatedAt: new Date(),
  }).where(eq(salesDealsTable.id, id)).returning();
  if (!updated) return res.status(404).json({ error: "Deal not found." });
  res.json({ data: (await serializeDeals([updated]))[0] });
});

router.get("/deals/:id/history", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "Invalid deal id." });
  const [deal] = await db.select({ id: salesDealsTable.id, ownerAgentId: salesDealsTable.ownerAgentId })
    .from(salesDealsTable).where(eq(salesDealsTable.id, id)).limit(1);
  if (!deal) return res.status(404).json({ error: "Deal not found." });
  if (req.isSalesperson && req.agent?.id !== deal.ownerAgentId) return res.status(403).json({ error: "You can only view your own deal history." });
  const [stageHistory, assignmentHistory] = await Promise.all([
    db.select().from(salesDealStageHistoryTable).where(eq(salesDealStageHistoryTable.dealId, id)).orderBy(asc(salesDealStageHistoryTable.changedAt)),
    db.select().from(salesDealAssignmentHistoryTable).where(eq(salesDealAssignmentHistoryTable.dealId, id)).orderBy(asc(salesDealAssignmentHistoryTable.changedAt)),
  ]);
  res.json({ stageHistory, assignmentHistory });
});

router.get("/deals/:id/detail", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "Invalid deal id." });
  const [deal] = await db.select().from(salesDealsTable).where(eq(salesDealsTable.id, id)).limit(1);
  if (!deal) return res.status(404).json({ error: "Deal not found." });
  if (req.isSalesperson && req.agent?.id !== deal.ownerAgentId) return res.status(403).json({ error: "You can only view your own deals." });

  const [serializedDeal] = await serializeDeals([deal]);
  const [fields, fieldValues, activities, stageHistory, assignmentHistory, convertedLeads] = await Promise.all([
    db.select().from(salesCustomFieldsTable)
      .where(and(eq(salesCustomFieldsTable.entityType, "deal"), eq(salesCustomFieldsTable.isArchived, false)))
      .orderBy(asc(salesCustomFieldsTable.position), asc(salesCustomFieldsTable.id)),
    db.select().from(salesDealCustomFieldValuesTable).where(eq(salesDealCustomFieldValuesTable.dealId, id)),
    db.select().from(salesActivitiesTable).where(eq(salesActivitiesTable.dealId, id)),
    db.select().from(salesDealStageHistoryTable).where(eq(salesDealStageHistoryTable.dealId, id)),
    db.select().from(salesDealAssignmentHistoryTable).where(eq(salesDealAssignmentHistoryTable.dealId, id)),
    db.select({ id: salesLeadsTable.id }).from(salesLeadsTable).where(eq(salesLeadsTable.convertedDealId, id)),
  ]);
  const stageIds = [...new Set(stageHistory.flatMap((entry) => [entry.fromPipelineStageId, entry.toPipelineStageId])
    .filter((stageId): stageId is number => stageId !== null))];
  const leadIds = convertedLeads.map((lead) => lead.id);
  const [stages, leadActivities] = await Promise.all([
    stageIds.length
      ? db.select({ id: salesPipelineStagesTable.id, name: salesPipelineStagesTable.name })
        .from(salesPipelineStagesTable).where(inArray(salesPipelineStagesTable.id, stageIds))
      : Promise.resolve([]),
    leadIds.length
      ? db.select().from(salesLeadActivitiesTable).where(inArray(salesLeadActivitiesTable.leadId, leadIds))
      : Promise.resolve([]),
  ]);
  const stageMap = new Map(stages.map((stage) => [stage.id, stage.name]));
  const valueMap = new Map(fieldValues.map((value) => [value.fieldId, value.value]));
  const timeline = [
    ...activities.map((activity) => ({
      id: `activity-${activity.id}`,
      type: "activity" as const,
      occurredAt: activity.occurredAt,
      subject: activity.subject,
      activityType: activity.activityType,
      notes: activity.notes,
    })),
    ...leadActivities.map((activity) => ({
      id: `lead-activity-${activity.id}`,
      type: "activity" as const,
      occurredAt: activity.occurredAt,
      subject: activity.subject,
      activityType: activity.activityType,
      notes: activity.notes,
    })),
    ...stageHistory.map((entry) => ({
      id: `stage-${entry.id}`,
      type: "stage" as const,
      occurredAt: entry.changedAt,
      subject: `${entry.fromPipelineStageId !== null ? stageMap.get(entry.fromPipelineStageId) ?? entry.fromStage : "Created"} → ${entry.toPipelineStageId !== null ? stageMap.get(entry.toPipelineStageId) ?? entry.toStage : entry.toStage}`,
      notes: entry.note,
    })),
    ...assignmentHistory.map((entry) => ({
      id: `assignment-${entry.id}`,
      type: "assignment" as const,
      occurredAt: entry.changedAt,
      subject: `Owner changed to agent ${entry.toAgentId}`,
      notes: entry.reason,
    })),
  ].sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());

  res.json({
    data: {
      ...serializedDeal,
      organization: deal.organizationId
        ? await db.select().from(organizationsTable).where(eq(organizationsTable.id, deal.organizationId)).then((rows) => rows[0] ?? null)
        : null,
      fields: fields.map((field) => ({ ...field, value: valueMap.get(field.id) ?? null })),
      timeline,
    },
  });
});

router.get("/custom-fields", async (req, res) => {
  const entityType = req.query.entityType === "lead" ? "lead" : "deal";
  const includeArchived = req.query.includeArchived === "true";
  if (includeArchived && !isAdmin(req.user?.role)) return res.status(403).json({ error: "Administrator access required." });
  const fields = await db.select().from(salesCustomFieldsTable).where(and(
    eq(salesCustomFieldsTable.entityType, entityType),
    includeArchived ? undefined : eq(salesCustomFieldsTable.isArchived, false),
  )).orderBy(asc(salesCustomFieldsTable.position), asc(salesCustomFieldsTable.id));
  res.json({ data: fields });
});

router.post("/custom-fields", async (req, res) => {
  if (!isAdmin(req.user?.role)) return res.status(403).json({ error: "Only Admins can create CRM custom fields." });
  const parsed = customFieldSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid custom field details.", details: parsed.error.issues });
  if (["single_select", "multi_select"].includes(parsed.data.fieldType) && parsed.data.options.length === 0) {
    return res.status(400).json({ error: "Select fields require at least one option." });
  }
  if (new Set(parsed.data.options).size !== parsed.data.options.length) {
    return res.status(400).json({ error: "Custom field options must be unique." });
  }
  const [field] = await db.insert(salesCustomFieldsTable).values({
    ...parsed.data,
    fieldKey: stageKey(parsed.data.name),
    createdByUserId: actorId(req),
    position: await db.select({ total: count() }).from(salesCustomFieldsTable)
      .where(and(eq(salesCustomFieldsTable.entityType, "deal"), eq(salesCustomFieldsTable.isArchived, false)))
      .then((rows) => Number(rows[0]?.total ?? 0)),
  }).returning();
  res.status(201).json({ data: field });
});

router.patch("/custom-fields/:id/archive", async (req, res) => {
  if (!isAdmin(req.user?.role)) return res.status(403).json({ error: "Only Admins can archive CRM custom fields." });
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "Invalid custom field id." });
  const [field] = await db.update(salesCustomFieldsTable)
    .set({ isArchived: true, updatedAt: new Date() })
    .where(and(eq(salesCustomFieldsTable.id, id), eq(salesCustomFieldsTable.isArchived, false)))
    .returning();
  if (!field) return res.status(404).json({ error: "Custom field not found." });
  res.json({ data: field });
});

router.patch("/deals/:id/custom-fields", async (req, res) => {
  const id = Number(req.params.id);
  const valueSchema = z.union([
    z.string().max(5000),
    z.number().finite(),
    z.array(z.string().max(100)).max(50),
    z.null(),
  ]);
  const parsed = z.object({ values: z.record(z.string(), valueSchema) }).strict().safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) {
    return res.status(400).json({ error: "Provide valid custom field values.", details: parsed.success ? undefined : parsed.error.issues });
  }
  const [deal] = await db.select().from(salesDealsTable).where(eq(salesDealsTable.id, id)).limit(1);
  if (!deal) return res.status(404).json({ error: "Deal not found." });
  if (deal.isArchived) return res.status(409).json({ error: "Archived deals are read-only." });
  if (req.isSalesperson && req.agent?.id !== deal.ownerAgentId) return res.status(403).json({ error: "You can only update your own deals." });
  const fieldKeys = Object.keys(parsed.data.values);
  const fields = fieldKeys.length
    ? await db.select().from(salesCustomFieldsTable).where(and(
      eq(salesCustomFieldsTable.entityType, "deal"),
      eq(salesCustomFieldsTable.isArchived, false),
      inArray(salesCustomFieldsTable.fieldKey, fieldKeys),
    ))
    : [];
  if (fields.length !== fieldKeys.length) return res.status(400).json({ error: "One or more custom fields are unavailable." });
  for (const field of fields) {
    const error = validateCustomFieldValue(field, parsed.data.values[field.fieldKey]);
    if (error) return res.status(400).json({ error });
  }
  await db.transaction(async (tx) => {
    for (const field of fields) {
      await tx.insert(salesDealCustomFieldValuesTable).values({
        dealId: id,
        fieldId: field.id,
        value: parsed.data.values[field.fieldKey],
        updatedByUserId: actorId(req),
        updatedAt: new Date(),
      }).onConflictDoUpdate({
        target: [salesDealCustomFieldValuesTable.dealId, salesDealCustomFieldValuesTable.fieldId],
        set: {
          value: parsed.data.values[field.fieldKey],
          updatedByUserId: actorId(req),
          updatedAt: new Date(),
        },
      });
    }
  });
  res.json({ ok: true });
});

router.get("/activities/calendar", async (req, res) => {
  const month = typeof req.query.month === "string"
    ? req.query.month
    : dateString(sastDateParts(new Date())).slice(0, 7);
  const bounds = getSastMonthBounds(month);
  if (!bounds) return res.status(400).json({ error: "Month must use YYYY-MM format." });
  const requestedAgentId = req.query.salespersonAgentId === undefined ? undefined : Number(req.query.salespersonAgentId);
  if (requestedAgentId !== undefined && (!Number.isSafeInteger(requestedAgentId) || requestedAgentId < 1)) {
    return res.status(400).json({ error: "Salesperson filter must be a positive id." });
  }
  if (req.isSalesperson && !req.agent) {
    return res.status(403).json({ error: "Salesperson identity could not be resolved." });
  }
  const salespersonId = req.isSalesperson ? req.agent?.id : requestedAgentId;
  const rows = await db.select().from(salesActivitiesTable).where(and(
    isNotNull(salesActivitiesTable.nextStepDueAt),
    gte(salesActivitiesTable.nextStepDueAt, bounds.startInclusive),
    lt(salesActivitiesTable.nextStepDueAt, bounds.endExclusive),
    salespersonId ? eq(salesActivitiesTable.salespersonAgentId, salespersonId) : undefined,
  )).orderBy(asc(salesActivitiesTable.nextStepDueAt), asc(salesActivitiesTable.id)).limit(501);
  const limitedRows = rows.slice(0, 500);
  const organizationIds = [...new Set(limitedRows.map((row) => row.organizationId).filter((id): id is number => id !== null))];
  const agentIds = [...new Set(limitedRows.map((row) => row.salespersonAgentId))];
  const dealIds = [...new Set(limitedRows.map((row) => row.dealId).filter((id): id is number => id !== null))];
  const [organizations, agents, deals] = await Promise.all([
    organizationIds.length
      ? db.select({ id: organizationsTable.id, name: organizationsTable.name }).from(organizationsTable).where(inArray(organizationsTable.id, organizationIds))
      : Promise.resolve([]),
    agentIds.length
      ? db.select({ id: agentsTable.id, name: agentsTable.name }).from(agentsTable).where(inArray(agentsTable.id, agentIds))
      : Promise.resolve([]),
    dealIds.length
      ? db.select({ id: salesDealsTable.id, title: salesDealsTable.title }).from(salesDealsTable).where(inArray(salesDealsTable.id, dealIds))
      : Promise.resolve([]),
  ]);
  const organizationMap = new Map(organizations.map((organization) => [organization.id, organization]));
  const agentMap = new Map(agents.map((agent) => [agent.id, agent]));
  const dealMap = new Map(deals.map((deal) => [deal.id, deal]));
  res.json({
    month,
    periodStart: bounds.startDate,
    periodEnd: bounds.endDate,
    truncated: rows.length > 500,
    data: limitedRows.map((row) => ({
      ...row,
      organization: row.organizationId ? organizationMap.get(row.organizationId) ?? null : null,
      salesperson: agentMap.get(row.salespersonAgentId) ?? null,
      deal: row.dealId ? dealMap.get(row.dealId) ?? null : null,
    })),
  });
});

router.get("/activities", async (req, res) => {
  const from = req.query.from ? new Date(String(req.query.from)) : undefined;
  const to = req.query.to ? new Date(String(req.query.to)) : undefined;
  if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))) {
    return res.status(400).json({ error: "Activity date filters must be valid timestamps." });
  }
  const conditions = [
    req.isSalesperson && req.agent ? eq(salesActivitiesTable.salespersonAgentId, req.agent.id) : undefined,
    req.query.salespersonAgentId && isLeadership(req.user?.role) ? eq(salesActivitiesTable.salespersonAgentId, Number(req.query.salespersonAgentId)) : undefined,
    req.query.dealId ? eq(salesActivitiesTable.dealId, Number(req.query.dealId)) : undefined,
    req.query.organizationId ? eq(salesActivitiesTable.organizationId, Number(req.query.organizationId)) : undefined,
    req.query.activityType && activityTypes.includes(req.query.activityType as SalesActivityType)
      ? eq(salesActivitiesTable.activityType, req.query.activityType as SalesActivityType)
      : undefined,
    from ? gte(salesActivitiesTable.occurredAt, from) : undefined,
    to ? lte(salesActivitiesTable.occurredAt, to) : undefined,
    req.query.overdueOnly === "true" ? and(isNotNull(salesActivitiesTable.nextStepDueAt), lt(salesActivitiesTable.nextStepDueAt, new Date())) : undefined,
  ];
  const rows = await db.select().from(salesActivitiesTable).where(and(...conditions))
    .orderBy(desc(salesActivitiesTable.occurredAt)).limit(500);
  const orgIds = [...new Set(rows.map((row) => row.organizationId).filter((id): id is number => id !== null))];
  const agentIds = [...new Set(rows.map((row) => row.salespersonAgentId))];
  const userIds = [...new Set(rows.map((row) => row.createdByUserId).filter((id): id is string => id !== null))];
  const [orgs, agents, users] = await Promise.all([
    orgIds.length
      ? db.select({ id: organizationsTable.id, name: organizationsTable.name }).from(organizationsTable).where(inArray(organizationsTable.id, orgIds))
      : Promise.resolve([]),
    db.select({ id: agentsTable.id, name: agentsTable.name, isArchived: agentsTable.isArchived }).from(agentsTable).where(inArray(agentsTable.id, agentIds)),
    userIds.length
      ? db.select({ id: usersTable.id, firstName: usersTable.firstName, lastName: usersTable.lastName, email: usersTable.email }).from(usersTable).where(inArray(usersTable.id, userIds))
      : Promise.resolve([]),
  ]);
  const orgMap = new Map(orgs.map((row) => [row.id, row]));
  const agentMap = new Map(agents.map((row) => [row.id, row]));
  const userMap = new Map(users.map((row) => [row.id, row]));
  res.json({ data: rows.map((row) => ({
    ...row,
    organization: row.organizationId ? orgMap.get(row.organizationId) ?? null : null,
    salesperson: agentMap.get(row.salespersonAgentId) ?? null,
    createdBy: row.createdByUserId ? userMap.get(row.createdByUserId) ?? null : null,
  })) });
});

router.post("/activities", async (req, res) => {
  if (req.isSalesperson) {
    const override = rejectSalespersonOverrides(req, req.body ?? {}, ["salespersonAgentId", "salesperson_agent_id", "createdByUserId"]);
    if (override) return res.status(400).json({ error: override });
  }
  const parsed = createActivitySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid activity details.", details: parsed.error.issues });
  const body = parsed.data;
  if ((body.nextStep == null) !== (body.nextStepDueAt == null)) {
    return res.status(400).json({ error: "Next step and its due date must be supplied together." });
  }

  let deal: typeof salesDealsTable.$inferSelect | null = null;
  if (body.dealId) {
    const [found] = await db.select().from(salesDealsTable).where(eq(salesDealsTable.id, body.dealId)).limit(1);
    if (!found || found.isArchived) return res.status(400).json({ error: "Choose an active deal." });
    deal = found;
    if (body.organizationId !== undefined && body.organizationId !== deal.organizationId) {
      return res.status(400).json({ error: "Activity organization must match the linked deal." });
    }
    const [dealStage] = await db.select({ stageKind: salesPipelineStagesTable.stageKind })
      .from(salesPipelineStagesTable).where(eq(salesPipelineStagesTable.id, deal.pipelineStageId)).limit(1);
    if (dealStage?.stageKind === "active" && (!body.nextStep || !body.nextStepDueAt)) {
      return res.status(400).json({ error: "Active deals require a next step and due date for each activity." });
    }
    if (req.isSalesperson && req.agent?.id !== deal.ownerAgentId) {
      return res.status(403).json({ error: "You can only log activity against your own deals." });
    }
  }
  const organizationId = deal?.organizationId ?? body.organizationId;
  if (!deal && !organizationId) return res.status(400).json({ error: "Choose an organization when the activity is not linked to a deal." });
  if (organizationId !== undefined) {
    const [organization] = await db.select({ id: organizationsTable.id }).from(organizationsTable)
      .where(and(eq(organizationsTable.id, organizationId), eq(organizationsTable.isArchived, false))).limit(1);
    if (!organization) return res.status(400).json({ error: "Choose an active organization." });
  }

  const salespersonId = req.isSalesperson
    ? req.agent?.id
    : body.salespersonAgentId ?? (req.agent?.isSalesperson && !req.agent.isArchived ? req.agent.id : undefined);
  if (!salespersonId) return res.status(400).json({ error: "salespersonAgentId is required." });
  const salesperson = await findActiveSalesperson(salespersonId);
  if (!salesperson) return res.status(400).json({ error: "Choose an active salesperson." });

  const [activity] = await db.insert(salesActivitiesTable).values({
    dealId: deal?.id ?? null,
    organizationId: organizationId ?? null,
    salespersonAgentId: salespersonId,
    createdByUserId: actorId(req),
    activityType: body.activityType,
    subject: body.subject ?? null,
    notes: body.notes ?? null,
    durationMinutes: body.durationMinutes,
    outcome: body.outcome ?? null,
    nextStep: body.nextStep ?? null,
    nextStepDueAt: body.nextStepDueAt ? new Date(body.nextStepDueAt) : null,
    occurredAt: body.occurredAt ? new Date(body.occurredAt) : new Date(),
  }).returning();
  res.status(201).json({ data: activity });
});

router.get("/goals", async (req, res) => {
  const period = goalPeriods.includes(req.query.period as SalesGoalPeriod)
    ? req.query.period as SalesGoalPeriod
    : "monthly";
  const conditions = [
    eq(salesGoalsTable.period, period),
    req.isSalesperson && req.agent ? eq(salesGoalsTable.agentId, req.agent.id) : undefined,
    req.query.agentId && isLeadership(req.user?.role) ? eq(salesGoalsTable.agentId, Number(req.query.agentId)) : undefined,
  ];
  const goals = await db.select().from(salesGoalsTable).where(and(...conditions))
    .orderBy(asc(salesGoalsTable.periodStart), asc(salesGoalsTable.agentId));
  const agentIds = [...new Set(goals.map((goal) => goal.agentId))];
  const agents = agentIds.length
    ? await db.select({ id: agentsTable.id, name: agentsTable.name, isArchived: agentsTable.isArchived })
      .from(agentsTable).where(inArray(agentsTable.id, agentIds))
    : [];
  const agentMap = new Map(agents.map((agent) => [agent.id, agent]));
  const data = await Promise.all(goals.map(async (goal) => {
    const bounds = getCustomSastBounds(goal.periodStart, goal.periodEnd);
    const [activityRow, createdRow, wonRow, valueRow] = await Promise.all([
      db.select({ total: count() }).from(salesActivitiesTable).where(and(
        eq(salesActivitiesTable.salespersonAgentId, goal.agentId),
        gte(salesActivitiesTable.occurredAt, bounds.startInclusive),
        lt(salesActivitiesTable.occurredAt, bounds.endExclusive),
      )),
      db.select({ total: count() }).from(salesDealsTable).where(and(
        eq(salesDealsTable.ownerAgentId, goal.agentId),
        gte(salesDealsTable.createdAt, bounds.startInclusive),
        lt(salesDealsTable.createdAt, bounds.endExclusive),
      )),
      db.select({ total: count() }).from(salesDealsTable).where(and(
        eq(salesDealsTable.ownerAgentId, goal.agentId),
        isNotNull(salesDealsTable.wonAt),
        gte(salesDealsTable.wonAt, bounds.startInclusive),
        lt(salesDealsTable.wonAt, bounds.endExclusive),
      )),
      db.select({ total: sum(salesDealsTable.value) }).from(salesDealsTable).where(and(
        eq(salesDealsTable.ownerAgentId, goal.agentId),
        isNotNull(salesDealsTable.wonAt),
        gte(salesDealsTable.wonAt, bounds.startInclusive),
        lt(salesDealsTable.wonAt, bounds.endExclusive),
      )),
    ]);
    return {
      ...goal,
      agent: agentMap.get(goal.agentId) ?? null,
      progress: {
        activities: Number(activityRow[0]?.total ?? 0),
        dealsCreated: Number(createdRow[0]?.total ?? 0),
        dealsWon: Number(wonRow[0]?.total ?? 0),
        valueWon: Number(valueRow[0]?.total ?? 0),
      },
    };
  }));
  res.json({ data });
});

router.post("/goals", async (req, res) => {
  if (req.user?.role !== "admin") return res.status(403).json({ error: "Only Admins can create sales goals." });
  const parsed = createGoalSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid goal details.", details: parsed.error.issues });
  if (!parsed.data.agentId) {
    if (!req.agent?.isSalesperson || req.agent.isArchived) {
      return res.status(400).json({ error: "agentId is required when the Admin is not a salesperson." });
    }
  }
  const agentId = parsed.data.agentId ?? req.agent!.id;
  const agent = await findActiveSalesperson(agentId);
  if (!agent) return res.status(400).json({ error: "Choose an active salesperson." });
  if (!validGoalRange(parsed.data.period, parsed.data.periodStart, parsed.data.periodEnd)) {
    return res.status(400).json({ error: "Goal dates must match a complete SAST week, month, or calendar quarter." });
  }
  try {
    const [goal] = await db.insert(salesGoalsTable).values({
      agentId,
      createdByUserId: actorId(req),
      period: parsed.data.period,
      periodStart: parsed.data.periodStart,
      periodEnd: parsed.data.periodEnd,
      targetActivities: parsed.data.targetActivities,
      targetDealsCreated: parsed.data.targetDealsCreated,
      targetDealsWon: parsed.data.targetDealsWon,
      targetValue: parsed.data.targetValue,
    }).returning();
    res.status(201).json({ data: goal });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") {
      return res.status(409).json({ error: "A goal already exists for this salesperson and period." });
    }
    throw error;
  }
});

function crmSmtpServerConfig() {
  const host = process.env.CRM_SMTP_HOST?.trim() || process.env.SMTP_HOST?.trim();
  if (!host) return null;
  const port = Number(process.env.CRM_SMTP_PORT || process.env.SMTP_PORT || 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return {
    host,
    port,
    secure: (process.env.CRM_SMTP_SECURE || process.env.SMTP_SECURE || (port === 465 ? "true" : "false")).toLowerCase() === "true",
  };
}

function crmImapServerConfig() {
  const host = process.env.CRM_IMAP_HOST?.trim();
  if (!host) return null;
  const port = Number(process.env.CRM_IMAP_PORT || 993);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return {
    host,
    port,
    secure: (process.env.CRM_IMAP_SECURE || "true").toLowerCase() !== "false",
    mailbox: process.env.CRM_IMAP_MAILBOX?.trim() || "INBOX",
  };
}

function crmMailAgentId(req: Request) {
  return req.agent && req.agent.isSalesperson && !req.agent.isArchived ? req.agent.id : null;
}

async function requireCrmMailAccount(req: Request, res: Response) {
  const agentId = crmMailAgentId(req);
  if (!agentId) {
    res.status(403).json({ error: "Connect CRM Mail to an active SalesDesk Agent profile." });
    return null;
  }
  const [account] = await db.select().from(salesMailAccountsTable)
    .where(eq(salesMailAccountsTable.agentId, agentId)).limit(1);
  if (!account) {
    res.status(409).json({ error: "Connect your personal mailbox before using CRM Mail." });
    return null;
  }
  return { agentId, account };
}

router.get("/mail/status", async (req, res) => {
  const agentId = crmMailAgentId(req);
  const [account] = agentId
    ? await db.select({
      emailAddress: salesMailAccountsTable.emailAddress,
      smtpUsername: salesMailAccountsTable.smtpUsername,
      imapUsername: salesMailAccountsTable.imapUsername,
    }).from(salesMailAccountsTable).where(eq(salesMailAccountsTable.agentId, agentId)).limit(1)
    : [];
  const encryptionConfigured = isCrmMailCredentialEncryptionConfigured();
  const smtpServerConfigured = Boolean(crmSmtpServerConfig());
  const imapServerConfigured = Boolean(crmImapServerConfig());
  res.json({
    data: {
      hasSalespersonProfile: agentId !== null,
      mailboxConfigured: Boolean(account),
      emailAddress: account?.emailAddress ?? null,
      smtpUsername: account?.smtpUsername ?? null,
      imapUsername: account?.imapUsername ?? null,
      smtpConfigured: Boolean(account && smtpServerConfigured && encryptionConfigured),
      imapConfigured: Boolean(account && imapServerConfigured && encryptionConfigured),
      smtpServerConfigured,
      imapServerConfigured,
      encryptionConfigured,
      imapMailbox: crmImapServerConfig()?.mailbox ?? null,
    },
  });
});

router.put("/mail/account", async (req, res) => {
  const agentId = crmMailAgentId(req);
  if (!agentId) return res.status(403).json({ error: "Connect CRM Mail to an active SalesDesk Agent profile." });
  const parsed = mailAccountSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid mailbox settings.", details: parsed.error.issues });
  if (!crmSmtpServerConfig() || !crmImapServerConfig()) {
    return res.status(503).json({ error: "CRM SMTP and IMAP server hosts must be configured by the administrator." });
  }
  if (!isCrmMailCredentialEncryptionConfigured()) {
    return res.status(503).json({ error: "CRM mailbox credential encryption is not configured by the administrator." });
  }

  const smtpPasswordEncrypted = encryptCrmMailCredential(parsed.data.smtpPassword);
  const imapPasswordEncrypted = encryptCrmMailCredential(parsed.data.imapPassword);
  try {
    await db.insert(salesMailAccountsTable).values({
      agentId,
      emailAddress: parsed.data.emailAddress,
      smtpUsername: parsed.data.smtpUsername,
      smtpPasswordEncrypted,
      imapUsername: parsed.data.imapUsername,
      imapPasswordEncrypted,
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: salesMailAccountsTable.agentId,
      set: {
        emailAddress: parsed.data.emailAddress,
        smtpUsername: parsed.data.smtpUsername,
        smtpPasswordEncrypted,
        imapUsername: parsed.data.imapUsername,
        imapPasswordEncrypted,
        updatedAt: new Date(),
      },
    });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") {
      return res.status(409).json({ error: "That mailbox address is already connected to another Agent profile." });
    }
    throw error;
  }

  res.json({ data: { emailAddress: parsed.data.emailAddress } });
});

router.delete("/mail/account", async (req, res) => {
  const agentId = crmMailAgentId(req);
  if (!agentId) return res.status(403).json({ error: "Connect CRM Mail to an active SalesDesk Agent profile." });
  await db.delete(salesMailAccountsTable).where(eq(salesMailAccountsTable.agentId, agentId));
  res.status(204).end();
});

router.get("/mail/messages", async (req, res) => {
  const mailbox = await requireCrmMailAccount(req, res);
  if (!mailbox) return;
  const folder = req.query.folder === "sent" || req.query.folder === "draft" ? req.query.folder : "inbox";
  const rows = await db.select().from(salesMailMessagesTable)
    .where(and(
      eq(salesMailMessagesTable.mailboxAgentId, mailbox.agentId),
      eq(salesMailMessagesTable.folder, folder),
    ))
    .orderBy(desc(folder === "sent" ? salesMailMessagesTable.sentAt : salesMailMessagesTable.receivedAt), desc(salesMailMessagesTable.createdAt))
    .limit(500);
  res.json({ data: rows });
});

router.get("/mail/templates", async (_req, res) => {
  const rows = await db.select().from(salesMailTemplatesTable)
    .where(eq(salesMailTemplatesTable.isArchived, false))
    .orderBy(asc(salesMailTemplatesTable.name));
  res.json({ data: rows });
});

router.post("/mail/templates", async (req, res) => {
  const parsed = mailTemplateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid mail template.", details: parsed.error.issues });
  try {
    const [template] = await db.insert(salesMailTemplatesTable).values({
      name: parsed.data.name,
      subject: parsed.data.subject,
      bodyText: parsed.data.bodyText,
      createdByUserId: actorId(req),
    }).returning();
    res.status(201).json({ data: template });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") {
      return res.status(409).json({ error: "A mail template with that name already exists." });
    }
    throw error;
  }
});

router.post("/mail/drafts", async (req, res) => {
  const parsed = mailMessageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid draft.", details: parsed.error.issues });
  const mailbox = await requireCrmMailAccount(req, res);
  if (!mailbox) return;
  const [draft] = await db.insert(salesMailMessagesTable).values({
    mailboxAgentId: mailbox.agentId,
    folder: "draft",
    direction: "outbound",
    fromAddress: mailbox.account.emailAddress,
    toAddresses: parsed.data.to,
    ccAddresses: parsed.data.cc ?? [],
    bccAddresses: parsed.data.bcc ?? [],
    subject: parsed.data.subject,
    textBody: parsed.data.textBody,
    htmlBody: parsed.data.htmlBody ?? null,
    dealId: parsed.data.dealId ?? null,
    leadId: parsed.data.leadId ?? null,
    organizationId: parsed.data.organizationId ?? null,
    inReplyTo: parsed.data.inReplyTo ?? null,
    createdByUserId: actorId(req),
  }).returning();
  res.status(201).json({ data: draft });
});

router.post("/mail/send", async (req, res) => {
  const parsed = mailMessageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid email.", details: parsed.error.issues });
  if (!parsed.data.to.length) return res.status(400).json({ error: "At least one recipient is required." });
  const mailbox = await requireCrmMailAccount(req, res);
  if (!mailbox) return;
  const smtp = crmSmtpServerConfig();
  if (!smtp) return res.status(503).json({ error: "CRM SMTP server is not configured." });
  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: {
      user: mailbox.account.smtpUsername,
      pass: decryptCrmMailCredential(mailbox.account.smtpPasswordEncrypted),
    },
  });
  try {
    await transporter.sendMail({
      from: mailbox.account.emailAddress,
      to: parsed.data.to,
      cc: parsed.data.cc,
      bcc: parsed.data.bcc,
      subject: parsed.data.subject,
      text: parsed.data.textBody,
      html: parsed.data.htmlBody ?? undefined,
      inReplyTo: parsed.data.inReplyTo ?? undefined,
    });
  } catch (error) {
    return res.status(502).json({ error: "Email delivery failed.", details: error instanceof Error ? error.message : "SMTP send failed" });
  }
  const [sent] = await db.insert(salesMailMessagesTable).values({
    mailboxAgentId: mailbox.agentId,
    folder: "sent",
    direction: "outbound",
    fromAddress: mailbox.account.emailAddress,
    toAddresses: parsed.data.to,
    ccAddresses: parsed.data.cc ?? [],
    bccAddresses: parsed.data.bcc ?? [],
    subject: parsed.data.subject,
    textBody: parsed.data.textBody,
    htmlBody: parsed.data.htmlBody ?? null,
    isRead: true,
    dealId: parsed.data.dealId ?? null,
    leadId: parsed.data.leadId ?? null,
    organizationId: parsed.data.organizationId ?? null,
    inReplyTo: parsed.data.inReplyTo ?? null,
    createdByUserId: actorId(req),
    sentAt: new Date(),
  }).returning();
  res.status(201).json({ data: sent });
});

router.patch("/mail/messages/:id/read", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "Invalid mail message." });
  const mailbox = await requireCrmMailAccount(req, res);
  if (!mailbox) return;
  const parsed = z.object({ isRead: z.boolean() }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid read status." });
  const [message] = await db.update(salesMailMessagesTable)
    .set({ isRead: parsed.data.isRead, updatedAt: new Date() })
    .where(and(
      eq(salesMailMessagesTable.id, id),
      eq(salesMailMessagesTable.mailboxAgentId, mailbox.agentId),
    ))
    .returning();
  if (!message) return res.status(404).json({ error: "Mail message not found." });
  res.json({ data: message });
});

router.post("/mail/messages/:id/link", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "Invalid mail message." });
  const mailbox = await requireCrmMailAccount(req, res);
  if (!mailbox) return;
  const parsed = z.object({
    dealId: z.number().int().positive().nullable().optional(),
    leadId: z.number().int().positive().nullable().optional(),
    organizationId: z.number().int().positive().nullable().optional(),
  }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid CRM link.", details: parsed.error.issues });
  const [message] = await db.update(salesMailMessagesTable)
    .set({
      dealId: parsed.data.dealId ?? null,
      leadId: parsed.data.leadId ?? null,
      organizationId: parsed.data.organizationId ?? null,
      updatedAt: new Date(),
    })
    .where(and(
      eq(salesMailMessagesTable.id, id),
      eq(salesMailMessagesTable.mailboxAgentId, mailbox.agentId),
    ))
    .returning();
  if (!message) return res.status(404).json({ error: "Mail message not found." });
  res.json({ data: message });
});

router.post("/mail/sync", async (req, res) => {
  const mailbox = await requireCrmMailAccount(req, res);
  if (!mailbox) return;
  const imap = crmImapServerConfig();
  if (!imap) return res.status(503).json({ error: "CRM IMAP server is not configured." });
  const client = new ImapFlow({
    host: imap.host,
    port: imap.port,
    secure: imap.secure,
    auth: {
      user: mailbox.account.imapUsername,
      pass: decryptCrmMailCredential(mailbox.account.imapPasswordEncrypted),
    },
    logger: false,
  });
  let imported = 0;
  try {
    await client.connect();
    const lock = await client.getMailboxLock(imap.mailbox);
    try {
      const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const searchResult = await client.search({ since }, { uid: true });
      const uids = Array.isArray(searchResult) ? searchResult.slice(-500) : [];
      for (const uid of uids) {
        const externalId = `agent-${mailbox.agentId}|${uid}`;
        const existing = await db.select({ id: salesMailMessagesTable.id })
          .from(salesMailMessagesTable).where(eq(salesMailMessagesTable.externalId, externalId)).limit(1);
        if (existing.length) continue;
        const envelope = await client.fetchOne(uid, { envelope: true, source: true }, { uid: true }) as
          | { source?: Buffer | Uint8Array; envelope?: { subject?: string; date?: Date; from?: Array<{ address?: string }>; to?: Array<{ address?: string }>; cc?: Array<{ address?: string }> } }
          | undefined;
        if (!envelope?.source) continue;
        const source = Buffer.isBuffer(envelope.source) ? envelope.source : Buffer.from(envelope.source);
        const parsed = await simpleParser(source);
        const fromAddress = envelope.envelope?.from?.[0]?.address || "unknown";
        const toAddresses = (envelope.envelope?.to ?? [])
          .map((address: { address?: string }) => address.address)
          .filter((address): address is string => Boolean(address));
        const ccAddresses = (envelope.envelope?.cc ?? [])
          .map((address: { address?: string }) => address.address)
          .filter((address): address is string => Boolean(address));

        let leadId: number | null = null;
        let organizationId: number | null = null;
        let dealId: number | null = null;
        const sender = fromAddress.toLowerCase();
        const lead = await db.select({ id: salesLeadsTable.id, convertedDealId: salesLeadsTable.convertedDealId })
          .from(salesLeadsTable).where(and(
            eq(salesLeadsTable.ownerAgentId, mailbox.agentId),
            ilike(salesLeadsTable.email, sender),
          )).limit(1);
        if (lead.length) {
          leadId = lead[0].id;
          if (lead[0].convertedDealId) {
            const [ownedDeal] = await db.select({ id: salesDealsTable.id }).from(salesDealsTable).where(and(
              eq(salesDealsTable.id, lead[0].convertedDealId),
              eq(salesDealsTable.ownerAgentId, mailbox.agentId),
            )).limit(1);
            dealId = ownedDeal?.id ?? null;
          }
        }
        if (!organizationId) {
          const contact = await db.select({ organizationId: contactsTable.organizationId })
            .from(contactsTable).where(ilike(contactsTable.email, sender)).limit(1);
          organizationId = contact[0]?.organizationId ?? null;
        }
        await db.insert(salesMailMessagesTable).values({
          mailboxAgentId: mailbox.agentId,
          externalId,
          threadId: parsed.messageId ?? null,
          inReplyTo: parsed.inReplyTo ?? null,
          folder: "inbox",
          direction: "inbound",
          fromAddress,
          toAddresses,
          ccAddresses,
          bccAddresses: [],
          subject: parsed.subject || envelope.envelope?.subject || "(No subject)",
          textBody: parsed.text ?? "",
          htmlBody: parsed.html || null,
          isRead: false,
          dealId,
          leadId,
          organizationId,
          createdByUserId: actorId(req),
          receivedAt: parsed.date || envelope.envelope?.date || new Date(),
        });
        imported += 1;
      }
    } finally {
      lock.release();
    }
  } catch (error) {
    return res.status(502).json({ error: "CRM IMAP sync failed.", details: error instanceof Error ? error.message : "IMAP sync failed" });
  } finally {
    await client.logout().catch(() => undefined);
  }
  res.json({ data: { imported } });
});

export default router;
