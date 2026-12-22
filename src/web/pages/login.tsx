import { useState } from 'react';
import { BrandMark } from '@/components/BrandMark';
import { ErrorState, Loading, Notice } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, isApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useAsync } from '@/lib/use-async';

/** Team-mode login; local no-auth mode never renders this page. */
export function LoginPage({ onSuccess }: { onSuccess: () => void }) {
  const { t, lang, setLang } = useI18n();
  const { data: config, error: configError, loading } = useAsync(() => api.getAuthConfig(), []);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  // The server redirects here with a generic marker when single sign-on fails.
  const oidcFailed = new URLSearchParams(window.location.search).get('error') === 'oidc_failed';

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.login({ provider: 'ldap', username, password });
      setPassword('');
      onSuccess();
    } catch (cause) {
      setError(cause instanceof Error ? cause : new Error(String(cause)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app-backdrop flex min-h-screen items-center justify-center px-4 py-10">
      <main className="panel glass w-full max-w-md p-8" aria-labelledby="login-title">
        <div className="mb-6 flex items-center gap-3 text-brand-primary">
          <BrandMark className="size-10" />
          <div>
            <h1 id="login-title" className="text-2xl font-light tracking-[0.06em]">{t('app.shortName')}</h1>
            <p className="text-sm text-text-secondary">{t('auth.subtitle')}</p>
          </div>
        </div>
        <fieldset className="mb-6 flex justify-end gap-1">
          <legend className="sr-only">{t('lang.label')}</legend>
          {(['fr', 'en'] as const).map((code) => (
            <Button key={code} type="button" size="xs" variant={lang === code ? 'default' : 'ghost'} className="rounded-full" aria-pressed={lang === code} onClick={() => setLang(code)}>
              {t(`lang.${code}`)}
            </Button>
          ))}
        </fieldset>
        {loading && <Loading />}
        {configError && <ErrorState error={configError} />}
        {error && <ErrorState error={error} />}
        {!error && oidcFailed && <Notice tone="warning">{t('auth.oidcFailed')}</Notice>}
        {config && (
          <div className="flex flex-col gap-5">
            {config.providers.includes('ldap') && (
              <form className="flex flex-col gap-4" onSubmit={submit}>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="login-username">{t('auth.username')}</Label>
                  <Input id="login-username" name="username" autoComplete="username" required maxLength={256} value={username} onChange={(event) => setUsername(event.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="login-password">{t('auth.password')}</Label>
                  <Input id="login-password" name="password" type="password" autoComplete="current-password" required maxLength={1024} value={password} onChange={(event) => setPassword(event.target.value)} />
                </div>
                <Button type="submit" className="rounded-full" disabled={busy || !username || !password}>
                  {busy ? t('common.loading') : t('auth.submit')}
                </Button>
              </form>
            )}
            {config.oidcStartUrl && (
              <Button asChild className="rounded-full" variant="outline">
                <a href={config.oidcStartUrl}>{t('auth.oidc')}</a>
              </Button>
            )}
            {!config.providers.includes('ldap') && !config.oidcStartUrl && (
              <Notice tone="warning">{t('auth.noProvider')}</Notice>
            )}
            <p className="text-xs text-text-secondary">{t('common.notLegalAdvice')}</p>
          </div>
        )}
      </main>
    </div>
  );
}

/** Used by the app shell to distinguish an expired session from other errors. */
export function isAuthenticationError(error: unknown): boolean {
  return isApiError(error) && error.status === 401;
}
