import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createAnalyzeManifestoHandler } from '../supabase/functions/analyze-manifesto/handler';
import { createGeminiAnalyzer } from '../supabase/functions/analyze-manifesto/gemini';

const allowedOrigins = new Set(['https://nacos-2025-2026.online', 'http://localhost:3000']);
const validPayload = { candidateName: 'Aspirant A', manifesto: 'Improve student services and publish transparent reports.' };

function dependencies(overrides: Partial<Parameters<typeof createAnalyzeManifestoHandler>[0]> = {}) {
  const calls = { authenticate: 0, approval: 0, rateLimit: 0, generate: 0 };
  const deps: Parameters<typeof createAnalyzeManifestoHandler>[0] = {
    allowedOrigins,
    authenticate: async () => { calls.authenticate += 1; return { id: 'auth-user-1', emailConfirmed: true }; },
    isApprovedStudent: async () => { calls.approval += 1; return true; },
    consumeRateLimit: async () => { calls.rateLimit += 1; return true; },
    generateAnalysis: async () => { calls.generate += 1; return 'A concise manifesto summary.'; },
    ...overrides,
  };
  return { calls, handler: createAnalyzeManifestoHandler(deps) };
}

function post(body: unknown = validPayload, headers: Record<string, string> = {}) {
  return new Request('http://localhost/functions/v1/analyze-manifesto', {
    method: 'POST',
    headers: { authorization: 'Bearer valid-student-token', 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function applyRateLimitWindow(existing: { startedAt: number; count: number }, now: number) {
  const expired = existing.startedAt <= now - 60 * 60 * 1000;
  return {
    startedAt: expired ? now : existing.startedAt,
    count: expired ? 1 : Math.min(existing.count + 1, 11),
  };
}

async function bodyOf(response: Response) {
  return await response.json() as Record<string, unknown>;
}

async function run() {
  {
    const { handler, calls } = dependencies();
    const response = await handler(post(validPayload, { authorization: '' }));
    assert.equal(response.status, 401);
    assert.equal(calls.authenticate, 0);
    assert.equal(calls.rateLimit, 0);
  }
  {
    const { handler, calls } = dependencies({ authenticate: async () => null });
    const response = await handler(post());
    assert.equal(response.status, 401);
    assert.equal(calls.rateLimit, 0);
    assert.equal(calls.generate, 0);
  }
  {
    const { handler, calls } = dependencies({ authenticate: async () => ({ id: 'student-1', emailConfirmed: false }) });
    assert.equal((await handler(post())).status, 403);
    assert.equal(calls.rateLimit, 0);
  }
  {
    const { handler, calls } = dependencies({ isApprovedStudent: async () => false });
    const response = await handler(post());
    assert.equal(response.status, 403);
    assert.equal(calls.rateLimit, 0);
    assert.equal(calls.generate, 0);
  }
  {
    const { handler, calls } = dependencies({ isApprovedStudent: async () => null });
    assert.equal((await handler(post())).status, 503);
    assert.equal(calls.rateLimit, 0);
  }
  {
    const { handler, calls } = dependencies();
    const response = await handler(post('{bad json}'));
    assert.equal(response.status, 400);
    assert.equal(calls.rateLimit, 1);
    assert.equal(calls.generate, 0);
  }
  {
    const { handler, calls } = dependencies();
    const response = await handler(post({ candidateName: 'A' }));
    assert.equal(response.status, 400);
    assert.equal(calls.rateLimit, 1);
    assert.equal(calls.generate, 0);
  }
  {
    const { handler, calls } = dependencies();
    const response = await handler(post(validPayload, { 'content-type': 'text/plain' }));
    assert.equal(response.status, 400);
    assert.equal(calls.rateLimit, 1);
    assert.equal(calls.generate, 0);
  }
  {
    const { handler, calls } = dependencies();
    const response = await handler(post({ candidateName: 'A', manifesto: 'x'.repeat(8_001) }));
    assert.equal(response.status, 400);
    assert.equal(calls.rateLimit, 1);
    assert.equal(calls.generate, 0);
  }
  {
    const { handler, calls } = dependencies();
    const response = await handler(post(validPayload, { 'content-length': String(41 * 1024) }));
    assert.equal(response.status, 413);
    assert.equal(calls.rateLimit, 1);
    assert.equal(calls.generate, 0);
  }
  {
    const { handler, calls } = dependencies();
    const response = await handler(post({ candidateName: 'A', manifesto: 'x'.repeat(42_000) }));
    assert.equal(response.status, 413);
    assert.equal(calls.rateLimit, 1);
    assert.equal(calls.generate, 0);
  }
  {
    let consumeCalls = 0;
    let generateCalls = 0;
    const { handler } = dependencies({
      consumeRateLimit: async () => { consumeCalls += 1; return consumeCalls <= 10; },
      generateAnalysis: async () => { generateCalls += 1; return 'A concise manifesto summary.'; },
    });
    for (let attempt = 0; attempt < 10; attempt += 1) {
      assert.equal((await handler(post())).status, 200);
    }
    const response = await handler(post('{malformed 11th request}'));
    assert.equal(response.status, 429);
    assert.equal(consumeCalls, 11);
    assert.equal(generateCalls, 10);
  }
  {
    let consumeCalls = 0;
    const { handler, calls } = dependencies({ consumeRateLimit: async () => { consumeCalls += 1; return null; } });
    const response = await handler(post());
    assert.equal(response.status, 503);
    assert.equal(consumeCalls, 1);
    assert.equal(calls.generate, 0);
  }
  {
    const { handler, calls } = dependencies();
    const response = await handler(new Request('http://localhost/functions/v1/analyze-manifesto', {
      method: 'OPTIONS',
      headers: { origin: 'http://localhost:3000' },
    }));
    assert.equal(response.status, 200);
    assert.equal(calls.authenticate, 0);
    assert.equal(calls.rateLimit, 0);
  }
  {
    const { handler, calls } = dependencies();
    const response = await handler(new Request('http://localhost/functions/v1/analyze-manifesto', { method: 'GET' }));
    assert.equal(response.status, 405);
    assert.equal(calls.authenticate, 0);
    assert.equal(calls.rateLimit, 0);
  }
  {
    const { handler, calls } = dependencies();
    const response = await handler(post(validPayload, { origin: 'https://nacos-2025-2026.online' }));
    assert.equal(response.status, 200);
    assert.deepEqual(await bodyOf(response), { analysis: 'A concise manifesto summary.' });
    assert.equal(response.headers.get('access-control-allow-origin'), 'https://nacos-2025-2026.online');
    assert.equal(calls.rateLimit, 1);
    assert.equal(calls.generate, 1);
  }
  {
    const { handler, calls } = dependencies();
    const response = await handler(post(validPayload, { origin: 'https://attacker.example' }));
    assert.equal(response.status, 403);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
    assert.equal(calls.authenticate, 0);
    assert.equal(calls.rateLimit, 0);
  }
  {
    const { handler } = dependencies({ generateAnalysis: async () => { throw new Error('provider secret detail'); } });
    const response = await handler(post());
    assert.equal(response.status, 502);
    assert.doesNotMatch(JSON.stringify(await bodyOf(response)), /provider secret detail/);
  }
  {
    const { handler } = dependencies({ generateAnalysis: async () => '  ' });
    assert.equal((await handler(post())).status, 502);
  }
  {
    let sentUrl = '';
    let sentKey = '';
    let sentPrompt = '';
    const analyze = createGeminiAnalyzer('server-only-test-key', async (input, init) => {
      sentUrl = String(input);
      sentKey = new Headers(init?.headers).get('x-goog-api-key') || '';
      const requestBody = JSON.parse(String(init?.body));
      sentPrompt = requestBody.contents[0].parts[0].text;
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'One sentence on promises and tone.' }] } }] }), { status: 200 });
    });
    assert.equal(await analyze('Aspirant A', validPayload.manifesto), 'One sentence on promises and tone.');
    assert.equal(sentKey, 'server-only-test-key');
    assert.equal(new URL(sentUrl).search, '');
    assert.match(sentPrompt, /max 2 sentences/);
    assert.match(sentPrompt, /Improve student services/);
  }
  {
    const analyze = createGeminiAnalyzer('test-key', async () => new Response('not-json', { status: 200 }));
    await assert.rejects(() => analyze('A', 'M'), /malformed JSON/);
  }
  {
    const analyze = createGeminiAnalyzer('test-key', async () => new Response('provider error', { status: 503 }));
    await assert.rejects(() => analyze('A', 'M'), /provider request failed/);
  }
  {
    const analyze = createGeminiAnalyzer('test-key', async (_input, init) => {
      assert.ok(init?.signal instanceof AbortSignal);
      throw new DOMException('provider timeout details', 'TimeoutError');
    });
    const { handler } = dependencies({ generateAnalysis: analyze });
    const response = await handler(post());
    assert.equal(response.status, 502);
    assert.doesNotMatch(JSON.stringify(await bodyOf(response)), /provider timeout details/);
  }

  const config = await readFile(new URL('../supabase/config.toml', import.meta.url), 'utf8');
  assert.match(config, /\[functions\.analyze-manifesto\]\s+verify_jwt = true/);
  const migration = await readFile(new URL('../supabase/migrations/20261129160000_manifesto_analysis_rate_limit.sql', import.meta.url), 'utf8');
  assert.match(migration, /private\.manifesto_analysis_rate_limits/);
  assert.match(migration, /auth\.uid\(\)/);
  assert.match(migration, /u\.role = 'student'/);
  assert.match(migration, /u\.status = 'approved'/);
  assert.match(migration, /request_count <= 10/);
  assert.match(migration, /ALTER TABLE private\.manifesto_analysis_rate_limits ENABLE ROW LEVEL SECURITY/);
  assert.doesNotMatch(migration, /CREATE POLICY/i);
  assert.doesNotMatch(migration, /FORCE ROW LEVEL SECURITY/i);
  assert.match(migration, /SECURITY DEFINER/);
  assert.ok(migration.indexOf('CREATE TABLE IF NOT EXISTS private.manifesto_analysis_rate_limits') < migration.indexOf('ALTER TABLE private.manifesto_analysis_rate_limits ENABLE ROW LEVEL SECURITY'));
  assert.ok(migration.indexOf('ALTER TABLE private.manifesto_analysis_rate_limits ENABLE ROW LEVEL SECURITY') < migration.indexOf('CREATE OR REPLACE FUNCTION public.consume_manifesto_analysis_request'));
  assert.match(migration, /REVOKE ALL ON TABLE private\.manifesto_analysis_rate_limits FROM PUBLIC, anon, authenticated/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.consume_manifesto_analysis_request\(\) FROM PUBLIC, anon/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.consume_manifesto_analysis_request\(\) TO authenticated/);
  const rpcStart = migration.indexOf('CREATE OR REPLACE FUNCTION public.consume_manifesto_analysis_request()');
  const rpcEnd = migration.indexOf('$$;', rpcStart);
  assert.notEqual(rpcStart, -1, 'rate-limit RPC exists');
  assert.notEqual(rpcEnd, -1, 'rate-limit RPC body is terminated');
  const rateLimitRpc = migration.slice(rpcStart, rpcEnd + 3);
  assert.match(rateLimitRpc, /v_now\s+TIMESTAMPTZ\s*:=\s*clock_timestamp\(\)/i,
    'RPC captures one timestamp at invocation');
  assert.equal((rateLimitRpc.match(/clock_timestamp\s*\(\s*\)/gi) || []).length, 1,
    'RPC has no additional clock_timestamp calls');
  assert.equal((rateLimitRpc.match(/limits\.window_started_at\s*<=\s*v_now\s*-\s*INTERVAL '1 hour'/gi) || []).length, 2,
    'window-start update and request-count reset use the identical expiry condition');
  assert.match(rateLimitRpc, /THEN v_now\s+ELSE limits\.window_started_at/is,
    'expired window starts at the captured timestamp');
  assert.match(rateLimitRpc, /THEN 1\s+ELSE LEAST\(limits\.request_count \+ 1, 11\)/is,
    'expired count resets while an active window increments atomically');
  assert.match(rateLimitRpc, /VALUES \(v_user_id, v_now, 1, v_now\)/i);
  assert.match(rateLimitRpc, /updated_at = v_now/i);

  const oneHourMs = 60 * 60 * 1000;
  const originalStart = Date.parse('2026-01-01T00:00:00.000Z');
  const existingWindow = { startedAt: originalStart, count: 7 };
  assert.deepEqual(
    applyRateLimitWindow(existingWindow, originalStart + oneHourMs - 1),
    { startedAt: originalStart, count: 8 },
    'just before expiry increments count and preserves original window start',
  );
  assert.deepEqual(
    applyRateLimitWindow(existingWindow, originalStart + oneHourMs),
    { startedAt: originalStart + oneHourMs, count: 1 },
    'exactly at expiry resets count and starts a new window',
  );
  assert.deepEqual(
    applyRateLimitWindow(existingWindow, originalStart + oneHourMs + 1),
    { startedAt: originalStart + oneHourMs + 1, count: 1 },
    'just after expiry resets count and starts a new window',
  );
  const viteConfig = await readFile(new URL('../vite.config.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(viteConfig, /process\.env\.(?:API_KEY|GEMINI_API_KEY)|loadEnv/);
  const frontendService = await readFile(new URL('../services/geminiService.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(frontendService, /@google\/genai|GoogleGenAI|process\.env\.(?:API_KEY|GEMINI_API_KEY)/);
  const packageJson = await readFile(new URL('../package.json', import.meta.url), 'utf8');
  assert.doesNotMatch(packageJson, /"@google\/genai"/);

  console.log('Manifesto analysis Edge Function verification: 23 scenario groups passed, security and migration checks passed');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
