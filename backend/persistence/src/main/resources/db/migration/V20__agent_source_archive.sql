SET LOCAL lock_timeout = '3s';
-- Preserve source identity/hash for historical approval; remove original only on explicit owner action.
ALTER TABLE agent_source ADD COLUMN archived_at TIMESTAMPTZ;
-- V17 uses unnamed CHECK and UNIQUE constraints. Locate their exact type and columns.
DO $$
DECLARE c record;
BEGIN
    FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='agent_source'::regclass
        AND ((contype='c' AND pg_get_constraintdef(oid) LIKE '%text_payload%')
             OR (contype='u' AND pg_get_constraintdef(oid)='UNIQUE (guru_id, sha256, kind)'))
    LOOP
        EXECUTE format('ALTER TABLE agent_source DROP CONSTRAINT %I',c.conname);
    END LOOP;
END $$;
ALTER TABLE agent_source ADD CONSTRAINT agent_source_payload_check CHECK (
    (kind='TEXT' AND provider='DB' AND status='READY' AND object_key IS NULL AND upload_expires_at IS NULL
     AND size_bytes<=400000 AND
        ((archived_at IS NULL AND text_payload IS NOT NULL AND octet_length(text_payload)=size_bytes)
        OR (archived_at IS NOT NULL AND text_payload IS NULL)))
    OR (kind IN ('PDF','DOCX') AND provider IN ('LOCAL','SUPABASE') AND text_payload IS NULL
        AND upload_expires_at IS NOT NULL AND object_key IS NOT NULL
        AND object_key='agent/'||guru_id||'/'||id||'/original.'||lower(kind))
);
CREATE UNIQUE INDEX uq_agent_source_available_hash ON agent_source(guru_id,sha256,kind) WHERE archived_at IS NULL;
