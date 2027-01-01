SET LOCAL lock_timeout = '3s';
-- Legacy runs have no recorded consent scope; do not silently grant OCR.
ALTER TABLE agent_run ADD COLUMN consent_scope VARCHAR(12) NOT NULL DEFAULT 'LEGACY'
    CHECK (consent_scope IN ('LEGACY','TEXT','TEXT_AND_PDF')),
    ADD COLUMN consented_at TIMESTAMPTZ,
    ADD COLUMN tool_calls_used INTEGER NOT NULL DEFAULT 0 CHECK (tool_calls_used BETWEEN 0 AND 12),
    ADD COLUMN revisions_used INTEGER NOT NULL DEFAULT 0 CHECK (revisions_used BETWEEN 0 AND 2),
    ADD COLUMN retries_used INTEGER NOT NULL DEFAULT 0 CHECK (retries_used BETWEEN 0 AND 2),
    ADD CHECK ((consent_scope='LEGACY')=(consented_at IS NULL));

-- Existing active attempts cannot be safely accounted for (unlogged calls may have occurred).
-- Fail closed instead of granting a fresh budget or retroactive OCR consent.
UPDATE agent_run SET state='FAILED', error_code='AGENT_UPGRADE_RESTART',
    lease_token=NULL, lease_until=NULL, updated_at=clock_timestamp()
WHERE state IN ('QUEUED','RUNNING');
