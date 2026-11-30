-- Persistent per-authenticated-user rate limit for manifesto analysis.
-- This migration is local only and must be reviewed before any staging application.

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.manifesto_analysis_rate_limits (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    window_started_at TIMESTAMPTZ NOT NULL,
    request_count INTEGER NOT NULL CHECK (request_count >= 1),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE private.manifesto_analysis_rate_limits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE private.manifesto_analysis_rate_limits FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.consume_manifesto_analysis_request()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, private
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_now TIMESTAMPTZ := clock_timestamp();
    v_request_count INTEGER;
BEGIN
    IF v_user_id IS NULL THEN
        RETURN FALSE;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.users AS u
        WHERE u.auth_user_id = v_user_id
          AND u.role = 'student'
          AND u.status = 'approved'
    ) THEN
        RETURN FALSE;
    END IF;

    INSERT INTO private.manifesto_analysis_rate_limits AS limits (
        user_id,
        window_started_at,
        request_count,
        updated_at
    )
    VALUES (v_user_id, v_now, 1, v_now)
    ON CONFLICT (user_id) DO UPDATE
    SET window_started_at = CASE
            WHEN limits.window_started_at <= v_now - INTERVAL '1 hour'
                THEN v_now
            ELSE limits.window_started_at
        END,
        request_count = CASE
            WHEN limits.window_started_at <= v_now - INTERVAL '1 hour'
                THEN 1
            ELSE LEAST(limits.request_count + 1, 11)
        END,
        updated_at = v_now
    RETURNING request_count INTO v_request_count;

    RETURN v_request_count <= 10;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_manifesto_analysis_request() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_manifesto_analysis_request() TO authenticated;
