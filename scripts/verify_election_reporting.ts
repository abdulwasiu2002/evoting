import assert from 'node:assert/strict';
import { buildElectionReportModel } from '../services/electionReporting';
import { type Candidate, type Election, type Position } from '../types';

const makeElection = (status: Election['status']): Election => ({
  id: 'election-1', title: 'NACOS Election', academicSession: '2026/2027', description: 'Test election',
  startDate: '2026-12-01', endDate: '2026-12-05', status, isVotingEnabled: status === 'live',
  eligibleLevels: ['HND II'], eligibleDepartments: ['Computing'], createdAt: 0, updatedAt: 0,
});
const positions: Position[] = [
  { name: 'President', price: 0, eligibleLevel: 'HND II', electionId: 'election-1' },
  { name: 'Secretary', price: 0, eligibleLevel: 'All', electionId: 'election-1' },
  { name: 'Treasurer', price: 0, eligibleLevel: 'All', electionId: 'election-1' },
  { name: 'Auditor', price: 0, eligibleLevel: 'All', electionId: 'election-1' },
];
const candidates: Candidate[] = [
  { id: 'p1', name: 'A', matricNo: 'A-1', department: 'Computing', position: 'President', manifesto: '', photoUrl: '', electionId: 'election-1' },
  { id: 'p2', name: 'B', matricNo: 'B-1', department: 'Computing', position: 'President', manifesto: '', photoUrl: '', electionId: 'election-1' },
  { id: 's1', name: 'C', matricNo: 'C-1', department: 'Computing', position: 'Secretary', manifesto: '', photoUrl: '', electionId: 'election-1' },
  { id: 't1', name: 'D', matricNo: 'D-1', department: 'Computing', position: 'Treasurer', manifesto: '', photoUrl: '', electionId: 'election-1' },
  { id: 't2', name: 'E', matricNo: 'E-1', department: 'Computing', position: 'Treasurer', manifesto: '', photoUrl: '', electionId: 'election-1' },
];
const tallies = [
  { candidateId: 'p1', count: 7 }, { candidateId: 'p2', count: 7 },
  { candidateId: 's1', count: 0 }, { candidateId: 't1', count: 5 }, { candidateId: 't2', count: 2 },
];
const stats = { totalApproved: 10, totalRejected: 2, totalPending: 3, totalVotesCast: 19, distinctVoters: 8 };

const schedule = buildElectionReportModel(makeElection('scheduled'), positions, candidates, tallies, stats);
assert.equal(schedule.kind, 'schedule');
assert.equal(schedule.title, 'Election Schedule Report');
assert.equal(schedule.positions[0].candidates[0].votes, 0, 'scheduled reports do not use existing tally values');
assert.ok(schedule.positions.every((position) => position.candidates.every((candidate) => candidate.outcome === 'Contestant')));

const live = buildElectionReportModel(makeElection('live'), positions, candidates, tallies, stats);
assert.equal(live.kind, 'interim');
assert.match(live.title, /INTERIM RESULTS/);
assert.equal(live.turnoutPercentage, 80);
assert.equal(live.positions.find((position) => position.name === 'President')?.outcome, 'Tied');
assert.ok(live.positions.flatMap((position) => position.candidates).every((candidate) => !['Elected', 'Unopposed'].includes(candidate.outcome)));

const closed = buildElectionReportModel(makeElection('closed'), positions, candidates, tallies, stats);
assert.equal(closed.kind, 'official');
assert.equal(closed.positions.find((position) => position.name === 'President')?.outcome, 'Tied');
assert.ok(closed.positions.find((position) => position.name === 'President')?.candidates.every((candidate) => candidate.outcome !== 'Elected'));
assert.equal(closed.positions.find((position) => position.name === 'Secretary')?.outcome, 'Unopposed');
assert.equal(closed.positions.find((position) => position.name === 'Treasurer')?.outcome, 'Elected');
assert.equal(closed.positions.find((position) => position.name === 'Auditor')?.outcome, 'Vacant');
assert.equal(closed.positions.find((position) => position.name === 'Secretary')?.progress, 'No votes recorded');

const archived = buildElectionReportModel(makeElection('archived'), positions, candidates, tallies, stats);
assert.equal(archived.kind, 'historical');
assert.equal(archived.title, 'Historical Election Report');
assert.equal(archived.positions.find((position) => position.name === 'President')?.outcome, 'Tied');
assert.equal(archived.positions.find((position) => position.name === 'Treasurer')?.outcome, 'Elected');

console.log('Election reporting state verification: 21 passed, 0 failed');
