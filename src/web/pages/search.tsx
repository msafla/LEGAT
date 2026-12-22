import { Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, Loading, PageHeader } from '@/components/states';
import { asError } from '@/components/states';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useI18n, type MessageKey } from '@/lib/i18n';
import { useApp } from '@/lib/store';
import type { SearchResultItem } from '@/lib/types';

function resultLink(item: SearchResultItem): string {
  const id = String(item.id ?? '');
  switch (item.type) {
    case 'controller_record':
      return `/records/controller/${id}`;
    case 'processor_record':
      return `/records/processor/${id}`;
    case 'breach':
      return `/breaches/${id}`;
    case 'party':
      return '/organisation';
    case 'definition':
      return `/definitions?term=${encodeURIComponent(String(item.title ?? id))}`;
    default:
      return '/search';
  }
}

export function SearchPage() {
  const { t } = useI18n();
  const { currentOrg, instance, orgs } = useApp();
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [results, setResults] = useState<SearchResultItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const orgId = currentOrg?.id;
  const orgName = (id: string | undefined) => orgs.find((org) => org.id === id)?.name;

  const submit = async () => {
    const q = query.trim();
    if (!q) return;
    setLoading(true);
    setError(null);
    try {
      const page = await api.search(q, orgId);
      setResults(page.items);
      setSubmitted(q);
    } catch (cause) {
      setError(asError(cause));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('search.title')} description={t('search.hint')} />

      <form
        className="flex max-w-xl gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-text-secondary" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('search.placeholder')}
            aria-label={t('search.placeholder')}
            className="border-input bg-surface focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-full border pr-3 pl-9 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
          />
        </div>
        <Button type="submit" className="rounded-full" disabled={loading || !query.trim()}>
          {t('search.submit')}
        </Button>
      </form>

      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={submit} />}
      {results && !loading && (
        <section aria-label={t('search.title')} className="flex flex-col gap-3">
          <p className="text-sm text-text-secondary">
            {results.length} {t('search.results')} — « {submitted} »
          </p>
          {results.length === 0 ? (
            <EmptyState title={t('search.noResults')} />
          ) : (
            <ul className="panel flex flex-col divide-y divide-border-brand">
              {results.map((item) => (
                <li key={`${item.type}-${item.id}`}>
                  <Link
                    to={resultLink(item)}
                    className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-surface-soft"
                  >
                    <span className="rounded-full border border-border-brand bg-surface-soft px-2.5 py-0.5 text-xs font-medium text-brand-primary">
                      {t(`search.type.${item.type}` as MessageKey)}
                    </span>
                    <span className="font-medium">{String(item.title ?? item.label ?? item.name ?? item.id)}</span>
                    {instance?.mode === 'multiple' && orgName(item.orgId) && (
                      <span className="text-xs text-text-secondary">{orgName(item.orgId)}</span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
