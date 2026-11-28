-- ==============================================================================
-- DEPRECATED — DO NOT EXECUTE IN PRODUCTION
-- Superseded by numbered migrations 01 through 06.
-- Kept for historical reference only (contains permissive anon ALL policy).
-- ==============================================================================
-- NACOS E-VOTING SYSTEM — NON-DESTRUCTIVE ELECTIONS SCHEMA CACHE FIX
-- Safe for Live Production: Preserves All Existing Records & Tables
-- ==============================================================================

BEGIN;

-- 1. Non-destructively add all required columns to public.elections if they don't exist
ALTER TABLE public.elections 
    ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '',
    ADD COLUMN IF NOT EXISTS is_voting_enabled BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS eligible_levels TEXT[] DEFAULT ARRAY['All']::TEXT[],
    ADD COLUMN IF NOT EXISTS eligible_departments TEXT[] DEFAULT ARRAY['All']::TEXT[],
    ADD COLUMN IF NOT EXISTS aspirant_registration_open BOOLEAN DEFAULT true,
    ADD COLUMN IF NOT EXISTS aspirant_fee_required BOOLEAN DEFAULT true,
    ADD COLUMN IF NOT EXISTS created_by TEXT DEFAULT 'admin-1',
    ADD COLUMN IF NOT EXISTS created_at BIGINT DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT,
    ADD COLUMN IF NOT EXISTS updated_at BIGINT DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT;

-- 2. Backfill safe default values for any existing records where columns are NULL
UPDATE public.elections 
SET eligible_levels = ARRAY['All']::TEXT[] 
WHERE eligible_levels IS NULL;

UPDATE public.elections 
SET eligible_departments = ARRAY['All']::TEXT[] 
WHERE eligible_departments IS NULL;

UPDATE public.elections 
SET aspirant_registration_open = true 
WHERE aspirant_registration_open IS NULL;

UPDATE public.elections 
SET aspirant_fee_required = true 
WHERE aspirant_fee_required IS NULL;

UPDATE public.elections 
SET created_at = (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT 
WHERE created_at IS NULL;

UPDATE public.elections 
SET updated_at = (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT 
WHERE updated_at IS NULL;

-- 3. Confirm election_id columns on related tables (idempotent, safe)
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

-- 4. Ensure RLS policies on public.elections permit anon and authenticated roles
ALTER TABLE public.elections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read of active/scheduled elections" ON public.elections;
CREATE POLICY "Allow public read of active/scheduled elections"
    ON public.elections FOR SELECT
    TO authenticated, anon
    USING (true);

DROP POLICY IF EXISTS "Allow admin manage elections" ON public.elections;
CREATE POLICY "Allow admin manage elections"
    ON public.elections FOR ALL
    TO authenticated, anon
    USING (true)
    WITH CHECK (true);

-- 5. Ensure baseline live election record exists
INSERT INTO public.elections (
    id,
    title,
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
    created_by,
    created_at,
    updated_at
) VALUES (
    'nacos-election-2024',
    'NACOS General Elections 2024/2025',
    '2024/2025',
    'Official executive elections for the Nigeria Association of Computing Students (NACOS).',
    TO_CHAR(NOW(), 'YYYY-MM-DD'),
    TO_CHAR(NOW() + INTERVAL '7 days', 'YYYY-MM-DD'),
    'live',
    true,
    ARRAY['All']::TEXT[],
    ARRAY['All']::TEXT[],
    true,
    true,
    'admin-1',
    (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT,
    (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
)
ON CONFLICT (id) DO NOTHING;

COMMIT;

-- 6. Reload PostgREST schema cache so PostgREST immediately recognizes all columns & policies
NOTIFY pgrst, 'reload schema';
