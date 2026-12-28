-- Stop application traffic. Never silently discard saved profile photos.
DO $$ BEGIN
    IF current_schema() !~ '^soalku($|_)' THEN RAISE EXCEPTION 'Select the intended SoalKu schema first'; END IF;
    IF EXISTS (SELECT 1 FROM flyway_schema_history WHERE version::numeric > 14) THEN RAISE EXCEPTION 'Roll back later migrations first'; END IF;
    IF to_regclass(format('%I.foto_profil',current_schema())) IS NOT NULL THEN
        LOCK TABLE foto_profil IN ACCESS EXCLUSIVE MODE;
        IF EXISTS (SELECT 1 FROM foto_profil) THEN RAISE EXCEPTION 'Saved avatars exist; preserve them before rollback'; END IF;
        DROP TABLE foto_profil;
    END IF;
    DELETE FROM flyway_schema_history WHERE version='14';
END $$;
