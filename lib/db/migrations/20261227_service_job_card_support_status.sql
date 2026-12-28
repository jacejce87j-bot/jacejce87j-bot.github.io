ALTER TABLE service_job_cards
  ADD COLUMN IF NOT EXISTS support_status TEXT,
  ADD COLUMN IF NOT EXISTS support_status_reason TEXT;

UPDATE service_job_cards AS job_card
SET support_status = CASE
  WHEN workflow.stage = 'closed' THEN 'closed'
  WHEN job_card.status = 'solved' THEN 'solved'
  WHEN job_card.status IN ('awaiting_scheduling', 'failed') THEN 'open'
  ELSE 'pending'
END
FROM service_ticket_workflows AS workflow
WHERE workflow.ticket_id = job_card.ticket_id
  AND job_card.support_status IS NULL;

ALTER TABLE service_job_cards
  ALTER COLUMN support_status SET DEFAULT 'open',
  ALTER COLUMN support_status SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'service_job_cards_support_status_check'
  ) THEN
    ALTER TABLE service_job_cards
      ADD CONSTRAINT service_job_cards_support_status_check
      CHECK (support_status IN ('open', 'pending', 'on_hold', 'solved', 'closed'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'service_job_cards_support_status_reason_check'
  ) THEN
    ALTER TABLE service_job_cards
      ADD CONSTRAINT service_job_cards_support_status_reason_check
      CHECK (
        (support_status = 'on_hold' AND NULLIF(BTRIM(support_status_reason), '') IS NOT NULL)
        OR (support_status <> 'on_hold' AND support_status_reason IS NULL)
      );
  END IF;
END
$$;
