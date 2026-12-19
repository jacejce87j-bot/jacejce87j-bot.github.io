import { and, asc, desc, eq, sql } from "drizzle-orm";
import {
  agentsTable,
  fieldAgentsTable,
  serviceJobCardEventsTable,
  serviceJobCardsTable,
  serviceTicketEventsTable,
  serviceTicketWorkflowsTable,
  ticketsTable,
  usersTable,
} from "@workspace/db";
import { db } from "@workspace/db";

export const departmentValues = [
  "technical_support",
  "software_support",
  "scheduling",
  "administrators",
] as const;

export type Department = typeof departmentValues[number];

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type TicketForJobCard = Pick<
  typeof ticketsTable.$inferSelect,
  | "id"
  | "subject"
  | "description"
  | "assigneeId"
  | "department"
  | "requesterId"
  | "scheduledAt"
  | "fleetNum"
  | "reg"
  | "deviceId"
  | "deviceType"
  | "deviceCellNo"
  | "trackingImei"
  | "trackingType"
  | "trackingCellNum"
  | "make"
  | "model"
  | "colour"
  | "vesaNum"
  | "hours"
>;

export type TicketJobCardSyncResult =
  | { error: null }
  | { error: "assignee_not_found" | "assignee_department_mismatch" | "technician_not_linked" | "workflow_conflict"; message: string };

export async function syncTicketJobCardAssignment(
  tx: Transaction,
  input: {
    ticket: TicketForJobCard;
    department: Department | null;
    assigneeId: number | null;
    actorUserId: string | null;
  },
): Promise<TicketJobCardSyncResult> {
  const [workflow] = await tx.select().from(serviceTicketWorkflowsTable)
    .where(eq(serviceTicketWorkflowsTable.ticketId, input.ticket.id))
    .for("update");

  if (input.department !== "technical_support" || input.assigneeId === null) {
    if (workflow?.source === "ticket_assignment") {
      const [latestCard] = await tx.select().from(serviceJobCardsTable)
        .where(eq(serviceJobCardsTable.ticketId, input.ticket.id))
        .orderBy(desc(serviceJobCardsTable.cardNumber))
        .limit(1)
        .for("update");
      if (latestCard?.status === "assigned") {
        await tx.update(serviceJobCardsTable).set({
          status: "awaiting_scheduling",
          fieldAgentId: null,
          scheduledAt: null,
          updatedAt: new Date(),
        }).where(eq(serviceJobCardsTable.id, latestCard.id));
        await tx.insert(serviceJobCardEventsTable).values({
          jobCardId: latestCard.id,
          eventType: "returned_to_scheduling",
          fromStatus: "assigned",
          toStatus: "awaiting_scheduling",
          description: "Parent ticket moved out of Technical Support.",
          actorUserId: input.actorUserId,
        });
      }
    }
    return { error: null };
  }

  const [assignee] = await tx.select().from(agentsTable)
    .where(eq(agentsTable.id, input.assigneeId))
    .limit(1);
  if (!assignee) {
    return { error: "assignee_not_found", message: "The selected assignee was not found." };
  }
  if (assignee.department !== "technical_support") {
    return { error: "assignee_department_mismatch", message: "Select an assignee in the Technical Support department." };
  }
  if (workflow && workflow.source !== "ticket_assignment") {
    return { error: "workflow_conflict", message: "This ticket already belongs to the separate Service Tickets workflow." };
  }

  const [fieldAgent] = await tx.select({
    id: fieldAgentsTable.id,
    userId: fieldAgentsTable.userId,
  }).from(fieldAgentsTable)
    .where(eq(fieldAgentsTable.agentId, assignee.id))
    .limit(1);
  const [technicianLogin] = fieldAgent?.userId
    ? await tx.select({ id: usersTable.id }).from(usersTable)
      .where(and(
        eq(usersTable.id, fieldAgent.userId),
        eq(usersTable.role, "agent"),
        eq(usersTable.isArchived, false),
        sql`lower(${usersTable.email}) = ${assignee.email.trim().toLowerCase()}`,
      ))
      .limit(1)
    : [];
  if (!fieldAgent || !technicianLogin) {
    return {
      error: "technician_not_linked",
      message: "An active Agent login with the same email is required. The Technician stock profile and login link are created automatically when the account exists.",
    };
  }

  if (!workflow) {
    await tx.insert(serviceTicketWorkflowsTable).values({
      ticketId: input.ticket.id,
      source: "ticket_assignment",
      serviceType: "other",
      stage: "in_hardware",
      createdByUserId: input.actorUserId,
    });
    await tx.insert(serviceTicketEventsTable).values({
      ticketId: input.ticket.id,
      eventType: "job_card_auto_created",
      fromStage: null,
      toStage: "in_hardware",
      description: "Technical Support assignment created the first linked Job Card.",
      actorUserId: input.actorUserId,
    });
  }

  const cards = await tx.select().from(serviceJobCardsTable)
    .where(eq(serviceJobCardsTable.ticketId, input.ticket.id))
    .orderBy(asc(serviceJobCardsTable.cardNumber))
    .for("update");
  const unstartedCard = cards.find((card) =>
    card.status === "awaiting_scheduling" || card.status === "assigned",
  );
  if (unstartedCard) {
    const currentScheduledAt = unstartedCard.scheduledAt?.getTime() ?? null;
    const targetScheduledAt = input.ticket.scheduledAt?.getTime() ?? null;
    if (unstartedCard.fieldAgentId !== fieldAgent.id
      || unstartedCard.status !== "assigned"
      || currentScheduledAt !== targetScheduledAt) {
      await tx.update(serviceJobCardsTable).set({
        fieldAgentId: fieldAgent.id,
        scheduledAt: input.ticket.scheduledAt,
        status: "assigned",
        updatedAt: new Date(),
      }).where(eq(serviceJobCardsTable.id, unstartedCard.id));
      await tx.insert(serviceJobCardEventsTable).values({
        jobCardId: unstartedCard.id,
        eventType: "assigned_from_ticket",
        fromStatus: unstartedCard.status,
        toStatus: "assigned",
        description: `Assigned through parent ticket to ${assignee.name}.`,
        actorUserId: input.actorUserId,
      });
    }
    return { error: null };
  }

  if (cards.length) return { error: null };

  const [jobCard] = await tx.insert(serviceJobCardsTable).values({
    ticketId: input.ticket.id,
    cardNumber: 1,
    fieldAgentId: fieldAgent.id,
    status: "assigned",
    scheduledAt: input.ticket.scheduledAt,
    fleetNum: input.ticket.fleetNum,
    reg: input.ticket.reg,
    deviceId: input.ticket.deviceId,
    deviceType: input.ticket.deviceType,
    deviceCell: input.ticket.deviceCellNo,
    trackingImei: input.ticket.trackingImei,
    trackingType: input.ticket.trackingType,
    trackingCellNum: input.ticket.trackingCellNum,
    make: input.ticket.make,
    model: input.ticket.model,
    colour: input.ticket.colour,
    vesa: input.ticket.vesaNum,
    hours: input.ticket.hours,
    createdByUserId: input.actorUserId,
  }).returning({ id: serviceJobCardsTable.id });
  await tx.insert(serviceJobCardEventsTable).values({
    jobCardId: jobCard.id,
    eventType: "assigned_from_ticket",
    fromStatus: null,
    toStatus: "assigned",
    description: `Automatically assigned to ${assignee.name} from the parent ticket.`,
    actorUserId: input.actorUserId,
  });
  return { error: null };
}
