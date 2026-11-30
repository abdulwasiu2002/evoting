import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { getStudentAspirantRegistrationElections, hasAspirantApplicationForElection } from '../services/aspirantRegistration';
import { ApprovalStatus, PaymentStatus, type Aspirant, type Election } from '../types';

const election = (id: string, status: Election['status'] = 'scheduled'): Election => ({
  id, title: id, academicSession: '2026/2027', description: '', startDate: '', endDate: '', status,
  isVotingEnabled: false, aspirantRegistrationOpen: true, createdAt: 0, updatedAt: 0,
});
const application = (electionId: string, status: ApprovalStatus): Aspirant => ({
  id: electionId + '-' + status, fullName: 'Test Student', matricNo: 'STU-2002', department: 'Computing',
  level: 'HND II', position: 'General Secretary', cgpa: '3.50', manifesto: '', passportUrl: '', resultUrl: '',
  status, paymentStatus: PaymentStatus.UNPAID, electionId, createdAt: 0,
});

const elections = [election('election-a'), election('election-b', 'live'), election('draft', 'draft')];
for (const status of [ApprovalStatus.PENDING, ApprovalStatus.APPROVED, ApprovalStatus.REJECTED]) {
  const existing = [application('election-a', status)];
  assert.equal(hasAspirantApplicationForElection(existing, 'election-a'), true, status + ' application blocks another application');
  assert.deepEqual(
    getStudentAspirantRegistrationElections(elections, existing).map(({ id }) => id),
    ['election-b'],
    status + ' application blocks only its own election; other eligible election stays open',
  );
}
assert.deepEqual(
  getStudentAspirantRegistrationElections(elections, [application('election-a', ApprovalStatus.PENDING), application('election-b', ApprovalStatus.REJECTED)]),
  [],
  'registration is hidden when every eligible election already has an application',
);
assert.equal(
  getStudentAspirantRegistrationElections(elections, []).length,
  2,
  'multiple eligible elections remain available when no application exists',
);

const rpcSql = await readFile(new URL('../supabase/migrations/20261128175954_secure_student_aspirant_registration.sql', import.meta.url), 'utf8');
const schemaSql = await readFile(new URL('../migrations/03_multi_election_schema_and_constraints.sql', import.meta.url), 'utf8');
const duplicateGuard = rpcSql.match(/IF EXISTS \([\s\S]*?FROM public\.aspirants[\s\S]*?\) THEN[\s\S]*?An application already exists[\s\S]*?END IF;/i)?.[0];
assert.ok(duplicateGuard, 'direct RPC rejects an existing student/election application');
assert.doesNotMatch(duplicateGuard, /status\s*=/i, 'direct RPC duplicate guard covers pending, approved, and rejected applications');
assert.match(
  schemaSql,
  /CREATE UNIQUE INDEX IF NOT EXISTS idx_aspirants_election_matric\s+ON public\.aspirants\s*\(election_id, LOWER\(TRIM\(matric_no\)\)\)/i,
  'database unique index atomically rejects concurrent direct RPC duplicates for a normalized matric/election pair',
);

console.log('One application per student/election verification: 11 passed, 0 failed');
