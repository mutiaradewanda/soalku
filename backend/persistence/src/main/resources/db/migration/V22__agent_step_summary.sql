SET LOCAL lock_timeout = '3s';
-- Only short, server-generated operational summaries; no prompts or raw model output.
ALTER TABLE agent_step ADD COLUMN detail VARCHAR(160);
