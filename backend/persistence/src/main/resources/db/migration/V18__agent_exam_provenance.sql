-- Additive nullable provenance. Existing manual and pre-V18 exams are preserved as-is.
-- Do not infer historical provenance from question text.
SET LOCAL lock_timeout = '3s';

ALTER TABLE agent_draft ADD CONSTRAINT uq_agent_draft_exam_provenance
    UNIQUE (id, version, guru_id, content_hash);

ALTER TABLE ujian_privat
    ADD COLUMN agent_draft_id UUID,
    ADD COLUMN agent_draft_version INTEGER,
    ADD COLUMN agent_draft_hash VARCHAR(64),
    ADD CONSTRAINT ck_ujian_agent_provenance CHECK (
        (agent_draft_id IS NULL AND agent_draft_version IS NULL AND agent_draft_hash IS NULL)
        OR (agent_draft_id IS NOT NULL AND agent_draft_version IS NOT NULL
            AND agent_draft_version BETWEEN 1 AND 100 AND agent_draft_hash IS NOT NULL
            AND agent_draft_hash ~ '^[0-9a-f]{64}$')
    ),
    ADD CONSTRAINT fk_ujian_agent_provenance
        FOREIGN KEY (agent_draft_id, agent_draft_version, guru_id, agent_draft_hash)
        REFERENCES agent_draft (id, version, guru_id, content_hash);

CREATE INDEX idx_ujian_agent_provenance
    ON ujian_privat (agent_draft_id, agent_draft_version, guru_id, agent_draft_hash);
