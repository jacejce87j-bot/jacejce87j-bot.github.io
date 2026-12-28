ALTER TABLE agents
  DROP CONSTRAINT IF EXISTS agents_department_check;

ALTER TABLE agents
  ADD CONSTRAINT agents_department_check
  CHECK (department IS NULL OR department IN (
    'technical_support',
    'software_support',
    'scheduling',
    'administrators',
    'sales',
    'accounts'
  ));

ALTER TABLE tickets
  DROP CONSTRAINT IF EXISTS tickets_department_check;

ALTER TABLE tickets
  ADD CONSTRAINT tickets_department_check
  CHECK (department IS NULL OR department IN (
    'technical_support',
    'software_support',
    'scheduling',
    'administrators',
    'sales',
    'accounts'
  ));
