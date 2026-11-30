CREATE OR REPLACE FUNCTION public.approve_student_registration(p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, storage, pg_temp
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_req record;
  v_auth record;
  v_existing record;
  v_saved record;
  v_now bigint := (EXTRACT(EPOCH FROM NOW()) * 1000)::bigint;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator permission required.';
  END IF;

  SELECT * INTO v_req
    FROM public.student_registration_requests
   WHERE id = p_request_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registration request not found.'; END IF;
  IF v_req.status <> 'pending' THEN RAISE EXCEPTION 'Registration request is no longer pending.'; END IF;
  IF NULLIF(TRIM(v_req.id_card_path), '') IS NULL
     OR v_req.id_card_path !~ ('^' || v_req.auth_user_id::text || '/[^/]+$') THEN
    RAISE EXCEPTION 'A securely uploaded student ID card is required before approval.';
  END IF;

  SELECT id, email, email_confirmed_at, raw_user_meta_data
    INTO v_auth
    FROM auth.users
   WHERE id = v_req.auth_user_id;
  IF NOT FOUND OR v_auth.email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Student must confirm their email before administrator approval.';
  END IF;
  IF LOWER(TRIM(v_auth.email)) <> LOWER(TRIM(v_req.email)) THEN
    RAISE EXCEPTION 'Registration email does not match the authenticated email.';
  END IF;
  IF v_auth.raw_user_meta_data->>'id_card_path' IS DISTINCT FROM v_req.id_card_path THEN
    RAISE EXCEPTION 'ID card path is not associated with the registration Auth user.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM storage.objects
     WHERE bucket_id = 'student-id-cards'
       AND name = v_req.id_card_path
  ) THEN
    RAISE EXCEPTION 'The uploaded student ID card is unavailable.';
  END IF;

  SELECT * INTO v_existing
    FROM public.users
   WHERE LOWER(TRIM(matric_no)) = LOWER(TRIM(v_req.matric_no))
   FOR UPDATE;
  IF FOUND THEN
    IF v_existing.role <> 'student' THEN RAISE EXCEPTION 'Matric number belongs to a non-student account.'; END IF;
    IF v_existing.auth_user_id IS NOT NULL AND v_existing.auth_user_id <> v_req.auth_user_id THEN
      RAISE EXCEPTION 'This legacy student record is already linked to another Auth account.';
    END IF;
    UPDATE public.users
       SET auth_user_id = v_req.auth_user_id,
           email = LOWER(TRIM(v_req.email)),
           email_verified_by_admin_at = NOW(),
           email_verified_by_admin_id = v_admin,
           status = 'approved',
           rejection_reason = NULL,
           full_name = v_req.full_name,
           department = v_req.department,
           level = v_req.level,
           password_hash = NULL,
           id_card_url = v_req.id_card_path
     WHERE id = v_existing.id
     RETURNING * INTO v_saved;
  ELSE
    INSERT INTO public.users (
      auth_user_id, full_name, matric_no, email, department, level, role, status,
      password_hash, id_card_url, rejection_reason, created_at,
      email_verified_by_admin_at, email_verified_by_admin_id
    ) VALUES (
      v_req.auth_user_id, v_req.full_name, v_req.matric_no, LOWER(TRIM(v_req.email)),
      v_req.department, v_req.level, 'student', 'approved', NULL, v_req.id_card_path,
      NULL, v_now, NOW(), v_admin
    ) RETURNING * INTO v_saved;
  END IF;

  UPDATE public.student_registration_requests
     SET status = 'approved', reviewed_by = v_admin, reviewed_at = NOW(), rejection_reason = NULL
   WHERE id = p_request_id;
  RETURN jsonb_build_object('id', v_saved.id, 'auth_user_id', v_saved.auth_user_id,
    'matric_no', v_saved.matric_no, 'status', v_saved.status);
END;
$$;

REVOKE ALL ON FUNCTION public.approve_student_registration(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_student_registration(uuid) TO authenticated;
