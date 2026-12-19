import { ChevronDown, DatabaseBackup, FlaskConical, KeyRound, Languages, Search, Sparkles, Trash2, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useI18n } from '@/lib/i18n';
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
  const { instance, me, orgs, currentOrg, selectOrg } = useApp();
  const location = useLocation();
  const multiple = instance?.mode === 'multiple';

  const recordsActive = location.pathname.startsWith('/records');

  return (
    <div className="app-backdrop flex min-h-screen flex-col">
      <a href="#main-content" className="skip-link">
        {t('common.skipToContent')}
      </a>

      {DEMO && (
        <div role="status" className="bg-brand-deep px-4 py-2 text-center text-xs font-medium text-white">
          <FlaskConical className="mr-1.5 inline size-3.5 text-brand-accent" aria-hidden="true" />
          {t('demo.banner')}
        </div>
      )}

      <header className="glass sticky top-0 z-40">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <Link to="/" className="flex items-center gap-2 text-brand-primary" aria-label={t('app.name')}>
            <BrandMark className="size-8" />
            <span className="text-lg font-light tracking-[0.06em]">{t('app.shortName')}</span>
          </Link>

          <nav aria-label="Main" className="order-3 -mx-1 flex w-full items-center gap-1 overflow-x-auto px-1 pb-1 md:order-none md:w-auto md:flex-1 md:overflow-visible md:pb-0">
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
                <button type="button" className="nav-pill inline-flex items-center gap-1">
                  <ChevronDown className="size-3.5" aria-hidden="true" />
                  <span className="sr-only">{t('nav.openMenu')}</span>
                  ···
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
                <DropdownMenuItem asChild>
                  <Link to="/search">
                    <Search className="mr-2 size-4" aria-hidden="true" />
                    {t('nav.search')}
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </nav>

          <div className="ml-auto flex items-center gap-2">
            {multiple && orgs.length > 0 && (
              <label className="flex items-center gap-2 text-sm">
                <span className="sr-only">{t('org.selector.label')}</span>
                <select
                  aria-label={t('org.selector.label')}
                  className="border-input bg-surface h-9 max-w-44 rounded-full border px-3 text-sm shadow-xs"
                  value={currentOrg?.id ?? ''}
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

            <fieldset className="flex min-w-0 items-center rounded-full border border-border-brand bg-surface p-0.5">
              <legend className="sr-only">{t('lang.label')}</legend>
              <Languages className="mx-1.5 size-4 text-text-secondary" aria-hidden="true" />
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
