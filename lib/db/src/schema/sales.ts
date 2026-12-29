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
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { agentsTable } from "./agents";
import { contactsTable } from "./contacts";
import { organizationsTable } from "./organizations";
import { stockItemsTable } from "./stock";
import { usersTable } from "./auth";

export type SalesDealStage = string;
export type SalesActivityType = "call" | "meeting" | "email" | "whatsapp" | "site_visit" | "follow_up" | "quote_sent";
export type SalesGoalPeriod = "weekly" | "monthly" | "quarterly";
export type SalesPipelineStageKind = "active" | "won" | "lost";
export type SalesCrmStockItemType = "physical" | "service" | "recurring" | "data";
export type SalesCrmPriceStatus = "fixed" | "on_request" | "not_listed";

export const salesCustomerLeadCompaniesTable = pgTable(
  "sales_customer_lead_companies",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    convertedOrganizationId: integer("converted_organization_id").references(() => organizationsTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("sales_customer_lead_companies_name_normalized_idx").on(sql`lower(btrim(${table.name}))`),
    index("sales_customer_lead_companies_converted_org_idx").on(table.convertedOrganizationId),
  ],
);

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
    organizationId: integer("organization_id").references(() => organizationsTable.id, { onDelete: "restrict" }),
    customerLeadCompanyId: integer("customer_lead_company_id").references(() => salesCustomerLeadCompaniesTable.id, { onDelete: "restrict" }),
    contactId: integer("contact_id").references(() => contactsTable.id, { onDelete: "set null" }),
    ownerAgentId: integer("owner_agent_id").notNull().references(() => agentsTable.id, { onDelete: "restrict" }),
    createdByUserId: varchar("created_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    label: text("label").notNull().default("New"),
    vehicleCount: integer("vehicle_count").notNull().default(0),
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
    check("sales_deals_vehicle_count_nonnegative", sql`${table.vehicleCount} >= 0`),
    check("sales_deals_single_company_source", sql`(${table.organizationId} is null) <> (${table.customerLeadCompanyId} is null)`),
    index("sales_deals_owner_archived_idx").on(table.ownerAgentId, table.isArchived),
    index("sales_deals_org_archived_idx").on(table.organizationId, table.isArchived),
    index("sales_deals_customer_lead_company_idx").on(table.customerLeadCompanyId),
    index("sales_deals_stage_idx").on(table.stage),
    index("sales_deals_won_at_idx").on(table.wonAt),
  ],
);

export const salesDealStockAllocationsTable = pgTable(
  "sales_deal_stock_allocations",
  {
    id: serial("id").primaryKey(),
    dealId: integer("deal_id").notNull().references(() => salesDealsTable.id, { onDelete: "cascade" }),
    stockItemId: integer("stock_item_id").notNull().references(() => stockItemsTable.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("sales_deal_stock_allocation_quantity_positive", sql`${table.quantity} > 0`),
    unique("sales_deal_stock_allocation_deal_item_unique").on(table.dealId, table.stockItemId),
    index("sales_deal_stock_allocations_deal_idx").on(table.dealId),
  ],
);

export const salesCrmStockItemsTable = pgTable(
  "sales_crm_stock_items",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    category: text("category").notNull(),
    itemType: text("item_type").$type<SalesCrmStockItemType>().notNull(),
    unit: text("unit").notNull().default("units"),
    quantityOnHand: integer("quantity_on_hand").notNull().default(0),
    unitPriceExclVat: numeric("unit_price_excl_vat", { precision: 12, scale: 2, mode: "number" }),
    priceStatus: text("price_status").$type<SalesCrmPriceStatus>().notNull(),
    currency: text("currency").notNull().default("ZAR"),
    isDiscontinued: boolean("is_discontinued").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("sales_crm_stock_item_type_valid", sql`${table.itemType} in ('physical','service','recurring','data')`),
    check("sales_crm_stock_price_status_valid", sql`${table.priceStatus} in ('fixed','on_request','not_listed')`),
    check("sales_crm_stock_price_value_valid", sql`(${table.priceStatus} = 'fixed' and ${table.unitPriceExclVat} is not null and ${table.unitPriceExclVat} >= 0) or (${table.priceStatus} <> 'fixed' and ${table.unitPriceExclVat} is null)`),
    check("sales_crm_stock_quantity_valid", sql`${table.quantityOnHand} between 0 and 1000000`),
    unique("sales_crm_stock_items_code_unique").on(table.code),
    index("sales_crm_stock_items_category_code_idx").on(table.category, table.code),
  ],
);

export const salesCrmDealStockAllocationsTable = pgTable(
  "sales_crm_deal_stock_allocations",
  {
    id: serial("id").primaryKey(),
    dealId: integer("deal_id").notNull().references(() => salesDealsTable.id, { onDelete: "cascade" }),
    stockItemId: integer("stock_item_id").notNull().references(() => salesCrmStockItemsTable.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("sales_crm_deal_stock_allocation_quantity_positive", sql`${table.quantity} > 0`),
    unique("sales_crm_deal_stock_allocation_deal_item_unique").on(table.dealId, table.stockItemId),
    index("sales_crm_deal_stock_allocations_deal_idx").on(table.dealId),
  ],
);

export const salesCrmStockMovementsTable = pgTable(
  "sales_crm_stock_movements",
  {
    id: serial("id").primaryKey(),
    stockItemId: integer("stock_item_id").notNull().references(() => salesCrmStockItemsTable.id, { onDelete: "restrict" }),
    quantityDelta: integer("quantity_delta").notNull(),
    reason: text("reason").notNull(),
    recordedByUserId: varchar("recorded_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("sales_crm_stock_movement_quantity_nonzero", sql`${table.quantityDelta} <> 0`),
    index("sales_crm_stock_movements_item_created_idx").on(table.stockItemId, table.createdAt),
  ],
);

export const salesCrmStockPriceHistoryTable = pgTable(
  "sales_crm_stock_price_history",
  {
    id: serial("id").primaryKey(),
    stockItemId: integer("stock_item_id").notNull().references(() => salesCrmStockItemsTable.id, { onDelete: "restrict" }),
    previousUnitPriceExclVat: numeric("previous_unit_price_excl_vat", { precision: 12, scale: 2, mode: "number" }),
    previousPriceStatus: text("previous_price_status").$type<SalesCrmPriceStatus>().notNull(),
    newUnitPriceExclVat: numeric("new_unit_price_excl_vat", { precision: 12, scale: 2, mode: "number" }),
    newPriceStatus: text("new_price_status").$type<SalesCrmPriceStatus>().notNull(),
    reason: text("reason").notNull(),
    recordedByUserId: varchar("recorded_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("sales_crm_stock_price_history_previous_status_valid", sql`${table.previousPriceStatus} in ('fixed','on_request','not_listed')`),
    check("sales_crm_stock_price_history_new_status_valid", sql`${table.newPriceStatus} in ('fixed','on_request','not_listed')`),
    check("sales_crm_stock_price_history_previous_value_valid", sql`(${table.previousPriceStatus} = 'fixed' and ${table.previousUnitPriceExclVat} is not null and ${table.previousUnitPriceExclVat} >= 0) or (${table.previousPriceStatus} <> 'fixed' and ${table.previousUnitPriceExclVat} is null)`),
    check("sales_crm_stock_price_history_new_value_valid", sql`(${table.newPriceStatus} = 'fixed' and ${table.newUnitPriceExclVat} is not null and ${table.newUnitPriceExclVat} >= 0) or (${table.newPriceStatus} <> 'fixed' and ${table.newUnitPriceExclVat} is null)`),
    index("sales_crm_stock_price_history_item_created_idx").on(table.stockItemId, table.createdAt),
  ],
);

export const salesActivitiesTable = pgTable(
  "sales_activities",
  {
    id: serial("id").primaryKey(),
    dealId: integer("deal_id").references(() => salesDealsTable.id, { onDelete: "set null" }),
    organizationId: integer("organization_id").references(() => organizationsTable.id, { onDelete: "restrict" }),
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
    cellphone: text("cellphone"),
    landline: text("landline"),
    phone: text("phone"),
    company: text("company"),
    source: text("source"),
    vehicleCountEstimate: integer("vehicle_count_estimate"),
    notes: text("notes"),
    status: text("status").notNull().default("new"),
    ownerAgentId: integer("owner_agent_id").notNull().references(() => agentsTable.id, { onDelete: "restrict" }),
    organizationId: integer("organization_id").references(() => organizationsTable.id, { onDelete: "set null" }),
    customerLeadCompanyId: integer("customer_lead_company_id").references(() => salesCustomerLeadCompaniesTable.id, { onDelete: "set null" }),
    contactId: integer("contact_id").references(() => contactsTable.id, { onDelete: "set null" }),
    convertedDealId: integer("converted_deal_id").references(() => salesDealsTable.id, { onDelete: "set null" }),
    createdByUserId: varchar("created_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    isArchived: boolean("is_archived").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("sales_leads_status_valid", sql`${table.status} in ('new','contacted','qualified','disqualified','converted')`),
    check("sales_leads_vehicle_count_estimate_nonnegative", sql`${table.vehicleCountEstimate} is null or ${table.vehicleCountEstimate} >= 0`),
    index("sales_leads_owner_status_idx").on(table.ownerAgentId, table.status, table.isArchived),
    index("sales_leads_company_idx").on(table.company),
    index("sales_leads_customer_lead_company_idx").on(table.customerLeadCompanyId),
  ],
);

export const wixWebsiteLeadSubmissionsTable = pgTable(
  "wix_website_lead_submissions",
  {
    id: serial("id").primaryKey(),
    provider: varchar("provider", { length: 40 }).notNull().default("wix"),
    submissionId: varchar("submission_id", { length: 255 }).notNull(),
    leadId: integer("lead_id").references(() => salesLeadsTable.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("wix_website_lead_submissions_provider_submission_unique").on(table.provider, table.submissionId),
    index("wix_website_lead_submissions_lead_idx").on(table.leadId),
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

export type SalesMailFolder = "inbox" | "sent" | "draft";
export type SalesMailDirection = "inbound" | "outbound";

export const salesMailTemplatesTable = pgTable(
  "sales_mail_templates",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    subject: text("subject").notNull(),
    bodyText: text("body_text").notNull(),
    createdByUserId: varchar("created_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    isArchived: boolean("is_archived").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("sales_mail_template_name_unique").on(table.name),
    index("sales_mail_templates_active_idx").on(table.isArchived, table.name),
  ],
);

export const salesMailMessagesTable = pgTable(
  "sales_mail_messages",
  {
    id: serial("id").primaryKey(),
    mailboxAgentId: integer("mailbox_agent_id").references(() => agentsTable.id, { onDelete: "set null" }),
    externalId: text("external_id"),
    threadId: text("thread_id"),
    inReplyTo: text("in_reply_to"),
    folder: text("folder").$type<SalesMailFolder>().notNull(),
    direction: text("direction").$type<SalesMailDirection>().notNull(),
    fromAddress: text("from_address").notNull(),
    toAddresses: jsonb("to_addresses").$type<string[]>().notNull().default([]),
    ccAddresses: jsonb("cc_addresses").$type<string[]>().notNull().default([]),
    bccAddresses: jsonb("bcc_addresses").$type<string[]>().notNull().default([]),
    subject: text("subject").notNull().default("(No subject)"),
    textBody: text("text_body").notNull().default(""),
    htmlBody: text("html_body"),
    isRead: boolean("is_read").notNull().default(false),
    dealId: integer("deal_id").references(() => salesDealsTable.id, { onDelete: "set null" }),
    leadId: integer("lead_id").references(() => salesLeadsTable.id, { onDelete: "set null" }),
    organizationId: integer("organization_id").references(() => organizationsTable.id, { onDelete: "set null" }),
    createdByUserId: varchar("created_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("sales_mail_folder_valid", sql`${table.folder} in ('inbox','sent','draft')`),
    check("sales_mail_direction_valid", sql`${table.direction} in ('inbound','outbound')`),
    uniqueIndex("sales_mail_external_id_idx").on(table.externalId),
    index("sales_mail_owner_folder_received_idx").on(table.mailboxAgentId, table.folder, table.receivedAt),
    index("sales_mail_owner_folder_sent_idx").on(table.mailboxAgentId, table.folder, table.sentAt),
    index("sales_mail_folder_received_idx").on(table.folder, table.receivedAt),
    index("sales_mail_folder_sent_idx").on(table.folder, table.sentAt),
    index("sales_mail_deal_idx").on(table.dealId),
    index("sales_mail_lead_idx").on(table.leadId),
  ],
);

export const salesMailAccountsTable = pgTable(
  "sales_mail_accounts",
  {
    id: serial("id").primaryKey(),
    agentId: integer("agent_id").notNull().references(() => agentsTable.id, { onDelete: "cascade" }),
    emailAddress: text("email_address").notNull(),
    smtpUsername: text("smtp_username").notNull(),
    smtpPasswordEncrypted: text("smtp_password_encrypted").notNull(),
    imapUsername: text("imap_username").notNull(),
    imapPasswordEncrypted: text("imap_password_encrypted").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("sales_mail_accounts_agent_unique").on(table.agentId),
    uniqueIndex("sales_mail_accounts_email_normalized_idx").on(sql`lower(btrim(${table.emailAddress}))`),
  ],
);
