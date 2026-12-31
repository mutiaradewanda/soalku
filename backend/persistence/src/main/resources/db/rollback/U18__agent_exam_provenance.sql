-- Stop writes first. Prefer rollback of the application binary; never discard recorded provenance.
SET LOCAL lock_timeout = '3s';
DO $$ BEGIN
    IF current_schema() !~ '^soalku($|_)' THEN RAISE EXCEPTION 'Select intended SoalKu schema'; END IF;
    IF EXISTS (SELECT 1 FROM flyway_schema_history WHERE version::numeric > 18) THEN
        RAISE EXCEPTION 'Roll back later migrations first';
    END IF;
    LOCK TABLE agent_draft, ujian_privat IN ACCESS EXCLUSIVE MODE;
    IF EXISTS (SELECT 1 FROM ujian_privat WHERE agent_draft_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Exam provenance exists; preserve data and roll back application only';
    END IF;
    DROP INDEX idx_ujian_agent_provenance;
    ALTER TABLE ujian_privat DROP CONSTRAINT fk_ujian_agent_provenance,
        DROP CONSTRAINT ck_ujian_agent_provenance,
        DROP COLUMN agent_draft_id, DROP COLUMN agent_draft_version, DROP COLUMN agent_draft_hash;
    ALTER TABLE agent_draft DROP CONSTRAINT uq_agent_draft_exam_provenance;
    DELETE FROM flyway_schema_history WHERE version='18';
END $$;
