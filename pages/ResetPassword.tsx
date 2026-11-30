import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../components/Button';
import { db } from '../services/mockDb';
import { supabase } from '../services/supabaseClient';
import {
  INVALID_PASSWORD_RESET_LINK_MESSAGE,
  isValidPasswordRecoverySession,
  PASSWORD_RECOVERY_SESSION_KEY,
  PASSWORD_RESET_SUCCESS_MESSAGE,
} from '../services/passwordRecovery';

interface ResetPasswordProps {
  recoverySessionUserId: string | null;
  recoveryLinkError: string | null;
}

export const ResetPassword: React.FC<ResetPasswordProps> = ({ recoverySessionUserId, recoveryLinkError }) => {
  const navigate = useNavigate();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [sessionStatus, setSessionStatus] = useState<'checking' | 'valid' | 'invalid'>('checking');
  const [invalidLinkMessage, setInvalidLinkMessage] = useState<string | null>(recoveryLinkError);

  useEffect(() => {
    let mounted = true;
    setSessionStatus('checking');
    setInvalidLinkMessage(recoveryLinkError);

    const { data: authListener } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT' && mounted) {
        setSessionStatus('invalid');
        setInvalidLinkMessage(INVALID_PASSWORD_RESET_LINK_MESSAGE);
      }
    });

    const verifyRecoverySession = async () => {
      if (!recoverySessionUserId) {
        if (mounted) {
          setSessionStatus('invalid');
          setInvalidLinkMessage(recoveryLinkError || INVALID_PASSWORD_RESET_LINK_MESSAGE);
        }
        return;
      }

      try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError || !session) throw new Error('Recovery session is unavailable.');

        // getUser validates the token with Supabase Auth instead of trusting local session storage alone.
        const { data: { user }, error: userError } = await supabase.auth.getUser(session.access_token);
        if (userError || !isValidPasswordRecoverySession(session, recoverySessionUserId, user?.id || null)) {
          throw new Error('Recovery session is invalid or expired.');
        }
        if (mounted) setSessionStatus('valid');
      } catch {
        if (mounted) {
          setSessionStatus('invalid');
          setInvalidLinkMessage(recoveryLinkError || INVALID_PASSWORD_RESET_LINK_MESSAGE);
        }
      }
    };

    void verifyRecoverySession();
    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, [recoverySessionUserId, recoveryLinkError]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (sessionStatus !== 'valid') {
      setInvalidLinkMessage(INVALID_PASSWORD_RESET_LINK_MESSAGE);
      return;
    }
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      await db.completePasswordReset(newPassword);
      try {
        const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
        if (signOutError) console.warn('Could not fully close the completed recovery session.', signOutError);
      } catch (signOutError) {
        console.warn('Could not fully close the completed recovery session.', signOutError);
      }
      try { sessionStorage.removeItem(PASSWORD_RECOVERY_SESSION_KEY); } catch { /* session is already invalidated locally by signOut */ }
      setSuccess(PASSWORD_RESET_SUCCESS_MESSAGE);
      window.setTimeout(() => navigate('/login', { replace: true }), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update password. Your recovery link may have expired.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[75vh] flex-col justify-center py-8 sm:py-12 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <button
          type="button"
          onClick={() => navigate('/login')}
          className="flex justify-center items-center mb-4 mx-auto text-sm text-gray-500 hover:text-emerald-600 transition-colors"
        >
          <svg className="w-4 h-4 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          Back to Login
        </button>
        <h2 className="text-center text-2xl sm:text-3xl font-extrabold text-gray-900">Set New Password</h2>
        <p className="mt-2 text-center text-xs sm:text-sm text-gray-600">
          Enter a new strong password for your NACOS E-Voting account.
        </p>
      </div>

      <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-6 sm:py-8 px-4 shadow sm:rounded-xl sm:px-10 rounded-lg border border-gray-100">
          {sessionStatus === 'checking' && !success && (
            <p className="mb-4 text-sm text-gray-600" role="status">Verifying your password reset link...</p>
          )}
          {sessionStatus === 'invalid' && !success && (
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
              {invalidLinkMessage || INVALID_PASSWORD_RESET_LINK_MESSAGE}
            </div>
          )}
          {error && <div className="bg-red-50 text-red-700 p-3 rounded-lg mb-4 text-xs sm:text-sm" role="alert">{error}</div>}
          {success && <div className="bg-emerald-50 text-emerald-800 p-3 rounded-lg mb-4 text-xs sm:text-sm" role="status">{success}</div>}

          {!success && (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label htmlFor="new-password" className="block text-xs sm:text-sm font-medium text-gray-700">New Password</label>
                <input
                  id="new-password"
                  type="password"
                  required
                  minLength={8}
                  disabled={sessionStatus !== 'valid' || loading}
                  placeholder="Minimum 8 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm text-sm focus:outline-none focus:ring-emerald-500 focus:border-emerald-500 disabled:bg-gray-100"
                />
              </div>

              <div>
                <label htmlFor="confirm-password" className="block text-xs sm:text-sm font-medium text-gray-700">Confirm New Password</label>
                <input
                  id="confirm-password"
                  type="password"
                  required
                  minLength={8}
                  disabled={sessionStatus !== 'valid' || loading}
                  placeholder="Re-enter new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm text-sm focus:outline-none focus:ring-emerald-500 focus:border-emerald-500 disabled:bg-gray-100"
                />
              </div>

              <Button type="submit" className="w-full" isLoading={loading} disabled={sessionStatus !== 'valid' || loading}>
                Update Password
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
