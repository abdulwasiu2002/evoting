import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { allowedApplicationOrigin, getPasswordResetRedirect } from '../supabase/functions/_shared/cors';
import {
  getPasswordRecoveryLinkError,
  getPasswordRecoveryRouteForEvent,
  INVALID_PASSWORD_RESET_LINK_MESSAGE,
  isValidPasswordRecoverySession,
  PASSWORD_RECOVERY_ROUTE,
  clearPasswordRecoverySession,
  recordPasswordRecoverySession,
  subscribeToPasswordRecoverySession,
  PASSWORD_RESET_SUCCESS_MESSAGE,
  updatePasswordWithAuth,
} from '../services/passwordRecovery';

const expectedRedirects = new Map([
  ['http://localhost:3000', 'http://localhost:3000/?nacos_password_reset=1'],
  ['http://127.0.0.1:3000', 'http://127.0.0.1:3000/?nacos_password_reset=1'],
  ['http://localhost:5173', 'http://localhost:5173/?nacos_password_reset=1'],
  ['http://127.0.0.1:5173', 'http://127.0.0.1:5173/?nacos_password_reset=1'],
  ['https://nacos-2025-2026.online', 'https://nacos-2025-2026.online/?nacos_password_reset=1'],
]);

for (const [origin, redirect] of expectedRedirects) {
  assert.equal(getPasswordResetRedirect(origin), redirect, `${origin} uses its own root origin`);
  assert.equal(new URL(redirect).hash, '', `${origin} reset redirect has no fragment route`);
}
for (const origin of [
  'https://attacker.example',
  'https://preview-branch.vercel.app',
  'http://localhost:3001',
  'http://localhost:3000.evil.example',
]) {
  assert.equal(getPasswordResetRedirect(origin), null, `${origin} cannot receive a reset redirect`);
}
assert.equal(getPasswordResetRedirect(null), null, 'missing request origin is rejected for reset redirects');
assert.equal(
  getPasswordResetRedirect('https://staging.nacos.example', 'https://staging.nacos.example'),
  'https://staging.nacos.example/?nacos_password_reset=1',
  'a separately configured exact HTTPS Staging origin is supported',
);
assert.equal(
  allowedApplicationOrigin('https://staging.nacos.example', 'https://staging.nacos.example'),
  'https://staging.nacos.example',
  'the separately configured Staging origin also passes student-login CORS',
);
assert.equal(getPasswordResetRedirect('https://other.nacos.example', 'https://staging.nacos.example'), null);
assert.equal(getPasswordResetRedirect('https://staging.nacos.example', 'https://*.nacos.example'), null);
assert.equal(getPasswordResetRedirect('https://staging.nacos.example', 'http://staging.nacos.example'), null);

assert.equal(
  getPasswordRecoveryRouteForEvent('PASSWORD_RECOVERY', { user: { id: 'student-1' } }),
  PASSWORD_RECOVERY_ROUTE,
  'a recovery event with a session selects the Reset Password route',
);
assert.equal(getPasswordRecoveryRouteForEvent('SIGNED_IN', { user: { id: 'student-1' } }), null);
assert.equal(getPasswordRecoveryRouteForEvent('PASSWORD_RECOVERY', null), null);
clearPasswordRecoverySession();
let capturedRecoveryId: string | null = null;
const unsubscribeRecovery = subscribeToPasswordRecoverySession((userId) => { capturedRecoveryId = userId; });
recordPasswordRecoverySession('student-1');
assert.equal(capturedRecoveryId, 'student-1', 'the early auth listener preserves the recovery event until React subscribes');
unsubscribeRecovery();
clearPasswordRecoverySession();

const validSession = { access_token: 'access-token', user: { id: 'student-1' } };
assert.equal(isValidPasswordRecoverySession(validSession, 'student-1', 'student-1'), true);
assert.equal(isValidPasswordRecoverySession(null, 'student-1', 'student-1'), false);
assert.equal(isValidPasswordRecoverySession(validSession, 'student-1', null), false);
assert.equal(isValidPasswordRecoverySession(validSession, 'student-1', 'other-student'), false);

assert.equal(
  getPasswordRecoveryLinkError('http://localhost:3000/?nacos_password_reset=1#error=access_denied&error_code=otp_expired'),
  INVALID_PASSWORD_RESET_LINK_MESSAGE,
);
assert.equal(getPasswordRecoveryLinkError('http://localhost:3000/?unrelated=1#error=otp_expired'), null);

let submittedPassword: string | undefined;
await updatePasswordWithAuth({
  updateUser: async ({ password }) => { submittedPassword = password; return { error: null }; },
}, 'NewSecurePassword1');
assert.equal(submittedPassword, 'NewSecurePassword1', 'valid recovery submits the new password to Auth');
await assert.rejects(
  () => updatePasswordWithAuth({ updateUser: async () => ({ error: { message: 'Auth update rejected.' } }) }, 'NewSecurePassword1'),
  /Unable to update password: Auth update rejected\./,
  'failed password updates surface an error',
);
assert.match(PASSWORD_RESET_SUCCESS_MESSAGE, /password has been updated successfully/i);

const edgeFunction = await readFile(new URL('../supabase/functions/student-login/index.ts', import.meta.url), 'utf8');
assert.match(edgeFunction, /getPasswordResetRedirect\(origin, STAGING_APP_ORIGIN\)/);
assert.match(edgeFunction, /if \(action === "reset" && !resetRedirect\)/);
assert.match(edgeFunction, /resetPasswordForEmail\(email, \{ redirectTo: resetRedirect! \}\)/);
assert.doesNotMatch(edgeFunction, /RESET_REDIRECT\s*=|#\/reset-password/);
assert.match(edgeFunction, /consume_login_attempt/);

const app = await readFile(new URL('../App.tsx', import.meta.url), 'utf8');
assert.match(app, /subscribeToPasswordRecoverySession\(/);
assert.match(app, /window\.location\.hash = PASSWORD_RECOVERY_ROUTE/);
assert.match(app, /sessionStorage\.setItem\(PASSWORD_RECOVERY_SESSION_KEY, recoveryUserId\)/);
assert.match(app, /supabase\.auth\.getSession\(\)\.catch\(\(\) => null\)\.finally/);
assert.match(app, /setTimeout\(\(\) => \{/);

const client = await readFile(new URL('../services/supabaseClient.ts', import.meta.url), 'utf8');
assert.match(client, /createClient\(supabaseUrl, supabaseAnonKey\)/);
assert.doesNotMatch(client, /flowType\s*:/, 'global auth flow is not changed');
assert.match(client, /onAuthStateChange\(\(event, session\)/);
assert.match(client, /recordPasswordRecoverySession\(session\.user\.id\)/);

const resetPage = await readFile(new URL('../pages/ResetPassword.tsx', import.meta.url), 'utf8');
assert.match(resetPage, /supabase\.auth\.getSession\(\)/);
assert.match(resetPage, /supabase\.auth\.getUser\(session\.access_token\)/);
assert.match(resetPage, /isValidPasswordRecoverySession\(/);
assert.match(resetPage, /disabled=\{sessionStatus !== 'valid' \|\| loading\}/);
assert.match(resetPage, /db\.completePasswordReset\(newPassword\)/);
assert.match(resetPage, /supabase\.auth\.signOut\(\{ scope: 'local' \}\)/);
assert.match(resetPage, /PASSWORD_RESET_SUCCESS_MESSAGE/);
assert.match(resetPage, /INVALID_PASSWORD_RESET_LINK_MESSAGE/);
assert.match(resetPage, /navigate\('\/login', \{ replace: true \}\)/);

const packageJson = await readFile(new URL('../package.json', import.meta.url), 'utf8');
assert.match(packageJson, /verify_password_recovery\.ts/);
console.log('Password recovery verification: origin allowlist, no-fragment redirect, callback routing, session validation, success and failure paths passed');
