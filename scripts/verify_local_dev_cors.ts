import assert from 'node:assert/strict';
import { allowedApplicationOrigin, getPasswordResetRedirect } from '../supabase/functions/_shared/cors';

const productionOrigin = 'https://nacos-2025-2026.online';
const stagingOrigin = 'https://nacos-staging.example.com';

for (const origin of [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  productionOrigin,
]) {
  assert.equal(allowedApplicationOrigin(origin), origin, `${origin} remains allowed`);
}

assert.equal(
  allowedApplicationOrigin(stagingOrigin, stagingOrigin),
  stagingOrigin,
  'Explicitly configured staging origin is allowed',
);

for (const origin of [
  'http://localhost:3001',
  'http://127.0.0.1:3001',
  'http://localhost:5174',
  'https://attacker.example',
  'https://attacker.vercel.app.example.com',
  'https://preview.nacos-app.vercel.app',
]) {
  assert.equal(
    allowedApplicationOrigin(origin),
    productionOrigin,
    `${origin} is not echoed as an allowed origin`,
  );
}

assert.equal(allowedApplicationOrigin(null), productionOrigin);

assert.equal(
  getPasswordResetRedirect('https://preview.nacos-app.vercel.app'),
  null,
  'Unlisted preview origin cannot receive password reset redirects',
);

assert.equal(
  getPasswordResetRedirect(stagingOrigin, stagingOrigin),
  `${stagingOrigin}/?nacos_password_reset=1`,
  'Configured staging origin can receive password reset redirects',
);

console.log('CORS verification passed: exact origins accepted; unlisted origins rejected.');
