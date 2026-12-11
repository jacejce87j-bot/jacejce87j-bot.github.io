BEGIN;

ALTER TABLE public.sales_leads
  ADD COLUMN IF NOT EXISTS cellphone TEXT,
  ADD COLUMN IF NOT EXISTS landline TEXT;

UPDATE public.sales_leads
SET cellphone = phone
WHERE cellphone IS NULL
  AND phone IS NOT NULL
  AND btrim(phone) <> '';

ALTER TABLE public.sales_deals
  ADD COLUMN IF NOT EXISTS vehicle_count INTEGER NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'sales_deals_vehicle_count_nonnegative'
      AND conrelid = 'public.sales_deals'::regclass
  ) THEN
    ALTER TABLE public.sales_deals
      ADD CONSTRAINT sales_deals_vehicle_count_nonnegative
      CHECK (vehicle_count >= 0);
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.sales_deal_stock_allocations (
  id SERIAL PRIMARY KEY,
  deal_id INTEGER NOT NULL REFERENCES public.sales_deals(id) ON DELETE CASCADE,
  stock_item_id INTEGER NOT NULL REFERENCES public.stock_items(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT sales_deal_stock_allocation_deal_item_unique UNIQUE (deal_id, stock_item_id)
);

CREATE INDEX IF NOT EXISTS sales_deal_stock_allocations_deal_idx
  ON public.sales_deal_stock_allocations (deal_id);

COMMIT;
