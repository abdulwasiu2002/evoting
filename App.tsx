import React, { useState, useEffect, useCallback, Suspense } from 'react';
import { HashRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Landing } from './pages/Landing';
import { Register } from './pages/Register';
import { AspirantRegistration } from './pages/AspirantRegistration';
import { isApprovedStudentForAspirantRegistration } from './services/aspirantRegistration';
import { Login } from './pages/Login';
import { ResetPassword } from './pages/ResetPassword';
import { User, UserRole } from './types';
import { sessionService } from './services/sessionService';
import { db } from './services/mockDb';
import { isSupabaseConfigured, supabase } from './services/supabaseClient';
import {
  getPasswordRecoveryLinkError,
  INVALID_PASSWORD_RESET_LINK_MESSAGE,
  PASSWORD_RECOVERY_ROUTE,
  PASSWORD_RECOVERY_SESSION_KEY,
  PASSWORD_RESET_QUERY_KEY,
  subscribeToPasswordRecoverySession,
} from './services/passwordRecovery';

const StudentDashboard = React.lazy(() =>
  import('./pages/StudentDashboard').then((m) => ({ default: m.StudentDashboard }))
);
const AdminDashboard = React.lazy(() =>
  import('./pages/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);

const RouteLoader: React.FC = () => (
  <div className="min-h-[60vh] flex flex-col items-center justify-center p-8 text-slate-500">
    <div className="animate-spin rounded-full h-9 w-9 border-b-2 border-emerald-600 mb-3" />
    <p className="text-sm font-medium">Loading portal...</p>
  </div>
);

const AccountStatus: React.FC<{ user: User; onUserUpdated: (user: User) => void }> = ({ user, onUserUpdated }) => {
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadComplete, setUploadComplete] = useState(false);
  const rejected = user.status === 'rejected';
  const needsIdCard = user.status === 'pending' && !user.idCardUrl;
  const submitIdCard = async () => {
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      await db.uploadStudentIdCard(file);
      const updated = await db.getCurrentSessionUser();
      if (!updated) throw new Error('Upload completed, but the registration status could not be refreshed. Sign in again to check it.');
      onUserUpdated(updated);
      setUploadComplete(true);
      setFile(null);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'ID card upload failed.');
    } finally {
      setUploading(false);
    }
  };
  return (
    <section className="mx-auto my-12 max-w-xl rounded-xl border border-gray-200 bg-white p-8 text-center shadow-sm">
      <div className={`mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full ${rejected ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>
        {rejected ? '!' : '…'}
      </div>
      <h1 className="text-2xl font-bold text-gray-900">{rejected ? 'Registration needs attention' : 'Registration under review'}</h1>
      <p className="mt-3 text-gray-600">
        {rejected
          ? (user.rejectionReason || 'Your registration was rejected. Please contact the NACOS administrators for guidance.')
          : needsIdCard
            ? 'Confirm your email, then upload your student ID card below. Administrator review starts after the secure upload.'
            : 'Your account is awaiting NACOS administrator verification. You can sign in again to check its status.'}
      </p>
      {needsIdCard && (
        <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 p-4 text-left">
          <label htmlFor="student-id-card" className="block text-sm font-medium text-gray-800">Student ID card</label>
          <p className="mt-1 text-xs text-gray-600">JPG, PNG, or WebP, up to 5 MB. The image remains private and is visible to administrators for review.</p>
          <input id="student-id-card" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setFile(event.target.files?.[0] || null)} className="mt-3 block w-full text-sm" />
          {uploadError && <p role="alert" className="mt-2 text-sm text-red-700">{uploadError}</p>}
          {uploadComplete && <p className="mt-2 text-sm text-emerald-700">ID card uploaded securely.</p>}
          <button type="button" disabled={!file || uploading} onClick={submitIdCard} className="mt-3 rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {uploading ? 'Uploading…' : 'Upload ID card'}
          </button>
        </div>
      )}
      <dl className="mt-6 space-y-2 rounded-lg bg-gray-50 p-4 text-left text-sm">
        <div className="flex justify-between gap-4"><dt className="text-gray-500">Name</dt><dd className="font-medium text-gray-900">{user.fullName}</dd></div>
        <div className="flex justify-between gap-4"><dt className="text-gray-500">Matric number</dt><dd className="font-medium text-gray-900">{user.matricNo}</dd></div>
        <div className="flex justify-between gap-4"><dt className="text-gray-500">Status</dt><dd className="font-medium capitalize text-gray-900">{user.status}</dd></div>
      </dl>
    </section>
  );
};

const AppRoutes: React.FC<{
  user: User | null;
  authReady: boolean;
  recoverySessionUserId: string | null;
  recoveryLinkError: string | null;
  onLogin: (user: User) => void;
  onLogout: () => void;
}> = ({ user, authReady, recoverySessionUserId, recoveryLinkError, onLogin, onLogout }) => {
  const navigate = useNavigate();

  const handleUserLogout = () => {
    onLogout();
    navigate('/');
  };

  return (
    <Layout user={user} onLogout={handleUserLogout}>
      <Suspense fallback={<RouteLoader />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/register" element={<Register />} />
          <Route
            path="/register-aspirant"
            element={
              !authReady ? <RouteLoader /> : isApprovedStudentForAspirantRegistration(user)
                ? <AspirantRegistration user={user} />
                : user && user.role === UserRole.STUDENT
                  ? <Navigate to="/account-status" replace />
                  : <Navigate to="/login" replace />
            }
          />
          <Route path="/login" element={<Login onLogin={onLogin} />} />
          <Route path="/reset-password" element={<ResetPassword recoverySessionUserId={recoverySessionUserId} recoveryLinkError={recoveryLinkError} />} />

          <Route
            path="/account-status"
            element={
              !authReady ? <RouteLoader /> : user && user.role === UserRole.STUDENT && user.status !== 'approved'
                ? <AccountStatus user={user} onUserUpdated={onLogin} />
                : <Navigate to={user?.role === UserRole.ADMIN ? '/admin' : '/dashboard'} replace />
            }
          />

          <Route
            path="/dashboard"
            element={
              !authReady ? (
                <RouteLoader />
              ) : user && user.role === UserRole.STUDENT && user.status === 'approved' ? (
                <StudentDashboard user={user} />
              ) : user && user.role === UserRole.STUDENT ? (
                <Navigate to="/account-status" replace />
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />

          <Route
            path="/admin"
            element={
              !authReady ? (
                <RouteLoader />
              ) : user && user.role === UserRole.ADMIN ? (
                <AdminDashboard />
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Layout>
  );
};

function App() {
  const supabaseEnabled = isSupabaseConfigured();
  const [user, setUser] = useState<User | null>(() => (supabaseEnabled ? null : sessionService.getValidUser()));
  const [authReady, setAuthReady] = useState<boolean>(() => !supabaseEnabled);
  const [recoverySessionUserId, setRecoverySessionUserId] = useState<string | null>(() => {
    try { return sessionStorage.getItem(PASSWORD_RECOVERY_SESSION_KEY); } catch { return null; }
  });
  const [recoveryLinkError, setRecoveryLinkError] = useState<string | null>(null);

  const clearRecoverySessionMarker = () => {
    try { sessionStorage.removeItem(PASSWORD_RECOVERY_SESSION_KEY); } catch { /* storage may be unavailable */ }
    setRecoverySessionUserId(null);
  };

  const handleLogin = (newUser: User) => {
    clearRecoverySessionMarker();
    sessionService.saveSession(newUser);
    setUser(newUser);
    setAuthReady(true);
  };

  const handleLogout = useCallback(() => {
    sessionService.clearSession();
    setUser(null);
    db.logout().catch((e) => console.warn('Logout warning:', e));
  }, []);

  useEffect(() => {
    let mounted = true;

    const unsubscribeSession = sessionService.initSessionListener((updatedUser, reason) => {
      if (!mounted) return;
      setUser(updatedUser);

      if (!updatedUser) {
        if (supabaseEnabled) {
          db.logout().catch(() => {});
        }
        if (reason === 'expired') {
          window.location.hash = '/login';
        } else if (reason === 'logout') {
          window.location.hash = '/';
        }
      }
    });

    if (!supabaseEnabled) {
      setAuthReady(true);
      return () => {
        mounted = false;
        unsubscribeSession();
      };
    }

    let recoveryEventHandled = false;
    const unsubscribeRecovery = subscribeToPasswordRecoverySession((recoveryUserId) => {
      if (!mounted) return;
      recoveryEventHandled = true;
      setRecoveryLinkError(null);
      setRecoverySessionUserId(recoveryUserId);
      try { sessionStorage.setItem(PASSWORD_RECOVERY_SESSION_KEY, recoveryUserId); } catch { /* state still protects this app view */ }
      window.location.hash = PASSWORD_RECOVERY_ROUTE;
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((event) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT') {
        clearRecoverySessionMarker();
        sessionService.clearSession(false);
        setUser(null);
        return;
      }
      if (event === 'SIGNED_IN') {
        clearRecoverySessionMarker();
        return;
      }
      if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        if (event === 'USER_UPDATED' && (recoveryEventHandled || recoverySessionUserId)) return;
        db.getCurrentSessionUser()
          .then((verified) => {
            if (!mounted) return;
            if (verified) {
              sessionService.saveSession(verified);
              setUser(verified);
            }
          })
          .catch(() => {});
      }
    });

    const initialUrl = new URL(window.location.href);
    const isPasswordResetCallback = initialUrl.searchParams.get(PASSWORD_RESET_QUERY_KEY) === '1';
    const initialRecoveryError = getPasswordRecoveryLinkError(window.location.href);
    if (isPasswordResetCallback) {
      setRecoveryLinkError(initialRecoveryError);
      // Wait for Supabase initialization and its queued PASSWORD_RECOVERY event before changing routes.
      supabase.auth.getSession().catch(() => null).finally(() => {
        window.setTimeout(() => {
          if (!mounted || recoveryEventHandled) return;
          setRecoverySessionUserId(null);
          try { sessionStorage.removeItem(PASSWORD_RECOVERY_SESSION_KEY); } catch { /* storage may be unavailable */ }
          setRecoveryLinkError(initialRecoveryError || INVALID_PASSWORD_RESET_LINK_MESSAGE);
          window.location.hash = PASSWORD_RECOVERY_ROUTE;
        }, 250);
      });
    }

    // Revalidate real Supabase Auth session on mount so localStorage cannot spoof roles
    db.getCurrentSessionUser()
      .then((verifiedUser) => {
        if (!mounted) return;
        if (verifiedUser) {
          sessionService.saveSession(verifiedUser);
          setUser(verifiedUser);
        } else {
          sessionService.clearSession(false);
          setUser(null);
        }
        setAuthReady(true);
      })
      .catch(() => {
        if (!mounted) return;
        sessionService.clearSession(false);
        setUser(null);
        setAuthReady(true);
      });

    return () => {
      mounted = false;
      unsubscribeSession();
      unsubscribeRecovery();
      authListener.subscription.unsubscribe();
    };
  }, [supabaseEnabled]);

  return (
    <HashRouter>
      <AppRoutes
        user={user}
        authReady={authReady}
        recoverySessionUserId={recoverySessionUserId}
        recoveryLinkError={recoveryLinkError}
        onLogin={handleLogin}
        onLogout={handleLogout}
      />
    </HashRouter>
  );
}

export default App;
