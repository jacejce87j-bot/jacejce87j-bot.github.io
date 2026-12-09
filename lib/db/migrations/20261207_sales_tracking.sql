BEGIN;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS archived_by_user_id VARCHAR REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE public.agents
  ADD COLUMN IF NOT EXISTS is_salesperson BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS archived_by_user_id VARCHAR REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS archived_by_user_id VARCHAR REFERENCES public.users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.sales_deals (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  contact_id INTEGER REFERENCES public.contacts(id) ON DELETE SET NULL,
  owner_agent_id INTEGER NOT NULL REFERENCES public.agents(id) ON DELETE RESTRICT,
  created_by_user_id VARCHAR REFERENCES public.users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  value NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (value >= 0),
  currency TEXT NOT NULL DEFAULT 'ZAR',
  stage TEXT NOT NULL DEFAULT 'new' CHECK (stage IN ('new','contacted','quoted','negotiation','won','lost')),
  expected_close_date DATE,
  won_at TIMESTAMPTZ,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  archived_at TIMESTAMPTZ,
  archived_by_user_id VARCHAR REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sales_activities (
  id SERIAL PRIMARY KEY,
  deal_id INTEGER REFERENCES public.sales_deals(id) ON DELETE SET NULL,
  organization_id INTEGER NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  salesperson_agent_id INTEGER NOT NULL REFERENCES public.agents(id) ON DELETE RESTRICT,
  created_by_user_id VARCHAR REFERENCES public.users(id) ON DELETE SET NULL,
  activity_type TEXT NOT NULL CHECK (activity_type IN ('call','meeting','email','whatsapp','site_visit','follow_up','quote_sent')),
  subject TEXT,
  notes TEXT,
  duration_minutes INTEGER NOT NULL DEFAULT 0 CHECK (duration_minutes >= 0),
  outcome TEXT,
  next_step TEXT,
  next_step_due_at TIMESTAMPTZ,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (next_step IS NULL AND next_step_due_at IS NULL)
    OR (next_step IS NOT NULL AND next_step_due_at IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.sales_goals (
  id SERIAL PRIMARY KEY,
  agent_id INTEGER NOT NULL REFERENCES public.agents(id) ON DELETE RESTRICT,
  created_by_user_id VARCHAR REFERENCES public.users(id) ON DELETE SET NULL,
  period TEXT NOT NULL CHECK (period IN ('weekly','monthly','quarterly')),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  target_activities INTEGER NOT NULL DEFAULT 0 CHECK (target_activities >= 0),
  target_deals_created INTEGER NOT NULL DEFAULT 0 CHECK (target_deals_created >= 0),
  target_deals_won INTEGER NOT NULL DEFAULT 0 CHECK (target_deals_won >= 0),
  target_value NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (target_value >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(agent_id, period, period_start),
  CHECK (period_end >= period_start)
);

CREATE TABLE IF NOT EXISTS public.sales_deal_stage_history (
  id SERIAL PRIMARY KEY,
  deal_id INTEGER NOT NULL REFERENCES public.sales_deals(id) ON DELETE RESTRICT,
  from_stage TEXT,
  to_stage TEXT NOT NULL CHECK (to_stage IN ('new','contacted','quoted','negotiation','won','lost')),
  changed_by_user_id VARCHAR REFERENCES public.users(id) ON DELETE SET NULL,
  note TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sales_deal_assignment_history (
  id SERIAL PRIMARY KEY,
  deal_id INTEGER NOT NULL REFERENCES public.sales_deals(id) ON DELETE RESTRICT,
  from_agent_id INTEGER REFERENCES public.agents(id) ON DELETE SET NULL,
  to_agent_id INTEGER NOT NULL REFERENCES public.agents(id) ON DELETE RESTRICT,
  changed_by_user_id VARCHAR REFERENCES public.users(id) ON DELETE SET NULL,
  reason TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_users_archived ON public.users(is_archived);
CREATE INDEX IF NOT EXISTS idx_agents_salesperson_archived ON public.agents(is_salesperson, is_archived);
CREATE INDEX IF NOT EXISTS idx_orgs_archived ON public.organizations(is_archived);
CREATE INDEX IF NOT EXISTS idx_sales_deals_owner ON public.sales_deals(owner_agent_id, is_archived);
CREATE INDEX IF NOT EXISTS idx_sales_deals_org ON public.sales_deals(organization_id, is_archived);
CREATE INDEX IF NOT EXISTS idx_sales_deals_stage ON public.sales_deals(stage);
CREATE INDEX IF NOT EXISTS idx_sales_deals_won_at ON public.sales_deals(won_at);
CREATE INDEX IF NOT EXISTS idx_sales_activities_agent ON public.sales_activities(salesperson_agent_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_activities_deal ON public.sales_activities(deal_id);
CREATE INDEX IF NOT EXISTS idx_sales_activities_org ON public.sales_activities(organization_id);
CREATE INDEX IF NOT EXISTS idx_sales_activities_due ON public.sales_activities(next_step_due_at);
CREATE INDEX IF NOT EXISTS idx_sales_goals_agent ON public.sales_goals(agent_id, period_start DESC);
CREATE INDEX IF NOT EXISTS idx_stage_history_deal ON public.sales_deal_stage_history(deal_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS idx_assignment_history_deal ON public.sales_deal_assignment_history(deal_id, changed_at DESC);

COMMIT;
