import type { Lang } from '../../shared/core';
import { CONTENT_VERSION } from '../../shared/limits';
import type { IdentityContext } from '../context';
import type { MutationDeps } from '../db/database';
import { listAllBreaches } from '../modules/gdpr/breaches';
import { getObligations } from '../modules/gdpr/obligations';
import { listAllRecords, type RecordKind } from '../modules/gdpr/records';
import { listApiKeys } from './api-keys';
import { hasScope } from './authz';
import { listOrganisations, getOrganisation } from './organisations';
import { retentionCandidates } from './retention';

const KEY_EXPIRY_NOTICE_MS = 30 * 24 * 60 * 60 * 1000;

/** Read right behind each dashboard section, identical to its own endpoint. */
const SECTION_SCOPES = {
  breaches: 'breaches:read',
  controllerRecords: 'controller_records:read',
  processorRecords: 'processor_records:read',
  obligations: 'obligations:read',
  proposals: 'proposals:read',
  keys: 'keys:manage',
  retention: 'retention:read',
} as const;
type Section = keyof typeof SECTION_SCOPES;

export function getDashboard(deps: MutationDeps, identity: IdentityContext, orgId?: string, lang: Lang = 'fr') {
  const organisations = orgId
    ? [getOrganisation(deps, orgId, identity)]
    : listOrganisations(deps, identity);
  const now = Date.parse(deps.clock.nowUtc());
  const keys = listApiKeys(deps).filter((key) => !key.revokedAt);
  const rows = organisations.map((org) => {
    const hiddenSections = (Object.keys(SECTION_SCOPES) as Section[]).filter(
      (section) => !hasScope(identity, SECTION_SCOPES[section], org.id),
    );
    const visible = (section: Section) => !hiddenSections.includes(section);
    const breaches = (visible('breaches') ? listAllBreaches(deps, org.id, lang) : [])
      .filter((breach) => breach.data.status !== 'closed')
      .map((breach) => ({
        id: breach.id,
        description: breach.data.description ?? null,
        awarenessAt: breach.data.awarenessAt ?? null,
        controllerDeadline: breach.controllerDeadline,
        cnilNotifiedAt: breach.cnilNotifiedAt ?? null,
        processorDeadlines: breach.processorDeadlines,
        severity: breach.evaluation?.level ?? null,
        score: breach.evaluation?.score ?? null,
      }));
    const obligations = visible('obligations') ? getObligations(deps, org.id, lang) : [];
    const readRecords = (kind: RecordKind, section: Section) =>
      (visible(section) ? listAllRecords(deps, kind, org.id, lang) : [])
        .filter((record) => record.status !== 'closed')
        .map((record) => ({ record, ref: { id: record.id, kind, name: record.data.name ?? null } }));
    const records = [...readRecords('controller', 'controllerRecords'), ...readRecords('processor', 'processorRecords')];
    const pendingProposals = visible('proposals')
      ? (deps.db.db
          .prepare("SELECT COUNT(*) AS count FROM proposals WHERE org_id = ? AND state = 'pending' AND (? IS NULL OR key_id = ?)")
          .get(org.id, identity.apiKeyId ?? null, identity.apiKeyId ?? null) as { count: number }).count
      : 0;
    const expiringKeys = !visible('keys') ? [] : keys.filter(
      (key) =>
        key.orgIds.includes(org.id) &&
        Date.parse(key.expiresAt) > now &&
        Date.parse(key.expiresAt) - now <= KEY_EXPIRY_NOTICE_MS,
    );
    const completeness = records.map(({ record, ref }) => {
      const missing = record.guidance.missing.length;
      return { ...ref, missing, score: Math.max(0, Math.round((1 - missing / 8) * 100)) };
    });
    return {
      orgId: org.id,
      organisationName: org.name,
      hiddenSections,
      openBreaches: breaches,
      obligationAlerts: obligations
        .filter((item) => !item.overridden)
        .flatMap((item) => item.alerts.map((alert) => ({ obligation: item.id, label: item.label, article: item.article, alert }))),
      recordsToReview: records.filter(({ record }) => record.status === 'to_review').map(({ ref }) => ref),
      aiValidatedUnreviewed: records.filter(({ record }) => record.aiValidated && !record.humanReviewed).map(({ ref }) => ref),
      dpiaRequiredUnreferenced: obligations.find((item) => item.id === 'dpia' && !item.overridden)?.alerts ?? [],
      pendingProposals,
      expiringKeys: expiringKeys.map((key) => ({ id: key.id, label: key.label, expiresAt: key.expiresAt })),
      retentionCandidates: visible('retention') ? retentionCandidates(deps, org.id) : [],
      completeness,
      /** null when no live record exists: an empty register is not "0 % complete". */
      registerCompleteness: completeness.length
        ? Math.round(completeness.reduce((sum, item) => sum + item.score, 0) / completeness.length)
        : null,
    };
  });
  return {
    generatedAt: deps.clock.nowUtc(),
    contentVersion: CONTENT_VERSION,
    organisations: rows,
    totals: {
      organisations: rows.length,
      openBreaches: rows.reduce((sum, row) => sum + row.openBreaches.length, 0),
      obligationAlerts: rows.reduce((sum, row) => sum + row.obligationAlerts.length, 0),
      recordsToReview: rows.reduce((sum, row) => sum + row.recordsToReview.length, 0),
      aiValidatedUnreviewed: rows.reduce((sum, row) => sum + row.aiValidatedUnreviewed.length, 0),
      pendingProposals: rows.reduce((sum, row) => sum + row.pendingProposals, 0),
      retentionCandidates: rows.reduce((sum, row) => sum + row.retentionCandidates.length, 0),
    },
  };
}
