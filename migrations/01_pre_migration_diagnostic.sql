-- ==============================================================================
-- NACOS E-VOTING SYSTEM — STEP 01: PRE-MIGRATION DIAGNOSTIC (READ-ONLY)
-- Run this in the Supabase SQL Editor BEFORE running migrations 02 through 06.
-- Strictly read-only: makes ZERO schema or data modifications.
-- ==============================================================================

-- 1. Live record counts across all 12 tables
SELECT 'public.users' AS table_name, COUNT(*) AS record_count FROM public.users
UNION ALL SELECT 'public.votes', COUNT(*) FROM public.votes
UNION ALL SELECT 'public.candidates', COUNT(*) FROM public.candidates
UNION ALL SELECT 'public.positions', COUNT(*) FROM public.positions
UNION ALL SELECT 'public.aspirants', COUNT(*) FROM public.aspirants
UNION ALL SELECT 'public.elections', COUNT(*) FROM public.elections
UNION ALL SELECT 'public.election_settings', COUNT(*) FROM public.election_settings
UNION ALL SELECT 'public.settings', COUNT(*) FROM public.settings
UNION ALL SELECT 'public.audit_logs', COUNT(*) FROM public.audit_logs
UNION ALL SELECT 'public.departments', COUNT(*) FROM public.departments
UNION ALL SELECT 'public.outgoing_executives', COUNT(*) FROM public.outgoing_executives
UNION ALL SELECT 'public.app_state', COUNT(*) FROM public.app_state;

-- 2. Inspect existing elections and live status
SELECT
    id,
    title,
    academic_session,
    status,
    is_voting_enabled,
    start_date,
    end_date,
    allow_concurrent_live,
    aspirant_registration_open,
    aspirant_fee_required
FROM public.elections
ORDER BY created_at DESC;

-- 3. Inspect public.elections columns and types
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'elections'
ORDER BY ordinal_position;

-- 4. Inspect public.users columns and auth readiness (0 auth.users expected pre-migration)
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'users'
ORDER BY ordinal_position;

SELECT
    (SELECT COUNT(*) FROM auth.users) AS total_auth_users,
    (SELECT COUNT(*) FROM public.users WHERE auth_user_id IS NOT NULL) AS linked_public_users,
    (SELECT COUNT(*) FROM public.users WHERE email IS NOT NULL AND TRIM(email) <> '') AS users_with_email,
    (SELECT COUNT(*) FROM public.users WHERE role = 'admin') AS admin_accounts;

-- 5. Inspect RLS status across all 12 public tables
SELECT
    c.relname AS table_name,
    c.relrowsecurity AS rls_enabled,
    c.relforcerowsecurity AS rls_forced
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND c.relname IN (
    'users', 'votes', 'audit_logs', 'candidates', 'positions', 'aspirants',
    'departments', 'elections', 'settings', 'app_state', 'election_settings', 'outgoing_executives'
  )
ORDER BY c.relname;

-- 6. Inspect election_id distribution across scoped tables
SELECT 'votes' AS source_table, COALESCE(election_id, 'NULL') AS election_id, COUNT(*) AS row_count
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

-- 7. Check for orphan election_id values (must return 0 rows)
SELECT 'positions' AS table_name, election_id FROM public.positions
WHERE election_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.elections e WHERE e.id = election_id)
UNION ALL
SELECT 'candidates', election_id FROM public.candidates
WHERE election_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.elections e WHERE e.id = election_id)
UNION ALL
SELECT 'aspirants', election_id FROM public.aspirants
WHERE election_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.elections e WHERE e.id = election_id)
UNION ALL
SELECT 'votes', election_id FROM public.votes
WHERE election_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.elections e WHERE e.id = election_id);

-- 8. Check MAX(votes.timestamp) and duplicate vote groups (read-only)
SELECT MAX(timestamp) AS max_vote_timestamp_ms FROM public.votes;

SELECT
    v.election_id,
    v.student_id,
    v.position,
    COUNT(*) AS duplicate_count,
    ARRAY_AGG(v.id::TEXT) AS vote_ids,
    ARRAY_AGG(v.candidate_id::TEXT) AS candidate_ids,
    ARRAY_AGG(v.timestamp) AS timestamps
FROM public.votes v
GROUP BY v.election_id, v.student_id, v.position
HAVING COUNT(*) > 1;

-- 9. Check primary keys, unique constraints, and indexes on scoped tables
SELECT
    tc.table_name,
    tc.constraint_name,
    tc.constraint_type,
    STRING_AGG(kcu.column_name, ', ' ORDER BY kcu.ordinal_position) AS columns
FROM information_schema.table_constraints tc
LEFT JOIN information_schema.key_column_usage kcu
  ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
WHERE tc.table_schema = 'public'
  AND tc.table_name IN ('elections', 'election_settings', 'positions', 'candidates', 'aspirants', 'votes', 'users')
GROUP BY tc.table_name, tc.constraint_name, tc.constraint_type
ORDER BY tc.table_name, tc.constraint_type;
