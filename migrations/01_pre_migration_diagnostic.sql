-- ==============================================================================
-- NACOS E-VOTING SYSTEM — STEP 01: PRE-MIGRATION DIAGNOSTIC
-- Run this in the Supabase SQL Editor BEFORE running any migrations.
-- This script is strictly read-only and does NOT modify any data.
-- ==============================================================================

-- 1. Verify table record counts
SELECT 'public.users' AS table_name, COUNT(*) AS record_count FROM public.users
UNION ALL
SELECT 'public.votes', COUNT(*) FROM public.votes
UNION ALL
SELECT 'public.candidates', COUNT(*) FROM public.candidates
UNION ALL
SELECT 'public.positions', COUNT(*) FROM public.positions
UNION ALL
SELECT 'public.aspirants', COUNT(*) FROM public.aspirants
UNION ALL
SELECT 'public.elections', COUNT(*) FROM public.elections
UNION ALL
SELECT 'public.settings', COUNT(*) FROM public.settings
UNION ALL
SELECT 'public.audit_logs', COUNT(*) FROM public.audit_logs;

-- 2. Inspect election_id distribution across tables
SELECT 'votes' AS source_table, COALESCE(election_id, 'NULL') AS election_id, COUNT(*) AS count
FROM public.votes GROUP BY election_id
UNION ALL
SELECT 'candidates', COALESCE(election_id, 'NULL'), COUNT(*)
FROM public.candidates GROUP BY election_id
UNION ALL
SELECT 'positions', COALESCE(election_id, 'NULL'), COUNT(*)
FROM public.positions GROUP BY election_id
UNION ALL
SELECT 'aspirants', COALESCE(election_id, 'NULL'), COUNT(*)
FROM public.aspirants GROUP BY election_id;

-- 3. Diagnostic: Identify the historical duplicate vote pair
-- (Both records refer to the same candidate for the same voter & position in nacos-election-2024)
SELECT 
    v.student_id,
    v.position,
    v.election_id,
    COUNT(*) as duplicate_count,
    ARRAY_AGG(v.id) as vote_ids,
    ARRAY_AGG(v.candidate_id) as candidate_ids,
    ARRAY_AGG(v.timestamp) as timestamps
FROM public.votes v
GROUP BY v.student_id, v.position, v.election_id
HAVING COUNT(*) > 1;

-- 4. Check existing columns of public.elections
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'elections'
ORDER BY ordinal_position;
