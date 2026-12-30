import { Router, type Request, type Response } from "express";
import { broadcast } from "../lib/ws-manager";
import { db, slaPoliciesTable, systemSettingsTable } from "@workspace/db";
import {
  ticketsTable,
  agentsTable,
  contactsTable,
  organizationsTable,
  organizationSitesTable,
  commentsTable,
  activityEventsTable,
  fieldAgentStockTable,
  fieldAgentsTable,
  serviceJobCardsTable,
  stockItemsTable,
  ticketStockUsageTable,
  stockMovementsTable,
  serviceTicketWorkflowsTable,
  ticketTemplatesTable,
} from "@workspace/db";
import {
  eq,
  count,
  and,
  or,
  ilike,
  sql,
  desc,
  asc,
  inArray,
  gte,
  lte,
  notExists,
  isNotNull,
} from "drizzle-orm";
import {
  CreateTicketBody,
  UpdateTicketBody,
  UpdateTicketParams,
  GetTicketParams,
  DeleteTicketParams,
  ListTicketsQueryParams,
  ListTicketCommentsParams,
  CreateTicketCommentBody,
  CreateTicketCommentParams,
} from "@workspace/api-zod";
import { notifyMentionedContacts, resolveMentionedContacts } from "../lib/mentions";
import { notifyTicketAssignee } from "../lib/ticket-assignment-email";
import { notifyTicketAssigneePush } from "../lib/ticket-assignment-push";
import { addBusinessMinutes, getDefaultBusinessHoursSchedule } from "../lib/business-hours";
import { evaluateTicketSla } from "../lib/ticket-sla";
import { evaluateTicketRules } from "../lib/ticket-rules";
import { departmentValues, type Department } from "../lib/ticket-job-cards";
import { isJohannesburgToday } from "../lib/business-date";
import { z } from "zod";

const router = Router();

function isTicketManager(req: Request) {
  return req.user?.role === "admin" || req.user?.role === "supervisor";
}

function getAgentTicketVisibilityCondition(req: Request) {
  if (isTicketManager(req)) return undefined;
  if (req.user?.role !== "agent") return sql`FALSE`;
  if (!req.agent?.id) return sql`FALSE`;

  const department = req.agent.department;
  return department
    ? or(
      eq(ticketsTable.assigneeId, req.agent.id),
      eq(ticketsTable.department, department),
    )
    : eq(ticketsTable.assigneeId, req.agent.id);
}

function canAccessTicketDepartment(req: Request, ticket: { department: string | null; assigneeId: number | null }) {
  if (req.user?.role === "admin" || req.user?.role === "supervisor") return true;
  if (req.user?.role !== "agent") return false;
  return ticket.assigneeId === req.agent?.id || (
    ticket.department != null
    && req.agent?.department != null
    && ticket.department === req.agent.department
  );
}

async function isServiceWorkflowTicket(ticketId: number) {
  const [workflow] = await db.select({ ticketId: serviceTicketWorkflowsTable.ticketId })
    .from(serviceTicketWorkflowsTable)
    .where(and(
      eq(serviceTicketWorkflowsTable.ticketId, ticketId),
      eq(serviceTicketWorkflowsTable.source, "service"),
    ))
    .limit(1);
  return Boolean(workflow);
}
async function hasJobCardWorkflow(ticketId: number) {
  const [workflow] = await db.select({ ticketId: serviceTicketWorkflowsTable.ticketId })
    .from(serviceTicketWorkflowsTable)
    .where(eq(serviceTicketWorkflowsTable.ticketId, ticketId))
    .limit(1);
  return Boolean(workflow);
}
async function hasActiveServiceWork(ticketId: number) {
  const [workflow] = await db.select({ ticketId: serviceTicketWorkflowsTable.ticketId })
    .from(serviceTicketWorkflowsTable)
    .where(and(
      eq(serviceTicketWorkflowsTable.ticketId, ticketId),
      or(
        isNotNull(serviceTicketWorkflowsTable.workType),
        eq(serviceTicketWorkflowsTable.source, "service"),
      ),
    ))
    .limit(1);
  return Boolean(workflow);
}

const bulkAssignmentSchema = z.object({
  ticketIds: z.array(z.number().int().positive()).min(1).max(100)
    .refine((ticketIds) => new Set(ticketIds).size === ticketIds.length, "Ticket IDs must be unique."),
  assigneeId: z.number().int().positive(),
});

type AgentRow = typeof agentsTable.$inferSelect;
type ContactRow = typeof contactsTable.$inferSelect;
type OrgRow = typeof organizationsTable.$inferSelect;

function descriptionField(description: string | null | undefined, labels: string[]) {
  if (!description) return null;
  const pattern = labels.map((label) => label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const match = description.match(new RegExp(`(?:^|\\n)\\s*(?:${pattern})\\s*:\\s*([^\\n]*)`, "i"));
  return match?.[1]?.trim() || null;
}

const templateTicketFieldByKey: Record<string, string> = {
  client: "client",
  fleetnum: "fleetNum",
  reg: "reg",
  vin: "vin",
  engine: "engine",
  make: "make",
  model: "model",
  colour: "colour",
  color: "colour",
  odo: "odo",
  odometer: "odo",
  deviceid: "deviceId",
  cameraid: "deviceId",
  devicecellno: "deviceCellNo",
  cameracellno: "deviceCellNo",
  devicetype: "deviceType",
  cameratype: "deviceType",
  trackingimei: "trackingImei",
  trackingcellnum: "trackingCellNum",
  trackingtype: "trackingType",
  vesanum: "vesaNum",
  hours: "hours",
  hrs: "hours",
};

function mapTemplateDataToJobCardFields(templateData?: Array<{ key: string; label: string; value: string }>) {
  const fieldByKey: Record<string, string> = {
    fleetnum: "fleetNum",
    fleetno: "fleetNum",
    fleetnumber: "fleetNum",
    reg: "reg",
    regno: "reg",
    registration: "reg",
    vehicleregistration: "reg",
    numberplate: "reg",
    deviceid: "deviceId",
    cameraid: "deviceId",
    devicetype: "deviceType",
    cameratype: "deviceType",
    devicecell: "deviceCell",
    devicecellno: "deviceCell",
    cameracell: "deviceCell",
    cameracellno: "deviceCell",
    cameracellnumber: "deviceCell",
    trackingimei: "trackingImei",
    trackerimei: "trackingImei",
    trackingtype: "trackingType",
    trackertype: "trackingType",
    trackingcellnum: "trackingCellNum",
    trackingcellno: "trackingCellNum",
    trackingcellnumber: "trackingCellNum",
    trackercell: "trackingCellNum",
    make: "make",
    vehiclemake: "make",
    model: "model",
    vehiclemodel: "model",
    colour: "colour",
    color: "colour",
    vehiclecolour: "colour",
    vehiclecolor: "colour",
    vesa: "vesa",
    vesanum: "vesa",
    hours: "hours",
    hrs: "hours",
  };
  const mapped: Record<string, string | null> = {};
  for (const field of templateData ?? []) {
    const key = String(field.key || field.label).trim().toLowerCase().replace(/[^a-z0-9]/g, "");
    const jobCardField = fieldByKey[key];
    if (jobCardField) mapped[jobCardField] = field.value || null;
  }
  return mapped;
}

function mapTemplateDataToTicketFields(templateData?: Array<{ key: string; label: string; value: string }>) {
  const mapped: Record<string, string | null> = {
    client: null,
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
  };
  for (const field of templateData ?? []) {
    const key = String(field.key || field.label).trim().toLowerCase().replace(/[^a-z0-9]/g, "");
    const ticketField = templateTicketFieldByKey[key];
    if (ticketField) mapped[ticketField] = field.value;
  }
  return mapped;
}

async function resolvePolicyDueAt(priority: string, explicitDueAt?: string | null) {
  if (explicitDueAt) return new Date(explicitDueAt);

  const normalizedPriority = priority.toLowerCase();
  const [policy] = await db
    .select()
    .from(slaPoliciesTable)
    .where(and(eq(slaPoliciesTable.priority, normalizedPriority), eq(slaPoliciesTable.isActive, true)))
    .orderBy(desc(slaPoliciesTable.id))
    .limit(1);

  if (!policy) return null;

  const baseStart = new Date();
  const schedule = await getDefaultBusinessHoursSchedule();
  return addBusinessMinutes(baseStart, policy.resolutionMinutes, schedule);
}

async function findLeastLoadedOnlineAgent(excludedAgentIds: number[] = []) {
  const onlineAgents = await db
    .select({
      id: agentsTable.id,
      name: agentsTable.name,
      isOnline: agentsTable.isOnline,
    })
    .from(agentsTable)
    .where(and(eq(agentsTable.isOnline, true), excludedAgentIds.length ? sql`${agentsTable.id} NOT IN (${excludedAgentIds})` : sql`TRUE`));

  const agentsWithLoad = await Promise.all(
    onlineAgents.map(async (agent) => {
      const [loadRow] = await db
        .select({ cnt: count() })
        .from(ticketsTable)
        .where(and(eq(ticketsTable.assigneeId, agent.id), sql`${ticketsTable.status} NOT IN ('solved','closed')`));

      return {
        ...agent,
        openTicketCount: Number(loadRow?.cnt ?? 0),
      };
    }),
  );

  agentsWithLoad.sort((a, b) => a.openTicketCount - b.openTicketCount || a.name.localeCompare(b.name));
  return agentsWithLoad[0] ?? null;
}

function serializeAgent(a: AgentRow | null | undefined, openCount = 0) {
  if (!a) return null;
  return {
    id: a.id,
    name: a.name,
    email: a.email,
    role: a.role,
    department: (a as AgentRow & { department?: string | null }).department ?? null,
    avatarUrl: a.avatarUrl,
    isOnline: a.isOnline,
    openTicketCount: openCount,
    createdAt: a.createdAt.toISOString(),
  };
}

function serializeContact(c: ContactRow | null | undefined) {
  if (!c) return null;
  return {
    id: c.id,
    name: c.name,
    email: c.email,
    phone: c.phone,
    organizationId: c.organizationId,
    organization: null,
    role: c.role,
    tags: c.tags,
    notes: c.notes,
    ticketCount: 0,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

function serializeOrg(o: OrgRow | null | undefined) {
  if (!o) return null;
  return {
    id: o.id,
    name: o.name,
    domain: o.domain,
    industry: o.industry,
    plan: o.plan,
    address: o.address,
    notes: o.notes,
    contactCount: 0,
    ticketCount: 0,
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
  };
}

export function serializeTicket(
  t: typeof ticketsTable.$inferSelect,
  agent: AgentRow | null | undefined,
  contact: ContactRow | null | undefined,
  org: OrgRow | null | undefined,
  commentCount: number,
  routingReason?: string | null,
) {
  const row = t as any;

  return {
    id: row.id,
    subject: row.subject,
    description: row.description,
    status: row.status,
    priority: row.priority,
    type: row.type,
    channel: row.channel,
    department: row.department ?? null,
    assigneeId: row.assigneeId,
    assignee: serializeAgent(agent),
    requesterId: row.requesterId,
    requester: serializeContact(contact),
    organizationId: row.organizationId,
    organization: serializeOrg(org),
    siteId: row.siteId ?? null,
    siteName: row.siteName ?? null,
    siteAddress: row.siteAddress ?? null,
    tags: row.tags,
    dueAt: row.dueAt?.toISOString() ?? null,
    scheduledAt: row.scheduledAt?.toISOString() ?? null,
    firstResponseAt: row.firstResponseAt?.toISOString() ?? null,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    satisfaction: row.satisfaction,
    mergedIntoId: row.mergedIntoId ?? null,
    attachments: row.attachments ?? [],
    ticketTemplateId: row.ticketTemplateId ?? null,
    templateData: row.templateData ?? [],
    client: row.client ?? null,
    fleetNum: row.fleetNum ?? descriptionField(row.description, ["fleet num", "fleet no", "fleet number"]),
    reg: row.reg ?? descriptionField(row.description, ["reg", "registration", "number plate"]),
    vin: row.vin ?? descriptionField(row.description, ["vin"]),
    engine: row.engine ?? descriptionField(row.description, ["engine"]),
    make: row.make ?? descriptionField(row.description, ["make"]),
    model: row.model ?? descriptionField(row.description, ["model"]),
    colour: row.colour ?? descriptionField(row.description, ["colour", "color"]),
    odo: row.odo ?? descriptionField(row.description, ["odo", "odometer"]),
    deviceId: row.deviceId ?? descriptionField(row.description, ["device id"]),
    deviceCellNo: row.deviceCellNo ?? descriptionField(row.description, ["device cell no", "device cell"]),
    deviceType: row.deviceType ?? descriptionField(row.description, ["device type", "camera type"]),
    trackingImei: row.trackingImei ?? descriptionField(row.description, ["tracking imei"]),
    trackingCellNum: row.trackingCellNum ?? descriptionField(row.description, ["tracking cell num", "tracking cell number"]),
    trackingType: row.trackingType ?? descriptionField(row.description, ["tracking type"]),
    vesaNum: row.vesaNum ?? descriptionField(row.description, ["vesa num", "vesa"]),
    hours: row.hours ?? descriptionField(row.description, ["hours", "hrs"]),
    commentCount,
    routingReason: routingReason ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// ─── LIST TICKETS ─────────────────────────────────────────────────────────────
async function listTickets(req: Request, res: Response) {
  const resolvedTodayParam = typeof req.query.resolvedToday === "string" ? req.query.resolvedToday : undefined;
  if (req.query.resolvedToday !== undefined && resolvedTodayParam !== "true") {
    return res.status(400).json({ error: "resolvedToday must be true when provided" });
  }
  const resolvedToday = resolvedTodayParam === "true";
  const slaBreach = typeof req.query.slaBreach === "string" ? req.query.slaBreach : undefined;
  if (slaBreach && !["firstResponse", "resolution", "assignment"].includes(slaBreach)) {
    return res.status(400).json({ error: "slaBreach must be firstResponse, resolution, or assignment" });
  }
  const ticketIdsParam = typeof req.query.ticketIds === "string" ? req.query.ticketIds : undefined;
  const rawPostedTicketIds: unknown = req.body?.ticketIds;
  if (rawPostedTicketIds !== undefined && !Array.isArray(rawPostedTicketIds)) {
    return res.status(400).json({ error: "ticketIds must be an array of positive ticket IDs" });
  }
  const postedTicketIds = Array.isArray(rawPostedTicketIds)
    ? rawPostedTicketIds.map((id: unknown) => typeof id === "number" ? id : Number.NaN)
    : undefined;
  const requestedTicketIds: number[] | undefined = ticketIdsParam?.split(",").map(Number) ?? postedTicketIds;
  if (requestedTicketIds?.some((id) => !Number.isSafeInteger(id) || id < 1) || (requestedTicketIds && requestedTicketIds.length > 10000)) {
    return res.status(400).json({ error: "ticketIds must contain up to 10,000 positive ticket IDs" });
  }
  const from = typeof req.query.from === "string" ? new Date(req.query.from) : undefined;
  const to = typeof req.query.to === "string" ? new Date(req.query.to) : undefined;
  if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime())) || (from && to && from > to)) {
    return res.status(400).json({ error: "from and to must be valid dates, with from no later than to" });
  }
  const channel = typeof req.query.channel === "string" ? req.query.channel : undefined;
  const client = typeof req.query.client === "string" ? req.query.client : undefined;
  const createdMonth = typeof req.query.createdMonth === "string" ? req.query.createdMonth : undefined;
  const unassignedOrganization = req.query.organizationId === "unassigned";
  const unassignedAssignee = req.query.assigneeId === "unassigned";
  if (createdMonth && !/^\d{4}-(0[1-9]|1[0-2])$/.test(createdMonth)) {
    return res.status(400).json({ error: "createdMonth must use YYYY-MM format" });
  }
  const query = ListTicketsQueryParams.parse({
    status: req.query.status,
    priority: req.query.priority,
    assigneeId: req.query.assigneeId && !unassignedAssignee ? Number(req.query.assigneeId) : undefined,
    organizationId: req.query.organizationId && !unassignedOrganization ? Number(req.query.organizationId) : undefined,
    contactId: req.query.contactId ? Number(req.query.contactId) : undefined,
    q: req.query.q,
    page: req.query.page ? Number(req.query.page) : undefined,
    limit: req.query.limit ? Number(req.query.limit) : undefined,
    sortBy: req.query.sortBy as string | undefined,
    sortDir: req.query.sortDir as string | undefined,
    resolvedToday,
  });

  const page = query.page ?? 1;
  const limit = query.limit ?? 25;
  const offset = (page - 1) * limit;

  const conditions = [];
  const visibilityCondition = getAgentTicketVisibilityCondition(req);
  if (visibilityCondition) conditions.push(visibilityCondition);
  if (query.status) conditions.push(eq(ticketsTable.status, query.status));
  if (query.resolvedToday) {
    conditions.push(
      inArray(ticketsTable.status, ["solved", "closed"]),
      isJohannesburgToday(ticketsTable.resolvedAt),
    );
  }
  if (query.priority) conditions.push(eq(ticketsTable.priority, query.priority));
  if (query.assigneeId) conditions.push(eq(ticketsTable.assigneeId, query.assigneeId));
  if (query.organizationId) conditions.push(eq(ticketsTable.organizationId, query.organizationId));
  if (query.contactId) conditions.push(eq(ticketsTable.requesterId, query.contactId));
  if (query.q) {
    const search = `%${query.q}%`;
    const ticketTableAny = ticketsTable as any;
    conditions.push(
      or(
        ilike(ticketsTable.subject, search),
        ilike(ticketsTable.description, search),
        ilike(ticketTableAny.client, search),
        ilike(ticketTableAny.fleetNum, search),
        ilike(ticketTableAny.reg, search),
        ilike(ticketTableAny.vin, search),
        ilike(ticketTableAny.engine, search),
        ilike(ticketTableAny.make, search),
        ilike(ticketTableAny.model, search),
        ilike(ticketTableAny.colour, search),
        ilike(ticketTableAny.odo, search),
        ilike(ticketTableAny.deviceId, search),
        ilike(ticketTableAny.deviceCellNo, search),
        ilike(ticketTableAny.deviceType, search),
        ilike(ticketTableAny.trackingImei, search),
        ilike(ticketTableAny.trackingCellNum, search),
        ilike(ticketTableAny.trackingType, search),
      ),
    );
  }
  if (requestedTicketIds) conditions.push(requestedTicketIds.length ? inArray(ticketsTable.id, requestedTicketIds) : sql`FALSE`);
  if (unassignedOrganization) conditions.push(sql`${ticketsTable.organizationId} IS NULL`);
  if (unassignedAssignee) conditions.push(sql`${ticketsTable.assigneeId} IS NULL`);
  if (from) conditions.push(gte(ticketsTable.createdAt, from));
  if (to) conditions.push(lte(ticketsTable.createdAt, to));
  if (channel) conditions.push(eq(ticketsTable.channel, channel));
  if (client) conditions.push(ilike((ticketsTable as any).client, client));
  if (createdMonth) {
    const monthStart = new Date(`${createdMonth}-01T00:00:00.000Z`);
    const monthEnd = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 1));
    conditions.push(gte(ticketsTable.createdAt, monthStart), sql`${ticketsTable.createdAt} < ${monthEnd}`);
  }

  conditions.push(notExists(
    db.select({ ticketId: serviceTicketWorkflowsTable.ticketId })
      .from(serviceTicketWorkflowsTable)
      .where(and(
        eq(serviceTicketWorkflowsTable.ticketId, ticketsTable.id),
        eq(serviceTicketWorkflowsTable.source, "service"),
      )),
  ));
  let where = conditions.length > 0 ? and(...conditions) : undefined;
  if (slaBreach) {
    const candidates = await db.select().from(ticketsTable).where(where).limit(10001);
    if (candidates.length > 10000) {
      return res.status(400).json({ error: "SLA breach filtering is limited to 10,000 tickets; narrow the date range." });
    }
    if (!candidates.length) {
      conditions.push(sql`FALSE`);
    } else {
      const ids = candidates.map((ticket) => ticket.id);
      const [comments, events, policies] = await Promise.all([
        db.select().from(commentsTable).where(inArray(commentsTable.ticketId, ids)).orderBy(asc(commentsTable.createdAt)),
        db.select().from(activityEventsTable).where(inArray(activityEventsTable.ticketId, ids)).orderBy(asc(activityEventsTable.createdAt)),
        db.select().from(slaPoliciesTable).where(eq(slaPoliciesTable.isActive, true)),
      ]);
      const commentsByTicket = new Map<number, typeof comments>();
      const eventsByTicket = new Map<number, typeof events>();
      for (const comment of comments) {
        const rows = commentsByTicket.get(comment.ticketId) ?? [];
        rows.push(comment);
        commentsByTicket.set(comment.ticketId, rows);
      }
      for (const event of events) {
        const rows = eventsByTicket.get(event.ticketId) ?? [];
        rows.push(event);
        eventsByTicket.set(event.ticketId, rows);
      }
      const policyByPriority = new Map(policies.map((policy) => [policy.priority.toLowerCase(), policy]));
      const scheduleByOrg = new Map<number | null, Awaited<ReturnType<typeof getDefaultBusinessHoursSchedule>>>();
      const now = new Date();
      const breachedIds: number[] = [];
      for (const ticket of candidates) {
        if (!scheduleByOrg.has(ticket.organizationId)) {
          scheduleByOrg.set(ticket.organizationId, await getDefaultBusinessHoursSchedule(ticket.organizationId ?? undefined));
        }
        const evaluation = evaluateTicketSla(
          ticket,
          commentsByTicket.get(ticket.id) ?? [],
          eventsByTicket.get(ticket.id) ?? [],
          policyByPriority.get(ticket.priority.toLowerCase()),
          scheduleByOrg.get(ticket.organizationId) ?? null,
          now,
        );
        const breached = slaBreach === "firstResponse"
          ? evaluation.firstResponseWithinSla === false
          : slaBreach === "resolution"
            ? evaluation.resolutionWithinSla === false
            : evaluation.assignmentWithinSla === false;
        if (breached) breachedIds.push(ticket.id);
      }
      conditions.push(breachedIds.length ? inArray(ticketsTable.id, breachedIds) : sql`FALSE`);
    }
    where = and(...conditions);
  }

  const sortMap: Record<string, any> = {
    createdAt: ticketsTable.createdAt,
    updatedAt: ticketsTable.updatedAt,
    priority: ticketsTable.priority,
    dueAt: ticketsTable.dueAt,
    scheduledAt: ticketsTable.scheduledAt,
  };
  const sortCol = sortMap[query.sortBy ?? "createdAt"] ?? ticketsTable.createdAt;
  const orderFn = query.sortDir === "asc" ? asc : desc;
  const scheduledAtOrder = query.sortDir === "desc"
    ? sql`${ticketsTable.scheduledAt} DESC NULLS LAST`
    : sql`${ticketsTable.scheduledAt} ASC NULLS LAST`;

  const [totalRow] = await db.select({ cnt: count() }).from(ticketsTable).where(where);
  const tickets = await db
    .select()
    .from(ticketsTable)
    .where(where)
    .orderBy(query.sortBy === "scheduledAt" ? scheduledAtOrder : orderFn(sortCol))
    .limit(limit)
    .offset(offset);

  if (tickets.length === 0) {
    return res.json({ data: [], total: Number(totalRow?.cnt ?? 0), page, limit });
  }

  const agentIds = [...new Set(tickets.map((t) => t.assigneeId).filter(Boolean))] as number[];
  const contactIds = [...new Set(tickets.map((t) => t.requesterId).filter(Boolean))] as number[];
  const orgIds = [...new Set(tickets.map((t) => t.organizationId).filter(Boolean))] as number[];
  const ticketIds = tickets.map((t) => t.id);

  const [agents, contacts, orgs, commentRows, routingRows] = await Promise.all([
    agentIds.length > 0 ? db.select().from(agentsTable).where(inArray(agentsTable.id, agentIds)) : [],
    contactIds.length > 0 ? db.select().from(contactsTable).where(inArray(contactsTable.id, contactIds)) : [],
    orgIds.length > 0 ? db.select().from(organizationsTable).where(inArray(organizationsTable.id, orgIds)) : [],
    db.select({ ticketId: commentsTable.ticketId, cnt: count() }).from(commentsTable).where(inArray(commentsTable.ticketId, ticketIds)).groupBy(commentsTable.ticketId),
    db.select({ ticketId: activityEventsTable.ticketId, description: activityEventsTable.description })
      .from(activityEventsTable)
      .where(and(inArray(activityEventsTable.ticketId, ticketIds), eq(activityEventsTable.type, "ticket_created"))),
  ]);

  const agentMap = new Map((agents as AgentRow[]).map((a) => [a.id, a]));
  const contactMap = new Map((contacts as ContactRow[]).map((c) => [c.id, c]));
  const orgMap = new Map((orgs as OrgRow[]).map((o) => [o.id, o]));
  const ccMap = new Map(commentRows.map((r) => [r.ticketId, Number(r.cnt)]));
  const routingMap = new Map(routingRows.map((row) => [
    row.ticketId,
    row.description.includes("left unassigned because")
      ? row.description.includes("backup agent") ? "No online agents: primary and backup unavailable" : "No online agents"
      : row.description.includes("assigned to backup agent") ? "Assigned to backup" : "Awaiting manual assignment",
  ]));

  const data = tickets.map((t) =>
    serializeTicket(
      t,
      t.assigneeId ? agentMap.get(t.assigneeId) : null,
      t.requesterId ? contactMap.get(t.requesterId) : null,
      t.organizationId ? orgMap.get(t.organizationId) : null,
      ccMap.get(t.id) ?? 0,
      routingMap.get(t.id) ?? null,
    ),
  );

  res.json({ data, total: Number(totalRow?.cnt ?? 0), page, limit });
}

router.get("/", listTickets);
router.post("/search", listTickets);

// ─── CREATE TICKET ────────────────────────────────────────────────────────────
router.post("/", async (req, res) => {
  // Parse and normalise incoming ticket payload
  let body: ReturnType<typeof CreateTicketBody.parse>;
  try {
    body = CreateTicketBody.parse({
      ...req.body,
      channel: req.body?.channel || "web",
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: "Invalid ticket payload", details: error.issues });
    }
    throw error;
  }
  if (body.ticketTemplateId != null) {
    const [template] = await db.select({ id: ticketTemplatesTable.id }).from(ticketTemplatesTable)
      .where(and(
        eq(ticketTemplatesTable.id, body.ticketTemplateId),
        eq(ticketTemplatesTable.isActive, true),
      )).limit(1);
    if (!template) return res.status(400).json({ error: "Choose an active ticket template." });
  }
  if (body.requesterId == null || body.organizationId == null) {
    return res.status(400).json({
      error: "Requester and organization are required",
      details: [
        ...(body.requesterId == null ? [{ path: ["requesterId"], message: "Requester is required" }] : []),
        ...(body.organizationId == null ? [{ path: ["organizationId"], message: "Organization is required" }] : []),
      ],
    });
  }
  const [requester, organization] = await Promise.all([
    db.select({ id: contactsTable.id }).from(contactsTable).where(eq(contactsTable.id, body.requesterId)).then((rows) => rows[0]),
    db.select({ id: organizationsTable.id }).from(organizationsTable).where(eq(organizationsTable.id, body.organizationId)).then((rows) => rows[0]),
  ]);
  if (!requester || !organization) {
    return res.status(400).json({
      error: "Select a valid requester and organization",
      details: [
        ...(!requester ? [{ path: ["requesterId"], message: "Requester was not found" }] : []),
        ...(!organization ? [{ path: ["organizationId"], message: "Organization was not found" }] : []),
      ],
    });
  }
  const organizationSites = await db.select({ id: organizationSitesTable.id })
    .from(organizationSitesTable)
    .where(eq(organizationSitesTable.organizationId, body.organizationId));
  if (organizationSites.length && body.siteId == null) {
    return res.status(400).json({ error: "Select a site belonging to the selected organization" });
  }
  const selectedSite = body.siteId == null
    ? null
    : (await db.select().from(organizationSitesTable)
      .where(and(
        eq(organizationSitesTable.id, body.siteId),
        eq(organizationSitesTable.organizationId, body.organizationId),
      )))[0];
  if (body.siteId != null && !selectedSite) {
    return res.status(400).json({ error: "Select a valid site belonging to the selected organization" });
  }
  const dueAt = await resolvePolicyDueAt(body.priority ?? "standard", body.dueAt ?? null);

  const resolvedRequesterId = body.requesterId;

  try {
    // Insert ticket forcing the resolved requesterId (if any)
    const [onCallSetting] = await db.select().from(systemSettingsTable).where(eq(systemSettingsTable.key, "on_call_agent_id"));
    const [backupSetting] = await db.select().from(systemSettingsTable).where(eq(systemSettingsTable.key, "backup_agent_id"));
    const configuredOnCallAgentId = onCallSetting?.value ? Number(onCallSetting.value) : null;
    const configuredBackupAgentId = backupSetting?.value ? Number(backupSetting.value) : null;
    const [configuredOnCallAgent] = configuredOnCallAgentId
      ? await db.select({ id: agentsTable.id, name: agentsTable.name, isOnline: agentsTable.isOnline }).from(agentsTable).where(eq(agentsTable.id, configuredOnCallAgentId))
      : [];
    const [configuredBackupAgent] = configuredBackupAgentId
      ? await db.select({ id: agentsTable.id, name: agentsTable.name, isOnline: agentsTable.isOnline }).from(agentsTable).where(eq(agentsTable.id, configuredBackupAgentId))
      : [];

    const manualAssignmentApplied = body.assigneeId !== undefined && body.assigneeId !== null;
    const primaryAgentOnline = Boolean(configuredOnCallAgent && configuredOnCallAgent.isOnline);
    const backupAgentOnline = Boolean(configuredBackupAgent && configuredBackupAgent.isOnline);
    const hasRoutingConfiguration = configuredOnCallAgentId !== null || configuredBackupAgentId !== null;
    const fallbackExclusions = [configuredOnCallAgentId, configuredBackupAgentId].filter((id): id is number => Number.isFinite(id));
    const leastLoadedOnlineAgent = hasRoutingConfiguration && !manualAssignmentApplied && !primaryAgentOnline && !backupAgentOnline
      ? await findLeastLoadedOnlineAgent(fallbackExclusions)
      : null;

    const resolvedAssigneeId = body.assigneeId
      ?? (primaryAgentOnline ? configuredOnCallAgentId : backupAgentOnline ? configuredBackupAgentId : leastLoadedOnlineAgent?.id ?? null);

    const ruleEvaluation = await evaluateTicketRules({
      organizationId: body.organizationId ?? null,
      priority: body.priority ?? "normal",
      tags: body.tags ?? [],
      description: String(body.description ?? ""),
      manualAssignmentApplied,
    });
    const ruleAssigneeId = !manualAssignmentApplied && ruleEvaluation.assigneeId !== null
      ? ruleEvaluation.assigneeId
      : resolvedAssigneeId;
    const [targetAgent] = ruleAssigneeId
      ? await db.select().from(agentsTable).where(eq(agentsTable.id, ruleAssigneeId)).limit(1)
      : [];
    if (ruleAssigneeId && !targetAgent) {
      return res.status(400).json({ error: "The selected assignee was not found." });
    }
    const department = (body.department ?? targetAgent?.department ?? null) as Department | null;
    if (body.department && targetAgent?.department !== body.department) {
      return res.status(400).json({ error: "The selected assignee must belong to the selected department." });
    }
    const insertPayload = {
      ...mapTemplateDataToTicketFields(body.templateData),
      ...body,
      department,
      description: ruleEvaluation.description,
      tags: ruleEvaluation.tags,
      dueAt,
      scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null,
      siteId: selectedSite?.id ?? null,
      siteName: selectedSite?.name ?? null,
      siteAddress: selectedSite?.address ?? null,
      requesterId: resolvedRequesterId,
      assigneeId: ruleAssigneeId,
    } as any;
    const ticket = await db.transaction(async (tx) => {
      const [createdTicket] = await tx.insert(ticketsTable).values(insertPayload).returning();
      return createdTicket;
    });

    if (ticket.assigneeId) {
      const [assignee] = await db.select({
        name: agentsTable.name,
        email: agentsTable.email,
      }).from(agentsTable).where(eq(agentsTable.id, ticket.assigneeId));
      if (assignee) {
        await Promise.all([
          notifyTicketAssignee({
            ticketId: ticket.id,
            ticketSubject: ticket.subject,
            assigneeName: assignee.name,
            assigneeEmail: assignee.email,
          }),
          notifyTicketAssigneePush({
            ticketId: ticket.id,
            ticketSubject: ticket.subject,
            assigneeEmail: assignee.email,
          }),
        ]);
      }
    }

    const mentionedContacts = await resolveMentionedContacts(String(body.description ?? ""));
    if (mentionedContacts.length) {
      await notifyMentionedContacts({
        ticketId: ticket.id,
        ticketSubject: ticket.subject,
        body: String(body.description ?? ""),
        mentions: mentionedContacts.map((contact) => ({ id: contact.id, name: contact.name, email: contact.email })),
        kind: "ticket",
      });
    }

    // Log activity
    const activityDescription = manualAssignmentApplied
      ? `Ticket "${ticket.subject}" was created and assigned to agent "${ticket.assigneeId ? (await db.select({ name: agentsTable.name }).from(agentsTable).where(eq(agentsTable.id, ticket.assigneeId))).find(Boolean)?.name ?? "selected agent" : "selected agent"}"`
      : ruleEvaluation.appliedRules.length
        ? `Ticket "${ticket.subject}" was created with rules applied: ${ruleEvaluation.appliedRules.map((rule) => rule.name).join(", ")}`
      : configuredOnCallAgentId !== null && ticket.assigneeId === configuredOnCallAgentId
        ? `Ticket "${ticket.subject}" was created and assigned to on-call agent "${configuredOnCallAgent?.name ?? "configured agent"}"`
        : configuredBackupAgentId !== null && ticket.assigneeId === configuredBackupAgentId
        ? `Ticket "${ticket.subject}" was created and assigned to backup agent "${configuredBackupAgent?.name ?? "backup agent"}" because configured on-call agent "${configuredOnCallAgent?.name ?? "configured on-call agent"}" is offline`
        : leastLoadedOnlineAgent
          ? `Ticket "${ticket.subject}" was created and assigned to least-loaded online agent "${leastLoadedOnlineAgent.name}" because configured on-call agent "${configuredOnCallAgent?.name ?? "configured on-call agent"}" is offline and backup agent "${configuredBackupAgent?.name ?? "backup agent"}" is unavailable`
          : !hasRoutingConfiguration && !ticket.assigneeId
            ? `Ticket "${ticket.subject}" was created and left unassigned because no on-call or backup agent is configured`
          : `Ticket "${ticket.subject}" was created and left unassigned because No online agents were available`;

    await db.insert(activityEventsTable).values({
      type: "ticket_created",
      description: activityDescription,
      ticketId: ticket.id,
      agentId: ticket.assigneeId ?? null,
    });
    if (ruleEvaluation.appliedRules.length) {
      await db.insert(activityEventsTable).values({
        type: "ticket_rule_applied",
        description: `Applied ticket rules: ${ruleEvaluation.appliedRules.map((rule) => rule.name).join(", ")}`,
        ticketId: ticket.id,
        agentId: ticket.assigneeId ?? null,
      });
    }

    broadcast({
      type: "ticket:created",
      ticketId: ticket.id,
      subject: ticket.subject,
      priority: ticket.priority,
      assigneeId: ticket.assigneeId,
    });

    // Fetch requester/contact to include in the response
    const contactRow = ticket.requesterId ? (await db.select().from(contactsTable).where(eq(contactsTable.id, ticket.requesterId)))[0] : null;

    res.status(201).json(serializeTicket(ticket, null, contactRow, null, 0));
  } catch (err: any) {
    console.error('Create ticket failed:', err);
    res.status(500).json({ error: 'Failed to create ticket', message: err?.message, stack: err?.stack });
  }
});

// ─── GET TICKET ───────────────────────────────────────────────────────────────
router.get("/:id", async (req, res) => {
  const { id } = GetTicketParams.parse({ id: Number(req.params.id) });
  if (await isServiceWorkflowTicket(id)) return res.status(404).json({ error: "Ticket not found" });
  const [ticket] = await db.select().from(ticketsTable).where(eq(ticketsTable.id, id));
  if (!ticket) return res.status(404).json({ error: "Ticket not found" });
  if (!canAccessTicketDepartment(req, ticket)) {
    return res.status(403).json({ error: "This ticket belongs to another department." });
  }

  const [agent, contact, org, ccRow] = await Promise.all([
    ticket.assigneeId ? db.select().from(agentsTable).where(eq(agentsTable.id, ticket.assigneeId)).then((r) => r[0]) : null,
    ticket.requesterId ? db.select().from(contactsTable).where(eq(contactsTable.id, ticket.requesterId)).then((r) => r[0]) : null,
    ticket.organizationId ? db.select().from(organizationsTable).where(eq(organizationsTable.id, ticket.organizationId)).then((r) => r[0]) : null,
    db.select({ cnt: count() }).from(commentsTable).where(eq(commentsTable.ticketId, id)).then((r) => r[0]),
  ]);

  res.json(serializeTicket(ticket, agent, contact, org, Number(ccRow?.cnt ?? 0)));
});

// ─── UPDATE TICKET ────────────────────────────────────────────────────────────
router.patch("/bulk-assignment", async (req, res) => {
  if (!isTicketManager(req)) {
    return res.status(403).json({ error: "Only administrators and supervisors can bulk-assign tickets." });
  }
  const parsed = bulkAssignmentSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: "Select between 1 and 100 unique tickets and a valid assignee.",
      details: parsed.error.issues,
    });
  }

  const [assignee] = await db.select().from(agentsTable).where(eq(agentsTable.id, parsed.data.assigneeId));
  if (!assignee) {
    return res.status(404).json({ error: "The selected assignee was not found." });
  }
  if (!assignee.department) {
    return res.status(409).json({ error: "Assign this staff member to a department before assigning tickets." });
  }

  try {
    const updatedTickets = await db.transaction(async (tx) => {
      const selectedTickets = await tx.select().from(ticketsTable)
        .where(and(
          inArray(ticketsTable.id, parsed.data.ticketIds),
          notExists(
            tx.select({ ticketId: serviceTicketWorkflowsTable.ticketId })
              .from(serviceTicketWorkflowsTable)
              .where(eq(serviceTicketWorkflowsTable.ticketId, ticketsTable.id)),
          ),
        ))
        .for("update");

      if (selectedTickets.length !== parsed.data.ticketIds.length) {
        return null;
      }

      const changedTickets = selectedTickets.filter((ticket) => ticket.assigneeId !== assignee.id);
      if (changedTickets.length === 0) return [];

      const changedIds = changedTickets.map((ticket) => ticket.id);
      await tx.update(ticketsTable)
        .set({ assigneeId: assignee.id, department: assignee.department, updatedAt: new Date() })
        .where(inArray(ticketsTable.id, changedIds));

      await tx.insert(activityEventsTable).values(changedTickets.map((ticket) => ({
        type: "assignment_changed",
        description: `Ticket assigned to ${assignee.name}`,
        ticketId: ticket.id,
        agentId: assignee.id,
      })));

      return changedTickets.map((ticket) => ({ id: ticket.id, subject: ticket.subject }));
    });

    if (updatedTickets === null) {
      return res.status(404).json({ error: "One or more selected tickets were not found." });
    }

    for (const ticket of updatedTickets) {
      await Promise.all([
        notifyTicketAssignee({
          ticketId: ticket.id,
          ticketSubject: ticket.subject,
          assigneeName: assignee.name,
          assigneeEmail: assignee.email,
        }),
        notifyTicketAssigneePush({
          ticketId: ticket.id,
          ticketSubject: ticket.subject,
          assigneeEmail: assignee.email,
        }),
      ]);
      broadcast({
        type: "ticket:assigned",
        ticketId: ticket.id,
        subject: ticket.subject,
        agentId: assignee.id,
        agentName: assignee.name,
      });
    }

    return res.json({
      updatedCount: updatedTickets.length,
      ticketIds: updatedTickets.map((ticket) => ticket.id),
    });
  } catch (error) {
    console.error("Bulk ticket assignment failed:", error);
    return res.status(500).json({ error: "Unable to assign the selected tickets." });
  }
});

router.patch("/:id", async (req, res) => {
  const { id } = UpdateTicketParams.parse({ id: Number(req.params.id) });
  const bodyResult = UpdateTicketBody.safeParse(
    req.body?.priority === "medium" ? { ...req.body, priority: "normal" } : req.body,
  );
  if (!bodyResult.success) {
    return res.status(400).json({ error: "Invalid ticket update.", details: bodyResult.error.issues });
  }
  const body = bodyResult.data;

  const [existing] = await db.select().from(ticketsTable).where(eq(ticketsTable.id, id));
  if (!existing) return res.status(404).json({ error: "Ticket not found" });
  if (!canAccessTicketDepartment(req, existing)) {
    return res.status(403).json({ error: "This ticket belongs to another department." });
  }
  if (body.ticketTemplateId != null) {
    const [template] = await db.select({ id: ticketTemplatesTable.id }).from(ticketTemplatesTable)
      .where(eq(ticketTemplatesTable.id, body.ticketTemplateId)).limit(1);
    if (!template) return res.status(400).json({ error: "The selected ticket template no longer exists." });
  }
  const [existingWorkflow] = await db.select({
    ticketId: serviceTicketWorkflowsTable.ticketId,
    stage: serviceTicketWorkflowsTable.stage,
    workType: serviceTicketWorkflowsTable.workType,
  })
    .from(serviceTicketWorkflowsTable)
    .where(eq(serviceTicketWorkflowsTable.ticketId, id))
    .limit(1);
  const templateOnlyUpdate = (
    body.ticketTemplateId !== undefined || body.templateData !== undefined
  ) && Object.keys(body).every((key) =>
    ["ticketTemplateId", "templateData", "description"].includes(key)
  );
  const returnedToStandardQueue = existingWorkflow?.stage === "triage" && existingWorkflow.workType === null;
  if (existingWorkflow && !templateOnlyUpdate && !returnedToStandardQueue) {
    return res.status(409).json({ error: "Use the ticket workflow to update this ticket." });
  }

  const targetAssigneeId = body.assigneeId === undefined ? existing.assigneeId : body.assigneeId;
  const [targetAgent] = targetAssigneeId
    ? await db.select().from(agentsTable).where(eq(agentsTable.id, targetAssigneeId)).limit(1)
    : [];
  if (targetAssigneeId && !targetAgent) {
    return res.status(400).json({ error: "The selected assignee was not found." });
  }
  const assigneeChanged = body.assigneeId !== undefined && body.assigneeId !== existing.assigneeId;
  let department: string | null = body.department === undefined ? existing.department : body.department;
  if (assigneeChanged && body.assigneeId !== null && body.department === undefined) {
    department = targetAgent?.department ?? null;
  } else if (department == null && targetAssigneeId && targetAgent?.department) {
    department = targetAgent.department;
  }
  if (targetAgent && department !== targetAgent.department) {
    return res.status(400).json({ error: "The ticket department must match the selected assignee's department." });
  }

  const updates: Record<string, any> = {
    ...(body.templateData === undefined ? {} : mapTemplateDataToTicketFields(body.templateData)),
    ...body,
    department,
  };
  if (body.siteId !== undefined || (body.organizationId !== undefined && body.organizationId !== existing.organizationId)) {
    const organizationId = body.organizationId !== undefined ? body.organizationId : existing.organizationId;
    if (body.siteId == null) {
      updates.siteId = null;
      updates.siteName = null;
      updates.siteAddress = null;
    } else {
      if (organizationId == null) {
        return res.status(400).json({ error: "A site requires an organization" });
      }
      const [site] = await db.select().from(organizationSitesTable).where(and(
        eq(organizationSitesTable.id, body.siteId),
        eq(organizationSitesTable.organizationId, organizationId),
      ));
      if (!site) return res.status(400).json({ error: "Select a valid site belonging to the selected organization" });
      updates.siteId = site.id;
      updates.siteName = site.name;
      updates.siteAddress = site.address;
    }
  }
  if (body.dueAt !== undefined) {
    updates.dueAt = body.dueAt ? new Date(body.dueAt) : null;
  }
  if (body.scheduledAt !== undefined) {
    updates.scheduledAt = body.scheduledAt ? new Date(body.scheduledAt) : null;
  }
  if (body.priority !== undefined && body.priority !== existing.priority) {
    const policyDueAt = await resolvePolicyDueAt(body.priority, null);
    if (policyDueAt) updates.dueAt = policyDueAt;
  }
  // Track status changes
  const statusChanged = Boolean(body.status && body.status !== existing.status);
  if (body.status && body.status !== existing.status) {
    if (body.status === "solved" || body.status === "closed") {
      updates.resolvedAt = new Date();
    } else if (existing.status === "solved" || existing.status === "closed") {
      updates.resolvedAt = null;
    }
  }

  let ticket: typeof ticketsTable.$inferSelect | undefined;
  try {
    ticket = await db.transaction(async (tx) => {
      const [lockedTicket] = await tx.select().from(ticketsTable)
        .where(eq(ticketsTable.id, id))
        .for("update");
      if (!lockedTicket) return undefined;
      const [updatedTicket] = await tx.update(ticketsTable).set(updates)
        .where(eq(ticketsTable.id, id))
        .returning();
      if (!updatedTicket) return undefined;
      if (body.templateData !== undefined || body.ticketTemplateId !== undefined) {
        const templateFields = mapTemplateDataToJobCardFields(body.templateData);
        const templateChanged = body.ticketTemplateId !== undefined
          && body.ticketTemplateId !== lockedTicket.ticketTemplateId;
        const clearTemplateFields = templateChanged
          || (body.templateData !== undefined
            && body.templateData.length === 0
            && lockedTicket.ticketTemplateId !== null);
        const jobCardUpdates = {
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
          ...templateFields,
        };
        if (Object.keys(jobCardUpdates).length) {
          const [latestJobCard] = await tx.select({ id: serviceJobCardsTable.id })
            .from(serviceJobCardsTable)
            .where(eq(serviceJobCardsTable.ticketId, id))
            .orderBy(desc(serviceJobCardsTable.cardNumber))
            .limit(1)
            .for("update");
          if (latestJobCard) {
            await tx.update(serviceJobCardsTable).set({
              ...jobCardUpdates,
              updatedAt: new Date(),
            }).where(eq(serviceJobCardsTable.id, latestJobCard.id));
          }
        }
      }
      if (statusChanged) {
        await tx.insert(activityEventsTable).values({
          type: "status_changed",
          description: `Status changed from ${existing.status} to ${body.status}`,
          ticketId: id,
        });
      }
      if (assigneeChanged) {
        await tx.insert(activityEventsTable).values({
          type: "assignment_changed",
          description: "Ticket reassigned",
          ticketId: id,
          agentId: body.assigneeId,
        });
      }
      return updatedTicket;
    });
  } catch (error) {
    throw error;
  }
  if (!ticket) return res.status(404).json({ error: "Ticket not found" });
  const [agent, contact, org, ccRow] = await Promise.all([
    ticket.assigneeId ? db.select().from(agentsTable).where(eq(agentsTable.id, ticket.assigneeId)).then((r) => r[0]) : null,
    ticket.requesterId ? db.select().from(contactsTable).where(eq(contactsTable.id, ticket.requesterId)).then((r) => r[0]) : null,
    ticket.organizationId ? db.select().from(organizationsTable).where(eq(organizationsTable.id, ticket.organizationId)).then((r) => r[0]) : null,
    db.select({ cnt: count() }).from(commentsTable).where(eq(commentsTable.ticketId, id)).then((r) => r[0]),
  ]);

  if (statusChanged) {
    broadcast({
      type: "ticket:status_changed",
      ticketId: ticket.id,
      subject: ticket.subject,
      oldStatus: existing.status,
      newStatus: ticket.status,
    });
  }
  if (assigneeChanged && agent) {
    await Promise.all([
      notifyTicketAssignee({
        ticketId: ticket.id,
        ticketSubject: ticket.subject,
        assigneeName: agent.name,
        assigneeEmail: agent.email,
      }),
      notifyTicketAssigneePush({
        ticketId: ticket.id,
        ticketSubject: ticket.subject,
        assigneeEmail: agent.email,
      }),
    ]);
    broadcast({
      type: "ticket:assigned",
      ticketId: ticket.id,
      subject: ticket.subject,
      agentId: agent.id,
      agentName: agent.name,
    });
  }

  res.json(serializeTicket(ticket, agent, contact, org, Number(ccRow?.cnt ?? 0)));
});

const ticketStockUsageSchema = z.object({
  fieldAgentId: z.number().int().positive(),
  items: z.array(z.object({
    stockItemId: z.number().int().positive(),
    quantity: z.number().int().positive().max(100_000),
  })).min(1).max(50),
});

router.get("/:id/stock-usage", async (req, res) => {
  const ticketId = Number(req.params.id);
  if (!Number.isSafeInteger(ticketId) || ticketId < 1) {
    return res.status(400).json({ error: "Invalid ticket ID." });
  }
  const [ticket] = await db.select({ id: ticketsTable.id }).from(ticketsTable).where(eq(ticketsTable.id, ticketId));
  if (!ticket) return res.status(404).json({ error: "Ticket not found." });
  if (await hasActiveServiceWork(ticketId)) {
    return res.json({ data: [], jobCardWorkflow: true });
  }

  const data = await db
    .select({
      id: ticketStockUsageTable.id,
      ticketId: ticketStockUsageTable.ticketId,
      stockItemId: ticketStockUsageTable.stockItemId,
      stockItemName: stockItemsTable.name,
      unit: stockItemsTable.unit,
      fieldAgentId: ticketStockUsageTable.fieldAgentId,
      fieldAgentName: fieldAgentsTable.name,
      quantity: ticketStockUsageTable.quantity,
      recordedBy: ticketStockUsageTable.recordedBy,
      createdAt: ticketStockUsageTable.createdAt,
      deductedAt: ticketStockUsageTable.deductedAt,
    })
    .from(ticketStockUsageTable)
    .innerJoin(stockItemsTable, eq(ticketStockUsageTable.stockItemId, stockItemsTable.id))
    .leftJoin(fieldAgentsTable, eq(ticketStockUsageTable.fieldAgentId, fieldAgentsTable.id))
    .where(eq(ticketStockUsageTable.ticketId, ticketId))
    .orderBy(asc(ticketStockUsageTable.id));
  res.json({ data });
});

router.post("/:id/stock-usage", async (req, res) => {
  const ticketId = Number(req.params.id);
  const parsed = ticketStockUsageSchema.safeParse(req.body);
  if (!Number.isSafeInteger(ticketId) || ticketId < 1 || !parsed.success) {
    return res.status(400).json({ error: "Select a Field Agent and one or more stock items with positive quantities." });
  }
  if (await hasActiveServiceWork(ticketId)) {
    return res.status(409).json({ error: "Record stock against the specific Job Card." });
  }

  const result = await db.transaction(async (tx) => {
    const [ticket] = await tx
      .select({ id: ticketsTable.id, status: ticketsTable.status })
      .from(ticketsTable)
      .where(eq(ticketsTable.id, ticketId))
      .for("update");
    if (!ticket) return { error: "not_found" as const };
    if (ticket.status === "closed") return { error: "closed" as const };
    const [fieldAgent] = await tx
      .select()
      .from(fieldAgentsTable)
      .where(eq(fieldAgentsTable.id, parsed.data.fieldAgentId))
      .for("update");
    if (!fieldAgent) return { error: "invalid_field_agent" as const };

    const quantityByStockId = new Map<number, number>();
    for (const item of parsed.data.items) {
      quantityByStockId.set(item.stockItemId, (quantityByStockId.get(item.stockItemId) ?? 0) + item.quantity);
    }
    const stockIds = [...quantityByStockId.keys()].sort((a, b) => a - b);
    const stockRows = await tx
      .select()
      .from(stockItemsTable)
      .where(inArray(stockItemsTable.id, stockIds))
      .orderBy(asc(stockItemsTable.id));
    if (stockRows.length !== stockIds.length) return { error: "invalid_stock" as const };
    const stockById = new Map(stockRows.map((stock) => [stock.id, stock]));
    const balances = await tx
      .select()
      .from(fieldAgentStockTable)
      .where(and(
        eq(fieldAgentStockTable.fieldAgentId, fieldAgent.id),
        inArray(fieldAgentStockTable.stockItemId, stockIds),
      ))
      .orderBy(asc(fieldAgentStockTable.stockItemId))
      .for("update");
    const balanceByStockId = new Map(balances.map((balance) => [balance.stockItemId, balance]));
    const shortages = stockIds.flatMap((stockId) => {
      const stock = stockById.get(stockId)!;
      const required = quantityByStockId.get(stockId)!;
      const available = balanceByStockId.get(stockId)?.quantityOnHand ?? 0;
      return available >= required ? [] : [`${stock.name}: need ${required}, ${fieldAgent.name} has ${available}`];
    });
    if (shortages.length) return { error: "insufficient_stock" as const, details: shortages.join("; ") };

    const deductedAt = new Date();
    for (const stockId of stockIds) {
      const stock = stockById.get(stockId)!;
      const balance = balanceByStockId.get(stockId)!;
      const quantity = quantityByStockId.get(stockId)!;
      await tx
        .update(fieldAgentStockTable)
        .set({ quantityOnHand: balance.quantityOnHand - quantity, updatedAt: deductedAt })
        .where(and(
          eq(fieldAgentStockTable.fieldAgentId, fieldAgent.id),
          eq(fieldAgentStockTable.stockItemId, stockId),
        ));
      await tx.insert(stockMovementsTable).values({
        stockItemId: stockId,
        fieldAgentId: fieldAgent.id,
        ticketId,
        movementType: "field_agent_ticket_usage",
        quantityDelta: -quantity,
        reason: `Used by ${fieldAgent.name} on ticket #${ticketId}`,
        recordedBy: req.user?.id ?? null,
        createdAt: deductedAt,
      });
    }
    const inserted = await tx
      .insert(ticketStockUsageTable)
      .values(parsed.data.items.map((item) => ({
        ticketId,
        stockItemId: item.stockItemId,
        fieldAgentId: fieldAgent.id,
        quantity: item.quantity,
        recordedBy: req.user?.id ?? null,
        deductedAt,
      })))
      .returning();
    return { data: inserted };
  });

  if (result.error === "not_found") return res.status(404).json({ error: "Ticket not found." });
  if (result.error === "closed") return res.status(409).json({ error: "Stock cannot be added to a closed ticket." });
  if (result.error === "invalid_stock") return res.status(400).json({ error: "One or more selected stock items do not exist." });
  if (result.error === "invalid_field_agent") return res.status(400).json({ error: "The selected Field Agent does not exist." });
  if (result.error === "insufficient_stock") {
    return res.status(409).json({ error: `Insufficient stock: ${result.details}.`, details: result.details });
  }
  return res.status(201).json(result);
});

router.delete("/:id/stock-usage/:usageId", async (req, res) => {
  const ticketId = Number(req.params.id);
  const usageId = Number(req.params.usageId);
  if (!Number.isSafeInteger(ticketId) || ticketId < 1 || !Number.isSafeInteger(usageId) || usageId < 1) {
    return res.status(400).json({ error: "Invalid ticket or stock usage ID." });
  }
  if (await hasActiveServiceWork(ticketId)) {
    return res.status(409).json({ error: "Job Card stock records cannot be removed through parent ticket stock usage." });
  }

  const result = await db.transaction(async (tx) => {
    const [ticket] = await tx
      .select({ id: ticketsTable.id, status: ticketsTable.status })
      .from(ticketsTable)
      .where(eq(ticketsTable.id, ticketId))
      .for("update");
    if (!ticket) return "not_found" as const;

    const [usage] = await tx
      .select()
      .from(ticketStockUsageTable)
      .where(and(eq(ticketStockUsageTable.id, usageId), eq(ticketStockUsageTable.ticketId, ticketId)))
      .for("update");
    if (!usage) return "usage_not_found" as const;
    if (usage.deductedAt) {
      const updatedAt = new Date();
      if (usage.fieldAgentId) {
        const [balance] = await tx
          .select()
          .from(fieldAgentStockTable)
          .where(and(
            eq(fieldAgentStockTable.fieldAgentId, usage.fieldAgentId),
            eq(fieldAgentStockTable.stockItemId, usage.stockItemId),
          ))
          .for("update");
        if (!balance) return "stock_not_found" as const;
        await tx
          .update(fieldAgentStockTable)
          .set({ quantityOnHand: balance.quantityOnHand + usage.quantity, updatedAt })
          .where(and(
            eq(fieldAgentStockTable.fieldAgentId, usage.fieldAgentId),
            eq(fieldAgentStockTable.stockItemId, usage.stockItemId),
          ));
        await tx.insert(stockMovementsTable).values({
          stockItemId: usage.stockItemId,
          fieldAgentId: usage.fieldAgentId,
          ticketId,
          movementType: "field_agent_ticket_usage_reversal",
          quantityDelta: usage.quantity,
          reason: `Removed usage from ticket #${ticketId}`,
          recordedBy: req.user?.id ?? null,
          createdAt: updatedAt,
        });
      } else {
        const [stock] = await tx
          .select()
          .from(stockItemsTable)
          .where(eq(stockItemsTable.id, usage.stockItemId))
          .for("update");
        if (!stock) return "stock_not_found" as const;
        await tx
          .update(stockItemsTable)
          .set({ quantityOnHand: stock.quantityOnHand + usage.quantity, updatedAt })
          .where(eq(stockItemsTable.id, stock.id));
        await tx.insert(stockMovementsTable).values({
          stockItemId: stock.id,
          ticketId,
          movementType: "ticket_usage_reversal",
          quantityDelta: usage.quantity,
          reason: `Removed usage from ticket #${ticketId}`,
          recordedBy: req.user?.id ?? null,
          createdAt: updatedAt,
        });
      }
    }
    await tx.delete(ticketStockUsageTable).where(eq(ticketStockUsageTable.id, usageId));
    return "deleted" as const;
  });

  if (result === "not_found") return res.status(404).json({ error: "Ticket not found." });
  if (result === "usage_not_found") return res.status(404).json({ error: "Stock usage entry not found." });
  if (result === "stock_not_found") return res.status(409).json({ error: "The stock item is unavailable; usage was not removed." });
  return res.status(204).send();
});

// ─── MERGE TICKET ─────────────────────────────────────────────────────────────
router.post("/:id/merge", async (req, res) => {
  if (!isTicketManager(req)) {
    return res.status(403).json({ error: "Only administrators and supervisors can merge tickets." });
  }
  const sourceId = Number(req.params.id);
  const { targetTicketId } = req.body as { targetTicketId: number };

  if (!targetTicketId || typeof targetTicketId !== "number") {
    return res.status(400).json({ error: "targetTicketId is required" });
  }
  if (sourceId === targetTicketId) {
    return res.status(400).json({ error: "Cannot merge a ticket into itself" });
  }

  const [[source], [target]] = await Promise.all([
    db.select().from(ticketsTable).where(eq(ticketsTable.id, sourceId)),
    db.select().from(ticketsTable).where(eq(ticketsTable.id, targetTicketId)),
  ]);

  if (!source) return res.status(404).json({ error: "Source ticket not found" });
  if (!target) return res.status(404).json({ error: "Target ticket not found" });
  if (await hasJobCardWorkflow(sourceId) || await hasJobCardWorkflow(targetTicketId)) {
    return res.status(409).json({ error: "Service Tickets cannot be merged through the SupportDesk workflow." });
  }
  if (source.mergedIntoId) {
    return res.status(400).json({ error: "Source ticket has already been merged" });
  }

  // Move all comments from source → target
  await db
    .update(commentsTable)
    .set({ ticketId: targetTicketId })
    .where(eq(commentsTable.ticketId, sourceId));

  // Move all activity events from source → target
  await db
    .update(activityEventsTable)
    .set({ ticketId: targetTicketId })
    .where(eq(activityEventsTable.ticketId, sourceId));

  // Close the source ticket and record the merge
  await db
    .update(ticketsTable)
    .set({ status: "closed", mergedIntoId: targetTicketId, resolvedAt: new Date() })
    .where(eq(ticketsTable.id, sourceId));

  // Log the merge on the target ticket
  await db.insert(activityEventsTable).values({
    type: "ticket_created",
    description: `Ticket #${sourceId} ("${source.subject}") was merged into this ticket`,
    ticketId: targetTicketId,
  });

  broadcast({
    type: "ticket:status_changed",
    ticketId: sourceId,
    subject: source.subject,
    oldStatus: source.status,
    newStatus: "closed",
  });

  // Return the updated target ticket
  const [agent, contact, org, ccRow] = await Promise.all([
    target.assigneeId ? db.select().from(agentsTable).where(eq(agentsTable.id, target.assigneeId)).then((r) => r[0]) : null,
    target.requesterId ? db.select().from(contactsTable).where(eq(contactsTable.id, target.requesterId)).then((r) => r[0]) : null,
    target.organizationId ? db.select().from(organizationsTable).where(eq(organizationsTable.id, target.organizationId)).then((r) => r[0]) : null,
    db.select({ cnt: count() }).from(commentsTable).where(eq(commentsTable.ticketId, targetTicketId)).then((r) => r[0]),
  ]);

  res.json(serializeTicket(target, agent, contact, org, Number(ccRow?.cnt ?? 0)));
});

// ─── DELETE TICKET ────────────────────────────────────────────────────────────
router.delete("/:id", async (req, res) => {
  if (!isTicketManager(req)) {
    return res.status(403).json({ error: "Only administrators and supervisors can delete tickets." });
  }
  const { id } = DeleteTicketParams.parse({ id: Number(req.params.id) });
  if (await hasJobCardWorkflow(id)) {
    return res.status(409).json({ error: "Tickets with a linked Service workflow or Job Card cannot be deleted." });
  }
  await db.delete(ticketsTable).where(eq(ticketsTable.id, id));
  res.status(204).send();
});

// ─── LIST COMMENTS ────────────────────────────────────────────────────────────
router.get("/:id/comments", async (req, res) => {
  const { id } = ListTicketCommentsParams.parse({ id: Number(req.params.id) });
  if (await isServiceWorkflowTicket(id)) return res.status(404).json({ error: "Ticket not found" });
  const [ticket] = await db.select().from(ticketsTable).where(eq(ticketsTable.id, id)).limit(1);
  if (!ticket) return res.status(404).json({ error: "Ticket not found" });
  if (!canAccessTicketDepartment(req, ticket)) {
    return res.status(403).json({ error: "This ticket belongs to another department." });
  }
  const comments = await db
    .select()
    .from(commentsTable)
    .where(eq(commentsTable.ticketId, id))
    .orderBy(asc(commentsTable.createdAt));

  const agentIds = [...new Set(comments.map((c) => c.authorId).filter(Boolean))] as number[];
  const agents =
    agentIds.length > 0
      ? await db.select().from(agentsTable).where(inArray(agentsTable.id, agentIds))
      : [];
  const agentMap = new Map(agents.map((a) => [a.id, a]));

  const canViewInternal = req.user?.role === "admin" || req.user?.role === "supervisor";
  const result = comments.filter((c) =>
    c.isPublic || canViewInternal || (req.user?.role === "agent" && canAccessTicketDepartment(req, ticket))
  ).map((c) => {
    const author = c.authorId ? agentMap.get(c.authorId) : null;
    return {
      id: c.id,
      ticketId: c.ticketId,
      body: c.body,
      isPublic: c.isPublic,
      authorId: c.authorId,
      authorName: author?.name ?? null,
      authorRole: author?.role ?? null,
      attachments: c.attachments ?? [],
      createdAt: c.createdAt.toISOString(),
    };
  });

  res.json(result);
});

// ─── CREATE COMMENT ───────────────────────────────────────────────────────────
router.post("/:id/comments", async (req, res) => {
  const { id } = CreateTicketCommentParams.parse({ id: Number(req.params.id) });
  const rawBody = req.body as any;
  const body = CreateTicketCommentBody.parse(rawBody);

  const [ticket] = await db.select().from(ticketsTable).where(eq(ticketsTable.id, id));
  if (!ticket) return res.status(404).json({ error: "Ticket not found" });
  if (!canAccessTicketDepartment(req, ticket)) {
    return res.status(403).json({ error: "This ticket belongs to another department." });
  }
  if (await isServiceWorkflowTicket(id)) {
    return res.status(409).json({ error: "Service activity is recorded on the Ticket and Job Card history." });
  }

  let resolvedAuthorId: number | null = typeof rawBody.authorId === "number" ? rawBody.authorId : null;
  if (!resolvedAuthorId && req.isAuthenticated?.()) {
    const userEmail = String(req.user?.email ?? "").trim().toLowerCase();
    if (userEmail) {
      const [existingAgent] = await db.select().from(agentsTable).where(eq(agentsTable.email, userEmail)).limit(1);
      if (existingAgent) {
        resolvedAuthorId = existingAgent.id;
      } else {
        const displayName = [req.user?.firstName, req.user?.lastName].filter(Boolean).join(" ") || userEmail.split("@", 2)[0];
        const [createdAgent] = await db
          .insert(agentsTable)
          .values({
            name: displayName,
            email: userEmail,
            role: "agent",
            isOnline: true,
          })
          .returning();
        resolvedAuthorId = createdAgent?.id ?? null;
      }
    }
  }

  const [comment] = await db.insert(commentsTable).values({ ...body, ticketId: id, authorId: resolvedAuthorId }).returning();

  const mentionedContacts = await resolveMentionedContacts(String(body.body ?? ""));
  if (mentionedContacts.length) {
    await notifyMentionedContacts({
      ticketId: id,
      ticketSubject: ticket.subject,
      body: String(body.body ?? ""),
      mentions: mentionedContacts.map((contact) => ({ id: contact.id, name: contact.name, email: contact.email })),
      kind: "comment",
    });
  }

  // First response is the first public reply authored by an agent.
  if (!ticket.firstResponseAt && body.isPublic && resolvedAuthorId !== null) {
    await db.update(ticketsTable).set({ firstResponseAt: comment.createdAt }).where(eq(ticketsTable.id, id));
  }

  // Log activity
  await db.insert(activityEventsTable).values({
    type: "comment_added",
    description: `${body.isPublic ? "Public" : "Internal"} comment added`,
    ticketId: id,
    agentId: resolvedAuthorId ?? null,
  });

  const author = resolvedAuthorId ? (await db.select().from(agentsTable).where(eq(agentsTable.id, resolvedAuthorId)))[0] : null;

  broadcast({
    type: "comment:added",
    ticketId: id,
    subject: ticket.subject,
    authorName: author?.name ?? null,
    isPublic: body.isPublic ?? true,
  });

  res.status(201).json({
    id: comment.id,
    ticketId: comment.ticketId,
    body: comment.body,
    isPublic: comment.isPublic,
    authorId: comment.authorId,
    authorName: author?.name ?? null,
    authorRole: author?.role ?? null,
    attachments: comment.attachments ?? [],
    createdAt: comment.createdAt.toISOString(),
  });
});

export default router;
