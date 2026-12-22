import { useI18n } from '@/lib/i18n';
import { ARTICLE_28_3_CLAUSES, clauseLabel } from '../../shared/article283';
import type { BreachData, DataCategoryInputSchema, PurposeInputSchema, RetentionInputSchema, TransferInputSchema } from '../../shared/gdpr';
import type { z } from 'zod';
import { ArrayRows, RemoveRowButton } from '@/components/fields';
import { CheckboxField, Field, NumberField, SelectField, TextField } from '@/components/fields';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { PartyDto } from '@/lib/types';

type PurposeInput = z.infer<typeof PurposeInputSchema>;
type DataCategoryInput = z.infer<typeof DataCategoryInputSchema>;
type TransferInput = z.infer<typeof TransferInputSchema>;
type RetentionInput = z.infer<typeof RetentionInputSchema>;
type ClientCount = NonNullable<BreachData['clientCounts']>[number];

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
    <Field label={t('field.purposes')}>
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

const ROW_CLASS = 'flex items-start gap-2 rounded-lg border border-border-brand bg-surface-soft p-3';

/** Shared list behaviour of the structured editors below. */
function rowActions<T>(rows: T[], onChange: (value: T[] | undefined) => void) {
  return {
    update: (index: number, patch: Partial<T>) => onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row))),
    remove: (index: number) => {
      const next = rows.filter((_, i) => i !== index);
      onChange(next.length > 0 ? next : undefined);
    },
  };
}

const GUARANTEES = ['adequacy', 'scc', 'bcr', 'dpf', 'derogation_49', 'none'] as const;

/** Transfers outside the EU with their safeguard (art. 30.1.e, 30.2.c, 44 to 49). */
export function TransfersEditor({
  value,
  onChange,
}: {
  value: TransferInput[] | undefined;
  onChange: (value: TransferInput[] | undefined) => void;
}) {
  const { t } = useI18n();
  const rows = value ?? [];
  const { update, remove } = rowActions(rows, onChange);
  return (
    <Field label={t('field.transfers')} hint={rows.length === 0 ? t('field.transfersNone') : undefined}>
      <ArrayRows onAdd={() => onChange([...rows, { country: '', recipient: '' }])} addLabel={t('field.transfer.add')}>
        {rows.map((row, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: position-based editor rows, never reordered
          <div key={index} className={ROW_CLASS}>
            <div className="grid flex-1 gap-3 sm:grid-cols-2">
              <TextField id={`transfer-country-${index}`} label={t('field.transfer.country')} required value={row.country} onChange={(v) => update(index, { country: v ?? '' })} />
              <TextField id={`transfer-recipient-${index}`} label={t('field.transfer.recipient')} required value={row.recipient} onChange={(v) => update(index, { recipient: v ?? '' })} />
              <SelectField
                id={`transfer-guarantee-${index}`}
                label={t('field.transfer.guarantee')}
                value={row.guarantee}
                onChange={(v) => update(index, { guarantee: v as TransferInput['guarantee'] })}
                options={GUARANTEES.map((item) => ({ value: item, label: t(`field.guarantee.${item}`) }))}
              />
              <TextField id={`transfer-reference-${index}`} label={t('field.transfer.reference')} value={row.guaranteeReference} onChange={(v) => update(index, { guaranteeReference: v })} />
            </div>
            <RemoveRowButton onClick={() => remove(index)} />
          </div>
        ))}
      </ArrayRows>
    </Field>
  );
}

/** Retention period per data category (art. 30.1.f). */
export function RetentionsEditor({
  value,
  onChange,
}: {
  value: RetentionInput[] | undefined;
  onChange: (value: RetentionInput[] | undefined) => void;
}) {
  const { t } = useI18n();
  const rows = value ?? [];
  const { update, remove } = rowActions(rows, onChange);
  return (
    <Field label={t('field.retentions')}>
      <ArrayRows onAdd={() => onChange([...rows, { category: '', activeDuration: '' }])} addLabel={t('field.retention.add')}>
        {rows.map((row, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: position-based editor rows, never reordered
          <div key={index} className={ROW_CLASS}>
            <div className="grid flex-1 gap-3 sm:grid-cols-2">
              <TextField id={`retention-category-${index}`} label={t('field.retention.category')} required value={row.category} onChange={(v) => update(index, { category: v ?? '' })} />
              <TextField id={`retention-active-${index}`} label={t('field.retention.active')} required placeholder={t('field.retention.activeExample')} value={row.activeDuration} onChange={(v) => update(index, { activeDuration: v ?? '' })} />
              <TextField id={`retention-start-${index}`} label={t('field.retention.start')} placeholder={t('field.retention.startExample')} value={row.startPoint} onChange={(v) => update(index, { startPoint: v })} />
              <TextField id={`retention-archive-${index}`} label={t('field.retention.archive')} value={row.archiveDuration} onChange={(v) => update(index, { archiveDuration: v })} />
              <div className="sm:col-span-2">
                <CheckboxField
                  id={`retention-unlimited-${index}`}
                  label={t('field.retention.unlimited')}
                  hint={row.unlimited ? t('field.retention.unlimitedHint') : undefined}
                  checked={row.unlimited}
                  onChange={(v) => update(index, { unlimited: v })}
                />
              </div>
            </div>
            <RemoveRowButton onClick={() => remove(index)} />
          </div>
        ))}
      </ArrayRows>
    </Field>
  );
}

/** Article 28(3) clause checklist; values outside the list stay visible and removable. */
export function ClausesField({
  value,
  onChange,
}: {
  value: string[] | undefined;
  onChange: (value: string[] | undefined) => void;
}) {
  const { t, lang } = useI18n();
  const selected = value ?? [];
  const known = ARTICLE_28_3_CLAUSES.map((clause) => clause.code as string);
  const others = selected.filter((code) => !known.includes(code));
  const toggle = (code: string, checked: boolean) => {
    const next = checked ? [...selected, code] : selected.filter((item) => item !== code);
    onChange(next.length > 0 ? next : undefined);
  };
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">
        {t('field.article283Clauses')} ({selected.length - others.length}/{known.length})
      </legend>
      <div className="grid gap-2 lg:grid-cols-2">
        {[...known, ...others].map((code) => (
          <CheckboxField key={code} id={`clause-${code}`} label={clauseLabel(code, lang)} checked={selected.includes(code)} onChange={(v) => toggle(code, v)} />
        ))}
      </div>
    </fieldset>
  );
}

/** Affected people and records per client, for the processor side of a breach (art. 33.2). */
export function ClientCountsEditor({
  value,
  clients,
  onChange,
}: {
  value: ClientCount[] | undefined;
  clients: PartyDto[];
  onChange: (value: ClientCount[] | undefined) => void;
}) {
  const { t } = useI18n();
  const rows = value ?? [];
  const { update, remove } = rowActions(rows, onChange);
  const available = clients.filter((client) => !rows.some((row) => row.clientId === client.id));
  return (
    <Field label={t('breach.field.clientCounts')} hint={clients.length === 0 ? t('breach.field.clientCountsEmpty') : undefined}>
      {rows.map((row, index) => (
        <div key={row.clientId} className={ROW_CLASS}>
          <div className="grid flex-1 gap-3 sm:grid-cols-3">
            <SelectField
              id={`client-count-${index}`}
              label={t('field.clientId')}
              value={row.clientId}
              allowEmpty={false}
              onChange={(v) => v && update(index, { clientId: v })}
              options={clients
                .filter((client) => client.id === row.clientId || available.includes(client))
                .map((client) => ({ value: client.id, label: client.name }))}
            />
            <NumberField id={`client-people-${index}`} label={t('breach.field.clientPeople')} value={row.people} onChange={(v) => update(index, { people: v ?? 0 })} min={0} />
            <NumberField id={`client-records-${index}`} label={t('breach.field.clientRecords')} value={row.records} onChange={(v) => update(index, { records: v ?? 0 })} min={0} />
          </div>
          <RemoveRowButton onClick={() => remove(index)} />
        </div>
      ))}
      {available[0] && (
        <ArrayRows onAdd={() => available[0] && onChange([...rows, { clientId: available[0].id, people: 0, records: 0 }])} addLabel={t('breach.field.clientAdd')}>
          {null}
        </ArrayRows>
      )}
    </Field>
  );
}
