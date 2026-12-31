import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, StrictMode, Suspense, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Toaster } from 'sonner';
import './index.css';
import { ApiError, isStaff, useSignedIn } from '@/lib/api';
import { Login } from '@/pages/login';

const AdminPortal = lazy(() => import('@/app'));
const CompanyPortal = lazy(() => import('@/accounts/app'));
const client = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500) } },
});

function Root() {
  const signedIn = useSignedIn();
  useEffect(() => { if (!signedIn) client.clear(); }, [signedIn]); // the next person starts with nothing in memory
  return signedIn ? <Suspense fallback={null}>{isStaff() ? <AdminPortal /> : <CompanyPortal />}</Suspense> : <Login />;
}

createRoot(document.getElementById('app')!).render(
  <StrictMode><QueryClientProvider client={client}><Root /><Toaster position="bottom-right" /></QueryClientProvider></StrictMode>,
);
