import { ChevronDown, CircleUserRound, DatabaseBackup, FlaskConical, KeyRound, Languages, LogOut, Search, Sparkles, Trash2, Users } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { api } from '@/lib/api';
import { useI18n, type MessageKey } from '@/lib/i18n';
import { isInstanceAdmin, useApp } from '@/lib/store';
import { cn } from '@/lib/utils';

const DEMO = import.meta.env.VITE_ASTREE_DEMO === '1';

/**
 * NavLink with the pill style; React Router sets aria-current="page" on the
 * active link, which .nav-pill[aria-current="page"] styles (styles.css).
 */
function Pill({ to, label, end }: { to: string; label: string; end?: boolean }) {
  return (
    <NavLink to={to} end={end} className="nav-pill">
      {label}
    </NavLink>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { t, lang, setLang } = useI18n();
  const { instance, me, orgs, currentOrg, selectOrg, reload } = useApp();
  const location = useLocation();
  const multiple = instance?.mode === 'multiple';

  const recordsActive = location.pathname.startsWith('/records');
  const moreActive = ['/accounts', '/keys', '/backups', '/retention', '/ai'].some((path) => location.pathname.startsWith(path));
  const session = me?.kind === 'session' ? me.user : null;

  // biome-ignore lint/correctness/useExhaustiveDependencies: each new screen starts at its top
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [location.pathname]);

  const signOut = async () => {
    try {
      await api.logout();
    } finally {
      // The next request answers 401 and shows the sign-in screen.
      await reload();
    }
  };

  return (
    <div className="app-backdrop flex min-h-screen flex-col">
      {/* A button, not an anchor: the router owns the URL hash. */}
      <button type="button" className="skip-link" onClick={() => document.getElementById('main-content')?.focus()}>
        {t('common.skipToContent')}
      </button>

      {DEMO && (
        <div role="status" className="bg-brand-deep px-4 py-2 text-center text-xs font-medium text-white">
          <FlaskConical className="mr-1.5 inline size-3.5 text-brand-accent" aria-hidden="true" />
          {t('demo.banner')}
        </div>
      )}

      <header className="glass sticky top-0 z-40">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
          <Link to="/" className="flex items-center gap-2 text-brand-primary" aria-label={t('app.name')}>
            <BrandMark className="size-8" />
            <span className="text-lg font-light tracking-[0.06em]">{t('app.shortName')}</span>
          </Link>

          <nav aria-label={t('nav.main')} className="order-3 -mx-1 flex w-full items-center gap-1 overflow-x-auto px-1 pb-1 md:order-none md:w-auto md:flex-1 md:overflow-visible md:pb-0">
            <Pill to="/" label={t('nav.dashboard')} end />
            <Pill to="/organisation" label={t('nav.organisation')} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="nav-pill inline-flex items-center gap-1" data-active={recordsActive}>
                  {t('nav.records')}
                  <ChevronDown className="size-3.5" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem asChild>
                  <Link to="/records/controller">{t('nav.records.controller')} (art. 30.1)</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/records/processor">{t('nav.records.processor')} (art. 30.2)</Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Pill to="/breaches" label={t('nav.breaches')} />
            <Pill to="/obligations" label={t('nav.obligations')} />
            <Pill to="/definitions" label={t('nav.definitions')} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="nav-pill inline-flex items-center gap-1" data-active={moreActive}>
                  {t('nav.more')}
                  <ChevronDown className="size-3.5" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {isInstanceAdmin(me) && (
                  <DropdownMenuItem asChild>
                    <Link to="/accounts">
                      <Users className="mr-2 size-4" aria-hidden="true" />
                      {t('nav.accounts')}
                    </Link>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem asChild>
                  <Link to="/keys">
                    <KeyRound className="mr-2 size-4" aria-hidden="true" />
                    {t('nav.keys')}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/backups">
                    <DatabaseBackup className="mr-2 size-4" aria-hidden="true" />
                    {t('nav.backups')}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/retention">
                    <Trash2 className="mr-2 size-4" aria-hidden="true" />
                    {t('nav.retention')}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/ai">
                    <Sparkles className="mr-2 size-4" aria-hidden="true" />
                    {t('nav.ai')}
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </nav>

          <div className="ml-auto flex min-w-0 max-w-full items-center gap-2">
            <Link to="/search" className="nav-pill inline-flex items-center" aria-label={t('nav.search')} title={t('nav.search')}>
              <Search className="size-4" aria-hidden="true" />
            </Link>
            {multiple && orgs.length > 0 && (
              <label className="flex min-w-0 items-center gap-2 text-sm">
                <span className="sr-only">{t('org.selector.label')}</span>
                <select
                  aria-label={t('org.selector.label')}
                  className="border-input bg-surface h-9 w-full max-w-52 min-w-0 rounded-full text-ellipsis md:max-w-44 border px-3 text-sm shadow-xs"
                  value={currentOrg?.id ?? ''}
                  title={currentOrg?.name}
                  onChange={(event) => selectOrg(event.target.value)}
                >
                  {orgs.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!multiple && currentOrg && (
              <span className="hidden max-w-40 truncate text-sm text-text-secondary md:inline" title={currentOrg.name}>
                {currentOrg.name}
              </span>
            )}

            <fieldset className="flex shrink-0 items-center rounded-full border border-border-brand bg-surface p-0.5">
              <legend className="sr-only">{t('lang.label')}</legend>
              <Languages className="mx-1.5 hidden size-4 text-text-secondary xl:block" aria-hidden="true" />
              {(['fr', 'en'] as const).map((code) => (
                <Button
                  key={code}
                  type="button"
                  size="xs"
                  variant={lang === code ? 'default' : 'ghost'}
                  className="rounded-full px-2"
                  aria-pressed={lang === code}
                  onClick={() => setLang(code)}
                >
                  {t(`lang.${code}`)}
                </Button>
              ))}
            </fieldset>

            {session && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="nav-pill inline-flex items-center" aria-label={`${t('nav.profile')} : ${session.displayName}`}>
                    <CircleUserRound className="size-5" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <div className="px-2 py-1.5 text-sm">
                    <p className="font-medium">{session.displayName}</p>
                    {session.email && <p className="truncate text-xs text-text-secondary">{session.email}</p>}
                    <ul className="mt-1 text-xs text-text-secondary">
                      {session.memberships.map((membership) => (
                        <li key={membership.orgId}>
                          {membership.orgName} · {t(`members.role.${membership.role}` as MessageKey)}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <DropdownMenuItem onSelect={() => void signOut()}>
                    <LogOut className="mr-2 size-4" aria-hidden="true" />
                    {t('nav.signOut')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-8">
        {children}
      </main>

      <footer className="border-t border-border-brand bg-surface">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-text-secondary">
          <p>{t('common.notLegalAdvice')}</p>
          <p className={cn('tabular')}>{t('app.name')} · {t('app.taglineShort')}</p>
        </div>
      </footer>
    </div>
  );
}
