import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path: string) => readFile(new URL(path, import.meta.url), 'utf8');
const [historyMigration, oldVoteMigration, newMigration, serviceSource, dashboard, trustedAdminSql] = await Promise.all([
  read('../migrations/05_authentication_and_rls.sql'),
  read('../supabase/migrations/20261129142806_allow_students_read_own_votes.sql'),
  read('../supabase/migrations/20261130160000_restrict_vote_and_results_access.sql'),
  read('../services/mockDb.ts'),
  read('../pages/StudentDashboard.tsx'),
  read('../migrations/04_voting_integrity_and_rpc.sql'),
]);

let checkCount = 0;
const expect = (condition: unknown, message: string) => {
  checkCount += 1;
  assert.ok(condition, message);
};

expect(historyMigration.includes('CREATE POLICY "votes_read_own_or_admin"'), 'historical permissive policy is identified');
expect(/DROP POLICY IF EXISTS\s+"votes_read_own_or_admin"\s+ON public\.votes/i.test(newMigration), 'new migration explicitly removes the old admin-wide vote policy');
expect(/CREATE POLICY votes_student_read_own[\s\S]*?USING\s*\(student_id::TEXT\s*=\s*public\.current_app_user_id\(\)\)/i.test(newMigration), 'remaining vote read policy is student-owned');
expect(/REVOKE ALL ON TABLE public\.votes FROM PUBLIC, anon, authenticated/i.test(newMigration), 'vote table access is revoked from PUBLIC, anon, and authenticated before narrowly granting SELECT');
expect(/GRANT SELECT ON TABLE public\.votes TO authenticated/i.test(newMigration), 'authenticated own-row reads retain table SELECT privilege');
expect(/REVOKE ALL ON TABLE public\.votes FROM anon/i.test(oldVoteMigration), 'previous migration also denies anon access');
expect(/REVOKE ALL ON TABLE public\.votes FROM PUBLIC, anon, authenticated/i.test(newMigration), 'authenticated direct vote writes and anon access are revoked before SELECT is re-granted');
expect(/CREATE OR REPLACE FUNCTION public\.cast_vote_atomic/i.test(trustedAdminSql), 'existing atomic vote RPC remains in the baseline and is not replaced by this migration');
const adminHelper = trustedAdminSql.match(/CREATE OR REPLACE FUNCTION public\.is_admin\(\)([\s\S]*?)\n\$\$;/i)?.[0];
expect(adminHelper, 'existing trusted admin helper is present');
expect(/auth\.uid\(\)/i.test(adminHelper!), 'admin helper derives identity from auth.uid()');
expect(/raw_app_meta_data\s*->>\s*'role'\s*\)\s*=\s*'admin'/i.test(adminHelper!), 'admin helper uses trusted app metadata, not user-editable metadata');
expect(/u\.role\s*=\s*'admin'[\s\S]*?u\.status\s*=\s*'approved'/i.test(adminHelper!), 'admin helper requires an approved admin profile');

for (const [name, signature] of [
  ['get_election_results', 'public.get_election_results(TEXT)'],
  ['get_election_analytics', 'public.get_election_analytics(TEXT)'],
  ['get_election_voter_breakdown', 'public.get_election_voter_breakdown(TEXT)'],
]) {
  const functionSql = newMigration.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\n\\$\\$;`, 'i'))?.[0];
  expect(functionSql, `${name} is redefined in the forward migration`);
  expect(/SECURITY DEFINER[\s\S]*?SET search_path = pg_catalog, public, auth, pg_temp/i.test(functionSql!), `${name} uses SECURITY DEFINER with a fixed search_path`);
  expect(/IF NOT public\.is_admin\(\) THEN[\s\S]*?ERRCODE = '42501'/i.test(functionSql!), `${name} enforces trusted admin identity inside the function`);
  expect(newMigration.includes(`REVOKE ALL ON FUNCTION ${signature} FROM PUBLIC, anon, authenticated;`), `${name} execution is revoked before explicit grants`);
  expect(newMigration.includes(`GRANT EXECUTE ON FUNCTION ${signature} TO authenticated;`), `${name} is executable by authenticated role and checks admin internally`);
}

const candidateRpc = newMigration.match(/CREATE OR REPLACE FUNCTION public\.get_my_candidate_performance\(p_election_id TEXT\)([\s\S]*?)\n\$\$;/i)?.[0];
expect(candidateRpc, 'identity-checked candidate performance RPC is defined with only an election ID parameter');
expect(/RETURNS BIGINT/i.test(candidateRpc!), 'candidate RPC returns only a count');
expect(/SECURITY DEFINER[\s\S]*?SET search_path = pg_catalog, public, auth, pg_temp/i.test(candidateRpc!), 'candidate RPC uses SECURITY DEFINER with fixed search_path');
expect(/v_uid UUID := auth\.uid\(\)/i.test(candidateRpc!), 'candidate RPC derives caller identity from auth.uid()');
expect(/u\.auth_user_id = v_uid[\s\S]*?u\.role = 'student'[\s\S]*?u\.status = 'approved'/i.test(candidateRpc!), 'candidate RPC requires the caller’s approved student profile');
expect(/JOIN public\.aspirants a[\s\S]*?a\.status = 'approved'/i.test(candidateRpc!), 'candidate RPC requires an approved aspirant application');
expect(/LOWER\(TRIM\(c\.matric_no\)\) = LOWER\(TRIM\(v_matric_no\)\)/i.test(candidateRpc!), 'candidate record is derived from the authenticated student profile');
expect(/IF NOT FOUND THEN\s+RETURN NULL/i.test(candidateRpc!), 'non-candidates receive an empty result');
expect(/COUNT\(\*\)::BIGINT[\s\S]*?v\.election_id = p_election_id[\s\S]*?v\.candidate_id::TEXT = v_candidate_id::TEXT/i.test(candidateRpc!), 'candidate RPC counts only that derived candidate in the requested election');
expect(!/p_candidate_id|p_matric_no|p_student_id/i.test(candidateRpc!), 'candidate identity is not caller-supplied');
expect(/REVOKE ALL ON FUNCTION public\.get_my_candidate_performance\(TEXT\) FROM PUBLIC, anon, authenticated/i.test(newMigration), 'candidate RPC denies PUBLIC and anon execution by default');
expect(/GRANT EXECUTE ON FUNCTION public\.get_my_candidate_performance\(TEXT\) TO authenticated/i.test(newMigration), 'candidate RPC is callable only by authenticated role, then validates identity internally');

const supabaseService = serviceSource.slice(serviceSource.indexOf('export class SupabaseDB'));
const candidateMethod = supabaseService.match(/async getMyCandidateVoteCount\([\s\S]*?\n  async getAuditLogs/);
expect(candidateMethod, 'Supabase service exposes the own-candidate-count method');
expect(/supabase\.rpc\('get_my_candidate_performance',\s*\{\s*p_election_id:\s*targetId\s*\}\)/.test(candidateMethod![0]), 'Supabase RPC sends only the election ID');
expect(!/get_election_results/.test(candidateMethod![0]), 'candidate widget no longer loads election-wide results');
expect(/async getResults\([\s\S]*?supabase\.rpc\('get_election_results'/.test(supabaseService), 'administrator full-results service remains available');
expect(/async getElectionStats\([\s\S]*?supabase\.rpc\('get_election_analytics'/.test(supabaseService), 'administrator analytics service remains available');
expect(/async getVoterBreakdown\([\s\S]*?supabase\.rpc\('get_election_voter_breakdown'/.test(supabaseService), 'administrator voter-breakdown service remains available');
expect(/getMyCandidateVoteCount\(user\.matricNo, selectedElectionId\)/.test(dashboard), 'student dashboard requests only its own candidate performance');
expect(!/db\.getResults\(selectedElectionId\)/.test(dashboard), 'student dashboard no longer calls the election-wide results service');

console.log(`Vote privacy and results authorization static checks: ${checkCount} passed, 0 failed`);
console.log('These source checks do not execute PostgreSQL RLS or RPC authorization.');
