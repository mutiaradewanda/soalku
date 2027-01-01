-- Legacy active work and recovery tokens before V19–V22.
INSERT INTO agent_source(id,guru_id,filename,kind,size_bytes,sha256,pages,provider,text_payload,status,ready_at)
VALUES('00000000-0000-0000-0000-000000000102',900002,'legacy.txt','TEXT',3,repeat('c',64),0,'DB',convert_to('xyz','UTF8'),'READY',clock_timestamp());
INSERT INTO agent_run(id,guru_id,source_id,target_json,model,state,deadline,idempotency_key)
VALUES('00000000-0000-0000-0000-000000000210',900001,'00000000-0000-0000-0000-000000000101','{"level":"SMA","subject":"Biologi","topic":"Sel","count":1}','gemini-3.1-flash-lite','QUEUED',clock_timestamp()+interval '5 minutes','legacy-queued');
INSERT INTO agent_run(id,guru_id,source_id,target_json,model,state,deadline,idempotency_key,attempt,lease_token,lease_until)
VALUES('00000000-0000-0000-0000-000000000211',900002,'00000000-0000-0000-0000-000000000102','{"level":"SMA","subject":"Biologi","topic":"Sel","count":1}','gemini-3.1-flash-lite','RUNNING',clock_timestamp()+interval '5 minutes','legacy-running',1,'00000000-0000-0000-0000-000000000310',clock_timestamp()+interval '1 minute');
INSERT INTO reset_password(token_digest,pengguna_id,token_version,expires_at,used_at) VALUES
(repeat('1',64),900001,0,clock_timestamp()+interval '15 minutes',NULL),
(repeat('2',64),900001,0,clock_timestamp()+interval '15 minutes',clock_timestamp());
