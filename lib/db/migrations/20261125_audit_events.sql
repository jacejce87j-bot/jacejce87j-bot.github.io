ALTER TABLE users ALTER COLUMN role SET DEFAULT 'end_user';

CREATE TABLE IF NOT EXISTS audit_events (
  id BIGSERIAL PRIMARY KEY,
  request_id TEXT,
  actor_type TEXT NOT NULL,
  actor_user_id TEXT,
  actor_email TEXT,
  actor_role TEXT,
  event_type TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  subject_email TEXT,
  route TEXT NOT NULL,
  http_method TEXT NOT NULL,
  status_code INTEGER,
  succeeded BOOLEAN,
  changed_fields TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS audit_events_created_at_idx
  ON audit_events (created_at);
CREATE INDEX IF NOT EXISTS audit_events_actor_created_at_idx
  ON audit_events (actor_user_id, created_at);
CREATE INDEX IF NOT EXISTS audit_events_resource_idx
  ON audit_events (resource_type, resource_id);
CREATE INDEX IF NOT EXISTS audit_events_request_id_idx
  ON audit_events (request_id);

CREATE OR REPLACE FUNCTION prevent_audit_events_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only';
END;
$$;

DROP TRIGGER IF EXISTS audit_events_append_only ON audit_events;
CREATE TRIGGER audit_events_append_only
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_events_mutation();

DROP TRIGGER IF EXISTS audit_events_truncate_append_only ON audit_events;
CREATE TRIGGER audit_events_truncate_append_only
  BEFORE TRUNCATE ON audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_audit_events_mutation();

WITH demoted_user AS (
  UPDATE users
  SET role = 'end_user',
      must_change_password = TRUE,
      updated_at = NOW()
  WHERE lower(email) = 'crawlerrobo@gmail.com'
    AND role <> 'end_user'
  RETURNING id, email
)
INSERT INTO audit_events (
  request_id,
  actor_type,
  actor_role,
  event_type,
  action,
  resource_type,
  resource_id,
  subject_email,
  route,
  http_method,
  status_code,
  succeeded,
  changed_fields
)
SELECT
  'migration-20261125-audit-events',
  'system',
  'system',
  audit.event_type,
  'account_role_demoted',
  'users',
  demoted_user.id,
  demoted_user.email,
  'system://migration/20261125_audit_events',
  'MIGRATION',
  audit.status_code,
  audit.succeeded,
  ARRAY['role', 'mustChangePassword']::TEXT[]
FROM demoted_user
CROSS JOIN (
  VALUES
    ('request_started', NULL::INTEGER, NULL::BOOLEAN),
    ('request_completed', 200, TRUE)
) AS audit(event_type, status_code, succeeded);
