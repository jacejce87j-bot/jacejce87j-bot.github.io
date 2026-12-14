BEGIN;

CREATE TABLE IF NOT EXISTS public.sales_crm_stock_items (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('physical', 'service', 'recurring', 'data')),
  unit TEXT NOT NULL DEFAULT 'units',
  quantity_on_hand INTEGER NOT NULL DEFAULT 0 CHECK (quantity_on_hand BETWEEN 0 AND 1000000),
  unit_price_excl_vat NUMERIC(12, 2),
  price_status TEXT NOT NULL CHECK (price_status IN ('fixed', 'on_request', 'not_listed')),
  currency TEXT NOT NULL DEFAULT 'ZAR',
  is_discontinued BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT sales_crm_stock_items_code_unique UNIQUE (code),
  CONSTRAINT sales_crm_stock_price_value_valid CHECK (
    (price_status = 'fixed' AND unit_price_excl_vat IS NOT NULL AND unit_price_excl_vat >= 0)
    OR (price_status <> 'fixed' AND unit_price_excl_vat IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS sales_crm_stock_items_category_code_idx
  ON public.sales_crm_stock_items (category, code);

CREATE TABLE IF NOT EXISTS public.sales_crm_deal_stock_allocations (
  id SERIAL PRIMARY KEY,
  deal_id INTEGER NOT NULL REFERENCES public.sales_deals(id) ON DELETE CASCADE,
  stock_item_id INTEGER NOT NULL REFERENCES public.sales_crm_stock_items(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT sales_crm_deal_stock_allocation_deal_item_unique UNIQUE (deal_id, stock_item_id)
);

CREATE INDEX IF NOT EXISTS sales_crm_deal_stock_allocations_deal_idx
  ON public.sales_crm_deal_stock_allocations (deal_id);

CREATE TABLE IF NOT EXISTS public.sales_crm_stock_movements (
  id SERIAL PRIMARY KEY,
  stock_item_id INTEGER NOT NULL REFERENCES public.sales_crm_stock_items(id) ON DELETE RESTRICT,
  quantity_delta INTEGER NOT NULL CHECK (quantity_delta <> 0),
  reason TEXT NOT NULL,
  recorded_by_user_id VARCHAR REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sales_crm_stock_movements_item_created_idx
  ON public.sales_crm_stock_movements (stock_item_id, created_at);

INSERT INTO public.sales_crm_stock_items
  (code, name, category, item_type, unit, unit_price_excl_vat, price_status, is_discontinued)
VALUES
  ('OTLITE', 'Orion SVR Lite 920 4G', 'Tracking Devices', 'physical', 'units', 1250.00, 'fixed', false),
  ('OTFLT130', 'Orion SVR Fleet 130 4G', 'Tracking Devices', 'physical', 'units', 1500.00, 'fixed', false),
  ('OTFLTCAN', 'Orion SVR Fleet 130 4G (can bus)', 'Tracking Devices', 'physical', 'units', 3500.00, 'fixed', false),
  ('OTFLT150', 'Orion Fleet 150 4G (can-bus)', 'Tracking Devices', 'physical', 'units', 4300.00, 'fixed', false),
  ('OT234', 'Orion Trailer/Bike waterproof 4G', 'Tracking Devices', 'physical', 'units', 1699.99, 'fixed', false),
  ('AT301', 'Asset Tracker 4G', 'Tracking Devices', 'physical', 'units', 3500.00, 'fixed', false),

  ('DCM', '4CH Dashcam 4G (Discontinued)', 'MDVRs', 'physical', 'units', NULL, 'not_listed', true),
  ('4CHSSD', '4CH MDVR SSD 4G', 'MDVRs', 'physical', 'units', 7900.00, 'fixed', false),
  ('4CHSSDW', '4CH MDVR SSD + Wifi 4G', 'MDVRs', 'physical', 'units', 8500.00, 'fixed', false),
  ('8CHSSD', '8CH MDVR SSD + Wifi 4G', 'MDVRs', 'physical', 'units', 9300.00, 'fixed', false),
  ('DPRO2', '2ch Dashcam + Cab cam with built in ADAS and DSM, 4G', 'MDVRs', 'physical', 'units', 6300.00, 'fixed', false),
  ('DPRO3', '3ch Dashcam + Cab cam with built in ADAS and DSM, 4G', 'MDVRs', 'physical', 'units', 6800.00, 'fixed', false),
  ('DPRO5', '5ch Dual lens Dashcam with built in ADAS and DSM, 4G', 'MDVRs', 'physical', 'units', 9900.00, 'fixed', false),
  ('ANPR', '5ch Dual lens Dashcam with built in ANPR, 4G', 'MDVRs', 'physical', 'units', 14999.99, 'fixed', false),
  ('AE-MD5043', 'Hikvision SD MDVR', 'MDVRs', 'physical', 'units', NULL, 'on_request', false),
  ('AE-MD5043SSD', 'Hikvision MDVR with 1TB SSD (IT/SSD) (O-STD', 'MDVRs', 'physical', 'units', NULL, 'on_request', false),

  ('TSSD256', 'Transcend SSD 256GB', 'Storage Devices', 'physical', 'units', 2500.00, 'fixed', false),
  ('TSSD500', 'Transcend SSD 500GB', 'Storage Devices', 'physical', 'units', NULL, 'on_request', false),
  ('TSSD1TB', 'Transcend SSD 1TB', 'Storage Devices', 'physical', 'units', NULL, 'on_request', false),
  ('TSSD2TB', 'Transcend SSD 2TB', 'Storage Devices', 'physical', 'units', NULL, 'on_request', false),
  ('TMSD256', 'Transcend Micro SD 256GB', 'Storage Devices', 'physical', 'units', 1799.99, 'fixed', false),
  ('TMSD512', 'Transcend Micro SD 512GB', 'Storage Devices', 'physical', 'units', 3099.99, 'fixed', false),
  ('SMSD256', 'Samsung Micro SD 256GB (Pro Endurance)', 'Storage Devices', 'physical', 'units', 1799.99, 'fixed', false),
  ('ADMSD512', 'Adata Micro SD 512GB (High Endurance)', 'Storage Devices', 'physical', 'units', 2999.99, 'fixed', false),

  ('BOX', 'Box Camera 1080P', 'Cameras', 'physical', 'units', 1150.00, 'fixed', false),
  ('SID', 'Side Camera 1080P', 'Cameras', 'physical', 'units', 1150.00, 'fixed', false),
  ('DOME', 'Dome Camera 1080P', 'Cameras', 'physical', 'units', 1200.00, 'fixed', false),
  ('DUALV', 'Dualview Road/Cab 1080P', 'Cameras', 'physical', 'units', 2100.00, 'fixed', false),
  ('DOME(A)', 'Dome Camera with Audio 1080P', 'Cameras', 'physical', 'units', 1350.00, 'fixed', false),
  ('AE-VC224T-IT', 'Hikvision Camera (2,1mm Lens)', 'Cameras', 'physical', 'units', NULL, 'on_request', false),
  ('AE-VC253T-IT', 'Hikvision Camera (2,1mm) (mirror) (New)', 'Cameras', 'physical', 'units', NULL, 'on_request', false),

  ('5MTR', '5MTR Harness', 'Miscellaneous', 'physical', 'units', 110.00, 'fixed', false),
  ('10MTR', '10MTR Harness', 'Miscellaneous', 'physical', 'units', 200.00, 'fixed', false),
  ('AE-MC', 'Pro Converter', 'Miscellaneous', 'physical', 'units', 250.00, 'fixed', false),
  ('TLMP', 'ID Tag/Buzzer with Limp', 'Miscellaneous', 'physical', 'units', 850.00, 'fixed', false),
  ('LMP', 'Remote Limp Kit', 'Miscellaneous', 'physical', 'units', 650.00, 'fixed', false),
  ('PANIC', 'Panic Button', 'Miscellaneous', 'physical', 'units', 200.00, 'fixed', false),
  ('Con', 'Consumables', 'Miscellaneous', 'physical', 'units', 350.00, 'fixed', false),
  ('AE-MC0201-6', 'Hikvision Cable 6m', 'Miscellaneous', 'physical', 'units', NULL, 'on_request', false),

  ('2INSTA', '2CH Camera Installation', 'Installation/Labour', 'service', 'service', 1250.00, 'fixed', false),
  ('4INSTA', '4CH Camera Installation', 'Installation/Labour', 'service', 'service', 1850.00, 'fixed', false),
  ('5INSTA', '5CH Camera Installation', 'Installation/Labour', 'service', 'service', 2500.00, 'fixed', false),
  ('TRINSTA', 'Tracking Install', 'Installation/Labour', 'service', 'service', 750.00, 'fixed', false),
  ('LAB', 'Labour per hour', 'Installation/Labour', 'service', 'hour', 650.00, 'fixed', false),
  ('CALLOUT', 'Callout per KM', 'Installation/Labour', 'service', 'km', 6.50, 'fixed', false),
  ('TRACKDE/RE', 'Tracking Deinstall/Reinstall', 'Installation/Labour', 'service', 'service', 950.00, 'fixed', false),
  ('2DE/RE', '2CH Camera Deinstall/Reinstall', 'Installation/Labour', 'service', 'service', 1300.00, 'fixed', false),
  ('4DE/RE', '4CH Camera Deinstall/Reinstall', 'Installation/Labour', 'service', 'service', 1999.99, 'fixed', false),
  ('5DE/RE', '5CH Camera Deinstall/Reinstall', 'Installation/Labour', 'service', 'service', 2800.00, 'fixed', false),

  ('M2M', 'Tracking', 'Monthly Charges', 'recurring', 'month', 249.99, 'fixed', false),
  ('CRSB', 'Cross Border Tracking', 'Monthly Charges', 'recurring', 'month', 599.99, 'fixed', false),
  ('CMBO', 'Tracking & Camera Combo', 'Monthly Charges', 'recurring', 'month', 399.99, 'fixed', false),
  ('36M', 'Tracking Rental OT Lite (36 Month)', 'Monthly Charges', 'recurring', 'month', 299.99, 'fixed', false),
  ('CAN130', 'Tracking with can-bus', 'Monthly Charges', 'recurring', 'month', 350.00, 'fixed', false),
  ('REC', 'Recovery Monthly', 'Monthly Charges', 'recurring', 'month', 40.00, 'fixed', false),
  ('VM2M', 'Video Monitoring', 'Monthly Charges', 'recurring', 'month', 299.99, 'fixed', false),

  ('10GBsim', '10GB Sim & Data Fee', 'Sim Card & Data', 'data', 'fee', 150.00, 'fixed', false),
  ('40GBsim', '40GB Sim & Data Fee', 'Sim Card & Data', 'data', 'fee', 240.00, 'fixed', false)
ON CONFLICT (code) DO NOTHING;

COMMIT;
