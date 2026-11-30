import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createNonOverlappingPoller } from '../services/nonOverlappingPoller.ts';

let checkCount = 0;
const expect = (condition: unknown, message: string) => {
  checkCount += 1;
  assert.ok(condition, message);
};

const dashboard = await readFile(new URL('../pages/AdminDashboard.tsx', import.meta.url), 'utf8');
const service = await readFile(new URL('../services/mockDb.ts', import.meta.url), 'utf8');
const serviceRpcBlock = service.slice(service.indexOf('export class SupabaseDB'));
expect(!dashboard.includes("connectToLiveUpdates('vote_update'"), 'admin dashboard does not subscribe to vote updates');
expect(!dashboard.includes('New vote cast for'), 'dashboard does not claim an individual vote arrived');
expect(!service.includes(".channel('public:votes')"), 'Supabase service has no direct vote table Realtime channel');
expect(/db\.getResults\(electionId\)[\s\S]*?db\.getElectionStats\(electionId\)[\s\S]*?db\.getVoterBreakdown\(electionId\)/.test(dashboard), 'aggregate results, analytics and voter breakdown are refreshed together');
expect(/async getResults\([\s\S]*?rpc\('get_election_results'/.test(serviceRpcBlock), 'results refresh uses the authorized results RPC service method');
expect(/async getElectionStats\([\s\S]*?rpc\('get_election_analytics'/.test(serviceRpcBlock), 'analytics refresh uses the authorized analytics RPC service method');
expect(/async getVoterBreakdown\([\s\S]*?rpc\('get_election_voter_breakdown'/.test(serviceRpcBlock), 'voter breakdown refresh uses the authorized breakdown RPC service method');
expect(dashboard.includes('15_000'), 'live views use a 15-second polling interval');
expect(/selectedElection\?\.status !== 'live'[\s\S]*?poller\.start\(\)[\s\S]*?return \(\) => poller\.stop\(\)/.test(dashboard), 'polling is live-election-only and stops on effect cleanup');
expect(/setResults\(chartData\)[\s\S]*?setResultsElectionId\(electionId\)/.test(dashboard), 'results state is committed only after all aggregate requests succeed');
expect(dashboard.includes('last successfully loaded results are still shown'), 'failed refresh keeps and identifies last successful results');
expect(dashboard.includes('resultsRefreshInFlight.current'), 'manual and automatic refreshes share an overlap guard');
expect(dashboard.includes('onClick={() => void refreshAggregateData()}'), 'manual results refresh remains available');
expect(/const exportExcelCSV = \(\) => \{\s+if \(!selectedElectionId \|\| resultsElectionId !== selectedElectionId\)/.test(dashboard), 'CSV export is blocked until results for the selected election are loaded');
expect(dashboard.includes('buildElectionReportModel(election, electionPositions, currentCandidates, res, stats)'), 'existing election report model remains in the results refresh path');
expect(serviceRpcBlock.includes("rpc('cast_vote_atomic'"), 'student voting continues to use its existing atomic vote RPC');

let scheduled: (() => void) | null = null;
let cleared = false;
let runs = 0;
let resolveFirst!: () => void;
const firstRun = new Promise<void>(resolve => { resolveFirst = resolve; });
const poller = createNonOverlappingPoller(() => {
  runs += 1;
  return runs === 1 ? firstRun : undefined;
}, 15_000, {
  setIntervalFn: callback => { scheduled = callback; return 1; },
  clearIntervalFn: () => { cleared = true; },
});
poller.start();
expect(runs === 1 && scheduled !== null, 'poller performs initial refresh and starts its timer');
scheduled!();
expect(runs === 1, 'poll tick does not overlap an in-flight request');
resolveFirst();
await firstRun;
await Promise.resolve();
scheduled!();
await Promise.resolve();
expect(runs === 2, 'poller refreshes again after the previous request settles');
poller.stop();
expect(cleared, 'stopping the poller clears its timer');
scheduled!();
expect(runs === 2, 'stopped poller does not start new requests');

// The dedicated student-vote persistence suite remains in the npm test chain.
const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { scripts: { test: string } };
expect(packageJson.scripts.test.includes('verify_vote_persistence.ts'), 'existing student vote persistence test remains enabled');

console.log(`Administrator aggregate refresh checks: ${checkCount} passed, 0 failed`);
console.log('Static UI checks and fake-timer polling checks only; no PostgreSQL, Realtime, or RLS behavior was exercised.');
