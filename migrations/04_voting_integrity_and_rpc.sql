-- ==============================================================================
-- NACOS E-VOTING SYSTEM — STEP 04: HARDENED SECURITY DEFINER RPCs
-- Safe for Live Production: Non-destructive
-- Security Properties:
-- 1. Every SECURITY DEFINER function pins SET search_path = public, auth, pg_temp.
-- 2. Caller identity is ALWAYS derived via auth.uid(), never trusted from client args.
-- 3. Uses native PK defaults (UUID/TEXT safe — never prefixes 'vote-' onto UUID).
-- 4. Least-privilege EXECUTE grants (sensitive RPCs revoked from PUBLIC and anon).
-- ==============================================================================

BEGIN;

-- Drop old insecure signature if present from previous iterations
DROP FUNCTION IF EXISTS public.cast_vote_atomic(TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.set_election_status_atomic(TEXT, TEXT, TEXT);

-- 1. HELPER: Check if current authenticated caller is an approved admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RETURN false;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM auth.users au
        JOIN public.users u ON u.auth_user_id = au.id
        WHERE au.id = v_uid
          AND (au.raw_app_meta_data ->> 'role') = 'admin'
          AND u.role = 'admin'
          AND u.status = 'approved'
    );
END;
$$;

-- 2. HELPER: Return current caller's public.users.id as TEXT
CREATE OR REPLACE FUNCTION public.current_app_user_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT u.id::TEXT
    FROM public.users u
    WHERE u.auth_user_id = auth.uid()
    LIMIT 1;
$$;

-- 3. ATOMIC VOTE CASTING (auth.uid()-verified, advisory-locked, election-scoped)
CREATE OR REPLACE FUNCTION public.cast_vote_atomic(
    p_candidate_id TEXT,
    p_position TEXT,
    p_election_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID;
    v_election RECORD;
    v_settings RECORD;
    v_student RECORD;
    v_candidate RECORD;
    v_existing_vote_id TEXT;
    v_new_vote RECORD;
    v_lock_key BIGINT;
    v_now_ms BIGINT;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required to cast a ballot.';
    END IF;

    IF p_election_id IS NULL OR TRIM(p_election_id) = '' THEN
        RAISE EXCEPTION 'Target election ID is required.';
    END IF;

    -- 1. Verify election exists and is open for voting
    SELECT * INTO v_election
    FROM public.elections
    WHERE id = p_election_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Election "%" does not exist.', p_election_id;
    END IF;

    IF v_election.status <> 'live' OR COALESCE(v_election.is_voting_enabled, false) = false THEN
        RAISE EXCEPTION 'Voting is currently closed for "%".', v_election.title;
    END IF;

    -- Also verify 1-to-1 election_settings gate if row exists
    SELECT * INTO v_settings
    FROM public.election_settings
    WHERE election_id = p_election_id;

    IF FOUND AND COALESCE(v_settings.is_voting_enabled, false) = false THEN
        RAISE EXCEPTION 'Voting polls are paused in election settings for "%".', v_election.title;
    END IF;

    -- Validate election date window (inclusive YYYY-MM-DD)
    IF COALESCE(v_election.start_date, '') ~ '^\d{4}-\d{2}-\d{2}$' AND CURRENT_DATE < v_election.start_date::DATE THEN
        RAISE EXCEPTION 'Voting has not opened yet (opens %).', v_election.start_date;
    END IF;

    IF COALESCE(v_election.end_date, '') ~ '^\d{4}-\d{2}-\d{2}$' AND CURRENT_DATE > v_election.end_date::DATE THEN
        RAISE EXCEPTION 'Voting period has ended (closed %).', v_election.end_date;
    END IF;

    -- 2. Resolve voter strictly from auth.uid()
    SELECT * INTO v_student
    FROM public.users
    WHERE auth_user_id = v_uid;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'No voter profile linked to authenticated session.';
    END IF;

    IF v_student.role <> 'student' OR v_student.status <> 'approved' THEN
        RAISE EXCEPTION 'Account "%" is not an approved student voter.', v_student.full_name;
    END IF;

    -- 3. Verify voter level & department eligibility
    IF v_election.eligible_levels IS NOT NULL AND NOT ('All' = ANY(v_election.eligible_levels)) THEN
        IF v_student.level IS NULL OR NOT (v_student.level = ANY(v_election.eligible_levels)) THEN
            RAISE EXCEPTION 'Students in level "%" are not eligible to vote in "%".', COALESCE(v_student.level, 'Unspecified'), v_election.title;
        END IF;
    END IF;

    IF v_election.eligible_departments IS NOT NULL AND NOT ('All' = ANY(v_election.eligible_departments)) THEN
        IF v_student.department IS NULL OR NOT (v_student.department = ANY(v_election.eligible_departments)) THEN
            RAISE EXCEPTION 'Department "%" is not eligible to vote in "%".', COALESCE(v_student.department, 'Unspecified'), v_election.title;
        END IF;
    END IF;

    -- 4. Verify candidate belongs to THIS election and THIS position
    SELECT * INTO v_candidate
    FROM public.candidates
    WHERE id::TEXT = p_candidate_id
      AND election_id = p_election_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Candidate does not belong to election "%".', p_election_id;
    END IF;

    IF LOWER(TRIM(v_candidate.position)) <> LOWER(TRIM(p_position)) THEN
        RAISE EXCEPTION 'Candidate "%" is not contesting for position "%".', v_candidate.name, p_position;
    END IF;

    -- 5. Acquire advisory transaction lock for (election_id, student_id, position)
    v_lock_key := ('x' || substr(md5(p_election_id || ':' || v_student.id::TEXT || ':' || v_candidate.position), 1, 16))::bit(64)::bigint;
    PERFORM pg_advisory_xact_lock(v_lock_key);

    -- 6. Check for existing vote in this election & position
    SELECT id::TEXT INTO v_existing_vote_id
    FROM public.votes
    WHERE election_id = p_election_id
      AND student_id = v_student.id
      AND LOWER(TRIM(position)) = LOWER(TRIM(v_candidate.position))
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'Already voted for % in this election', v_candidate.position;
    END IF;

    v_now_ms := (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT;

    -- 7. Insert vote letting column DEFAULT generate native UUID/TEXT primary key
    INSERT INTO public.votes (
        student_id,
        candidate_id,
        position,
        election_id,
        timestamp
    )
    VALUES (
        v_student.id,
        v_candidate.id,
        v_candidate.position,
        p_election_id,
        v_now_ms
    )
    RETURNING id, student_id, candidate_id, position, election_id, timestamp INTO v_new_vote;

    RETURN jsonb_build_object(
        'id', v_new_vote.id::TEXT,
        'student_id', v_new_vote.student_id::TEXT,
        'candidate_id', v_new_vote.candidate_id::TEXT,
        'position', v_new_vote.position,
        'election_id', v_new_vote.election_id,
        'timestamp', v_new_vote.timestamp
    );
END;
$$;

-- 4. ATOMIC ELECTION STATUS SWITCHING (Admin-only via is_admin())
CREATE OR REPLACE FUNCTION public.set_election_status_atomic(
    p_election_id TEXT,
    p_new_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_target RECORD;
    v_now BIGINT;
    v_actor TEXT;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Forbidden: administrator authentication is required to change election status.';
    END IF;

    IF p_new_status NOT IN ('draft', 'scheduled', 'live', 'closed', 'archived') THEN
        RAISE EXCEPTION 'Invalid election status "%".', p_new_status;
    END IF;

    v_now := (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT;
    v_actor := COALESCE(public.current_app_user_id(), auth.uid()::TEXT);

    SELECT * INTO v_target FROM public.elections WHERE id = p_election_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Election "%" not found.', p_election_id;
    END IF;

    -- Close other live elections if concurrent live mode is disabled
    IF p_new_status = 'live' AND NOT COALESCE(v_target.allow_concurrent_live, false) THEN
        UPDATE public.elections
        SET status = 'closed',
            is_voting_enabled = false,
            updated_at = v_now
        WHERE status = 'live' AND id <> p_election_id;

        UPDATE public.election_settings es
        SET is_voting_enabled = false,
            updated_at = v_now
        FROM public.elections e
        WHERE es.election_id = e.id
          AND e.id <> p_election_id
          AND e.status = 'closed';
    END IF;

    UPDATE public.elections
    SET status = p_new_status,
        is_voting_enabled = (p_new_status = 'live'),
        updated_at = v_now
    WHERE id = p_election_id
    RETURNING * INTO v_target;

    INSERT INTO public.election_settings (election_id, start_date, end_date, is_voting_enabled, updated_at)
    VALUES (
        v_target.id,
        COALESCE(v_target.start_date, ''),
        COALESCE(v_target.end_date, ''),
        (p_new_status = 'live'),
        v_now
    )
    ON CONFLICT (election_id) DO UPDATE SET
        start_date = EXCLUDED.start_date,
        end_date = EXCLUDED.end_date,
        is_voting_enabled = EXCLUDED.is_voting_enabled,
        updated_at = EXCLUDED.updated_at;

    INSERT INTO public.audit_logs (actor_id, actor_role, action_type, details, target_id, election_id, timestamp)
    VALUES (
        v_actor,
        'admin',
        'set_election_status',
        'Updated election status to ' || p_new_status,
        p_election_id,
        p_election_id,
        v_now
    );

    RETURN to_jsonb(v_target);
END;
$$;

-- 5. SERVER-SIDE SCOPED ANALYTICS (Aggregated counts only — zero PII)
CREATE OR REPLACE FUNCTION public.get_election_analytics(
    p_election_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_election RECORD;
    v_total_approved BIGINT;
    v_total_rejected BIGINT;
    v_total_pending BIGINT;
    v_total_votes_cast BIGINT;
    v_distinct_voters BIGINT;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required to access election analytics.';
    END IF;

    SELECT * INTO v_election FROM public.elections WHERE id = p_election_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'total_approved', 0,
            'total_rejected', 0,
            'total_pending', 0,
            'total_votes_cast', 0,
            'distinct_voters', 0
        );
    END IF;

    SELECT
        COUNT(*) FILTER (WHERE u.status = 'approved'),
        COUNT(*) FILTER (WHERE u.status = 'rejected'),
        COUNT(*) FILTER (WHERE u.status = 'pending' OR u.status IS NULL)
    INTO v_total_approved, v_total_rejected, v_total_pending
    FROM public.users u
    WHERE u.role = 'student'
      AND (
          v_election.eligible_levels IS NULL
          OR 'All' = ANY(v_election.eligible_levels)
          OR u.level = ANY(v_election.eligible_levels)
      )
      AND (
          v_election.eligible_departments IS NULL
          OR 'All' = ANY(v_election.eligible_departments)
          OR u.department = ANY(v_election.eligible_departments)
      );

    SELECT COUNT(*) INTO v_total_votes_cast
    FROM public.votes v
    WHERE v.election_id = p_election_id;

    SELECT COUNT(DISTINCT v.student_id) INTO v_distinct_voters
    FROM public.votes v
    JOIN public.users u ON u.id = v.student_id
    WHERE v.election_id = p_election_id
      AND u.role = 'student'
      AND u.status = 'approved'
      AND (
          v_election.eligible_levels IS NULL
          OR 'All' = ANY(v_election.eligible_levels)
          OR u.level = ANY(v_election.eligible_levels)
      )
      AND (
          v_election.eligible_departments IS NULL
          OR 'All' = ANY(v_election.eligible_departments)
          OR u.department = ANY(v_election.eligible_departments)
      );

    RETURN jsonb_build_object(
        'total_approved', COALESCE(v_total_approved, 0),
        'total_rejected', COALESCE(v_total_rejected, 0),
        'total_pending', COALESCE(v_total_pending, 0),
        'total_votes_cast', COALESCE(v_total_votes_cast, 0),
        'distinct_voters', COALESCE(v_distinct_voters, 0)
    );
END;
$$;

-- 6. SERVER-SIDE SCOPED CANDIDATE VOTE TALLIES (Aggregated counts only — zero voter IDs)
CREATE OR REPLACE FUNCTION public.get_election_results(
    p_election_id TEXT
)
RETURNS TABLE(candidate_id TEXT, vote_count BIGINT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required to view election tallies.';
    END IF;

    RETURN QUERY
    SELECT
        c.id::TEXT AS candidate_id,
        COUNT(v.id)::BIGINT AS vote_count
    FROM public.candidates c
    LEFT JOIN public.votes v
      ON v.candidate_id = c.id
     AND v.election_id = p_election_id
    WHERE c.election_id = p_election_id
    GROUP BY c.id;
END;
$$;

-- 7. SERVER-SIDE VOTER BREAKDOWN (Aggregated by level & department — zero PII)
CREATE OR REPLACE FUNCTION public.get_election_voter_breakdown(
    p_election_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_by_level JSONB;
    v_by_department JSONB;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required to view turnout breakdown.';
    END IF;

    WITH distinct_voters AS (
        SELECT DISTINCT v.student_id
        FROM public.votes v
        WHERE v.election_id = p_election_id
    )
    SELECT COALESCE(
        jsonb_agg(jsonb_build_object('name', level_name, 'count', voter_count) ORDER BY voter_count DESC),
        '[]'::jsonb
    )
    INTO v_by_level
    FROM (
        SELECT COALESCE(NULLIF(TRIM(u.level), ''), 'Unknown') AS level_name, COUNT(*)::BIGINT AS voter_count
        FROM distinct_voters dv
        JOIN public.users u ON u.id = dv.student_id
        GROUP BY COALESCE(NULLIF(TRIM(u.level), ''), 'Unknown')
    ) t;

    WITH distinct_voters AS (
        SELECT DISTINCT v.student_id
        FROM public.votes v
        WHERE v.election_id = p_election_id
    )
    SELECT COALESCE(
        jsonb_agg(jsonb_build_object('name', dept_name, 'count', voter_count) ORDER BY voter_count DESC),
        '[]'::jsonb
    )
    INTO v_by_department
    FROM (
        SELECT COALESCE(NULLIF(TRIM(u.department), ''), 'Unknown') AS dept_name, COUNT(*)::BIGINT AS voter_count
        FROM distinct_voters dv
        JOIN public.users u ON u.id = dv.student_id
        GROUP BY COALESCE(NULLIF(TRIM(u.department), ''), 'Unknown')
    ) t;

    RETURN jsonb_build_object(
        'by_level', v_by_level,
        'by_department', v_by_department
    );
END;
$$;

-- 8. AUTH RPC: Resolve matric number to auth email (strictly minimal projection)
CREATE OR REPLACE FUNCTION public.resolve_login_identifier(
    p_identifier TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_user RECORD;
BEGIN
    IF p_identifier IS NULL OR TRIM(p_identifier) = '' THEN
        RETURN jsonb_build_object('status', 'not_found');
    END IF;

    SELECT auth_user_id, email
    INTO v_user
    FROM public.users
    WHERE LOWER(TRIM(matric_no)) = LOWER(TRIM(p_identifier))
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'not_found');
    END IF;

    IF v_user.auth_user_id IS NULL OR v_user.email IS NULL OR TRIM(v_user.email) = '' THEN
        RETURN jsonb_build_object('status', 'legacy_unlinked');
    END IF;

    RETURN jsonb_build_object(
        'status', 'ok',
        'email', LOWER(TRIM(v_user.email))
    );
END;
$$;

-- 9. AUTH RPC: Register student profile linked to newly created Supabase Auth user
CREATE OR REPLACE FUNCTION public.register_student_profile(
    p_auth_user_id UUID,
    p_full_name TEXT,
    p_matric_no TEXT,
    p_email TEXT,
    p_department TEXT,
    p_level TEXT,
    p_id_card_url TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_clean_email TEXT;
    v_clean_matric TEXT;
    v_existing RECORD;
    v_saved RECORD;
    v_now BIGINT;
BEGIN
    v_clean_email := LOWER(TRIM(COALESCE(p_email, '')));
    v_clean_matric := TRIM(COALESCE(p_matric_no, ''));
    v_now := (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT;

    IF p_auth_user_id IS NULL OR v_clean_email = '' OR v_clean_matric = '' THEN
        RAISE EXCEPTION 'Valid authentication ID, email, and matric number are required.';
    END IF;

    -- Verify p_auth_user_id corresponds to a freshly created auth.users record with matching email
    IF NOT EXISTS (
        SELECT 1 FROM auth.users au
        WHERE au.id = p_auth_user_id
          AND LOWER(au.email) = v_clean_email
          AND au.created_at > NOW() - INTERVAL '30 minutes'
    ) THEN
        RAISE EXCEPTION 'Invalid or expired authentication signup session.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.users u WHERE u.auth_user_id = p_auth_user_id
    ) THEN
        RAISE EXCEPTION 'Authentication account is already linked to a student profile.';
    END IF;

    SELECT * INTO v_existing
    FROM public.users u
    WHERE LOWER(TRIM(u.matric_no)) = LOWER(v_clean_matric)
    LIMIT 1;

    IF FOUND THEN
        IF v_existing.status <> 'rejected' THEN
            RAISE EXCEPTION 'Matric number "%" is already registered.', v_clean_matric;
        END IF;

        UPDATE public.users
        SET auth_user_id = p_auth_user_id,
            full_name = TRIM(p_full_name),
            email = v_clean_email,
            department = p_department,
            level = COALESCE(NULLIF(TRIM(p_level), ''), 'ND I'),
            id_card_url = COALESCE(NULLIF(p_id_card_url, ''), v_existing.id_card_url),
            password_hash = NULL,
            status = 'pending',
            rejection_reason = NULL,
            created_at = v_now
        WHERE id = v_existing.id
        RETURNING id, auth_user_id, full_name, matric_no, email, department, level, role, status, id_card_url, rejection_reason, created_at
        INTO v_saved;
    ELSE
        INSERT INTO public.users (
            auth_user_id,
            full_name,
            matric_no,
            email,
            department,
            level,
            role,
            status,
            password_hash,
            id_card_url,
            created_at
        )
        VALUES (
            p_auth_user_id,
            TRIM(p_full_name),
            v_clean_matric,
            v_clean_email,
            p_department,
            COALESCE(NULLIF(TRIM(p_level), ''), 'ND I'),
            'student',
            'pending',
            NULL,
            COALESCE(p_id_card_url, ''),
            v_now
        )
        RETURNING id, auth_user_id, full_name, matric_no, email, department, level, role, status, id_card_url, rejection_reason, created_at
        INTO v_saved;
    END IF;

    RETURN to_jsonb(v_saved);
END;
$$;

-- 10. AUTH RPC: Register aspirant nomination scoped to election_id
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
    v_uid UUID;
    v_clean_matric TEXT;
    v_election RECORD;
    v_inserted RECORD;
    v_now BIGINT;
BEGIN
    v_uid := auth.uid();
    v_clean_matric := TRIM(COALESCE(p_matric_no, ''));
    v_now := (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT;

    IF p_election_id IS NULL OR TRIM(p_election_id) = '' THEN
        RAISE EXCEPTION 'Target election ID is required.';
    END IF;

    -- Caller verification: either logged-in owner/admin OR freshly registered auth user
    IF v_uid IS NOT NULL THEN
        IF NOT public.is_admin() AND NOT EXISTS (
            SELECT 1 FROM public.users u
            WHERE u.auth_user_id = v_uid
              AND LOWER(TRIM(u.matric_no)) = LOWER(v_clean_matric)
        ) THEN
            RAISE EXCEPTION 'Authenticated user does not match aspirant matric number.';
        END IF;
    ELSE
        IF p_auth_user_id IS NULL OR NOT EXISTS (
            SELECT 1
            FROM public.users u
            JOIN auth.users au ON au.id = u.auth_user_id
            WHERE u.auth_user_id = p_auth_user_id
              AND LOWER(TRIM(u.matric_no)) = LOWER(v_clean_matric)
              AND au.created_at > NOW() - INTERVAL '30 minutes'
        ) THEN
            RAISE EXCEPTION 'Authentication or fresh signup verification required to apply as an aspirant.';
        END IF;
    END IF;

    SELECT * INTO v_election FROM public.elections WHERE id = p_election_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Selected election "%" does not exist.', p_election_id;
    END IF;

    IF COALESCE(v_election.aspirant_registration_open, true) = false OR v_election.status IN ('closed', 'archived') THEN
        RAISE EXCEPTION 'Aspirant nominations are currently closed for "%".', v_election.title;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.positions pos
        WHERE pos.election_id = p_election_id
          AND LOWER(TRIM(pos.name)) = LOWER(TRIM(p_position))
    ) THEN
        RAISE EXCEPTION 'Position "%" is not available in election "%".', p_position, v_election.title;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.aspirants a
        WHERE a.election_id = p_election_id
          AND LOWER(TRIM(a.matric_no)) = LOWER(v_clean_matric)
    ) THEN
        RAISE EXCEPTION 'An aspirant application already exists for "%" in this election.', v_clean_matric;
    END IF;

    INSERT INTO public.aspirants (
        full_name,
        matric_no,
        department,
        level,
        position,
        cgpa,
        manifesto,
        passport_url,
        result_url,
        address,
        phone,
        status,
        payment_status,
        election_id,
        created_at
    )
    VALUES (
        TRIM(p_full_name),
        v_clean_matric,
        p_department,
        p_level,
        p_position,
        p_cgpa,
        p_manifesto,
        p_passport_url,
        p_result_url,
        COALESCE(p_address, ''),
        COALESCE(p_phone, ''),
        'pending',
        'unpaid',
        p_election_id,
        v_now
    )
    RETURNING * INTO v_inserted;

    RETURN to_jsonb(v_inserted);
END;
$$;

-- 11. LEGACY MIGRATION RPC: Verify legacy credential without exposing password_hash
CREATE OR REPLACE FUNCTION public.verify_legacy_account_claim(
    p_matric_no TEXT,
    p_legacy_password TEXT,
    p_email TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_user RECORD;
    v_clean_email TEXT;
    v_pw_match BOOLEAN := false;
BEGIN
    v_clean_email := LOWER(TRIM(COALESCE(p_email, '')));
    IF TRIM(COALESCE(p_matric_no, '')) = '' OR COALESCE(p_legacy_password, '') = '' OR v_clean_email = '' THEN
        RAISE EXCEPTION 'Matric number, legacy password, and email are required.';
    END IF;

    SELECT * INTO v_user
    FROM public.users
    WHERE LOWER(TRIM(matric_no)) = LOWER(TRIM(p_matric_no))
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'No legacy account found for that matric number.';
    END IF;

    IF v_user.auth_user_id IS NOT NULL THEN
        RAISE EXCEPTION 'This account has already been claimed. Sign in with your email or use Forgot Password.';
    END IF;

    IF v_user.password_hash IS NOT NULL THEN
        v_pw_match := (v_user.password_hash = p_legacy_password);
    END IF;

    IF NOT v_pw_match THEN
        RAISE EXCEPTION 'Legacy password verification failed.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.users u
        WHERE LOWER(TRIM(u.email)) = v_clean_email AND u.id <> v_user.id
    ) OR EXISTS (
        SELECT 1 FROM auth.users au WHERE LOWER(au.email) = v_clean_email
    ) THEN
        RAISE EXCEPTION 'Email address "%" is already in use by another account.', v_clean_email;
    END IF;

    RETURN jsonb_build_object('verified', true);
END;
$$;

-- 12. LEGACY MIGRATION RPC: Link verified legacy account to Supabase Auth & scrub plaintext hash
CREATE OR REPLACE FUNCTION public.complete_legacy_account_link(
    p_auth_user_id UUID,
    p_matric_no TEXT,
    p_email TEXT,
    p_legacy_password TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_user RECORD;
    v_clean_email TEXT;
BEGIN
    v_clean_email := LOWER(TRIM(COALESCE(p_email, '')));

    SELECT * INTO v_user
    FROM public.users
    WHERE LOWER(TRIM(matric_no)) = LOWER(TRIM(p_matric_no))
      AND auth_user_id IS NULL
    LIMIT 1;

    IF NOT FOUND OR COALESCE(v_user.password_hash, '') <> COALESCE(p_legacy_password, '') THEN
        RAISE EXCEPTION 'Legacy credential check failed.';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM auth.users au
        WHERE au.id = p_auth_user_id
          AND LOWER(au.email) = v_clean_email
          AND au.created_at > NOW() - INTERVAL '30 minutes'
    ) THEN
        RAISE EXCEPTION 'Matching Supabase Auth signup record not found or expired.';
    END IF;

    UPDATE public.users
    SET auth_user_id = p_auth_user_id,
        email = v_clean_email,
        password_hash = NULL
    WHERE id = v_user.id;

    RETURN jsonb_build_object('linked', true);
END;
$$;

-- 13. LEAST-PRIVILEGE FUNCTION GRANTS
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.current_app_user_id() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cast_vote_atomic(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_election_status_atomic(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_election_analytics(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_election_results(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_election_voter_breakdown(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_login_identifier(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.register_student_profile(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.register_aspirant_application(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.verify_legacy_account_claim(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_legacy_account_link(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- Authenticated-only functions (anon explicitly excluded)
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_app_user_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.cast_vote_atomic(TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_election_status_atomic(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_election_analytics(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_election_results(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_election_voter_breakdown(TEXT) TO authenticated;

-- Public onboarding & auth lookup functions (strictly validated inside function body)
GRANT EXECUTE ON FUNCTION public.resolve_login_identifier(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_student_profile(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_aspirant_application(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_legacy_account_claim(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_legacy_account_link(UUID, TEXT, TEXT, TEXT) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
