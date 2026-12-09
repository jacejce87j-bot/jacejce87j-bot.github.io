import { agentPushTokensTable, agentsTable, db } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { logger } from "./logger";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

type ExpoPushTicket = {
  status?: string;
  message?: string;
  details?: { error?: string };
};

type ExpoPushResponse = {
  data?: ExpoPushTicket[] | ExpoPushTicket;
};

export async function notifyTicketAssigneePush({
  ticketId,
  ticketSubject,
  assigneeEmail,
}: {
  ticketId: number;
  ticketSubject: string;
  assigneeEmail: string | null;
}) {
  if (!assigneeEmail) return;

  try {
    const [agent] = await db
      .select({ id: agentsTable.id })
      .from(agentsTable)
      .where(sql`lower(${agentsTable.email}) = ${assigneeEmail.trim().toLowerCase()}`)
      .limit(1);

    if (!agent) return;

    const tokens = await db
      .select({ token: agentPushTokensTable.token })
      .from(agentPushTokensTable)
      .where(eq(agentPushTokensTable.agentId, agent.id));

    if (tokens.length === 0) return;

    for (let offset = 0; offset < tokens.length; offset += 100) {
      const batch = tokens.slice(offset, offset + 100);
      const response = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(batch.map(({ token }) => ({
          to: token,
          title: "Ticket assigned to you",
          body: `#${ticketId}: ${ticketSubject}`,
          sound: "default",
          channelId: "ticket-assignments",
          data: { ticketId },
        }))),
      });

      if (!response.ok) {
        logger.error({ ticketId, statusCode: response.status }, "Expo push notification request failed");
        continue;
      }

      const result = await response.json() as ExpoPushResponse;
      const tickets = Array.isArray(result.data) ? result.data : result.data ? [result.data] : [];
      for (const [index, ticket] of tickets.entries()) {
        const token = batch[index]?.token;
        if (ticket.status === "error" && ticket.details?.error === "DeviceNotRegistered" && token) {
          await db
            .delete(agentPushTokensTable)
            .where(eq(agentPushTokensTable.token, token));
        } else if (ticket.status === "error") {
          logger.warn(
            { ticketId, error: ticket.details?.error, message: ticket.message },
            "Expo rejected a ticket assignment push notification",
          );
        }
      }
    }
  } catch (error) {
    logger.error({ err: error, ticketId, assigneeEmail }, "Failed to send ticket assignment push notification");
  }
}
