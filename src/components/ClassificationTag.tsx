import { Flame, Snowflake, Thermometer, HelpCircle } from 'lucide-react';

interface ClassificationTagProps {
  classification: string;
  compact?: boolean;
}

/**
 * Unboxed typographic classification label paired with explicit icon and text (WCAG compliant, zero pill enclosure).
 */
export function ClassificationTag({ classification, compact = false }: ClassificationTagProps) {
  const upper = (classification || 'POR CLASSIFICAR').toUpperCase();

  let colorClass = 'text-slate-600';
  let Icon = HelpCircle;

  if (upper === 'QUENTE') {
    colorClass = 'text-red-700';
    Icon = Flame;
  } else if (upper === 'MORNO') {
    colorClass = 'text-amber-700';
    Icon = Thermometer;
  } else if (upper === 'FRIO') {
    colorClass = 'text-sky-700';
    Icon = Snowflake;
  } else {
    colorClass = 'text-slate-600';
    Icon = HelpCircle;
  }

  return (
    <span className={`inline-flex items-center gap-1.5 font-semibold tracking-tight whitespace-nowrap ${compact ? 'text-xs' : 'text-[13px]'} ${colorClass}`}>
      <Icon className={compact ? 'h-3.5 w-3.5 shrink-0' : 'h-4 w-4 shrink-0'} strokeWidth={2} aria-hidden="true" />
      <span>{upper}</span>
    </span>
  );
}
