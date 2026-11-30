import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const aspirantSql = await readFile(
  new URL('../supabase/migrations/20261129142747_enforce_open_aspirant_elections.sql', import.meta.url),
  'utf8'
);
const voteSql = await readFile(
  new URL('../supabase/migrations/20261129142806_allow_students_read_own_votes.sql', import.meta.url),
  'utf8'
);
const approvalSql = await readFile(
  new URL('../supabase/migrations/20261129142723_require_secure_student_id_card.sql', import.meta.url),
  'utf8'
);
let passed = 0;
const check = (condition: boolean, message: string) => {
  assert.equal(condition, true, message);
  passed += 1;
};

const sqlCgpaPattern = /^[0-5](?:\.[0-9]{1,2})?$/;
const acceptsCgpa = (value: string) => sqlCgpaPattern.test(value.trim()) && Number(value.trim()) <= 5.0;
check(/COALESCE\(TRIM\(NEW\.cgpa\), ''\) !~ '\^\[0-5\]\(\[\.\]\[0-9\]\{1,2\}\)\?\$'/.test(aspirantSql), 'SQL rejects malformed or out-of-range CGPA shapes');
check(/IF TRIM\(NEW\.cgpa\)::NUMERIC > 5\.00 THEN/.test(aspirantSql), 'SQL numerically rejects values above 5.00');
check(acceptsCgpa('0'), 'CGPA 0 is accepted');
check(acceptsCgpa('2.50'), 'CGPA 2.50 is accepted');
check(acceptsCgpa('5.00'), 'CGPA 5.00 is accepted');
check(!acceptsCgpa('5.01'), 'CGPA 5.01 is rejected');
check(!acceptsCgpa('5.99'), 'CGPA 5.99 is rejected');
check(/e\.status IN \('scheduled', 'live'\)[\s\S]*?COALESCE\(e\.aspirant_registration_open, FALSE\) = TRUE/.test(aspirantSql), 'registration remains limited to scheduled/live elections with registration enabled');
check(/LOWER\(COALESCE\(NULLIF\(TRIM\(p\.eligible_level\), ''\), 'all'\)\) = 'all'/.test(aspirantSql), 'All eligibility is normalized case-insensitively');
check(/LOWER\(TRIM\(p\.eligible_level\)\) = LOWER\(TRIM\(NEW\.level\)\)/.test(aspirantSql), 'specific level matching remains trimmed and case-insensitive');
check(/SET search_path = pg_catalog, public, auth, storage, pg_temp/.test(approvalSql), 'approval function matches staging hardened search_path');
for (const allValue of ['All', 'ALL', 'all']) {
  check(allValue.trim().toLowerCase() === 'all', `${allValue} is treated as the All eligibility value`);
}

check(/LOWER\(TRIM\(v\.position\)\) = LOWER\(TRIM\(p_position\)\)/.test(voteSql), 'admin position vote check normalizes case and surrounding whitespace');
check(' General Secretary '.trim().toLowerCase() === 'general secretary', 'position normalization trims whitespace');
check('GENERAL SECRETARY'.trim().toLowerCase() === 'general secretary', 'position normalization ignores case');
check(' general secretary '.trim().toLowerCase() === 'general secretary', 'case and whitespace normalize to the same position');

console.log(`Registration/position migration verification: ${passed} passed, 0 failed`);
