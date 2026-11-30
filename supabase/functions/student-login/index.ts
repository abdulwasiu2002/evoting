import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { allowedApplicationOrigin, getPasswordResetRedirect } from "../_shared/cors.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const STAGING_APP_ORIGIN = Deno.env.get("STAGING_APP_ORIGIN") ?? null;
const GENERIC_RESET_MESSAGE = "If an account matches the details provided, password reset instructions will be sent to its registered email address.";

const headersFor = (origin: string | null) => ({
  "Access-Control-Allow-Origin": allowedApplicationOrigin(origin, STAGING_APP_ORIGIN),
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Vary": "Origin"
});

const json = (status: number, body: Record<string, unknown>, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: headersFor(origin) });

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: headersFor(origin) });
  if (req.method !== "POST") return json(405, { error: "Method not allowed." }, origin);

  try {
    const body = await req.json();
    const action = body?.action === "reset" ? "reset" : "login";
    const resetRedirect = action === "reset" ? getPasswordResetRedirect(origin, STAGING_APP_ORIGIN) : null;
    if (action === "reset" && !resetRedirect) {
      return json(403, { error: "Password reset is not available from this application origin." }, origin);
    }
    const identifier = String(body?.identifier ?? "").trim();
    const password = String(body?.password ?? "");

    if (!identifier || identifier.length > 160 || (action === "login" && (!password || password.length > 256))) {
      return json(400, { error: action === "reset" ? "Enter your email address or matric number." : "Enter your email or matric number and password." }, origin);
    }

    const service = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    });

    const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
    const identifierKey = await sha256(action + ":" + identifier.toLowerCase());
    const ipKey = await sha256(action + ":ip:" + ip);
    const [identifierLimit, ipLimit] = await Promise.all([
      service.rpc("consume_login_attempt", { p_subject_hash: identifierKey }),
      service.rpc("consume_login_attempt", { p_subject_hash: ipKey })
    ]);

    if (identifierLimit.error || ipLimit.error) {
      return json(503, { error: action === "reset" ? GENERIC_RESET_MESSAGE : "Login is temporarily unavailable. Please try again later." }, origin);
    }
    if (identifierLimit.data !== true || ipLimit.data !== true) {
      return json(action === "reset" ? 200 : 429, {
        ...(action === "reset" ? { message: GENERIC_RESET_MESSAGE } : { error: "Too many login attempts. Please wait 15 minutes and try again." })
      }, origin);
    }

    let email = identifier.toLowerCase();
    if (!email.includes("@")) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9/._-]{2,63}$/.test(identifier)) {
        return action === "reset"
          ? json(200, { message: GENERIC_RESET_MESSAGE }, origin)
          : json(401, { error: "Invalid email/matric number or password." }, origin);
      }
      const { data: resolvedEmail, error: resolveError } = await service.rpc(
        "resolve_student_login_email_internal",
        { p_matric_no: identifier }
      );
      if (resolveError) {
        return json(503, { error: action === "reset" ? GENERIC_RESET_MESSAGE : "Login is temporarily unavailable. Please try again later." }, origin);
      }
      if (typeof resolvedEmail !== "string" || !resolvedEmail.includes("@")) {
        return action === "reset"
          ? json(200, { message: GENERIC_RESET_MESSAGE }, origin)
          : json(401, { error: "Invalid email/matric number or password." }, origin);
      }
      email = resolvedEmail.toLowerCase();
    }

    const authClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    });

    if (action === "reset") {
      // Always return the same message so callers cannot discover registered email addresses.
      try {
        const { error } = await authClient.auth.resetPasswordForEmail(email, { redirectTo: resetRedirect! });
        if (error) {
          console.error("Password reset email request failed.", {
            code: error.code,
            status: error.status,
            name: error.name
          });
        }
      } catch (error) {
        console.error("Password reset email request failed.", {
          name: error instanceof Error ? error.name : typeof error
        });
      }
      return json(200, { message: GENERIC_RESET_MESSAGE }, origin);
    }

    const { data, error } = await authClient.auth.signInWithPassword({ email, password });
    if (error) {
      if ("code" in error && error.code === "email_not_confirmed") {
        return json(403, {
          error: "Your email address has not been confirmed. Please check your inbox and click the confirmation link before signing in."
        }, origin);
      }
      return json(401, { error: "Invalid email/matric number or password." }, origin);
    }
    if (!data.session) {
      return json(401, { error: "Invalid email/matric number or password." }, origin);
    }

    return json(200, {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token
    }, origin);
  } catch (_error) {
    return json(400, { error: "Unable to process the request." }, origin);
  }
});
