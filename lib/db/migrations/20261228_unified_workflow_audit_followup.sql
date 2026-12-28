INSERT INTO service_job_card_events (
  job_card_id,
  event_type,
  from_status,
  to_status,
  description,
  actor_user_id
)
SELECT
  card.id,
  'workflow_migration_cancelled_unscheduled',
  COALESCE(previous_event.to_status, 'assigned'),
  'cancelled',
  CASE
    WHEN card.field_agent_id IS NULL THEN
      'Legacy unscheduled Job Card was cancelled during the unified workflow migration because no scheduled visit existed. Existing card details were retained.'
    ELSE
      'Legacy unscheduled Job Card was cancelled during the unified workflow migration because no scheduled visit existed. Existing Technician assignment and card details were retained.'
  END,
  NULL
FROM service_job_cards AS card
LEFT JOIN LATERAL (
  SELECT event.to_status
  FROM service_job_card_events AS event
  WHERE event.job_card_id = card.id
    AND event.event_type <> 'workflow_migration_cancelled_unscheduled'
  ORDER BY event.created_at DESC, event.id DESC
  LIMIT 1
) AS previous_event ON TRUE
WHERE card.status = 'cancelled'
  AND card.scheduled_at IS NULL
  AND card.started_at IS NULL
  AND card.completed_at IS NULL
  AND card.failed_at IS NULL
  AND NOT EXISTS (
    SELECT 1
    FROM service_job_card_events AS cancellation_event
    WHERE cancellation_event.job_card_id = card.id
      AND cancellation_event.event_type IN (
        'visit_cancelled',
        'workflow_migration_cancelled_unscheduled'
      )
  );
