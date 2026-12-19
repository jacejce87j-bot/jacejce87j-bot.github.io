ALTER TABLE field_agents
  ADD COLUMN IF NOT EXISTS agent_id INTEGER REFERENCES agents(id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS field_agents_agent_id_unique
  ON field_agents(agent_id)
  WHERE agent_id IS NOT NULL;

UPDATE field_agents AS field_agent
SET agent_id = matched_agent.id
FROM users AS linked_user
JOIN agents AS matched_agent
  ON lower(matched_agent.email) = lower(linked_user.email)
 AND matched_agent.department = 'technical_support'
WHERE field_agent.user_id = linked_user.id
  AND field_agent.agent_id IS NULL
  AND NOT EXISTS (
    SELECT 1
    FROM field_agents AS already_linked
    WHERE already_linked.agent_id = matched_agent.id
  );

INSERT INTO field_agents (agent_id, name, user_id)
SELECT
  agent.id,
  agent.name,
  CASE
    WHEN linked_user.role = 'agent'
      AND linked_user.is_archived = false
      AND NOT EXISTS (
        SELECT 1
        FROM field_agents AS existing_user_link
        WHERE existing_user_link.user_id = linked_user.id
      )
    THEN linked_user.id
    ELSE NULL
  END
FROM agents AS agent
LEFT JOIN users AS linked_user
  ON lower(linked_user.email) = lower(agent.email)
WHERE agent.department = 'technical_support'
  AND NOT EXISTS (
    SELECT 1
    FROM field_agents AS existing_profile_link
    WHERE existing_profile_link.agent_id = agent.id
  )
ON CONFLICT DO NOTHING;
