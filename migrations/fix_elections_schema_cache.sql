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

COMMIT;

-- 4. Reload PostgREST schema cache so PostgREST immediately recognizes all columns
NOTIFY pgrst, 'reload schema';
