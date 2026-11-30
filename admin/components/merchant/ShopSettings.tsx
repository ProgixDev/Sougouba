'use client';
import { useState } from 'react';
import { Check, Clock, Copy, LayoutList, MapPin, Pencil, Plus, Store, Timer, Trash2, X } from 'lucide-react';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { Badge, type Tone } from '@/components/ui/Badge';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { ImageField, Switch } from './fields';
import { PortalRow, PortalSection, TextField } from './PortalUi';
import {
  addSection,
  mediaUrl,
  removeSection,
  renameSection,
  uploadShopImage,
  type Shop,
  type ShopHours,
  type ShopPatch,
  type ShopSection,
} from '@/lib/api/merchantCatalog';
import { ApiError } from '@/lib/api/client';
import { failureMessage, parseCount } from '@/lib/merchantForm';
import { cn } from '@/lib/cn';
import { intlLocale, t, useLocale } from '@/lib/i18n';

/**
 * What a shop owner sets about the shop itself — what customers read about
 * it, when it is open, the shelves its products are sorted on — and the
 * preview of the shop's page those settings make.
 *
 * The storefront and the hours are a draft until saved, together, from the
 * page's save bar; the shelves are written as they are changed, since each one
 * is a thing products are filed on.
 */

// ── the storefront, as typed ────────────────────────────────────────────────

export interface InfoDraft {
  name: string;
  specialty: string;
  eta: string;
  halal: boolean;
  cover: string;
}
export type InfoErrors = { name?: string; specialty?: string; eta?: string };

export const infoDraftOf = (shop: Shop): InfoDraft => ({
  name: shop.name,
  specialty: shop.specialtyFr,
  eta: String(shop.deliveryEtaMin),
  halal: shop.isHalalCertified,
  cover: shop.coverUrl,
});

export const infoDirty = (shop: Shop, draft: InfoDraft) =>
  draft.name !== shop.name ||
  draft.specialty !== shop.specialtyFr ||
  draft.eta !== String(shop.deliveryEtaMin) ||
  draft.halal !== shop.isHalalCertified ||
  draft.cover !== shop.coverUrl;

/** Only what changed — the API refuses an empty patch, and an untouched field has no business being rewritten — or what is wrong. */
export function infoPatch(shop: Shop, draft: InfoDraft): { patch: ShopPatch } | { errors: InfoErrors } {
  const errors: InfoErrors = {};
  const minutes = parseCount(draft.eta);
  const name = draft.name.trim();
  const specialty = draft.specialty.trim();
  if (name.length < 2) errors.name = t('portalShop.info.errors.name');
  if (specialty.length < 3 || specialty.length > 40) errors.specialty = t('portalShop.info.errors.specialty');
  if (minutes === null || minutes < 10 || minutes > 180) errors.eta = t('portalShop.info.errors.eta');
  if (Object.keys(errors).length > 0 || minutes === null) return { errors };

  const patch: ShopPatch = {};
  if (name !== shop.name) patch.name = name;
  if (specialty !== shop.specialtyFr) patch.specialtyFr = specialty;
  if (minutes !== shop.deliveryEtaMin) patch.deliveryEtaMin = minutes;
  if (draft.halal !== shop.isHalalCertified) patch.isHalalCertified = draft.halal;
  if (draft.cover !== shop.coverUrl) patch.coverUrl = draft.cover;
  return { patch };
}

// ── the week ────────────────────────────────────────────────────────────────

/** Monday first, the way a week is read here; the numbers are `Date.getDay()`'s, where Sunday is 0. */
export const WEEK_DAYS = [1, 2, 3, 4, 5, 6, 0] as const;
const DEFAULT_OPEN = '09:00';
const DEFAULT_CLOSE = '18:00';
const isClock = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const minutesOf = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

/** « Lundi », "Monday": read at each call, in the language in force. */
export function dayName(day: number): string {
  const weekday = new Intl.DateTimeFormat(intlLocale, { weekday: 'long', timeZone: 'UTC' });
  // 7 January 2024 was a Sunday, so that week's dates fall on `Date.getDay()`'s numbers.
  const name = weekday.format(new Date(Date.UTC(2024, 0, 7 + day)));
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** « 20 h », "8:00 PM": an hour of the day in the reader's language. */
function clockLabel(clock: string): string {
  const [h, m] = [Number(clock.slice(0, 2)), Number(clock.slice(3, 5))];
  return new Intl.DateTimeFormat(intlLocale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1, h, m)));
}

/** All seven days: a day the shop never listed is closed, with times ready for when it opens. */
export function fullWeek(hours: ShopHours[]): ShopHours[] {
  return WEEK_DAYS.map((day) => {
    const listed = hours.find((h) => h.day === day);
    return listed
      ? { day, open: listed.open.slice(0, 5), close: listed.close.slice(0, 5), closed: Boolean(listed.closed) }
      : { day, open: DEFAULT_OPEN, close: DEFAULT_CLOSE, closed: true };
  });
}

export const hoursDirty = (shop: Shop, week: ShopHours[]) => JSON.stringify(fullWeek(shop.hours)) !== JSON.stringify(week);

/** The week ready to send, or the days whose hours do not make sense. A closed day's hidden times are reset, not refused. */
export function checkHours(week: ShopHours[]): { week: ShopHours[] } | { bad: number[] } {
  const cleaned = week.map((row) =>
    row.closed && !(isClock(row.open) && isClock(row.close)) ? { ...row, open: DEFAULT_OPEN, close: DEFAULT_CLOSE } : row
  );
  const bad = cleaned.filter((row) => !row.closed && !(isClock(row.open) && isClock(row.close) && row.open < row.close)).map((row) => row.day);
  return bad.length > 0 ? { bad } : { week: cleaned };
}

/** The shop's own clock: customers order on Montréal time, wherever the owner happens to be reading from. */
function montrealNow(): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Toronto', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  // i18n-ignore: the names `en-US` formatting gives, read back as numbers — never shown.
  return { day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday')), minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

/** Open now and until when, or when it opens next — what a customer opening the shop's page reads. */
function openState(week: ShopHours[]): { open: boolean; label: string } {
  const now = montrealNow();
  const valid = (row: ShopHours) => !row.closed && isClock(row.open) && isClock(row.close) && row.open < row.close;
  const today = week.find((row) => row.day === now.day);
  if (today && valid(today) && now.minutes >= minutesOf(today.open) && now.minutes < minutesOf(today.close)) {
    return { open: true, label: t('portalShop.hero.openUntil', { time: clockLabel(today.close) }) };
  }
  for (let ahead = 0; ahead < 7; ahead++) {
    const day = (now.day + ahead) % 7;
    const row = week.find((r) => r.day === day);
    if (!row || !valid(row)) continue;
    if (ahead === 0 && now.minutes >= minutesOf(row.open)) continue;
    const time = clockLabel(row.open);
    if (ahead === 0) return { open: false, label: t('portalShop.hero.opensAt', { time }) };
    if (ahead === 1) return { open: false, label: t('portalShop.hero.opensTomorrow', { time }) };
    return { open: false, label: t('portalShop.hero.opensOn', { day: dayName(day).toLowerCase(), time }) };
  }
  return { open: false, label: t('portalShop.hero.closedAllWeek') };
}

// ── the preview ─────────────────────────────────────────────────────────────

const STATUS_TONE: Record<Shop['status'], Tone> = {
  approved: 'success',
  pending: 'warning',
  changes_requested: 'warning',
  suspended: 'destructive',
  rejected: 'destructive',
  subscription_hold: 'destructive',
};

/**
 * The shop's page as a customer meets it — cover, name, what it sells, whether
 * it is open — drawn from what is being typed, so a change is seen before it
 * is saved.
 */
export function StorefrontHero({ shop, draft, week }: { shop: Shop; draft: InfoDraft; week: ShopHours[] }) {
  useLocale();
  const cover = mediaUrl(draft.cover);
  const name = draft.name.trim() || shop.name;
  const state = openState(week);
  const minutes = parseCount(draft.eta);
  return (
    <section aria-label={t('portalShop.hero.label')} className="overflow-hidden rounded-card bg-card shadow-card">
      <div className="relative h-36 bg-gradient-to-br from-forest-600 to-forest-800 sm:h-44">
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cover} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center text-white/40">
            <Store size={44} strokeWidth={1.4} />
          </div>
        )}
        <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/35 to-transparent" />
        <span className="absolute right-3 top-3 rounded-full bg-black/45 px-2.5 py-1 font-sans text-[0.6875rem] font-semibold text-white backdrop-blur">
          {t('portalShop.hero.preview')}
        </span>
      </div>
      <div className="flex flex-col gap-4 px-5 pb-5 sm:px-6">
        <div className="flex min-w-0 items-end gap-4">
          <div className="-mt-9 flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-2xl border-4 border-card bg-gradient-to-br from-terracotta-500 to-terracotta-700 font-display text-[1.5rem] font-bold text-white shadow-card">
            {initials(name)}
          </div>
          <div className="min-w-0 pt-3">
            <Text as="p" variant="title" className="truncate">
              {name}
            </Text>
            <Text variant="body" tone="muted" className="truncate">
              {(draft.specialty.trim() || shop.specialtyFr) + ' · ' + t(`portalShop.hero.type.${shop.vendorType}`)}
            </Text>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS_TONE[shop.status]}>{t(`portalShop.hero.status.${shop.status}`)}</Badge>
          <Pill>
            <span className={cn('h-2 w-2 rounded-full', state.open ? 'bg-forest-500' : 'bg-neutral-400')} />
            {state.label}
          </Pill>
          {minutes !== null && minutes > 0 && (
            <Pill>
              <Timer size={13} />
              {t('portalShop.hero.eta', { minutes })}
            </Pill>
          )}
          {draft.halal && <Pill>{t('portalShop.hero.halal')}</Pill>}
          <Pill>
            <MapPin size={13} />
            {shop.address.street}, {shop.address.city}
          </Pill>
        </div>
      </div>
    </section>
  );
}

function Pill({ children }: { children: React.ReactNode }) {
  useLocale();
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 font-sans text-[0.75rem] font-medium text-foreground">
      {children}
    </span>
  );
}

function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || '?';
}

// ── what customers read ─────────────────────────────────────────────────────

export function StorefrontSection({
  draft,
  errors,
  onChange,
}: {
  draft: InfoDraft;
  errors: InfoErrors;
  onChange: (draft: InfoDraft) => void;
}) {
  useLocale();
  const set = <K extends keyof InfoDraft>(key: K, value: InfoDraft[K]) => onChange({ ...draft, [key]: value });
  return (
    <PortalSection icon={Store} title={t('portalShop.info.title')} subtitle={t('portalShop.info.subtitle')} rows>
      <PortalRow label={t('portalShop.info.cover')} hint={t('portalShop.info.coverHelper')}>
        <ImageField label={t('portalShop.info.cover')} hideLabel value={draft.cover} upload={uploadShopImage} onChange={(path) => set('cover', path)} aspect="aspect-[16/9]" previewClassName="w-44" helper="" />
      </PortalRow>
      <PortalRow label={t('portalShop.info.name')} htmlFor="shop-name">
        <TextField id="shop-name" label={t('portalShop.info.name')} hideLabel value={draft.name} error={errors.name} onChange={(v) => set('name', v)} maxLength={60} />
      </PortalRow>
      <PortalRow label={t('portalShop.info.specialty')} hint={t('portalShop.info.specialtyHelper')} htmlFor="shop-specialty">
        <TextField id="shop-specialty" label={t('portalShop.info.specialty')} hideLabel value={draft.specialty} error={errors.specialty} onChange={(v) => set('specialty', v)} maxLength={40} />
      </PortalRow>
      <PortalRow label={t('portalShop.info.etaLabel')} hint={t('portalShop.info.etaHelper')} htmlFor="shop-eta">
        <TextField
          id="shop-eta"
          label={t('portalShop.info.etaLabel')}
          hideLabel
          value={draft.eta}
          error={errors.eta}
          onChange={(v) => set('eta', v)}
          inputMode="numeric"
          unit={t('portalShop.info.minutes')}
          align="right"
          className="sm:max-w-[11rem]"
        />
      </PortalRow>
      <PortalRow label={t('portalShop.info.halal')} hint={t('portalShop.info.halalHint')}>
        <Switch checked={draft.halal} onChange={(on) => set('halal', on)} label={t('portalShop.info.halal')} />
      </PortalRow>
    </PortalSection>
  );
}

// ── opening hours ───────────────────────────────────────────────────────────

const DAY_START = 6 * 60;
const DAY_END = 24 * 60;

export function HoursSection({
  week,
  badDays,
  onChange,
}: {
  week: ShopHours[];
  badDays: number[];
  onChange: (week: ShopHours[]) => void;
}) {
  useLocale();
  const today = montrealNow().day;
  const setDay = (day: number, patch: Partial<ShopHours>) => onChange(week.map((row) => (row.day === day ? { ...row, ...patch } : row)));
  const copyMonday = () => {
    const monday = week.find((row) => row.day === 1);
    if (monday) onChange(week.map((row) => ({ ...row, open: monday.open, close: monday.close, closed: monday.closed })));
  };

  const openDays = week.filter((row) => !row.closed);
  const hours = openDays.reduce((sum, row) => (isClock(row.open) && isClock(row.close) && row.open < row.close ? sum + (minutesOf(row.close) - minutesOf(row.open)) : sum), 0) / 60;

  const timeInput =
    'h-10 w-[8rem] rounded-lg border-[1.5px] border-border-strong bg-card px-2.5 font-sans text-[0.875rem] tabular text-foreground outline-none focus:border-primary';

  return (
    <PortalSection
      icon={Clock}
      title={t('portalShop.hours.title')}
      subtitle={t('portalShop.hours.subtitle')}
      aside={
        <Button variant="outline" size="sm" onClick={copyMonday}>
          <Copy size={14} /> {t('portalShop.hours.copyMonday')}
        </Button>
      }
      rows
    >
      {week.map((row) => {
        const name = dayName(row.day);
        const bad = badDays.includes(row.day);
        const shown = !row.closed && isClock(row.open) && isClock(row.close) && row.open < row.close;
        const left = shown ? ((Math.max(minutesOf(row.open), DAY_START) - DAY_START) / (DAY_END - DAY_START)) * 100 : 0;
        const right = shown ? ((Math.min(minutesOf(row.close), DAY_END) - DAY_START) / (DAY_END - DAY_START)) * 100 : 0;
        return (
          <div key={row.day} className={cn('grid grid-cols-1 items-center gap-3 px-5 py-3.5 sm:px-6 md:grid-cols-[10rem_18.5rem_minmax(0,1fr)]', row.day === today && 'bg-forest-50/50 dark:bg-forest-950/40')}>
            <div className="flex items-center gap-3">
              <Switch checked={!row.closed} onChange={(open) => setDay(row.day, { closed: !open })} label={t('portalShop.hours.openSwitch', { day: name })} />
              <span className="flex flex-col leading-tight">
                <span className="font-sans text-[0.875rem] font-semibold text-foreground">{name}</span>
                {row.day === today && <span className="font-sans text-[0.6875rem] font-semibold text-primary">{t('portalShop.hours.today')}</span>}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {row.closed ? (
                <span className="font-sans text-[0.8125rem] text-muted-foreground">{t('portalShop.hours.closed')}</span>
              ) : (
                <>
                  <input type="time" aria-label={t('portalShop.hours.opening', { day: name })} value={row.open} onChange={(e) => setDay(row.day, { open: e.target.value })} className={timeInput} />
                  <span className="font-sans text-[0.8125rem] text-muted-foreground">{t('portalShop.hours.to')}</span>
                  <input
                    type="time"
                    aria-label={t('portalShop.hours.closing', { day: name })}
                    value={row.close}
                    onChange={(e) => setDay(row.day, { close: e.target.value })}
                    className={cn(timeInput, bad && 'border-destructive')}
                  />
                </>
              )}
              {bad && (
                <span role="alert" className="font-sans text-[0.75rem] text-destructive">
                  {t('portalShop.hours.invalid')}
                </span>
              )}
            </div>
            {/* The day at a glance, from 6 h to midnight. */}
            <div className="relative hidden h-2.5 rounded-full bg-muted md:block" aria-hidden>
              {shown && <span className="absolute inset-y-0 rounded-full bg-forest-500/80" style={{ left: `${left}%`, width: `${Math.max(right - left, 1.5)}%` }} />}
            </div>
          </div>
        );
      })}
      {/* The week in one line, and the scale of the bars above. */}
      <div className="grid grid-cols-1 items-center gap-3 bg-muted/40 px-5 py-3 sm:px-6 md:grid-cols-[10rem_18.5rem_minmax(0,1fr)]">
        <Text variant="caption" tone={openDays.length === 0 ? 'destructive' : 'muted'} className="font-medium md:col-span-2">
          {openDays.length === 0
            ? t('portalShop.hours.summaryClosed')
            : t('portalShop.hours.summary', { count: openDays.length, hours: Math.round(hours * 10) / 10 })}
        </Text>
        <div className="hidden justify-between font-sans text-[0.6875rem] text-muted-foreground tabular md:flex">
          {['06:00', '12:00', '18:00', '00:00'].map((clock) => (
            <span key={clock}>{clockLabel(clock)}</span>
          ))}
        </div>
      </div>
    </PortalSection>
  );
}

// ── shelves ─────────────────────────────────────────────────────────────────

export function ShelvesSection({ shop, onChanged }: { shop: Shop; onChanged: (sections: ShopSection[]) => void }) {
  useLocale();
  const toast = useToast();
  const words = shop.vendorType === 'restaurant' ? 'menu' : 'shelves';
  const [adding, setAdding] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<ShopSection | null>(null);

  const sections = [...shop.sections].sort((a, b) => a.position - b.position);
  const validName = (name: string) => name.trim().length >= 1 && name.trim().length <= 40;

  async function add(event: React.FormEvent) {
    event.preventDefault();
    if (!validName(adding)) return;
    setBusy(true);
    try {
      const created = await addSection(adding.trim());
      onChanged([...shop.sections, created]);
      setAdding('');
    } catch (error) {
      toast('error', failureMessage(error, t('portalShop.sections.addFailed')));
    } finally {
      setBusy(false);
    }
  }

  async function rename() {
    if (!editing || !validName(editing.name)) return;
    setBusy(true);
    try {
      const updated = await renameSection(editing.id, editing.name.trim());
      onChanged(shop.sections.map((section) => (section.id === updated.id ? updated : section)));
      setEditing(null);
    } catch (error) {
      toast('error', failureMessage(error, t('portalShop.sections.renameFailed')));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!removing) return;
    setBusy(true);
    try {
      await removeSection(removing.id);
      onChanged(shop.sections.filter((section) => section.id !== removing.id));
    } catch (error) {
      // The API refuses to delete a shelf that still holds products.
      toast(
        'error',
        error instanceof ApiError && error.status === 403 ? t('portalShop.sections.notEmpty') : failureMessage(error, t('portalShop.sections.removeFailed'))
      );
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  }

  return (
    <PortalSection
      icon={LayoutList}
      title={t(`portalShop.sections.${words}.title`)}
      subtitle={t(`portalShop.sections.${words}.intro`)}
      aside={<Badge tone="neutral">{t(`portalShop.sections.${words}.count`, { count: sections.length })}</Badge>}
      rows
    >
      {sections.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
            <LayoutList size={22} />
          </div>
          <Text variant="body" tone="muted" className="max-w-sm">
            {t(`portalShop.sections.${words}.empty`)}
          </Text>
        </div>
      ) : (
        sections.map((section, index) => (
          <div key={section.id} className="flex items-center gap-3 px-5 py-3 sm:px-6">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted font-sans text-[0.75rem] font-bold tabular text-muted-foreground">
              {index + 1}
            </span>
            {editing?.id === section.id ? (
              <>
                <input
                  autoFocus
                  value={editing.name}
                  maxLength={40}
                  aria-label={t(`portalShop.sections.${words}.nameLabel`)}
                  onChange={(e) => setEditing({ id: section.id, name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void rename();
                    if (e.key === 'Escape') setEditing(null);
                  }}
                  className="h-10 min-w-0 flex-1 rounded-lg border-[1.5px] border-primary bg-card px-3 font-sans text-[0.875rem] text-foreground outline-none"
                />
                <IconButton label={t('portalShop.sections.saveName')} onClick={() => void rename()} disabled={busy || !validName(editing.name)} filled>
                  <Check size={16} />
                </IconButton>
                <IconButton label={t('common.actions.cancel')} onClick={() => setEditing(null)} disabled={busy}>
                  <X size={16} />
                </IconButton>
              </>
            ) : (
              <>
                <span className="min-w-0 flex-1 truncate font-sans text-[0.9375rem] font-semibold text-foreground">{section.nameFr}</span>
                <IconButton label={t('portalShop.sections.rename', { name: section.nameFr })} onClick={() => setEditing({ id: section.id, name: section.nameFr })} disabled={busy}>
                  <Pencil size={15} />
                </IconButton>
                <IconButton label={t('portalShop.sections.remove', { name: section.nameFr })} onClick={() => setRemoving(section)} disabled={busy}>
                  <Trash2 size={15} />
                </IconButton>
              </>
            )}
          </div>
        ))
      )}

      <form onSubmit={add} className="flex flex-wrap items-end gap-3 bg-muted/40 px-5 py-4 sm:px-6">
        <TextField
          label={t(`portalShop.sections.${words}.newLabel`)}
          value={adding}
          onChange={setAdding}
          maxLength={40}
          placeholder={t(`portalShop.sections.${words}.placeholder`)}
          className="min-w-0 flex-1 sm:max-w-sm"
        />
        <Button type="submit" variant="primary" disabled={busy || !validName(adding)}>
          <Plus size={16} /> {t('common.actions.add')}
        </Button>
      </form>

      <ConfirmDialog
        open={removing !== null}
        title={t('portalShop.sections.removeTitle', { name: removing?.nameFr ?? '' })}
        description={t(`portalShop.sections.${words}.removeBody`)}
        confirmLabel={t('common.actions.delete')}
        tone="destructive"
        busy={busy}
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      />
    </PortalSection>
  );
}

function IconButton({
  label,
  filled,
  children,
  ...rest
}: { label: string; filled?: boolean; children: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  useLocale();
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors disabled:pointer-events-none disabled:opacity-40',
        filled ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
