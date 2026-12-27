-- Stop application traffic first. Do not remove active login sessions silently.
DO $$ BEGIN
  IF current_schema() !~ '^soalku($|_)' THEN RAISE EXCEPTION 'Select the intended SoalKu schema first'; END IF;
  IF EXISTS (SELECT 1 FROM flyway_schema_history WHERE version::numeric > 13) THEN RAISE EXCEPTION 'Roll back later migrations first'; END IF;
  IF to_regclass(format('%I.sesi_autentikasi',current_schema())) IS NOT NULL THEN
    LOCK TABLE sesi_autentikasi IN ACCESS EXCLUSIVE MODE;
    IF EXISTS (SELECT 1 FROM sesi_autentikasi WHERE revoked_at IS NULL AND expires_at > now()) THEN
      RAISE EXCEPTION 'Active sessions exist; revoke them explicitly before rollback (users must sign in again)';
    END IF;
    DROP TABLE sesi_autentikasi;
  END IF;
  DELETE FROM flyway_schema_history WHERE version='13';
END $$;
