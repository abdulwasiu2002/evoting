-- ==============================================================================
-- NACOS E-VOTING SYSTEM — STEP 03: SCHEMA, CONSTRAINTS, INDEXES & AUTH COLUMNS
-- Safe for Live Production: Non-destructive, preserves ALL existing votes & rows.
-- ==============================================================================

BEGIN;

-- 0. PREFLIGHT DATA INTEGRITY GUARDS
-- Aborts transaction immediately if unexpected duplicates or orphan FKs exist.
DO $$
DECLARE
    v_dup_groups BIGINT;
    v_orphan_count BIGINT;
BEGIN
    -- Live DB has 1 historical duplicate pair in nacos-election-2024.
    -- Abort if more than 1 duplicate group exists or if any duplicate exists outside baseline.
    SELECT COUNT(*) INTO v_dup_groups
    FROM (
        SELECT election_id, student_id, position
        FROM public.votes
        GROUP BY election_id, student_id, position
        HAVING COUNT(*) > 1
    ) d;

    IF v_dup_groups > 1 THEN
        RAISE EXCEPTION 'Preflight aborted: found % duplicate (election_id, student_id, position) vote groups (expected <= 1 historical group).', v_dup_groups;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.votes
        WHERE election_id <> 'nacos-election-2024'
        GROUP BY election_id, student_id, position
        HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'Preflight aborted: duplicate votes detected outside historical nacos-election-2024 baseline.';
    END IF;

    -- Verify zero orphan election_id references exist across child tables
    SELECT
        (SELECT COUNT(*) FROM public.positions p WHERE p.election_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.elections e WHERE e.id = p.election_id)) +
        (SELECT COUNT(*) FROM public.candidates c WHERE c.election_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.elections e WHERE e.id = c.election_id)) +
        (SELECT COUNT(*) FROM public.aspirants a WHERE a.election_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.elections e WHERE e.id = a.election_id)) +
        (SELECT COUNT(*) FROM public.votes v WHERE v.election_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.elections e WHERE e.id = v.election_id))
    INTO v_orphan_count;

    IF v_orphan_count > 0 THEN
        RAISE EXCEPTION 'Preflight aborted: % orphan election_id rows found that do not reference public.elections(id).', v_orphan_count;
    END IF;
END $$;

-- 1. Canonicalize public.elections columns (add min_cgpa_requirement if missing)
ALTER TABLE public.elections
    ADD COLUMN IF NOT EXISTS min_cgpa_requirement TEXT DEFAULT '2.50';

UPDATE public.elections
SET min_cgpa_requirement = '2.50'
WHERE min_cgpa_requirement IS NULL;

-- 2. Add Supabase Auth linkage columns to public.users
ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS email TEXT,
    ADD COLUMN IF NOT EXISTS auth_user_id UUID;

-- Allow auth-backed users without storing legacy plaintext password_hash
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'password_hash' AND is_nullable = 'NO'
    ) THEN
        ALTER TABLE public.users ALTER COLUMN password_hash DROP NOT NULL;
    END IF;
END $$;

-- Case-insensitive unique email index (allows NULL/empty for legacy accounts prior to claim)
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_lower_email
    ON public.users (LOWER(TRIM(email)))
    WHERE email IS NOT NULL AND TRIM(email) <> '';

-- Unique auth_user_id linkage
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_auth_user_id
    ON public.users (auth_user_id)
    WHERE auth_user_id IS NOT NULL;

-- Case-insensitive lookup index on matric_no
CREATE INDEX IF NOT EXISTS idx_users_lower_matric_no
    ON public.users (LOWER(TRIM(matric_no)));

-- 3. Ensure election_settings table exists with 1-to-1 FK and backfill from elections
CREATE TABLE IF NOT EXISTS public.election_settings (
    election_id TEXT PRIMARY KEY REFERENCES public.elections(id) ON DELETE CASCADE,
    start_date TEXT NOT NULL DEFAULT '',
    end_date TEXT NOT NULL DEFAULT '',
    is_voting_enabled BOOLEAN NOT NULL DEFAULT false,
    updated_at BIGINT DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
);

INSERT INTO public.election_settings (election_id, start_date, end_date, is_voting_enabled, updated_at)
SELECT
    e.id,
    COALESCE(e.start_date, ''),
    COALESCE(e.end_date, ''),
    (e.status = 'live' AND COALESCE(e.is_voting_enabled, false)),
    COALESCE(e.updated_at, (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT)
FROM public.elections e
ON CONFLICT (election_id) DO NOTHING;

-- 4. Ensure election_id columns exist without hardcoded legacy defaults
ALTER TABLE public.positions ADD COLUMN IF NOT EXISTS election_id TEXT;
ALTER TABLE public.candidates ADD COLUMN IF NOT EXISTS election_id TEXT;
ALTER TABLE public.aspirants ADD COLUMN IF NOT EXISTS election_id TEXT;
ALTER TABLE public.votes ADD COLUMN IF NOT EXISTS election_id TEXT;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS election_id TEXT;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS election_id TEXT;

-- Backfill any pre-existing NULL rows on election-scoped tables to baseline
UPDATE public.positions SET election_id = 'nacos-election-2024' WHERE election_id IS NULL;
UPDATE public.candidates SET election_id = 'nacos-election-2024' WHERE election_id IS NULL;
UPDATE public.aspirants SET election_id = 'nacos-election-2024' WHERE election_id IS NULL;
UPDATE public.votes SET election_id = 'nacos-election-2024' WHERE election_id IS NULL;
UPDATE public.settings SET election_id = 'nacos-election-2024' WHERE election_id IS NULL;

-- Remove unsafe DEFAULT 'nacos-election-2024' so future inserts must explicitly scope election_id
ALTER TABLE public.positions ALTER COLUMN election_id DROP DEFAULT;
ALTER TABLE public.candidates ALTER COLUMN election_id DROP DEFAULT;
ALTER TABLE public.aspirants ALTER COLUMN election_id DROP DEFAULT;
ALTER TABLE public.votes ALTER COLUMN election_id DROP DEFAULT;
ALTER TABLE public.settings ALTER COLUMN election_id DROP DEFAULT;
ALTER TABLE public.audit_logs ALTER COLUMN election_id DROP DEFAULT;

ALTER TABLE public.positions ALTER COLUMN election_id SET NOT NULL;
ALTER TABLE public.candidates ALTER COLUMN election_id SET NOT NULL;
ALTER TABLE public.aspirants ALTER COLUMN election_id SET NOT NULL;
ALTER TABLE public.votes ALTER COLUMN election_id SET NOT NULL;

-- 5. Foreign Keys pointing to public.elections(id) with ON DELETE RESTRICT
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE constraint_schema = 'public' AND table_name = 'positions' AND constraint_name = 'fk_positions_election'
    ) THEN
        ALTER TABLE public.positions
            ADD CONSTRAINT fk_positions_election FOREIGN KEY (election_id) REFERENCES public.elections(id) ON DELETE RESTRICT;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE constraint_schema = 'public' AND table_name = 'candidates' AND constraint_name = 'fk_candidates_election'
    ) THEN
        ALTER TABLE public.candidates
            ADD CONSTRAINT fk_candidates_election FOREIGN KEY (election_id) REFERENCES public.elections(id) ON DELETE RESTRICT;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE constraint_schema = 'public' AND table_name = 'aspirants' AND constraint_name = 'fk_aspirants_election'
    ) THEN
        ALTER TABLE public.aspirants
            ADD CONSTRAINT fk_aspirants_election FOREIGN KEY (election_id) REFERENCES public.elections(id) ON DELETE RESTRICT;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE constraint_schema = 'public' AND table_name = 'votes' AND constraint_name = 'fk_votes_election'
    ) THEN
        ALTER TABLE public.votes
            ADD CONSTRAINT fk_votes_election FOREIGN KEY (election_id) REFERENCES public.elections(id) ON DELETE RESTRICT;
    END IF;
END $$;

-- 6. POSITIONS: Upgrade PK(name) -> composite PK(election_id, name)
DO $$
DECLARE
    pk_constraint_name TEXT;
BEGIN
    SELECT constraint_name INTO pk_constraint_name
    FROM information_schema.table_constraints
    WHERE table_schema = 'public' AND table_name = 'positions' AND constraint_type = 'PRIMARY KEY';

    IF pk_constraint_name IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM information_schema.key_column_usage
            WHERE table_schema = 'public' AND table_name = 'positions'
              AND constraint_name = pk_constraint_name AND column_name = 'election_id'
        ) THEN
            EXECUTE 'ALTER TABLE public.positions DROP CONSTRAINT ' || quote_ident(pk_constraint_name);
            ALTER TABLE public.positions ADD PRIMARY KEY (election_id, name);
        END IF;
    ELSE
        ALTER TABLE public.positions ADD PRIMARY KEY (election_id, name);
    END IF;
END $$;

-- 7. CANDIDATES & ASPIRANTS: Composite uniqueness (election_id, matric_no)
DO $$
DECLARE
    u_constraint_name TEXT;
BEGIN
    FOR u_constraint_name IN
        SELECT constraint_name
        FROM information_schema.table_constraints
        WHERE table_schema = 'public' AND table_name = 'candidates' AND constraint_type = 'UNIQUE'
    LOOP
        IF EXISTS (
            SELECT 1 FROM information_schema.key_column_usage
            WHERE table_schema = 'public' AND table_name = 'candidates'
              AND constraint_name = u_constraint_name AND column_name = 'matric_no'
        ) AND NOT EXISTS (
            SELECT 1 FROM information_schema.key_column_usage
            WHERE table_schema = 'public' AND table_name = 'candidates'
              AND constraint_name = u_constraint_name AND column_name = 'election_id'
        ) THEN
            EXECUTE 'ALTER TABLE public.candidates DROP CONSTRAINT ' || quote_ident(u_constraint_name);
        END IF;
    END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_candidates_election_matric
    ON public.candidates (election_id, LOWER(TRIM(matric_no)));

CREATE UNIQUE INDEX IF NOT EXISTS idx_aspirants_election_matric
    ON public.aspirants (election_id, LOWER(TRIM(matric_no)));

-- 8. NON-DESTRUCTIVE FUTURE-PROOF DUPLICATE VOTE INDEX
-- Preserves all 2,754 historical votes (including the 1 historical duplicate pair in nacos-election-2024)
-- while enforcing strict database-level uniqueness for all future votes.
DO $$
DECLARE
    v_cutoff_ms BIGINT;
BEGIN
    SELECT GREATEST(
        COALESCE(MAX(timestamp), 0),
        (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
    )
    INTO v_cutoff_ms
    FROM public.votes;

    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = 'public'
          AND tablename = 'votes'
          AND indexname = 'uq_votes_future_one_per_position'
    ) THEN
        EXECUTE format(
            'CREATE UNIQUE INDEX uq_votes_future_one_per_position ON public.votes (election_id, student_id, position) WHERE timestamp > %s',
            v_cutoff_ms
        );
    END IF;
END $$;

-- 9. Performance indexes for election-scoped queries
CREATE INDEX IF NOT EXISTS idx_elections_status ON public.elections (status);
CREATE INDEX IF NOT EXISTS idx_votes_election_student_pos ON public.votes (election_id, student_id, position);
CREATE INDEX IF NOT EXISTS idx_votes_election_candidate ON public.votes (election_id, candidate_id);
CREATE INDEX IF NOT EXISTS idx_candidates_election_position ON public.candidates (election_id, position);
CREATE INDEX IF NOT EXISTS idx_aspirants_election_status ON public.aspirants (election_id, status);
CREATE INDEX IF NOT EXISTS idx_audit_logs_election_ts ON public.audit_logs (election_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_users_role_status ON public.users (role, status);

-- 10. Ensure PK id defaults exist cleanly on UUID/TEXT id tables
DO $$
DECLARE
    tbl TEXT;
    col_type TEXT;
    col_default TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['votes', 'audit_logs', 'users', 'candidates', 'aspirants', 'outgoing_executives']
    LOOP
        SELECT data_type, column_default
        INTO col_type, col_default
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = tbl AND column_name = 'id';

        IF col_type = 'uuid' AND (col_default IS NULL OR col_default = '') THEN
            EXECUTE format('ALTER TABLE public.%I ALTER COLUMN id SET DEFAULT gen_random_uuid()', tbl);
        ELSIF col_type IN ('text', 'character varying') AND (col_default IS NULL OR col_default = '') THEN
            EXECUTE format('ALTER TABLE public.%I ALTER COLUMN id SET DEFAULT gen_random_uuid()::text', tbl);
        END IF;
    END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
