-- ==============================================================================
-- NACOS E-VOTING SYSTEM — STEP 05: AUTHENTICATION & LEAST-PRIVILEGE RLS
-- ==============================================================================
-- ******************************************************************************
-- STAGING / PRODUCTION ROLLOUT PREREQUISITE WARNING (READ BEFORE EXECUTING!):
-- ******************************************************************************
-- Live production currently has 362 rows in public.users and ZERO rows in
-- auth.users (and zero emails). Enabling strict auth.uid() RLS locks out
-- direct table writes for unauthenticated callers immediately.
--
-- REQUIRED TWO-STAGE DEPLOYMENT SEQUENCE:
-- 1. TEST ON STAGING FIRST (`STAGING_SUPABASE_URL` via `npm run test:staging`).
-- 2. BEFORE OR IMMEDIATELY AFTER RUNNING THIS SCRIPT ON PRODUCTION:
--    a) Have existing admins sign up/link or provision an auth.users record for
--       each admin, grant `raw_app_meta_data = '{"role": "admin"}'` via Supabase
--       SQL Editor / Admin API, and link `public.users.auth_user_id`.
--    b) Existing students can self-migrate cleanly via the "Claim Legacy
--       Account" workflow in Login.tsx (`verify_legacy_account_claim` +
--       `complete_legacy_account_link` RPCs remain callable by `anon`).
--
-- Admin bootstrap SQL template (run with actual admin email/UUID):
--   UPDATE auth.users
--   SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
--   WHERE email = 'admin@nacos-fpb.edu.ng';
--
--   UPDATE public.users
--   SET auth_user_id = (SELECT id FROM auth.users WHERE email = 'admin@nacos-fpb.edu.ng' LIMIT 1),
--       email = 'admin@nacos-fpb.edu.ng',
--       password_hash = NULL
--   WHERE matric_no = 'admin' AND role = 'admin';
-- ******************************************************************************

BEGIN;

GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- ==============================================================================
-- 1. RESET TABLE & COLUMN PRIVILEGES (Principle of Least Privilege)
-- ==============================================================================
REVOKE ALL ON public.elections FROM anon, authenticated;
REVOKE ALL ON public.election_settings FROM anon, authenticated;
REVOKE ALL ON public.positions FROM anon, authenticated;
REVOKE ALL ON public.candidates FROM anon, authenticated;
REVOKE ALL ON public.aspirants FROM anon, authenticated;
REVOKE ALL ON public.users FROM anon, authenticated;
REVOKE ALL ON public.votes FROM anon, authenticated;
REVOKE ALL ON public.audit_logs FROM anon, authenticated;
REVOKE ALL ON public.departments FROM anon, authenticated;
REVOKE ALL ON public.settings FROM anon, authenticated;
REVOKE ALL ON public.outgoing_executives FROM anon, authenticated;
REVOKE ALL ON public.app_state FROM anon, authenticated;

-- Publicly readable non-PII tables
GRANT SELECT ON public.elections TO anon, authenticated;
GRANT SELECT ON public.election_settings TO anon, authenticated;
GRANT SELECT ON public.positions TO anon, authenticated;
GRANT SELECT ON public.candidates TO anon, authenticated;
GRANT SELECT ON public.departments TO anon, authenticated;
GRANT SELECT ON public.outgoing_executives TO anon, authenticated;

-- Admin write grants on public configuration tables (enforced via RLS is_admin())
GRANT INSERT, UPDATE, DELETE ON public.elections TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.election_settings TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.positions TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.candidates TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.departments TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.outgoing_executives TO authenticated;

-- public.users: NEVER grant password_hash; NEVER grant anon direct SELECT/WRITE
GRANT SELECT (
    id, auth_user_id, full_name, matric_no, email, department, level,
    role, status, id_card_url, rejection_reason, created_at
) ON public.users TO authenticated;
GRANT UPDATE (status, rejection_reason, full_name, department, level) ON public.users TO authenticated;

-- public.aspirants: authenticated only (anon uses register_aspirant_application RPC)
GRANT SELECT, UPDATE, DELETE ON public.aspirants TO authenticated;

-- public.votes: IMMUTABLE BALLOT PROTECTION
-- Direct INSERT, UPDATE, and DELETE are REVOKED from ALL client roles.
-- Ballots can ONLY be inserted via cast_vote_atomic() SECURITY DEFINER RPC.
GRANT SELECT ON public.votes TO authenticated;

-- public.audit_logs: APPEND-ONLY BY ADMIN (no UPDATE/DELETE)
GRANT SELECT, INSERT ON public.audit_logs TO authenticated;

-- public.settings & public.app_state: authenticated/admin only
GRANT SELECT ON public.settings TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.settings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.app_state TO authenticated;

-- ==============================================================================
-- 2. ENABLE ROW LEVEL SECURITY ON ALL 12 PUBLIC TABLES
-- ==============================================================================
ALTER TABLE public.elections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.election_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aspirants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outgoing_executives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_state ENABLE ROW LEVEL SECURITY;

-- ==============================================================================
-- 3. DROP ANY PRE-EXISTING PERMISSIVE / LEGACY POLICIES
-- ==============================================================================
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT schemaname, tablename, policyname
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename IN (
            'elections', 'election_settings', 'positions', 'candidates', 'aspirants',
            'users', 'votes', 'audit_logs', 'departments', 'settings',
            'outgoing_executives', 'app_state'
          )
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', r.policyname, r.schemaname, r.tablename);
    END LOOP;
END $$;

-- ==============================================================================
-- 4. LEAST-PRIVILEGE POLICIES ACROSS ALL 12 TABLES
-- ==============================================================================

-- (1) public.elections
CREATE POLICY "elections_public_read_non_draft"
    ON public.elections FOR SELECT
    TO anon, authenticated
    USING (status IN ('scheduled', 'live', 'closed', 'archived') OR public.is_admin());

CREATE POLICY "elections_admin_insert"
    ON public.elections FOR INSERT
    TO authenticated
    WITH CHECK (public.is_admin());

CREATE POLICY "elections_admin_update"
    ON public.elections FOR UPDATE
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

CREATE POLICY "elections_admin_delete"
    ON public.elections FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- (2) public.election_settings
CREATE POLICY "election_settings_public_read_non_draft"
    ON public.election_settings FOR SELECT
    TO anon, authenticated
    USING (
        public.is_admin()
        OR EXISTS (
            SELECT 1 FROM public.elections e
            WHERE e.id = election_settings.election_id
              AND e.status IN ('scheduled', 'live', 'closed', 'archived')
        )
    );

CREATE POLICY "election_settings_admin_write"
    ON public.election_settings FOR ALL
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- (3) public.positions
CREATE POLICY "positions_public_read_non_draft"
    ON public.positions FOR SELECT
    TO anon, authenticated
    USING (
        public.is_admin()
        OR EXISTS (
            SELECT 1 FROM public.elections e
            WHERE e.id = positions.election_id
              AND e.status IN ('scheduled', 'live', 'closed', 'archived')
        )
    );

CREATE POLICY "positions_admin_write"
    ON public.positions FOR ALL
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- (4) public.candidates
CREATE POLICY "candidates_public_read_non_draft"
    ON public.candidates FOR SELECT
    TO anon, authenticated
    USING (
        public.is_admin()
        OR EXISTS (
            SELECT 1 FROM public.elections e
            WHERE e.id = candidates.election_id
              AND e.status IN ('scheduled', 'live', 'closed', 'archived')
        )
    );

CREATE POLICY "candidates_admin_write"
    ON public.candidates FOR ALL
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- (5) public.departments
CREATE POLICY "departments_public_read"
    ON public.departments FOR SELECT
    TO anon, authenticated
    USING (true);

CREATE POLICY "departments_admin_write"
    ON public.departments FOR ALL
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- (6) public.outgoing_executives
CREATE POLICY "outgoing_executives_public_read"
    ON public.outgoing_executives FOR SELECT
    TO anon, authenticated
    USING (true);

CREATE POLICY "outgoing_executives_admin_write"
    ON public.outgoing_executives FOR ALL
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- (7) public.users (students see ONLY their own row; admins see/approve all)
CREATE POLICY "users_read_self_or_admin"
    ON public.users FOR SELECT
    TO authenticated
    USING (auth_user_id = auth.uid() OR public.is_admin());

CREATE POLICY "users_admin_update"
    ON public.users FOR UPDATE
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- (8) public.aspirants (students read own profile & upload receipt; admins manage all)
CREATE POLICY "aspirants_read_own_or_admin"
    ON public.aspirants FOR SELECT
    TO authenticated
    USING (
        public.is_admin()
        OR LOWER(TRIM(matric_no)) = (
            SELECT LOWER(TRIM(u.matric_no))
            FROM public.users u
            WHERE u.auth_user_id = auth.uid()
            LIMIT 1
        )
    );

CREATE POLICY "aspirants_student_upload_payment"
    ON public.aspirants FOR UPDATE
    TO authenticated
    USING (
        status = 'pending'
        AND payment_status IN ('unpaid', 'pending')
        AND LOWER(TRIM(matric_no)) = (
            SELECT LOWER(TRIM(u.matric_no))
            FROM public.users u
            WHERE u.auth_user_id = auth.uid()
            LIMIT 1
        )
    )
    WITH CHECK (
        status = 'pending'
        AND payment_status = 'pending'
    );

CREATE POLICY "aspirants_admin_all"
    ON public.aspirants FOR ALL
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- (9) public.votes (student reads ONLY own votes; admin reads all; direct writes blocked)
CREATE POLICY "votes_read_own_or_admin"
    ON public.votes FOR SELECT
    TO authenticated
    USING (student_id::TEXT = public.current_app_user_id() OR public.is_admin());

-- (10) public.audit_logs (admin append & read only)
CREATE POLICY "audit_logs_admin_read"
    ON public.audit_logs FOR SELECT
    TO authenticated
    USING (public.is_admin());

CREATE POLICY "audit_logs_admin_insert"
    ON public.audit_logs FOR INSERT
    TO authenticated
    WITH CHECK (public.is_admin());

-- (11) public.settings (legacy row — authenticated read, admin manage)
CREATE POLICY "settings_authenticated_read"
    ON public.settings FOR SELECT
    TO authenticated
    USING (true);

CREATE POLICY "settings_admin_write"
    ON public.settings FOR ALL
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- (12) public.app_state (admin only)
CREATE POLICY "app_state_admin_only"
    ON public.app_state FOR ALL
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

NOTIFY pgrst, 'reload schema';

COMMIT;
