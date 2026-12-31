-- V17 fixture creates a superseded, previously approved draft; history remains referenceable.
INSERT INTO ujian_privat(id,guru_id,tingkat,mapel,topik,judul,daftar_soal,durasi_menit,mulai_at,tutup_at,
                         agent_draft_id,agent_draft_version,agent_draft_hash)
VALUES ('00000000-0000-0000-0000-000000000601',900001,'SMA','Biologi','Sel','Agent exam','[{}]',15,
        clock_timestamp(),clock_timestamp()+interval '30 minutes',
        '00000000-0000-0000-0000-000000000501',1,repeat('b',64));
DO $$ BEGIN
    IF NOT EXISTS(SELECT 1 FROM ujian_privat WHERE id='00000000-0000-0000-0000-000000000600' AND agent_draft_id IS NULL) THEN
        RAISE EXCEPTION 'Legacy exam was modified or lost';
    END IF;
    BEGIN
        UPDATE ujian_privat SET agent_draft_version=NULL WHERE agent_draft_id IS NOT NULL;
        RAISE EXCEPTION 'Partial provenance accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
        UPDATE ujian_privat SET agent_draft_hash=repeat('f',64) WHERE agent_draft_id IS NOT NULL;
        RAISE EXCEPTION 'Incorrect hash accepted';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    BEGIN
        UPDATE ujian_privat SET guru_id=900002 WHERE agent_draft_id IS NOT NULL;
        RAISE EXCEPTION 'Cross-owner provenance accepted';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    BEGIN
        UPDATE ujian_privat SET agent_draft_version=99 WHERE agent_draft_id IS NOT NULL;
        RAISE EXCEPTION 'Nonexistent version accepted';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    BEGIN
        UPDATE agent_draft SET content_hash=repeat('c',64);
        RAISE EXCEPTION 'Referenced content hash modified';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    IF NOT EXISTS(SELECT 1 FROM ujian_privat e JOIN agent_draft d
        ON (e.agent_draft_id,e.agent_draft_version,e.guru_id,e.agent_draft_hash)=(d.id,d.version,d.guru_id,d.content_hash)
        WHERE d.status='SUPERSEDED' AND d.review_decision='APPROVED') THEN
        RAISE EXCEPTION 'Historical approved version provenance lost';
    END IF;
END $$;
SELECT 'V18 provenance checks passed' AS result;
