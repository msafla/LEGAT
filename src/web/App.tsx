import { lazy, Suspense } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/layout';
import { ErrorState, Loading } from '@/components/states';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { AppProvider, useApp } from '@/lib/store';
import { isAuthenticationError, LoginPage } from '@/pages/login';

// Route-level code splitting: each page is its own chunk.
const AiDraftPage = lazy(() => import('@/pages/ai-draft').then((m) => ({ default: m.AiDraftPage })));
const AccountsPage = lazy(() => import('@/pages/accounts').then((m) => ({ default: m.AccountsPage })));
const BackupsPage = lazy(() => import('@/pages/backups').then((m) => ({ default: m.BackupsPage })));
const BreachEditPage = lazy(() => import('@/pages/breach-edit').then((m) => ({ default: m.BreachEditPage })));
const BreachesPage = lazy(() => import('@/pages/breaches').then((m) => ({ default: m.BreachesPage })));
const DashboardPage = lazy(() => import('@/pages/dashboard').then((m) => ({ default: m.DashboardPage })));
const DefinitionsPage = lazy(() => import('@/pages/definitions').then((m) => ({ default: m.DefinitionsPage })));
const KeysPage = lazy(() => import('@/pages/keys').then((m) => ({ default: m.KeysPage })));
const ObligationsPage = lazy(() => import('@/pages/obligations').then((m) => ({ default: m.ObligationsPage })));
const OnboardingPage = lazy(() => import('@/pages/onboarding').then((m) => ({ default: m.OnboardingPage })));
const OrganisationPage = lazy(() => import('@/pages/organisation').then((m) => ({ default: m.OrganisationPage })));
const RecordEditPage = lazy(() => import('@/pages/record-edit').then((m) => ({ default: m.RecordEditPage })));
const RecordsPage = lazy(() => import('@/pages/records').then((m) => ({ default: m.RecordsPage })));
const RetentionPage = lazy(() => import('@/pages/retention').then((m) => ({ default: m.RetentionPage })));
const SearchPage = lazy(() => import('@/pages/search').then((m) => ({ default: m.SearchPage })));

/**
 * Router choice: HashRouter. The server serves index.html for a fixed list of
 * top-level paths only (src/server/app.ts); hash routing keeps every deep link
 * (record / breach detail) working on refresh without any server change, and
 * works identically behind the Vite dev proxy and the packaged Docker image.
 */
function AppRoutes() {
  const { t } = useI18n();
  const { instance, loading, error, reload } = useApp();

  if (loading) {
    return (
      <div className="app-backdrop flex min-h-screen items-center justify-center">
        <Loading label={t('common.loading')} />
      </div>
    );
  }
  if (isAuthenticationError(error)) {
    return <LoginPage onSuccess={() => void reload()} />;
  }
  if (error) {
    return (
      <div className="app-backdrop flex min-h-screen items-center justify-center px-4">
        <div className="w-full max-w-lg">
          <ErrorState error={error} onRetry={() => void reload()} />
        </div>
      </div>
    );
  }
  if (instance && !instance.onboarded) {
    return (
      <Suspense fallback={<Loading />}>
        <OnboardingPage />
      </Suspense>
    );
  }

  return (
    <AppShell>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/organisation" element={<OrganisationPage />} />
          <Route path="/records/:kind" element={<RecordsPage />} />
          <Route path="/records/:kind/:id" element={<RecordEditPage />} />
          <Route path="/breaches" element={<BreachesPage />} />
          <Route path="/breaches/:id" element={<BreachEditPage />} />
          <Route path="/obligations" element={<ObligationsPage />} />
          <Route path="/definitions" element={<DefinitionsPage />} />
          <Route path="/accounts" element={<AccountsPage />} />
          <Route path="/keys" element={<KeysPage />} />
          <Route path="/backups" element={<BackupsPage />} />
          <Route path="/retention" element={<RetentionPage />} />
          <Route path="/ai" element={<AiDraftPage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AppShell>
  );
}

export function App() {
  return (
    <I18nProvider>
      <AppProvider>
        <HashRouter>
          <AppRoutes />
        </HashRouter>
      </AppProvider>
    </I18nProvider>
  );
}
