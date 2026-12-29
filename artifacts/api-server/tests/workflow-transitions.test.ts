import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { after, before, test } from "node:test";
import jwt from "jsonwebtoken";
import type { pool as databasePool } from "@workspace/db";

const testDatabaseUrl = process.env.WORKFLOW_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error("Set WORKFLOW_TEST_DATABASE_URL to an isolated local workflow test database.");
}
const testDatabase = new URL(testDatabaseUrl);
if (
  !["localhost", "127.0.0.1", "::1"].includes(testDatabase.hostname)
  || !/(test|verify)/i.test(decodeURIComponent(testDatabase.pathname.replace(/^\/+/, "")))
) {
  throw new Error("Workflow integration tests may only run against a local database name containing test or verify.");
}

const jwtSecret = "workflow-transition-tests-only-secret";
process.env.DATABASE_URL = testDatabaseUrl;
process.env.JWT_SECRET = jwtSecret;

type TestRole = "admin" | "scheduling" | "software" | "accounts" | "technician";
type TestUser = { id: string; email: string };
type ApiResult = { status: number; body: Record<string, unknown> };
type JobCardResult = { id: number; cardNumber: number; status: string };

let client: typeof databasePool;
let baseUrl = "";
let server: Server;
let users: Record<TestRole, TestUser>;
let fieldAgentId: number;
let technicianAgentId: number;
let organizationId: number;
let contactId: number;
let siteId: number;
const ticketIds: number[] = [];
const prefix = `workflow-test-${randomUUID()}`;

const roleDepartments: Partial<Record<TestRole, string>> = {
  scheduling: "scheduling",
  software: "software_support",
  accounts: "accounts",
  technician: "technical_support",
};

before(async () => {
  process.env.DATABASE_URL = testDatabaseUrl;
  const dbModule = await import("@workspace/db");
  client = dbModule.pool;

  users = {} as Record<TestRole, TestUser>;
  for (const role of ["admin", "scheduling", "software", "accounts", "technician"] as const) {
    const email = `${prefix}-${role}@example.invalid`;
    const userRole = role === "admin" ? "admin" : "agent";
    const userResult = await client.query<{ id: string }>(
      `insert into users (email, first_name, last_name, role, must_change_password, is_archived)
       values ($1, $2, 'Workflow Test', $3, false, false) returning id`,
      [email, role, userRole],
    );
    const user = { id: userResult.rows[0].id, email };
    users[role] = user;

    if (role !== "admin") {
      const agentResult = await client.query<{ id: number }>(
        `insert into agents (name, email, role, department, is_salesperson, is_archived, is_online)
         values ($1, $2, 'agent', $3, false, false, false) returning id`,
        [`${role} Workflow Test`, email, roleDepartments[role]],
      );
      if (role === "technician") {
        technicianAgentId = agentResult.rows[0].id;
        const fieldAgent = await client.query<{ id: number }>(
          `insert into field_agents (agent_id, name, user_id)
           values ($1, $2, $3) returning id`,
          [agentResult.rows[0].id, "Workflow Test Technician", user.id],
        );
        fieldAgentId = fieldAgent.rows[0].id;
      }
    }
  }

  const organization = await client.query<{ id: number }>(
    `insert into organizations (name, address) values ($1, '100 Test Street') returning id`,
    [`${prefix} Organisation`],
  );
  organizationId = organization.rows[0].id;
  const contact = await client.query<{ id: number }>(
    `insert into contacts (name, email, phone, organization_id)
     values ('Workflow Test Contact', $1, '0000000000', $2) returning id`,
    [`${prefix}-contact@example.invalid`, organizationId],
  );
  contactId = contact.rows[0].id;
  const site = await client.query<{ id: number }>(
    `insert into organization_sites (organization_id, name, address)
     values ($1, 'Test Site', '100 Test Street') returning id`,
    [organizationId],
  );
  siteId = site.rows[0].id;

  const { default: app } = await import("../src/app");
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (server?.listening) {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
  if (client && users) {
    const userIds = Object.values(users).map((user) => user.id);
    await new Promise((resolve) => setTimeout(resolve, 50));
    await client.query(
      `delete from service_job_card_signatures
       where job_card_id in (select id from service_job_cards where ticket_id = any($1::int[]))`,
      [ticketIds],
    );
    await client.query(
      `delete from service_job_card_events
       where job_card_id in (select id from service_job_cards where ticket_id = any($1::int[]))`,
      [ticketIds],
    );
    await client.query(`delete from service_ticket_events where ticket_id = any($1::int[])`, [ticketIds]);
    await client.query(`delete from service_job_cards where ticket_id = any($1::int[])`, [ticketIds]);
    await client.query(`delete from service_ticket_workflows where ticket_id = any($1::int[])`, [ticketIds]);
    await client.query(`delete from tickets where id = any($1::int[])`, [ticketIds]);
    await client.query(`delete from organization_sites where id = $1`, [siteId]);
    await client.query(`delete from contacts where id = $1`, [contactId]);
    await client.query(`delete from organizations where id = $1`, [organizationId]);
    await client.query(`delete from field_agents where user_id = any($1::text[])`, [userIds]);
    await client.query(`delete from agents where email = any($1::text[])`, [Object.values(users).map((user) => user.email)]);
    await client.query(`delete from users where id = any($1::text[])`, [userIds]);
  }
  await client?.end();
});

function tokenFor(role: TestRole) {
  return jwt.sign({ id: users[role].id }, jwtSecret, { expiresIn: "10m" });
}

async function api(
  role: TestRole,
  path: string,
  method = "GET",
  body?: Record<string, unknown>,
): Promise<ApiResult> {
  const response = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${tokenFor(role)}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json() as Record<string, unknown>;
  return { status: response.status, body: result };
}

async function createStandardTicket() {
  const result = await client.query<{ id: number }>(
    `insert into tickets (
       subject, description, status, priority, type, channel, requester_id, organization_id,
       site_id, site_name, site_address, reg, fleet_num, device_id, device_type,
       device_cell_no, make, model, colour
     ) values ($1, 'Test work scope', 'open', 'normal', 'task', 'phone', $2, $3,
       $4, 'Test Site', '100 Test Street', $5, $6, $7,
       'Camera', '0000000000', 'Test Make', 'Test Model', 'White')
     returning id`,
    [
      `${prefix} ticket ${ticketIds.length + 1}`,
      contactId,
      organizationId,
      siteId,
      `REG-${prefix.slice(-8)}-${ticketIds.length + 1}`,
      `FLEET-${ticketIds.length + 1}`,
      `DEVICE-${ticketIds.length + 1}`,
    ],
  );
  const ticketId = result.rows[0].id;
  ticketIds.push(ticketId);
  return ticketId;
}

async function triageFieldVisit(ticketId: number) {
  const result = await api("scheduling", `/service-workflow/${ticketId}/triage`, "POST", {
    workType: "field_visit",
    serviceType: "repair",
    workScope: "Replace and verify the tracking unit.",
    conversionReason: "Field diagnostics are required.",
    siteId,
    siteName: "Test Site",
    siteAddress: "100 Test Street",
    reg: `REG-${prefix.slice(-8)}-${ticketId}`,
    fleetNum: `FLEET-${ticketId}`,
    deviceId: `DEVICE-${ticketId}`,
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return result.body;
}

async function prepareAndSchedule(ticketId: number): Promise<JobCardResult> {
  const preparation = await api("software", `/service-workflow/${ticketId}/software-preparation`, "POST", {
    status: "prepared",
    notes: "Unit and platform pre-check completed.",
  });
  assert.equal(preparation.status, 200, JSON.stringify(preparation.body));

  const scheduled = await api("scheduling", `/service-workflow/${ticketId}/job-cards`, "POST", {
    fieldAgentId,
    scheduledAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    reg: "TEST-REG",
    fleetNum: "TEST-FLEET",
    deviceId: "TEST-DEVICE",
    deviceType: "Camera",
    deviceCell: "0000000000",
    make: "Test Make",
    model: "Test Model",
    colour: "White",
  });
  assert.equal(scheduled.status, 201, JSON.stringify(scheduled.body));
  return scheduled.body.jobCard as JobCardResult;
}

async function createTicketAtSoftwareVerification() {
  const ticketId = await createStandardTicket();
  await triageFieldVisit(ticketId);
  const card = await prepareAndSchedule(ticketId);
  await startVisit(ticketId, card.id);
  await completeHardware(card.id);
  const signature = await api("technician", `/service-workflow/job-cards/${card.id}/signature`, "POST", {
    objectPath: `/objects/${prefix}-${ticketId}-signature.svg`,
  });
  assert.equal(signature.status, 200, JSON.stringify(signature.body));
  return { ticketId, card };
}

async function createTicketAtAccounts() {
  const { ticketId } = await createTicketAtSoftwareVerification();
  const verified = await api("software", `/service-workflow/${ticketId}/software`, "POST", {
    action: "verified",
    platform: "pilot",
    notes: "Unit reporting confirmed.",
  });
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
  assert.equal((await workflowState(ticketId)).stage, "accounts");
  return ticketId;
}

async function startVisit(ticketId: number, cardId: number) {
  const result = await api("technician", `/service-workflow/job-cards/${cardId}/start`, "POST", {});
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const workflow = await client.query<{ stage: string }>(
    `select stage from service_ticket_workflows where ticket_id=$1`,
    [ticketId],
  );
  assert.equal(workflow.rows[0].stage, "visit_in_progress");
}

async function completeHardware(cardId: number) {
  const result = await api("technician", `/service-workflow/job-cards/${cardId}/complete`, "POST", {
    hours: 2,
    installNotes: "Hardware work completed for transition test.",
    stockUsed: [],
    noStockUsed: true,
    photos: [],
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
}

async function signVisit(cardId: number) {
  const result = await api("technician", `/service-workflow/job-cards/${cardId}/signature`, "POST", {
    objectPath: `/objects/${prefix}-${cardId}-signature.svg`,
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
}

async function cardStatus(cardId: number) {
  const result = await client.query<{ status: string }>(
    `select status from service_job_cards where id=$1`,
    [cardId],
  );
  return result.rows[0]?.status;
}

async function workflowState(ticketId: number) {
  const result = await client.query<{ stage: string; work_type: string | null; software_status: string; accounts_status: string | null }>(
    `select stage, work_type, software_status, accounts_status from service_ticket_workflows where ticket_id=$1`,
    [ticketId],
  );
  return result.rows[0];
}

test("conversion, scheduling, visit evidence, Software pass, Accounts, and closure gates", async () => {
  const ticketId = await createStandardTicket();
  const converted = await triageFieldVisit(ticketId);
  assert.equal(converted.ticketId, ticketId);
  assert.equal(converted.stage, "awaiting_scheduling");
  assert.equal((await workflowState(ticketId)).work_type, "field_visit");
  const initialCards = await client.query(`select id from service_job_cards where ticket_id=$1`, [ticketId]);
  assert.equal(initialCards.rowCount, 0, "Triage must not create an unscheduled Job Card.");
  const genericSolve = await api("admin", `/tickets/${ticketId}`, "PATCH", { status: "solved" });
  assert.equal(genericSolve.status, 409, "Workflow-managed Tickets must use the dedicated closure gates.");

  const prematureSchedule = await api("scheduling", `/service-workflow/${ticketId}/job-cards`, "POST", {
    fieldAgentId,
    scheduledAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    reg: "TEST-REG",
    fleetNum: "TEST-FLEET",
    deviceId: "TEST-DEVICE",
    deviceType: "Camera",
    deviceCell: "0000000000",
    make: "Test Make",
    model: "Test Model",
    colour: "White",
  });
  assert.equal(prematureSchedule.status, 409);

  const card = await prepareAndSchedule(ticketId);
  assert.equal(card.status, "scheduled");
  await startVisit(ticketId, card.id);
  await completeHardware(card.id);
  assert.equal(await cardStatus(card.id), "in_progress", "Hardware completion evidence does not create another visit status.");
  assert.equal((await workflowState(ticketId)).stage, "visit_in_progress");
  const hardwareEvidence = await client.query<{ hardware_completed_at: Date | null }>(
    `select hardware_completed_at from service_job_cards where id=$1`,
    [card.id],
  );
  assert.ok(hardwareEvidence.rows[0].hardware_completed_at);

  const earlyClose = await api("admin", `/service-workflow/${ticketId}/close`, "POST", {
    resolutionNote: "Must not close before verification.",
  });
  assert.equal(earlyClose.status, 409);

  const prematureSoftware = await api("software", `/service-workflow/${ticketId}/software`, "POST", {
    action: "verified",
    platform: "pilot",
  });
  assert.equal(prematureSoftware.status, 409, "Software starts only after the completed visit is signed off.");

  await signVisit(card.id);
  assert.equal(await cardStatus(card.id), "completed");
  assert.equal((await workflowState(ticketId)).stage, "software_verification");
  const visitEvidenceEvents = await client.query<{ event_type: string }>(
    `select event_type from service_job_card_events where job_card_id=$1`,
    [card.id],
  );
  assert.ok(visitEvidenceEvents.rows.some((event) => event.event_type === "hardware_completed"));
  assert.ok(visitEvidenceEvents.rows.some((event) => event.event_type === "client_signed_off"));

  const softwarePass = await api("software", `/service-workflow/${ticketId}/software`, "POST", {
    action: "verified",
    platform: "pilot",
    notes: "Unit reporting confirmed.",
  });
  assert.equal(softwarePass.status, 200, JSON.stringify(softwarePass.body));
  assert.equal((await workflowState(ticketId)).stage, "accounts");

  const pending = await api("accounts", `/service-workflow/${ticketId}/accounts`, "POST", { status: "pending" });
  assert.equal(pending.status, 200, JSON.stringify(pending.body));
  const pendingClose = await api("admin", `/service-workflow/${ticketId}/close`, "POST", {
    resolutionNote: "Must remain open while Accounts is pending.",
  });
  assert.equal(pendingClose.status, 409);

  const cleared = await api("accounts", `/service-workflow/${ticketId}/accounts`, "POST", {
    status: "cleared",
    checklist: {
      stockReconciled: "done",
      pricingPresent: "done",
      recurringBillingHandled: "not_applicable",
      invoiceIssuedOrScheduled: "done",
    },
  });
  assert.equal(cleared.status, 200, JSON.stringify(cleared.body));
  assert.equal((await workflowState(ticketId)).stage, "ready_to_close");
  const closed = await api("admin", `/service-workflow/${ticketId}/close`, "POST", {
    resolutionNote: "All required gates passed.",
  });
  assert.equal(closed.status, 200, JSON.stringify(closed.body));
  assert.equal((await workflowState(ticketId)).stage, "closed");
});

test("Software failure stays on the Ticket and leaves the completed visit historical", async () => {
  const ticketId = await createStandardTicket();
  await triageFieldVisit(ticketId);
  const card = await prepareAndSchedule(ticketId);
  await startVisit(ticketId, card.id);
  await completeHardware(card.id);
  await signVisit(card.id);

  const failed = await api("software", `/service-workflow/${ticketId}/software`, "POST", {
    action: "failed",
    reason: "The unit is not reporting.",
  });
  assert.equal(failed.status, 200, JSON.stringify(failed.body));
  assert.equal((await workflowState(ticketId)).stage, "software_verification");
  assert.equal((await workflowState(ticketId)).software_status, "failed");
  assert.equal(await cardStatus(card.id), "completed");
});

test("post-visit exception records owner and due time; only a manager can accept risk", async () => {
  const ticketId = await createStandardTicket();
  await triageFieldVisit(ticketId);
  const card = await prepareAndSchedule(ticketId);
  await startVisit(ticketId, card.id);
  await completeHardware(card.id);
  await signVisit(card.id);

  const dueAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
  const exception = await api("software", `/service-workflow/${ticketId}/software-exception`, "POST", {
    reason: "Verification requires a remote platform check.",
    ownerUserId: users.accounts.id,
    dueAt,
  });
  assert.equal(exception.status, 200, JSON.stringify(exception.body));
  assert.equal((await workflowState(ticketId)).stage, "software_verification");

  const nonManagerRiskAcceptance = await api("software", `/service-workflow/${ticketId}/software-risk-acceptance`, "POST", {
    reason: "Attempt by non-manager must be rejected.",
  });
  assert.equal(nonManagerRiskAcceptance.status, 403);
  const accepted = await api("admin", `/service-workflow/${ticketId}/software-risk-acceptance`, "POST", {
    reason: "Manager accepts the documented, time-bound risk.",
  });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  assert.equal((await workflowState(ticketId)).stage, "accounts");
});

test("failed visits stay historical and rescheduling creates a new Job Card", async () => {
  const ticketId = await createStandardTicket();
  await triageFieldVisit(ticketId);
  const firstCard = await prepareAndSchedule(ticketId);
  await startVisit(ticketId, firstCard.id);

  const failed = await api("technician", `/service-workflow/job-cards/${firstCard.id}/fail`, "POST", {
    reason: "Customer site was inaccessible.",
    stockUsed: [],
    photos: [],
  });
  assert.equal(failed.status, 200, JSON.stringify(failed.body));
  assert.equal((await workflowState(ticketId)).stage, "follow_up_required");
  assert.equal(await cardStatus(firstCard.id), "visit_failed");

  const secondCard = await prepareAndSchedule(ticketId);
  assert.equal(secondCard.cardNumber, firstCard.cardNumber + 1);
  assert.equal(secondCard.status, "scheduled");
  assert.equal(await cardStatus(firstCard.id), "visit_failed");
});

test("conversion reversal is audited and scheduled reversals cancel the visit for managers only", async () => {
  const unscheduledTicket = await createStandardTicket();
  await triageFieldVisit(unscheduledTicket);
  const reversed = await api("scheduling", `/service-workflow/${unscheduledTicket}/reverse-conversion`, "POST", {
    reason: "Triage determined this remains a standard support ticket.",
    department: "technical_support",
  });
  assert.equal(reversed.status, 200, JSON.stringify(reversed.body));
  const reversedState = await workflowState(unscheduledTicket);
  assert.equal(reversedState.stage, "triage");
  assert.equal(reversedState.work_type, null);

  const scheduledTicket = await createStandardTicket();
  await triageFieldVisit(scheduledTicket);
  const card = await prepareAndSchedule(scheduledTicket);
  const denied = await api("scheduling", `/service-workflow/${scheduledTicket}/reverse-conversion`, "POST", {
    reason: "Manager approval is required after booking.",
    department: "technical_support",
  });
  assert.equal(denied.status, 403);

  const managerReversal = await api("admin", `/service-workflow/${scheduledTicket}/reverse-conversion`, "POST", {
    reason: "Visit cancelled before work began.",
    department: "technical_support",
  });
  assert.equal(managerReversal.status, 200, JSON.stringify(managerReversal.body));
  assert.equal(await cardStatus(card.id), "cancelled");
  const event = await client.query(
    `select 1 from service_ticket_events where ticket_id=$1 and event_type='field_work_conversion_reversed'`,
    [scheduledTicket],
  );
  assert.equal(event.rowCount, 1);
});

test("Remote triage enters Software verification without creating a Job Card", async () => {
  const ticketId = await createStandardTicket();
  const triaged = await api("scheduling", `/service-workflow/${ticketId}/triage`, "POST", {
    workType: "remote",
    serviceType: "repair",
    workScope: "Check the platform configuration remotely.",
    conversionReason: "No physical visit is required.",
  });
  assert.equal(triaged.status, 200, JSON.stringify(triaged.body));
  assert.equal((await workflowState(ticketId)).stage, "software_verification");
  const cards = await client.query(`select id from service_job_cards where ticket_id=$1`, [ticketId]);
  assert.equal(cards.rowCount, 0);
});

test("Technical Support assignment does not create a workflow or Job Card", async () => {
  const ticketId = await createStandardTicket();
  const assigned = await api("admin", `/tickets/${ticketId}`, "PATCH", {
    department: "technical_support",
    assigneeId: technicianAgentId,
  });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.body));

  const workflow = await client.query(
    `select ticket_id from service_ticket_workflows where ticket_id=$1`,
    [ticketId],
  );
  const cards = await client.query(
    `select id from service_job_cards where ticket_id=$1`,
    [ticketId],
  );
  assert.equal(workflow.rowCount, 0);
  assert.equal(cards.rowCount, 0);
});

test("Software Only triage routes to Software without creating a Job Card", async () => {
  const ticketId = await createStandardTicket();
  const triaged = await api("scheduling", `/service-workflow/${ticketId}/triage`, "POST", {
    workType: "software_only",
    serviceType: "repair",
    workScope: "Prepare and verify the device remotely.",
    conversionReason: "No physical visit is required.",
  });

  assert.equal(triaged.status, 200, JSON.stringify(triaged.body));
  assert.equal((await workflowState(ticketId)).stage, "software_verification");
  assert.equal((await workflowState(ticketId)).work_type, "software_only");
  const cards = await client.query(
    `select id from service_job_cards where ticket_id=$1`,
    [ticketId],
  );
  assert.equal(cards.rowCount, 0);
});

test("Software Not Required needs a reason and a Software-authorised actor", async () => {
  const ticketId = await createStandardTicket();
  await triageFieldVisit(ticketId);

  const missingReason = await api("software", `/service-workflow/${ticketId}/software-preparation`, "POST", {
    status: "not_required",
  });
  assert.equal(missingReason.status, 400);

  const unauthorized = await api("technician", `/service-workflow/${ticketId}/software-preparation`, "POST", {
    status: "not_required",
    notes: "This action still requires Software authorization.",
  });
  assert.equal(unauthorized.status, 403);

  const accepted = await api("software", `/service-workflow/${ticketId}/software-preparation`, "POST", {
    status: "not_required",
    notes: "No pre-visit platform work is required for this repair.",
  });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
});

test("closure is blocked while a post-visit Software exception is pending", async () => {
  const { ticketId, card } = await createTicketAtSoftwareVerification();
  const exception = await api("software", `/service-workflow/${ticketId}/software-exception`, "POST", {
    reason: "Verification requires a remote platform check.",
    ownerUserId: users.accounts.id,
    dueAt: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
  });
  assert.equal(exception.status, 200, JSON.stringify(exception.body));

  const close = await api("admin", `/service-workflow/${ticketId}/close`, "POST", {
    resolutionNote: "Cannot close while verification is pending.",
  });
  assert.equal(close.status, 409);
  assert.equal(await cardStatus(card.id), "completed");
  assert.equal((await workflowState(ticketId)).stage, "software_verification");
});

test("Accounts No Charge requires a reason", async () => {
  const ticketId = await createTicketAtAccounts();

  const missingReason = await api("accounts", `/service-workflow/${ticketId}/accounts`, "POST", {
    status: "no_charge",
  });
  assert.equal(missingReason.status, 400);

  const noCharge = await api("accounts", `/service-workflow/${ticketId}/accounts`, "POST", {
    status: "no_charge",
    reason: "No billable work or stock was required.",
  });
  assert.equal(noCharge.status, 200, JSON.stringify(noCharge.body));
});

test("Accounts Waived requires a reason and manager authorization", async () => {
  const ticketId = await createTicketAtAccounts();

  const missingReason = await api("admin", `/service-workflow/${ticketId}/accounts`, "POST", {
    status: "waived",
  });
  assert.equal(missingReason.status, 400);

  const unauthorized = await api("accounts", `/service-workflow/${ticketId}/accounts`, "POST", {
    status: "waived",
    reason: "Accounts users cannot waive the clearance gate.",
  });
  assert.equal(unauthorized.status, 403);

  const waived = await api("admin", `/service-workflow/${ticketId}/accounts`, "POST", {
    status: "waived",
    reason: "Manager-approved waiver; no charge is due.",
  });
  assert.equal(waived.status, 200, JSON.stringify(waived.body));
});

test("Technicians cannot schedule visits and Software users cannot update Accounts", async () => {
  const schedulingTicketId = await createStandardTicket();
  await triageFieldVisit(schedulingTicketId);
  const unauthorizedSchedule = await api(
    "technician",
    `/service-workflow/${schedulingTicketId}/job-cards`,
    "POST",
    {
      fieldAgentId,
      scheduledAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      reg: "TEST-REG",
      fleetNum: "TEST-FLEET",
      deviceId: "TEST-DEVICE",
      deviceType: "Camera",
      deviceCell: "0000000000",
      make: "Test Make",
      model: "Test Model",
      colour: "White",
    },
  );
  assert.equal(unauthorizedSchedule.status, 403);

  const accountsTicketId = await createTicketAtAccounts();
  const unauthorizedAccounts = await api("software", `/service-workflow/${accountsTicketId}/accounts`, "POST", {
    status: "pending",
  });
  assert.equal(unauthorizedAccounts.status, 403);
});

test("Technicians cannot perform Ticket-level Software actions", async () => {
  const awaitingSchedulingTicketId = await createStandardTicket();
  await triageFieldVisit(awaitingSchedulingTicketId);
  const unauthorizedPreparation = await api(
    "technician",
    `/service-workflow/${awaitingSchedulingTicketId}/software-preparation`,
    "POST",
    { status: "prepared", notes: "Technician must not own Software preparation." },
  );
  assert.equal(unauthorizedPreparation.status, 403);

  const { ticketId } = await createTicketAtSoftwareVerification();
  const softwareActions: Array<[string, Record<string, unknown>]> = [
    [`/service-workflow/${ticketId}/software`, {
      action: "verified",
      platform: "pilot",
    }],
    [`/service-workflow/${ticketId}/software`, {
      action: "not_required",
      reason: "Technician cannot waive Software verification.",
    }],
    [`/service-workflow/${ticketId}/software`, {
      action: "failed",
      reason: "Technician cannot record the Software outcome.",
    }],
    [`/service-workflow/${ticketId}/software-exception`, {
      reason: "Technician cannot approve an exception.",
      ownerUserId: users.accounts.id,
      dueAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    }],
    [`/service-workflow/${ticketId}/software-risk-acceptance`, {
      reason: "Technician cannot accept Software risk.",
    }],
  ];

  for (const [path, body] of softwareActions) {
    const response = await api("technician", path, "POST", body);
    assert.equal(response.status, 403, `${path}: ${JSON.stringify(response.body)}`);
  }
  assert.equal((await workflowState(ticketId)).stage, "software_verification");
});

test("conversion reversal is rejected after a visit starts or completes", async () => {
  for (const complete of [false, true]) {
    const ticketId = await createStandardTicket();
    await triageFieldVisit(ticketId);
    const card = await prepareAndSchedule(ticketId);
    await startVisit(ticketId, card.id);
    if (complete) {
      await completeHardware(card.id);
      await signVisit(card.id);
    }

    const reversal = await api("admin", `/service-workflow/${ticketId}/reverse-conversion`, "POST", {
      reason: "A visit has begun; this conversion cannot be reversed.",
      department: "technical_support",
    });
    assert.equal(reversal.status, 409, JSON.stringify(reversal.body));
  }
});
