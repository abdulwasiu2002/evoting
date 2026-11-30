BEGIN;

-- Vote rows are available to authenticated students only through the
-- student-owned RLS policy. Admin workflows use boolean existence RPCs.
REVOKE ALL ON TABLE public.votes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.votes TO authenticated;
ALTER TABLE public.votes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "votes_read_own_or_admin" ON public.votes;
DROP POLICY IF EXISTS votes_student_read_own ON public.votes;
CREATE POLICY votes_student_read_own
    ON public.votes
    FOR SELECT
    TO authenticated
    USING (student_id::TEXT = public.current_app_user_id());

-- Election-wide analytics and results are an administrator capability.
-- Keep the existing return shapes for the administrator reporting UI.
CREATE OR REPLACE FUNCTION public.get_election_analytics(p_election_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
    v_election RECORD;
    v_total_approved BIGINT;
    v_total_rejected BIGINT;
    v_total_pending BIGINT;
    v_total_votes_cast BIGINT;
    v_distinct_voters BIGINT;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Administrator access required to view election analytics.' USING ERRCODE = '42501';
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

CREATE OR REPLACE FUNCTION public.get_election_results(p_election_id TEXT)
RETURNS TABLE(candidate_id TEXT, vote_count BIGINT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Administrator access required to view election results.' USING ERRCODE = '42501';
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

CREATE OR REPLACE FUNCTION public.get_election_voter_breakdown(p_election_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
    v_by_level JSONB;
    v_by_department JSONB;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Administrator access required to view voter breakdown.' USING ERRCODE = '42501';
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
        jsonb_agg(jsonb_build_object('name', department_name, 'count', voter_count) ORDER BY voter_count DESC),
        '[]'::jsonb
    )
    INTO v_by_department
    FROM (
        SELECT COALESCE(NULLIF(TRIM(u.department), ''), 'Unknown') AS department_name, COUNT(*)::BIGINT AS voter_count
        FROM distinct_voters dv
        JOIN public.users u ON u.id = dv.student_id
        GROUP BY COALESCE(NULLIF(TRIM(u.department), ''), 'Unknown')
    ) t;

    RETURN jsonb_build_object('by_level', v_by_level, 'by_department', v_by_department);
END;
$$;

-- The caller supplies only an election ID. Candidate identity is derived from
-- auth.uid() -> approved public.users profile -> approved aspirant -> candidate.
-- NULL means the caller has no approved candidate record in that election.
CREATE OR REPLACE FUNCTION public.get_my_candidate_performance(p_election_id TEXT)
RETURNS BIGINT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_matric_no TEXT;
    v_candidate_id public.candidates.id%TYPE;
    v_vote_count BIGINT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required to view candidate performance.' USING ERRCODE = '42501';
    END IF;

    SELECT u.matric_no
      INTO v_matric_no
      FROM public.users u
     WHERE u.auth_user_id = v_uid
       AND u.role = 'student'
       AND u.status = 'approved'
     LIMIT 1;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    SELECT c.id
      INTO v_candidate_id
      FROM public.candidates c
      JOIN public.aspirants a
        ON a.election_id = c.election_id
       AND LOWER(TRIM(a.matric_no)) = LOWER(TRIM(c.matric_no))
       AND a.status = 'approved'
     WHERE c.election_id = p_election_id
       AND LOWER(TRIM(c.matric_no)) = LOWER(TRIM(v_matric_no))
     LIMIT 1;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    SELECT COUNT(*)::BIGINT
      INTO v_vote_count
      FROM public.votes v
     WHERE v.election_id = p_election_id
       AND v.candidate_id::TEXT = v_candidate_id::TEXT;

    RETURN v_vote_count;
END;
$$;

-- Revoke default/PUBLIC and direct anon execution. Authenticated role execution
-- is required for PostgREST, while each aggregate function authorizes admins
-- inside its SECURITY DEFINER body.
REVOKE ALL ON FUNCTION public.get_election_analytics(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_election_results(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_election_voter_breakdown(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_my_candidate_performance(TEXT) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.get_election_analytics(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_election_results(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_election_voter_breakdown(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_candidate_performance(TEXT) TO authenticated;

COMMIT;
