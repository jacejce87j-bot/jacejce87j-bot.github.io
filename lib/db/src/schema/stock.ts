import { index, integer, pgTable, primaryKey, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { agentsTable } from "./agents";
import { ticketsTable } from "./tickets";
import { usersTable } from "./auth";

export const fieldAgentsTable = pgTable("field_agents", {
  id: serial("id").primaryKey(),
  agentId: integer("agent_id").references(() => agentsTable.id, { onDelete: "restrict" }),
  name: text("name").notNull(),
  userId: varchar("user_id").references(() => usersTable.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  uniqueIndex("field_agents_agent_id_unique").on(table.agentId),
  uniqueIndex("field_agents_user_id_unique").on(table.userId),
]);

export const stockItemsTable = pgTable("stock_items", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  sku: text("sku").unique(),
  unit: text("unit").notNull().default("units"),
  quantityOnHand: integer("quantity_on_hand").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const fieldAgentStockTable = pgTable(
  "field_agent_stock",
  {
    fieldAgentId: integer("field_agent_id").notNull().references(() => fieldAgentsTable.id, { onDelete: "restrict" }),
    stockItemId: integer("stock_item_id").notNull().references(() => stockItemsTable.id, { onDelete: "restrict" }),
    quantityOnHand: integer("quantity_on_hand").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => [
    primaryKey({ columns: [table.fieldAgentId, table.stockItemId] }),
    index("field_agent_stock_stock_item_id_idx").on(table.stockItemId),
  ],
);

export const ticketStockUsageTable = pgTable(
  "ticket_stock_usage",
  {
    id: serial("id").primaryKey(),
    ticketId: integer("ticket_id").notNull().references(() => ticketsTable.id, { onDelete: "cascade" }),
    stockItemId: integer("stock_item_id").notNull().references(() => stockItemsTable.id, { onDelete: "restrict" }),
    fieldAgentId: integer("field_agent_id").references(() => fieldAgentsTable.id, { onDelete: "restrict" }),
    jobCardId: integer("job_card_id"),
    quantity: integer("quantity").notNull(),
    recordedBy: text("recorded_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deductedAt: timestamp("deducted_at", { withTimezone: true }),
  },
  (table) => [index("ticket_stock_usage_ticket_id_idx").on(table.ticketId)],
);

export const stockMovementsTable = pgTable(
  "stock_movements",
  {
    id: serial("id").primaryKey(),
    stockItemId: integer("stock_item_id").notNull().references(() => stockItemsTable.id, { onDelete: "restrict" }),
    fieldAgentId: integer("field_agent_id").references(() => fieldAgentsTable.id, { onDelete: "restrict" }),
    ticketId: integer("ticket_id").references(() => ticketsTable.id, { onDelete: "set null" }),
    jobCardId: integer("job_card_id"),
    movementType: text("movement_type").notNull(),
    quantityDelta: integer("quantity_delta").notNull(),
    reason: text("reason"),
    recordedBy: text("recorded_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("stock_movements_stock_item_id_idx").on(table.stockItemId)],
);
