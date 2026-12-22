import { clauseLabel } from '../../shared/article283';
import type { Lang } from '../../shared/core';
import type { ControllerRecordData, ProcessorRecordData } from '../../shared/gdpr';
import { registerModelContent } from '../core/content';
import type { RecordDto, RecordKind } from '../modules/gdpr/records';
import { formatPdfDate, labels, type ReportContext } from './templates';

/**
 * CSV/XLSX register laid out on the CNIL register model columns (SPEC §19.1).
 * Column titles come from content/register-model.json; each cell is readable
 * text, one entry per line, never raw JSON.
 */
export function registerTable(
  kind: RecordKind,
  records: RecordDto[],
  context: ReportContext,
  lang: Lang,
): { headers: string[]; rows: string[][] } {
  const l = labels(lang);
  const register = registerModelContent().registers.find((item) => item.id === kind);
  const columns = register?.columns ?? [];
  const yesNo = (value: boolean | undefined) => (value === undefined ? '' : value ? l.common.yes : l.common.no);
  const lines = (items: Array<string | undefined> | undefined) => (items ?? []).filter(Boolean).join('\n');
  const inline = (...items: Array<string | undefined>) => items.filter((item) => item?.trim()).join(' – ');
  const names = (ids: string[] | undefined) => lines((ids ?? []).map((id) => context.partyNames?.get(id) ?? id));
  const date = (value: string | null | undefined) => (value ? formatPdfDate(value, lang) : '');
  const organisation = context.organisation;
  const person = (value: { name?: string; contact?: string } | undefined) => inline(value?.name, value?.contact);
  const transfers = (items: ControllerRecordData['transfers']) =>
    lines((items ?? []).map((item) =>
      inline(item.country, item.recipient, item.guarantee ? l.transferGuarantee[item.guarantee] : undefined, item.guaranteeReference)));

  const controller: Record<string, (data: ControllerRecordData, record: RecordDto) => string> = {
    'rt-controller': () => lines([organisation?.name, person(organisation?.dpo), person(organisation?.representative)]),
    'rt-joint-controllers': (data) => names(data.jointControllerIds),
    'rt-purposes': (data) => lines(data.purposes?.map((item) => item.text)),
    'rt-legal-basis': (data) => lines(data.purposes?.map((item) =>
      item.legalBasis ? inline(l.legalBasis[item.legalBasis], item.legitimateInterest, item.legalText) : undefined)),
    'rt-core-activity': (data) => (data.purposes?.length ? yesNo(data.purposes.some((item) => item.coreActivity)) : ''),
    'rt-data-subjects': (data) => lines(data.dataSubjectCategories),
    'rt-vulnerable': (data) => yesNo(data.vulnerablePeople),
    'rt-minors': (data) => yesNo(data.minors),
    'rt-volume': (data) => (data.volumeBand ? l.volumeBand[data.volumeBand] : ''),
    'rt-data-categories': (data) => lines(data.dataCategories?.map((item) => item.name)),
    'rt-sensitive': (data) => lines(data.dataCategories?.filter((item) => item.sensitive).map((item) => inline(item.name, item.article92Condition))),
    'rt-infraction': (data) => lines(data.dataCategories?.filter((item) => item.infraction).map((item) => inline(item.name, item.infractionBasis))),
    'rt-source': (data) => (data.source ? l.recordSource[data.source] : ''),
    'rt-recipients': (data) =>
      lines([
        ...(data.recipientNames ?? []),
        ...(data.recipientIds ?? []).map((id) => context.partyNames?.get(id) ?? id),
        data.noRecipients ? l.record.noRecipients : undefined,
      ]),
    'rt-processors': (data) => names(data.processorIds),
    'rt-transfers': (data) => transfers(data.transfers),
    'rt-retentions': (data) => lines(data.retentions?.map((item) =>
      `${item.category} : ${inline(item.activeDuration, item.archiveDuration, item.startPoint)}`)),
    'rt-security': (data) => lines(data.securityMeasures),
    'rt-dpia': (data) => inline(data.dpiaReference, date(data.dpiaDate), data.residualHighRisk ? l.record.residualHighRisk : undefined),
    'rt-review': (_data, record) => date(record.reviewDate),
  };
  const processor: Record<string, (data: ProcessorRecordData, record: RecordDto) => string> = {
    'st-processor': () => lines([organisation?.name, person(organisation?.dpo), person(organisation?.representative)]),
    'st-client': (data) => lines([data.clientId ? (context.partyNames?.get(data.clientId) ?? data.clientId) : undefined, data.clientDpo, data.clientRepresentative]),
    'st-categories': (data) => lines(data.processingCategories),
    'st-subprocessors': (data) => names(data.subprocessorIds),
    'st-authorization': (data) => inline(data.authorizationType ? l.authorizationType[data.authorizationType] : undefined, date(data.authorizationDate)),
    'st-transfers': (data) => transfers(data.transfers),
    'st-security': (data) => lines(data.securityMeasures),
    'st-contract': (data) => inline(data.contractReference, date(data.contractDate), data.article283Clauses?.map((code) => clauseLabel(code, lang)).join(', ')),
    'st-alert': (data) => (data.alertHours === null || data.alertHours === undefined ? '' : String(data.alertHours)),
    'st-review': (_data, record) => date(record.reviewDate),
  };
  // Identifier, name and status come first so a row can be traced back to its record.
  const model = columns.filter((column) => column.id !== 'rt-name');
  const nameTitle = columns.find((column) => column.id === 'rt-name');
  const title = (column: { column: string; columnEn: string }) => (lang === 'fr' ? column.column : column.columnEn);
  return {
    headers: ['ID', nameTitle ? title(nameTitle) : l.common.name, l.common.status, ...model.map(title), l.common.version, l.common.updatedAt],
    rows: records.map((record) => [
      record.id,
      record.data.name ?? '',
      l.recordStatus[record.status],
      ...model.map((column) =>
        kind === 'controller'
          ? (controller[column.id]?.(record.data as ControllerRecordData, record) ?? '')
          : (processor[column.id]?.(record.data as ProcessorRecordData, record) ?? '')),
      String(record.version),
      date(record.updatedAt),
    ]),
  };
}
