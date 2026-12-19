ALTER TABLE agents
  ADD COLUMN IF NOT EXISTS department TEXT;

ALTER TABLE agents
  DROP CONSTRAINT IF EXISTS agents_department_check;

ALTER TABLE agents
  ADD CONSTRAINT agents_department_check
  CHECK (department IS NULL OR department IN (
    'technical_support',
    'software_support',
    'scheduling',
    'administrators'
  ));

ALTER TABLE tickets
  ADD COLUMN IF NOT EXISTS department TEXT;

ALTER TABLE tickets
  DROP CONSTRAINT IF EXISTS tickets_department_check;

ALTER TABLE tickets
  ADD CONSTRAINT tickets_department_check
  CHECK (department IS NULL OR department IN (
    'technical_support',
    'software_support',
    'scheduling',
    'administrators'
  ));

ALTER TABLE service_ticket_workflows
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'service';

ALTER TABLE service_ticket_workflows
  DROP CONSTRAINT IF EXISTS service_ticket_workflows_source_check;

ALTER TABLE service_ticket_workflows
  ADD CONSTRAINT service_ticket_workflows_source_check
  CHECK (source IN ('service', 'ticket_assignment'));

CREATE INDEX IF NOT EXISTS service_ticket_workflows_source_stage_idx
  ON service_ticket_workflows(source, stage, updated_at DESC);

ALTER TABLE service_job_cards
  DROP CONSTRAINT IF EXISTS service_job_cards_reg_or_fleet_required_check;

ALTER TABLE service_job_cards
  DROP CONSTRAINT IF EXISTS service_job_cards_scheduling_state_check;

ALTER TABLE service_job_cards
  ALTER COLUMN device_id DROP NOT NULL,
  ALTER COLUMN device_type DROP NOT NULL,
  ALTER COLUMN device_cell DROP NOT NULL,
  ALTER COLUMN make DROP NOT NULL,
  ALTER COLUMN model DROP NOT NULL,
  ALTER COLUMN colour DROP NOT NULL;

ALTER TABLE service_job_cards
  ADD CONSTRAINT service_job_cards_scheduling_state_check
  CHECK (
    (status = 'awaiting_scheduling' AND field_agent_id IS NULL AND scheduled_at IS NULL)
    OR
    (status <> 'awaiting_scheduling' AND field_agent_id IS NOT NULL)
  );
