-- NACOS EVote: complete secure student onboarding prerequisites.
-- Additive migration. Review and test on staging before production.
BEGIN;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS email_verified_by_admin_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_verified_by_admin_id uuid;

CREATE TABLE IF NOT EXISTS public.student_registration_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  matric_no text NOT NULL,
  email text NOT NULL,
  department text NOT NULL,
  level text NOT NULL DEFAULT 'ND I',
  id_card_path text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  rejection_reason text,
  reviewed_by uuid REFERENCES auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT student_registration_requests_email_nonempty CHECK (length(trim(email)) > 3),
  CONSTRAINT student_registration_requests_matric_nonempty CHECK (length(trim(matric_no)) > 2)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_student_registration_pending_matric
  ON public.student_registration_requests (lower(trim(matric_no)))
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_student_registration_status_created
  ON public.student_registration_requests (status, created_at DESC);

ALTER TABLE public.student_registration_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.student_registration_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.student_registration_requests TO authenticated;

DROP POLICY IF EXISTS student_registration_admin_read ON public.student_registration_requests;
CREATE POLICY student_registration_admin_read
  ON public.student_registration_requests
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- The bucket is private. Uploads are performed by the authenticated upload Edge
-- Function using the service role after validating the caller's JWT.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('student-id-cards', 'student-id-cards', false, 5242880,
        ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

DROP POLICY IF EXISTS student_id_cards_admin_read ON storage.objects;
CREATE POLICY student_id_cards_admin_read
  ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'student-id-cards' AND public.is_admin());

-- Auth metadata is supplied by the registration page. Legacy account claims
-- deliberately do not set nacos_registration=true and therefore do not create
-- a second registration request.
CREATE OR REPLACE FUNCTION public.create_nacos_student_registration_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_meta jsonb := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
  v_matric text := trim(COALESCE(v_meta->>'matric_no', ''));
  v_name text := trim(COALESCE(v_meta->>'full_name', ''));
  v_department text := trim(COALESCE(v_meta->>'department', ''));
  v_level text := COALESCE(NULLIF(trim(v_meta->>'level'), ''), 'ND I');
BEGIN
  IF v_meta->>'nacos_registration' IS DISTINCT FROM 'true' THEN
    RETURN NEW;
  END IF;

  IF NEW.email IS NULL OR length(trim(NEW.email)) < 4
     OR v_matric = '' OR v_name = '' OR v_department = '' THEN
    RAISE EXCEPTION 'Student registration details are incomplete.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.users u
    WHERE lower(trim(u.matric_no)) = lower(v_matric)
      AND u.status <> 'rejected'
  ) THEN
    RAISE EXCEPTION 'This matric number is already registered. Use the legacy account claim process if you already have an account.';
  END IF;

  INSERT INTO public.student_registration_requests
    (auth_user_id, full_name, matric_no, email, department, level)
  VALUES
    (NEW.id, v_name, v_matric, lower(trim(NEW.email)), v_department, v_level);

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.create_nacos_student_registration_request() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created_nacos_registration ON auth.users;
CREATE TRIGGER on_auth_user_created_nacos_registration
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.create_nacos_student_registration_request();

-- Authenticated student status lookup. Returns the approved/legacy public
-- profile when linked; otherwise returns the pending/rejected request projection.
CREATE OR REPLACE FUNCTION public.get_my_registration_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email_confirmed_at timestamptz;
  v_profile jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT au.email_confirmed_at
    INTO v_email_confirmed_at
    FROM auth.users au
   WHERE au.id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Authenticated user was not found.' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'id', u.id,
    'auth_user_id', u.auth_user_id,
    'full_name', u.full_name,
    'matric_no', u.matric_no,
    'email', u.email,
    'department', u.department,
    'level', u.level,
    'role', u.role,
    'status', u.status,
    'id_card_url', u.id_card_url,
    'rejection_reason', u.rejection_reason,
    'created_at', u.created_at,
    'email_confirmed', v_email_confirmed_at IS NOT NULL,
    'email_confirmed_at', v_email_confirmed_at,
    'email_verified_by_admin_at', u.email_verified_by_admin_at
  ) INTO v_profile
  FROM public.users u
  WHERE u.auth_user_id = v_uid
  LIMIT 1;

  IF v_profile IS NOT NULL THEN
    RETURN v_profile;
  END IF;

  SELECT jsonb_build_object(
    'id', r.auth_user_id,
    'auth_user_id', r.auth_user_id,
    'full_name', r.full_name,
    'matric_no', r.matric_no,
    'email', r.email,
    'department', r.department,
    'level', r.level,
    'role', 'student',
    'status', r.status,
    'id_card_url', r.id_card_path,
    'rejection_reason', r.rejection_reason,
    'created_at', (extract(epoch from r.created_at) * 1000)::bigint,
    'email_confirmed', v_email_confirmed_at IS NOT NULL,
    'email_confirmed_at', v_email_confirmed_at,
    'email_verified_by_admin_at', NULL
  )
  INTO v_profile
  FROM public.student_registration_requests r
  WHERE r.auth_user_id = v_uid
  LIMIT 1;

  RETURN v_profile;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_registration_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_registration_status() TO authenticated;

-- Private resolver used only by the student-login Edge Function's service role.
CREATE OR REPLACE FUNCTION public.resolve_student_login_email_internal(p_matric_no text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_matric_no text := lower(trim(COALESCE(p_matric_no, '')));
  v_email text;
BEGIN
  IF v_matric_no = '' OR length(v_matric_no) < 3 THEN
    RETURN NULL;
  END IF;

  SELECT lower(trim(u.email))
    INTO v_email
    FROM public.users u
   WHERE lower(trim(u.matric_no)) = v_matric_no
     AND u.auth_user_id IS NOT NULL
     AND u.email IS NOT NULL
     AND trim(u.email) ~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     AND u.role = 'student'
   LIMIT 1;

  IF v_email IS NOT NULL THEN
    RETURN v_email;
  END IF;

  -- New accounts have a registration request before an approved public.users
  -- profile exists. Resolve their current Auth email for matric-based login.
  SELECT lower(trim(au.email))
    INTO v_email
    FROM public.student_registration_requests r
    JOIN auth.users au ON au.id = r.auth_user_id
   WHERE lower(trim(r.matric_no)) = v_matric_no
     AND au.email IS NOT NULL
     AND trim(au.email) ~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
   ORDER BY (r.status = 'pending') DESC, r.created_at DESC
   LIMIT 1;

  RETURN v_email;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_student_login_email_internal(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_student_login_email_internal(text) TO service_role;

-- Administrator rejection endpoint for pending requests.
CREATE OR REPLACE FUNCTION public.reject_student_registration(
  p_request_id uuid,
  p_reason text DEFAULT 'Registration could not be verified.'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_request public.student_registration_requests%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator permission required.' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(trim(p_reason), '') IS NULL THEN
    RAISE EXCEPTION 'A non-empty rejection reason is required.' USING ERRCODE = '22023';
  END IF;

  SELECT *
    INTO v_request
    FROM public.student_registration_requests
   WHERE id = p_request_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending registration request not found.';
  END IF;
  IF v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'Pending registration request not found.';
  END IF;

  UPDATE public.student_registration_requests
     SET status = 'rejected',
         rejection_reason = trim(p_reason),
         reviewed_by = v_admin,
         reviewed_at = now()
   WHERE id = p_request_id
     AND status = 'pending'
  RETURNING * INTO v_request;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending registration request not found.';
  END IF;

  RETURN jsonb_build_object('id', v_request.id, 'status', v_request.status);
END;
$$;

REVOKE ALL ON FUNCTION public.reject_student_registration(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_student_registration(uuid, text) TO authenticated;

COMMIT;
