import { pgTable, text, serial, integer, timestamp, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { agentsTable } from "./agents";
import { contactsTable } from "./contacts";
import { organizationSitesTable, organizationsTable } from "./organizations";
import { ticketTemplatesTable } from "./ticket_templates";

export type TicketAttachment = {
  name: string;
  size: number;
  contentType: string;
  objectPath: string;
  previewObjectPath?: string;
  uploadedAt: string;
};

export type TicketTemplateValue = {
  key: string;
  label: string;
  value: string;
};

export const ticketsTable = pgTable("tickets", {
  id: serial("id").primaryKey(),
  subject: text("subject").notNull(),
  description: text("description"),
  status: text("status").notNull().default("open"),
  priority: text("priority").notNull().default("normal"),
  type: text("type").notNull().default("question"),
  channel: text("channel").notNull().default("web"),
  department: text("department"),
  assigneeId: integer("assignee_id").references(() => agentsTable.id, { onDelete: "set null" }),
  requesterId: integer("requester_id").references(() => contactsTable.id, { onDelete: "set null" }),
  organizationId: integer("organization_id").references(() => organizationsTable.id, { onDelete: "set null" }),
  siteId: integer("site_id").references(() => organizationSitesTable.id, { onDelete: "set null" }),
  ticketTemplateId: integer("ticket_template_id").references(() => ticketTemplatesTable.id, { onDelete: "set null" }),
  siteName: text("site_name"),
  siteAddress: text("site_address"),
  tags: text("tags").array().notNull().default([]),
  dueAt: timestamp("due_at", { withTimezone: true }),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  firstResponseAt: timestamp("first_response_at", { withTimezone: true }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  satisfaction: text("satisfaction"),
  mergedIntoId: integer("merged_into_id"),
  attachments: jsonb("attachments").$type<TicketAttachment[]>().notNull().default([]),
  templateData: jsonb("template_data").$type<TicketTemplateValue[]>().notNull().default([]),
  client: text("client"),
  fleetNum: text("fleet_num"),
  reg: text("reg"),
  vin: text("vin"),
  engine: text("engine"),
  make: text("make"),
  model: text("model"),
  colour: text("colour"),
  odo: text("odo"),
  deviceId: text("device_id"),
  deviceCellNo: text("device_cell_no"),
  deviceType: text("device_type"),
  trackingImei: text("tracking_imei"),
  trackingCellNum: text("tracking_cell_num"),
  trackingType: text("tracking_type"),
  vesaNum: text("vesa_num"),
  hours: text("hours"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertTicketSchema = createInsertSchema(ticketsTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertTicket = z.infer<typeof insertTicketSchema>;
export type Ticket = typeof ticketsTable.$inferSelect;
