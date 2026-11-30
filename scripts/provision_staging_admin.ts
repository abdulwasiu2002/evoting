import { createClient, type AuthUser } from "@supabase/supabase-js";

const STAGING_SUPABASE_URL = "https://clumukbshiuumqrwivbj.supabase.co";
const ADMIN_EMAIL = "abdulwasiuabubakar9999@gmail.com";
const FULL_NAME = "NACOS STAGING ADMIN";
const MATRIC_REFERENCE = "STAGING-ADMIN-001";
const DEPARTMENT = "Administration";
const USERS_PER_PAGE = 1000;

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return String(error);
}

async function withStage<T>(stage: string, operation: () => PromiseLike<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw new Error(`${stage}: ${errorMessage(error)}`);
  }
}

function redactSecrets(message: string, secrets: string[]): string {
  let safeMessage = message;
  for (const secret of secrets) {
    if (secret) safeMessage = safeMessage.split(secret).join("[REDACTED]");
  }
  return safeMessage
    .replace(/\b(?:sb_(?:secret|publishable)_[A-Za-z0-9_-]+)\b/g, "[REDACTED KEY]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[REDACTED TOKEN]")
    .replace(/(Bearer\s+)[^\s,;]+/gi, "$1[REDACTED TOKEN]");
}

async function main(): Promise<void> {
  const serviceRoleJwt = process.env.STAGING_SUPABASE_SERVICE_ROLE_JWT;
  const password = process.env.STAGING_ADMIN_PASSWORD;
  if (!serviceRoleJwt || !password) {
    console.error("Required staging provisioning environment variables are missing.");
    process.exitCode = 1;
    return;
  }

  const secrets = [serviceRoleJwt, password];
  try {
    const staging = createClient(STAGING_SUPABASE_URL, serviceRoleJwt, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    let page = 1;
    while (true) {
      const { data, error } = await withStage("Staging admin user lookup failed", () =>
        staging.auth.admin.listUsers({ page, perPage: USERS_PER_PAGE }),
      );
      if (error !== null) throw new Error(`Staging admin user lookup failed: ${errorMessage(error)}`);

      const emailExists = (data.users as AuthUser[]).some(
        (user) => user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase(),
      );
      if (emailExists) throw new Error("The staging admin email already exists; no changes were made.");
      if (data.users.length < USERS_PER_PAGE) break;
      page += 1;
    }

    const { data: created, error: createError } = await withStage("Staging Auth user creation failed", () =>
      staging.auth.admin.createUser({
        email: ADMIN_EMAIL,
        password,
        email_confirm: true,
      }),
    );
    if (createError || !created.user) {
      throw new Error(`Staging Auth user creation failed: ${createError ? errorMessage(createError) : "No Auth user was returned."}`);
    }

    const authUserId = created.user.id;
    try {
      const { error: metadataError } = await withStage("Staging app metadata update failed", () =>
        staging.auth.admin.updateUserById(authUserId, {
          app_metadata: { role: "admin" },
        }),
      );
      if (metadataError) throw new Error(`Staging app metadata update failed: ${errorMessage(metadataError)}`);

      const { error: profileError } = await withStage("Staging profile insertion failed", () =>
        staging.from("users").insert({
          auth_user_id: authUserId,
          full_name: FULL_NAME,
          matric_no: MATRIC_REFERENCE,
          department: DEPARTMENT,
          email: ADMIN_EMAIL,
          role: "admin",
          status: "approved",
          password_hash: null,
        }),
      );
      if (profileError) throw new Error(`Staging profile insertion failed: ${errorMessage(profileError)}`);
    } catch (provisioningError) {
      try {
        const { error: rollbackError } = await withStage("Staging Auth-user rollback failed", () =>
          staging.auth.admin.deleteUser(authUserId),
        );
        if (rollbackError) {
          throw new Error(`Staging Auth-user rollback failed: ${errorMessage(rollbackError)}`);
        }
      } catch (rollbackError) {
        throw new Error(
          `${errorMessage(provisioningError)}; ${errorMessage(rollbackError)}`,
        );
      }
      throw provisioningError;
    }

    console.log("Staging administrator provisioned successfully.");
    console.log(`Auth user ID: ${authUserId}`);
  } catch (error) {
    console.error(redactSecrets(errorMessage(error), secrets));
    process.exitCode = 1;
  }
}

main().catch(() => {
  console.error("Staging admin provisioning failed.");
  process.exitCode = 1;
});
