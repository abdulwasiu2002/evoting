# NACOS EVote onboarding/security patch (review only)

## Included
- `20261130170000_complete_student_onboarding.sql`
  - Adds administrator-verification columns used by the aspirant and approval RPCs.
  - Creates the registration-request table and its admin-only read policy.
  - Creates a private `student-id-cards` bucket and admin-only object-read policy.
  - Adds an Auth trigger that creates a registration request only when Auth user metadata includes `nacos_registration: true`.
  - Adds `get_my_registration_status()` with an explicit safe projection (does not return `password_hash`).
  - Adds service-role-only `resolve_student_login_email_internal(text)` for the student-login Edge Function.
  - Adds an admin-only `reject_student_registration(uuid,text)` RPC.
- `services/mockDb.ts`
  - Marks new student signups with `nacos_registration: true` so the Auth trigger creates the request.
  - Prevents the legacy-user queue path from directly changing a student's approval status.
- `supabase/functions/_shared/cors.ts`
  - Removes wildcard `*.vercel.app` origin acceptance.
- `supabase/functions/upload-student-id-card/index.ts`
  - Uses the exact configured staging origin in its CORS allowlist.

## Important corrections to the earlier review
- `get_election_voter_breakdown()` in `20261130160000_restrict_vote_and_results_access.sql` DOES contain `IF NOT public.is_admin()`; it is not missing that authorization check.
- The shared CORS helper does have a broad `.vercel.app` suffix allow rule; this patch removes it.
- The new registration form does not currently upload the ID card immediately. It creates the Auth user; the Auth trigger in this migration creates a pending registration request. The student confirms email, signs in, then uploads the card through the Edge Function.

## Preconditions
1. Apply the existing numbered baseline migrations in their approved order on a disposable staging project first.
2. Apply the dated migrations in chronological order, then this migration.
3. Ensure Edge Function secrets include `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and, on staging, the exact `STAGING_APP_ORIGIN`.
4. Keep the storage bucket private.
5. Do not run on production until staging tests pass and a production backup/rollback plan is approved.

## Staging tests still required
- New registration with valid metadata creates exactly one pending request.
- Signup with duplicate matric number is rejected without creating a second request.
- Legacy account claim does not create a new registration request.
- Unconfirmed users cannot upload ID cards.
- Confirmed pending user can upload one supported image; wrong file signatures and oversized files are rejected.
- Student cannot read another student's request or any ID-card object.
- Admin can list requests and create signed URLs for ID cards.
- Admin approval creates/links the `public.users` profile and sets both admin-verification fields.
- Admin rejection updates request state and reason.
- `get_my_registration_status()` returns only the caller's profile/request and never exposes `password_hash`.
- Matric-number login resolves through the service-role-only RPC; anon/authenticated clients cannot execute it.
- A random `*.vercel.app` origin is not allowed by CORS; configured production and staging origins are allowed.
- Existing vote, analytics, election management, password reset, aspirant registration and voting tests still pass.

## Known remaining design decision
Legacy account claiming currently links an existing student record but does not set the administrator-verification fields. That is intentional in this patch: claiming proves control of the legacy password and email, not that an administrator re-verified the student's identity. Decide whether legacy claims should require a separate admin review before aspirant registration, and test that workflow explicitly.

## Safety
This patch has not been applied to Supabase, GitHub, or Vercel. It is a review artifact only. It needs staging validation and likely one additional iteration after actual staging test results.
