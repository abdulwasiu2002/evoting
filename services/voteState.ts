import type { Vote } from '../types';

export const normalizeVotePosition = (position: string): string => position.trim().toLowerCase();

export const getStudentElectionVotes = (votes: Vote[], studentId: string, electionId: string): Vote[] =>
  votes.filter((vote) => vote.studentId === studentId && vote.electionId === electionId);

export const loadStudentVoteState = async (
  fetchVotes: (studentId: string, electionId: string) => Promise<Vote[]>,
  studentId: string,
  electionId: string
): Promise<Vote[]> => getStudentElectionVotes(await fetchVotes(studentId, electionId), studentId, electionId);

export const hasVotedForPosition = (votes: Vote[], electionId: string, position: string): boolean => {
  const normalizedPosition = normalizeVotePosition(position);
  return votes.some((vote) =>
    vote.electionId === electionId && normalizeVotePosition(vote.position) === normalizedPosition
  );
};

export const canSelectBallotPosition = (voteStateLoaded: boolean): boolean => voteStateLoaded;

export const getUnvotedSelections = (
  selectedCandidates: Record<string, string>,
  votes: Vote[],
  electionId: string,
  voteStateLoaded: boolean
): [string, string][] => {
  if (!voteStateLoaded) return [];
  return Object.entries(selectedCandidates).filter(([position, candidateId]) =>
    Boolean(candidateId) && !hasVotedForPosition(votes, electionId, position)
  );
};
