DO $$ DECLARE api_role text; BEGIN
  IF (SELECT count(*) FROM agent_run WHERE state='FAILED' AND error_code='AGENT_UPGRADE_RESTART' AND lease_token IS NULL AND lease_until IS NULL)<>2 THEN
    RAISE EXCEPTION 'Legacy active runs not safely invalidated';
  END IF;
  IF EXISTS(SELECT 1 FROM agent_run WHERE consent_scope<>'LEGACY' OR consented_at IS NOT NULL OR tool_calls_used<>0 OR revisions_used<>0 OR retries_used<>0) THEN
    RAISE EXCEPTION 'Legacy consent/budget incorrectly granted';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM ujian_privat e JOIN agent_draft d
    ON (e.agent_draft_id,e.agent_draft_version,e.guru_id,e.agent_draft_hash)=(d.id,d.version,d.guru_id,d.content_hash)
    WHERE d.review_decision='APPROVED') THEN RAISE EXCEPTION 'Historical exam provenance lost'; END IF;
  IF NOT EXISTS(SELECT 1 FROM agent_step WHERE detail IS NULL) THEN RAISE EXCEPTION 'Legacy trace lost'; END IF;
  IF EXISTS(SELECT 1 FROM pengguna WHERE email_verified_at IS NOT NULL OR verified_email IS NOT NULL) THEN RAISE EXCEPTION 'Legacy email falsely verified'; END IF;
  IF EXISTS(SELECT 1 FROM reset_password WHERE used_at IS NULL) OR NOT EXISTS(SELECT 1 FROM reset_password WHERE used_at IS NOT NULL) THEN RAISE EXCEPTION 'Incorrect legacy reset token handling'; END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='email_verification'::regclass) THEN RAISE EXCEPTION 'Email token RLS missing'; END IF;
  IF EXISTS(SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
    WHERE c.oid='email_verification'::regclass AND a.grantee=0) THEN RAISE EXCEPTION 'PUBLIC has token access'; END IF;
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=api_role) THEN
      IF has_table_privilege(api_role,'email_verification','SELECT,INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'API role can access verification tokens: %',api_role; END IF;
    END IF;
  END LOOP;
  BEGIN
    UPDATE agent_run SET tool_calls_used=13 WHERE id='00000000-0000-0000-0000-000000000210';
    RAISE EXCEPTION 'Tool budget overflow allowed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE agent_run SET revisions_used=3 WHERE id='00000000-0000-0000-0000-000000000210';
    RAISE EXCEPTION 'Revision budget overflow allowed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE agent_run SET retries_used=3 WHERE id='00000000-0000-0000-0000-000000000210';
    RAISE EXCEPTION 'Retry budget overflow allowed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE agent_run SET consent_scope='TEXT_AND_PDF' WHERE id='00000000-0000-0000-0000-000000000210';
    RAISE EXCEPTION 'OCR consent without timestamp allowed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE pengguna SET verified_email='invalid@example.test' WHERE id=900001;
    RAISE EXCEPTION 'Email verification without timestamp allowed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE agent_source SET text_payload=NULL WHERE id='00000000-0000-0000-0000-000000000101';
    RAISE EXCEPTION 'Active text payload removed without archival';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO agent_source(id,guru_id,filename,kind,size_bytes,sha256,pages,provider,text_payload,status,ready_at)
    VALUES('00000000-0000-0000-0000-000000000103',900001,'duplicate.txt','TEXT',3,repeat('a',64),0,'DB',convert_to('abc','UTF8'),'READY',clock_timestamp());
    RAISE EXCEPTION 'Duplicate active hash allowed';
  EXCEPTION WHEN unique_violation THEN NULL; END;
END $$;
UPDATE agent_source SET archived_at=clock_timestamp(),text_payload=NULL WHERE id='00000000-0000-0000-0000-000000000101';
INSERT INTO agent_source(id,guru_id,filename,kind,size_bytes,sha256,pages,provider,text_payload,status,ready_at)
VALUES('00000000-0000-0000-0000-000000000103',900001,'reupload.txt','TEXT',3,repeat('a',64),0,'DB',convert_to('abc','UTF8'),'READY',clock_timestamp());
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM agent_run r JOIN agent_source s ON (r.source_id,r.guru_id)=(s.id,s.guru_id)
    WHERE s.archived_at IS NOT NULL AND s.sha256=repeat('a',64)) THEN RAISE EXCEPTION 'Archived identity lost'; END IF;
  IF NOT EXISTS(SELECT 1 FROM agent_extraction x JOIN agent_run r ON (x.run_id,x.guru_id)=(r.id,r.guru_id)
    WHERE x.source_sha256=repeat('a',64)) THEN RAISE EXCEPTION 'Extraction evidence lost'; END IF;
END $$;
UPDATE agent_step SET detail='Format: TEXT' WHERE run_id='00000000-0000-0000-0000-000000000201';
SELECT 'V19–V22 upgrade and constraint checks passed' AS result;
