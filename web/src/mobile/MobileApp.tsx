import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { AuthGateScreen } from '../components/auth/AuthGateScreen';
import { SessionExpiredModal } from '../components/auth/SessionExpiredModal';
import { ToastHost } from '../components/common/ToastHost';
import { AmbientCanvas } from '../components/layout/AmbientCanvas';
import { useAuthStore } from '../stores/authStore';
import { useChatStore } from '../stores/chatStore';
import { MobileWorkspacePage } from './MobileWorkspacePage';

// Lazy-load /admin so mobile foreground initial bundle never downloads admin forms
const AdminPage = lazy(() => import('../pages/AdminPage'));

type AppRoute = '/' | '/admin';

function readRoute(): AppRoute {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  return path === '/admin' ? '/admin' : '/';
}

export function MobileApp() {
  const authStatus = useAuthStore((s) => s.status);
  const initializeAuth = useAuthStore((s) => s.initialize);
  const refreshModels = useChatStore((s) => s.refreshModels);

  const [route, setRoute] = useState<AppRoute>(readRoute);

  useEffect(() => {
    void initializeAuth();
  }, [initializeAuth]);

  useEffect(() => {
    const onPopState = () => setRoute(readRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback(
    (next: AppRoute) => {
      if (next !== readRoute()) {
        window.history.pushState({}, '', next);
      }
      setRoute(next);
      if (next === '/') {
        void refreshModels();
      }
    },
    [refreshModels],
  );

  return (
    <>
      <AmbientCanvas />
      <ToastHost />

      {authStatus !== 'ready' ? (
        <AuthGateScreen />
      ) : route === '/admin' ? (
        <Suspense
          fallback={
            <main className="auth-gate-screen">
              <div className="auth-gate-card glass-l2" aria-busy="true">
                <div className="skeleton-shimmer" style={{ width: 150, height: 22, borderRadius: 999 }} />
                <div className="skeleton-shimmer" style={{ width: '80%', height: 14, borderRadius: 999 }} />
              </div>
            </main>
          }
        >
          <AdminPage onBackToWorkspace={() => navigate('/')} />
        </Suspense>
      ) : (
        <MobileWorkspacePage onNavigateAdmin={() => navigate('/admin')} />
      )}

      <SessionExpiredModal />
    </>
  );
}
