'use client';
import { useCallback, useEffect, useId, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { AlertTriangle, ChevronDown, Info, Save } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import { t, useLocale } from '@/lib/i18n';

/**
 * The pieces the merchant space's settings-like pages are built from — the
 * same shapes as the back office's « Paramètres » and « Mon compte », so a
 * shop owner and the team read the same kind of page the same way: a card per
 * section with its icon, one line per setting, a side menu between sections,
 * and a bar that holds unsaved changes in view.
 */

/** A card with an icon heading. `rows` draws its children as ruled lines; otherwise they get the card's padding. */
export function PortalSection({
  icon: Icon,
  title,
  subtitle,
  aside,
  rows,
  className,
  children,
}: {
  icon: LucideIcon;
  title: string;
  subtitle?: React.ReactNode;
  aside?: React.ReactNode;
  rows?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  useLocale();
  return (
    <Card as="section" className={cn('overflow-hidden', className)}>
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
      {rows ? <div className="divide-y divide-border">{children}</div> : <div className="p-5 sm:p-6">{children}</div>}
    </Card>
  );
}

/** One setting: what it is on the left, its field on the right; stacked on a phone. */
export function PortalRow({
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
    <div className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] sm:items-center sm:gap-8 sm:px-6">
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="font-sans text-[0.875rem] font-semibold text-foreground">
          {label}
        </label>
        {hint && (
          <Text variant="caption" tone="muted" className="mt-0.5 max-w-[60ch]">
            {hint}
          </Text>
        )}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end">{children}</div>
    </div>
  );
}

export interface MenuItem<K extends string> {
  key: K;
  label: string;
  icon: LucideIcon;
  /** A dot beside the entry: something there is unsaved, or waits on the merchant. */
  dot?: boolean;
}

/** The side menu of a sectioned page — a column on a wide screen, a row of tabs on a phone. */
export function SectionMenu<K extends string>({
  label,
  items,
  current,
  onOpen,
}: {
  label: string;
  items: MenuItem<K>[];
  current: K;
  onOpen: (key: K) => void;
}) {
  useLocale();
  return (
    <nav aria-label={label} className="lg:sticky lg:top-6">
      <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0 lg:pb-0">
        {items.map(({ key, label: text, icon: Icon, dot }) => {
          const active = key === current;
          return (
            <li key={key} className="shrink-0">
              <button
                type="button"
                onClick={() => onOpen(key)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-full px-3.5 py-2 font-sans text-[0.8125rem] font-semibold transition-colors lg:rounded-xl lg:py-2.5',
                  active ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
              >
                <Icon size={16} className={active ? 'text-primary' : undefined} />
                <span className="flex-1 text-left">{text}</span>
                {dot && <span className="h-2 w-2 rounded-full bg-terracotta-500" aria-hidden />}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * Which section of a sectioned page is open, kept in the address
 * (`/merchant/shop#horaires`) so a link — or the guides — can open the right one.
 */
export function useHashSection<K extends string>(keys: readonly K[], initial: K): [K, (key: K) => void] {
  const [section, setSection] = useState<K>(initial);
  useEffect(() => {
    const read = () => {
      const hash = window.location.hash.slice(1) as K;
      if (keys.includes(hash)) setSection(hash);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
    // The keys are a constant of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const open = useCallback((key: K) => {
    setSection(key);
    window.history.replaceState(null, '', `#${key}`);
  }, []);
  return [section, open];
}

/** Held at the foot of the page while something typed is not saved yet — the back office's own bar. */
export function SaveBar({
  title,
  body,
  saving,
  saveLabel,
  onSave,
  onDiscard,
}: {
  title: string;
  body?: string;
  saving: boolean;
  saveLabel?: string;
  onSave: () => void;
  /** Without it, there is nothing to go back to: a new product, say. */
  onDiscard?: () => void;
}) {
  useLocale();
  return (
    <div className="sticky bottom-4 z-30">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-forest-950 px-5 py-3.5 text-white shadow-floating">
        <div className="min-w-0">
          <p className="font-sans text-[0.875rem] font-semibold">{title}</p>
          {body && <p className="font-sans text-[0.75rem] text-white/70">{body}</p>}
        </div>
        <div className="flex gap-2">
          {onDiscard && (
            <button
              type="button"
              onClick={onDiscard}
              disabled={saving}
              className="cursor-pointer rounded-full px-4 py-2 font-sans text-[0.8125rem] font-semibold text-white/80 hover:bg-white/10 hover:text-white disabled:opacity-50"
            >
              {t('portalUi.discard')}
            </button>
          )}
          <Button variant="primary" onClick={onSave} disabled={saving}>
            <Save size={16} /> {saving ? t('portalUi.saving') : saveLabel ?? t('common.actions.save')}
          </Button>
        </div>
      </div>
    </div>
  );
}

const box = (focused: boolean, error?: string) =>
  cn(
    'flex h-11 w-full items-center overflow-hidden rounded-lg border-[1.5px] bg-card transition-[border-color,box-shadow] duration-150',
    error ? 'border-destructive' : focused ? 'border-primary shadow-[0_0_0_4px_rgb(var(--color-ring)/0.12)]' : 'border-border-strong'
  );

/**
 * A text field with its label above — the label is said once and stays put,
 * which a form of short fields reads better than a floating one — and, when
 * the value has one, its unit beside it: « 35 | min », « 5,99 | $ ».
 */
export function TextField({
  id,
  label,
  value,
  onChange,
  error,
  helper,
  unit,
  placeholder,
  inputMode,
  maxLength,
  required,
  align = 'left',
  className,
  hideLabel,
  onKeyDown,
  autoFocus,
}: {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  helper?: React.ReactNode;
  unit?: string;
  placeholder?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  maxLength?: number;
  required?: boolean;
  align?: 'left' | 'right';
  className?: string;
  /** The row already says what the field is: the label is for a screen reader only. */
  hideLabel?: boolean;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  autoFocus?: boolean;
}) {
  useLocale();
  const fallback = useId();
  const fieldId = id ?? fallback;
  const [focused, setFocused] = useState(false);
  return (
    <div className={cn('w-full', className)}>
      {!hideLabel && (
        <label htmlFor={fieldId} className="mb-1.5 block font-sans text-[0.8125rem] font-medium text-foreground">
          {label}
          {required && <span className="ml-0.5 text-destructive">*</span>}
        </label>
      )}
      <div className={box(focused, error)}>
        <input
          id={fieldId}
          value={value}
          placeholder={placeholder}
          inputMode={inputMode}
          maxLength={maxLength}
          aria-invalid={!!error}
          aria-label={hideLabel ? label : undefined}
          autoFocus={autoFocus}
          onKeyDown={onKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => onChange(e.target.value)}
          className={cn(
            'h-full min-w-0 flex-1 bg-transparent px-3.5 font-sans text-[0.9375rem] text-foreground outline-none placeholder:text-muted-foreground/70',
            align === 'right' && 'text-right tabular font-semibold'
          )}
        />
        {unit && (
          <span className="flex h-full min-w-[3rem] items-center justify-center border-l border-border bg-muted/60 px-3 font-sans text-[0.8125rem] font-semibold text-muted-foreground">
            {unit}
          </span>
        )}
      </div>
      {error ? (
        <p role="alert" className="mt-1.5 font-sans text-[0.75rem] text-destructive">
          {error}
        </p>
      ) : helper ? (
        <p className="mt-1.5 font-sans text-[0.75rem] text-muted-foreground">{helper}</p>
      ) : null}
    </div>
  );
}

/** Two to four choices side by side, one of them on — « Pourcentage | Montant fixe ». */
export function Segmented<V extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: V;
  options: { value: V; label: string; icon?: LucideIcon }[];
  onChange: (value: V) => void;
}) {
  useLocale();
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex w-full rounded-full bg-muted p-1">
      {options.map(({ value: option, label: text, icon: Icon }) => {
        const on = option === value;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(option)}
            className={cn(
              'flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 py-2 font-sans text-[0.8125rem] font-semibold transition-colors',
              on ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {Icon && <Icon size={15} />}
            {text}
          </button>
        );
      })}
    </div>
  );
}

/** A small pill to pick a value with one click — « 10 % », « 30 jours ». */
export function Chip({ active, onClick, children }: { active?: boolean; onClick: () => void; children: React.ReactNode }) {
  useLocale();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'cursor-pointer rounded-full border px-3 py-1 font-sans text-[0.75rem] font-semibold transition-colors',
        active ? 'border-primary bg-forest-50 text-forest-800 dark:bg-forest-950 dark:text-forest-100' : 'border-border text-muted-foreground hover:border-border-strong hover:text-foreground'
      )}
    >
      {children}
    </button>
  );
}

const CALLOUT = {
  info: { icon: Info, className: 'border-forest-200 bg-forest-50 text-forest-900 dark:border-forest-800 dark:bg-forest-950 dark:text-forest-100' },
  warning: { icon: AlertTriangle, className: 'border-mustard-200 bg-mustard-50 text-mustard-900 dark:border-mustard-800 dark:bg-mustard-950 dark:text-mustard-100' },
  danger: { icon: AlertTriangle, className: 'border-destructive/30 bg-destructive/5 text-foreground' },
};

/** A sentence that matters more than the text around it, in a coloured box with its icon. */
export function Callout({
  tone = 'info',
  icon,
  title,
  children,
  className,
}: {
  tone?: keyof typeof CALLOUT;
  icon?: LucideIcon;
  title?: string;
  children?: React.ReactNode;
  className?: string;
}) {
  useLocale();
  const Icon = icon ?? CALLOUT[tone].icon;
  return (
    <div className={cn('flex items-start gap-3 rounded-xl border px-4 py-3', CALLOUT[tone].className, className)}>
      <Icon size={17} className={cn('mt-0.5 shrink-0', tone === 'danger' && 'text-destructive')} />
      <div className="min-w-0 font-sans text-[0.8125rem] leading-relaxed">
        {title && <p className="font-semibold">{title}</p>}
        {children}
      </div>
    </div>
  );
}

/** A choice from a list, drawn like `TextField`: its label above, the same box. */
export function SelectInput({
  id,
  label,
  value,
  onChange,
  options,
  placeholder,
  error,
  helper,
  required,
}: {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  error?: string;
  helper?: React.ReactNode;
  required?: boolean;
}) {
  useLocale();
  const fallback = useId();
  const fieldId = id ?? fallback;
  const [focused, setFocused] = useState(false);
  return (
    <div className="w-full">
      <label htmlFor={fieldId} className="mb-1.5 block font-sans text-[0.8125rem] font-medium text-foreground">
        {label}
        {required && <span className="ml-0.5 text-destructive">*</span>}
      </label>
      <div className={cn(box(focused, error), 'relative')}>
        <select
          id={fieldId}
          value={value}
          aria-invalid={!!error}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => onChange(e.target.value)}
          className="h-full w-full cursor-pointer appearance-none bg-transparent pl-3.5 pr-10 font-sans text-[0.9375rem] text-foreground outline-none"
        >
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown size={16} className="pointer-events-none absolute right-3.5 text-muted-foreground" />
      </div>
      {error ? (
        <p role="alert" className="mt-1.5 font-sans text-[0.75rem] text-destructive">
          {error}
        </p>
      ) : helper ? (
        <p className="mt-1.5 font-sans text-[0.75rem] text-muted-foreground">{helper}</p>
      ) : null}
    </div>
  );
}
