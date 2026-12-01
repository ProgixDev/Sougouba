'use client';
import { useEffect, useState } from 'react';
import { Plus, Save, Trash2, Truck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { updateSettings } from '@/lib/api/settings';
import { cn } from '@/lib/cn';
import { formatCad } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';
import type { DeliveryFeeMode, DeliveryFeeTier, PlatformSettings } from '@/lib/types';
import { NumberField, SettingsSection } from './SettingsUi';

/** A band as typed: strings, so a field can be empty while it is being edited. */
interface Draft {
  maxKm: string;
  feeCad: string;
}

function toDraft(tiers: DeliveryFeeTier[]): Draft[] {
  return tiers.map((tier) => ({ maxKm: tier.maxKm === null ? '' : String(tier.maxKm), feeCad: String(tier.feeCad) }));
}

/** The bands as the API takes them, or why they cannot be saved. */
function parse(drafts: Draft[]): { tiers: DeliveryFeeTier[] } | { error: string } {
  const tiers: DeliveryFeeTier[] = [];
  for (const [i, draft] of drafts.entries()) {
    const last = i === drafts.length - 1;
    const feeCad = Number(draft.feeCad.replace(',', '.'));
    if (draft.feeCad.trim() === '' || !Number.isFinite(feeCad) || feeCad < 0 || feeCad > 100) {
      return { error: t('settings.deliveryFees.badFee') };
    }
    if (last) {
      tiers.push({ maxKm: null, feeCad });
      continue;
    }
    const maxKm = Number(draft.maxKm.replace(',', '.'));
    if (draft.maxKm.trim() === '' || !Number.isFinite(maxKm) || maxKm <= 0 || maxKm > 500) {
      return { error: t('settings.deliveryFees.badKm') };
    }
    const previous = tiers.at(-1)?.maxKm ?? 0;
    if (maxKm <= previous) return { error: t('settings.deliveryFees.notAscending') };
    tiers.push({ maxKm, feeCad });
  }
  return { tiers };
}

/** Runs the fare is shown on, so the price of a kilometre and of a minute can be seen: km, minutes of driving. */
const EXAMPLES: [number, number][] = [
  [2, 6],
  [5, 15],
  [12, 30],
  [20, 45],
];

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The delivery fee a shopper pays, one of two ways (migrations 0076, 0078):
 *
 * - **bands** — a fixed fee per band of road distance from the shop. Nearest
 *   band first; the last has no upper limit. The courier is paid their own
 *   fare and their way to the shop (migration 0080), and Sougouba covers the
 *   difference.
 * - **courier fare** — the shopper pays exactly what the courier is paid: a
 *   flat part, a part per road kilometre, a part per minute of driving. The
 *   rates are the card below (`CourierRatesCard`).
 *
 * Saved on its own: every quote and every order placed after it is priced the
 * new way, and the apps show it from the next time they ask. Switching from one
 * way to the other moves every delivery price at once, so it is confirmed.
 */
export function DeliveryFeesCard({
  settings,
  canManage,
  onSaved,
}: {
  settings: PlatformSettings;
  canManage: boolean;
  onSaved: (settings: PlatformSettings) => void;
}) {
  useLocale();
  const toast = useToast();
  const saved = settings.deliveryFeeTiers ?? [];
  // Absent from an API older than migration 0078: only the bands exist, and the choice is not offered.
  const modeKnown = settings.deliveryFeeMode !== undefined;
  const savedMode: DeliveryFeeMode = settings.deliveryFeeMode ?? 'bands';
  const [mode, setMode] = useState<DeliveryFeeMode>(savedMode);
  const [drafts, setDrafts] = useState<Draft[]>(() => toDraft(saved));
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    setDrafts(toDraft(settings.deliveryFeeTiers ?? []));
    setMode(settings.deliveryFeeMode ?? 'bands');
  }, [settings.deliveryFeeTiers, settings.deliveryFeeMode]);

  const parsed = parse(drafts);
  const bandsDirty = JSON.stringify(toDraft(saved)) !== JSON.stringify(drafts);
  const modeDirty = mode !== savedMode;
  // The bands are only saved, and only have to be right, while they are the way in force.
  const blocked = mode === 'bands' && 'error' in parsed;
  const dirty = modeDirty || (mode === 'bands' && bandsDirty);

  const base = settings.courierBaseFareCad ?? 0;
  const perKm = settings.courierPerKmCad ?? 0;
  const perMin = settings.courierPerMinCad ?? 0;
  const fare = (km: number, minutes: number) => round2(base + km * perKm + minutes * perMin);

  function set(index: number, patch: Partial<Draft>) {
    setDrafts((all) => all.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  }

  /** A new band just before the open-ended one, a few kilometres past the one before it. */
  function addBand() {
    setDrafts((all) => {
      const bounded = all.slice(0, -1);
      const lastKm = Number(bounded.at(-1)?.maxKm) || 0;
      const open = all.at(-1) ?? { maxKm: '', feeCad: '0' };
      return [...bounded, { maxKm: String(lastKm + 5), feeCad: open.feeCad }, open];
    });
  }

  function removeBand(index: number) {
    setDrafts((all) => all.filter((_, i) => i !== index));
  }

  async function save() {
    if (blocked) return;
    setBusy(true);
    try {
      onSaved(
        await updateSettings({
          ...(modeDirty ? { deliveryFeeMode: mode } : {}),
          ...(mode === 'bands' && bandsDirty && 'tiers' in parsed ? { deliveryFeeTiers: parsed.tiers } : {}),
        })
      );
      toast('success', modeDirty ? t(`settings.deliveryFees.mode.${mode}.saved`) : t('settings.deliveryFees.saved'));
      setConfirming(false);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : t('settings.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  const disabled = !canManage || busy;

  return (
    <>
      <SettingsSection icon={Truck} title={t('settings.deliveryFees.title')} subtitle={t('settings.deliveryFees.intro')}>
        {modeKnown && (
          <div role="radiogroup" aria-label={t('settings.deliveryFees.mode.label')} className="grid gap-3 px-5 py-4 sm:grid-cols-2 sm:px-6">
            {(['bands', 'courier_fare'] as const).map((option) => {
              const selected = mode === option;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={disabled}
                  onClick={() => setMode(option)}
                  className={cn(
                    'flex items-start gap-3 rounded-2xl border-[1.5px] p-4 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60',
                    selected ? 'border-forest-600 bg-forest-50 dark:bg-forest-950' : 'border-border bg-card hover:border-border-strong'
                  )}
                >
                  <span
                    className={cn(
                      'mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px]',
                      selected ? 'border-forest-600' : 'border-border-strong'
                    )}
                  >
                    {selected && <span className="h-2.5 w-2.5 rounded-full bg-forest-600" />}
                  </span>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2 font-sans text-[0.9375rem] font-semibold text-foreground">
                      {t(`settings.deliveryFees.mode.${option}.title`)}
                      {savedMode === option && (
                        <span className="rounded-full bg-forest-600 px-2 py-0.5 font-sans text-[0.6875rem] font-semibold text-white">
                          {t('settings.deliveryFees.mode.inForce')}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block font-sans text-[0.8125rem] text-muted-foreground">{t(`settings.deliveryFees.mode.${option}.body`)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {mode === 'bands' &&
          drafts.map((draft, index) => {
            const last = index === drafts.length - 1;
            const from = index === 0 ? '0' : drafts[index - 1].maxKm || '…';
            return (
              <div key={index} className="flex flex-wrap items-center gap-3 px-5 py-3 sm:px-6">
                <Text variant="body" className="min-w-[7.5rem] font-semibold tabular">
                  {last ? t('settings.deliveryFees.over', { from }) : t('settings.deliveryFees.from', { from })}
                </Text>
                {!last && (
                  <NumberField
                    value={draft.maxKm}
                    onChange={(maxKm) => set(index, { maxKm })}
                    unit={t('settings.units.km')}
                    step={0.5}
                    min={0}
                    disabled={disabled}
                    label={t('settings.deliveryFees.upTo')}
                  />
                )}
                <div className="ml-auto flex items-center gap-2">
                  <NumberField
                    value={draft.feeCad}
                    onChange={(feeCad) => set(index, { feeCad })}
                    unit={t('settings.units.cad')}
                    step={0.01}
                    min={0}
                    disabled={disabled}
                    label={t('settings.deliveryFees.fee')}
                  />
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => removeBand(index)}
                      disabled={disabled || last || drafts.length <= 1}
                      aria-label={t('settings.deliveryFees.remove')}
                      title={t('settings.deliveryFees.remove')}
                      className="flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-destructive disabled:invisible"
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

        {mode === 'courier_fare' && (
          <div className="px-5 py-4 sm:px-6" data-fare-examples>
            <Text variant="body" className="font-semibold">
              {t('settings.deliveryFees.fare.formula', {
                base: formatCad(base),
                perKm: formatCad(perKm),
                perMin: formatCad(perMin),
              })}
            </Text>
            <Text variant="caption" tone="muted" className="mt-0.5 max-w-[65ch]">
              {t('settings.deliveryFees.fare.hint')}
            </Text>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {EXAMPLES.map(([km, minutes]) => (
                <div key={km} className="rounded-xl bg-muted/60 px-3 py-2.5">
                  <span className="block font-sans text-[0.75rem] text-muted-foreground">{t('settings.deliveryFees.fare.example', { km, minutes })}</span>
                  <span className="block font-sans text-[1rem] font-bold tabular">{formatCad(fare(km, minutes))}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {canManage && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
            {mode === 'bands' ? (
              <Button variant="outline" size="sm" onClick={addBand} disabled={disabled || drafts.length >= 10}>
                <Plus size={15} />
                {t('settings.deliveryFees.add')}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-3">
              {dirty && blocked && 'error' in parsed && (
                <Text variant="caption" className="text-destructive">
                  {parsed.error}
                </Text>
              )}
              <Button variant="primary" size="sm" onClick={() => (modeDirty ? setConfirming(true) : save())} disabled={!dirty || blocked || busy}>
                <Save size={15} />
                {t('settings.deliveryFees.save')}
              </Button>
            </div>
          </div>
        )}
      </SettingsSection>

      <ConfirmDialog
        open={confirming}
        title={t(`settings.deliveryFees.mode.${mode}.confirmTitle`)}
        description={t(`settings.deliveryFees.mode.${mode}.confirmBody`)}
        confirmLabel={t(`settings.deliveryFees.mode.${mode}.confirm`)}
        busy={busy}
        onConfirm={() => save()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
