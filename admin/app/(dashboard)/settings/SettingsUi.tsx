'use client';
import { useId } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { cn } from '@/lib/cn';
import { t, useLocale } from '@/lib/i18n';

/**
 * The pieces the settings page is built from — the same shape as "Mon compte":
 * a card per section, one row per setting with what it does on the left and its
 * value on the right.
 */

/** A card of settings: a heading, then its rows. `aside` sits right of the heading (a status, an action). */
export function SettingsSection({
  icon: Icon,
  title,
  subtitle,
  aside,
  children,
}: {
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  useLocale();
  return (
    <Card as="section" className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-forest-50 text-forest-700 dark:bg-forest-950 dark:text-forest-200">
            <Icon size={17} strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <Text as="h2" variant="subtitle">
              {title}
            </Text>
            {subtitle && (
              <Text variant="caption" tone="muted" className="max-w-[70ch]">
                {subtitle}
              </Text>
            )}
          </div>
        </div>
        {aside}
      </div>
      <div className="divide-y divide-border">{children}</div>
    </Card>
  );
}

/** One setting. `htmlFor` ties the label to its field, so clicking the words focuses the number. */
export function SettingRow({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  useLocale();
  return (
    <div className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-8 sm:px-6">
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="font-sans text-[0.875rem] font-semibold text-foreground">
          {label}
        </label>
        {hint && (
          <Text variant="caption" tone="muted" className="mt-0.5 max-w-[65ch]">
            {hint}
          </Text>
        )}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end">{children}</div>
    </div>
  );
}

/** A number with its unit beside it — "12 %", "30 jours" — sized for the number, not the row. */
export function NumberField({
  id,
  value,
  onChange,
  unit,
  min,
  max,
  step = 1,
  disabled,
  label,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  unit: string;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  /** For a field with no visible label of its own. */
  label?: string;
}) {
  useLocale();
  const fallback = useId();
  return (
    <div
      className={cn(
        'flex h-10 items-center overflow-hidden rounded-xl border border-border bg-card transition-colors focus-within:border-forest-600 focus-within:ring-2 focus-within:ring-forest-600/15',
        disabled && 'opacity-60'
      )}
    >
      <input
        id={id ?? fallback}
        type="number"
        inputMode="decimal"
        value={value}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange(e.target.value)}
        className="h-full w-24 bg-transparent px-3 text-right font-sans text-[0.9375rem] font-semibold tabular text-foreground outline-none [appearance:textfield] disabled:cursor-not-allowed [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <span className="flex h-full min-w-[3.25rem] items-center justify-center border-l border-border bg-muted/60 px-2.5 font-sans text-[0.75rem] font-semibold text-muted-foreground">
        {unit}
      </span>
    </div>
  );
}

/** On or off, at a glance: green when the rule applies, neutral when it does not. */
export function StatusPill({ on, onLabel, offLabel }: { on: boolean; onLabel: string; offLabel: string }) {
  useLocale();
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 font-sans text-[0.75rem] font-bold',
        on ? 'bg-forest-50 text-forest-800 dark:bg-forest-950 dark:text-forest-200' : 'bg-muted text-muted-foreground'
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', on ? 'bg-forest-600' : 'bg-neutral-400')} />
      {on ? onLabel : offLabel}
    </span>
  );
}

/** A switch for a yes/no setting saved with the rest of the form. */
export function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: (next: boolean) => void; disabled?: boolean; label: string }) {
  useLocale();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60',
        checked ? 'bg-forest-600' : 'bg-neutral-300 dark:bg-neutral-700'
      )}
    >
      <span className={cn('inline-block h-5 w-5 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[22px]' : 'translate-x-[2px]')} />
    </button>
  );
}

/**
 * What the platform does on its own, drawn as it happens: where the clock
 * starts, then each step at its minute — "never" when its delay is 0. Read from
 * the values as typed, so a change shows its effect before it is saved.
 */
export function DelayTimeline({ start, steps }: { start: string; steps: { label: string; minutes: number }[] }) {
  useLocale();
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-2 px-5 py-3.5 sm:px-6" aria-label={t('settings.delays.timelineLabel')}>
      <TimelineStop label={start} at={t('settings.delays.zero')} tone="start" />
      {steps.map((step) => (
        <li key={step.label} className="flex items-center gap-2">
          <span className="h-px w-6 bg-border" aria-hidden />
          <TimelineStop
            label={step.label}
            at={step.minutes > 0 ? t('settings.delays.atMinute', { minutes: step.minutes }) : t('settings.delays.never')}
            tone={step.minutes > 0 ? 'step' : 'off'}
          />
        </li>
      ))}
    </ol>
  );
}

function TimelineStop({ label, at, tone }: { label: string; at: string; tone: 'start' | 'step' | 'off' }) {
  useLocale();
  const body = (
    <span
      className={cn(
        'inline-flex items-center gap-2 rounded-full px-3 py-1 font-sans text-[0.75rem]',
        tone === 'start' && 'bg-muted text-foreground',
        tone === 'step' && 'bg-terracotta-50 text-terracotta-800 dark:bg-terracotta-950 dark:text-terracotta-200',
        tone === 'off' && 'border border-dashed border-border text-muted-foreground'
      )}
    >
      <span className="font-semibold">{label}</span>
      <span className="tabular opacity-80">{at}</span>
    </span>
  );
  return tone === 'start' ? <li>{body}</li> : body;
}
