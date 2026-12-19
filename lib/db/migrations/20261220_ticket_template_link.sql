ALTER TABLE tickets
  ADD COLUMN IF NOT EXISTS ticket_template_id INTEGER
  REFERENCES ticket_templates(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS tickets_ticket_template_id_idx
  ON tickets(ticket_template_id);
