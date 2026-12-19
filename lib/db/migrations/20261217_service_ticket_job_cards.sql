ALTER TABLE field_agents
  ADD COLUMN IF NOT EXISTS user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS field_agents_user_id_unique
  ON field_agents(user_id)
  WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS service_ticket_workflows (
  ticket_id INTEGER PRIMARY KEY REFERENCES tickets(id) ON DELETE RESTRICT,
  service_type TEXT NOT NULL CHECK (service_type IN (
    'new_install',
    'repair',
    'removal',
    'additional_unit',
    'maintenance',
    'other'
  )),
  stage TEXT NOT NULL DEFAULT 'open' CHECK (stage IN (
    'open',
    'assigned',
    'in_hardware',
    'in_software',
    'ready_to_close',
    'closed'
  )),
  created_by_user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  software_status TEXT NOT NULL DEFAULT 'pending' CHECK (software_status IN (
    'pending',
    'issue',
    'done'
  )),
  software_platform TEXT CHECK (software_platform IN ('pilot', 'cms', 'pilot_cms')),
  software_updated_at TIMESTAMP WITH TIME ZONE,
  unit_updating BOOLEAN,
  software_notes TEXT,
  software_vin TEXT,
  software_engine_no TEXT,
  software_odo TEXT,
  software_camera_channels TEXT,
  resolution_note TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS service_ticket_workflows_stage_idx
  ON service_ticket_workflows(stage, updated_at DESC);

CREATE TABLE IF NOT EXISTS service_job_cards (
  id SERIAL PRIMARY KEY,
  ticket_id INTEGER NOT NULL REFERENCES service_ticket_workflows(ticket_id) ON DELETE RESTRICT,
  card_number INTEGER NOT NULL CHECK (card_number > 0),
  field_agent_id INTEGER REFERENCES field_agents(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'assigned' CHECK (status IN (
    'awaiting_scheduling',
    'assigned',
    'in_progress',
    'completed',
    'signed_off',
    'solved',
    'failed'
  )),
  scheduled_at TIMESTAMP WITH TIME ZONE,
  fleet_num TEXT,
  reg TEXT,
  device_id TEXT NOT NULL,
  device_type TEXT NOT NULL,
  device_cell TEXT NOT NULL,
  tracking_imei TEXT,
  tracking_type TEXT,
  tracking_cell_num TEXT,
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  colour TEXT NOT NULL,
  vesa TEXT,
  hours TEXT,
  install_notes TEXT,
  photos JSONB NOT NULL DEFAULT '[]'::jsonb,
  failure_reason TEXT,
  rework_reason TEXT,
  created_by_user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  started_at TIMESTAMP WITH TIME ZONE,
  completed_at TIMESTAMP WITH TIME ZONE,
  failed_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  CONSTRAINT service_job_cards_ticket_card_number_unique UNIQUE(ticket_id, card_number),
  CONSTRAINT service_job_cards_reg_or_fleet_required_check CHECK (
    NULLIF(reg, '') IS NOT NULL OR NULLIF(fleet_num, '') IS NOT NULL
  ),
  CONSTRAINT service_job_cards_scheduling_state_check CHECK (
    (status = 'awaiting_scheduling' AND field_agent_id IS NULL AND scheduled_at IS NULL)
    OR
    (status <> 'awaiting_scheduling' AND field_agent_id IS NOT NULL AND scheduled_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS service_job_cards_ticket_idx
  ON service_job_cards(ticket_id, card_number);
CREATE INDEX IF NOT EXISTS service_job_cards_technician_queue_idx
  ON service_job_cards(field_agent_id, status, scheduled_at);

CREATE TABLE IF NOT EXISTS service_job_card_signatures (
  id SERIAL PRIMARY KEY,
  job_card_id INTEGER NOT NULL REFERENCES service_job_cards(id) ON DELETE RESTRICT,
  object_path TEXT NOT NULL,
  signed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  signed_by_user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS service_job_card_signatures_card_idx
  ON service_job_card_signatures(job_card_id, signed_at);

ALTER TABLE ticket_stock_usage
  ADD COLUMN IF NOT EXISTS job_card_id INTEGER REFERENCES service_job_cards(id) ON DELETE RESTRICT;

ALTER TABLE stock_movements
  ADD COLUMN IF NOT EXISTS job_card_id INTEGER REFERENCES service_job_cards(id) ON DELETE RESTRICT;

ALTER TABLE stock_movements
  DROP CONSTRAINT IF EXISTS stock_movements_movement_type_check;

ALTER TABLE stock_movements
  ADD CONSTRAINT stock_movements_movement_type_check
  CHECK (movement_type IN (
    'opening_balance',
    'adjustment',
    'ticket_usage',
    'ticket_usage_reversal',
    'transfer_to_field_agent',
    'received_by_field_agent',
    'return_from_field_agent',
    'received_by_orion_stock',
    'field_agent_ticket_usage',
    'field_agent_ticket_usage_reversal',
    'field_agent_job_card_usage'
  ));

CREATE INDEX IF NOT EXISTS ticket_stock_usage_job_card_idx
  ON ticket_stock_usage(job_card_id)
  WHERE job_card_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS stock_movements_job_card_idx
  ON stock_movements(job_card_id)
  WHERE job_card_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS service_ticket_events (
  id SERIAL PRIMARY KEY,
  ticket_id INTEGER NOT NULL REFERENCES service_ticket_workflows(ticket_id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL,
  from_stage TEXT,
  to_stage TEXT,
  description TEXT NOT NULL,
  actor_user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS service_ticket_events_ticket_idx
  ON service_ticket_events(ticket_id, created_at);

CREATE TABLE IF NOT EXISTS service_job_card_events (
  id SERIAL PRIMARY KEY,
  job_card_id INTEGER NOT NULL REFERENCES service_job_cards(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  description TEXT NOT NULL,
  actor_user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS service_job_card_events_card_idx
  ON service_job_card_events(job_card_id, created_at);
