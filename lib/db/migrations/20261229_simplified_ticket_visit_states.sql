DO $$
DECLARE
  unsupported_stages TEXT;
  unsupported_job_card_statuses TEXT;
BEGIN
  SELECT string_agg(DISTINCT stage, ', ' ORDER BY stage)
  INTO unsupported_stages
  FROM service_ticket_workflows
  WHERE stage NOT IN (
    'open', 'assigned', 'in_software',
    'intake', 'triage', 'awaiting_scheduling', 'scheduled', 'in_hardware',
    'hardware_complete', 'software_verification', 'software_verification_pending',
    'client_signoff', 'accounts', 'ready_to_close', 'closed',
    'visit_in_progress', 'follow_up_required'
  );
  IF unsupported_stages IS NOT NULL THEN
    RAISE EXCEPTION 'Unsupported Ticket workflow stage(s): %', unsupported_stages;
  END IF;

  SELECT string_agg(DISTINCT status, ', ' ORDER BY status)
  INTO unsupported_job_card_statuses
  FROM service_job_cards
  WHERE status NOT IN (
    'awaiting_scheduling', 'assigned', 'scheduled', 'in_progress', 'in_hardware',
    'hardware_complete', 'client_signed_off', 'completed', 'signed_off', 'solved',
    'visit_failed', 'follow_up_required', 'failed', 'cancelled'
  );
  IF unsupported_job_card_statuses IS NOT NULL THEN
    RAISE EXCEPTION 'Unsupported Job Card status(es): %', unsupported_job_card_statuses;
  END IF;
END
$$;

ALTER TABLE service_ticket_workflows
  DROP CONSTRAINT IF EXISTS service_ticket_workflows_stage_check,
  DROP CONSTRAINT IF EXISTS service_ticket_workflows_stage_unified_check,
  DROP CONSTRAINT IF EXISTS service_ticket_workflows_stage_simplified_check;

ALTER TABLE service_job_cards
  ADD COLUMN IF NOT EXISTS hardware_completed_at TIMESTAMPTZ,
  DROP CONSTRAINT IF EXISTS service_job_cards_status_check,
  DROP CONSTRAINT IF EXISTS service_job_cards_visit_status_check,
  DROP CONSTRAINT IF EXISTS service_job_cards_status_simplified_check;

UPDATE service_job_cards AS card
SET hardware_completed_at = COALESCE(
  card.hardware_completed_at,
  CASE
    WHEN card.status = 'hardware_complete'
      THEN COALESCE(
        card.completed_at,
        (SELECT max(signature.signed_at)
         FROM service_job_card_signatures AS signature
         WHERE signature.job_card_id = card.id)
      )
    WHEN card.status IN ('client_signed_off', 'completed', 'signed_off', 'solved')
      THEN card.completed_at
    ELSE NULL
  END
)
WHERE card.status IN ('hardware_complete', 'client_signed_off', 'completed', 'signed_off', 'solved')
  AND card.hardware_completed_at IS NULL;

INSERT INTO service_job_card_events (
  job_card_id,
  event_type,
  from_status,
  to_status,
  description,
  actor_user_id,
  created_at
)
SELECT
  card.id,
  'hardware_completed',
  'in_progress',
  'in_progress',
  'Legacy hardware completion was preserved as visit evidence during the simplified workflow migration.',
  NULL,
  COALESCE(card.hardware_completed_at, card.completed_at, card.updated_at, card.created_at)
FROM service_job_cards AS card
WHERE card.hardware_completed_at IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM service_job_card_events AS event
    WHERE event.job_card_id = card.id AND event.event_type = 'hardware_completed'
  );

INSERT INTO service_job_card_events (
  job_card_id,
  event_type,
  from_status,
  to_status,
  description,
  actor_user_id,
  created_at
)
SELECT
  card.id,
  'client_signed_off',
  'in_progress',
  'completed',
  'Legacy client sign-off was preserved as visit completion evidence during the simplified workflow migration.',
  NULL,
  COALESCE(signature.signed_at, card.completed_at, card.updated_at, card.created_at)
FROM service_job_cards AS card
JOIN LATERAL (
  SELECT max(signed_at) AS signed_at
  FROM service_job_card_signatures
  WHERE job_card_id = card.id
) AS signature ON signature.signed_at IS NOT NULL
WHERE NOT EXISTS (
  SELECT 1
  FROM service_job_card_events AS event
  WHERE event.job_card_id = card.id AND event.event_type = 'client_signed_off'
);

INSERT INTO service_job_card_events (
  job_card_id,
  event_type,
  from_status,
  to_status,
  description,
  actor_user_id,
  created_at
)
SELECT
  card.id,
  'workflow_migration_cancelled_unscheduled',
  card.status,
  'cancelled',
  'Legacy Job Card had no confirmed visit schedule when visit states were simplified; card details were retained.',
  NULL,
  COALESCE(card.updated_at, card.created_at)
FROM service_job_cards AS card
WHERE card.status IN ('awaiting_scheduling', 'assigned', 'scheduled')
  AND (card.scheduled_at IS NULL OR card.field_agent_id IS NULL)
  AND NOT EXISTS (
    SELECT 1
    FROM service_job_card_events AS event
    WHERE event.job_card_id = card.id
      AND event.event_type = 'workflow_migration_cancelled_unscheduled'
  );

UPDATE service_job_cards AS card
SET
  status = CASE
    WHEN card.status IN ('awaiting_scheduling', 'assigned', 'scheduled')
      AND card.scheduled_at IS NOT NULL
      AND card.field_agent_id IS NOT NULL THEN 'scheduled'
    WHEN card.status IN ('awaiting_scheduling', 'assigned', 'scheduled') THEN 'cancelled'
    WHEN card.status = 'in_hardware' THEN 'in_progress'
    WHEN card.status = 'hardware_complete'
      AND EXISTS (
        SELECT 1 FROM service_job_card_signatures signature
        WHERE signature.job_card_id = card.id
      ) THEN 'completed'
    WHEN card.status = 'hardware_complete' THEN 'in_progress'
    WHEN card.status IN ('client_signed_off', 'completed', 'signed_off', 'solved', 'in_progress')
      AND card.hardware_completed_at IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM service_job_card_signatures signature
        WHERE signature.job_card_id = card.id
      ) THEN 'completed'
    WHEN card.status IN ('client_signed_off', 'completed', 'signed_off', 'solved', 'in_progress') THEN 'in_progress'
    WHEN card.status IN ('visit_failed', 'follow_up_required', 'failed') THEN 'visit_failed'
    WHEN card.status = 'cancelled' THEN 'cancelled'
    ELSE card.status
  END,
  completed_at = CASE
    WHEN card.status IN ('hardware_complete', 'client_signed_off', 'signed_off', 'solved', 'completed', 'in_progress')
      AND card.hardware_completed_at IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM service_job_card_signatures signature
        WHERE signature.job_card_id = card.id
      ) THEN COALESCE(
        (
          SELECT max(signature.signed_at)
          FROM service_job_card_signatures signature
          WHERE signature.job_card_id = card.id
        ),
        card.completed_at,
        card.started_at,
        card.updated_at,
        card.created_at
      )
    WHEN card.status IN ('in_hardware', 'hardware_complete', 'in_progress', 'client_signed_off', 'signed_off', 'solved', 'completed', 'visit_failed', 'follow_up_required', 'failed') THEN NULL
    ELSE card.completed_at
  END,
  failed_at = CASE
    WHEN card.status IN ('visit_failed', 'follow_up_required', 'failed')
      THEN COALESCE(card.failed_at, card.updated_at, card.created_at)
    ELSE card.failed_at
  END,
  failure_reason = CASE
    WHEN card.status IN ('visit_failed', 'follow_up_required', 'failed')
      THEN COALESCE(
        NULLIF(card.failure_reason, ''),
        NULLIF(card.rework_reason, ''),
        'Legacy visit was marked failed before the simplified visit states.'
      )
    ELSE card.failure_reason
  END;

WITH latest_cards AS (
  SELECT DISTINCT ON (card.ticket_id)
    card.ticket_id,
    card.status
  FROM service_job_cards AS card
  ORDER BY card.ticket_id, card.card_number DESC
),
stage_mapping AS (
  SELECT
    workflow.ticket_id,
    CASE
      WHEN workflow.stage = 'closed' THEN 'closed'
      WHEN latest_card.status = 'in_progress' THEN 'visit_in_progress'
      WHEN latest_card.status = 'visit_failed' THEN 'follow_up_required'
      WHEN latest_card.status = 'scheduled' THEN 'scheduled'
      WHEN latest_card.status = 'completed'
        AND workflow.stage = 'accounts'
        AND NOT (
          (NOT workflow.software_verification_required
            AND workflow.software_status = 'not_required')
          OR workflow.software_status IN ('verified', 'risk_accepted')
        ) THEN 'accounts'
      WHEN latest_card.status = 'completed' AND (
        (NOT workflow.software_verification_required
          AND workflow.software_status = 'not_required')
        OR workflow.software_status IN ('verified', 'risk_accepted')
      ) AND (
        workflow.accounts_status IN ('not_required', 'cleared', 'no_charge', 'waived')
        AND (workflow.accounts_status NOT IN ('no_charge', 'waived')
          OR NULLIF(workflow.accounts_reason, '') IS NOT NULL)
        AND (workflow.accounts_status <> 'cleared'
          OR (
            COALESCE(workflow.accounts_checklist->>'stockReconciled', '') IN ('done', 'not_applicable')
            AND COALESCE(workflow.accounts_checklist->>'pricingPresent', '') IN ('done', 'not_applicable')
            AND COALESCE(workflow.accounts_checklist->>'recurringBillingHandled', '') IN ('done', 'not_applicable')
            AND COALESCE(workflow.accounts_checklist->>'invoiceIssuedOrScheduled', '') IN ('done', 'not_applicable')
          ))
      ) THEN 'ready_to_close'
      WHEN latest_card.status = 'completed' AND (
        (NOT workflow.software_verification_required
          AND workflow.software_status = 'not_required')
        OR workflow.software_status IN ('verified', 'risk_accepted')
      ) THEN 'accounts'
      WHEN latest_card.status = 'completed' THEN 'software_verification'
      WHEN workflow.stage IN ('open', 'assigned') THEN 'triage'
      WHEN workflow.stage = 'in_software' THEN 'software_verification'
      WHEN workflow.stage = 'intake' THEN 'triage'
      WHEN workflow.stage = 'in_hardware' THEN 'visit_in_progress'
      WHEN workflow.stage IN ('hardware_complete', 'client_signoff', 'software_verification_pending')
        THEN CASE
          WHEN (
            (NOT workflow.software_verification_required
              AND workflow.software_status = 'not_required')
            OR workflow.software_status IN ('verified', 'risk_accepted')
          ) THEN 'accounts'
          ELSE 'software_verification'
        END
      WHEN workflow.stage = 'ready_to_close' THEN CASE
        WHEN (
          (NOT workflow.software_verification_required
            AND workflow.software_status = 'not_required')
          OR workflow.software_status IN ('verified', 'risk_accepted')
        ) AND (
          workflow.accounts_status IN ('not_required', 'cleared', 'no_charge', 'waived')
          AND (workflow.accounts_status NOT IN ('no_charge', 'waived')
            OR NULLIF(workflow.accounts_reason, '') IS NOT NULL)
          AND (workflow.accounts_status <> 'cleared'
            OR (
              COALESCE(workflow.accounts_checklist->>'stockReconciled', '') IN ('done', 'not_applicable')
              AND COALESCE(workflow.accounts_checklist->>'pricingPresent', '') IN ('done', 'not_applicable')
              AND COALESCE(workflow.accounts_checklist->>'recurringBillingHandled', '') IN ('done', 'not_applicable')
              AND COALESCE(workflow.accounts_checklist->>'invoiceIssuedOrScheduled', '') IN ('done', 'not_applicable')
            ))
        ) THEN 'ready_to_close'
        WHEN (
          (NOT workflow.software_verification_required
            AND workflow.software_status = 'not_required')
          OR workflow.software_status IN ('verified', 'risk_accepted')
        ) THEN 'accounts'
        ELSE 'software_verification'
      END
      WHEN workflow.stage = 'accounts' THEN CASE
        WHEN (
          (NOT workflow.software_verification_required
            AND workflow.software_status = 'not_required')
          OR workflow.software_status IN ('verified', 'risk_accepted')
        ) AND (
          workflow.accounts_status IN ('not_required', 'cleared', 'no_charge', 'waived')
          AND (workflow.accounts_status NOT IN ('no_charge', 'waived')
            OR NULLIF(workflow.accounts_reason, '') IS NOT NULL)
          AND (workflow.accounts_status <> 'cleared'
            OR (
              COALESCE(workflow.accounts_checklist->>'stockReconciled', '') IN ('done', 'not_applicable')
              AND COALESCE(workflow.accounts_checklist->>'pricingPresent', '') IN ('done', 'not_applicable')
              AND COALESCE(workflow.accounts_checklist->>'recurringBillingHandled', '') IN ('done', 'not_applicable')
              AND COALESCE(workflow.accounts_checklist->>'invoiceIssuedOrScheduled', '') IN ('done', 'not_applicable')
            ))
        ) THEN 'ready_to_close'
        ELSE 'accounts'
      END
      WHEN workflow.stage IN (
        'triage', 'awaiting_scheduling', 'scheduled', 'visit_in_progress',
        'software_verification', 'follow_up_required', 'accounts', 'ready_to_close'
      ) THEN workflow.stage
      ELSE workflow.stage
    END AS stage
  FROM service_ticket_workflows AS workflow
  LEFT JOIN latest_cards AS latest_card ON latest_card.ticket_id = workflow.ticket_id
)
UPDATE service_ticket_workflows AS workflow
SET stage = stage_mapping.stage
FROM stage_mapping
WHERE stage_mapping.ticket_id = workflow.ticket_id;

UPDATE service_ticket_workflows AS workflow
SET stage = CASE
  WHEN workflow.stage = 'scheduled'
    AND NOT EXISTS (
      SELECT 1 FROM service_job_cards card
      WHERE card.ticket_id = workflow.ticket_id AND card.status = 'scheduled'
    ) THEN 'awaiting_scheduling'
  ELSE workflow.stage
END;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'service_ticket_workflows_stage_simplified_check'
  ) THEN
    ALTER TABLE service_ticket_workflows
      ADD CONSTRAINT service_ticket_workflows_stage_simplified_check
      CHECK (stage IN (
        'triage', 'awaiting_scheduling', 'scheduled', 'visit_in_progress',
        'software_verification', 'follow_up_required', 'accounts', 'ready_to_close', 'closed'
      ));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'service_job_cards_status_simplified_check'
  ) THEN
    ALTER TABLE service_job_cards
      ADD CONSTRAINT service_job_cards_status_simplified_check
      CHECK (status IN ('scheduled', 'in_progress', 'completed', 'visit_failed', 'cancelled'));
  END IF;
END
$$;

UPDATE tickets AS ticket
SET
  status = CASE WHEN workflow.stage = 'closed' THEN 'closed' ELSE 'open' END,
  resolved_at = CASE
    WHEN workflow.stage = 'closed' THEN COALESCE(ticket.resolved_at, workflow.updated_at)
    ELSE NULL
  END
FROM service_ticket_workflows AS workflow
WHERE workflow.ticket_id = ticket.id;
