-- Stop the worker/application first. Never remove a source ledger, draft or audit with existing data.
DO $$ BEGIN
 IF current_schema() !~ '^soalku($|_)' THEN RAISE EXCEPTION 'Select intended SoalKu schema'; END IF;
 IF EXISTS (SELECT 1 FROM flyway_schema_history WHERE version::numeric > 17) THEN RAISE EXCEPTION 'Roll back later migrations first'; END IF;
 LOCK TABLE agent_run,agent_source,agent_step,agent_extraction,agent_draft IN ACCESS EXCLUSIVE MODE;
 IF EXISTS(SELECT 1 FROM agent_source) OR EXISTS(SELECT 1 FROM agent_run) OR EXISTS(SELECT 1 FROM agent_step)
    OR EXISTS(SELECT 1 FROM agent_extraction) OR EXISTS(SELECT 1 FROM agent_draft) THEN
    RAISE EXCEPTION 'Agent data exists; disable feature and preserve data';
 END IF;
 ALTER TABLE agent_run DROP CONSTRAINT agent_run_current_version_fk;
 DROP TABLE agent_draft,agent_extraction,agent_step,agent_run,agent_source;
 DELETE FROM flyway_schema_history WHERE version='17';
END $$;
