import { sql } from "drizzle-orm";
import {
  check,
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  unique,
  varchar,
} from "drizzle-orm/pg-core";
import { agentsTable } from "./agents";
import { contactsTable } from "./contacts";
import { organizationsTable } from "./organizations";
import { usersTable } from "./auth";

export type SalesDealStage = string;
export type SalesActivityType = "call" | "meeting" | "email" | "whatsapp" | "site_visit" | "follow_up" | "quote_sent";
export type SalesGoalPeriod = "weekly" | "monthly" | "quarterly";
export type SalesPipelineStageKind = "active" | "won" | "lost";

export const salesPipelinesTable = pgTable(
  "sales_pipelines",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    isArchived: boolean("is_archived").notNull().default(false),
    createdByUserId: varchar("created_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("sales_pipelines_active_idx").on(table.isArchived, table.isDefault),
  ],
);

export const salesPipelineStagesTable = pgTable(
  "sales_pipeline_stages",
  {
    id: serial("id").primaryKey(),
    pipelineId: integer("pipeline_id").notNull().references(() => salesPipelinesTable.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    stageKey: text("stage_key").notNull(),
    stageKind: text("stage_kind").$type<SalesPipelineStageKind>().notNull().default("active"),
    position: integer("position").notNull(),
    probability: integer("probability").notNull().default(0),
    rottingDays: integer("rotting_days"),
    isArchived: boolean("is_archived").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("sales_pipeline_stage_kind_valid", sql`${table.stageKind} in ('active','won','lost')`),
    check("sales_pipeline_stage_probability_valid", sql`${table.probability} between 0 and 100`),
    check("sales_pipeline_stage_position_valid", sql`${table.position} >= 0`),
    check("sales_pipeline_stage_rotting_valid", sql`${table.rottingDays} is null or ${table.rottingDays} > 0`),
    unique("sales_pipeline_stage_key_unique").on(table.pipelineId, table.stageKey),
    unique("sales_pipeline_stage_position_unique").on(table.pipelineId, table.position),
    index("sales_pipeline_stages_pipeline_idx").on(table.pipelineId, table.isArchived, table.position),
  ],
);

export const salesDealsTable = pgTable(
  "sales_deals",
  {
    id: serial("id").primaryKey(),
    pipelineId: integer("pipeline_id").notNull().references(() => salesPipelinesTable.id, { onDelete: "restrict" }),
    pipelineStageId: integer("pipeline_stage_id").notNull().references(() => salesPipelineStagesTable.id, { onDelete: "restrict" }),
    organizationId: integer("organization_id").notNull().references(() => organizationsTable.id, { onDelete: "restrict" }),
    contactId: integer("contact_id").references(() => contactsTable.id, { onDelete: "set null" }),
    ownerAgentId: integer("owner_agent_id").notNull().references(() => agentsTable.id, { onDelete: "restrict" }),
    createdByUserId: varchar("created_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    value: numeric("value", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    currency: text("currency").notNull().default("ZAR"),
    stage: text("stage").$type<SalesDealStage>().notNull().default("new"),
    expectedCloseDate: date("expected_close_date", { mode: "string" }),
    wonAt: timestamp("won_at", { withTimezone: true }),
    isArchived: boolean("is_archived").notNull().default(false),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    archivedByUserId: varchar("archived_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("sales_deals_value_nonnegative", sql`${table.value} >= 0`),
    index("sales_deals_owner_archived_idx").on(table.ownerAgentId, table.isArchived),
    index("sales_deals_org_archived_idx").on(table.organizationId, table.isArchived),
    index("sales_deals_stage_idx").on(table.stage),
    index("sales_deals_won_at_idx").on(table.wonAt),
  ],
);

export const salesActivitiesTable = pgTable(
  "sales_activities",
  {
    id: serial("id").primaryKey(),
    dealId: integer("deal_id").references(() => salesDealsTable.id, { onDelete: "set null" }),
    organizationId: integer("organization_id").notNull().references(() => organizationsTable.id, { onDelete: "restrict" }),
    salespersonAgentId: integer("salesperson_agent_id").notNull().references(() => agentsTable.id, { onDelete: "restrict" }),
    createdByUserId: varchar("created_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    activityType: text("activity_type").$type<SalesActivityType>().notNull(),
    subject: text("subject"),
    notes: text("notes"),
    durationMinutes: integer("duration_minutes").notNull().default(0),
    outcome: text("outcome"),
    nextStep: text("next_step"),
    nextStepDueAt: timestamp("next_step_due_at", { withTimezone: true }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("sales_activities_type_valid", sql`${table.activityType} in ('call','meeting','email','whatsapp','site_visit','follow_up','quote_sent')`),
    check("sales_activities_duration_nonnegative", sql`${table.durationMinutes} >= 0`),
    check(
      "sales_activities_next_step_pair",
      sql`(${table.nextStep} is null and ${table.nextStepDueAt} is null) or (${table.nextStep} is not null and ${table.nextStepDueAt} is not null)`,
    ),
    index("sales_activities_agent_occurred_idx").on(table.salespersonAgentId, table.occurredAt),
    index("sales_activities_deal_idx").on(table.dealId),
    index("sales_activities_org_idx").on(table.organizationId),
    index("sales_activities_due_idx").on(table.nextStepDueAt),
  ],
);

export const salesLeadsTable = pgTable(
  "sales_leads",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"),
    company: text("company"),
    source: text("source"),
    status: text("status").notNull().default("new"),
    ownerAgentId: integer("owner_agent_id").notNull().references(() => agentsTable.id, { onDelete: "restrict" }),
    organizationId: integer("organization_id").references(() => organizationsTable.id, { onDelete: "set null" }),
    contactId: integer("contact_id").references(() => contactsTable.id, { onDelete: "set null" }),
    convertedDealId: integer("converted_deal_id").references(() => salesDealsTable.id, { onDelete: "set null" }),
    createdByUserId: varchar("created_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    isArchived: boolean("is_archived").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("sales_leads_status_valid", sql`${table.status} in ('new','contacted','qualified','disqualified','converted')`),
    index("sales_leads_owner_status_idx").on(table.ownerAgentId, table.status, table.isArchived),
    index("sales_leads_company_idx").on(table.company),
  ],
);

export const salesLeadActivitiesTable = pgTable(
  "sales_lead_activities",
  {
    id: serial("id").primaryKey(),
    leadId: integer("lead_id").notNull().references(() => salesLeadsTable.id, { onDelete: "restrict" }),
    activityType: text("activity_type").$type<SalesActivityType>().notNull(),
    subject: text("subject"),
    notes: text("notes"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    createdByUserId: varchar("created_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("sales_lead_activities_type_valid", sql`${table.activityType} in ('call','meeting','email','whatsapp','site_visit','follow_up','quote_sent')`),
    index("sales_lead_activities_lead_idx").on(table.leadId, table.occurredAt),
  ],
);

export const salesCustomFieldsTable = pgTable(
  "sales_custom_fields",
  {
    id: serial("id").primaryKey(),
    entityType: text("entity_type").notNull().default("deal"),
    name: text("name").notNull(),
    fieldKey: text("field_key").notNull(),
    fieldType: text("field_type").notNull().default("text"),
    options: jsonb("options").$type<string[]>().notNull().default([]),
    isRequired: boolean("is_required").notNull().default(false),
    position: integer("position").notNull().default(0),
    isArchived: boolean("is_archived").notNull().default(false),
    createdByUserId: varchar("created_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("sales_custom_field_entity_valid", sql`${table.entityType} in ('deal','lead')`),
    check("sales_custom_field_type_valid", sql`${table.fieldType} in ('text','number','date','single_select','multi_select')`),
    unique("sales_custom_field_key_unique").on(table.entityType, table.fieldKey),
    index("sales_custom_fields_entity_idx").on(table.entityType, table.isArchived, table.position),
  ],
);

export const salesDealCustomFieldValuesTable = pgTable(
  "sales_deal_custom_field_values",
  {
    id: serial("id").primaryKey(),
    dealId: integer("deal_id").notNull().references(() => salesDealsTable.id, { onDelete: "cascade" }),
    fieldId: integer("field_id").notNull().references(() => salesCustomFieldsTable.id, { onDelete: "restrict" }),
    value: jsonb("value").$type<string | number | string[] | null>(),
    updatedByUserId: varchar("updated_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("sales_deal_custom_field_value_unique").on(table.dealId, table.fieldId),
    index("sales_deal_custom_field_values_deal_idx").on(table.dealId),
  ],
);

export const salesGoalsTable = pgTable(
  "sales_goals",
  {
    id: serial("id").primaryKey(),
    agentId: integer("agent_id").notNull().references(() => agentsTable.id, { onDelete: "restrict" }),
    createdByUserId: varchar("created_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    period: text("period").$type<SalesGoalPeriod>().notNull(),
    periodStart: date("period_start", { mode: "string" }).notNull(),
    periodEnd: date("period_end", { mode: "string" }).notNull(),
    targetActivities: integer("target_activities").notNull().default(0),
    targetDealsCreated: integer("target_deals_created").notNull().default(0),
    targetDealsWon: integer("target_deals_won").notNull().default(0),
    targetValue: numeric("target_value", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("sales_goals_period_valid", sql`${table.period} in ('weekly','monthly','quarterly')`),
    check("sales_goals_activities_nonnegative", sql`${table.targetActivities} >= 0`),
    check("sales_goals_deals_created_nonnegative", sql`${table.targetDealsCreated} >= 0`),
    check("sales_goals_deals_won_nonnegative", sql`${table.targetDealsWon} >= 0`),
    check("sales_goals_value_nonnegative", sql`${table.targetValue} >= 0`),
    check("sales_goals_range_valid", sql`${table.periodEnd} >= ${table.periodStart}`),
    unique("sales_goals_agent_period_start_unique").on(table.agentId, table.period, table.periodStart),
    index("sales_goals_agent_period_start_idx").on(table.agentId, table.periodStart),
  ],
);

export const salesDealStageHistoryTable = pgTable(
  "sales_deal_stage_history",
  {
    id: serial("id").primaryKey(),
    dealId: integer("deal_id").notNull().references(() => salesDealsTable.id, { onDelete: "restrict" }),
    fromStage: text("from_stage").$type<SalesDealStage | null>(),
    toStage: text("to_stage").$type<SalesDealStage>().notNull(),
    fromPipelineStageId: integer("from_pipeline_stage_id").references(() => salesPipelineStagesTable.id, { onDelete: "set null" }),
    toPipelineStageId: integer("to_pipeline_stage_id").references(() => salesPipelineStagesTable.id, { onDelete: "set null" }),
    changedByUserId: varchar("changed_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    note: text("note"),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("sales_stage_history_deal_changed_idx").on(table.dealId, table.changedAt),
  ],
);

export const salesDealAssignmentHistoryTable = pgTable(
  "sales_deal_assignment_history",
  {
    id: serial("id").primaryKey(),
    dealId: integer("deal_id").notNull().references(() => salesDealsTable.id, { onDelete: "restrict" }),
    fromAgentId: integer("from_agent_id").references(() => agentsTable.id, { onDelete: "set null" }),
    toAgentId: integer("to_agent_id").notNull().references(() => agentsTable.id, { onDelete: "restrict" }),
    changedByUserId: varchar("changed_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    reason: text("reason"),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("sales_assignment_history_deal_changed_idx").on(table.dealId, table.changedAt),
  ],
);
