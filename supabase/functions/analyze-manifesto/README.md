# Analyze manifesto Edge Function

The function keeps the Gemini credential server-side. It reads `GEMINI_API_KEY` with `Deno.env.get()` and is configured with JWT verification enabled. Do not add the Gemini key to Vite variables, `.env.local`, frontend code, or this repository.

## Local testing

1. Create `supabase/functions/.env.local` on your machine and add `GEMINI_API_KEY=<your-local-development-key>`. The existing `.gitignore` pattern `*.local` ignores this filename.
2. Start the local Supabase stack and serve the function with the local secret file:

   ```sh
   supabase start
   supabase functions serve analyze-manifesto --env-file supabase/functions/.env.local
   ```

3. Run the Vite app on an allowed localhost origin and sign in as an email-confirmed, approved student. The app calls the function through the existing Supabase client session.

The local database must have the rate-limit migration applied locally before the function can serve requests successfully. This migration is not applied by this change.

## Staging setup (for a later approved release)

After the local migration and function are reviewed, apply the migration to the staging database, then deploy only `analyze-manifesto` to the staging project with JWT verification enabled. In the staging Supabase Dashboard, open **Edge Functions → Secrets**, add `GEMINI_API_KEY`, and save the value there. Do not set this secret in Production or in any frontend build environment. Add the exact staging web-app origin to the function's `allowedOrigins` list before testing from that origin; no wildcard preview origins are accepted.
