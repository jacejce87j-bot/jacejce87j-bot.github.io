import { index, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { agentsTable } from "./agents";

export const agentPushTokensTable = pgTable(
  "agent_push_tokens",
  {
    id: serial("id").primaryKey(),
    agentId: integer("agent_id").notNull().references(() => agentsTable.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("agent_push_tokens_agent_id_idx").on(table.agentId)],
);
