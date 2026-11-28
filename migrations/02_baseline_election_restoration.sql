-- ==============================================================================
-- NACOS E-VOTING SYSTEM — STEP 02: SNAPSHOT BASELINE & SAFE ELECTION RESTORATION
-- Safe for Live Production: Non-destructive, idempotent, NEVER reopens historical elections.
-- Purpose:
-- 1. Record dynamic pre-migration counts in private schema _ops.migration_snapshot
--    (outside PostgREST exposure) so Migration 06 verifies zero data loss dynamically.
-- 2. Ensure public.elections exists with canonical columns (no duplicate 'session' col).
-- 3. Insert 'nacos-election-2024' ONLY if absent, defaulting safely to closed/disabled.
--    Uses ON CONFLICT (id) DO NOTHING — preserves existing live/closed rows untouched.
-- ==============================================================================

BEGIN;

-- 1. Create private _ops schema (hidden from PostgREST API roles)
CREATE SCHEMA IF NOT EXISTS _ops;
REVOKE ALL ON SCHEMA _ops FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS _ops.migration_snapshot (
    table_name TEXT PRIMARY KEY,
    row_count BIGINT NOT NULL,
    max_vote_timestamp BIGINT,
    captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
REVOKE ALL ON TABLE _ops.migration_snapshot FROM PUBLIC, anon, authenticated;

-- Capture initial baseline snapshot once (preserved if script is re-run)
INSERT INTO _ops.migration_snapshot (table_name, row_count, max_vote_timestamp)
SELECT 'users', COUNT(*), NULL FROM public.users
UNION ALL SELECT 'votes', COUNT(*), MAX(timestamp) FROM public.votes
UNION ALL SELECT 'candidates', COUNT(*), NULL FROM public.candidates
UNION ALL SELECT 'positions', COUNT(*), NULL FROM public.positions
UNION ALL SELECT 'aspirants', COUNT(*), NULL FROM public.aspirants
UNION ALL SELECT 'elections', COUNT(*), NULL FROM public.elections
UNION ALL SELECT 'settings', COUNT(*), NULL FROM public.settings
UNION ALL SELECT 'audit_logs', COUNT(*), NULL FROM public.audit_logs
ON CONFLICT (table_name) DO NOTHING;

-- 2. Ensure public.elections exists for fresh staging environments
CREATE TABLE IF NOT EXISTS public.elections (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    academic_session TEXT NOT NULL DEFAULT '2024/2025',
    description TEXT DEFAULT '',
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'live', 'closed', 'archived')),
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

-- 3. Non-destructively ensure all expected columns exist on public.elections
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

-- 4. Restore baseline election record ONLY if it does not already exist.
-- CRITICAL: Kept closed & voting disabled by default; NEVER alters existing rows!
INSERT INTO public.elections (
    id,
    title,
    academic_session,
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
    'Historical executive election for the Nigeria Association of Computing Students (NACOS).',
    '2024-05-01',
    '2026-11-08',
    'closed',
    false,
    ARRAY['All']::TEXT[],
    ARRAY['All']::TEXT[],
    false,
    true,
    '2.50',
    false,
    'admin-1',
    1714521600000,
    1714521600000
)
ON CONFLICT (id) DO NOTHING;

NOTIFY pgrst, 'reload schema';

COMMIT;
