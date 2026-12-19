import { useI18n } from '@/lib/i18n';
import type { DataCategoryInputSchema, PurposeInputSchema } from '../../shared/gdpr';
import type { z } from 'zod';
import { ArrayRows, RemoveRowButton } from '@/components/fields';
import { CheckboxField, Field, SelectField, TextField } from '@/components/fields';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type PurposeInput = z.infer<typeof PurposeInputSchema>;
type DataCategoryInput = z.infer<typeof DataCategoryInputSchema>;

const LEGAL_BASES = ['consent', 'contract', 'legal_obligation', 'vital_interests', 'public_task', 'legitimate_interest'] as const;

/** Purposes with per-purpose legal basis (SPEC §6 step 2-3, art. 30.1.b / art. 6). */
export function PurposesEditor({
  value,
  onChange,
}: {
  value: PurposeInput[] | undefined;
  onChange: (value: PurposeInput[] | undefined) => void;
}) {
  const { t } = useI18n();
  const rows = value ?? [];

  const update = (index: number, patch: Partial<PurposeInput>) => {
    const next = rows.map((row, i) => (i === index ? { ...row, ...patch } : row));
    onChange(next);
  };
  const remove = (index: number) => {
    const next = rows.filter((_, i) => i !== index);
    onChange(next.length > 0 ? next : undefined);
  };

  return (
    <Field label={t('field.purposes')} hint={t('field.onePerLine')}>
      <ArrayRows onAdd={() => onChange([...rows, { text: '' }])}>
        {rows.map((row, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: position-based editor rows, never reordered
          <div key={index} className="flex flex-col gap-2 rounded-lg border border-border-brand bg-surface-soft p-3">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Label htmlFor={`purpose-text-${index}`} className="text-xs">
                  {t('field.purpose.text')} *
                </Label>
                <Input
                  id={`purpose-text-${index}`}
                  value={row.text}
                  onChange={(event) => update(index, { text: event.target.value })}
                />
              </div>
              <RemoveRowButton onClick={() => remove(index)} />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <SelectField
                id={`purpose-basis-${index}`}
                label={t('field.purpose.legalBasis')}
                value={row.legalBasis}
                onChange={(v) => update(index, { legalBasis: v as PurposeInput['legalBasis'] })}
                options={LEGAL_BASES.map((basis) => ({ value: basis, label: t(`field.legalBasis.${basis}`) }))}
              />
              <CheckboxField
                id={`purpose-core-${index}`}
                label={t('field.purpose.coreActivity')}
                checked={row.coreActivity}
                onChange={(v) => update(index, { coreActivity: v })}
              />
            </div>
            {row.legalBasis === 'legitimate_interest' && (
              <TextField
                id={`purpose-interest-${index}`}
                label={t('field.purpose.legitimateInterest')}
                value={row.legitimateInterest}
                onChange={(v) => update(index, { legitimateInterest: v })}
              />
            )}
            {row.legalBasis === 'legal_obligation' && (
              <TextField
                id={`purpose-legaltext-${index}`}
                label={t('field.purpose.legalText')}
                value={row.legalText}
                onChange={(v) => update(index, { legalText: v })}
              />
            )}
          </div>
        ))}
      </ArrayRows>
    </Field>
  );
}

/** Data categories with art. 9 / art. 10 flags (SPEC §6 step 5). */
export function DataCategoriesEditor({
  value,
  onChange,
}: {
  value: DataCategoryInput[] | undefined;
  onChange: (value: DataCategoryInput[] | undefined) => void;
}) {
  const { t } = useI18n();
  const rows = value ?? [];

  const update = (index: number, patch: Partial<DataCategoryInput>) => {
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };
  const remove = (index: number) => {
    const next = rows.filter((_, i) => i !== index);
    onChange(next.length > 0 ? next : undefined);
  };

  return (
    <Field label={t('field.dataCategories')}>
      <ArrayRows onAdd={() => onChange([...rows, { name: '' }])}>
        {rows.map((row, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: position-based editor rows, never reordered
          <div key={index} className="flex flex-col gap-2 rounded-lg border border-border-brand bg-surface-soft p-3">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Label htmlFor={`dc-name-${index}`} className="text-xs">
                  {t('field.dataCategory.name')} *
                </Label>
                <Input
                  id={`dc-name-${index}`}
                  value={row.name}
                  onChange={(event) => update(index, { name: event.target.value })}
                />
              </div>
              <RemoveRowButton onClick={() => remove(index)} />
            </div>
            <div className="flex flex-wrap gap-4">
              <CheckboxField
                id={`dc-sensitive-${index}`}
                label={t('field.dataCategory.sensitive')}
                checked={row.sensitive}
                onChange={(v) => update(index, { sensitive: v })}
              />
              <CheckboxField
                id={`dc-infraction-${index}`}
                label={t('field.dataCategory.infraction')}
                checked={row.infraction}
                onChange={(v) => update(index, { infraction: v })}
              />
            </div>
            {row.sensitive && (
              <TextField
                id={`dc-92-${index}`}
                label={t('field.dataCategory.article92Condition')}
                value={row.article92Condition}
                onChange={(v) => update(index, { article92Condition: v })}
                required
              />
            )}
            {row.infraction && (
              <TextField
                id={`dc-infraction-basis-${index}`}
                label={t('field.dataCategory.infractionBasis')}
                value={row.infractionBasis}
                onChange={(v) => update(index, { infractionBasis: v })}
              />
            )}
          </div>
        ))}
      </ArrayRows>
    </Field>
  );
}
