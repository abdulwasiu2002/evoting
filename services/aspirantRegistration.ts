import { ApprovalStatus, UserRole, DEFAULT_ELECTION_ID, type Aspirant, type Election, type ElectionSettings, type Position, type User } from "../types";

export function isApprovedStudentForAspirantRegistration(
  user: Pick<User, "role" | "status"> | null | undefined,
): boolean {
  return user?.role === UserRole.STUDENT && user.status === ApprovalStatus.APPROVED;
}

export function isAspirantRegistrationAvailable(
  election: Pick<Election, "status" | "aspirantRegistrationOpen"> | null | undefined,
): boolean {
  return Boolean(
    election &&
      (election.status === "scheduled" || election.status === "live") &&
      election.aspirantRegistrationOpen === true,
  );
}

export function getAspirantRegistrationElections(elections: Election[]): Election[] {
  return elections.filter(isAspirantRegistrationAvailable);
}

export function hasAspirantApplicationForElection(applications: Aspirant[], electionId: string): boolean {
  return applications.some((application) => (application.electionId || DEFAULT_ELECTION_ID) === electionId);
}

export function getStudentAspirantRegistrationElections(elections: Election[], applications: Aspirant[]): Election[] {
  return getAspirantRegistrationElections(elections).filter(
    (election) => !hasAspirantApplicationForElection(applications, election.id),
  );
}

export function getStudentVisibleElections(elections: Election[]): Election[] {
  return elections.filter((election) => election.status === "scheduled" || election.status === "live");
}

export function isElectionVotingEnabled(
  election: Pick<Election, "status" | "isVotingEnabled"> | null | undefined,
  settings: Pick<ElectionSettings, "isVotingEnabled"> | null | undefined,
): boolean {
  return election?.status === "live" && election.isVotingEnabled === true && settings?.isVotingEnabled === true;
}

export function getEligibleAspirantPositions(positions: Position[], studentLevel?: string): Position[] {
  const normalizedLevel = studentLevel?.trim().toLocaleLowerCase();
  return positions.filter((position) => {
    const eligibleLevel = position.eligibleLevel?.trim().toLocaleLowerCase();
    return !eligibleLevel || eligibleLevel === "all" || (!!normalizedLevel && eligibleLevel === normalizedLevel);
  });
}
