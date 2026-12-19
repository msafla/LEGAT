import { z } from 'zod';
import {
  AiPasteInputSchema,
  BreachDataSchema,
  ControllerRecordDataSchema,
  ProcessorRecordDataSchema,
  type AiPasteInput,
} from '../../shared/gdpr';
import type { Lang } from '../../shared/core';
import type { IdentityContext } from '../context';
import type { MutationDeps } from '../db/database';
import { AppError } from '../http/errors';
import { getBreach, createBreach, updateBreach } from '../modules/gdpr/breaches';
import { createRecord, getRecord, updateRecord } from '../modules/gdpr/records';

function schemaFor(target: AiPasteInput['targetType']) {
  if (target === 'controller_record') return ControllerRecordDataSchema;
  if (target === 'processor_record') return ProcessorRecordDataSchema;
  return BreachDataSchema;
}

export function prepareAiPrompt(
  deps: MutationDeps,
  orgId: string,
  targetType: AiPasteInput['targetType'],
  targetId: string | undefined,
  language: Lang,
) {
  const guidance = targetType === 'breach'
    ? getBreach(deps, orgId, targetId ?? '', language).guidance
    : getRecord(deps, targetType === 'controller_record' ? 'controller' : 'processor', orgId, targetId ?? '', language).guidance;
  return {
    instruction: language === 'fr'
      ? 'Complétez uniquement les champs du schéma JSON. Ne invenez pas de faits, ne validez pas la fiche et conservez le guidage.'
      : 'Complete only the JSON schema fields. Do not invent facts, do not validate the record and preserve the guidance.',
    schema: z.toJSONSchema(schemaFor(targetType)),
    guidance,
    targetType,
    targetId: targetId ?? null,
  };
}

export function pasteAiResponse(
  deps: MutationDeps,
  orgId: string,
  input: AiPasteInput,
  identity: IdentityContext,
  expectedRevision: number | undefined,
  language: Lang,
) {
  const parsedInput = AiPasteInputSchema.safeParse(input);
  if (!parsedInput.success) throw new AppError(422, 'validation_error', 'Invalid AI paste input');
  let value: unknown;
  try {
    value = JSON.parse(input.json);
  } catch {
    throw new AppError(422, 'invalid_json', 'AI response must contain valid JSON');
  }
  const parsed = schemaFor(input.targetType).safeParse(value);
  if (!parsed.success) {
    throw new AppError(422, 'validation_error', 'AI response does not match the strict schema',
      Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join('.') || '_', [issue.message]])),
    );
  }
  if (input.targetId && expectedRevision === undefined) {
    throw new AppError(428, 'precondition_required', 'If-Match is required when updating an existing target');
  }
  if (input.targetType === 'breach') {
    const data = parsed.data as z.infer<typeof BreachDataSchema>;
    const result = input.targetId
      ? updateBreach(deps, orgId, input.targetId, data, expectedRevision as number, language)
      : createBreach(deps, orgId, { ...data, status: 'open' }, language);
    return { target: result, status: 'draft', validated: false, differences: [] };
  }
  const kind = input.targetType === 'controller_record' ? 'controller' : 'processor';
  const data = parsed.data as z.infer<typeof ControllerRecordDataSchema> | z.infer<typeof ProcessorRecordDataSchema>;
  const before = input.targetId ? getRecord(deps, kind, orgId, input.targetId, language) : null;
  const result = input.targetId
    ? updateRecord(deps, kind, orgId, input.targetId, data, expectedRevision as number, identity, language)
    : createRecord(deps, kind, orgId, data, identity, language);
  const differences = before
    ? Object.keys(data).filter((key) => JSON.stringify(before.data[key as keyof typeof before.data]) !== JSON.stringify(data[key as keyof typeof data]))
    : [];
  return { target: result, status: 'draft', validated: false, differences };
}
