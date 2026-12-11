CREATE TABLE IF NOT EXISTS sales_mail_templates (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_text TEXT NOT NULL,
  created_by_user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT sales_mail_template_name_unique UNIQUE (name)
);

CREATE INDEX IF NOT EXISTS sales_mail_templates_active_idx
  ON sales_mail_templates (is_archived, name);

CREATE TABLE IF NOT EXISTS sales_mail_messages (
  id SERIAL PRIMARY KEY,
  external_id TEXT,
  thread_id TEXT,
  in_reply_to TEXT,
  folder TEXT NOT NULL,
  direction TEXT NOT NULL,
  from_address TEXT NOT NULL,
  to_addresses JSONB NOT NULL DEFAULT '[]'::jsonb,
  cc_addresses JSONB NOT NULL DEFAULT '[]'::jsonb,
  bcc_addresses JSONB NOT NULL DEFAULT '[]'::jsonb,
  subject TEXT NOT NULL DEFAULT '(No subject)',
  text_body TEXT NOT NULL DEFAULT '',
  html_body TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  deal_id INTEGER REFERENCES sales_deals(id) ON DELETE SET NULL,
  lead_id INTEGER REFERENCES sales_leads(id) ON DELETE SET NULL,
  organization_id INTEGER REFERENCES organizations(id) ON DELETE SET NULL,
  created_by_user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  sent_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT sales_mail_folder_valid CHECK (folder IN ('inbox','sent','draft')),
  CONSTRAINT sales_mail_direction_valid CHECK (direction IN ('inbound','outbound'))
);

CREATE UNIQUE INDEX IF NOT EXISTS sales_mail_external_id_idx
  ON sales_mail_messages (external_id);
CREATE INDEX IF NOT EXISTS sales_mail_folder_received_idx
  ON sales_mail_messages (folder, received_at);
CREATE INDEX IF NOT EXISTS sales_mail_folder_sent_idx
  ON sales_mail_messages (folder, sent_at);
CREATE INDEX IF NOT EXISTS sales_mail_deal_idx
  ON sales_mail_messages (deal_id);
CREATE INDEX IF NOT EXISTS sales_mail_lead_idx
  ON sales_mail_messages (lead_id);
