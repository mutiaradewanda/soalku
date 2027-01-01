SET LOCAL lock_timeout = '3s';
-- Legacy email addresses are not verified by registration, so all start unverified.
ALTER TABLE pengguna ADD COLUMN email_verified_at TIMESTAMPTZ,
    ADD COLUMN verified_email VARCHAR(254),
    ADD CHECK ((email_verified_at IS NULL)=(verified_email IS NULL));
CREATE TABLE email_verification (
    token_digest VARCHAR(64) PRIMARY KEY CHECK(token_digest ~ '^[a-f0-9]{64}$'),
    pengguna_id BIGINT NOT NULL REFERENCES pengguna(id) ON DELETE CASCADE,
    token_version BIGINT NOT NULL CHECK(token_version>=0),
    email VARCHAR(254) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    expires_at TIMESTAMPTZ NOT NULL CHECK(expires_at>created_at),
    used_at TIMESTAMPTZ
);
CREATE INDEX idx_email_verification_owner ON email_verification(pengguna_id);
CREATE INDEX idx_email_verification_expiry ON email_verification(expires_at);
-- Existing reset tokens were issued without proof of ownership.
DELETE FROM reset_password WHERE used_at IS NULL;

ALTER TABLE email_verification ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON email_verification FROM PUBLIC;
DO $$ DECLARE api_role TEXT; BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL ON %I.email_verification FROM %I',current_schema(),api_role);
    END IF;
  END LOOP;
END $$;
