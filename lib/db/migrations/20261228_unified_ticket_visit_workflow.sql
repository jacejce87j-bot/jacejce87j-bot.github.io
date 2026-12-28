ALTER TABLE service_ticket_workflows
  ADD COLUMN IF NOT EXISTS work_type TEXT,
  ADD COLUMN IF NOT EXISTS work_scope TEXT,
  ADD COLUMN IF NOT EXISTS conversion_reason TEXT,
  ADD COLUMN IF NOT EXISTS software_preparation_status TEXT NOT NULL DEFAULT 'not_required',
  ADD COLUMN IF NOT EXISTS software_preparation_notes TEXT,
  ADD COLUMN IF NOT EXISTS software_verification_required BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS software_verification_reason TEXT,
  ADD COLUMN IF NOT EXISTS software_verified_by_user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS software_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS software_exception_reason TEXT,
  ADD COLUMN IF NOT EXISTS software_exception_owner_user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS software_exception_due_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS software_exception_approved_by_user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS software_exception_approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS software_risk_acceptance_reason TEXT,
  ADD COLUMN IF NOT EXISTS software_risk_accepted_by_user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS software_risk_accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS accounts_status TEXT,
  ADD COLUMN IF NOT EXISTS accounts_reason TEXT,
  ADD COLUMN IF NOT EXISTS accounts_checklist JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS accounts_updated_by_user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE service_ticket_workflows
  DROP CONSTRAINT IF EXISTS service_ticket_workflows_stage_check,
  DROP CONSTRAINT IF EXISTS service_ticket_workflows_software_status_check,
  DROP CONSTRAINT IF EXISTS service_ticket_workflows_source_check;
ALTER TABLE service_ticket_workflows
  ADD CONSTRAINT service_ticket_workflows_source_check
  CHECK (source IN ('service', 'ticket_assignment', 'ticket_conversion'));
ALTER TABLE service_job_cards
  DROP CONSTRAINT IF EXISTS service_job_cards_status_check,
  DROP CONSTRAINT IF EXISTS service_job_cards_support_status_check,
  DROP CONSTRAINT IF EXISTS service_job_cards_support_status_reason_check,
  DROP COLUMN IF EXISTS support_status,
  DROP COLUMN IF EXISTS support_status_reason;

UPDATE service_ticket_workflows AS workflow
SET
  work_type = COALESCE(workflow.work_type, 'field_visit'),
  stage = CASE
    WHEN workflow.stage = 'closed' THEN 'closed'
    WHEN workflow.stage = 'ready_to_close' THEN 'accounts'
    WHEN EXISTS (
      SELECT 1 FROM service_job_cards card
      WHERE card.ticket_id = workflow.ticket_id AND card.status = 'in_progress'
    ) THEN 'in_hardware'
    WHEN workflow.stage = 'in_software' THEN 'software_verification'
    WHEN EXISTS (
      SELECT 1 FROM service_job_cards card
      WHERE card.ticket_id = workflow.ticket_id AND card.status IN ('completed', 'signed_off', 'solved')
    ) THEN 'hardware_complete'
    WHEN EXISTS (
      SELECT 1 FROM service_job_cards card
      WHERE card.ticket_id = workflow.ticket_id
        AND card.status = 'assigned'
        AND card.scheduled_at IS NOT NULL
        AND card.field_agent_id IS NOT NULL
    ) THEN 'scheduled'
    WHEN EXISTS (
      SELECT 1 FROM service_job_cards card
      WHERE card.ticket_id = workflow.ticket_id
    ) THEN 'awaiting_scheduling'
    WHEN workflow.stage = 'in_hardware' THEN 'awaiting_scheduling'
    WHEN workflow.source = 'ticket_assignment' THEN 'awaiting_scheduling'
    WHEN workflow.stage IN (
      'intake', 'triage', 'awaiting_scheduling', 'hardware_complete',
      'software_verification', 'software_verification_pending', 'client_signoff', 'accounts'
    ) THEN workflow.stage
    ELSE 'triage'
  END,
  software_status = CASE
    WHEN workflow.software_status IN ('not_required', 'pending', 'verified', 'post_visit_pending', 'risk_accepted', 'failed')
      THEN workflow.software_status
    WHEN workflow.software_status = 'done' THEN 'verified'
    WHEN workflow.software_status = 'issue' THEN 'failed'
    ELSE 'pending'
  END,
  accounts_status = CASE
    WHEN workflow.stage = 'ready_to_close' THEN 'pending'
    ELSE workflow.accounts_status
  END;

UPDATE service_job_cards
SET status = CASE
  WHEN status = 'awaiting_scheduling' AND scheduled_at IS NOT NULL AND field_agent_id IS NOT NULL THEN 'scheduled'
  WHEN status IN ('awaiting_scheduling', 'scheduled')
    AND (scheduled_at IS NULL OR field_agent_id IS NULL) THEN 'cancelled'
  WHEN status IN (
    'awaiting_scheduling', 'scheduled', 'in_hardware', 'hardware_complete',
    'client_signed_off', 'visit_failed', 'follow_up_required', 'cancelled'
  ) THEN status
  WHEN status = 'assigned' AND scheduled_at IS NOT NULL AND field_agent_id IS NOT NULL THEN 'scheduled'
  WHEN status = 'assigned' THEN 'cancelled'
  WHEN status = 'in_progress' THEN 'in_hardware'
  WHEN status = 'completed' THEN 'hardware_complete'
  WHEN status IN ('signed_off', 'solved') THEN 'client_signed_off'
  WHEN status = 'failed' THEN 'visit_failed'
  ELSE 'awaiting_scheduling'
END;

ALTER TABLE service_ticket_workflows ALTER COLUMN stage DROP DEFAULT;
ALTER TABLE service_job_cards ALTER COLUMN status DROP DEFAULT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_ticket_workflows_stage_unified_check') THEN
    ALTER TABLE service_ticket_workflows
      ADD CONSTRAINT service_ticket_workflows_stage_unified_check
      CHECK (stage IN (
        'intake', 'triage', 'awaiting_scheduling', 'scheduled', 'in_hardware',
        'hardware_complete', 'software_verification', 'software_verification_pending',
        'client_signoff', 'accounts', 'closed'
      ));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_ticket_workflows_work_type_check') THEN
    ALTER TABLE service_ticket_workflows
      ADD CONSTRAINT service_ticket_workflows_work_type_check
      CHECK (work_type IS NULL OR work_type IN ('remote', 'software_only', 'field_visit'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_ticket_workflows_software_status_check') THEN
    ALTER TABLE service_ticket_workflows
      ADD CONSTRAINT service_ticket_workflows_software_status_check
      CHECK (software_status IN ('not_required', 'pending', 'verified', 'post_visit_pending', 'risk_accepted', 'failed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_ticket_workflows_software_preparation_status_check') THEN
    ALTER TABLE service_ticket_workflows
      ADD CONSTRAINT service_ticket_workflows_software_preparation_status_check
      CHECK (software_preparation_status IN ('not_required', 'pending', 'prepared'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_ticket_workflows_accounts_status_check') THEN
    ALTER TABLE service_ticket_workflows
      ADD CONSTRAINT service_ticket_workflows_accounts_status_check
      CHECK (accounts_status IS NULL OR accounts_status IN ('not_required', 'pending', 'cleared', 'no_charge', 'waived'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_job_cards_visit_status_check') THEN
    ALTER TABLE service_job_cards
      ADD CONSTRAINT service_job_cards_visit_status_check
      CHECK (status IN (
        'awaiting_scheduling', 'scheduled', 'in_hardware', 'hardware_complete',
        'client_signed_off', 'visit_failed', 'follow_up_required', 'cancelled'
      ));
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS service_ticket_workflows_accounts_idx
  ON service_ticket_workflows (accounts_status, updated_at);
