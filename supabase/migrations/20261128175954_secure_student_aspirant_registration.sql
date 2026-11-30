-- The previous public lookup returned student email addresses. Matric resolution
-- now happens only inside the service-role student-login Edge Function.
DO $$
BEGIN
  IF to_regprocedure('public.resolve_login_identifier(text)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.resolve_login_identifier(text) FROM PUBLIC, anon, authenticated';
  END IF;
END;
$$;

-- Aspirant applications must come from the authenticated, confirmed student and
-- must use a profile that an administrator has approved and verified.
CREATE OR REPLACE FUNCTION public.register_aspirant_application(
    p_auth_user_id UUID,
    p_full_name TEXT,
    p_matric_no TEXT,
    p_department TEXT,
    p_level TEXT,
    p_position TEXT,
    p_cgpa TEXT,
    p_manifesto TEXT,
    p_passport_url TEXT,
    p_result_url TEXT,
    p_address TEXT,
    p_phone TEXT,
    p_election_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_student RECORD;
    v_election RECORD;
    v_saved RECORD;
    v_email_confirmed BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT email_confirmed_at IS NOT NULL
      INTO v_email_confirmed
      FROM auth.users
     WHERE id = v_uid;
    IF NOT COALESCE(v_email_confirmed, FALSE) THEN
        RAISE EXCEPTION 'Confirm your email before applying as an aspirant.';
    END IF;

    SELECT * INTO v_student
      FROM public.users
     WHERE auth_user_id = v_uid
     LIMIT 1;
    IF NOT FOUND
       OR v_student.role <> 'student'
       OR v_student.status <> 'approved'
       OR v_student.email_verified_by_admin_at IS NULL
       OR v_student.email_verified_by_admin_id IS NULL THEN
        RAISE EXCEPTION 'Approved, administrator-verified student account required.';
    END IF;

    IF LOWER(TRIM(v_student.matric_no)) <> LOWER(TRIM(COALESCE(p_matric_no, ''))) THEN
        RAISE EXCEPTION 'Submitted matric number does not match authenticated student.';
    END IF;
    IF p_election_id IS NULL OR TRIM(p_election_id) = '' THEN
        RAISE EXCEPTION 'Target election ID is required.';
    END IF;

    SELECT * INTO v_election
      FROM public.elections
     WHERE id = p_election_id;
    IF NOT FOUND
       OR COALESCE(v_election.aspirant_registration_open, FALSE) = FALSE
       OR v_election.status IN ('closed', 'archived') THEN
        RAISE EXCEPTION 'Aspirant registration is closed for this election.';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.positions
         WHERE election_id = p_election_id
           AND LOWER(TRIM(name)) = LOWER(TRIM(p_position))
    ) THEN
        RAISE EXCEPTION 'Selected position is not available in this election.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.aspirants
         WHERE election_id = p_election_id
           AND LOWER(TRIM(matric_no)) = LOWER(TRIM(v_student.matric_no))
    ) THEN
        RAISE EXCEPTION 'An application already exists for this election.';
    END IF;

    INSERT INTO public.aspirants (
        full_name, matric_no, department, level, position, cgpa, manifesto,
        passport_url, result_url, address, phone, status, payment_status,
        payment_receipt_url, election_id, created_at
    ) VALUES (
        v_student.full_name, v_student.matric_no, v_student.department, v_student.level,
        p_position, p_cgpa, p_manifesto, p_passport_url, p_result_url,
        COALESCE(p_address, ''), COALESCE(p_phone, ''), 'pending', 'unpaid', NULL,
        p_election_id, (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
    ) RETURNING * INTO v_saved;

    RETURN to_jsonb(v_saved);
END;
$$;

REVOKE ALL ON FUNCTION public.register_aspirant_application(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_aspirant_application(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
    TO authenticated;
