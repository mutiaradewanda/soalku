-- Private user-owned avatars; only the authenticated application API may access them.
SET LOCAL lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS foto_profil (
    pengguna_id BIGINT PRIMARY KEY REFERENCES pengguna(id) ON DELETE CASCADE,
    gambar BYTEA NOT NULL CHECK (octet_length(gambar) BETWEEN 1 AND 65536),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE foto_profil ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON foto_profil FROM PUBLIC;
DO $$ DECLARE api_role TEXT; BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
            EXECUTE format('REVOKE ALL ON %I.foto_profil FROM %I',current_schema(),api_role);
        END IF;
    END LOOP;
END $$;
