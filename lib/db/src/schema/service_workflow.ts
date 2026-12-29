import { boolean, index, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { ticketsTable, type TicketAttachment } from "./tickets";
import { fieldAgentsTable, stockItemsTable } from "./stock";
import { usersTable } from "./auth";

export const serviceTicketWorkflowsTable = pgTable(
  "service_ticket_workflows",
  {
    ticketId: integer("ticket_id").primaryKey().references(() => ticketsTable.id, { onDelete: "restrict" }),
    serviceType: text("service_type").notNull(),
    source: text("source").notNull().default("service"),
    stage: text("stage").notNull(),
    workType: text("work_type"),
    workScope: text("work_scope"),
    conversionReason: text("conversion_reason"),
    createdByUserId: varchar("created_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    softwareStatus: text("software_status").notNull().default("pending"),
    softwarePreparationStatus: text("software_preparation_status").notNull().default("not_required"),
    softwarePreparationNotes: text("software_preparation_notes"),
    softwareVerificationRequired: boolean("software_verification_required").notNull().default(true),
    softwareVerificationReason: text("software_verification_reason"),
    softwareVerifiedByUserId: varchar("software_verified_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    softwareVerifiedAt: timestamp("software_verified_at", { withTimezone: true }),
    softwareExceptionReason: text("software_exception_reason"),
    softwareExceptionOwnerUserId: varchar("software_exception_owner_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    softwareExceptionDueAt: timestamp("software_exception_due_at", { withTimezone: true }),
    softwareExceptionApprovedByUserId: varchar("software_exception_approved_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    softwareExceptionApprovedAt: timestamp("software_exception_approved_at", { withTimezone: true }),
    softwareRiskAcceptanceReason: text("software_risk_acceptance_reason"),
    softwareRiskAcceptedByUserId: varchar("software_risk_accepted_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    softwareRiskAcceptedAt: timestamp("software_risk_accepted_at", { withTimezone: true }),
    accountsStatus: text("accounts_status"),
    accountsReason: text("accounts_reason"),
    accountsChecklist: jsonb("accounts_checklist")
      .$type<Record<string, "done" | "not_applicable">>()
      .notNull()
      .default({}),
    accountsUpdatedByUserId: varchar("accounts_updated_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    softwarePlatform: text("software_platform"),
    softwareUpdatedAt: timestamp("software_updated_at", { withTimezone: true }),
    unitUpdating: boolean("unit_updating"),
    softwareNotes: text("software_notes"),
    softwareVin: text("software_vin"),
    softwareEngineNo: text("software_engine_no"),
    softwareOdo: text("software_odo"),
    softwareCameraChannels: text("software_camera_channels"),
    resolutionNote: text("resolution_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("service_ticket_workflows_stage_idx").on(table.stage, table.updatedAt)],
);

export const serviceJobCardsTable = pgTable(
  "service_job_cards",
  {
    id: serial("id").primaryKey(),
    ticketId: integer("ticket_id").notNull().references(() => serviceTicketWorkflowsTable.ticketId, { onDelete: "restrict" }),
    cardNumber: integer("card_number").notNull(),
    fieldAgentId: integer("field_agent_id").references(() => fieldAgentsTable.id, { onDelete: "restrict" }),
    status: text("status").notNull(),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    fleetNum: text("fleet_num"),
    reg: text("reg"),
    deviceId: text("device_id"),
    deviceType: text("device_type"),
    deviceCell: text("device_cell"),
    trackingImei: text("tracking_imei"),
    trackingType: text("tracking_type"),
    trackingCellNum: text("tracking_cell_num"),
    make: text("make"),
    model: text("model"),
    colour: text("colour"),
    vesa: text("vesa"),
    hours: text("hours"),
    installNotes: text("install_notes"),
    photos: jsonb("photos").$type<TicketAttachment[]>().notNull().default([]),
    failureReason: text("failure_reason"),
    reworkReason: text("rework_reason"),
    createdByUserId: varchar("created_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    hardwareCompletedAt: timestamp("hardware_completed_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    failedAt: timestamp("failed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("service_job_cards_ticket_card_number_unique").on(table.ticketId, table.cardNumber),
    index("service_job_cards_ticket_idx").on(table.ticketId, table.cardNumber),
    index("service_job_cards_technician_queue_idx").on(table.fieldAgentId, table.status, table.scheduledAt),
  ],
);

export const serviceJobCardSignaturesTable = pgTable(
  "service_job_card_signatures",
  {
    id: serial("id").primaryKey(),
    jobCardId: integer("job_card_id").notNull().references(() => serviceJobCardsTable.id, { onDelete: "restrict" }),
    objectPath: text("object_path").notNull(),
    signedAt: timestamp("signed_at", { withTimezone: true }).notNull().defaultNow(),
    signedByUserId: varchar("signed_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  },
  (table) => [index("service_job_card_signatures_card_idx").on(table.jobCardId, table.signedAt)],
);

export const serviceTicketEventsTable = pgTable(
  "service_ticket_events",
  {
    id: serial("id").primaryKey(),
    ticketId: integer("ticket_id").notNull().references(() => serviceTicketWorkflowsTable.ticketId, { onDelete: "restrict" }),
    eventType: text("event_type").notNull(),
    fromStage: text("from_stage"),
    toStage: text("to_stage"),
    description: text("description").notNull(),
    actorUserId: varchar("actor_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("service_ticket_events_ticket_idx").on(table.ticketId, table.createdAt)],
);

export const serviceJobCardEventsTable = pgTable(
  "service_job_card_events",
  {
    id: serial("id").primaryKey(),
    jobCardId: integer("job_card_id").notNull().references(() => serviceJobCardsTable.id, { onDelete: "restrict" }),
    eventType: text("event_type").notNull(),
    fromStatus: text("from_status"),
    toStatus: text("to_status"),
    description: text("description").notNull(),
    actorUserId: varchar("actor_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("service_job_card_events_card_idx").on(table.jobCardId, table.createdAt)],
);
