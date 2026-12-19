import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CnilNotificationInputSchema,
  ControllerRecordDataSchema,
  OrganisationCreateSchema,
  ProcessorRecordDataSchema,
} from '../../src/shared/gdpr';

const root = process.cwd();
const readJson = <T>(relative: string): T =>
  JSON.parse(readFileSync(join(root, relative), 'utf8')) as T;
const readText = (relative: string): string => readFileSync(join(root, relative), 'utf8');

type DefinitionEntry = {
  id: string;
  language: string;
  source: string;
  consultedAt: string;
  version: string;
  citation?: string;
  offlineSource?: string;
  verificationStatus: string;
};
type HelpLayer = {
  question: string;
  term: string;
  article: string;
  explanation: string;
  example: string;
  counterexample: string;
  control: { kind: string; text: string; article: string };
};
type AipdItem = { id: string; question: string };
type RetentionEntry = {
  id: string;
  language: string;
  source: string;
  consultedAt: string;
  version: string;
  category: { fr: string; en: string };
  duration: { fr: string; en: string };
  verificationStatus: string;
  verificationNote: string;
};
type MapField = {
  astreeField: string;
  cnilFormField: string;
  source: string;
  consultedAt: string;
  version: string;
  verificationStatus: string;
  verificationNote: string;
};
type RegisterColumn = {
  id: string;
  column: string;
  columnEn: string;
  astreeField: string;
  scope: string;
  source: string;
  consultedAt: string;
  version: string;
  verificationNote: string;
};
type NoteEntry = { target: string; status: string; note: string };

const manifest = readJson<{ sources: { id: string; offlineSource?: string }[] }>(
  'content/manifest.json',
);
const definitionsFr = readJson<DefinitionEntry[]>('content/definitions.fr.json');
const definitionsEn = readJson<DefinitionEntry[]>('content/definitions.en.json');
const fieldHelp = readJson<{ fields: Record<string, Record<'fr' | 'en', HelpLayer>> }>(
  'content/field-help.json',
);
const aipd = readJson<{ mandatoryList: AipdItem[]; exemptionList: AipdItem[] }>(
  'content/aipd.json',
);
const retention = readJson<{ verificationStatus: string; entries: RetentionEntry[] }>(
  'content/retention.json',
);
const notificationMap = readJson<{
  formLanguage: string;
  art33_3Core: unknown[];
  fields: MapField[];
}>('content/cnil-notification-map.json');
const registerModel = readJson<{ registers: { id: string; columns: RegisterColumn[] }[] }>(
  'content/register-model.json',
);
const verificationNotes = readJson<{ entries: NoteEntry[] }>('content/verification-notes.json');

// Noyau du glossaire exigé par SPEC § 13 (46 termes).
const NOYAU = [
  'donnee_personnelle',
  'traitement',
  'limitation',
  'profilage',
  'pseudonymisation',
  'fichier',
  'responsable_traitement',
  'sous_traitant',
  'destinataire',
  'tiers',
  'consentement',
  'violation_donnees',
  'donnees_genetiques',
  'donnees_biometriques',
  'donnees_sante',
  'etablissement_principal',
  'representant',
  'entreprise',
  'autorite_controle_concernee',
  'traitement_transfrontalier',
  'donnees_sensibles',
  'donnees_infraction',
  'finalite',
  'base_legale',
  'interet_legitime',
  'minimisation',
  'duree_conservation',
  'responsables_conjoints',
  'sous_traitant_ulterieur',
  'dpo',
  'aipd',
  'risque_eleve',
  'grande_echelle',
  'activite_de_base',
  'transfert_hors_ue',
  'decision_adequation',
  'cct',
  'bcr',
  'dpf',
  'autorite_chef_de_file',
  'confidentialite',
  'integrite',
  'disponibilite',
  'anonymisation',
  'notification',
  'communication',
];

describe('corpus completing SPEC § 22.1', () => {
  it('covers the whole SPEC § 13 glossary noyau with FR/EN parity', () => {
    const frIds = definitionsFr.map((d) => d.id).sort();
    const enIds = definitionsEn.map((d) => d.id).sort();
    expect(frIds).toEqual(enIds);
    expect([...frIds].sort()).toEqual([...NOYAU].sort());
    for (const d of [...definitionsFr, ...definitionsEn]) {
      expect(d.source).toMatch(/^https:\/\//);
      expect(d.consultedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(d.version).toBeTruthy();
      expect(d.verificationStatus).toBe('pending_human_review');
    }
  });

  it('provides four-layer field help in FR and EN for core RT/ST/breach/DPIA fields', () => {
    const coreFields = [
      // RT (art. 30.1)
      'name',
      'purposes',
      'legalBasis',
      'dataSubjectCategories',
      'dataCategories',
      'source',
      'recipients',
      'transfers',
      'retentions',
      'securityMeasures',
      'reviewDate',
      // ST (art. 30.2)
      'clientId',
      'processingCategories',
      'subprocessors',
      'authorizationType',
      'contractReference',
      'article283Clauses',
      'alertHours',
      // Violations (art. 33, 34)
      'awarenessAt',
      'description',
      'nature',
      'circumstances',
      'origin',
      'affectedPeopleCount',
      'dpcCategory',
      'eiLevel',
      'cbConfidentiality',
      'cbIntegrity',
      'cbAvailability',
      'maliciousIntent',
      'notifyCnil',
      'communicateToPeople',
      'consequences',
      'measuresTaken',
      // Criblage AIPD (art. 35, 36)
      'mandatoryListType',
      'article35_3',
      'exemptionListType',
      'criteria',
      'residualHighRisk',
      'dpiaReference',
    ];
    for (const field of coreFields) {
      const entry = fieldHelp.fields[field];
      expect(entry, `missing field help: ${field}`).toBeTruthy();
      if (!entry) continue;
      for (const lang of ['fr', 'en'] as const) {
        const help = entry[lang];
        expect(help, `missing ${lang} help: ${field}`).toBeTruthy();
        for (const key of [
          'question',
          'term',
          'article',
          'explanation',
          'example',
          'counterexample',
        ] as const) {
          expect(help[key], `empty ${key} for ${field}/${lang}`).toBeTruthy();
        }
        expect(['blocking', 'warning', 'info']).toContain(help.control?.kind);
        expect(help.control?.text).toBeTruthy();
        expect(help.control?.article).toBeTruthy();
      }
    }
  });

  it('maps every CNIL notification input field to the form correspondence', () => {
    const schemaKeys = Object.keys(CnilNotificationInputSchema.shape).sort();
    const mapped = notificationMap.fields.map((f) => f.astreeField).sort();
    expect(mapped).toEqual(schemaKeys);
    for (const f of notificationMap.fields) {
      expect(f.cnilFormField).toBeTruthy();
      expect(f.source).toMatch(/^https:\/\//);
      expect(f.consultedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(f.version).toBeTruthy();
      expect(f.verificationStatus).toBe('pending_human_review');
      expect(f.verificationNote).toBeTruthy();
    }
    expect(notificationMap.formLanguage).toBe('fr');
    expect(notificationMap.art33_3Core).toHaveLength(4);
  });

  it('maps register columns to real ASTRÉE MS schema fields', () => {
    const shapes: Record<string, Record<string, unknown>> = {
      controller: ControllerRecordDataSchema.shape as Record<string, unknown>,
      processor: ProcessorRecordDataSchema.shape as Record<string, unknown>,
    };
    const orgShape = OrganisationCreateSchema.shape as Record<string, unknown>;
    for (const register of registerModel.registers) {
      for (const column of register.columns) {
        expect(column.id).toBeTruthy();
        expect(column.column).toBeTruthy();
        expect(column.columnEn).toBeTruthy();
        expect(column.source).toMatch(/^https:\/\//);
        expect(column.consultedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(column.version).toBeTruthy();
        expect(column.verificationNote).toBeTruthy();
        if (column.scope === 'organisation') {
          expect(
            orgShape[column.astreeField],
            `${column.id} -> organisation.${column.astreeField}`,
          ).toBeTruthy();
        } else {
          const shape = shapes[register.id];
          if (!shape) throw new Error(`unknown register ${register.id}`);
          expect(
            shape[column.astreeField],
            `${column.id} -> ${register.id}.${column.astreeField}`,
          ).toBeTruthy();
        }
      }
    }
  });

  it('keeps retention referentials explicitly unverified with notes', () => {
    expect(retention.verificationStatus).not.toBe('verified');
    expect(retention.entries.length).toBeGreaterThanOrEqual(6);
    for (const entry of retention.entries) {
      expect(entry.id).toBeTruthy();
      expect(entry.language).toBe('fr');
      expect(entry.source).toMatch(/^https:\/\//);
      expect(entry.consultedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.version).toBeTruthy();
      expect(entry.category.fr).toBeTruthy();
      expect(entry.category.en).toBeTruthy();
      expect(entry.duration.fr).toBeTruthy();
      expect(entry.duration.en).toBeTruthy();
      expect(entry.verificationStatus).not.toBe('verified');
      expect(entry.verificationNote).toBeTruthy();
    }
  });
});

describe('offline validation fixtures (SPEC § 22.2)', () => {
  it('has an offline copy for every manifest source that declares one', () => {
    for (const source of manifest.sources) {
      if (source.offlineSource) {
        expect(
          () => readText(source.offlineSource as string),
          `missing fixture ${source.offlineSource}`,
        ).not.toThrow();
      }
    }
  });

  it('finds every definition citation word for word in its offline source', () => {
    for (const d of [...definitionsFr, ...definitionsEn]) {
      if (d.citation && d.offlineSource) {
        const text = readText(d.offlineSource);
        expect(text.includes(d.citation), `citation not found for ${d.id} (${d.language})`).toBe(
          true,
        );
      }
    }
  });

  it('mirrors AIPD questions, retention durations, form labels and register columns in fixtures', () => {
    const aipdFixture = readText('content/sources/cnil-aipd-lists.txt');
    for (const item of [...aipd.mandatoryList, ...aipd.exemptionList]) {
      expect(aipdFixture.includes(item.question), `aipd question missing for ${item.id}`).toBe(
        true,
      );
    }
    const retentionFixture = readText('content/sources/cnil-retention.fr.txt');
    for (const entry of retention.entries) {
      expect(
        retentionFixture.includes(entry.duration.fr),
        `retention duration missing for ${entry.id}`,
      ).toBe(true);
    }
    const formFixture = readText('content/sources/cnil-notification-form.txt');
    for (const f of notificationMap.fields) {
      expect(formFixture.includes(f.cnilFormField), `form label missing for ${f.astreeField}`).toBe(
        true,
      );
    }
    const registerFixture = readText('content/sources/cnil-register-model.txt');
    for (const register of registerModel.registers) {
      for (const column of register.columns) {
        expect(
          registerFixture.includes(column.column),
          `register column missing for ${column.id}`,
        ).toBe(true);
      }
    }
  });

  it('registers an explicit verification note for every unconfirmed element', () => {
    const targets = verificationNotes.entries.map((e) => e.target);
    for (const d of definitionsFr) {
      expect(
        targets.some((t) => t.includes(`#${d.id}`)),
        `no verification note for definition ${d.id}`,
      ).toBe(true);
    }
    for (const file of [
      'content/aipd.json',
      'content/enisa.json',
      'content/field-help.json',
      'content/retention.json',
      'content/cnil-notification-map.json',
      'content/register-model.json',
      'content/manifest.json',
    ]) {
      expect(
        targets.some((t) => t.includes(file)),
        `no verification note for ${file}`,
      ).toBe(true);
    }
    for (const entry of verificationNotes.entries) {
      expect(entry.note).toBeTruthy();
      expect(['unverified', 'pending_human_review']).toContain(entry.status);
    }
  });
});
