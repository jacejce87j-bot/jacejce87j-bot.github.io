import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import pg from "pg";

const testDatabaseUrl = process.env.MIGRATION_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error("Set MIGRATION_TEST_DATABASE_URL to supportdesk_workflow_verify_20261228.");
}
const testDatabase = new URL(testDatabaseUrl);
if (
  !["localhost", "127.0.0.1", "::1"].includes(testDatabase.hostname)
  || !/(test|verify)/i.test(decodeURIComponent(testDatabase.pathname.replace(/^\/+/, "")))
) {
  throw new Error("Migration fixture tests may only run against a local database name containing test or verify.");
}

const migrationSql = readFileSync(
  new URL("../../../lib/db/migrations/20261229_simplified_ticket_visit_states.sql", import.meta.url),
  "utf8",
);

type FixtureCard = {
  status: string;
  scheduled?: boolean;
  technician?: boolean;
  hardwareCompletedAt?: Date | null;
  completedAt?: Date | null;
  signature?: boolean;
  signatureAt?: Date;
  failureReason?: string | null;
  reworkReason?: string | null;
};

test("20261229 migration maps legacy vocabulary and preserves evidence", async () => {
  const client = new pg.Client({ connectionString: testDatabaseUrl });
  try {
    await client.connect();
    await client.query("BEGIN");
    await client.query(`
      ALTER TABLE service_ticket_workflows
        DROP CONSTRAINT IF EXISTS service_ticket_workflows_stage_simplified_check,
        DROP CONSTRAINT IF EXISTS service_ticket_workflows_stage_unified_check,
        DROP CONSTRAINT IF EXISTS service_ticket_workflows_stage_check;
      ALTER TABLE service_job_cards
        DROP CONSTRAINT IF EXISTS service_job_cards_status_simplified_check,
        DROP CONSTRAINT IF EXISTS service_job_cards_visit_status_check,
        DROP CONSTRAINT IF EXISTS service_job_cards_status_check;
      DO $checks$
      DECLARE constraint_row record;
      BEGIN
        FOR constraint_row IN
          SELECT conname
          FROM pg_constraint
          WHERE conrelid = 'service_ticket_workflows'::regclass
            AND contype = 'c'
        LOOP
          EXECUTE format('ALTER TABLE service_ticket_workflows DROP CONSTRAINT %I', constraint_row.conname);
        END LOOP;
        FOR constraint_row IN
          SELECT conname
          FROM pg_constraint
          WHERE conrelid = 'service_job_cards'::regclass
            AND contype = 'c'
        LOOP
          EXECUTE format('ALTER TABLE service_job_cards DROP CONSTRAINT %I', constraint_row.conname);
        END LOOP;
      END
      $checks$;
    `);

    const identity = await client.query<{ db: string }>(
      "select current_database() as db",
    );
    assert.equal(identity.rows[0].db, "supportdesk_workflow_verify_20261228");

    const technician = await client.query<{ id: number }>(
      "select id from field_agents order by id limit 1",
    );
    assert.ok(technician.rows.length);
    const technicianId = technician.rows[0].id;

    const createTicket = async (
      subject: string,
      stage: string,
      options: {
        softwareStatus?: string;
        softwareRequired?: boolean;
        accountsStatus?: string | null;
        accountsReason?: string | null;
        accountsChecklist?: Record<string, string>;
      } = {},
    ) => {
      const ticket = await client.query<{ id: number }>(
        "insert into tickets (subject, status, priority, type, channel) values ($1, 'open', 'normal', 'task', 'web') returning id",
        [subject],
      );
      await client.query(
        `insert into service_ticket_workflows (
          ticket_id, service_type, source, stage, work_type,
          software_status, software_verification_required, accounts_status,
          accounts_reason, accounts_checklist
        ) values ($1, 'repair', 'ticket_conversion', $2, 'field_visit', $3, $4, $5, $6, $7)`,
        [
          ticket.rows[0].id,
          stage,
          options.softwareStatus ?? "pending",
          options.softwareRequired ?? true,
          options.accountsStatus ?? null,
          options.accountsReason ?? null,
          JSON.stringify(options.accountsChecklist ?? {}),
        ],
      );
      return ticket.rows[0].id;
    };

    const addCard = async (ticketId: number, fixture: FixtureCard) => {
      const card = await client.query<{ id: number }>(
        `insert into service_job_cards (
          ticket_id, card_number, field_agent_id, status, scheduled_at,
          hardware_completed_at, completed_at, started_at, failed_at,
          failure_reason, rework_reason, created_at, updated_at
        ) values (
          $1, 1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
          '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z'
        ) returning id`,
        [
          ticketId,
          fixture.technician ? technicianId : null,
          fixture.status,
          fixture.scheduled ? new Date("2026-01-03T10:00:00Z") : null,
          fixture.hardwareCompletedAt ?? null,
          fixture.completedAt ?? null,
          fixture.status === "in_hardware" ? new Date("2026-01-03T10:30:00Z") : null,
          fixture.status === "failed" || fixture.status === "visit_failed" || fixture.status === "follow_up_required"
            ? new Date("2026-01-03T12:00:00Z")
            : null,
          fixture.failureReason ?? null,
          fixture.reworkReason ?? null,
        ],
      );
      if (fixture.signature) {
        await client.query(
          `insert into service_job_card_signatures (job_card_id, object_path, signed_at)
           values ($1, 'fixtures/signature.svg', $2)`,
          [card.rows[0].id, fixture.signatureAt ?? new Date("2026-01-03T13:00:00Z")],
        );
      }
      return card.rows[0].id;
    };

    const completeChecklist = {
      stockReconciled: "done",
      pricingPresent: "done",
      recurringBillingHandled: "done",
      invoiceIssuedOrScheduled: "done",
    };

    const completedVerified = await createTicket("fixture completed verified", "hardware_complete", {
      softwareStatus: "verified",
      accountsStatus: null,
    });
    const completedVerifiedCard = await addCard(completedVerified, {
      status: "completed",
      scheduled: true,
      technician: true,
      hardwareCompletedAt: new Date("2026-01-03T12:00:00Z"),
      completedAt: new Date("2026-01-03T13:00:00Z"),
      signature: true,
    });

    const completedNotRequired = await createTicket("fixture completed not required", "client_signoff", {
      softwareStatus: "not_required",
      softwareRequired: false,
      accountsStatus: null,
    });
    await addCard(completedNotRequired, {
      status: "hardware_complete",
      scheduled: true,
      technician: true,
      signature: true,
    });

    const completedRiskAccepted = await createTicket("fixture completed risk accepted", "software_verification_pending", {
      softwareStatus: "risk_accepted",
      accountsStatus: null,
    });
    await addCard(completedRiskAccepted, {
      status: "completed",
      scheduled: true,
      technician: true,
      hardwareCompletedAt: new Date("2026-01-03T12:00:00Z"),
      signature: true,
    });

    const accountsPendingSoftware = await createTicket("fixture accounts pending software", "accounts", {
      softwareStatus: "pending",
      accountsStatus: "cleared",
      accountsChecklist: completeChecklist,
    });
    await addCard(accountsPendingSoftware, {
      status: "completed",
      scheduled: true,
      technician: true,
      hardwareCompletedAt: new Date("2026-01-03T12:00:00Z"),
      signature: true,
    });

    const accountsCompleteSoftware = await createTicket("fixture accounts and software complete", "accounts", {
      softwareStatus: "verified",
      accountsStatus: "cleared",
      accountsChecklist: completeChecklist,
    });
    await addCard(accountsCompleteSoftware, {
      status: "completed",
      scheduled: true,
      technician: true,
      hardwareCompletedAt: new Date("2026-01-03T12:00:00Z"),
      signature: true,
    });

    const readyInvalidSoftware = await createTicket("fixture ready invalid software", "ready_to_close", {
      softwareStatus: "pending",
      accountsStatus: "cleared",
      accountsChecklist: completeChecklist,
    });
    await addCard(readyInvalidSoftware, {
      status: "completed",
      scheduled: true,
      technician: true,
      hardwareCompletedAt: new Date("2026-01-03T12:00:00Z"),
      signature: true,
    });

    const readyInvalidAccounts = await createTicket("fixture ready invalid accounts", "ready_to_close", {
      softwareStatus: "verified",
      accountsStatus: "pending",
    });

    const accountsScheduledFollowup = await createTicket("fixture accounts scheduled followup", "accounts", {
      softwareStatus: "verified",
      accountsStatus: "cleared",
      accountsChecklist: completeChecklist,
    });
    await addCard(accountsScheduledFollowup, {
      status: "scheduled",
      scheduled: true,
      technician: true,
    });

    const followupScheduled = await createTicket("fixture followup scheduled", "follow_up_required");
    await addCard(followupScheduled, {
      status: "scheduled",
      scheduled: true,
      technician: true,
    });

    const followupInProgress = await createTicket("fixture followup in progress", "follow_up_required");
    await addCard(followupInProgress, {
      status: "in_hardware",
      scheduled: true,
      technician: true,
      hardwareCompletedAt: null,
    });

    const completedSignatureOnly = await createTicket("fixture completed signature only", "software_verification_pending");
    await addCard(completedSignatureOnly, {
      status: "completed",
      scheduled: true,
      technician: true,
      signature: true,
    });

    const hardwareSignatureNoTimestamp = await createTicket("fixture hardware signature no timestamp", "hardware_complete");
    await addCard(hardwareSignatureNoTimestamp, {
      status: "hardware_complete",
      scheduled: true,
      technician: true,
      signature: true,
    });

    const unscheduledCard = await createTicket("fixture unscheduled card", "awaiting_scheduling");
    await addCard(unscheduledCard, {
      status: "awaiting_scheduling",
      scheduled: false,
      technician: false,
    });

    const reworkOnlyFailed = await createTicket("fixture rework failure", "visit_in_progress");
    await addCard(reworkOnlyFailed, {
      status: "visit_failed",
      scheduled: true,
      technician: true,
      reworkReason: "Legacy rework reason only",
    });

    const legacyStageExpected: Record<string, string> = {
      open: "triage",
      assigned: "triage",
      intake: "triage",
      triage: "triage",
      awaiting_scheduling: "awaiting_scheduling",
      scheduled: "awaiting_scheduling",
      in_hardware: "visit_in_progress",
      hardware_complete: "software_verification",
      software_verification: "software_verification",
      software_verification_pending: "software_verification",
      client_signoff: "software_verification",
      accounts: "accounts",
      ready_to_close: "software_verification",
      closed: "closed",
      visit_in_progress: "visit_in_progress",
      follow_up_required: "follow_up_required",
      in_software: "software_verification",
    };
    const legacyStageTickets = new Map<string, number>();
    for (const stage of Object.keys(legacyStageExpected)) {
      legacyStageTickets.set(
        stage,
        await createTicket(`fixture stage ${stage}`, stage),
      );
    }

    const legacyStatusTickets: Record<string, number> = {};
    for (const status of [
      "assigned",
      "scheduled",
      "in_progress",
      "signed_off",
      "solved",
      "cancelled",
      "failed",
    ]) {
      legacyStatusTickets[status] = await createTicket(`fixture card ${status}`, "visit_in_progress");
      await addCard(legacyStatusTickets[status], {
        status,
        scheduled: status === "scheduled",
        technician: status === "scheduled",
        hardwareCompletedAt: ["signed_off", "solved"].includes(status)
          ? new Date("2026-01-03T12:00:00Z")
          : null,
        completedAt: ["signed_off", "solved"].includes(status)
          ? new Date("2026-01-03T13:00:00Z")
          : null,
        signature: ["signed_off", "solved"].includes(status),
        failureReason: status === "failed" ? "Legacy failed reason" : null,
      });
    }

    await client.query(migrationSql);

    const stageResult = await client.query<{ ticket_id: number; stage: string }>(
      `select workflow.ticket_id, workflow.stage
       from service_ticket_workflows workflow
       join tickets ticket on ticket.id = workflow.ticket_id
       where ticket.subject like 'fixture %'
       order by ticket.subject`,
    );
    const stageBySubject = new Map<string, string>();
    const subjects = await client.query<{ id: number; subject: string }>(
      "select id, subject from tickets where subject like 'fixture %'",
    );
    for (const row of subjects.rows) {
      const match = stageResult.rows.find((stage) => stage.ticket_id === row.id);
      if (match) stageBySubject.set(row.subject, match.stage);
    }
    assert.equal(stageBySubject.get("fixture completed verified"), "accounts", "completed verified mapping");
    assert.equal(stageBySubject.get("fixture completed not required"), "accounts", "completed not required mapping");
    assert.equal(stageBySubject.get("fixture completed risk accepted"), "accounts", "completed risk accepted mapping");
    assert.equal(stageBySubject.get("fixture accounts pending software"), "accounts", "accounts with pending software mapping");
    assert.equal(stageBySubject.get("fixture accounts and software complete"), "ready_to_close", "accounts and software complete mapping");
    assert.equal(stageBySubject.get("fixture ready invalid software"), "software_verification", "ready invalid software mapping");
    assert.equal(stageBySubject.get("fixture ready invalid accounts"), "accounts", "ready invalid accounts mapping");
    assert.equal(stageBySubject.get("fixture accounts scheduled followup"), "scheduled", "accounts scheduled follow-up mapping");
    assert.equal(stageBySubject.get("fixture followup scheduled"), "scheduled", "follow-up scheduled mapping");
    assert.equal(stageBySubject.get("fixture followup in progress"), "visit_in_progress", "follow-up in-progress mapping");
    assert.equal(stageBySubject.get("fixture completed signature only"), "visit_in_progress", "completed signature without hardware evidence mapping");
    assert.equal(stageBySubject.get("fixture hardware signature no timestamp"), "software_verification", "hardware-complete signature mapping");
    assert.equal(stageBySubject.get("fixture unscheduled card"), "awaiting_scheduling");
    assert.equal(stageBySubject.get("fixture rework failure"), "follow_up_required");
    for (const [stage, expected] of Object.entries(legacyStageExpected)) {
      assert.equal(
        stageBySubject.get(`fixture stage ${stage}`),
        expected,
        `legacy stage ${stage} mapping`,
      );
    }

    const legacyStatusCards = await client.query<{
      subject: string;
      status: string;
      failure_reason: string | null;
    }>(
      `select ticket.subject, card.status, card.failure_reason
       from service_job_cards card
       join tickets ticket on ticket.id = card.ticket_id
       where ticket.subject like 'fixture card %'`,
    );
    const statusBySubject = new Map(
      legacyStatusCards.rows.map((row) => [row.subject, row]),
    );
    assert.equal(statusBySubject.get("fixture card assigned")?.status, "cancelled");
    assert.equal(statusBySubject.get("fixture card scheduled")?.status, "scheduled");
    assert.equal(statusBySubject.get("fixture card in_progress")?.status, "in_progress");
    assert.equal(statusBySubject.get("fixture card signed_off")?.status, "completed");
    assert.equal(statusBySubject.get("fixture card solved")?.status, "completed");
    assert.equal(statusBySubject.get("fixture card cancelled")?.status, "cancelled");
    assert.equal(statusBySubject.get("fixture card failed")?.status, "visit_failed");
    assert.equal(statusBySubject.get("fixture card failed")?.failure_reason, "Legacy failed reason");

    const completedVerifiedCardResult = await client.query<{
      status: string;
      hardware_completed_at: Date | null;
      completed_at: Date | null;
    }>(
      "select status, hardware_completed_at, completed_at from service_job_cards where id = $1",
      [completedVerifiedCard],
    );
    assert.equal(completedVerifiedCardResult.rows[0].status, "completed");
    assert.ok(completedVerifiedCardResult.rows[0].hardware_completed_at);

    const signatureOnlyCard = await client.query<{ id: number }>(
      `select card.id from service_job_cards card
       join tickets ticket on ticket.id = card.ticket_id
       where ticket.subject = 'fixture completed signature only'`,
    );
    const signatureOnlyState = await client.query<{
      status: string;
      hardware_completed_at: Date | null;
      completed_at: Date | null;
    }>(
      "select status, hardware_completed_at, completed_at from service_job_cards where id = $1",
      [signatureOnlyCard.rows[0].id],
    );
    assert.deepEqual(signatureOnlyState.rows[0], {
      status: "in_progress",
      hardware_completed_at: null,
      completed_at: null,
    });

    const hardwareTimestampCard = await client.query<{ id: number }>(
      `select card.id from service_job_cards card
       join tickets ticket on ticket.id = card.ticket_id
       where ticket.subject = 'fixture hardware signature no timestamp'`,
    );
    const hardwareTimestampState = await client.query<{
      status: string;
      hardware_completed_at: Date | null;
      completed_at: Date | null;
    }>(
      "select status, hardware_completed_at, completed_at from service_job_cards where id = $1",
      [hardwareTimestampCard.rows[0].id],
    );
    assert.equal(hardwareTimestampState.rows[0].status, "completed");
    assert.ok(hardwareTimestampState.rows[0].hardware_completed_at);
    assert.ok(hardwareTimestampState.rows[0].completed_at);

    const unscheduledState = await client.query<{
      status: string;
      field_agent_id: number | null;
      scheduled_at: Date | null;
    }>(
      `select card.status, card.field_agent_id, card.scheduled_at
       from service_job_cards card
       join tickets ticket on ticket.id = card.ticket_id
       where ticket.subject = 'fixture unscheduled card'`,
    );
    assert.equal(unscheduledState.rows[0].status, "cancelled");
    assert.equal(unscheduledState.rows[0].field_agent_id, null);
    assert.equal(unscheduledState.rows[0].scheduled_at, null);
    const cancellationEvent = await client.query(
      `select event_type from service_job_card_events event
       join service_job_cards card on card.id = event.job_card_id
       join tickets ticket on ticket.id = card.ticket_id
       where ticket.subject = 'fixture unscheduled card'
         and event.event_type = 'workflow_migration_cancelled_unscheduled'`,
    );
    assert.equal(cancellationEvent.rowCount, 1);

    const reworkState = await client.query<{
      status: string;
      failure_reason: string | null;
    }>(
      `select card.status, card.failure_reason
       from service_job_cards card
       join tickets ticket on ticket.id = card.ticket_id
       where ticket.subject = 'fixture rework failure'`,
    );
    assert.equal(reworkState.rows[0].status, "visit_failed");
    assert.equal(reworkState.rows[0].failure_reason, "Legacy rework reason only");

    const stageCount = await client.query<{ stage: string; count: number }>(
      "select stage, count(*)::int as count from service_ticket_workflows group by stage",
    );
    assert.equal(stageCount.rows.length > 0, true);
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
    await client.end();
  }
});

test("20261229 migration rejects unknown stage or Job Card status and rolls back", async () => {
  const client = new pg.Client({ connectionString: testDatabaseUrl });
  await client.connect();
  try {
    await client.query("BEGIN");
    try {
      await client.query(`
        DO $checks$
        DECLARE constraint_row record;
        BEGIN
          FOR constraint_row IN
            SELECT conname FROM pg_constraint
            WHERE conrelid = 'service_ticket_workflows'::regclass AND contype = 'c'
          LOOP
            EXECUTE format('ALTER TABLE service_ticket_workflows DROP CONSTRAINT %I', constraint_row.conname);
          END LOOP;
        END
        $checks$;
      `);
      const ticket = await client.query<{ id: number }>(
        "insert into tickets (subject, status, priority, type, channel) values ('fixture unknown stage', 'open', 'normal', 'task', 'web') returning id",
      );
      await client.query(
        "insert into service_ticket_workflows (ticket_id, service_type, source, stage) values ($1, 'repair', 'ticket_conversion', 'unknown_stage')",
        [ticket.rows[0].id],
      );
      await assert.rejects(
        client.query(migrationSql),
        /Unsupported Ticket workflow stage/,
      );
    } finally {
      await client.query("ROLLBACK");
    }

    await client.query("BEGIN");
    try {
      await client.query(`
        DO $checks$
        DECLARE constraint_row record;
        BEGIN
          FOR constraint_row IN
            SELECT conname FROM pg_constraint
            WHERE conrelid = 'service_job_cards'::regclass AND contype = 'c'
          LOOP
            EXECUTE format('ALTER TABLE service_job_cards DROP CONSTRAINT %I', constraint_row.conname);
          END LOOP;
        END
        $checks$;
      `);
      const ticket = await client.query<{ id: number }>(
        "insert into tickets (subject, status, priority, type, channel) values ('fixture unknown card status', 'open', 'normal', 'task', 'web') returning id",
      );
      await client.query(
        "insert into service_ticket_workflows (ticket_id, service_type, source, stage) values ($1, 'repair', 'ticket_conversion', 'triage')",
        [ticket.rows[0].id],
      );
      await client.query(
        "insert into service_job_cards (ticket_id, card_number, status) values ($1, 1, 'unknown_visit_status')",
        [ticket.rows[0].id],
      );
      await assert.rejects(
        client.query(migrationSql),
        /Unsupported Job Card status/,
      );
    } finally {
      await client.query("ROLLBACK");
    }
  } finally {
    await client.end();
  }
});
