BEGIN;

CREATE TABLE IF NOT EXISTS public.sales_pipelines (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT false,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  created_by_user_id VARCHAR REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS sales_pipelines_single_default_idx
  ON public.sales_pipelines(is_default)
  WHERE is_default = true AND is_archived = false;
CREATE INDEX IF NOT EXISTS sales_pipelines_active_idx
  ON public.sales_pipelines(is_archived, is_default);

CREATE TABLE IF NOT EXISTS public.sales_pipeline_stages (
  id SERIAL PRIMARY KEY,
  pipeline_id INTEGER NOT NULL REFERENCES public.sales_pipelines(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  stage_key TEXT NOT NULL,
  stage_kind TEXT NOT NULL DEFAULT 'active' CHECK (stage_kind IN ('active','won','lost')),
  position INTEGER NOT NULL CHECK (position >= 0),
  probability INTEGER NOT NULL DEFAULT 0 CHECK (probability BETWEEN 0 AND 100),
  rotting_days INTEGER CHECK (rotting_days IS NULL OR rotting_days > 0),
  is_archived BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (pipeline_id, stage_key),
  UNIQUE (pipeline_id, position)
);
CREATE INDEX IF NOT EXISTS sales_pipeline_stages_pipeline_idx
  ON public.sales_pipeline_stages(pipeline_id, is_archived, position);

INSERT INTO public.sales_pipelines (name, is_default)
SELECT 'Sales Pipeline', true
WHERE NOT EXISTS (
  SELECT 1 FROM public.sales_pipelines WHERE is_default = true AND is_archived = false
);

INSERT INTO public.sales_pipeline_stages
  (pipeline_id, name, stage_key, stage_kind, position, probability)
SELECT p.id, stage.name, stage.stage_key, stage.stage_kind, stage.position, stage.probability
FROM public.sales_pipelines p
CROSS JOIN (VALUES
  ('New', 'new', 'active', 0, 10),
  ('Contacted', 'contacted', 'active', 1, 25),
  ('Quoted', 'quoted', 'active', 2, 50),
  ('Negotiation', 'negotiation', 'active', 3, 75),
  ('Won', 'won', 'won', 4, 100),
  ('Lost', 'lost', 'lost', 5, 0)
) AS stage(name, stage_key, stage_kind, position, probability)
WHERE p.is_default = true AND p.is_archived = false
  AND NOT EXISTS (
    SELECT 1 FROM public.sales_pipeline_stages s
    WHERE s.pipeline_id = p.id AND s.stage_key = stage.stage_key
  );

ALTER TABLE public.sales_deals
  ADD COLUMN IF NOT EXISTS pipeline_id INTEGER,
  ADD COLUMN IF NOT EXISTS pipeline_stage_id INTEGER;

UPDATE public.sales_deals d
SET pipeline_id = p.id,
    pipeline_stage_id = s.id
FROM public.sales_pipelines p,
     public.sales_pipeline_stages s
WHERE p.is_default = true
  AND p.is_archived = false
  AND s.pipeline_id = p.id
  AND s.stage_key = d.stage
  AND (d.pipeline_id IS NULL OR d.pipeline_stage_id IS NULL);

ALTER TABLE public.sales_deals
  ALTER COLUMN pipeline_id SET NOT NULL,
  ALTER COLUMN pipeline_stage_id SET NOT NULL,
  ADD CONSTRAINT sales_deals_pipeline_fk
    FOREIGN KEY (pipeline_id) REFERENCES public.sales_pipelines(id) ON DELETE RESTRICT,
  ADD CONSTRAINT sales_deals_pipeline_stage_fk
    FOREIGN KEY (pipeline_stage_id) REFERENCES public.sales_pipeline_stages(id) ON DELETE RESTRICT;

ALTER TABLE public.sales_deals
  DROP CONSTRAINT IF EXISTS sales_deals_stage_valid,
  DROP CONSTRAINT IF EXISTS sales_deals_stage_check;
CREATE INDEX IF NOT EXISTS sales_deals_pipeline_stage_idx
  ON public.sales_deals(pipeline_id, pipeline_stage_id, is_archived);

ALTER TABLE public.sales_deal_stage_history
  ADD COLUMN IF NOT EXISTS from_pipeline_stage_id INTEGER,
  ADD COLUMN IF NOT EXISTS to_pipeline_stage_id INTEGER;

UPDATE public.sales_deal_stage_history h
SET from_pipeline_stage_id = (
      SELECT s.id FROM public.sales_pipeline_stages s
      JOIN public.sales_deals d ON d.id = h.deal_id
      WHERE s.pipeline_id = d.pipeline_id AND s.stage_key = h.from_stage
    ),
    to_pipeline_stage_id = (
      SELECT s.id FROM public.sales_pipeline_stages s
      JOIN public.sales_deals d ON d.id = h.deal_id
      WHERE s.pipeline_id = d.pipeline_id AND s.stage_key = h.to_stage
    );

ALTER TABLE public.sales_deal_stage_history
  ADD CONSTRAINT sales_history_from_stage_fk
    FOREIGN KEY (from_pipeline_stage_id) REFERENCES public.sales_pipeline_stages(id) ON DELETE SET NULL,
  ADD CONSTRAINT sales_history_to_stage_fk
    FOREIGN KEY (to_pipeline_stage_id) REFERENCES public.sales_pipeline_stages(id) ON DELETE SET NULL,
  DROP CONSTRAINT IF EXISTS sales_stage_history_to_stage_valid,
  DROP CONSTRAINT IF EXISTS sales_deal_stage_history_to_stage_check;

CREATE TABLE IF NOT EXISTS public.sales_leads (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  company TEXT,
  source TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','qualified','disqualified','converted')),
  owner_agent_id INTEGER NOT NULL REFERENCES public.agents(id) ON DELETE RESTRICT,
  organization_id INTEGER REFERENCES public.organizations(id) ON DELETE SET NULL,
  contact_id INTEGER REFERENCES public.contacts(id) ON DELETE SET NULL,
  converted_deal_id INTEGER REFERENCES public.sales_deals(id) ON DELETE SET NULL,
  created_by_user_id VARCHAR REFERENCES public.users(id) ON DELETE SET NULL,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sales_leads_owner_status_idx
  ON public.sales_leads(owner_agent_id, status, is_archived);
CREATE INDEX IF NOT EXISTS sales_leads_company_idx
  ON public.sales_leads(company);

CREATE TABLE IF NOT EXISTS public.sales_lead_activities (
  id SERIAL PRIMARY KEY,
  lead_id INTEGER NOT NULL REFERENCES public.sales_leads(id) ON DELETE RESTRICT,
  activity_type TEXT NOT NULL CHECK (activity_type IN ('call','meeting','email','whatsapp','site_visit','follow_up','quote_sent')),
  subject TEXT,
  notes TEXT,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by_user_id VARCHAR REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sales_lead_activities_lead_idx
  ON public.sales_lead_activities(lead_id, occurred_at);

CREATE TABLE IF NOT EXISTS public.sales_custom_fields (
  id SERIAL PRIMARY KEY,
  entity_type TEXT NOT NULL DEFAULT 'deal' CHECK (entity_type IN ('deal','lead')),
  name TEXT NOT NULL,
  field_key TEXT NOT NULL,
  field_type TEXT NOT NULL DEFAULT 'text' CHECK (field_type IN ('text','number','date','single_select','multi_select')),
  options JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_required BOOLEAN NOT NULL DEFAULT false,
  position INTEGER NOT NULL DEFAULT 0,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  created_by_user_id VARCHAR REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (entity_type, field_key)
);
CREATE INDEX IF NOT EXISTS sales_custom_fields_entity_idx
  ON public.sales_custom_fields(entity_type, is_archived, position);

CREATE TABLE IF NOT EXISTS public.sales_deal_custom_field_values (
  id SERIAL PRIMARY KEY,
  deal_id INTEGER NOT NULL REFERENCES public.sales_deals(id) ON DELETE CASCADE,
  field_id INTEGER NOT NULL REFERENCES public.sales_custom_fields(id) ON DELETE RESTRICT,
  value JSONB,
  updated_by_user_id VARCHAR REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (deal_id, field_id)
);
CREATE INDEX IF NOT EXISTS sales_deal_custom_field_values_deal_idx
  ON public.sales_deal_custom_field_values(deal_id);

COMMIT;
