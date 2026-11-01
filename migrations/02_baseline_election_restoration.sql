-- ==============================================================================
-- NACOS E-VOTING SYSTEM — STEP 02: BASELINE ELECTION RESTORATION
-- Safe for Live Production: Non-destructive, idempotent
-- Purpose:
-- 1. Ensure public.elections table has all required columns.
-- 2. Restore the baseline record for 'nacos-election-2024' (so foreign keys can reference it).
-- 3. Sync start/end dates and voting enabled state with current live parameters.
-- ==============================================================================

BEGIN;

-- 1. Create elections table if it doesn't already exist
CREATE TABLE IF NOT EXISTS public.elections (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    academic_session TEXT NOT NULL DEFAULT '2024/2025',
    description TEXT DEFAULT '',
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',
    is_voting_enabled BOOLEAN NOT NULL DEFAULT false,
    eligible_levels TEXT[] DEFAULT ARRAY['All']::TEXT[],
    eligible_departments TEXT[] DEFAULT ARRAY['All']::TEXT[],
    aspirant_registration_open BOOLEAN DEFAULT true,
    aspirant_fee_required BOOLEAN DEFAULT true,
    min_cgpa_requirement TEXT DEFAULT '2.50',
    allow_concurrent_live BOOLEAN DEFAULT false,
    created_by TEXT DEFAULT 'admin-1',
    created_at BIGINT DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT,
    updated_at BIGINT DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
);

-- 2. Non-destructively add any missing columns if table already existed
ALTER TABLE public.elections
    ADD COLUMN IF NOT EXISTS academic_session TEXT DEFAULT '2024/2025',
    ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '',
    ADD COLUMN IF NOT EXISTS is_voting_enabled BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS eligible_levels TEXT[] DEFAULT ARRAY['All']::TEXT[],
    ADD COLUMN IF NOT EXISTS eligible_departments TEXT[] DEFAULT ARRAY['All']::TEXT[],
    ADD COLUMN IF NOT EXISTS aspirant_registration_open BOOLEAN DEFAULT true,
    ADD COLUMN IF NOT EXISTS aspirant_fee_required BOOLEAN DEFAULT true,
    ADD COLUMN IF NOT EXISTS min_cgpa_requirement TEXT DEFAULT '2.50',
    ADD COLUMN IF NOT EXISTS allow_concurrent_live BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS created_by TEXT DEFAULT 'admin-1',
    ADD COLUMN IF NOT EXISTS created_at BIGINT DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT,
    ADD COLUMN IF NOT EXISTS updated_at BIGINT DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT;

-- 3. Add column 'session' as alias column if not already present
-- (Ensures backward compatibility if legacy queries select or insert 'session')
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name = 'elections' AND column_name = 'session'
    ) THEN
        ALTER TABLE public.elections ADD COLUMN session TEXT DEFAULT '2024/2025';
    END IF;
END $$;

-- 4. Sync 'session' column from 'academic_session'
UPDATE public.elections
SET session = academic_session
WHERE session IS NULL OR session = '';

-- 5. Restore the baseline live election record if missing
-- (Uses ID 'nacos-election-2024' which matches all 2,754 votes, 22 candidates, 18 positions, 24 aspirants)
INSERT INTO public.elections (
    id,
    title,
    academic_session,
    session,
    description,
    start_date,
    end_date,
    status,
    is_voting_enabled,
    eligible_levels,
    eligible_departments,
    aspirant_registration_open,
    aspirant_fee_required,
    min_cgpa_requirement,
    allow_concurrent_live,
    created_by,
    created_at,
    updated_at
)
VALUES (
    'nacos-election-2024',
    'NACOS General Elections 2024/2025',
    '2024/2025',
    '2024/2025',
    'The official live executive election for the Nigeria Association of Computing Students (NACOS).',
    '2024-05-01',
    '2026-11-08',
    'live',
    true,
    ARRAY['All']::TEXT[],
    ARRAY['All']::TEXT[],
    true,
    true,
    '2.50',
    false,
    'admin-1',
    1714521600000,
    (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
)
ON CONFLICT (id) DO UPDATE SET
    academic_session = EXCLUDED.academic_session,
    session = EXCLUDED.session,
    status = EXCLUDED.status,
    is_voting_enabled = EXCLUDED.is_voting_enabled,
    updated_at = (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT;

-- 6. Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';

COMMIT;
