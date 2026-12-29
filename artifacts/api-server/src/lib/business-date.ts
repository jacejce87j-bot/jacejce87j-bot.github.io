import { sql, type SQLWrapper } from "drizzle-orm";

export function isJohannesburgToday(timestamp: SQLWrapper) {
  return sql`(${timestamp} AT TIME ZONE 'Africa/Johannesburg')::date = (NOW() AT TIME ZONE 'Africa/Johannesburg')::date`;
}
