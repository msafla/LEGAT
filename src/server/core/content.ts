import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Lang } from '../../shared/core';
import {
  AipdContentSchema,
  CnilNotificationMapSchema,
  ContentManifestSchema,
  DefinitionContentSchema,
  EnisaContentSchema,
  FieldHelpContentSchema,
  type FieldHelpLayer,
  RegisterModelSchema,
  RetentionContentSchema,
  VerificationNotesSchema,
} from '../../shared/content';
import { AppError } from '../http/errors';

function contentRoot(): string {
  const local = join(process.cwd(), 'content');
  if (existsSync(local)) return local;
  const bundled = join(process.cwd(), 'dist', 'content');
  if (existsSync(bundled)) return bundled;
  throw new AppError(500, 'content_missing', 'Content directory is missing');
}

function readJson<T>(relative: string, schema: z.ZodType<T>): T {
  const path = join(contentRoot(), relative);
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AppError(500, 'content_invalid', `Invalid content file ${relative}`, {
      content: result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    });
  }
  return result.data;
}

export function contentManifest() {
  return readJson('manifest.json', ContentManifestSchema);
}

export function contentVersion(): string {
  return contentManifest().version;
}

export function listDefinitions(lang: Lang = 'fr', search = ''): Array<Record<string, unknown>> {
  const manifest = contentManifest();
  const relative = manifest.definitions[lang].replace(/^content\//, '');
  const definitions = readJson(relative, z.array(DefinitionContentSchema));
  const needle = search.trim().toLowerCase();
  return definitions
    .filter((item) => !needle || `${item.term} ${item.simpleExplanation} ${item.legalDefinition}`.toLowerCase().includes(needle))
    .map((item) => ({
      id: item.id,
      term: item.term,
      language: item.language,
      legalDefinition: item.legalDefinition,
      article: item.article,
      source: item.source,
      simpleExplanation: item.simpleExplanation,
      example: item.example,
      counterexample: item.counterexample,
      relatedTerms: item.relatedTerms,
      fields: item.fields,
      version: item.version,
      consultedAt: item.consultedAt,
      verificationStatus: item.verificationStatus,
    }));
}

export function getDefinition(id: string, lang: Lang = 'fr') {
  const definition = listDefinitions(lang).find((item) => item.id === id);
  if (!definition) throw new AppError(404, 'not_found', 'Definition not found');
  return definition;
}

export type FieldHelp = FieldHelpLayer & {
  field: string;
  language: Lang;
};

export function fieldHelpContent() {
  return readJson('field-help.json', FieldHelpContentSchema);
}

export function fieldHelp(field: string, lang: Lang = 'fr'): FieldHelp {
  const value = fieldHelpContent();
  const help = value.fields[field]?.[lang];
  if (!help) throw new AppError(404, 'not_found', 'Field help not found');
  return { field, language: lang, ...help };
}

export function enisaContent() {
  return readJson('enisa.json', EnisaContentSchema);
}

export function aipdContent() {
  return readJson('aipd.json', AipdContentSchema);
}

export function retentionContent() {
  const path = contentManifest().retention ?? 'content/retention.json';
  return readJson(path.replace(/^content\//, ''), RetentionContentSchema);
}

export function notificationMapContent() {
  const path = contentManifest().notificationMap ?? 'content/cnil-notification-map.json';
  return readJson(path.replace(/^content\//, ''), CnilNotificationMapSchema);
}

export function registerModelContent() {
  const path = contentManifest().registerModel ?? 'content/register-model.json';
  return readJson(path.replace(/^content\//, ''), RegisterModelSchema);
}

export function verificationNotesContent() {
  const path = contentManifest().verificationNotes ?? 'content/verification-notes.json';
  return readJson(path.replace(/^content\//, ''), VerificationNotesSchema);
}

export function validateContentFiles(): { valid: boolean; errors: string[]; version: string; definitionCount: number } {
  const errors: string[] = [];
  let version = 'unknown';
  let definitionCount = 0;
  try {
    const manifest = contentManifest();
    version = manifest.version;
    const fr = readJson(manifest.definitions.fr.replace(/^content\//, ''), z.array(DefinitionContentSchema));
    const en = readJson(manifest.definitions.en.replace(/^content\//, ''), z.array(DefinitionContentSchema));
    definitionCount = fr.length;
    const frIds = new Set(fr.map((item) => item.id));
    const enIds = new Set(en.map((item) => item.id));
    for (const id of frIds) if (!enIds.has(id)) errors.push(`missing EN definition: ${id}`);
    for (const id of enIds) if (!frIds.has(id)) errors.push(`missing FR definition: ${id}`);
    for (const item of [...fr, ...en]) {
      if (item.citation && item.offlineSource) {
        const sourcePath = join(process.cwd(), item.offlineSource);
        const fallbackPath = join(contentRoot(), item.offlineSource.replace(/^content\//, ''));
        const path = existsSync(sourcePath) ? sourcePath : fallbackPath;
        if (!existsSync(path) || !readFileSync(path, 'utf8').includes(item.citation)) {
          errors.push(`citation not found in offline source: ${item.id}`);
        }
      }
      for (const related of item.relatedTerms) {
        if (!frIds.has(related) && !enIds.has(related) && !['anonymisation', 'base_legale', 'risque_eleve'].includes(related)) {
          errors.push(`unknown related term ${related} in ${item.id}`);
        }
      }
    }
    enisaContent();
    aipdContent();
    fieldHelpContent();
    retentionContent();
    notificationMapContent();
    registerModelContent();
    verificationNotesContent();
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  return { valid: errors.length === 0, errors, version, definitionCount };
}
