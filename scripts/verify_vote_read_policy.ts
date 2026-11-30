import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(
  new URL('../supabase/migrations/20261129142806_allow_students_read_own_votes.sql', import.meta.url),
  'utf8'
);
const securityMigration = await readFile(new URL('../migrations/04_voting_integrity_and_rpc.sql', import.meta.url), 'utf8');
const service = await readFile(new URL('../services/mockDb.ts', import.meta.url), 'utf8');

assert.match(migration, /GRANT\s+SELECT\s+ON\s+TABLE\s+public\.votes\s+TO\s+authenticated\s*;/i, 'authenticated students receive table SELECT privilege');
assert.match(migration, /CREATE\s+POLICY\s+votes_student_read_own\s+ON\s+public\.votes\s+FOR\s+SELECT\s+TO\s+authenticated\s+USING\s*\(\s*student_id\s*=\s*public\.current_app_user_id\(\)\s*\)\s*;/i, 'student vote reads are owner-scoped');
assert.doesNotMatch(migration, /GRANT\s+(?:[^;]*\s+)?(?:INSERT|UPDATE|DELETE)\s+ON\s+TABLE\s+public\.votes/i, 'no vote mutation privileges are granted');
assert.doesNotMatch(migration, /GRANT\s+[^;]*\s+TO\s+anon/i, 'anon receives no privileges');
assert.match(migration, /REVOKE\s+ALL\s+ON\s+TABLE\s+public\.votes\s+FROM\s+anon\s*;/i, 'anon vote privileges are revoked');
assert.match(migration, /REVOKE\s+INSERT\s*,\s*UPDATE\s*,\s*DELETE\s+ON\s+TABLE\s+public\.votes\s+FROM\s+authenticated\s*;/i, 'authenticated vote mutation privileges are revoked');
assert.doesNotMatch(migration, /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.cast_vote_atomic|INSERT\s+INTO\s+public\.votes|UPDATE\s+public\.votes|DELETE\s+FROM\s+public\.votes/i, 'migration does not change vote records or cast_vote_atomic');

const electionRpc = migration.match(/CREATE OR REPLACE FUNCTION public\.admin_election_has_votes\(p_election_id TEXT\)([\s\S]*?)\n\$\$;/i);
const positionRpc = migration.match(/CREATE OR REPLACE FUNCTION public\.admin_position_has_votes\(([\s\S]*?)\n\$\$;/i);
assert.ok(electionRpc && positionRpc, 'both admin vote-existence RPCs are defined');
for (const [name, functionSql] of [['election', electionRpc?.[0] || ''], ['position', positionRpc?.[0] || '']]) {
  assert.match(functionSql, /RETURNS BOOLEAN/i, `${name} RPC returns only a boolean`);
  assert.match(functionSql, /SECURITY DEFINER[\s\S]*?SET search_path = pg_catalog, public, auth, pg_temp/i, `${name} RPC uses a fixed search_path`);
  assert.match(functionSql, /IF NOT public\.is_admin\(\) THEN[\s\S]*?ERRCODE = '42501'/i, `${name} RPC rejects non-admin callers`);
  assert.match(functionSql, /RETURN EXISTS\s*\([\s\S]*?FROM public\.votes/i, `${name} RPC checks vote existence only`);
}
assert.match(electionRpc?.[0] || '', /WHERE v\.election_id = p_election_id/i, 'election check is scoped to the requested election');
assert.match(positionRpc?.[0] || '', /WHERE v\.election_id = p_election_id\s+AND LOWER\(TRIM\(v\.position\)\) = LOWER\(TRIM\(p_position\)\)/i, 'position check is election-scoped and normalizes case and whitespace');
assert.match(migration, /REVOKE ALL ON FUNCTION public\.admin_election_has_votes\(TEXT\) FROM PUBLIC, anon, authenticated/i);
assert.match(migration, /REVOKE ALL ON FUNCTION public\.admin_position_has_votes\(TEXT, TEXT\) FROM PUBLIC, anon, authenticated/i);
assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.admin_election_has_votes\(TEXT\) TO authenticated/i);
assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.admin_position_has_votes\(TEXT, TEXT\) TO authenticated/i);
assert.doesNotMatch(migration, /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.cast_vote_atomic|INSERT\s+INTO\s+public\.votes|UPDATE\s+public\.votes|DELETE\s+FROM\s+public\.votes/i);

assert.match(securityMigration, /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.get_election_results\(TEXT\)\s+TO\s+authenticated/i);
const supabaseService = service.slice(service.indexOf('export class SupabaseDB'));
const getResultsMethod = supabaseService.match(/async\s+getResults\(electionId\?:\s*string\)[\s\S]*?\n  async getMyCandidateVoteCount/);
assert.ok(getResultsMethod, 'getResults implementation should remain present');
assert.match(getResultsMethod[0], /supabase\.rpc\('get_election_results'/);
assert.doesNotMatch(getResultsMethod[0], /\.from\(['"]votes['"]\)/);

const deleteElectionMethod = supabaseService.match(/async\s+deleteElection\(adminId: string, electionId: string\)[\s\S]*?\n  async archiveElection/);
assert.ok(deleteElectionMethod, 'admin election deletion method should remain present');
assert.match(deleteElectionMethod[0], /supabase\.rpc\('admin_election_has_votes'/);
assert.match(deleteElectionMethod[0], /if \(hasVotes\)[\s\S]*?Cannot delete election containing vote records[\s\S]*?\.from\('elections'\)\.delete/);
assert.doesNotMatch(deleteElectionMethod[0], /\.from\(['"]votes['"]\)/);

const removePositionMethod = supabaseService.match(/async\s+removePosition\(adminId: string, name: string, electionId\?: string\)[\s\S]*?\n  async syncElectionPositions/);
assert.ok(removePositionMethod, 'admin position removal method should remain present');
assert.match(removePositionMethod[0], /supabase\.rpc\('admin_position_has_votes'/);
assert.match(removePositionMethod[0], /if \(candidateCheck\.error \|\| aspirantCheck\.error \|\| voteCheck\.error \|\| typeof voteCheck\.data !== 'boolean'\)/);
assert.match(removePositionMethod[0], /voteCheck\.data\)[\s\S]*?Cannot remove position[\s\S]*?\.from\('positions'\)\.delete/);
assert.doesNotMatch(removePositionMethod[0], /\.from\(['"]votes['"]\)/);

console.log('Vote read policy and admin safeguard verification: 36 passed, 0 failed');
