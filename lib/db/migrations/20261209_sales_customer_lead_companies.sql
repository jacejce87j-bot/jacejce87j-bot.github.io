BEGIN;

CREATE TABLE IF NOT EXISTS public.sales_customer_lead_companies (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  converted_organization_id INTEGER REFERENCES public.organizations(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS sales_customer_lead_companies_name_normalized_idx
  ON public.sales_customer_lead_companies (lower(btrim(name)));
CREATE INDEX IF NOT EXISTS sales_customer_lead_companies_converted_org_idx
  ON public.sales_customer_lead_companies (converted_organization_id);

INSERT INTO public.sales_customer_lead_companies (name)
SELECT DISTINCT ON (lower(btrim(company))) btrim(company)
FROM public.sales_leads
WHERE organization_id IS NULL
  AND company IS NOT NULL
  AND btrim(company) <> ''
ORDER BY lower(btrim(company)), btrim(company)
ON CONFLICT DO NOTHING;

ALTER TABLE public.sales_leads
  ADD COLUMN IF NOT EXISTS customer_lead_company_id INTEGER;

UPDATE public.sales_leads lead
SET customer_lead_company_id = company.id
FROM public.sales_customer_lead_companies company
WHERE lead.customer_lead_company_id IS NULL
  AND lead.organization_id IS NULL
  AND lead.company IS NOT NULL
  AND btrim(lead.company) <> ''
  AND lower(btrim(lead.company)) = lower(btrim(company.name));

ALTER TABLE public.sales_deals
  ALTER COLUMN organization_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS customer_lead_company_id INTEGER;

ALTER TABLE public.sales_activities
  ALTER COLUMN organization_id DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'sales_leads_customer_lead_company_fk'
      AND conrelid = 'public.sales_leads'::regclass
  ) THEN
    ALTER TABLE public.sales_leads
      ADD CONSTRAINT sales_leads_customer_lead_company_fk
      FOREIGN KEY (customer_lead_company_id)
      REFERENCES public.sales_customer_lead_companies(id)
      ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'sales_deals_customer_lead_company_fk'
      AND conrelid = 'public.sales_deals'::regclass
  ) THEN
    ALTER TABLE public.sales_deals
      ADD CONSTRAINT sales_deals_customer_lead_company_fk
      FOREIGN KEY (customer_lead_company_id)
      REFERENCES public.sales_customer_lead_companies(id)
      ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'sales_deals_single_company_source'
      AND conrelid = 'public.sales_deals'::regclass
  ) THEN
    ALTER TABLE public.sales_deals
      ADD CONSTRAINT sales_deals_single_company_source
      CHECK ((organization_id IS NULL) <> (customer_lead_company_id IS NULL));
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS sales_leads_customer_lead_company_idx
  ON public.sales_leads (customer_lead_company_id);
CREATE INDEX IF NOT EXISTS sales_deals_customer_lead_company_idx
  ON public.sales_deals (customer_lead_company_id);

COMMIT;
