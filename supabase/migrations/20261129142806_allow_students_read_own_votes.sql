BEGIN;

-- Allow authenticated students to read only their own vote receipts.
-- Vote writes remain available exclusively through cast_vote_atomic().
REVOKE ALL ON TABLE public.votes FROM anon;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.votes FROM authenticated;
GRANT SELECT ON TABLE public.votes TO authenticated;

DROP POLICY IF EXISTS votes_student_read_own ON public.votes;
CREATE POLICY votes_student_read_own
    ON public.votes
    FOR SELECT
    TO authenticated
    USING (student_id = public.current_app_user_id());

-- Admin safeguards need only know whether matching votes exist. These RPCs
-- return a boolean and never return vote rows or voter identifiers.
CREATE OR REPLACE FUNCTION public.admin_election_has_votes(p_election_id TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Administrator access required.' USING ERRCODE = '42501';
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.votes v
        WHERE v.election_id = p_election_id
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_position_has_votes(
    p_election_id TEXT,
    p_position TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $$
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Administrator access required.' USING ERRCODE = '42501';
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.votes v
        WHERE v.election_id = p_election_id
          AND LOWER(TRIM(v.position)) = LOWER(TRIM(p_position))
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_election_has_votes(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_position_has_votes(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_election_has_votes(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_position_has_votes(TEXT, TEXT) TO authenticated;

COMMIT;
