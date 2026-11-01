-- ==============================================================================
-- NACOS E-VOTING SYSTEM — STEP 04: ATOMIC INTEGRITY FUNCTIONS & RPC
-- Safe for Live Production: Non-destructive
-- Purpose:
-- 1. Enforce strict one-vote-per-position per election at the database transaction level.
-- 2. Prevent race conditions with PostgreSQL advisory transaction locks.
-- 3. Provide fast, server-side aggregation for analytics and election status switching.
-- ==============================================================================

BEGIN;

-- 1. ATOMIC VOTE CASTING FUNCTION
-- Guarantees one vote per position per election even under simultaneous concurrent clicks/submissions
CREATE OR REPLACE FUNCTION public.cast_vote_atomic(
    p_student_id TEXT,
    p_candidate_id TEXT,
    p_position TEXT,
    p_election_id TEXT DEFAULT 'nacos-election-2024'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_target_election_id TEXT;
    v_election RECORD;
    v_student RECORD;
    v_existing_vote_id TEXT;
    v_new_vote RECORD;
    v_lock_key BIGINT;
BEGIN
    v_target_election_id := COALESCE(p_election_id, 'nacos-election-2024');

    -- 1. Verify election exists and is open for voting
    SELECT * INTO v_election 
    FROM public.elections 
    WHERE id = v_target_election_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Election "%" does not exist in the database.', v_target_election_id;
    END IF;

    IF v_election.status != 'live' OR v_election.is_voting_enabled = false THEN
        RAISE EXCEPTION 'Voting is currently closed for "%".', v_election.title;
    END IF;

    -- 2. Verify student exists and is approved
    SELECT * INTO v_student
    FROM public.users
    WHERE id = p_student_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Student user "%" not found.', p_student_id;
    END IF;

    IF v_student.role != 'student' OR v_student.status != 'approved' THEN
        RAISE EXCEPTION 'User "%" is not an approved student voter.', v_student.full_name;
    END IF;

    -- 3. Verify student level eligibility if election has restrictions
    IF v_election.eligible_levels IS NOT NULL AND NOT ('All' = ANY(v_election.eligible_levels)) THEN
        IF v_student.level IS NULL OR NOT (v_student.level = ANY(v_election.eligible_levels)) THEN
            RAISE EXCEPTION 'Students in level "%" are not eligible to vote in this election.', COALESCE(v_student.level, 'Unspecified');
        END IF;
    END IF;

    -- 4. Verify student department eligibility if election has restrictions
    IF v_election.eligible_departments IS NOT NULL AND NOT ('All' = ANY(v_election.eligible_departments)) THEN
        IF v_student.department IS NULL OR NOT (v_student.department = ANY(v_election.eligible_departments)) THEN
            RAISE EXCEPTION 'Department "%" is not eligible to vote in this election.', COALESCE(v_student.department, 'Unspecified');
        END IF;
    END IF;

    -- 5. Acquire advisory transaction lock for (election_id, student_id, position)
    -- This prevents concurrent simultaneous submissions from the same student
    v_lock_key := ('x' || substr(md5(v_target_election_id || ':' || p_student_id || ':' || p_position), 1, 16))::bit(64)::bigint;
    PERFORM pg_advisory_xact_lock(v_lock_key);

    -- 6. Check if student has already voted for this position in this election
    SELECT id INTO v_existing_vote_id
    FROM public.votes
    WHERE student_id = p_student_id 
      AND position = p_position 
      AND election_id = v_target_election_id
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'Already voted for % in this election', p_position;
    END IF;

    -- 7. Insert the vote
    INSERT INTO public.votes (
        id,
        student_id,
        candidate_id,
        position,
        election_id,
        timestamp
    )
    VALUES (
        'vote-' || gen_random_uuid()::text,
        p_student_id,
        p_candidate_id,
        p_position,
        v_target_election_id,
        (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
    )
    RETURNING id, student_id, candidate_id, position, election_id, timestamp INTO v_new_vote;

    RETURN to_jsonb(v_new_vote);
END;
$$;

-- 2. ATOMIC ELECTION STATUS SWITCHING
CREATE OR REPLACE FUNCTION public.set_election_status_atomic(
    p_admin_id TEXT,
    p_election_id TEXT,
    p_new_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_target RECORD;
    v_now BIGINT;
BEGIN
    v_now := (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT;

    SELECT * INTO v_target FROM public.elections WHERE id = p_election_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Election "%" not found.', p_election_id;
    END IF;

    -- If transitioning to live and concurrent live elections are not permitted, close any other live elections
    IF p_new_status = 'live' AND (v_target.allow_concurrent_live = false OR v_target.allow_concurrent_live IS NULL) THEN
        UPDATE public.elections
        SET status = 'closed',
            is_voting_enabled = false,
            updated_at = v_now
        WHERE status = 'live' AND id != p_election_id;
    END IF;

    -- Update target election
    UPDATE public.elections
    SET status = p_new_status,
        is_voting_enabled = (p_new_status = 'live'),
        updated_at = v_now
    WHERE id = p_election_id
    RETURNING * INTO v_target;

    -- Log audit trail
    INSERT INTO public.audit_logs (id, actor_id, actor_role, action_type, details, election_id, timestamp)
    VALUES (
        'audit-' || gen_random_uuid()::text,
        COALESCE(p_admin_id, 'admin-1'),
        'admin',
        'set_election_status',
        'Updated election status to ' || p_new_status,
        p_election_id,
        v_now
    );

    RETURN to_jsonb(v_target);
END;
$$;

-- 3. SERVER-SIDE AGGREGATED ELECTION ANALYTICS
CREATE OR REPLACE FUNCTION public.get_election_analytics(
    p_election_id TEXT DEFAULT 'nacos-election-2024'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_target_id TEXT;
    v_total_approved BIGINT;
    v_total_rejected BIGINT;
    v_total_pending BIGINT;
    v_total_votes_cast BIGINT;
    v_distinct_voters BIGINT;
BEGIN
    v_target_id := COALESCE(p_election_id, 'nacos-election-2024');

    -- Student counts
    SELECT COUNT(*) INTO v_total_approved
    FROM public.users WHERE role = 'student' AND status = 'approved';

    SELECT COUNT(*) INTO v_total_rejected
    FROM public.users WHERE role = 'student' AND status = 'rejected';

    SELECT COUNT(*) INTO v_total_pending
    FROM public.users WHERE role = 'student' AND (status = 'pending' OR status IS NULL);

    -- Scoped votes count
    SELECT COUNT(*) INTO v_total_votes_cast
    FROM public.votes
    WHERE election_id = v_target_id;

    -- Scoped distinct approved voters count
    SELECT COUNT(DISTINCT v.student_id) INTO v_distinct_voters
    FROM public.votes v
    INNER JOIN public.users u ON u.id = v.student_id
    WHERE v.election_id = v_target_id
      AND u.role = 'student'
      AND u.status = 'approved';

    RETURN jsonb_build_object(
        'total_approved', v_total_approved,
        'total_rejected', v_total_rejected,
        'total_pending', v_total_pending,
        'total_votes_cast', v_total_votes_cast,
        'distinct_voters', v_distinct_voters
    );
END;
$$;

-- Grant execution permissions
GRANT EXECUTE ON FUNCTION public.cast_vote_atomic TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_election_status_atomic TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_election_analytics TO anon, authenticated;

-- Reload schema cache
NOTIFY pgrst, 'reload schema';

COMMIT;
