BEGIN;

ALTER TABLE public.sales_deals
  ADD COLUMN IF NOT EXISTS label TEXT NOT NULL DEFAULT 'New';

ALTER TABLE public.sales_leads
  ADD COLUMN IF NOT EXISTS vehicle_count_estimate INTEGER,
  ADD COLUMN IF NOT EXISTS notes TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'sales_leads_vehicle_count_estimate_nonnegative'
      AND conrelid = 'public.sales_leads'::regclass
  ) THEN
    ALTER TABLE public.sales_leads
      ADD CONSTRAINT sales_leads_vehicle_count_estimate_nonnegative
      CHECK (vehicle_count_estimate IS NULL OR vehicle_count_estimate >= 0);
  END IF;
END;
$$;

UPDATE public.sales_leads lead
SET status = 'qualified',
    converted_deal_id = NULL,
    updated_at = now()
FROM public.sales_deals deal
JOIN public.sales_pipeline_stages stage ON stage.id = deal.pipeline_stage_id
WHERE lead.converted_deal_id = deal.id
  AND lead.status = 'converted'
  AND deal.organization_id IS NULL
  AND deal.customer_lead_company_id IS NOT NULL
  AND stage.stage_kind = 'active';

CREATE TEMP TABLE salesdesk_workflow_pipelines ON COMMIT DROP AS
SELECT pipeline.id AS pipeline_id
FROM public.sales_pipelines pipeline
WHERE pipeline.is_default = true
  AND pipeline.is_archived = false
  AND (
    (SELECT count(*) FROM public.sales_pipeline_stages stage
     WHERE stage.pipeline_id = pipeline.id AND stage.stage_kind = 'active' AND stage.is_archived = false) <> 4
    OR NOT EXISTS (
      SELECT 1 FROM public.sales_pipeline_stages stage
      WHERE stage.pipeline_id = pipeline.id AND stage.stage_kind = 'active' AND stage.stage_key = 'qualified'
        AND stage.name = 'Qualified' AND stage.position = 0 AND stage.probability = 50 AND stage.is_archived = false
    )
    OR NOT EXISTS (
      SELECT 1 FROM public.sales_pipeline_stages stage
      WHERE stage.pipeline_id = pipeline.id AND stage.stage_kind = 'active' AND stage.stage_key = 'demo-scheduled'
        AND stage.name = 'Demo Scheduled' AND stage.position = 1 AND stage.probability = 75 AND stage.is_archived = false
    )
    OR NOT EXISTS (
      SELECT 1 FROM public.sales_pipeline_stages stage
      WHERE stage.pipeline_id = pipeline.id AND stage.stage_kind = 'active' AND stage.stage_key = 'proposal-made'
        AND stage.name = 'Proposal Made' AND stage.position = 2 AND stage.probability = 90 AND stage.is_archived = false
    )
    OR NOT EXISTS (
      SELECT 1 FROM public.sales_pipeline_stages stage
      WHERE stage.pipeline_id = pipeline.id AND stage.stage_kind = 'active' AND stage.stage_key = 'invoice'
        AND stage.name = 'Invoice' AND stage.position = 3 AND stage.probability = 95 AND stage.is_archived = false
    )
    OR (SELECT count(*) FROM public.sales_pipeline_stages stage
        WHERE stage.pipeline_id = pipeline.id AND stage.stage_kind = 'won' AND stage.is_archived = false) <> 1
    OR NOT EXISTS (
      SELECT 1 FROM public.sales_pipeline_stages stage
      WHERE stage.pipeline_id = pipeline.id AND stage.stage_kind = 'won' AND stage.stage_key = 'won'
        AND stage.name = 'Won' AND stage.position = 4 AND stage.probability = 100 AND stage.is_archived = false
    )
    OR (SELECT count(*) FROM public.sales_pipeline_stages stage
        WHERE stage.pipeline_id = pipeline.id AND stage.stage_kind = 'lost' AND stage.is_archived = false) <> 1
    OR NOT EXISTS (
      SELECT 1 FROM public.sales_pipeline_stages stage
      WHERE stage.pipeline_id = pipeline.id AND stage.stage_kind = 'lost' AND stage.stage_key = 'lost'
        AND stage.name = 'Lost' AND stage.position = 5 AND stage.probability = 0 AND stage.is_archived = false
    )
  );

CREATE TEMP TABLE salesdesk_workflow_stage_map ON COMMIT DROP AS
WITH numbered AS (
  SELECT
    stage.pipeline_id,
    stage.id AS old_stage_id,
    stage.stage_key AS old_stage_key,
    (row_number() OVER (PARTITION BY stage.pipeline_id ORDER BY stage.position, stage.id) - 1)::INTEGER AS stage_index
  FROM public.sales_pipeline_stages stage
  JOIN salesdesk_workflow_pipelines pipeline ON pipeline.pipeline_id = stage.pipeline_id
  WHERE stage.stage_kind = 'active'
    AND stage.is_archived = false
)
SELECT
  pipeline_id,
  old_stage_id,
  old_stage_key,
  least(stage_index, 3) AS target_position
FROM numbered;

DO $$
DECLARE
  target_pipeline RECORD;
  stage_offset INTEGER;
  won_stage_id INTEGER;
  lost_stage_id INTEGER;
BEGIN
  FOR target_pipeline IN
    SELECT pipeline_id FROM salesdesk_workflow_pipelines
  LOOP
    SELECT coalesce(max(position), 0) + 1000
    INTO stage_offset
    FROM public.sales_pipeline_stages
    WHERE pipeline_id = target_pipeline.pipeline_id;

    UPDATE public.sales_pipeline_stages
    SET position = position + stage_offset,
        updated_at = now()
    WHERE pipeline_id = target_pipeline.pipeline_id;

    UPDATE public.sales_pipeline_stages
    SET stage_key = 'legacy-stage-' || pipeline_id::TEXT || '-' || id::TEXT,
        is_archived = true,
        updated_at = now()
    WHERE pipeline_id = target_pipeline.pipeline_id
      AND stage_kind = 'active'
      AND is_archived = false;

    SELECT id INTO won_stage_id
    FROM public.sales_pipeline_stages
    WHERE pipeline_id = target_pipeline.pipeline_id AND stage_kind = 'won'
    ORDER BY is_archived, id LIMIT 1;
    IF won_stage_id IS NULL THEN
      INSERT INTO public.sales_pipeline_stages
        (pipeline_id, name, stage_key, stage_kind, position, probability)
      VALUES (target_pipeline.pipeline_id, 'Won', 'workflow-won-' || target_pipeline.pipeline_id::TEXT, 'won', 4, 100)
      RETURNING id INTO won_stage_id;
    END IF;

    SELECT id INTO lost_stage_id
    FROM public.sales_pipeline_stages
    WHERE pipeline_id = target_pipeline.pipeline_id AND stage_kind = 'lost'
    ORDER BY is_archived, id LIMIT 1;
    IF lost_stage_id IS NULL THEN
      INSERT INTO public.sales_pipeline_stages
        (pipeline_id, name, stage_key, stage_kind, position, probability)
      VALUES (target_pipeline.pipeline_id, 'Lost', 'workflow-lost-' || target_pipeline.pipeline_id::TEXT, 'lost', 5, 0)
      RETURNING id INTO lost_stage_id;
    END IF;

    INSERT INTO public.sales_deal_stage_history
      (deal_id, from_stage, to_stage, changed_by_user_id, note, changed_at, from_pipeline_stage_id, to_pipeline_stage_id)
    SELECT deal.id, source_stage.stage_key, 'won', NULL,
      'Terminal stage normalized by SalesDesk workflow migration.', now(), source_stage.id, won_stage_id
    FROM public.sales_deals deal
    JOIN public.sales_pipeline_stages source_stage ON source_stage.id = deal.pipeline_stage_id
    WHERE deal.pipeline_id = target_pipeline.pipeline_id
      AND source_stage.stage_kind = 'won'
      AND source_stage.id <> won_stage_id;

    UPDATE public.sales_deals deal
    SET pipeline_stage_id = won_stage_id, stage = 'won', updated_at = now()
    FROM public.sales_pipeline_stages source_stage
    WHERE deal.pipeline_id = target_pipeline.pipeline_id
      AND source_stage.id = deal.pipeline_stage_id
      AND source_stage.stage_kind = 'won'
      AND source_stage.id <> won_stage_id;

    INSERT INTO public.sales_deal_stage_history
      (deal_id, from_stage, to_stage, changed_by_user_id, note, changed_at, from_pipeline_stage_id, to_pipeline_stage_id)
    SELECT deal.id, source_stage.stage_key, 'lost', NULL,
      'Terminal stage normalized by SalesDesk workflow migration.', now(), source_stage.id, lost_stage_id
    FROM public.sales_deals deal
    JOIN public.sales_pipeline_stages source_stage ON source_stage.id = deal.pipeline_stage_id
    WHERE deal.pipeline_id = target_pipeline.pipeline_id
      AND source_stage.stage_kind = 'lost'
      AND source_stage.id <> lost_stage_id;

    UPDATE public.sales_deals deal
    SET pipeline_stage_id = lost_stage_id, stage = 'lost', updated_at = now()
    FROM public.sales_pipeline_stages source_stage
    WHERE deal.pipeline_id = target_pipeline.pipeline_id
      AND source_stage.id = deal.pipeline_stage_id
      AND source_stage.stage_kind = 'lost'
      AND source_stage.id <> lost_stage_id;

    UPDATE public.sales_pipeline_stages
    SET stage_key = 'legacy-stage-' || pipeline_id::TEXT || '-' || id::TEXT,
        is_archived = true,
        updated_at = now()
    WHERE pipeline_id = target_pipeline.pipeline_id
      AND stage_kind IN ('won', 'lost');

    UPDATE public.sales_pipeline_stages
    SET name = 'Won',
        stage_key = 'won',
        position = 4,
        probability = 100,
        is_archived = false,
        updated_at = now()
    WHERE id = won_stage_id;

    UPDATE public.sales_pipeline_stages
    SET name = 'Lost',
        stage_key = 'lost',
        position = 5,
        probability = 0,
        is_archived = false,
        updated_at = now()
    WHERE id = lost_stage_id;

    UPDATE public.sales_pipeline_stages
    SET is_archived = true, updated_at = now()
    WHERE pipeline_id = target_pipeline.pipeline_id
      AND stage_kind = 'won' AND id <> won_stage_id;

    UPDATE public.sales_pipeline_stages
    SET is_archived = true, updated_at = now()
    WHERE pipeline_id = target_pipeline.pipeline_id
      AND stage_kind = 'lost' AND id <> lost_stage_id;

    INSERT INTO public.sales_pipeline_stages
      (pipeline_id, name, stage_key, stage_kind, position, probability)
    VALUES
      (target_pipeline.pipeline_id, 'Qualified', 'qualified', 'active', 0, 50),
      (target_pipeline.pipeline_id, 'Demo Scheduled', 'demo-scheduled', 'active', 1, 75),
      (target_pipeline.pipeline_id, 'Proposal Made', 'proposal-made', 'active', 2, 90),
      (target_pipeline.pipeline_id, 'Invoice', 'invoice', 'active', 3, 95);

    INSERT INTO public.sales_deal_stage_history
      (deal_id, from_stage, to_stage, changed_by_user_id, note, changed_at, from_pipeline_stage_id, to_pipeline_stage_id)
    SELECT
      deal.id,
      mapping.old_stage_key,
      target_stage.stage_key,
      NULL,
      'Stage moved to the corrected SalesDesk workflow by migration.',
      now(),
      mapping.old_stage_id,
      target_stage.id
    FROM public.sales_deals deal
    JOIN salesdesk_workflow_stage_map mapping ON mapping.old_stage_id = deal.pipeline_stage_id
    JOIN public.sales_pipeline_stages target_stage
      ON target_stage.pipeline_id = mapping.pipeline_id
      AND target_stage.position = mapping.target_position
      AND target_stage.stage_kind = 'active'
    WHERE mapping.pipeline_id = target_pipeline.pipeline_id;

    UPDATE public.sales_deals deal
    SET pipeline_stage_id = target_stage.id,
        stage = target_stage.stage_key,
        updated_at = now()
    FROM salesdesk_workflow_stage_map mapping
    JOIN public.sales_pipeline_stages target_stage
      ON target_stage.pipeline_id = mapping.pipeline_id
      AND target_stage.position = mapping.target_position
      AND target_stage.stage_kind = 'active'
    WHERE mapping.pipeline_id = target_pipeline.pipeline_id
      AND deal.pipeline_stage_id = mapping.old_stage_id;
  END LOOP;
END;
$$;

UPDATE public.knowledge_base_articles
SET summary = 'Capture prospect leads separately from customer organisations, open deals against a customer or prospect company, and create customers only when deals are Won.',
    content = $salesdesk_workflow$
Purpose and access
SalesDesk is the internal CRM for authorised sales staff. Admins and Supervisors have broader access; salesperson-enabled agents work with their assigned records.

Leads
1. Add a Lead with its Customer Lead company, contact person, cellphone, landline, email, source, vehicle estimate, and notes.
2. Leads are prospects, not customer organisations. Track status as New, Contacted, Qualified, or Disqualified.
3. Log lead interactions in the Lead activity history. Creating a deal from a Lead does not convert it or create a customer.

Deals and pipeline
1. Create a separate deal and select exactly one company source: an existing customer organisation or a Customer Lead company from the Leads Inbox. Do not enter a free-text organisation on a deal.
2. Record the title, value, pipeline, active stage, label, expected close date, required vehicle count, and at least one stock item with its required quantity.
3. Qualified (50%), Demo Scheduled (75%), Proposal Made (90%), and Invoice (95%) are active pipeline stages. Invoice means the quote or proposal is awaiting a decision; Invoice is not Won and the deal remains open.
4. Won and Lost are closing actions, not active pipeline columns. Won creates or links the customer organisation and marks the associated Lead Converted. Lost closes the deal without creating a customer.
5. On Won, reuse a matching existing organisation or create one from the Customer Lead company. The Lead's activity history is linked to the Won deal. Won and Lost deals remain available in closed-deal views and Insights.

Stock requirements on deals are planning quantities only. They do not deduct on-hand stock; any physical stock deduction belongs to a later, separate invoice or delivery transaction.

History and access
- Stage transitions and owner assignments are recorded separately. Deal creation begins with a NULL-to-stage history entry.
- Reopening a Won or Lost deal is restricted to Admins or Supervisors and requires a reason. Reassignment also requires a reason.
- Archive deals rather than deleting them. Archived deals are excluded from normal pipeline results.
- Review Activities and follow-ups, Goals, and Insights using the selected reporting period.
$salesdesk_workflow$,
    updated_at = now()
WHERE title = 'Using SalesDesk CRM'
  AND content LIKE '%Convert a qualified lead to a deal after selecting or confirming the organisation and opportunity details.%';

COMMIT;
