export const PASSWORD_RECOVERY_SESSION_KEY = 'nacos_password_recovery_user_id';
export const PASSWORD_RECOVERY_ROUTE = '/reset-password';
export const PASSWORD_RESET_QUERY_KEY = 'nacos_password_reset';
export const INVALID_PASSWORD_RESET_LINK_MESSAGE = 'This password reset link is invalid or has expired. Request a new password reset link to continue.';
export const PASSWORD_RESET_SUCCESS_MESSAGE = 'Your password has been updated successfully. Redirecting to login...';

let capturedRecoveryUserId: string | null = null;
const recoverySessionListeners = new Set<(userId: string) => void>();

export function recordPasswordRecoverySession(userId: string): void {
  capturedRecoveryUserId = userId;
  recoverySessionListeners.forEach((listener) => listener(userId));
}

export function clearPasswordRecoverySession(): void {
  capturedRecoveryUserId = null;
}

export function subscribeToPasswordRecoverySession(listener: (userId: string) => void): () => void {
  recoverySessionListeners.add(listener);
  if (capturedRecoveryUserId) listener(capturedRecoveryUserId);
  return () => recoverySessionListeners.delete(listener);
}

interface RecoverySessionLike {
  access_token?: unknown;
  user?: { id?: unknown } | null;
}

export function getPasswordRecoveryRouteForEvent(
  event: string,
  session: RecoverySessionLike | null,
): string | null {
  return event === 'PASSWORD_RECOVERY' && typeof session?.user?.id === 'string'
    ? PASSWORD_RECOVERY_ROUTE
    : null;
}

export function isValidPasswordRecoverySession(
  session: RecoverySessionLike | null,
  expectedUserId: string | null,
  verifiedUserId: string | null,
): boolean {
  return Boolean(
    expectedUserId &&
    typeof session?.access_token === 'string' &&
    session.access_token &&
    session.user?.id === expectedUserId &&
    verifiedUserId === expectedUserId
  );
}

export function getPasswordRecoveryLinkError(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.searchParams.get(PASSWORD_RESET_QUERY_KEY) !== '1') return null;
    const fragmentParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
    const error = parsed.searchParams.get('error_code') ||
      parsed.searchParams.get('error') ||
      fragmentParams.get('error_code') ||
      fragmentParams.get('error') ||
      parsed.searchParams.get('error_description') ||
      fragmentParams.get('error_description');
    return error ? INVALID_PASSWORD_RESET_LINK_MESSAGE : null;
  } catch {
    return null;
  }
}

interface PasswordUpdateAuth {
  updateUser(attributes: { password: string }): Promise<{ error: { message?: string } | null }>;
}

export async function updatePasswordWithAuth(auth: PasswordUpdateAuth, password: string): Promise<void> {
  const { error } = await auth.updateUser({ password });
  if (error) throw new Error(`Unable to update password: ${error.message || 'Please try again.'}`);
}
