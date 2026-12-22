/**
 * Application state: instance settings (working mode, onboarding), the
 * organisation list and the selected organisation. Language lives in the i18n
 * provider; the selected organisation is persisted in localStorage
 * (SPEC §4.1: single mode has no selector, the unique orgId stays explicit).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { InstanceSettings, InstanceSettingsInput } from '../../shared/schemas';
import type { OrganisationDto, OrganisationInput } from '../../shared/gdpr';
import { api, type AuthMeDto } from './api';
import { setDisplayTimeZone } from './format';

const ORG_STORAGE_KEY = 'astree.orgId';

type AppState = {
  instance: InstanceSettings | null;
  me: AuthMeDto | null;
  orgs: OrganisationDto[];
  loading: boolean;
  error: unknown;
  /** Selected organisation: the single org in single mode, the persisted choice otherwise. */
  currentOrg: OrganisationDto | null;
  selectOrg: (orgId: string) => void;
  reload: () => Promise<void>;
  updateInstance: (input: InstanceSettingsInput) => Promise<InstanceSettings>;
  createOrganisation: (input: OrganisationInput) => Promise<OrganisationDto>;
  refreshOrgs: () => Promise<OrganisationDto[]>;
};

const AppContext = createContext<AppState | null>(null);

function storedOrgId(): string | null {
  try {
    return localStorage.getItem(ORG_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [instance, setInstance] = useState<InstanceSettings | null>(null);
  const [me, setMe] = useState<AuthMeDto | null>(null);
  // Keep the latest revision synchronously: onboarding creates an organisation
  // (which bumps the instance revision) before updating the instance settings.
  // Reading only React state there would reuse the previous render's revision.
  const instanceRef = useRef<InstanceSettings | null>(null);
  const [orgs, setOrgs] = useState<OrganisationDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(storedOrgId);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [settings, organisations, authMe] = await Promise.all([
        api.getInstance(),
        api.listOrganisations(),
        api.getAuthMe(),
      ]);
      instanceRef.current = settings;
      setInstance(settings);
      setOrgs(organisations);
      setMe(authMe);
    } catch (cause) {
      setError(cause);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const selectOrg = useCallback((orgId: string) => {
    setSelectedOrgId(orgId);
    try {
      localStorage.setItem(ORG_STORAGE_KEY, orgId);
    } catch {
      /* ignore */
    }
  }, []);

  const currentOrg = useMemo(() => {
    if (orgs.length === 0) return null;
    if (instance?.mode === 'single') return orgs[0] ?? null;
    const found = orgs.find((org) => org.id === selectedOrgId);
    return found ?? orgs[0] ?? null;
  }, [orgs, instance?.mode, selectedOrgId]);

  // Dates are displayed and entered in the organisation's own timezone. Set during
  // render, before any child formats a date.
  setDisplayTimeZone(currentOrg?.timezone);

  const updateInstance = useCallback(async (input: InstanceSettingsInput) => {
    const current = instanceRef.current;
    if (!current) throw new Error('Instance not loaded');
    const updated = await api.updateInstance(input, { revision: current.revision });
    instanceRef.current = updated;
    setInstance(updated);
    return updated;
  }, []);

  const refreshOrgs = useCallback(async () => {
    const organisations = await api.listOrganisations();
    setOrgs(organisations);
    return organisations;
  }, []);

  const createOrganisation = useCallback(
    async (input: OrganisationInput) => {
      const created = await api.createOrganisation(input);
      const [organisations, settings] = await Promise.all([api.listOrganisations(), api.getInstance()]);
      instanceRef.current = settings;
      setInstance(settings);
      setOrgs(organisations);
      selectOrg(created.id);
      return organisations.find((org) => org.id === created.id) ?? created;
    },
    [selectOrg],
  );

  const value = useMemo<AppState>(
    () => ({
      instance,
      me,
      orgs,
      loading,
      error,
      currentOrg,
      selectOrg,
      reload,
      updateInstance,
      createOrganisation,
      refreshOrgs,
    }),
    [instance, me, orgs, loading, error, currentOrg, selectOrg, reload, updateInstance, createOrganisation, refreshOrgs],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppState {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used inside <AppProvider>');
  return value;
}

export function isInstanceAdmin(me: AuthMeDto | null): boolean {
  return me?.role === 'instance_admin';
}

export function canReadMembers(me: AuthMeDto | null, orgId: string): boolean {
  if (isInstanceAdmin(me)) return true;
  return me?.user?.memberships.some((membership) => membership.orgId === orgId) ?? false;
}

export function canManageMembers(me: AuthMeDto | null, orgId: string): boolean {
  if (isInstanceAdmin(me)) return true;
  return (
    me?.user?.memberships.some(
      (membership) => membership.orgId === orgId && membership.role === 'org_admin',
    ) ?? false
  );
}
