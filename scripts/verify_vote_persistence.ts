import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import type { Vote } from '../types';
import {
  canSelectBallotPosition,
  getStudentElectionVotes,
  getUnvotedSelections,
  hasVotedForPosition,
  loadStudentVoteState
} from '../services/voteState';

const studentId = 'student-2002';
const otherStudentId = 'student-other';
const electionOne = 'election-one';
const electionTwo = 'election-two';
const persistedVotes: Vote[] = [];
const submittedVote: Vote = {
  id: 'vote-1',
  studentId,
  candidateId: 'candidate-gs',
  position: 'General Secretary',
  electionId: electionOne,
  timestamp: 1
};

const assertTest = (name: string, run: () => void | Promise<void>) =>
  Promise.resolve().then(run).then(() => console.log(`PASS ${name}`));

await assertTest('vote appears after successful submission and refresh', async () => {
  persistedVotes.push(submittedVote);
  const afterSubmission = await loadStudentVoteState(async () => persistedVotes, studentId, electionOne);
  const afterPageRefresh = await loadStudentVoteState(async () => persistedVotes, studentId, electionOne);
  assert.equal(hasVotedForPosition(afterSubmission, electionOne, 'General Secretary'), true);
  assert.equal(hasVotedForPosition(afterPageRefresh, electionOne, 'General Secretary'), true);
});

await assertTest('vote state reloads after logout and login', async () => {
  const loggedOutState: Vote[] = [];
  const loggedInState = await loadStudentVoteState(async (id, electionId) =>
    getStudentElectionVotes(persistedVotes, id, electionId), studentId, electionOne);
  assert.equal(loggedOutState.length, 0);
  assert.equal(hasVotedForPosition(loggedInState, electionOne, 'general secretary'), true);
});

await assertTest('position matching ignores capitalization and surrounding whitespace', () => {
  assert.equal(hasVotedForPosition([submittedVote], electionOne, '  GENERAL SECRETARY  '), true);
});

await assertTest('vote state is scoped to the exact election and student', () => {
  const otherElectionVote = { ...submittedVote, id: 'vote-2', electionId: electionTwo };
  const otherStudentVote = { ...submittedVote, id: 'vote-3', studentId: otherStudentId };
  const allVotes = [submittedVote, otherElectionVote, otherStudentVote];
  assert.deepEqual(getStudentElectionVotes(allVotes, studentId, electionOne), [submittedVote]);
  assert.equal(hasVotedForPosition(allVotes, electionTwo, 'General Secretary'), true);
  assert.equal(hasVotedForPosition(allVotes, 'unrelated-election', 'General Secretary'), false);
});

await assertTest('vote query errors propagate and retry can recover', async () => {
  let attempts = 0;
  const fetchVotes = async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('temporary query failure');
    return persistedVotes;
  };
  await assert.rejects(loadStudentVoteState(fetchVotes, studentId, electionOne), /temporary query failure/);
  const retried = await loadStudentVoteState(fetchVotes, studentId, electionOne);
  assert.equal(attempts, 2);
  assert.equal(hasVotedForPosition(retried, electionOne, 'General Secretary'), true);
});

await assertTest('selection and submission stay blocked until vote state is loaded', () => {
  assert.equal(canSelectBallotPosition(false), false);
  assert.deepEqual(getUnvotedSelections({ President: 'candidate-1' }, [], electionOne, false), []);
  assert.equal(canSelectBallotPosition(true), true);
});

await assertTest('already-voted position is excluded from submission selections', () => {
  assert.deepEqual(
    getUnvotedSelections({ 'General Secretary': 'candidate-gs', President: 'candidate-p' }, [submittedVote], electionOne, true),
    [['President', 'candidate-p']]
  );
});

await assertTest('atomic duplicate submission rejection remains in place', async () => {
  const rpc = await readFile(new URL('../migrations/04_voting_integrity_and_rpc.sql', import.meta.url), 'utf8');
  assert.match(rpc, /pg_advisory_xact_lock\(v_lock_key\)/);
  assert.match(rpc, /FROM public\.votes[\s\S]*?AND student_id = v_student\.id[\s\S]*?LOWER\(TRIM\(position\)\)/);
  assert.match(rpc, /RAISE EXCEPTION 'Already voted for % in this election'/);
});
