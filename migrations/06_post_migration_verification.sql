-- ==============================================================================
-- NACOS E-VOTING SYSTEM — STEP 06: POST-MIGRATION VERIFICATION
-- Run this in the Supabase SQL Editor AFTER running migrations 02 through 05.
-- Strictly read-only validation script.
-- ==============================================================================

-- 1. Verify Data Preservation (Must match or exceed pre-migration counts exactly)
SELECT 
    'public.users' AS table_name, 
    COUNT(*) AS current_count, 
    362 AS expected_minimum,
    CASE WHEN COUNT(*) >= 362 THEN 'VERIFIED: ALL USERS PRESERVED' ELSE 'WARNING: COUNT LOWER THAN EXPECTED' END AS status
FROM public.users
UNION ALL
SELECT 
    'public.votes', 
    COUNT(*), 
    2754,
    CASE WHEN COUNT(*) = 2754 THEN 'VERIFIED: ALL 2,754 VOTES PRESERVED' ELSE 'CHECK COUNT' END
FROM public.votes
UNION ALL
SELECT 
    'public.candidates', 
    COUNT(*), 
    22,
    CASE WHEN COUNT(*) >= 22 THEN 'VERIFIED: CANDIDATES PRESERVED' ELSE 'CHECK COUNT' END
FROM public.candidates
UNION ALL
SELECT 
    'public.positions', 
    COUNT(*), 
    18,
    CASE WHEN COUNT(*) >= 18 THEN 'VERIFIED: POSITIONS PRESERVED' ELSE 'CHECK COUNT' END
FROM public.positions
UNION ALL
SELECT 
    'public.aspirants', 
    COUNT(*), 
    24,
    CASE WHEN COUNT(*) >= 24 THEN 'VERIFIED: ASPIRANTS PRESERVED' ELSE 'CHECK COUNT' END
FROM public.aspirants
UNION ALL
SELECT 
    'public.elections', 
    COUNT(*), 
    1,
    CASE WHEN COUNT(*) >= 1 THEN 'VERIFIED: ELECTION RESTORED' ELSE 'FAILED: NO ELECTION FOUND' END
FROM public.elections;

-- 2. Verify Baseline Election Record Details
SELECT 
    id,
    title,
    academic_session,
    session,
    status,
    is_voting_enabled,
    start_date,
    end_date,
    eligible_levels,
    eligible_departments
FROM public.elections
WHERE id = 'nacos-election-2024';

-- 3. Verify Database-Side Aggregation RPC Function
SELECT public.get_election_analytics('nacos-election-2024') AS analytics_output;

-- 4. Verify Active Foreign Keys
SELECT 
    tc.table_name, 
    kcu.column_name, 
    ccu.table_name AS foreign_table_name,
    ccu.column_name AS foreign_column_name 
FROM information_schema.table_constraints AS tc 
JOIN information_schema.key_column_usage AS kcu
  ON tc.constraint_name = kcu.constraint_name
  AND tc.table_schema = kcu.table_schema
JOIN information_schema.constraint_column_usage AS ccu
  ON ccu.constraint_name = tc.constraint_name
  AND ccu.table_schema = tc.table_schema
WHERE tc.constraint_type = 'FOREIGN KEY' 
  AND ccu.table_name = 'elections';

-- 5. Confirm RPC Function Signatures
SELECT 
    routine_name, 
    routine_type, 
    security_type
FROM information_schema.routines
WHERE routine_schema = 'public' 
  AND routine_name IN ('cast_vote_atomic', 'set_election_status_atomic', 'get_election_analytics');
