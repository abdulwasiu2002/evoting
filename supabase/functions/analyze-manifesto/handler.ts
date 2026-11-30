export type AuthenticatedStudent = {
  id: string;
  emailConfirmed: boolean;
};

export type AnalyzeManifestoDependencies = {
  allowedOrigins: ReadonlySet<string>;
  authenticate: (accessToken: string) => Promise<AuthenticatedStudent | null>;
  isApprovedStudent: (authUserId: string) => Promise<boolean | null>;
  consumeRateLimit: (accessToken: string) => Promise<boolean | null>;
  generateAnalysis: (candidateName: string, manifesto: string) => Promise<string>;
};

const MAX_BODY_BYTES = 40 * 1024;
const MAX_CANDIDATE_NAME_LENGTH = 120;
const MAX_MANIFESTO_LENGTH = 8_000;
const ANALYSIS_FAILED = 'Manifesto analysis could not be completed right now. Please try again.';

function responseHeaders(origin: string | null, allowedOrigins: ReadonlySet<string>): Headers {
  const headers = new Headers({
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json',
    'Vary': 'Origin',
  });
  if (origin && allowedOrigins.has(origin)) headers.set('Access-Control-Allow-Origin', origin);
  return headers;
}

function jsonResponse(
  status: number,
  body: Record<string, unknown>,
  origin: string | null,
  allowedOrigins: ReadonlySet<string>,
): Response {
  return new Response(JSON.stringify(body), { status, headers: responseHeaders(origin, allowedOrigins) });
}

async function readBoundedJson(request: Request): Promise<{ value?: unknown; tooLarge: boolean }> {
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > MAX_BODY_BYTES) return { tooLarge: true };
  if (!request.body) return { value: null, tooLarge: false };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return { tooLarge: true };
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { value: JSON.parse(new TextDecoder().decode(bytes)), tooLarge: false };
  } catch {
    return { value: null, tooLarge: false };
  }
}

export function createAnalyzeManifestoHandler(deps: AnalyzeManifestoDependencies) {
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get('origin');
    if (origin && !deps.allowedOrigins.has(origin)) {
      return jsonResponse(403, { error: 'This application origin is not allowed.' }, null, deps.allowedOrigins);
    }
    if (request.method === 'OPTIONS') {
      return new Response('ok', { status: 200, headers: responseHeaders(origin, deps.allowedOrigins) });
    }
    if (request.method !== 'POST') {
      return jsonResponse(405, { error: 'Method not allowed.' }, origin, deps.allowedOrigins);
    }

    const token = request.headers.get('authorization')?.match(/^Bearer\s+([^\s]+)$/i)?.[1];
    if (!token) {
      return jsonResponse(401, { error: 'Sign in with an approved student account to analyze a manifesto.' }, origin, deps.allowedOrigins);
    }

    try {
      const student = await deps.authenticate(token);
      if (!student) {
        return jsonResponse(401, { error: 'Your session is invalid. Sign in again.' }, origin, deps.allowedOrigins);
      }
      if (!student.emailConfirmed) {
        return jsonResponse(403, { error: 'Confirm your email address before using manifesto analysis.' }, origin, deps.allowedOrigins);
      }

      const approved = await deps.isApprovedStudent(student.id);
      if (approved === null) {
        return jsonResponse(503, { error: 'Student access could not be verified. Please try again.' }, origin, deps.allowedOrigins);
      }
      if (!approved) {
        return jsonResponse(403, { error: 'An approved student account is required to analyze a manifesto.' }, origin, deps.allowedOrigins);
      }

      const rateLimitAllowed = await deps.consumeRateLimit(token);
      if (rateLimitAllowed === null) {
        return jsonResponse(503, { error: 'Manifesto analysis is temporarily unavailable. Please try again.' }, origin, deps.allowedOrigins);
      }
      if (!rateLimitAllowed) {
        return jsonResponse(429, { error: 'You have reached the manifesto analysis limit. Try again in an hour.' }, origin, deps.allowedOrigins);
      }

      if (!request.headers.get('content-type')?.toLowerCase().includes('application/json')) {
        return jsonResponse(400, { error: 'Send a valid JSON request.' }, origin, deps.allowedOrigins);
      }
      const parsed = await readBoundedJson(request);
      if (parsed.tooLarge) {
        return jsonResponse(413, { error: 'The manifesto is too large to analyze.' }, origin, deps.allowedOrigins);
      }
      const payload = parsed.value;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return jsonResponse(400, { error: 'Provide a candidate name and manifesto.' }, origin, deps.allowedOrigins);
      }
      const candidateName = (payload as Record<string, unknown>).candidateName;
      const manifesto = (payload as Record<string, unknown>).manifesto;
      if (
        typeof candidateName !== 'string' ||
        typeof manifesto !== 'string' ||
        !candidateName.trim() ||
        !manifesto.trim() ||
        candidateName.trim().length > MAX_CANDIDATE_NAME_LENGTH ||
        manifesto.trim().length > MAX_MANIFESTO_LENGTH
      ) {
        return jsonResponse(400, { error: 'Provide a candidate name (up to 120 characters) and manifesto (up to 8,000 characters).' }, origin, deps.allowedOrigins);
      }

      const analysis = await deps.generateAnalysis(candidateName.trim(), manifesto.trim());
      if (typeof analysis !== 'string' || !analysis.trim() || analysis.trim().length > 2_000) {
        return jsonResponse(502, { error: ANALYSIS_FAILED }, origin, deps.allowedOrigins);
      }
      return jsonResponse(200, { analysis: analysis.trim() }, origin, deps.allowedOrigins);
    } catch {
      // Do not log or return provider, database, token, or secret-bearing errors.
      return jsonResponse(502, { error: ANALYSIS_FAILED }, origin, deps.allowedOrigins);
    }
  };
}
