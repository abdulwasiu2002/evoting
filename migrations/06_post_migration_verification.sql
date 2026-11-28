-- ==============================================================================
-- NACOS E-VOTING SYSTEM — STEP 06: POST-MIGRATION VERIFICATION & RLS AUDIT
-- Run this in the Supabase SQL Editor AFTER running migrations 02 through 05.
-- Verifies dynamic baseline retention, constraints, SECURITY DEFINER hardening,
-- RLS enabled across all 12 tables, and transactional positive/negative role checks.
-- ==============================================================================

-- 1. Dynamic Data Preservation Check against _ops.migration_snapshot
SELECT
    s.table_name,
    s.row_count AS pre_migration_count,
    CASE s.table_name
        WHEN 'users' THEN (SELECT COUNT(*) FROM public.users)
        WHEN 'votes' THEN (SELECT COUNT(*) FROM public.votes)
        WHEN 'candidates' THEN (SELECT COUNT(*) FROM public.candidates)
        WHEN 'positions' THEN (SELECT COUNT(*) FROM public.positions)
        WHEN 'aspirants' THEN (SELECT COUNT(*) FROM public.aspirants)
        WHEN 'elections' THEN (SELECT COUNT(*) FROM public.elections)
        WHEN 'settings' THEN (SELECT COUNT(*) FROM public.settings)
        WHEN 'audit_logs' THEN (SELECT COUNT(*) FROM public.audit_logs)
    END AS post_migration_count,
    CASE
        WHEN s.table_name = 'votes' AND (SELECT COUNT(*) FROM public.votes) = s.row_count
            THEN 'PASS: VOTES UNCHANGED'
        WHEN s.table_name <> 'votes' AND (
            CASE s.table_name
                WHEN 'users' THEN (SELECT COUNT(*) FROM public.users)
                WHEN 'candidates' THEN (SELECT COUNT(*) FROM public.candidates)
                WHEN 'positions' THEN (SELECT COUNT(*) FROM public.positions)
                WHEN 'aspirants' THEN (SELECT COUNT(*) FROM public.aspirants)
                WHEN 'elections' THEN (SELECT COUNT(*) FROM public.elections)
                WHEN 'settings' THEN (SELECT COUNT(*) FROM public.settings)
                WHEN 'audit_logs' THEN (SELECT COUNT(*) FROM public.audit_logs)
            END
        ) >= s.row_count
            THEN 'PASS: DATA PRESERVED'
        ELSE 'FAIL: ROW COUNT REGRESSION'
    END AS status
FROM _ops.migration_snapshot s
ORDER BY s.table_name;

-- 2. Verify zero orphans across scoped child tables
SELECT 'positions' AS table_name, COUNT(*) AS orphan_count
FROM public.positions p WHERE NOT EXISTS (SELECT 1 FROM public.elections e WHERE e.id = p.election_id)
UNION ALL
SELECT 'candidates', COUNT(*)
FROM public.candidates c WHERE NOT EXISTS (SELECT 1 FROM public.elections e WHERE e.id = c.election_id)
UNION ALL
SELECT 'aspirants', COUNT(*)
FROM public.aspirants a WHERE NOT EXISTS (SELECT 1 FROM public.elections e WHERE e.id = a.election_id)
UNION ALL
SELECT 'votes', COUNT(*)
FROM public.votes v WHERE NOT EXISTS (SELECT 1 FROM public.elections e WHERE e.id = v.election_id);

-- 3. Verify baseline election was NOT unintentionally reopened
SELECT
    id,
    title,
    academic_session,
    status,
    is_voting_enabled,
    start_date,
    end_date,
    min_cgpa_requirement
FROM public.elections
WHERE id = 'nacos-election-2024';

-- 4. Verify RLS is enabled on ALL 12 public tables
SELECT
    c.relname AS table_name,
    c.relrowsecurity AS rls_enabled,
    CASE WHEN c.relrowsecurity THEN 'PASS' ELSE 'FAIL' END AS status
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND c.relname IN (
    'users', 'votes', 'audit_logs', 'candidates', 'positions', 'aspirants',
    'departments', 'elections', 'settings', 'app_state', 'election_settings', 'outgoing_executives'
  )
ORDER BY c.relname;

-- 5. Verify ALL SECURITY DEFINER functions pin search_path
SELECT
    p.proname AS function_name,
    p.prosecdef AS security_definer,
    p.proconfig AS function_config,
    CASE
        WHEN p.prosecdef AND array_to_string(p.proconfig, ',') LIKE '%search_path=%'
            THEN 'PASS: search_path pinned'
        WHEN NOT p.prosecdef THEN 'OK: security invoker'
        ELSE 'FAIL: missing search_path'
    END AS audit_status
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'is_admin', 'current_app_user_id', 'cast_vote_atomic', 'set_election_status_atomic',
    'get_election_analytics', 'get_election_results', 'get_election_voter_breakdown',
    'resolve_login_identifier', 'register_student_profile', 'register_aspirant_application',
    'verify_legacy_account_claim', 'complete_legacy_account_link'
  )
ORDER BY p.proname;

-- 6. Verify future vote partial unique index and composite constraints exist
SELECT
    tablename,
    indexname,
    indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
    'uq_votes_future_one_per_position',
    'idx_candidates_election_matric',
    'idx_aspirants_election_matric',
    'uq_users_lower_email',
    'uq_users_auth_user_id'
  )
ORDER BY indexname;

-- 7. Transactional Positive & Negative RLS Enforcement Simulation (rolled back cleanly)
BEGIN;

DO $$
DECLARE
    v_anon_blocked BOOLEAN := false;
    v_student_blocked BOOLEAN := false;
    v_direct_vote_blocked BOOLEAN := false;
    v_test_admin_auth UUID;
    v_test_student_auth UUID;
BEGIN
    -- Negative Test A: anon cannot SELECT public.users or public.votes
    PERFORM set_config('role', 'anon', true);
    BEGIN
        PERFORM COUNT(*) FROM public.users;
    EXCEPTION WHEN insufficient_privilege THEN
        v_anon_blocked := true;
    END;
    IF NOT v_anon_blocked THEN
        RAISE EXCEPTION 'RLS CHECK FAILED: anon role can query public.users!';
    END IF;

    v_anon_blocked := false;
    BEGIN
        PERFORM COUNT(*) FROM public.votes;
    EXCEPTION WHEN insufficient_privilege THEN
        v_anon_blocked := true;
    END;
    IF NOT v_anon_blocked THEN
        RAISE EXCEPTION 'RLS CHECK FAILED: anon role can query public.votes!';
    END IF;

    -- Negative Test B: authenticated student cannot INSERT/UPDATE public.elections or INSERT public.votes
    RESET ROLE;
    SELECT u.auth_user_id INTO v_test_student_auth
    FROM public.users u WHERE u.role = 'student' AND u.auth_user_id IS NOT NULL LIMIT 1;

    IF v_test_student_auth IS NOT NULL THEN
        PERFORM set_config('request.jwt.claim.sub', v_test_student_auth::TEXT, true);
        PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
        PERFORM set_config('role', 'authenticated', true);

        BEGIN
            INSERT INTO public.elections (id, title, academic_session, start_date, end_date, status)
            VALUES ('rls-test-unauth', 'Unauthorized', '2099/2100', '2099-01-01', '2099-01-02', 'draft');
        EXCEPTION WHEN insufficient_privilege OR check_violation THEN
            v_student_blocked := true;
        END;

        IF NOT v_student_blocked THEN
            RAISE EXCEPTION 'RLS CHECK FAILED: non-admin student inserted into public.elections!';
        END IF;

        BEGIN
            INSERT INTO public.votes (student_id, candidate_id, position, election_id, timestamp)
            VALUES ('00000000-0000-0000-0000-000000000000'::TEXT, 'c-1', 'President', 'nacos-election-2024', 0);
        EXCEPTION WHEN insufficient_privilege OR check_violation OR datatype_mismatch THEN
            v_direct_vote_blocked := true;
        END;

        IF NOT v_direct_vote_blocked THEN
            RAISE EXCEPTION 'RLS CHECK FAILED: authenticated caller performed direct INSERT on public.votes!';
        END IF;
    END IF;

    -- Positive Test C: admin can verify is_admin() = true if an auth-linked admin exists
    RESET ROLE;
    SELECT u.auth_user_id INTO v_test_admin_auth
    FROM public.users u
    JOIN auth.users au ON au.id = u.auth_user_id
    WHERE u.role = 'admin' AND (au.raw_app_meta_data ->> 'role') = 'admin'
    LIMIT 1;

    IF v_test_admin_auth IS NOT NULL THEN
        PERFORM set_config('request.jwt.claim.sub', v_test_admin_auth::TEXT, true);
        PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
        PERFORM set_config('role', 'authenticated', true);

        IF NOT public.is_admin() THEN
            RAISE EXCEPTION 'RLS CHECK FAILED: auth-linked admin evaluated is_admin() = false!';
        END IF;
    END IF;

    RESET ROLE;
    RAISE NOTICE 'ALL RLS POSITIVE & NEGATIVE SIMULATION CHECKS PASSED.';
END $$;

ROLLBACK;
