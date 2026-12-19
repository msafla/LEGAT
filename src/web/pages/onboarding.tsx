import { Building2, Check, Languages, Users } from 'lucide-react';
import { useState } from 'react';
import { BrandMark } from '@/components/BrandMark';
import { ErrorState } from '@/components/states';
import { asError } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { isApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useApp } from '@/lib/store';
import { cn } from '@/lib/utils';

/**
 * First-launch screen (SPEC §4.1): working mode (single / multiple
 * organisations), interface language, first organisation. Completes the
 * instance onboarding through PUT /api/v1/instance (If-Match on revision).
 */
export function OnboardingPage() {
  const { t, lang, setLang } = useI18n();
  const { instance, updateInstance, createOrganisation, reload } = useApp();
  const [mode, setMode] = useState<'single' | 'multiple'>('single');
  const [orgName, setOrgName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const submit = async () => {
    if (!instance) return;
    setBusy(true);
    setError(null);
    try {
      if (orgName.trim()) {
        await createOrganisation({
          name: orgName.trim(),
          roles: ['controller'],
          exportLanguage: lang,
          establishedInEu: true,
        });
      }
      await updateInstance({ mode, language: lang, onboarded: true });
      await reload();
    } catch (cause) {
      setError(asError(cause));
      setBusy(false);
    }
  };

  return (
    <div className="app-backdrop flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-2xl">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <BrandMark className="size-14 text-brand-primary" />
          <p className="text-2xl font-light tracking-[0.06em] text-brand-primary">{t('app.shortName')}</p>
          <p className="max-w-prose text-sm text-text-secondary">{t('app.tagline')}</p>
        </div>

        <div className="panel flex flex-col gap-6 p-6 md:p-8">
          <div>
            <h1 className="page-title">{t('onboarding.title')}</h1>
            <p className="mt-2 text-text-secondary">{t('onboarding.subtitle')}</p>
          </div>

          <fieldset>
            <legend className="mb-2 text-sm font-medium">{t('onboarding.language')}</legend>
            <div className="flex items-center gap-2">
              <Languages className="size-4 text-text-secondary" aria-hidden="true" />
              {(['fr', 'en'] as const).map((code) => (
                <Button
                  key={code}
                  type="button"
                  variant={lang === code ? 'default' : 'outline'}
                  className="rounded-full"
                  aria-pressed={lang === code}
                  onClick={() => setLang(code)}
                >
                  {lang === code && <Check className="size-4" aria-hidden="true" />}
                  {t(`lang.${code}`)}
                </Button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-sm font-medium">{t('onboarding.modeQuestion')}</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  { value: 'single', icon: Building2, label: t('onboarding.modeSingle'), desc: t('onboarding.modeSingleDesc') },
                  { value: 'multiple', icon: Users, label: t('onboarding.modeMultiple'), desc: t('onboarding.modeMultipleDesc') },
                ] as const
              ).map((option) => (
                <label
                  key={option.value}
                  className={cn(
                    'flex cursor-pointer flex-col gap-2 rounded-lg border p-4 transition-colors',
                    mode === option.value
                      ? 'border-brand-primary bg-surface-soft ring-2 ring-brand-primary/30'
                      : 'border-border-brand bg-surface hover:bg-surface-soft',
                  )}
                >
                  <input
                    type="radio"
                    name="mode"
                    value={option.value}
                    checked={mode === option.value}
                    onChange={() => setMode(option.value)}
                    className="sr-only"
                  />
                  <option.icon className={cn('size-6', mode === option.value ? 'text-brand-primary' : 'text-text-secondary')} aria-hidden="true" />
                  <span className="font-medium">{option.label}</span>
                  <span className="text-xs text-text-secondary">{option.desc}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="onboarding-org">{t('onboarding.orgName')}</Label>
            <Input
              id="onboarding-org"
              value={orgName}
              onChange={(event) => setOrgName(event.target.value)}
              placeholder={t('org.field.name')}
              autoComplete="organization"
            />
            <p className="text-xs text-text-secondary">{t('onboarding.orgNameHelp')}</p>
          </div>

          {error && <ErrorState error={isApiError(error) ? error : new Error(String(error))} />}

          <div className="flex justify-end">
            <Button type="button" size="lg" className="rounded-full" onClick={submit} disabled={busy}>
              {busy ? t('onboarding.creating') : t('onboarding.submit')}
            </Button>
          </div>
        </div>

        <p className="mt-6 text-center text-xs text-text-secondary">{t('common.notLegalAdvice')}</p>
      </div>
    </div>
  );
}
