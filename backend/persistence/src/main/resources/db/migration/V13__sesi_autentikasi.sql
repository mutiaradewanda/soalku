-- Refresh secrets are opaque; PostgreSQL stores only SHA-256 digests.
SET LOCAL lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS sesi_autentikasi (
    id UUID PRIMARY KEY,
    pengguna_id BIGINT NOT NULL REFERENCES pengguna(id) ON DELETE CASCADE,
    role VARCHAR(10) NOT NULL CHECK (role IN ('SISWA','MENTOR')),
    token_version BIGINT NOT NULL CHECK (token_version >= 0),
    token_digest CHAR(64) NOT NULL UNIQUE CHECK (token_digest ~ '^[a-f0-9]{64}$'),
    previous_digest CHAR(64) CHECK (previous_digest ~ '^[a-f0-9]{64}$'),
    rotated_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ NOT NULL,
    absolute_expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    CHECK (expires_at > created_at AND expires_at <= absolute_expires_at),
    CHECK ((previous_digest IS NULL) = (rotated_at IS NULL)),
    CHECK (rotated_at IS NULL OR rotated_at >= created_at),
    CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);
CREATE INDEX IF NOT EXISTS idx_sesi_autentikasi_pengguna ON sesi_autentikasi(pengguna_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_sesi_autentikasi_expiry ON sesi_autentikasi(expires_at);
ALTER TABLE sesi_autentikasi ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sesi_autentikasi FROM PUBLIC;
DO $$ DECLARE api_role TEXT; BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL ON %I.sesi_autentikasi FROM %I',current_schema(),api_role);
    END IF;
  END LOOP;
END $$;
