import React from 'react';
import ReactDOM from 'react-dom/client';
import * as Sentry from '@sentry/react';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './context/AuthContext';
import { queryClient } from './utils/query-client';
import LoginPage from './pages/LoginPage';
import { useAuth } from './context/AuthContext';
import './index.css';

const sentryDsn = import.meta.env.VITE_SENTRY_DSN;
if (sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    sendDefaultPii: false,
    beforeSend(event) {
      event.request = undefined;
      event.user = undefined;
      if (event.message) {
        event.message = event.message
          .replace(/(\b(?:password|phone|mobile|token|authorization)\b\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^,\s]+)/gi, '$1[Filtered]')
          .replace(/\+?\d[\d\s().-]{7,}\d/g, '[Filtered]');
      }
      event.exception?.values?.forEach((exception) => {
        if (exception.value) {
          exception.value = exception.value
            .replace(/(\b(?:password|phone|mobile|token|authorization)\b\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^,\s]+)/gi, '$1[Filtered]')
            .replace(/\+?\d[\d\s().-]{7,}\d/g, '[Filtered]');
        }
      });
      event.extra = undefined;
      event.contexts = undefined;
      event.breadcrumbs = [];
      return event;
    }
  });
}

const App = React.lazy(() => import('./pages/App'));
const TripPage = React.lazy(() => import('./pages/TripPage'));

// Customers open /trip/<code> without signing in.
const tripCode = window.location.pathname.match(/^\/trip\/([^/]+)\/?$/)?.[1];

function Root() {
  const [mounted, setMounted] = React.useState(false);
  const { isAuthenticated } = useAuth();

  React.useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;
  if (tripCode) {
    return <React.Suspense fallback={null}><TripPage code={tripCode} /></React.Suspense>;
  }

  // Route based on authenticated user from context to avoid token-only loops
  return isAuthenticated
    ? <React.Suspense fallback={<div className="flex min-h-screen items-center justify-center">Loading CRM…</div>}><App /></React.Suspense>
    : <LoginPage />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <QueryClientProvider client={queryClient}>
          <Root />
        </QueryClientProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
