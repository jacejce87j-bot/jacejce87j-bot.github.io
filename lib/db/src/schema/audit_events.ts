import { boolean, index, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const auditEventsTable = pgTable(
  "audit_events",
  {
    id: serial("id").primaryKey(),
    requestId: text("request_id"),
    actorType: text("actor_type").notNull(),
    actorUserId: text("actor_user_id"),
    actorEmail: text("actor_email"),
    actorRole: text("actor_role"),
    eventType: text("event_type").notNull(),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id"),
    subjectEmail: text("subject_email"),
    route: text("route").notNull(),
    httpMethod: text("http_method").notNull(),
    statusCode: integer("status_code"),
    succeeded: boolean("succeeded"),
    changedFields: text("changed_fields").array().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("audit_events_created_at_idx").on(table.createdAt),
    index("audit_events_actor_created_at_idx").on(table.actorUserId, table.createdAt),
    index("audit_events_resource_idx").on(table.resourceType, table.resourceId),
    index("audit_events_request_id_idx").on(table.requestId),
  ],
);

export type AuditEvent = typeof auditEventsTable.$inferSelect;
export type InsertAuditEvent = typeof auditEventsTable.$inferInsert;
