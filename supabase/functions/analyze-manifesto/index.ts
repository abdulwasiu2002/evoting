import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createAnalyzeManifestoHandler } from './handler.ts';
import { createGeminiAnalyzer } from './gemini.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY');

const allowedOrigins = new Set([
  'https://nacos-2025-2026.online',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

const serviceClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

const handler = createAnalyzeManifestoHandler({
  allowedOrigins,
  authenticate: async (accessToken) => {
    const caller = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error } = await caller.auth.getUser(accessToken);
    if (error || !data.user) return null;
    return { id: data.user.id, emailConfirmed: Boolean(data.user.email_confirmed_at) };
  },
  isApprovedStudent: async (authUserId) => {
    const { data, error } = await serviceClient
      .from('users')
      .select('role, status')
      .eq('auth_user_id', authUserId)
      .maybeSingle();
    if (error) return null;
    return data?.role === 'student' && data.status === 'approved';
  },
  consumeRateLimit: async (accessToken) => {
    const caller = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error } = await caller.rpc('consume_manifesto_analysis_request');
    if (error || typeof data !== 'boolean') return null;
    return data;
  },
  generateAnalysis: createGeminiAnalyzer(GEMINI_API_KEY),
});

Deno.serve(handler);
