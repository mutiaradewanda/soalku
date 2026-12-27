-- Operator template only: run in the Supabase SQL editor as the authorized project owner.
-- Replace all placeholder values. Only an IDENTITY-CHECKED teacher should be VERIFIED.
-- This script intentionally fails until placeholders are replaced. Never paste sensitive evidence.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $$
DECLARE
    target_id BIGINT := 0; -- exact pengguna.id from the verified profile
    expected_identity TEXT := 'REPLACE_WITH_CHECKED_IDENTITY';
    decision TEXT := 'REPLACE_WITH_VERIFIED_OR_REJECTED_OR_PENDING';
    reviewer TEXT := 'REPLACE_WITH_OPERATOR_NAME';
    reason TEXT := 'REPLACE_WITH_NON_SENSITIVE_REASON';
    current_identity TEXT;
BEGIN
    IF target_id<=0 OR btrim(expected_identity)='' OR expected_identity LIKE 'REPLACE_%' OR reviewer LIKE 'REPLACE_%' OR reason LIKE 'REPLACE_%'
       OR decision NOT IN ('VERIFIED','REJECTED','PENDING') THEN
        RAISE EXCEPTION 'Fill in all reviewed values first';
    END IF;
    PERFORM 1 FROM soalku.pengguna WHERE id=target_id AND role='MENTOR' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Teacher not found'; END IF;
    SELECT identitas INTO current_identity FROM soalku.profil_pengguna WHERE pengguna_id=target_id;
    IF current_identity IS DISTINCT FROM expected_identity THEN RAISE EXCEPTION 'Identity changed or does not match'; END IF;
    UPDATE soalku.pengguna SET guru_verifikasi=decision WHERE id=target_id;
    INSERT INTO soalku.verifikasi_guru_audit(guru_id,status,reviewed_by,alasan) VALUES (target_id,decision,reviewer,reason);
END $$;
COMMIT;
