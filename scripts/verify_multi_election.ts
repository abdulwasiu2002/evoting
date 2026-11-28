/**
 * NACOS Multi-Election & Auth Logic Verification Suite (ISOLATED MockDB ONLY)
 * NOTE: This test runs strictly against the in-memory MockDB engine.
 * It does NOT connect to live Supabase production or staging PostgreSQL.
 * Use `npm run test:staging` with STAGING_SUPABASE_URL/KEY to verify PostgreSQL RLS & RPCs.
 */

import { MockDB } from '../services/mockDb';
import { DEFAULT_ELECTION_ID } from '../types';

const db = new MockDB();

async function runTests() {
  console.log('================================================================================');
  console.log('   NACOS E-VOTING — ISOLATED MOCKDB MULTI-ELECTION VERIFICATION SUITE');
  console.log('================================================================================');

  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string, detail?: string) {
    if (condition) {
      console.log(`[PASS] ${testName}`);
      passed++;
    } else {
      console.error(`[FAIL] ${testName}${detail ? ' -> ' + detail : ''}`);
      failed++;
    }
  }

  try {
    // TEST 1: Baseline Election Verification
    console.log('\n--- TEST 1: Baseline Live Election Verification ---');
    const elections = await db.getElections();
    const baseline = elections.find((e) => e.id === DEFAULT_ELECTION_ID);
    assert(!!baseline, 'Primary baseline election exists (nacos-election-2024)');
    assert(baseline?.academicSession === '2024/2025', 'Baseline academicSession is canonical (2024/2025)');

    const baselineStats = await db.getElectionStats(DEFAULT_ELECTION_ID);
    assert(typeof baselineStats.totalApproved === 'number', 'Baseline stats totalApproved is valid number');
    assert(typeof baselineStats.distinctVoters === 'number', 'Baseline stats distinctVoters is valid number');

    // TEST 2: Creation of Second Independent Election
    console.log('\n--- TEST 2: Create Second Election (Departmental By-Election 2025/2026) ---');
    const secondElectionId = 'nacos-by-election-2025';
    await db.createElection('admin-1', {
      id: secondElectionId,
      title: 'NACOS Departmental By-Election 2025/2026',
      academicSession: '2025/2026',
      description: 'By-election for vacant departmental faculty representative seats.',
      startDate: new Date(Date.now() - 86400000).toISOString().split('T')[0],
      endDate: new Date(Date.now() + 5 * 86400000).toISOString().split('T')[0],
      status: 'draft',
      isVotingEnabled: false,
      eligibleLevels: ['All'],
      eligibleDepartments: ['Computer Science', 'Cyber Security'],
      aspirantRegistrationOpen: true,
      aspirantFeeRequired: true,
      minCgpaRequirement: '3.00',
      allowConcurrentLive: false,
      createdBy: 'admin-1'
    });

    const fetchedSecond = await db.getElection(secondElectionId);
    assert(!!fetchedSecond, 'Second election created and retrieved');
    assert(fetchedSecond?.academicSession === '2025/2026', 'Second election academicSession persisted');
    assert(fetchedSecond?.minCgpaRequirement === '3.00', 'Second election minCgpaRequirement persisted');
    assert(fetchedSecond?.status === 'draft', 'Second election starts in DRAFT');

    // TEST 3: Zero-Vote Isolation & Position Sync / Guarded Deletion
    console.log('\n--- TEST 3: Zero-Vote Isolation & Position Sync ---');
    const secondStats = await db.getElectionStats(secondElectionId);
    assert(secondStats.totalVotesCast === 0, 'Second election starts with 0 votes cast');
    assert(secondStats.distinctVoters === 0, 'Second election starts with 0 distinct voters');

    await db.syncElectionPositions('admin-1', secondElectionId, [
      { name: 'Faculty Representative', price: 2000, eligibleLevel: 'HND I', electionId: secondElectionId },
      { name: 'Temp Seat', price: 1000, eligibleLevel: 'All', electionId: secondElectionId }
    ]);
    let secondPositions = await db.getPositions(secondElectionId);
    assert(secondPositions.length === 2, 'syncElectionPositions added 2 scoped positions');

    // Remove unused position via syncElectionPositions
    await db.syncElectionPositions('admin-1', secondElectionId, [
      { name: 'Faculty Representative', price: 2500, eligibleLevel: 'HND I', electionId: secondElectionId }
    ]);
    secondPositions = await db.getPositions(secondElectionId);
    assert(
      secondPositions.length === 1 && secondPositions[0].price === 2500,
      'syncElectionPositions pruned unused position and updated price'
    );

    const baselinePositions = await db.getPositions(DEFAULT_ELECTION_ID);
    assert(
      !baselinePositions.some((p) => p.name === 'Faculty Representative'),
      'Second election positions DO NOT leak into baseline election'
    );

    // Add candidate to second election
    const newCand = await db.addCandidate(
      'admin-1',
      {
        name: 'Bilikisu Suleiman',
        matricNo: 'CS/2022/999',
        department: 'Computer Science',
        position: 'Faculty Representative',
        manifesto: 'I will advocate for tech laboratory enhancements.',
        photoUrl: 'https://picsum.photos/200/200?random=88',
        level: 'HND I',
        electionId: secondElectionId
      },
      secondElectionId
    );

    // Removing position with candidate must fail cleanly
    let posDeleteBlocked = false;
    try {
      await db.removePosition('admin-1', 'Faculty Representative', secondElectionId);
    } catch {
      posDeleteBlocked = true;
    }
    assert(posDeleteBlocked, 'Guarded deletion blocks removing position referenced by candidate');

    // TEST 4: Email Registration, Legacy Account Claim & Password Reset
    console.log('\n--- TEST 4: Auth Lifecycle (Email Register, Legacy Claim, Password Reset) ---');
    const student = await db.register({
      fullName: 'Test Voter Multi',
      matricNo: 'CS/2023/TEST01',
      email: 'testvoter@nacos.edu.ng',
      department: 'Computer Science',
      level: 'HND I',
      passwordHash: 'SecurePass123!'
    });
    assert(student.email === 'testvoter@nacos.edu.ng', 'Student registered with required email');
    await db.processRegistration('admin-1', student.id, true);

    const loggedInByEmail = await db.login('testvoter@nacos.edu.ng', 'SecurePass123!');
    assert(loggedInByEmail.id === student.id, 'Login succeeds using student email address');

    const resetMsg = await db.requestPasswordReset('CS/2023/TEST01');
    assert(resetMsg.message.includes('testvoter@nacos.edu.ng'), 'Password reset resolves matric number to email');

    await db.claimLegacyAccount('CS/2023/TEST01', 'SecurePass123!', 'claimed@nacos.edu.ng', 'NewClaimPass123!');
    const loggedInAfterClaim = await db.login('claimed@nacos.edu.ng', 'NewClaimPass123!');
    assert(loggedInAfterClaim.id === student.id, 'Claimed account signs in with new email and password');

    // TEST 5: Draft / Closed / Out-of-Window Vote Rejection + Non-Concurrent Go Live
    console.log('\n--- TEST 5: Status Gates, Time Window Enforcement & Concurrent-Live Closure ---');
    let draftBlocked = false;
    try {
      await db.castVote(student.id, newCand.id, 'Faculty Representative', secondElectionId);
    } catch {
      draftBlocked = true;
    }
    assert(draftBlocked, 'Draft election blocks ballot submission');

    // Go live with second election (non-concurrent -> closes baseline)
    await db.setElectionStatus('admin-1', secondElectionId, 'live');
    const baselineAfterGoLive = await db.getElection(DEFAULT_ELECTION_ID);
    assert(baselineAfterGoLive?.status === 'closed', 'Non-concurrent Go Live closes previous live election');

    // Vote inside active window succeeds
    const castRes = await db.castVote(student.id, newCand.id, 'Faculty Representative', secondElectionId);
    assert(!!castRes.id, 'Eligible approved student casts vote in live election');

    // Duplicate vote rejected
    let dupBlocked = false;
    try {
      await db.castVote(student.id, newCand.id, 'Faculty Representative', secondElectionId);
    } catch {
      dupBlocked = true;
    }
    assert(dupBlocked, 'Duplicate vote for same position in same election blocked');

    // Close / archive election blocks subsequent votes & getActiveElection returns null when none are live
    await db.archiveElection('admin-1', secondElectionId);
    const activeAfterArchive = await db.getActiveElection();
    assert(activeAfterArchive === null, 'getActiveElection returns null when no election is live');

    let archiveVoteBlocked = false;
    try {
      await db.castVote(student.id, newCand.id, 'Faculty Representative', secondElectionId);
    } catch {
      archiveVoteBlocked = true;
    }
    assert(archiveVoteBlocked, 'Archived election blocks ballot submission');

    // Out-of-window live election rejected
    const expiredId = 'nacos-expired-live';
    await db.createElection('admin-1', {
      id: expiredId,
      title: 'Expired Live Window Test',
      academicSession: '2026/2027',
      description: 'Window expired test',
      startDate: '2020-01-01',
      endDate: '2020-01-05',
      status: 'live',
      isVotingEnabled: true,
      eligibleLevels: ['All'],
      eligibleDepartments: ['All'],
      aspirantRegistrationOpen: false,
      aspirantFeeRequired: false
    });
    const expCand = await db.addCandidate('admin-1', {
      name: 'Window Guard Candidate',
      matricNo: 'CS/2020/001',
      department: 'Computer Science',
      position: 'President',
      manifesto: 'Test',
      photoUrl: '',
      electionId: expiredId
    }, expiredId);

    let outOfWindowBlocked = false;
    try {
      await db.castVote(student.id, expCand.id, 'President', expiredId);
    } catch {
      outOfWindowBlocked = true;
    }
    assert(outOfWindowBlocked, 'Live election outside start/end date window rejects vote submission');

    // Cleanup test-only expired election (0 votes)
    await db.deleteElection('admin-1', expiredId);

    // TEST 6: Safety Guard Against Deleting Election With Votes
    let deleteWithVotesBlocked = false;
    try {
      await db.deleteElection('admin-1', secondElectionId);
    } catch {
      deleteWithVotesBlocked = true;
    }
    assert(deleteWithVotesBlocked, 'Election with cast votes cannot be deleted');

    console.log('\n================================================================================');
    console.log(`MOCKDB TEST SUMMARY: ${passed} PASSED, ${failed} FAILED`);
    console.log('================================================================================');
    if (failed > 0) process.exit(1);
  } catch (e) {
    console.error('MockDB test suite crashed:', e);
    process.exit(1);
  }
}

runTests();
