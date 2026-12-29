BEGIN;

CREATE TABLE IF NOT EXISTS public.sales_crm_stock_price_history (
  id SERIAL PRIMARY KEY,
  stock_item_id INTEGER NOT NULL
    REFERENCES public.sales_crm_stock_items(id) ON DELETE RESTRICT,
  previous_unit_price_excl_vat NUMERIC(12, 2),
  previous_price_status TEXT NOT NULL
    CHECK (previous_price_status IN ('fixed', 'on_request', 'not_listed')),
  new_unit_price_excl_vat NUMERIC(12, 2),
  new_price_status TEXT NOT NULL
    CHECK (new_price_status IN ('fixed', 'on_request', 'not_listed')),
  reason TEXT NOT NULL,
  recorded_by_user_id VARCHAR REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT sales_crm_stock_price_history_previous_value_valid CHECK (
    (previous_price_status = 'fixed'
      AND previous_unit_price_excl_vat IS NOT NULL
      AND previous_unit_price_excl_vat >= 0)
    OR (previous_price_status <> 'fixed'
      AND previous_unit_price_excl_vat IS NULL)
  ),
  CONSTRAINT sales_crm_stock_price_history_new_value_valid CHECK (
    (new_price_status = 'fixed'
      AND new_unit_price_excl_vat IS NOT NULL
      AND new_unit_price_excl_vat >= 0)
    OR (new_price_status <> 'fixed'
      AND new_unit_price_excl_vat IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS sales_crm_stock_price_history_item_created_idx
  ON public.sales_crm_stock_price_history (stock_item_id, created_at);

COMMIT;
