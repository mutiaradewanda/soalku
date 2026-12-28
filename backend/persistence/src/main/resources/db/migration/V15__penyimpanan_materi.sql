-- Existing file paths remain local. New cloud uploads explicitly record SUPABASE.
SET LOCAL lock_timeout = '3s';
ALTER TABLE materi ADD COLUMN IF NOT EXISTS storage_provider VARCHAR(10) NOT NULL DEFAULT 'LOCAL';
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='materi_storage_provider_check' AND conrelid='materi'::regclass) THEN
        ALTER TABLE materi ADD CONSTRAINT materi_storage_provider_check CHECK (storage_provider IN ('LOCAL','SUPABASE'));
    END IF;
END $$;

-- Browser uploads use scoped, short-lived Storage URLs; this durable ledger owns the original.
CREATE TABLE IF NOT EXISTS modul_berkas_sumber (
    id UUID PRIMARY KEY,
    pengguna_id BIGINT NOT NULL,
    modul_id BIGINT NOT NULL CHECK (modul_id > 0),
    nama_file VARCHAR(255) NOT NULL,
    ukuran INTEGER NOT NULL CHECK (ukuran BETWEEN 1 AND 10485760),
    sha256 CHAR(64) NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
    object_key TEXT NOT NULL UNIQUE CHECK (object_key IN (
        'workspace/'||pengguna_id||'/'||modul_id||'/'||id||'/original.pdf',
        'workspace/'||pengguna_id||'/'||modul_id||'/'||id||'/original.docx'
    )),
    status VARCHAR(16) NOT NULL CHECK (status IN ('PENDING','ATTACHED','DELETE_PENDING')),
    expires_at TIMESTAMPTZ NOT NULL,
    cleanup_after TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(pengguna_id,modul_id,id)
);
ALTER TABLE modul_belajar_pribadi ADD COLUMN IF NOT EXISTS sumber_berkas_id UUID;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='modul_sumber_owner_fk' AND conrelid='modul_belajar_pribadi'::regclass) THEN
        ALTER TABLE modul_belajar_pribadi ADD CONSTRAINT modul_sumber_owner_fk
            FOREIGN KEY (pengguna_id,id,sumber_berkas_id) REFERENCES modul_berkas_sumber(pengguna_id,modul_id,id);
    END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_modul_sumber_cleanup ON modul_berkas_sumber(status,cleanup_after,expires_at);
ALTER TABLE modul_berkas_sumber ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON modul_berkas_sumber FROM PUBLIC;
DO $$ DECLARE api_role TEXT; BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
            EXECUTE format('REVOKE ALL ON %I.modul_berkas_sumber FROM %I',current_schema(),api_role);
        END IF;
    END LOOP;
END $$;
