import {
  Archive,
  CheckCircle2,
  CircleDashed,
  Clock,
  FilePenLine,
  GitBranch,
  HelpCircle,
  Scale,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Siren,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { RecordStatus, SeverityLevel } from '@/lib/types';
import { useI18n } from '@/lib/i18n';
import type { MessageKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type Tone = 'slate' | 'emerald' | 'amber' | 'red' | 'violet' | 'sky';

const TONE_CLASSES: Record<Tone, string> = {
  slate: 'border-slate-300 bg-slate-50 text-slate-800',
  emerald: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  amber: 'border-amber-300 bg-amber-50 text-amber-900',
  red: 'border-red-300 bg-red-50 text-red-900',
  violet: 'border-brand-primary/30 bg-surface-soft text-brand-primary',
  sky: 'border-sky-300 bg-sky-50 text-sky-900',
};

/**
 * Status badge: colour + icon + label, never colour alone (SPEC §23).
 */
export function StatusBadge({
  tone,
  icon,
  label,
  className,
}: {
  tone: Tone;
  icon: ReactNode;
  label: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        TONE_CLASSES[tone],
        className,
      )}
    >
      <span aria-hidden="true" className="inline-flex size-3.5 items-center justify-center [&>svg]:size-3.5">
        {icon}
      </span>
      {label}
    </span>
  );
}

const RECORD_STATUS: Record<RecordStatus, { tone: Tone; icon: LucideIcon; key: MessageKey }> = {
  draft: { tone: 'slate', icon: FilePenLine, key: 'status.draft' },
  validated: { tone: 'emerald', icon: CheckCircle2, key: 'status.validated' },
  revision: { tone: 'sky', icon: GitBranch, key: 'status.revision' },
  to_review: { tone: 'amber', icon: Clock, key: 'status.to_review' },
  closed: { tone: 'slate', icon: Archive, key: 'status.closed' },
};
const DEFAULT_RECORD_STATUS = RECORD_STATUS.draft;

export function RecordStatusBadge({ status }: { status: RecordStatus }) {
  const { t } = useI18n();
  const config = RECORD_STATUS[status] ?? DEFAULT_RECORD_STATUS;
  const Icon = config.icon;
  return <StatusBadge tone={config.tone} icon={<Icon />} label={t(config.key)} />;
}

const SEVERITY: Record<SeverityLevel, { tone: Tone; icon: LucideIcon; key: MessageKey }> = {
  low: { tone: 'emerald', icon: ShieldCheck, key: 'severity.low' },
  medium: { tone: 'amber', icon: ShieldAlert, key: 'severity.medium' },
  high: { tone: 'red', icon: ShieldAlert, key: 'severity.high' },
  very_high: { tone: 'red', icon: ShieldX, key: 'severity.very_high' },
};
const DEFAULT_SEVERITY = SEVERITY.low;

export function SeverityBadge({ level }: { level: SeverityLevel | null | undefined }) {
  const { t } = useI18n();
  if (!level) {
    return <StatusBadge tone="slate" icon={<HelpCircle />} label={t('common.unknown')} />;
  }
  const config = SEVERITY[level] ?? DEFAULT_SEVERITY;
  const Icon = config.icon;
  return <StatusBadge tone={config.tone} icon={<Icon />} label={t(config.key)} />;
}

const OBLIGATION_STATUS: Record<string, { tone: Tone; icon: LucideIcon; key: MessageKey }> = {
  applicable: { tone: 'red', icon: Siren, key: 'status.applicable' },
  not_applicable: { tone: 'slate', icon: CheckCircle2, key: 'status.not_applicable' },
  to_verify: { tone: 'amber', icon: HelpCircle, key: 'status.to_verify' },
};
const DEFAULT_OBLIGATION_STATUS: { tone: Tone; icon: LucideIcon; key: MessageKey } = {
  tone: 'amber',
  icon: HelpCircle,
  key: 'status.to_verify',
};

export function ObligationStatusBadge({ status, alerts = 0 }: { status: string; alerts?: number }) {
  const { t } = useI18n();
  const base = OBLIGATION_STATUS[status] ?? DEFAULT_OBLIGATION_STATUS;
  // An obligation that applies and has no alert is a fact, not a problem.
  const config = status === 'applicable' && alerts === 0 ? { ...base, tone: 'violet' as Tone, icon: Scale } : base;
  const Icon = config.icon;
  return <StatusBadge tone={config.tone} icon={<Icon />} label={t(config.key)} />;
}

export function BreachStatusBadge({ status }: { status: string }) {
  const { t } = useI18n();
  if (status === 'closed') {
    return <StatusBadge tone="slate" icon={<Archive />} label={t('breach.status.closed')} />;
  }
  return <StatusBadge tone="red" icon={<Siren />} label={t('breach.status.open')} />;
}

export function GenericStatusBadge({ status }: { status: string }) {
  const { t } = useI18n();
  const map: Record<string, { tone: Tone; icon: LucideIcon }> = {
    pending: { tone: 'amber', icon: Clock },
    applied: { tone: 'emerald', icon: CheckCircle2 },
    rejected: { tone: 'red', icon: ShieldX },
    expired: { tone: 'slate', icon: Archive },
    ready: { tone: 'emerald', icon: CheckCircle2 },
    sent: { tone: 'sky', icon: CheckCircle2 },
    draft: { tone: 'slate', icon: FilePenLine },
    active: { tone: 'emerald', icon: CheckCircle2 },
    revoked: { tone: 'slate', icon: Archive },
  };
  const config = map[status] ?? { tone: 'slate' as Tone, icon: CircleDashed };
  const Icon = config.icon;
  const key = `status.${status}` as MessageKey;
  return <StatusBadge tone={config.tone} icon={<Icon />} label={t(key)} />;
}
