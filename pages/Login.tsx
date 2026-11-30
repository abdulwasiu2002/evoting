import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../components/Button';
import { db } from '../services/mockDb';
import { User, UserRole } from '../types';
import { sessionService } from '../services/sessionService';

interface LoginProps {
  onLogin: (user: User) => void;
}

type AuthMode = 'login' | 'forgot' | 'claim';

export const Login: React.FC<LoginProps> = ({ onLogin }) => {
  const navigate = useNavigate();
  const [mode, setMode] = useState<AuthMode>('login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  // Login fields
  const [matricNo, setMatricNo] = useState('');
  const [password, setPassword] = useState('');

  // Forgot password field
  const [resetIdentifier, setResetIdentifier] = useState('');

  // Legacy account claim fields
  const [claimMatricNo, setClaimMatricNo] = useState('');
  const [claimLegacyPassword, setClaimLegacyPassword] = useState('');
  const [claimEmail, setClaimEmail] = useState('');
  const [claimNewPassword, setClaimNewPassword] = useState('');

  useEffect(() => {
    const existingUser = sessionService.getValidUser();
    if (existingUser) {
      if (existingUser.role === UserRole.ADMIN) {
        navigate('/admin', { replace: true });
      } else if (existingUser.role === UserRole.STUDENT) {
        navigate(existingUser.status === 'approved' ? '/dashboard' : '/account-status', { replace: true });
      }
    }
  }, [navigate]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setSuccessMsg(null);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      const user = await db.login(matricNo, password);
      onLogin(user);
      if (user.role === UserRole.ADMIN) {
        navigate('/admin');
      } else {
        navigate(user.status === 'approved' ? '/dashboard' : '/account-status');
      }
    } catch (err: any) {
      const msg = err.message || 'Login failed';
      setError(msg);
      if (msg.includes('LEGACY_ACCOUNT_UNLINKED')) {
        setClaimMatricNo(matricNo);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      const res = await db.requestPasswordReset(resetIdentifier);
      setSuccessMsg(res.message);
    } catch (err: any) {
      setError(err.message || 'Could not process password reset.');
    } finally {
      setLoading(false);
    }
  };

  const handleClaimSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      const res = await db.claimLegacyAccount(
        claimMatricNo,
        claimLegacyPassword,
        claimEmail,
        claimNewPassword
      );
      setSuccessMsg(res.message);
      setClaimLegacyPassword('');
      setClaimNewPassword('');
    } catch (err: any) {
      setError(err.message || 'Legacy account verification failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[80vh] flex-col justify-center py-8 sm:py-12 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div
          onClick={() => navigate('/')}
          className="flex justify-center items-center mb-4 text-sm text-gray-500 cursor-pointer hover:text-emerald-600 transition-colors"
        >
          <svg className="w-4 h-4 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          Back to Home
        </div>
        <h2 className="mt-1 sm:mt-2 text-center text-2xl sm:text-3xl font-extrabold text-gray-900">
          {mode === 'login' && 'Sign in to your account'}
          {mode === 'forgot' && 'Reset your password'}
          {mode === 'claim' && 'Claim Legacy NACOS Account'}
        </h2>
      </div>

      <div className="mt-6 sm:mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-6 sm:py-8 px-4 shadow sm:rounded-xl sm:px-10 rounded-lg border border-gray-100">
          {error && (
            <div className="bg-red-50 text-red-700 p-3 rounded-lg mb-4 text-xs sm:text-sm break-words border border-red-200">
              {error.replace('LEGACY_ACCOUNT_UNLINKED: ', '')}
              {error.includes('LEGACY_ACCOUNT_UNLINKED') && mode === 'login' && (
                <button
                  type="button"
                  onClick={() => switchMode('claim')}
                  className="block mt-2 text-xs font-bold text-emerald-700 underline hover:text-emerald-800"
                >
                  Open Claim Legacy Account Form →
                </button>
              )}
            </div>
          )}

          {successMsg && (
            <div className="bg-emerald-50 text-emerald-800 p-3 rounded-lg mb-4 text-xs sm:text-sm break-words border border-emerald-200">
              {successMsg}
            </div>
          )}

          {mode === 'login' && (
            <form className="space-y-5 sm:space-y-6" onSubmit={handleLoginSubmit}>
              <div>
                <label className="block text-xs sm:text-sm font-medium text-gray-700">
                  Matric Number or Email
                </label>
                <div className="mt-1">
                  <input
                    type="text"
                    required
                    placeholder="e.g. CS/2023/001 or email@example.com"
                    className="appearance-none block w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm placeholder-gray-400 text-sm focus:outline-none focus:ring-emerald-500 focus:border-emerald-500"
                    value={matricNo}
                    onChange={(e) => setMatricNo(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs sm:text-sm font-medium text-gray-700">Password</label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetIdentifier(matricNo);
                      switchMode('forgot');
                    }}
                    className="text-xs font-medium text-emerald-600 hover:text-emerald-700 hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="mt-1 relative rounded-md shadow-sm">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    className="appearance-none block w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm placeholder-gray-400 text-sm focus:outline-none focus:ring-emerald-500 focus:border-emerald-500 pr-10"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600 min-h-[44px] min-w-[44px] justify-center"
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    {showPassword ? (
                      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                      </svg>
                    ) : (
                      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              <div>
                <Button type="submit" className="w-full" isLoading={loading}>
                  Sign in
                </Button>
              </div>

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => switchMode('claim')}
                  className="text-xs text-slate-500 hover:text-emerald-700 underline"
                >
                  Existing member from earlier sessions? Link your email here
                </button>
              </div>
            </form>
          )}

          {mode === 'forgot' && (
            <form className="space-y-5" onSubmit={handleForgotSubmit}>
              <p className="text-xs text-gray-600">
                Enter your registered email address or matric number to receive a secure password reset link.
              </p>
              <div>
                <label className="block text-xs sm:text-sm font-medium text-gray-700">
                  Matric Number or Email
                </label>
                <input
                  type="text"
                  required
                  value={resetIdentifier}
                  onChange={(e) => setResetIdentifier(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-emerald-500 focus:border-emerald-500"
                />
              </div>
              <Button type="submit" className="w-full" isLoading={loading}>
                Send Reset Link
              </Button>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full text-center text-xs font-medium text-gray-600 hover:text-emerald-700"
              >
                ← Back to Sign In
              </button>
            </form>
          )}

          {mode === 'claim' && (
            <form className="space-y-4" onSubmit={handleClaimSubmit}>
              <p className="text-xs text-gray-600">
                Verify your prior matric number and legacy password to attach an email address and migrate to secure Supabase Auth.
              </p>
              <div>
                <label className="block text-xs font-medium text-gray-700">Matric Number</label>
                <input
                  type="text"
                  required
                  value={claimMatricNo}
                  onChange={(e) => setClaimMatricNo(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700">Previous Password</label>
                <input
                  type="password"
                  required
                  value={claimLegacyPassword}
                  onChange={(e) => setClaimLegacyPassword(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700">Email Address to Link</label>
                <input
                  type="email"
                  required
                  placeholder="student@example.com"
                  value={claimEmail}
                  onChange={(e) => setClaimEmail(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700">New Password (min 8 chars)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={claimNewPassword}
                  onChange={(e) => setClaimNewPassword(e.target.value)}
                  className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <Button type="submit" className="w-full" isLoading={loading}>
                Verify & Link Email
              </Button>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full text-center text-xs font-medium text-gray-600 hover:text-emerald-700"
              >
                ← Back to Sign In
              </button>
            </form>
          )}

          <div className="mt-6">
            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-gray-300" />
              </div>
              <div className="relative flex justify-center text-sm">
                <span className="px-2 bg-white text-gray-500">New student?</span>
              </div>
            </div>

            <div className="mt-6">
              <Button variant="outline" className="w-full" onClick={() => navigate('/register')}>
                Register for an account
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
