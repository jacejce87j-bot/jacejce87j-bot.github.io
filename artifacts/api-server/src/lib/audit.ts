import { auditEventsTable, db, type InsertAuditEvent } from "@workspace/db";

export async function writeAuditEvent(event: InsertAuditEvent): Promise<void> {
  await db.insert(auditEventsTable).values(event);
}
