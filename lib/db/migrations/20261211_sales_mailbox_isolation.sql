BEGIN;

CREATE TABLE IF NOT EXISTS public.sales_mail_accounts (
  id SERIAL PRIMARY KEY,
  agent_id INTEGER NOT NULL REFERENCES public.agents(id) ON DELETE CASCADE,
  email_address TEXT NOT NULL,
  smtp_username TEXT NOT NULL,
  smtp_password_encrypted TEXT NOT NULL,
  imap_username TEXT NOT NULL,
  imap_password_encrypted TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT sales_mail_accounts_agent_unique UNIQUE (agent_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS sales_mail_accounts_email_normalized_idx
  ON public.sales_mail_accounts (lower(btrim(email_address)));

ALTER TABLE public.sales_mail_messages
  ADD COLUMN IF NOT EXISTS mailbox_agent_id INTEGER
    REFERENCES public.agents(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS sales_mail_owner_folder_received_idx
  ON public.sales_mail_messages (mailbox_agent_id, folder, received_at);
CREATE INDEX IF NOT EXISTS sales_mail_owner_folder_sent_idx
  ON public.sales_mail_messages (mailbox_agent_id, folder, sent_at);

COMMIT;
