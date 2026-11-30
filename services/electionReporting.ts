import type { Candidate, Election, Position } from '../types';

export interface ElectionReportStats {
  totalApproved: number;
  totalRejected: number;
  totalPending: number;
  totalVotesCast: number;
  distinctVoters: number;
}

export interface ElectionReportCandidate extends Candidate {
  votes: number;
  voteShare: number;
  outcome: 'Contestant' | 'Leading' | 'Tied' | 'Elected' | 'Unopposed' | 'Runner-up';
}

export interface ElectionReportPosition {
  name: string;
  candidates: ElectionReportCandidate[];
  totalVotes: number;
  outcome: 'Vacant' | 'No votes recorded' | 'Tied' | 'Elected' | 'Unopposed' | 'In progress' | 'Awaiting votes';
  progress: 'No votes recorded' | 'Votes recorded' | 'Awaiting votes';
}

export interface ElectionReportModel {
  election: Election;
  kind: 'draft' | 'schedule' | 'interim' | 'official' | 'historical';
  title: string;
  positions: ElectionReportPosition[];
  stats: ElectionReportStats;
  turnoutPercentage: number;
  positionsWithVotes: number;
}

const normalize = (value: string) => value.trim().toLocaleLowerCase();

export function buildElectionReportModel(
  election: Election,
  positions: Position[],
  candidates: Candidate[],
  tallies: { candidateId: string; count: number }[],
  stats: ElectionReportStats,
): ElectionReportModel {
  const kind: ElectionReportModel['kind'] = election.status === 'draft'
    ? 'draft'
    : election.status === 'scheduled'
      ? 'schedule'
    : election.status === 'live'
      ? 'interim'
      : election.status === 'closed'
        ? 'official'
        : 'historical';
  const positionNames: string[] = [];
  const addPosition = (name: string) => {
    const trimmed = name.trim();
    if (trimmed && !positionNames.some((existing) => normalize(existing) === normalize(trimmed))) {
      positionNames.push(trimmed);
    }
  };
  positions.forEach((position) => addPosition(position.name));
  candidates.forEach((candidate) => addPosition(candidate.position));

  const positionsWithVotes = kind === 'schedule' || kind === 'draft' ? 0 : positionNames.reduce((count, positionName) => {
    const hasVotes = candidates.some((candidate) =>
      normalize(candidate.position) === normalize(positionName) &&
      (tallies.find((tally) => tally.candidateId === candidate.id)?.count ?? 0) > 0,
    );
    return count + (hasVotes ? 1 : 0);
  }, 0);

  const reportPositions = positionNames.map((name): ElectionReportPosition => {
    const positionCandidates = candidates
      .filter((candidate) => normalize(candidate.position) === normalize(name))
      .map((candidate) => ({
        ...candidate,
        votes: kind === 'schedule' || kind === 'draft' ? 0 : tallies.find((tally) => tally.candidateId === candidate.id)?.count ?? 0,
        voteShare: 0,
        outcome: 'Contestant' as ElectionReportCandidate['outcome'],
      }))
      .sort((a, b) => (kind === 'schedule' || kind === 'draft' ? a.name.localeCompare(b.name) : b.votes - a.votes || a.name.localeCompare(b.name)));
    const totalVotes = positionCandidates.reduce((total, candidate) => total + candidate.votes, 0);
    positionCandidates.forEach((candidate) => {
      candidate.voteShare = totalVotes > 0 ? (candidate.votes / totalVotes) * 100 : 0;
    });

    const topVotes = positionCandidates[0]?.votes ?? 0;
    const topCandidates = topVotes > 0 ? positionCandidates.filter((candidate) => candidate.votes === topVotes) : [];
    let outcome: ElectionReportPosition['outcome'];
    let progress: ElectionReportPosition['progress'] = totalVotes > 0 ? 'Votes recorded' : 'No votes recorded';

    if (positionCandidates.length === 0) {
      outcome = 'Vacant';
    } else if (kind === 'schedule' || kind === 'draft') {
      outcome = 'Awaiting votes';
      progress = 'Awaiting votes';
    } else if (kind === 'interim') {
      outcome = totalVotes === 0 ? 'Awaiting votes' : topCandidates.length > 1 ? 'Tied' : 'In progress';
    } else if (positionCandidates.length === 1) {
      outcome = 'Unopposed';
    } else if (totalVotes === 0) {
      outcome = 'No votes recorded';
    } else if (topCandidates.length > 1) {
      outcome = 'Tied';
    } else {
      outcome = 'Elected';
    }

    positionCandidates.forEach((candidate) => {
      if (kind === 'schedule' || kind === 'draft') candidate.outcome = 'Contestant';
      else if (kind === 'interim') candidate.outcome = topCandidates.length > 1 && candidate.votes === topVotes && topVotes > 0 ? 'Tied' : candidate.votes === topVotes && topVotes > 0 ? 'Leading' : 'Contestant';
      else if (outcome === 'Unopposed') candidate.outcome = 'Unopposed';
      else if (outcome === 'Tied' && candidate.votes === topVotes) candidate.outcome = 'Tied';
      else if (outcome === 'Elected' && candidate.votes === topVotes) candidate.outcome = 'Elected';
      else if (totalVotes > 0) candidate.outcome = 'Runner-up';
    });

    return { name, candidates: positionCandidates, totalVotes, outcome, progress };
  });

  return {
    election,
    kind,
    title: kind === 'draft' ? 'Draft Election - Reports unavailable'
      : kind === 'schedule' ? 'Election Schedule Report'
      : kind === 'interim' ? 'INTERIM RESULTS - Election Progress Report'
        : kind === 'official' ? 'Official Election Results and Declaration of Winners'
          : 'Historical Election Report',
    positions: reportPositions,
    stats,
    turnoutPercentage: stats.totalApproved > 0 ? (stats.distinctVoters / stats.totalApproved) * 100 : 0,
    positionsWithVotes,
  };
}
