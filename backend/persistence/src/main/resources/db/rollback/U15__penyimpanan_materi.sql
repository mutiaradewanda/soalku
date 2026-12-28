-- Stop application traffic. Do not remove the provider marker of cloud materials.
DO $$ BEGIN
    IF current_schema() !~ '^soalku($|_)' THEN RAISE EXCEPTION 'Select the intended SoalKu schema first'; END IF;
    IF EXISTS (SELECT 1 FROM flyway_schema_history WHERE version::numeric > 15) THEN RAISE EXCEPTION 'Roll back later migrations first'; END IF;
    IF to_regclass(format('%I.modul_berkas_sumber',current_schema())) IS NOT NULL THEN
        LOCK TABLE modul_berkas_sumber IN ACCESS EXCLUSIVE MODE;
        IF EXISTS (SELECT 1 FROM modul_berkas_sumber) THEN
            RAISE EXCEPTION 'Cloud source file ledger exists; preserve it and Storage objects';
        END IF;
        ALTER TABLE modul_belajar_pribadi DROP COLUMN IF EXISTS sumber_berkas_id;
        DROP TABLE modul_berkas_sumber;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='materi' AND column_name='storage_provider') THEN
        LOCK TABLE materi IN ACCESS EXCLUSIVE MODE;
        IF EXISTS (SELECT 1 FROM materi WHERE storage_provider='SUPABASE') THEN
            RAISE EXCEPTION 'Cloud material exists; preserve provider and objects';
        END IF;
        ALTER TABLE materi DROP COLUMN storage_provider;
    END IF;
    DELETE FROM flyway_schema_history WHERE version='15';
END $$;
