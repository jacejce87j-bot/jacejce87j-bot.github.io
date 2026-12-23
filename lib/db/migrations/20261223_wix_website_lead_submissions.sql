BEGIN;

CREATE TABLE IF NOT EXISTS public.wix_website_lead_submissions (
  id SERIAL PRIMARY KEY,
  provider VARCHAR(40) NOT NULL DEFAULT 'wix',
  submission_id VARCHAR(255) NOT NULL,
  lead_id INTEGER REFERENCES public.sales_leads(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT wix_website_lead_submissions_provider_submission_unique
    UNIQUE (provider, submission_id)
);

CREATE INDEX IF NOT EXISTS wix_website_lead_submissions_lead_idx
  ON public.wix_website_lead_submissions (lead_id);

COMMIT;
