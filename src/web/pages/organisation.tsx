import { Building2, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmptyState, ErrorState, Loading, Notice, PageHeader } from '@/components/states';
import { AuditPanel } from '@/components/audit-panel';
import { OrganisationImportPanel } from '@/components/register-import';
import { MembersPanel } from '@/components/members-panel';
import { asError } from '@/components/states';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CheckboxField, DateField, Field, NumberField, SelectField, TextAreaField, TextField } from '@/components/fields';
import { api, listAll, exportUrl, isApiError, RevisionConflictError } from '@/lib/api';
import { formatDate, formatDateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { canManageMembers, canReadMembers, useApp } from '@/lib/store';
import type { OrganisationDto, PartyDto } from '@/lib/types';
import type { OrganisationInput, PartyInput } from '../../shared/gdpr';
import { useAsync } from '@/lib/use-async';

/* ------------------------------------------------------------------------- */
/* Helpers                                                                   */
/* ------------------------------------------------------------------------- */

const text = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};

function orgToForm(org: OrganisationDto): OrganisationInput {
  return {
    name: org.name,
    siren: org.siren || undefined,
    address: org.address || undefined,
    country: org.country || undefined,
    sector: org.sector || undefined,
    publicBody: org.publicBody,
    establishedInEu: org.establishedInEu,
    targetsPeopleInEu: org.targetsPeopleInEu,
    workforceBand: org.workforceBand,
    roles: org.roles,
    exportLanguage: org.exportLanguage,
    dpo: org.dpo,
    representative: org.representative,
    breachContact: org.breachContact || undefined,
    retentionYears: org.retentionYears,
    timezone: org.timezone,
  };
}

function orgFormToPayload(form: OrganisationInput): OrganisationInput {
  return {
    name: text(form.name) ?? '',
    siren: text(form.siren),
    address: text(form.address),
    country: text(form.country),
    sector: text(form.sector),
    publicBody: form.publicBody,
    establishedInEu: form.establishedInEu,
    targetsPeopleInEu: form.targetsPeopleInEu,
    workforceBand: form.workforceBand,
    roles: form.roles && form.roles.length > 0 ? form.roles : ['controller'],
    exportLanguage: form.exportLanguage,
    dpo: form.dpo,
    representative: form.representative,
    breachContact: text(form.breachContact),
    retentionYears: form.retentionYears,
    timezone: text(form.timezone),
  };
}

/* ------------------------------------------------------------------------- */
/* Profile form                                                              */
/* ------------------------------------------------------------------------- */

function ProfileForm({ org, onSaved }: { org: OrganisationDto; onSaved: () => void }) {
  const { t } = useI18n();
  const [form, setForm] = useState<OrganisationInput>(() => orgToForm(org));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a background refresh keeps the edits not saved yet
  useEffect(() => setForm(orgToForm(org)), [org.id, org.revision]);

  const set = <K extends keyof OrganisationInput>(key: K, value: OrganisationInput[K]) =>
    setForm((previous) => ({ ...previous, [key]: value }));

  const setDpo = (key: string, value: unknown) =>
    setForm((previous) => ({ ...previous, dpo: { ...previous.dpo, [key]: value } }));
  const setRepresentative = (key: string, value: unknown) =>
    setForm((previous) => ({ ...previous, representative: { ...previous.representative, [key]: value } }));

  const save = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.updateOrganisation(org.id, orgFormToPayload(form), { revision: org.revision });
      setMessage(t('org.saved'));
      onSaved();
    } catch (cause) {
      setError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  const workforceOptions = (['lt10', '10_49', '50_249', '250_plus', 'unknown'] as const).map((value) => ({
    value,
    label: t(`org.workforce.${value}`),
  }));

  return (
    <div className="flex flex-col gap-6">
      {error && (
        <ErrorState
          error={error}
          onRetry={error instanceof RevisionConflictError ? onSaved : undefined}
        />
      )}
      {message && <Notice tone="success">{message}</Notice>}

      <section className="panel grid gap-4 p-5 sm:grid-cols-2">
        <h2 className="text-lg font-medium sm:col-span-2">{t('org.profile.tab')}</h2>
        <TextField id="org-name" label={t('org.field.name')} required value={form.name} onChange={(v) => set('name', v ?? '')} />
        <TextField id="org-siren" label={t('org.field.siren')} value={form.siren} onChange={(v) => set('siren', v)} hint={t('org.field.sirenHint')} />
        <TextAreaField id="org-address" label={t('org.field.address')} value={form.address} onChange={(v) => set('address', v)} rows={2} />
        <TextField id="org-country" label={t('org.field.country')} value={form.country} onChange={(v) => set('country', v)} />
        <TextField id="org-sector" label={t('org.field.sector')} value={form.sector} onChange={(v) => set('sector', v)} />
        <SelectField
          id="org-workforce"
          label={t('org.field.workforceBand')}
          value={form.workforceBand}
          onChange={(v) => set('workforceBand', v as OrganisationInput['workforceBand'])}
          options={workforceOptions}
        />
        <SelectField
          id="org-export-lang"
          label={t('org.field.exportLanguage')}
          value={form.exportLanguage}
          onChange={(v) => set('exportLanguage', v as OrganisationInput['exportLanguage'])}
          options={[
            { value: 'fr', label: t('lang.fr') },
            { value: 'en', label: t('lang.en') },
          ]}
          allowEmpty={false}
        />
        <NumberField
          id="org-retention"
          label={t('org.field.retentionYears')}
          value={form.retentionYears}
          onChange={(v) => set('retentionYears', v)}
          min={1}
          max={50}
        />
        <TextField id="org-timezone" label={t('org.field.timezone')} value={form.timezone} onChange={(v) => set('timezone', v)} hint="Europe/Paris" />
        <div className="flex flex-col gap-3 sm:col-span-2">
          <CheckboxField id="org-public" label={t('org.field.publicBody')} checked={form.publicBody} onChange={(v) => set('publicBody', v)} />
          <CheckboxField id="org-eu" label={t('org.field.establishedInEu')} checked={form.establishedInEu} onChange={(v) => set('establishedInEu', v)} />
          <CheckboxField id="org-targets" label={t('org.field.targetsPeopleInEu')} checked={form.targetsPeopleInEu} onChange={(v) => set('targetsPeopleInEu', v)} />
        </div>
        <Field label={t('org.field.roles')} className="sm:col-span-2">
          <div className="flex flex-wrap gap-4">
            {(['controller', 'processor'] as const).map((role) => (
              <CheckboxField
                key={role}
                id={`org-role-${role}`}
                label={t(`org.roles.${role}`)}
                checked={form.roles?.includes(role)}
                onChange={(checked) => {
                  const current = new Set(form.roles ?? ['controller']);
                  if (checked) current.add(role);
                  else current.delete(role);
                  set('roles', current.size > 0 ? ([...current] as OrganisationInput['roles']) : ['controller']);
                }}
              />
            ))}
          </div>
        </Field>
        <TextField id="org-breach-contact" label={t('org.field.breachContact')} value={form.breachContact} onChange={(v) => set('breachContact', v)} />
      </section>

      <section className="panel grid gap-4 p-5 sm:grid-cols-2">
        <h2 className="text-lg font-medium sm:col-span-2">{t('org.field.dpo')}</h2>
        <div className="flex flex-col gap-3 sm:col-span-2 sm:flex-row sm:gap-6">
          <CheckboxField id="dpo-designated" label={t('org.field.dpo.designated')} checked={form.dpo?.designated} onChange={(v) => setDpo('designated', v)} />
          <CheckboxField id="dpo-mandatory" label={t('org.field.dpo.mandatory')} checked={form.dpo?.mandatory} onChange={(v) => setDpo('mandatory', v)} />
          <CheckboxField id="dpo-internal" label={t('org.field.dpo.internal')} checked={form.dpo?.internal} onChange={(v) => setDpo('internal', v)} />
          <CheckboxField id="dpo-published" label={t('org.field.dpo.coordinatesPublished')} checked={form.dpo?.coordinatesPublished} onChange={(v) => setDpo('coordinatesPublished', v)} />
        </div>
        <TextField id="dpo-name" label={t('org.field.dpo.name')} value={form.dpo?.name} onChange={(v) => setDpo('name', v)} />
        <TextField id="dpo-contact" label={t('org.field.dpo.contact')} value={form.dpo?.contact} onChange={(v) => setDpo('contact', v)} />
        <DateField id="dpo-designation" label={t('org.field.dpo.designationDate')} value={form.dpo?.designationDate} onChange={(v) => setDpo('designationDate', v)} />
        <DateField id="dpo-cnil-date" label={t('org.field.dpo.cnilDeclarationDate')} value={form.dpo?.cnilDeclarationDate} onChange={(v) => setDpo('cnilDeclarationDate', v)} />
        <TextField id="dpo-cnil-number" label={t('org.field.dpo.cnilDesignationNumber')} value={form.dpo?.cnilDesignationNumber} onChange={(v) => setDpo('cnilDesignationNumber', v)} />
      </section>

      <section className="panel grid gap-4 p-5 sm:grid-cols-2">
        <h2 className="text-lg font-medium sm:col-span-2">{t('org.field.representative')}</h2>
        <TextField id="rep-name" label={t('org.field.representative.name')} value={form.representative?.name} onChange={(v) => setRepresentative('name', v)} />
        <TextField id="rep-contact" label={t('org.field.representative.contact')} value={form.representative?.contact} onChange={(v) => setRepresentative('contact', v)} />
        <DateField id="rep-date" label={t('org.field.representative.mandateDate')} value={form.representative?.mandateDate} onChange={(v) => setRepresentative('mandateDate', v)} />
      </section>

      <aside className="rounded-lg border border-brand-primary/30 bg-surface-soft p-4 text-sm">
        <h2 className="font-medium text-brand-primary">{t('org.art305.title')}</h2>
        <p className="mt-1 max-w-prose text-text-secondary">{t('org.art305.body')}</p>
      </aside>

      <div className="flex justify-end">
        <Button type="button" className="rounded-full" onClick={save} disabled={busy || !text(form.name)}>
          {busy ? t('common.saving') : t('common.save')}
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Parties                                                                   */
/* ------------------------------------------------------------------------- */

const PARTY_TYPES = ['processor', 'subprocessor', 'client', 'recipient', 'joint_controller'] as const;

const emptyParty: PartyInput = { name: '', types: ['processor'] };

function partyToForm(party: PartyDto): PartyInput {
  return {
    name: party.name,
    country: party.country || undefined,
    contact: party.contact || undefined,
    dataProtectionContact: party.dataProtectionContact || undefined,
    types: party.types,
    contractReference: party.contractReference || undefined,
    contractDate: party.contractDate,
    agreementReference: party.agreementReference || undefined,
    agreementDate: party.agreementDate,
    alertHours: party.alertHours ?? undefined,
    language: party.language,
  };
}

function PartyDialog({
  orgId,
  party,
  open,
  onOpenChange,
  onSaved,
}: {
  orgId: string;
  party: PartyDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const [form, setForm] = useState<PartyInput>(party ? partyToForm(party) : emptyParty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (open) {
      setForm(party ? partyToForm(party) : emptyParty);
      setError(null);
    }
  }, [open, party]);

  const set = <K extends keyof PartyInput>(key: K, value: PartyInput[K]) =>
    setForm((previous) => ({ ...previous, [key]: value }));

  const save = async () => {
    setBusy(true);
    setError(null);
    const payload: PartyInput = {
      name: text(form.name) ?? '',
      country: text(form.country),
      contact: text(form.contact),
      dataProtectionContact: text(form.dataProtectionContact),
      types: form.types.length > 0 ? form.types : ['processor'],
      contractReference: text(form.contractReference),
      contractDate: form.contractDate,
      agreementReference: text(form.agreementReference),
      agreementDate: form.agreementDate,
      alertHours: form.alertHours ?? null,
      language: form.language,
    };
    try {
      if (party) {
        await api.updateParty(orgId, party.id, payload, { revision: party.revision });
      } else {
        await api.createParty(orgId, payload);
      }
      onOpenChange(false);
      onSaved();
    } catch (cause) {
      setError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{party ? t('parties.edit') : t('parties.create')}</DialogTitle>
          <DialogDescription>{t('parties.subtitle')}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id="party-name" label={t('parties.field.name')} required value={form.name} onChange={(v) => set('name', v ?? '')} />
          <TextField id="party-country" label={t('parties.field.country')} value={form.country} onChange={(v) => set('country', v)} />
          <Field label={t('parties.field.types')} className="sm:col-span-2">
            <div className="flex flex-wrap gap-3">
              {PARTY_TYPES.map((type) => (
                <CheckboxField
                  key={type}
                  id={`party-type-${type}`}
                  label={t(`parties.type.${type}`)}
                  checked={form.types.includes(type)}
                  onChange={(checked) => {
                    const next = new Set(form.types);
                    if (checked) next.add(type);
                    else next.delete(type);
                    set('types', [...next] as PartyInput['types']);
                  }}
                />
              ))}
            </div>
          </Field>
          <TextField id="party-contact" label={t('parties.field.contact')} value={form.contact} onChange={(v) => set('contact', v)} />
          <TextField id="party-dpo" label={t('parties.field.dataProtectionContact')} value={form.dataProtectionContact} onChange={(v) => set('dataProtectionContact', v)} />
          <TextField id="party-contract-ref" label={t('parties.field.contractReference')} value={form.contractReference} onChange={(v) => set('contractReference', v)} />
          <DateField id="party-contract-date" label={t('parties.field.contractDate')} value={form.contractDate} onChange={(v) => set('contractDate', v)} />
          <TextField id="party-agreement-ref" label={t('parties.field.agreementReference')} value={form.agreementReference} onChange={(v) => set('agreementReference', v)} />
          <DateField id="party-agreement-date" label={t('parties.field.agreementDate')} value={form.agreementDate} onChange={(v) => set('agreementDate', v)} />
          <NumberField id="party-alert-hours" label={t('parties.field.alertHours')} value={form.alertHours ?? undefined} onChange={(v) => set('alertHours', v ?? null)} min={0} max={720} />
          <SelectField
            id="party-language"
            label={t('parties.field.language')}
            value={form.language}
            onChange={(v) => set('language', v as PartyInput['language'])}
            options={[
              { value: 'fr', label: t('lang.fr') },
              { value: 'en', label: t('lang.en') },
            ]}
          />
        </div>
        {error && <ErrorState error={error} />}
        <DialogFooter>
          <Button type="button" variant="outline" className="rounded-full" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button type="button" className="rounded-full" onClick={save} disabled={busy || !text(form.name) || form.types.length === 0}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PartiesPanel({ orgId }: { orgId: string }) {
  const { t, lang } = useI18n();
  const { data, error, loading, reload } = useAsync(() => listAll((query) => api.listParties(orgId, query)), [orgId]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<PartyDto | null>(null);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const parties = data ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Button
          type="button"
          className="rounded-full"
          onClick={() => {
            setEditing(null);
            setDialogOpen(true);
          }}
        >
          <Plus className="size-4" aria-hidden="true" />
          {t('parties.create')}
        </Button>
      </div>
      {parties.length === 0 ? (
        <EmptyState title={t('parties.empty')} icon={<Users className="size-8" />} />
      ) : (
        <div className="panel table-scroll">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-brand text-left text-text-secondary">
                <th className="px-4 py-3 font-medium">{t('parties.field.name')}</th>
                <th className="px-4 py-3 font-medium">{t('parties.field.types')}</th>
                <th className="px-4 py-3 font-medium">{t('parties.field.country')}</th>
                <th className="px-4 py-3 font-medium">{t('parties.field.contractReference')}</th>
                <th className="px-4 py-3 font-medium">{t('parties.field.alertHours')}</th>
                <th className="px-4 py-3 font-medium">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {parties.map((party) => (
                <tr key={party.id} className="border-b border-border-brand last:border-0 hover:bg-surface-soft">
                  <td className="px-4 py-3 font-medium">{party.name}</td>
                  <td className="px-4 py-3">
                    <span className="flex flex-wrap gap-1">
                      {party.types.map((type) => (
                        <span key={type} className="rounded-full border border-border-brand bg-surface-soft px-2 py-0.5 text-xs">
                          {t(`parties.type.${type}`)}
                        </span>
                      ))}
                    </span>
                  </td>
                  <td className="px-4 py-3">{party.country || '—'}</td>
                  <td className="px-4 py-3">
                    {party.contractReference ? (
                      <span>
                        {party.contractReference}
                        {party.contractDate && <span className="block text-xs text-text-secondary">{formatDate(party.contractDate, lang)}</span>}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="tabular px-4 py-3">{party.alertHours != null ? `${party.alertHours} h` : '—'}</td>
                  <td className="px-4 py-3">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="rounded-full"
                      onClick={() => {
                        setEditing(party);
                        setDialogOpen(true);
                      }}
                    >
                      <Pencil className="size-4" aria-hidden="true" />
                      {t('common.edit')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <span className="table-scroll-hint px-4 pb-2" aria-hidden="true">
            ← →
          </span>
        </div>
      )}
      <PartyDialog orgId={orgId} party={editing} open={dialogOpen} onOpenChange={setDialogOpen} onSaved={reload} />
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Danger zone (SPEC §4.3): export then delete, interface only               */
/* ------------------------------------------------------------------------- */

function DangerZone({ org }: { org: OrganisationDto }) {
  const { t } = useI18n();
  const { reload } = useApp();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [exportConfirmed, setExportConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.deleteOrganisation(org.id, {
        confirmationName: name,
        exportConfirmed: true,
        doubleConfirmation: 'DELETE',
      });
      await reload();
      navigate('/');
    } catch (cause) {
      setError(asError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel flex flex-col gap-3 border-red-300 p-5" aria-label={t('org.danger.title')}>
      <h2 className="flex items-center gap-2 font-medium text-red-900">
        <Trash2 className="size-5" aria-hidden="true" />
        {t('org.danger.title')}
      </h2>
      <p className="max-w-prose text-sm text-text-secondary">{t('org.danger.description')}</p>
      <div>
        <a
          href={exportUrl(`/orgs/${org.id}/exports/organisation`)}
          className="inline-flex items-center gap-1 text-sm font-medium text-brand-primary underline-offset-2 hover:underline"
        >
          {t('org.danger.exportFirst')}
        </a>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          id="danger-name"
          label={t('org.danger.confirmName')}
          value={name}
          onChange={(v) => setName(v ?? '')}
        />
        <div className="flex items-end">
          <CheckboxField
            id="danger-export"
            label={t('org.danger.confirmExport')}
            checked={exportConfirmed}
            onChange={setExportConfirmed}
          />
        </div>
      </div>
      {error && <ErrorState error={error} />}
      <div>
        <Button
          type="button"
          variant="destructive"
          className="rounded-full"
          disabled={busy || name !== org.name || !exportConfirmed}
          onClick={remove}
        >
          {busy ? t('common.saving') : t('org.danger.delete')}
        </Button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------- */
/* Page                                                                      */
/* ------------------------------------------------------------------------- */

export function OrganisationPage() {
  const { t, lang } = useI18n();
  const { currentOrg, me, orgs, refreshOrgs } = useApp();
  const orgId = currentOrg?.id;
  const { data: org, error, loading, reload } = useAsync(
    () => (orgId ? api.getOrganisation(orgId) : Promise.resolve(null)),
    [orgId],
  );

  if (!orgId) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={t('org.profile.title')} />
        <EmptyState title={t('org.none')} icon={<Building2 className="size-8" />} />
        <CreateOrgInline onCreated={() => void refreshOrgs()} orgCount={orgs.length} />
      </div>
    );
  }
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!org) return null;
  const membersReadable = canReadMembers(me, org.id);
  const membersManageable = canManageMembers(me, org.id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('org.profile.title')}
        description={t('org.profile.subtitle')}
      />
      <Tabs defaultValue="profile">
        <TabsList className="h-auto flex-wrap justify-start rounded-full">
          <TabsTrigger value="profile" className="rounded-full">
            {t('org.profile.tab')}
          </TabsTrigger>
          <TabsTrigger value="parties" className="rounded-full">
            {t('org.parties.tab')}
          </TabsTrigger>
          {membersReadable ? (
            <TabsTrigger value="members" className="rounded-full">
              {t('org.members.tab')}
            </TabsTrigger>
          ) : null}
          {membersManageable ? (
            <TabsTrigger value="audit" className="rounded-full">
              {t('audit.title')}
            </TabsTrigger>
          ) : null}
          <TabsTrigger value="transfer" className="rounded-full">
            {t('org.transfer.tab')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="profile" className="mt-4">
          <ProfileForm
            org={org}
            onSaved={() => {
              reload();
              void refreshOrgs();
            }}
          />
        </TabsContent>
        <TabsContent value="parties" className="mt-4">
          <PartiesPanel orgId={org.id} />
        </TabsContent>
        {membersReadable ? (
          <TabsContent value="members" className="mt-4">
            <MembersPanel orgId={org.id} canManage={membersManageable} />
          </TabsContent>
        ) : null}
        {membersManageable ? (
          <TabsContent value="audit" className="mt-4">
            <AuditPanel orgId={org.id} />
          </TabsContent>
        ) : null}
        <TabsContent value="transfer" className="mt-4 flex flex-col gap-6">
          <section className="panel flex flex-col items-start gap-3 p-5">
            <h2 className="text-lg font-medium">{t('org.transfer.export')}</h2>
            <p className="max-w-prose text-sm text-text-secondary">{t('org.transfer.exportHint')}</p>
            <a
              href={exportUrl(`/orgs/${org.id}/exports/organisation`)}
              className="rounded-full border border-border-brand bg-surface px-4 py-2 text-sm font-medium text-brand-primary hover:bg-surface-soft"
            >
              {t('org.danger.exportFirst')}
            </a>
          </section>
          <OrganisationImportPanel orgId={org.id} onImported={reload} />
          <DangerZone org={org} />
        </TabsContent>
      </Tabs>
      <p className="text-xs text-text-secondary">
        {t('common.updatedAt')} {formatDateTime(org.updatedAt, lang)} · {t('common.revision')} {org.revision}
      </p>
    </div>
  );
}

function CreateOrgInline({ onCreated, orgCount }: { onCreated: () => void; orgCount: number }) {
  const { t, lang } = useI18n();
  const { createOrganisation } = useApp();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  if (orgCount > 0) return null;
  return (
    <div className="panel flex flex-col gap-3 p-5">
      <h2 className="font-medium">{t('org.createTitle')}</h2>
      <div className="flex flex-wrap items-end gap-2">
        <TextField id="new-org-name" label={t('org.field.name')} value={name} onChange={(v) => setName(v ?? "")} />
        <Button
          type="button"
          className="rounded-full"
          disabled={busy || !name.trim()}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await createOrganisation({ name: name.trim(), roles: ['controller'], exportLanguage: lang });
              onCreated();
            } catch (cause) {
              setError(asError(cause));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? t('common.saving') : t('common.create')}
        </Button>
      </div>
      {error && <ErrorState error={isApiError(error) ? error : new Error(String(error))} />}
    </div>
  );
}
