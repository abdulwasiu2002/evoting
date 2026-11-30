import assert from "node:assert/strict";
import {
  getAspirantRegistrationElections,
  getEligibleAspirantPositions,
  isApprovedStudentForAspirantRegistration,
  isAspirantRegistrationAvailable,
  getStudentVisibleElections,
  isElectionVotingEnabled,
} from "../services/aspirantRegistration";
import { ApprovalStatus, UserRole, type Election, type Position } from "../types";

const election = (id: string, status: Election["status"], aspirantRegistrationOpen: boolean): Election => ({
  id,
  title: id,
  academicSession: "2026/2027",
  description: "",
  startDate: "",
  endDate: "",
  status,
  isVotingEnabled: false,
  aspirantRegistrationOpen,
  createdAt: 0,
  updatedAt: 0,
});

const scheduledOpen = election("scheduled-open", "scheduled", true);
const liveOpen = election("live-open", "live", true);
const scheduledOff = election("scheduled-off", "scheduled", false);
const liveOff = election("live-off", "live", false);
const draftOpen = election("draft-open", "draft", true);
const closedOpen = election("closed-open", "closed", true);
const archivedOpen = election("archived-open", "archived", true);

assert.equal(isAspirantRegistrationAvailable(scheduledOpen), true, "scheduled ON election is eligible");
assert.equal(isAspirantRegistrationAvailable(liveOpen), true, "live ON election is eligible");
assert.equal(isAspirantRegistrationAvailable(scheduledOff), false, "scheduled OFF election is unavailable");
assert.equal(isAspirantRegistrationAvailable(liveOff), false, "live OFF election is unavailable");
assert.equal(isAspirantRegistrationAvailable(draftOpen), false, "draft election is unavailable");
assert.equal(isAspirantRegistrationAvailable(closedOpen), false, "closed election is unavailable");
assert.equal(isAspirantRegistrationAvailable(archivedOpen), false, "archived election is unavailable");
assert.equal(isAspirantRegistrationAvailable(undefined), false, "missing election fails closed");
assert.deepEqual(
  getAspirantRegistrationElections([scheduledOpen, liveOpen, scheduledOff, liveOff, draftOpen, closedOpen, archivedOpen]).map(({ id }) => id),
  ["scheduled-open", "live-open"],
  "only scheduled/live ON elections are offered",
);
assert.equal(getAspirantRegistrationElections([scheduledOff, liveOff]).length, 0, "OFF hides the dashboard registration card");
assert.deepEqual(
  getStudentVisibleElections([scheduledOpen, liveOpen, draftOpen, closedOpen, archivedOpen]).map(({ id }) => id),
  ["scheduled-open", "live-open"],
  "only scheduled/live elections are visible to students across lists",
);
assert.equal(
  getStudentVisibleElections([scheduledOpen, liveOpen, draftOpen, closedOpen, archivedOpen]).length,
  2,
  "multi-election visibility keeps each eligible election and excludes all other statuses",
);

const approvedStudent = { role: UserRole.STUDENT, status: ApprovalStatus.APPROVED };
const pendingStudent = { role: UserRole.STUDENT, status: ApprovalStatus.PENDING };
const admin = { role: UserRole.ADMIN, status: ApprovalStatus.APPROVED };
assert.equal(isApprovedStudentForAspirantRegistration(approvedStudent), true, "approved student can pass the route guard");
assert.equal(isApprovedStudentForAspirantRegistration(pendingStudent), false, "pending student is denied");
assert.equal(isApprovedStudentForAspirantRegistration(admin), false, "admin is denied by the student registration route guard");
assert.equal(
  isApprovedStudentForAspirantRegistration(approvedStudent) && isAspirantRegistrationAvailable(scheduledOpen),
  true,
  "approved student can apply while an eligible election is open",
);
assert.equal(
  isApprovedStudentForAspirantRegistration(approvedStudent) && isAspirantRegistrationAvailable(scheduledOff),
  false,
  "approved student cannot apply while registration is OFF",
);
assert.equal(isElectionVotingEnabled({ ...scheduledOpen, isVotingEnabled: true }, { isVotingEnabled: true }), false, "scheduled elections never enable voting");
assert.equal(isElectionVotingEnabled({ ...liveOpen, isVotingEnabled: false }, { isVotingEnabled: true }), false, "live election requires its voting flag");
assert.equal(isElectionVotingEnabled({ ...liveOpen, isVotingEnabled: true }, { isVotingEnabled: true }), true, "live election with voting enabled permits ballot flow");

const positions: Position[] = [
  { name: "President", price: 0, eligibleLevel: "HND II" },
  { name: "Secretary", price: 0, eligibleLevel: "All" },
  { name: "Treasurer", price: 0, eligibleLevel: "ND II" },
];
assert.deepEqual(
  getEligibleAspirantPositions(positions, "HND II").map(({ name }) => name),
  ["President", "Secretary"],
  "the form only offers positions eligible for the student's level",
);

console.log("Election visibility and aspirant registration: 21 passed, 0 failed");
