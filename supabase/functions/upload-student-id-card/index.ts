import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { signatureMatches } from "./image-signature.ts";
import { allowedApplicationOrigin } from "../_shared/cors.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const STAGING_APP_ORIGIN = Deno.env.get("STAGING_APP_ORIGIN") ?? null;
const BUCKET = "student-id-cards";
const MAX_BYTES = 5 * 1024 * 1024;

const corsHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Origin": allowedApplicationOrigin(origin, STAGING_APP_ORIGIN),
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Vary": "Origin",
});

const json = (status: number, body: Record<string, unknown>, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders(origin) });

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function readBoundedBody(request: Request): Promise<Uint8Array> {
  if (!request.body) throw new Error("Upload body is required.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES + 64 * 1024) {
      await reader.cancel();
      throw new RangeError("Upload request exceeds the size limit.");
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (request.method !== "POST") return json(405, { error: "Method not allowed." }, origin);

  const authorization = request.headers.get("authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json(401, { error: "Sign in before uploading your ID card." }, origin);

  try {
    const callerClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await callerClient.auth.getUser(token);
    if (authError || !user) return json(401, { error: "Your session is invalid. Sign in again." }, origin);
    if (!user.email_confirmed_at) return json(403, { error: "Confirm your email before uploading your ID card." }, origin);

    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > MAX_BYTES + 64 * 1024) return json(413, { error: "ID card image must be 5 MB or smaller." }, origin);

    const service = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: registration, error: registrationError } = await service
      .from("student_registration_requests")
      .select("id, auth_user_id, status, id_card_path")
      .eq("auth_user_id", user.id)
      .maybeSingle();
    if (registrationError) return json(503, { error: "Registration status could not be verified." }, origin);
    if (!registration || registration.status !== "pending" || registration.id_card_path) {
      return json(403, { error: "This account is not eligible to upload an ID card." }, origin);
    }

    const ip = request.headers.get("cf-connecting-ip") ||
      (request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
    for (const subject of [`id-card-upload:user:${user.id}`, `id-card-upload:ip:${ip}`]) {
      const subjectHash = await sha256(subject);
      const { data: allowed, error } = await service.rpc("consume_login_attempt", { p_subject_hash: subjectHash });
      if (error) return json(503, { error: "Upload is temporarily unavailable." }, origin);
      if (allowed !== true) return json(429, { error: "Too many upload attempts. Try again later." }, origin);
    }

    const body = await readBoundedBody(request);
    const formRequest = new Request(request.url, {
      method: "POST",
      headers: { "content-type": request.headers.get("content-type") || "" },
      body,
    });
    const form = await formRequest.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return json(400, { error: "Select an ID card image to upload." }, origin);
    if (file.size < 1 || file.size > MAX_BYTES) return json(413, { error: "ID card image must be 5 MB or smaller." }, origin);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!signatureMatches(bytes, file.type)) return json(415, { error: "Upload a valid JPG, PNG, or WebP image." }, origin);

    const extension = file.type === "image/jpeg" ? "jpg" : file.type === "image/png" ? "png" : "webp";
    const path = `${user.id}/${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await service.storage.from(BUCKET).upload(path, bytes, {
      contentType: file.type,
      upsert: false,
    });
    if (uploadError) return json(500, { error: "Could not securely store the ID card image." }, origin);

    const { data: updatedRequest, error: updateError } = await service
      .from("student_registration_requests")
      .update({ id_card_path: path })
      .eq("id", registration.id)
      .eq("auth_user_id", user.id)
      .eq("status", "pending")
      .is("id_card_path", null)
      .select("id")
      .maybeSingle();
    if (updateError || !updatedRequest) {
      await service.storage.from(BUCKET).remove([path]);
      return json(409, { error: "Registration changed during upload. Refresh and try again." }, origin);
    }

    const { data: authRecord, error: authRecordError } = await service.auth.admin.getUserById(user.id);
    if (authRecordError || !authRecord.user) {
      await service.from("student_registration_requests").update({ id_card_path: null }).eq("id", registration.id).eq("id_card_path", path);
      await service.storage.from(BUCKET).remove([path]);
      return json(503, { error: "Could not associate the ID card with your account." }, origin);
    }
    const { error: metadataError } = await service.auth.admin.updateUserById(user.id, {
      user_metadata: { ...authRecord.user.user_metadata, id_card_path: path },
    });
    if (metadataError) {
      await service.from("student_registration_requests").update({ id_card_path: null }).eq("id", registration.id).eq("id_card_path", path);
      await service.storage.from(BUCKET).remove([path]);
      return json(503, { error: "Could not associate the ID card with your account." }, origin);
    }
    return json(200, { path }, origin);
  } catch (error) {
    if (error instanceof RangeError) return json(413, { error: "ID card image must be 5 MB or smaller." }, origin);
    return json(400, { error: "Unable to process the ID card upload." }, origin);
  }
});
