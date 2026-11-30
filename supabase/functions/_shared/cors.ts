const PRODUCTION_ORIGIN = "https://nacos-2025-2026.online";

const EXACT_ALLOWED_ORIGINS = new Set([
  PRODUCTION_ORIGIN,
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

const PASSWORD_RESET_ORIGINS = new Set([
  PRODUCTION_ORIGIN,
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

export function allowedApplicationOrigin(origin: string | null, stagingOrigin: string | null = null): string {
  if (!origin) return PRODUCTION_ORIGIN;
  if (
    EXACT_ALLOWED_ORIGINS.has(origin) ||
    (origin === stagingOrigin && isConfiguredStagingOrigin(stagingOrigin))
  ) return origin;
  return PRODUCTION_ORIGIN;
}

function isConfiguredStagingOrigin(value: string | null): value is string {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" &&
      parsed.origin === value &&
      !parsed.username &&
      !parsed.password &&
      parsed.pathname === "/" &&
      !parsed.search &&
      !parsed.hash;
  } catch {
    return false;
  }
}

export function getPasswordResetRedirect(origin: string | null, stagingOrigin: string | null = null): string | null {
  const isExactStagingOrigin = isConfiguredStagingOrigin(stagingOrigin) && origin === stagingOrigin;
  if (!origin || (!PASSWORD_RESET_ORIGINS.has(origin) && !isExactStagingOrigin)) return null;
  return `${origin}/?nacos_password_reset=1`;
}
