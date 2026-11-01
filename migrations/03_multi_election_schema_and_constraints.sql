-- ==============================================================================
-- NACOS E-VOTING SYSTEM — STEP 03: MULTI-ELECTION SCHEMA & COMPOSITE CONSTRAINTS
-- Safe for Live Production: Non-destructive, preserves all 2,754 votes & candidates
-- Purpose:
-- 1. Ensure foreign key integrity linking all resources to public.elections(id).
-- 2. Upgrade single-column unique constraints to composite (election_id, ...) constraints.
-- 3. Add high-performance B-tree indexes for election-scoped queries.
-- ==============================================================================

BEGIN;

-- 1. Ensure election_id columns are present on all child tables
ALTER TABLE public.positions 
    ADD COLUMN IF NOT EXISTS election_id TEXT DEFAULT 'nacos-election-2024';

ALTER TABLE public.candidates 
    ADD COLUMN IF NOT EXISTS election_id TEXT DEFAULT 'nacos-election-2024';

ALTER TABLE public.aspirants 
    ADD COLUMN IF NOT EXISTS election_id TEXT DEFAULT 'nacos-election-2024';

ALTER TABLE public.votes 
    ADD COLUMN IF NOT EXISTS election_id TEXT DEFAULT 'nacos-election-2024';

ALTER TABLE public.settings 
    ADD COLUMN IF NOT EXISTS election_id TEXT DEFAULT 'nacos-election-2024';

ALTER TABLE public.audit_logs 
    ADD COLUMN IF NOT EXISTS election_id TEXT DEFAULT 'nacos-election-2024';

-- 2. Ensure any legacy NULL election_id is set to the baseline
UPDATE public.positions SET election_id = 'nacos-election-2024' WHERE election_id IS NULL;
UPDATE public.candidates SET election_id = 'nacos-election-2024' WHERE election_id IS NULL;
UPDATE public.aspirants SET election_id = 'nacos-election-2024' WHERE election_id IS NULL;
UPDATE public.votes SET election_id = 'nacos-election-2024' WHERE election_id IS NULL;
UPDATE public.settings SET election_id = 'nacos-election-2024' WHERE election_id IS NULL;
UPDATE public.audit_logs SET election_id = 'nacos-election-2024' WHERE election_id IS NULL;

-- 3. Foreign Key Constraints (pointing to public.elections(id))
-- Use DO blocks to safely add if not exists
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints 
        WHERE constraint_schema = 'public' AND table_name = 'positions' AND constraint_name = 'fk_positions_election'
    ) THEN
        ALTER TABLE public.positions 
            ADD CONSTRAINT fk_positions_election FOREIGN KEY (election_id) REFERENCES public.elections(id) ON DELETE RESTRICT;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints 
        WHERE constraint_schema = 'public' AND table_name = 'candidates' AND constraint_name = 'fk_candidates_election'
    ) THEN
        ALTER TABLE public.candidates 
            ADD CONSTRAINT fk_candidates_election FOREIGN KEY (election_id) REFERENCES public.elections(id) ON DELETE RESTRICT;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints 
        WHERE constraint_schema = 'public' AND table_name = 'aspirants' AND constraint_name = 'fk_aspirants_election'
    ) THEN
        ALTER TABLE public.aspirants 
            ADD CONSTRAINT fk_aspirants_election FOREIGN KEY (election_id) REFERENCES public.elections(id) ON DELETE RESTRICT;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints 
        WHERE constraint_schema = 'public' AND table_name = 'votes' AND constraint_name = 'fk_votes_election'
    ) THEN
        ALTER TABLE public.votes 
            ADD CONSTRAINT fk_votes_election FOREIGN KEY (election_id) REFERENCES public.elections(id) ON DELETE RESTRICT;
    END IF;
END $$;

-- 4. POSITIONS: Composite Uniqueness (election_id, name)
-- If positions table has a single-column primary key on 'name', we replace it with composite unique constraint
DO $$
DECLARE
    pk_constraint_name TEXT;
BEGIN
    -- Find existing primary key constraint on positions if it only covers 'name'
    SELECT constraint_name INTO pk_constraint_name
    FROM information_schema.table_constraints
    WHERE table_schema = 'public' AND table_name = 'positions' AND constraint_type = 'PRIMARY KEY';

    -- If existing PK is just on 'name', drop and recreate as composite PK (election_id, name)
    IF pk_constraint_name IS NOT NULL THEN
        -- Only alter if PK does not already include election_id
        IF NOT EXISTS (
            SELECT 1 FROM information_schema.key_column_usage
            WHERE table_schema = 'public' AND table_name = 'positions' 
              AND constraint_name = pk_constraint_name AND column_name = 'election_id'
        ) THEN
            EXECUTE 'ALTER TABLE public.positions DROP CONSTRAINT ' || quote_ident(pk_constraint_name);
            ALTER TABLE public.positions ADD PRIMARY KEY (election_id, name);
        END IF;
    END IF;
END $$;

-- 5. CANDIDATES: Upgrade UNIQUE (matric_no) to composite UNIQUE (election_id, matric_no)
DO $$
DECLARE
    u_constraint_name TEXT;
BEGIN
    FOR u_constraint_name IN 
        SELECT constraint_name 
        FROM information_schema.table_constraints
        WHERE table_schema = 'public' AND table_name = 'candidates' AND constraint_type = 'UNIQUE'
    LOOP
        -- Check if it covers matric_no alone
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

-- Ensure composite uniqueness for candidates
CREATE UNIQUE INDEX IF NOT EXISTS idx_candidates_election_matric 
    ON public.candidates (election_id, matric_no);

-- 6. ASPIRANTS: Composite uniqueness (election_id, matric_no)
CREATE UNIQUE INDEX IF NOT EXISTS idx_aspirants_election_matric 
    ON public.aspirants (election_id, matric_no);

-- 7. PERFORMANCE INDEXES for Election-Scoped Queries
CREATE INDEX IF NOT EXISTS idx_elections_status 
    ON public.elections (status);

CREATE INDEX IF NOT EXISTS idx_votes_election_student_pos 
    ON public.votes (election_id, student_id, position);

CREATE INDEX IF NOT EXISTS idx_votes_election_candidate 
    ON public.votes (election_id, candidate_id);

CREATE INDEX IF NOT EXISTS idx_candidates_election_position 
    ON public.candidates (election_id, position);

CREATE INDEX IF NOT EXISTS idx_aspirants_election_status 
    ON public.aspirants (election_id, status);

CREATE INDEX IF NOT EXISTS idx_users_role_status 
    ON public.users (role, status);

-- 8. Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';

COMMIT;
