-- Executed only inside a new isolated local testing schema.
INSERT INTO pengguna(id,nama,email,password_hash,role) VALUES
 (900001,'Fixture Teacher','agent-a@example.test','fixture','MENTOR'),
 (900002,'Fixture Teacher 2','agent-b@example.test','fixture','MENTOR');
INSERT INTO agent_source(id,guru_id,filename,kind,size_bytes,sha256,pages,provider,text_payload,status,ready_at)
VALUES ('00000000-0000-0000-0000-000000000101',900001,'notes.txt','TEXT',3,repeat('a',64),0,'DB',convert_to('abc','UTF8'),'READY',clock_timestamp());
INSERT INTO agent_run(id,guru_id,source_id,target_json,model,state,deadline,idempotency_key)
VALUES ('00000000-0000-0000-0000-000000000201',900001,'00000000-0000-0000-0000-000000000101',
 '{"level":"SMA","subject":"Biologi","topic":"Sel","count":1}','gemini-3.1-flash-lite','QUEUED',clock_timestamp()+interval '5 minutes','fixture-1');
DO $$ BEGIN
  BEGIN
    INSERT INTO agent_run(id,guru_id,source_id,target_json,model,state,deadline,idempotency_key)
    SELECT '00000000-0000-0000-0000-000000000202',900002,source_id,target_json,model,'QUEUED',deadline,'cross-owner' FROM agent_run;
    RAISE EXCEPTION 'cross-owner source allowed';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN
    INSERT INTO agent_run(id,guru_id,source_id,target_json,model,state,deadline,idempotency_key)
    SELECT '00000000-0000-0000-0000-000000000203',guru_id,source_id,target_json,model,'QUEUED',deadline,'second-active' FROM agent_run;
    RAISE EXCEPTION 'second active run allowed';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    UPDATE agent_run SET state='RUNNING' WHERE id='00000000-0000-0000-0000-000000000201';
    RAISE EXCEPTION 'RUNNING without lease allowed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE agent_run SET state='WAITING_REVIEW' WHERE id='00000000-0000-0000-0000-000000000201';
    RAISE EXCEPTION 'pending without draft allowed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE agent_run SET target_json=jsonb_set(target_json,'{count}','11'::jsonb);
    RAISE EXCEPTION 'invalid question count allowed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname=current_schema() AND c.relname IN('agent_source','agent_run','agent_step','agent_extraction','agent_draft') AND c.relrowsecurity)<>5 THEN
      RAISE EXCEPTION 'RLS missing';
  END IF;
END $$;
UPDATE agent_run SET state='RUNNING',attempt=1,lease_token='00000000-0000-0000-0000-000000000301',lease_until=clock_timestamp()+interval '1 minute'
WHERE id='00000000-0000-0000-0000-000000000201';
INSERT INTO agent_step(run_id,attempt,ordinal,call_id,tool_name,outcome,duration_ms)
VALUES('00000000-0000-0000-0000-000000000201',1,1,'1:1','read_source','OK',4);
DO $$ BEGIN
  BEGIN
    INSERT INTO agent_step(run_id,attempt,ordinal,call_id,tool_name,outcome,duration_ms)
    SELECT run_id,attempt,ordinal,call_id,'read_source','OK',4 FROM agent_step;
    RAISE EXCEPTION 'duplicate call allowed';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO agent_step(run_id,attempt,ordinal,call_id,tool_name,outcome,duration_ms)
    SELECT run_id,attempt,2,'1:2','publish_exam','OK',4 FROM agent_step;
    RAISE EXCEPTION 'publish tool audit allowed';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
INSERT INTO agent_extraction(id,run_id,guru_id,source_sha256,mode,sections)
VALUES('00000000-0000-0000-0000-000000000401','00000000-0000-0000-0000-000000000201',900001,repeat('a',64),'LOCAL',
 '[{"id":"section-1","label":"Materi","text":"Klorofil menyerap cahaya."}]');
INSERT INTO agent_draft(id,run_id,guru_id,extraction_id,version,content,content_hash,validation,status)
VALUES('00000000-0000-0000-0000-000000000501','00000000-0000-0000-0000-000000000201',900001,'00000000-0000-0000-0000-000000000401',1,'[{}]',repeat('b',64),'[]','WAITING_REVIEW');
UPDATE agent_run SET state='WAITING_REVIEW',current_version=1,lease_token=NULL,lease_until=NULL
WHERE id='00000000-0000-0000-0000-000000000201';
DO $$ BEGIN
  BEGIN
    UPDATE agent_draft SET validation='[{"code":"INVALID"}]'::jsonb;
    RAISE EXCEPTION 'invalid draft marked waiting';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE agent_run SET current_version=99;
    RAISE EXCEPTION 'nonexistent current version allowed';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
END $$;
DO $$ BEGIN
  BEGIN
    UPDATE agent_run SET target_json=jsonb_set(target_json,'{subject}','null'::jsonb);
    RAISE EXCEPTION 'null subject allowed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE agent_draft SET status='APPROVED',reviewed_by=900001,reviewed_at=clock_timestamp();
    RAISE EXCEPTION 'approval without durable decision allowed';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO agent_source(id,guru_id,filename,kind,size_bytes,sha256,pages,provider,object_key,status,upload_expires_at)
    VALUES('00000000-0000-0000-0000-000000000102',900001,'wrong.pdf','PDF',20,repeat('d',64),0,'SUPABASE','agent/900002/00000000-0000-0000-0000-000000000102/original.pdf','UPLOADING',clock_timestamp()+interval '2 hours');
    RAISE EXCEPTION 'cross-owner storage key accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
UPDATE agent_draft SET status='APPROVED',review_decision='APPROVED',reviewed_by=900001,reviewed_at=clock_timestamp(),review_note='ok';
UPDATE agent_draft SET status='SUPERSEDED';
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM agent_draft WHERE status='SUPERSEDED' AND review_decision='APPROVED' AND review_note='ok') THEN
    RAISE EXCEPTION 'prior decision lost';
  END IF;
END $$;
SELECT 'V17 invariant checks passed' AS result;
