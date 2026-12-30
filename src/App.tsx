import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AdminAuthScreen } from './components/AdminAuthScreen.tsx';
import { AdminLayout } from './components/AdminLayout.tsx';
import { PublicCaptureFlow } from './components/PublicCaptureFlow.tsx';
import { apiFetch } from './lib/api.ts';

type RouteState =
  | { type: 'public_default' }
  | { type: 'public_product'; slug: string }
  | { type: 'admin' };

function parseLocation(pathname: string): RouteState {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/admin' || clean.startsWith('/admin/')) {
    return { type: 'admin' };
  }
  const matchProduct = clean.match(/^\/p\/([^/]+)$/);
  if (matchProduct) {
    return { type: 'public_product', slug: decodeURIComponent(matchProduct[1]) };
  }
  return { type: 'public_default' };
}

export default function App() {
  const [route, setRoute] = useState<RouteState>(() => parseLocation(window.location.pathname));

  const [authChecked, setAuthChecked] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [envManaged, setEnvManaged] = useState(false);
  const [adminUser, setAdminUser] = useState<{ id: string; name: string; email: string } | null>(null);

  const navigate = useCallback((path: string) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setRoute(parseLocation(path));
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(parseLocation(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (route.type !== 'admin') return;
    let active = true;
    const checkStatus = async () => {
      try {
        const status = await apiFetch<{ needsSetup: boolean; envManaged: boolean }>('/api/auth/status');
        if (!active) return;
        setNeedsSetup(status.needsSetup);
        setEnvManaged(status.envManaged);
      } catch {
        // ignore transient error
      } finally {
        if (active) setAuthChecked(true);
      }
    };
    checkStatus();
    return () => {
      active = false;
    };
  }, [route.type]);

  if (route.type === 'public_default') {
    return <PublicCaptureFlow onNavigateAdmin={() => navigate('/admin')} />;
  }

  if (route.type === 'public_product') {
    return <PublicCaptureFlow slug={route.slug} onNavigateAdmin={() => navigate('/admin')} />;
  }

  // Admin area
  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC]">
        <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
      </div>
    );
  }

  if (!adminUser) {
    return (
      <AdminAuthScreen
        needsSetup={needsSetup}
        envManaged={envManaged}
        onAuthenticated={(admin) => {
          setNeedsSetup(false);
          setAdminUser(admin);
        }}
        onBackToPublic={() => navigate('/')}
      />
    );
  }

  return (
    <AdminLayout
      admin={adminUser}
      onLogout={() => setAdminUser(null)}
      onOpenPublic={() => navigate('/')}
    />
  );
}
