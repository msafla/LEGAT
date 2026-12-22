import { BookOpen, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { EmptyState, ErrorState, Loading, PageHeader } from '@/components/states';
import { api } from '@/lib/api';
import { foldText, formatDate } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { DefinitionDto } from '../../shared/gdpr';
import { useAsync } from '@/lib/use-async';
import { cn } from '@/lib/utils';

export function DefinitionsPage() {
  const { t, lang } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const termFilter = searchParams.get('term') ?? '';
  const [search, setSearch] = useState(termFilter);
  const [selectedId, setSelectedId] = useState<string | null>(termFilter || null);

  // A related term or a guidance link changes the URL while this page stays open.
  useEffect(() => {
    setSearch(termFilter);
    if (termFilter) setSelectedId(termFilter);
  }, [termFilter]);

  const { data, error, loading, reload } = useAsync(() => api.listDefinitions(lang), [lang]);

  const definitions = useMemo(() => {
    const items = data ?? [];
    const needle = foldText(search.trim());
    if (!needle) return items;
    return items.filter((item) =>
      foldText(`${item.term} ${item.simpleExplanation} ${item.legalDefinition} ${item.id}`).includes(needle),
    );
  }, [data, search]);

  const selected = definitions.find((item) => item.id === selectedId) ?? definitions[0] ?? null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('definitions.title')} description={t('definitions.subtitle')} />

      <div className="relative max-w-xl">
        <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-text-secondary" aria-hidden="true" />
        <input
          type="search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setSearchParams(event.target.value ? { term: event.target.value } : {}, { replace: true });
          }}
          placeholder={t('definitions.search')}
          aria-label={t('definitions.search')}
          className="border-input bg-surface focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-full border pr-3 pl-9 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
        />
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : definitions.length === 0 ? (
        <EmptyState title={t('definitions.empty')} icon={<BookOpen className="size-8" />} />
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[320px_1fr]">
          <nav aria-label={t('definitions.title')} className="panel max-h-[70vh] overflow-y-auto p-2">
            <ul className="flex flex-col gap-1">
              {definitions.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    aria-current={selected?.id === item.id ? 'true' : undefined}
                    className={cn(
                      'w-full rounded-md px-3 py-2 text-left text-sm transition-colors',
                      selected?.id === item.id
                        ? 'bg-brand-primary text-white'
                        : 'hover:bg-surface-soft',
                    )}
                  >
                    <span className="font-medium">{item.term}</span>
                    <span className={cn('block text-xs', selected?.id === item.id ? 'text-white/80' : 'text-text-secondary')}>
                      {t('common.art')} {item.article}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          {selected && <DefinitionDetail definition={selected} all={data ?? []} />}
        </div>
      )}
    </div>
  );
}

function DefinitionDetail({ definition, all }: { definition: DefinitionDto; all: DefinitionDto[] }) {
  const { t, lang } = useI18n();
  return (
    <article className="panel flex flex-col gap-4 p-6">
      <header>
        <h2 className="text-2xl font-light">{definition.term}</h2>
        <p className="mt-1 text-sm text-text-secondary">
          {t('definitions.article')} {definition.article} · {t('definitions.version')} {definition.version} · {t('definitions.consultedAt')} {formatDate(definition.consultedAt, lang)}
        </p>
      </header>

      <section className="rounded-lg border-l-4 border-brand-primary bg-surface-soft p-4">
        <h3 className="text-sm font-medium text-brand-primary">{t('definitions.legalDefinition')}</h3>
        <blockquote className="mt-2 border-l-2 border-border-brand pl-3 text-sm italic">« {definition.legalDefinition} »</blockquote>
        <p className="mt-2 text-xs">
          {t('definitions.source')} :{' '}
          <a href={definition.source} target="_blank" rel="noreferrer" className="text-brand-primary underline-offset-2 hover:underline">
            {definition.source}
          </a>
        </p>
      </section>

      <section>
        <h3 className="text-sm font-medium">{t('definitions.simple')}</h3>
        <p className="mt-1 max-w-prose text-sm">{definition.simpleExplanation}</p>
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <section className="rounded-md border border-emerald-300 bg-emerald-50 p-3">
          <h3 className="text-sm font-medium text-emerald-900">{t('definitions.example')}</h3>
          <p className="mt-1 text-sm text-emerald-900">{definition.example}</p>
        </section>
        <section className="rounded-md border border-red-300 bg-red-50 p-3">
          <h3 className="text-sm font-medium text-red-900">{t('definitions.counterexample')}</h3>
          <p className="mt-1 text-sm text-red-900">{definition.counterexample}</p>
        </section>
      </div>

      {definition.relatedTerms.length > 0 && (
        <section>
          <h3 className="text-sm font-medium">{t('definitions.related')}</h3>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {definition.relatedTerms.map((term) => (
              <a
                key={term}
                href={`#/definitions?term=${encodeURIComponent(term)}`}
                className="rounded-full border border-border-brand bg-surface-soft px-2.5 py-0.5 text-xs text-brand-primary underline-offset-2 hover:underline"
              >
                {all.find((item) => item.id === term)?.term ?? term}
              </a>
            ))}
          </div>
        </section>
      )}

      {definition.fields.length > 0 && (
        <section>
          <h3 className="text-sm font-medium">{t('definitions.fields')}</h3>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {definition.fields.map((field) => (
              <code key={field} className="rounded bg-surface-soft px-2 py-0.5 text-xs">
                {field}
              </code>
            ))}
          </div>
        </section>
      )}
    </article>
  );
}
