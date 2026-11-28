import React, { useState, useEffect, useCallback, Suspense } from 'react';
import { HashRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Landing } from './pages/Landing';
import { Register } from './pages/Register';
import { RegisterAspirant } from './pages/RegisterAspirant';
import { Login } from './pages/Login';
import { ResetPassword } from './pages/ResetPassword';
import { User, UserRole } from './types';
import { sessionService } from './services/sessionService';
import { db } from './services/mockDb';
import { isSupabaseConfigured, supabase } from './services/supabaseClient';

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

const AppRoutes: React.FC<{
  user: User | null;
  authReady: boolean;
  onLogin: (user: User) => void;
  onLogout: () => void;
}> = ({ user, authReady, onLogin, onLogout }) => {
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
          <Route path="/register-aspirant" element={<RegisterAspirant />} />
          <Route path="/login" element={<Login onLogin={onLogin} />} />
          <Route path="/reset-password" element={<ResetPassword />} />

          <Route
            path="/dashboard"
            element={
              !authReady ? (
                <RouteLoader />
              ) : user && user.role === UserRole.STUDENT ? (
                <StudentDashboard user={user} />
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

  const handleLogin = (newUser: User) => {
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

    const { data: authListener } = supabase.auth.onAuthStateChange((event) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        window.location.hash = '/reset-password';
        return;
      }
      if (event === 'SIGNED_OUT') {
        sessionService.clearSession(false);
        setUser(null);
        return;
      }
      if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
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

    return () => {
      mounted = false;
      unsubscribeSession();
      authListener.subscription.unsubscribe();
    };
  }, [supabaseEnabled]);

  return (
    <HashRouter>
      <AppRoutes user={user} authReady={authReady} onLogin={handleLogin} onLogout={handleLogout} />
    </HashRouter>
  );
}

export default App;
