import { CONTENT_VERSION } from '../../shared/limits';
import type { IdentityContext } from '../context';
import type { MutationDeps } from '../db/database';
import { listBreaches } from '../modules/gdpr/breaches';
import { getObligations } from '../modules/gdpr/obligations';
import { listRecords } from '../modules/gdpr/records';
import { listApiKeys } from './api-keys';
import { listOrganisations, getOrganisation } from './organisations';
import { retentionCandidates } from './retention';

export function getDashboard(deps: MutationDeps, identity: IdentityContext, orgId?: string) {
  const organisations = orgId
    ? [getOrganisation(deps, orgId, identity)]
    : listOrganisations(deps, identity);
  const now = Date.parse(deps.clock.nowUtc());
  const keys = listApiKeys(deps).filter((key) => !key.revokedAt);
  const rows = organisations.map((org) => {
    const breaches = listBreaches(deps, org.id, { limit: 100 }, 'fr').items
      .filter((breach) => breach.data.status !== 'closed')
      .map((breach) => ({
        id: breach.id,
        awarenessAt: breach.data.awarenessAt ?? null,
        controllerDeadline: breach.controllerDeadline,
        processorDeadlines: breach.processorDeadlines,
        severity: breach.evaluation?.level ?? null,
        score: breach.evaluation?.score ?? null,
      }));
    const obligations = getObligations(deps, org.id);
    const controller = listRecords(deps, 'controller', org.id, { limit: 100 }, 'fr').items;
    const processor = listRecords(deps, 'processor', org.id, { limit: 100 }, 'fr').items;
    const pendingProposals = (deps.db.db
      .prepare("SELECT COUNT(*) AS count FROM proposals WHERE org_id = ? AND state = 'pending'")
      .get(org.id) as { count: number }).count;
    const expiringKeys = keys.filter(
      (key) =>
        key.orgIds.includes(org.id) &&
        Date.parse(key.expiresAt) > now &&
        Date.parse(key.expiresAt) - now <= 30 * 24 * 60 * 60 * 1000,
    );
    const completeness = [...controller, ...processor].map((record) => {
      const missing = record.guidance.missing.length;
      return { id: record.id, missing, score: Math.max(0, Math.round((1 - missing / 8) * 100)) };
    });
    return {
      orgId: org.id,
      organisationName: org.name,
      openBreaches: breaches,
      obligationAlerts: obligations.flatMap((item) => item.alerts.map((alert) => ({ obligation: item.id, alert }))),
      recordsToReview: [...controller, ...processor].filter((record) => record.status === 'to_review').map((record) => record.id),
      aiValidatedUnreviewed: [...controller, ...processor].filter((record) => record.aiValidated && !record.humanReviewed).map((record) => record.id),
      dpiaRequiredUnreferenced: obligations.find((item) => item.id === 'dpia')?.alerts ?? [],
      pendingProposals,
      expiringKeys: expiringKeys.map((key) => ({ id: key.id, label: key.label, expiresAt: key.expiresAt })),
      retentionCandidates: retentionCandidates(deps, org.id),
      completeness,
      registerCompleteness: completeness.length
        ? Math.round(completeness.reduce((sum, item) => sum + item.score, 0) / completeness.length)
        : 0,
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
