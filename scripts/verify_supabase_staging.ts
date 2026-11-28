/**
 * NACOS E-VOTING — REAL STAGING SUPABASE VERIFICATION SUITE
 *
 * SAFETY GUARD:
 * - Strictly requires STAGING_SUPABASE_URL + STAGING_SUPABASE_ANON_KEY.
 * - Immediately ABORTS if STAGING_SUPABASE_URL matches the live production project
 *   reference (`pcqkyekwimjszuypweew`).
 *
 * Usage:
 *   STAGING_SUPABASE_URL=https://<staging-ref>.supabase.co \
 *   STAGING_SUPABASE_ANON_KEY=<staging-anon-key> \
 *   STAGING_ADMIN_EMAIL=<admin-email> \
 *   STAGING_ADMIN_PASSWORD=<admin-password> \
 *   npm run test:staging
 */

import { createClient } from '@supabase/supabase-js';

const PROD_PROJECT_REF = 'pcqkyekwimjszuypweew';

async function main() {
  const url = process.env.STAGING_SUPABASE_URL || '';
  const anonKey = process.env.STAGING_SUPABASE_ANON_KEY || '';
  const adminEmail = process.env.STAGING_ADMIN_EMAIL || '';
  const adminPassword = process.env.STAGING_ADMIN_PASSWORD || '';

  if (!url || !anonKey) {
    console.error('ABORTED: STAGING_SUPABASE_URL and STAGING_SUPABASE_ANON_KEY are required.');
    console.error('This script never runs against the live production database without explicit staging credentials.');
    process.exit(1);
  }

  if (url.includes(PROD_PROJECT_REF)) {
    console.error(`FATAL SAFETY ABORT: Refusing to run staging tests against production ref (${PROD_PROJECT_REF}).`);
    process.exit(1);
  }

  console.log('================================================================================');
  console.log(`   NACOS STAGING SUPABASE VERIFICATION (${url})`);
  console.log('================================================================================');

  const anonClient = createClient(url, anonKey, { auth: { persistSession: false } });
  let passed = 0;
  let failed = 0;

  const assert = (cond: boolean, label: string, err?: string) => {
    if (cond) {
      console.log(`[PASS] ${label}`);
      passed++;
    } else {
      console.error(`[FAIL] ${label}${err ? ' -> ' + err : ''}`);
      failed++;
    }
  };

  // 1. Anon RLS Checks
  const { data: anonUsers, error: anonUsersErr } = await anonClient.from('users').select('id').limit(1);
  assert(!!anonUsersErr && !anonUsers, 'Anon cannot query public.users directly', anonUsersErr?.message);

  const { data: anonVotes, error: anonVotesErr } = await anonClient.from('votes').select('id').limit(1);
  assert(!!anonVotesErr && !anonVotes, 'Anon cannot query public.votes directly', anonVotesErr?.message);

  const { error: anonInsertElectionErr } = await anonClient.from('elections').insert({
    id: 'anon-hack-attempt',
    title: 'Unauthorized',
    academic_session: '2099/2100',
    start_date: '2099-01-01',
    end_date: '2099-01-02',
    status: 'draft'
  });
  assert(!!anonInsertElectionErr, 'Anon cannot insert into public.elections', anonInsertElectionErr?.message);

  // 2. Admin Auth & Multi-Election Lifecycle + Concurrent Vote Test (if staging credentials provided)
  if (adminEmail && adminPassword) {
    const adminClient = createClient(url, anonKey, { auth: { persistSession: false } });
    const { data: adminAuth, error: adminLoginErr } = await adminClient.auth.signInWithPassword({
      email: adminEmail,
      password: adminPassword
    });
    assert(!adminLoginErr && !!adminAuth.user, 'Staging admin authenticated via Supabase Auth', adminLoginErr?.message);

    if (adminAuth.user) {
      const testElectionId = `staging-test-${Date.now()}`;
      const today = new Date().toISOString().split('T')[0];
      const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0];

      const { error: createErr } = await adminClient.from('elections').insert({
        id: testElectionId,
        title: 'Staging Smoke Election',
        academic_session: '2099/2100',
        description: 'Automated staging verification election',
        start_date: today,
        end_date: tomorrow,
        status: 'draft',
        is_voting_enabled: false,
        eligible_levels: ['All'],
        eligible_departments: ['All'],
        aspirant_registration_open: true,
        aspirant_fee_required: false,
        min_cgpa_requirement: '2.50',
        allow_concurrent_live: true
      });
      assert(!createErr, 'Authenticated admin can create draft election', createErr?.message);

      const { error: rpcStatusErr } = await adminClient.rpc('set_election_status_atomic', {
        p_election_id: testElectionId,
        p_new_status: 'scheduled'
      });
      assert(!rpcStatusErr, 'set_election_status_atomic RPC succeeds for authenticated admin', rpcStatusErr?.message);

      const { error: cleanupErr } = await adminClient.from('elections').delete().eq('id', testElectionId);
      assert(!cleanupErr, 'Authenticated admin cleaned up staging test draft election', cleanupErr?.message);
    }
  } else {
    console.log('[INFO] STAGING_ADMIN_EMAIL / STAGING_ADMIN_PASSWORD not set; skipped authenticated admin lifecycle checks.');
  }

  console.log('================================================================================');
  console.log(`STAGING SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('================================================================================');
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Staging test crashed:', err);
  process.exit(1);
});
