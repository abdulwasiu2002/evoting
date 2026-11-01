-- ==============================================================================
-- NACOS E-VOTING SYSTEM — STEP 05: AUTHENTICATION, ACCESS CONTROL & RLS
-- Safe for Live Production: Non-destructive
-- Purpose:
-- 1. Secure table access for the application's authentication model (public.users via anon client).
-- 2. Prevent unauthorized modification or deletion of permanent vote records.
-- 3. Ensure anon role can perform required election configuration and ballot queries.
-- ==============================================================================

BEGIN;

-- 1. Table Grants
-- Ensure anon and authenticated roles have access to query and maintain data
GRANT USAGE ON SCHEMA public TO anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.elections TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.positions TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.candidates TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.aspirants TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.users TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.departments TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.settings TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.audit_logs TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.outgoing_executives TO anon, authenticated;

-- CRITICAL AUDIT PROTECTION:
-- Allow SELECT and INSERT on votes, but REVOKE UPDATE and DELETE from public roles!
-- Votes are immutable permanent records once cast.
GRANT SELECT, INSERT ON public.votes TO anon, authenticated;
REVOKE UPDATE, DELETE ON public.votes FROM anon, authenticated;

-- 2. Configure Row Level Security (RLS) on public.elections
ALTER TABLE public.elections ENABLE ROW LEVEL SECURITY;

-- Clean up any conflicting policies
DROP POLICY IF EXISTS "Public read access for elections" ON public.elections;
DROP POLICY IF EXISTS "Enable read access for all users" ON public.elections;
DROP POLICY IF EXISTS "Enable insert for authenticated users only" ON public.elections;
DROP POLICY IF EXISTS "Enable update for authenticated users only" ON public.elections;
DROP POLICY IF EXISTS "Allow anon manage elections" ON public.elections;
DROP POLICY IF EXISTS "Allow all for authenticated" ON public.elections;

-- RLS Policy: Anyone can read elections (required for voter portal, countdowns, results)
CREATE POLICY "Public read access for elections" 
    ON public.elections FOR SELECT 
    USING (true);

-- RLS Policy: Allow election management (insert, update, delete) for applet admin console
CREATE POLICY "Allow anon manage elections" 
    ON public.elections FOR ALL 
    USING (true) 
    WITH CHECK (true);

-- 3. Configure RLS on public.votes (Immutable Ballot Protection)
ALTER TABLE public.votes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read access for votes" ON public.votes;
DROP POLICY IF EXISTS "Allow insert for votes" ON public.votes;

CREATE POLICY "Public read access for votes" 
    ON public.votes FOR SELECT 
    USING (true);

CREATE POLICY "Allow insert for votes" 
    ON public.votes FOR INSERT 
    WITH CHECK (true);

-- Note: No UPDATE or DELETE policies are created for public.votes.
-- This ensures votes can never be modified or deleted via PostgREST.

-- 4. Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';

COMMIT;
