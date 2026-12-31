-- Additive, transactional migration. No existing users, bank questions or exams are changed.
SET LOCAL lock_timeout = '3s';

CREATE TABLE agent_source (
    id UUID PRIMARY KEY,
    guru_id BIGINT NOT NULL REFERENCES pengguna(id),
    filename VARCHAR(255) NOT NULL CHECK (btrim(filename)<>'' AND filename !~ '[[:cntrl:]/\\]'),
    kind VARCHAR(4) NOT NULL CHECK(kind IN ('PDF','DOCX','TEXT')),
    size_bytes INTEGER NOT NULL CHECK(size_bytes BETWEEN 1 AND 10485760),
    sha256 VARCHAR(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    pages INTEGER NOT NULL CHECK(pages BETWEEN 0 AND 200),
    provider VARCHAR(10) NOT NULL CHECK(provider IN ('DB','LOCAL','SUPABASE')),
    object_key TEXT UNIQUE,
    text_payload BYTEA,
    status VARCHAR(16) NOT NULL CHECK(status IN ('UPLOADING','READY','DELETE_PENDING')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    ready_at TIMESTAMPTZ,
    upload_expires_at TIMESTAMPTZ,
    cleanup_after TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(id,guru_id),
    UNIQUE(guru_id,sha256,kind),
    CHECK ((status='READY' AND ready_at IS NOT NULL) OR (status='UPLOADING' AND ready_at IS NULL) OR status='DELETE_PENDING'),
    CHECK ((kind='PDF' AND (pages BETWEEN 1 AND 200 OR (status IN ('UPLOADING','DELETE_PENDING') AND pages=0)) AND lower(filename) LIKE '%.pdf')
        OR (kind='DOCX' AND pages=0 AND lower(filename) LIKE '%.docx')
        OR (kind='TEXT' AND pages=0 AND lower(filename) LIKE '%.txt')),
    CHECK ((kind='TEXT' AND provider='DB' AND status='READY' AND object_key IS NULL
            AND upload_expires_at IS NULL AND text_payload IS NOT NULL AND octet_length(text_payload)=size_bytes AND size_bytes<=400000)
        OR (kind IN ('PDF','DOCX') AND provider IN ('LOCAL','SUPABASE') AND text_payload IS NULL
            AND upload_expires_at IS NOT NULL AND object_key IS NOT NULL AND object_key='agent/'||guru_id||'/'||id||'/original.'||lower(kind)))
);
CREATE INDEX idx_agent_source_owner_time ON agent_source(guru_id,created_at DESC,id);
CREATE INDEX idx_agent_source_cleanup ON agent_source(status,upload_expires_at,cleanup_after) WHERE status IN ('UPLOADING','DELETE_PENDING');

CREATE TABLE agent_run (
    id UUID PRIMARY KEY,
    guru_id BIGINT NOT NULL REFERENCES pengguna(id),
    source_id UUID NOT NULL,
    target_json JSONB NOT NULL CHECK((jsonb_typeof(target_json)='object'
       AND target_json ?& ARRAY['level','subject','topic','count']
       AND target_json->>'level' IN ('SD','SMP','SMA')
       AND jsonb_typeof(target_json->'subject')='string' AND length(btrim(target_json->>'subject')) BETWEEN 1 AND 100
       AND jsonb_typeof(target_json->'topic')='string' AND length(btrim(target_json->>'topic')) BETWEEN 1 AND 200
       AND target_json->'count' IN ('1'::jsonb,'2'::jsonb,'3'::jsonb,'4'::jsonb,'5'::jsonb,'6'::jsonb,'7'::jsonb,'8'::jsonb,'9'::jsonb,'10'::jsonb)) IS TRUE),
    model VARCHAR(100) NOT NULL CHECK(model ~ '^gemini-[A-Za-z0-9._-]{1,80}$'),
    state VARCHAR(20) NOT NULL CHECK(state IN ('QUEUED','RUNNING','WAITING_REVIEW','APPROVED','REJECTED','NEEDS_INPUT','FAILED','CANCELED')),
    deadline TIMESTAMPTZ NOT NULL,
    attempt INTEGER NOT NULL DEFAULT 0 CHECK(attempt BETWEEN 0 AND 2),
    lease_token UUID,
    lease_until TIMESTAMPTZ,
    current_version INTEGER CHECK(current_version BETWEEN 1 AND 100),
    error_code VARCHAR(64) CHECK(error_code ~ '^[A-Z_]{1,64}$'),
    idempotency_key VARCHAR(100) NOT NULL CHECK(idempotency_key ~ '^[A-Za-z0-9._:-]{1,100}$'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(id,guru_id),
    UNIQUE(guru_id,idempotency_key),
    FOREIGN KEY(source_id,guru_id) REFERENCES agent_source(id,guru_id),
    CHECK ((state='RUNNING' AND lease_token IS NOT NULL AND lease_until IS NOT NULL AND attempt>0)
        OR (state<>'RUNNING' AND lease_token IS NULL AND lease_until IS NULL)),
    CHECK ((state IN ('WAITING_REVIEW','APPROVED','REJECTED'))=(current_version IS NOT NULL)),
    CHECK (deadline>created_at)
);
CREATE UNIQUE INDEX uq_agent_active_owner ON agent_run(guru_id) WHERE state IN ('QUEUED','RUNNING');
CREATE INDEX idx_agent_run_source_owner ON agent_run(source_id,guru_id);
CREATE INDEX idx_agent_run_owner_time ON agent_run(guru_id,created_at DESC,id);
CREATE INDEX idx_agent_run_claim ON agent_run(state,lease_until,created_at,id) WHERE state IN ('QUEUED','RUNNING');
CREATE INDEX idx_agent_run_daily ON agent_run(created_at);

CREATE TABLE agent_step (
    run_id UUID NOT NULL REFERENCES agent_run(id),
    attempt INTEGER NOT NULL CHECK(attempt BETWEEN 1 AND 2),
    ordinal INTEGER NOT NULL CHECK(ordinal BETWEEN 1 AND 12),
    call_id VARCHAR(32) NOT NULL CHECK(call_id=attempt::text||':'||ordinal::text),
    tool_name VARCHAR(32) NOT NULL CHECK(tool_name IN ('read_source','extract_text','generate_draft','validate_draft','revise_draft','save_pending')),
    outcome VARCHAR(64) NOT NULL CHECK(outcome ~ '^[A-Z_]{1,64}$'),
    duration_ms BIGINT NOT NULL CHECK(duration_ms>=0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(run_id,attempt,ordinal),
    UNIQUE(run_id,call_id)
);

CREATE TABLE agent_extraction (
    id UUID PRIMARY KEY,
    run_id UUID NOT NULL UNIQUE,
    guru_id BIGINT NOT NULL,
    source_sha256 VARCHAR(64) NOT NULL CHECK(source_sha256 ~ '^[0-9a-f]{64}$'),
    mode VARCHAR(5) NOT NULL CHECK(mode IN ('LOCAL','OCR')),
    sections JSONB NOT NULL CHECK(jsonb_typeof(sections)='array' AND jsonb_array_length(sections) BETWEEN 1 AND 200),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(id,run_id,guru_id),
    FOREIGN KEY(run_id,guru_id) REFERENCES agent_run(id,guru_id)
);
CREATE INDEX idx_agent_extraction_run_owner ON agent_extraction(run_id,guru_id);

CREATE TABLE agent_draft (
    id UUID NOT NULL,
    run_id UUID NOT NULL,
    guru_id BIGINT NOT NULL,
    extraction_id UUID NOT NULL,
    version INTEGER NOT NULL CHECK(version BETWEEN 1 AND 100),
    content JSONB NOT NULL CHECK(jsonb_typeof(content)='array' AND jsonb_array_length(content)<=10),
    content_hash VARCHAR(64) NOT NULL CHECK(content_hash ~ '^[0-9a-f]{64}$'),
    validation JSONB NOT NULL CHECK(jsonb_typeof(validation)='array' AND jsonb_array_length(validation)<=100),
    status VARCHAR(20) NOT NULL CHECK(status IN ('INVALID','SUPERSEDED','WAITING_REVIEW','APPROVED','REJECTED')),
    reviewed_by BIGINT CHECK(reviewed_by=guru_id),
    reviewed_at TIMESTAMPTZ,
    review_decision VARCHAR(10) CHECK(review_decision IN ('APPROVED','REJECTED')),
    review_note VARCHAR(500),
    edit_note VARCHAR(500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(id,version),
    UNIQUE(run_id,version),
    FOREIGN KEY(run_id,guru_id) REFERENCES agent_run(id,guru_id),
    FOREIGN KEY(extraction_id,run_id,guru_id) REFERENCES agent_extraction(id,run_id,guru_id),
    CHECK ((status='INVALID' AND jsonb_array_length(validation)>0)
        OR (status<>'INVALID' AND jsonb_array_length(validation)=0 AND jsonb_array_length(content)>=1)),
    CHECK ((reviewed_by IS NULL)=(reviewed_at IS NULL)),
    CHECK ((reviewed_by IS NULL)=(review_decision IS NULL)),
    CHECK (review_note IS NULL OR review_decision IS NOT NULL),
    CHECK (status NOT IN ('APPROVED','REJECTED') OR (review_decision IS NOT NULL AND review_decision=status)),
    CHECK (status IN ('APPROVED','REJECTED','SUPERSEDED') OR review_decision IS NULL)
);
CREATE INDEX idx_agent_draft_run_owner ON agent_draft(run_id,guru_id);
CREATE INDEX idx_agent_draft_extraction ON agent_draft(extraction_id,run_id,guru_id);
ALTER TABLE agent_run ADD CONSTRAINT agent_run_current_version_fk
    FOREIGN KEY(id,current_version) REFERENCES agent_draft(run_id,version);
CREATE INDEX idx_agent_run_current_version ON agent_run(id,current_version);

-- Supabase API roles cannot access private teacher content, even via direct PostgREST.
DO $$ DECLARE table_name TEXT; api_role TEXT; BEGIN
  FOREACH table_name IN ARRAY ARRAY['agent_source','agent_run','agent_step','agent_extraction','agent_draft'] LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY',current_schema(),table_name);
    EXECUTE format('REVOKE ALL ON %I.%I FROM PUBLIC',current_schema(),table_name);
    FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
        EXECUTE format('REVOKE ALL ON %I.%I FROM %I',current_schema(),table_name,api_role);
      END IF;
    END LOOP;
  END LOOP;
END $$;
