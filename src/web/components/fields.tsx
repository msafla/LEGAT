import { AlertCircle, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { PartyDto } from '@/lib/types';
import { cn } from '@/lib/utils';

/* ------------------------------------------------------------------------- */
/* Wrapper                                                                   */
/* ------------------------------------------------------------------------- */

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
        {required && (
          <span className="ml-1 text-brand-primary" aria-hidden="true">
            *
          </span>
        )}
        {required && <span className="sr-only">({t('common.required')})</span>}
      </Label>
      {children}
      {hint && !error && <p className="text-xs text-text-secondary">{hint}</p>}
      {error && (
        <p role="alert" className="flex items-center gap-1 text-xs text-red-800">
          <AlertCircle className="size-3.5" aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Scalar inputs                                                             */
/* ------------------------------------------------------------------------- */

type TextFieldProps = {
  id?: string;
  label: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  hint?: string;
  required?: boolean;
  type?: 'text' | 'email' | 'number' | 'date';
  placeholder?: string;
  min?: number;
  max?: number;
};

export function TextField({ id, label, value, onChange, hint, required, type = 'text', placeholder, min, max }: TextFieldProps) {
  return (
    <Field label={label} htmlFor={id} hint={hint} required={required}>
      <Input
        id={id}
        type={type}
        value={value ?? ''}
        placeholder={placeholder}
        min={min}
        max={max}
        onChange={(event) => {
          const raw = event.target.value;
          if (type === 'number') {
            onChange(raw === '' ? undefined : raw);
          } else {
            onChange(raw === '' ? undefined : raw);
          }
        }}
      />
    </Field>
  );
}

export function NumberField({
  id,
  label,
  value,
  onChange,
  hint,
  min,
  max,
}: {
  id?: string;
  label: string;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  hint?: string;
  min?: number;
  max?: number;
}) {
  return (
    <Field label={label} htmlFor={id} hint={hint}>
      <Input
        id={id}
        type="number"
        className="tabular"
        value={value ?? ''}
        min={min}
        max={max}
        onChange={(event) => {
          const raw = event.target.value;
          onChange(raw === '' || Number.isNaN(Number(raw)) ? undefined : Number(raw));
        }}
      />
    </Field>
  );
}

export function TextAreaField({
  id,
  label,
  value,
  onChange,
  hint,
  rows = 3,
  required,
}: {
  id?: string;
  label: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  hint?: string;
  rows?: number;
  required?: boolean;
}) {
  return (
    <Field label={label} htmlFor={id} hint={hint} required={required}>
      <Textarea
        id={id}
        rows={rows}
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value === '' ? undefined : event.target.value)}
      />
    </Field>
  );
}

export function DateField({
  id,
  label,
  value,
  onChange,
  hint,
}: {
  id?: string;
  label: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  hint?: string;
}) {
  return (
    <Field label={label} htmlFor={id} hint={hint}>
      <Input
        id={id}
        type="date"
        className="tabular"
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value === '' ? undefined : event.target.value)}
      />
    </Field>
  );
}

/** ISO instant <-> datetime-local (UTC), matching the API IsoDateTime contract. */
export function DateTimeField({
  id,
  label,
  value,
  onChange,
  hint,
}: {
  id?: string;
  label: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  hint?: string;
}) {
  return (
    <Field label={label} htmlFor={id} hint={hint}>
      <Input
        id={id}
        type="datetime-local"
        className="tabular"
        value={toDateTimeLocalValue(value)}
        onChange={(event) => onChange(fromDateTimeLocalValue(event.target.value))}
      />
    </Field>
  );
}

export function SelectField({
  id,
  label,
  value,
  onChange,
  options,
  hint,
  allowEmpty = true,
  required,
}: {
  id?: string;
  label: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  options: Array<{ value: string; label: string }>;
  hint?: string;
  allowEmpty?: boolean;
  required?: boolean;
}) {
  const { t } = useI18n();
  return (
    <Field label={label} htmlFor={id} hint={hint} required={required}>
      <select
        id={id}
        className="border-input bg-surface focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-md border px-3 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value === '' ? undefined : event.target.value)}
      >
        {allowEmpty && <option value="">{t('common.selectPlaceholder')}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function CheckboxField({
  id,
  label,
  checked,
  onChange,
  hint,
}: {
  id?: string;
  label: string;
  checked: boolean | undefined;
  onChange: (checked: boolean) => void;
  hint?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="flex cursor-pointer items-center gap-2 text-sm font-medium">
        <input
          id={id}
          type="checkbox"
          className="size-4 rounded border-border-brand"
          checked={checked ?? false}
          onChange={(event) => onChange(event.target.checked)}
        />
        {label}
      </label>
      {hint && <p className="pl-6 text-xs text-text-secondary">{hint}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Collections                                                               */
/* ------------------------------------------------------------------------- */

/** String list edited one entry per line (SPEC §6: « une par ligne »). */
export function StringListField({
  id,
  label,
  value,
  onChange,
  hint,
  rows = 4,
}: {
  id?: string;
  label: string;
  value: string[] | undefined;
  onChange: (value: string[] | undefined) => void;
  hint?: string;
  rows?: number;
}) {
  const { t } = useI18n();
  return (
    <Field label={label} htmlFor={id} hint={hint ?? t('field.onePerLine')}>
      <Textarea
        id={id}
        rows={rows}
        value={(value ?? []).join('\n')}
        onChange={(event) => {
          const items = event.target.value
            .split('\n')
            .map((line) => line.trim())
            .filter((line) => line.length > 0);
          onChange(items.length > 0 ? items : undefined);
        }}
      />
    </Field>
  );
}

/**
 * Pragmatic JSON editor for complex nested arrays (SPEC allows JSON/textarea
 * editing for those). Validates parseability locally; the server remains the
 * strict zod validator.
 */
export function JsonField({
  id,
  label,
  value,
  onChange,
  hint,
  rows = 5,
}: {
  id?: string;
  label: string;
  value: unknown;
  onChange: (value: unknown) => void;
  hint?: string;
  rows?: number;
}) {
  const { t } = useI18n();
  const serialize = (v: unknown) => JSON.stringify(v ?? [], null, 2);
  const [text, setText] = useState(() => serialize(value));
  const [error, setError] = useState<string | null>(null);
  const lastEmitted = useRef<string>(serialize(value));

  // biome-ignore lint/correctness/useExhaustiveDependencies: serialize is a pure helper; value is the only input
  useEffect(() => {
    const incoming = serialize(value);
    if (incoming !== lastEmitted.current) {
      lastEmitted.current = incoming;
      setText(incoming);
      setError(null);
    }
  }, [value]);

  return (
    <Field label={label} htmlFor={id} hint={hint} error={error ?? undefined}>
      <Textarea
        id={id}
        rows={rows}
        spellCheck={false}
        className="font-mono text-xs"
        value={text}
        aria-invalid={error ? true : undefined}
        onChange={(event) => {
          const raw = event.target.value;
          setText(raw);
          try {
            const parsed: unknown = JSON.parse(raw);
            lastEmitted.current = serialize(parsed);
            setError(null);
            onChange(parsed);
          } catch {
            setError(t('common.invalidJson'));
          }
        }}
      />
    </Field>
  );
}

/** Checkbox list of parties, optionally filtered by party type. */
export function PartyMultiSelect({
  label,
  parties,
  selected,
  onChange,
  types,
  hint,
}: {
  label: string;
  parties: PartyDto[];
  selected: string[] | undefined;
  onChange: (ids: string[] | undefined) => void;
  types?: PartyDto['types'];
  hint?: string;
}) {
  const { t } = useI18n();
  const filtered = types ? parties.filter((party) => party.types.some((type) => types.includes(type))) : parties;
  const selectedIds = new Set(selected ?? []);
  return (
    <Field label={label} hint={hint}>
      {filtered.length === 0 ? (
        <p className="text-sm text-text-secondary">{t('parties.empty')}</p>
      ) : (
        <ul className="grid gap-1.5 sm:grid-cols-2">
          {filtered.map((party) => (
            <li key={party.id}>
              <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border-brand bg-surface px-3 py-2 text-sm hover:bg-surface-soft">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={selectedIds.has(party.id)}
                  onChange={(event) => {
                    const next = new Set(selectedIds);
                    if (event.target.checked) next.add(party.id);
                    else next.delete(party.id);
                    onChange(next.size > 0 ? [...next] : undefined);
                  }}
                />
                <span className="flex-1">{party.name}</span>
                <span className="text-xs text-text-secondary">
                  {party.types.map((type) => t(`parties.type.${type}` as const)).join(', ')}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </Field>
  );
}

/** Generic add/remove row wrapper used by structured array editors. */
export function ArrayRows({
  children,
  onAdd,
  addLabel,
}: {
  children: ReactNode;
  onAdd: () => void;
  addLabel?: string;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-3">
      {children}
      <div>
        <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={onAdd}>
          <Plus className="size-4" aria-hidden="true" />
          {addLabel ?? t('field.addRow')}
        </Button>
      </div>
    </div>
  );
}

export function RemoveRowButton({ onClick }: { onClick: () => void }) {
  const { t } = useI18n();
  return (
    <Button type="button" variant="ghost" size="icon-sm" onClick={onClick} aria-label={t('common.remove')}>
      <Trash2 className="size-4 text-red-700" aria-hidden="true" />
    </Button>
  );
}
