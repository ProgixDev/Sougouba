'use client';
import { useEffect, useState } from 'react';
import { Plus, Save, Trash2, Truck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useToast } from '@/components/Toast';
import { updateSettings } from '@/lib/api/settings';
import { t, useLocale } from '@/lib/i18n';
import type { DeliveryFeeTier, PlatformSettings } from '@/lib/types';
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

/**
 * The delivery fee a shopper pays, by road distance from the shop
 * (migration 0076). Nearest band first; the last has no upper limit. Saved on
 * its own: every quote and every order placed after it is priced on the new
 * grid, and the apps show it from the next time they ask.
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
  const [drafts, setDrafts] = useState<Draft[]>(() => toDraft(saved));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDrafts(toDraft(settings.deliveryFeeTiers ?? []));
  }, [settings.deliveryFeeTiers]);

  const parsed = parse(drafts);
  const dirty = JSON.stringify(toDraft(saved)) !== JSON.stringify(drafts);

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
    if ('error' in parsed) return;
    setBusy(true);
    try {
      onSaved(await updateSettings({ deliveryFeeTiers: parsed.tiers }));
      toast('success', t('settings.deliveryFees.saved'));
    } catch (error) {
      toast('error', error instanceof Error ? error.message : t('settings.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  const disabled = !canManage || busy;

  return (
    <SettingsSection icon={Truck} title={t('settings.deliveryFees.title')} subtitle={t('settings.deliveryFees.intro')}>
      {drafts.map((draft, index) => {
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
      {canManage && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
          <Button variant="outline" size="sm" onClick={addBand} disabled={disabled || drafts.length >= 10}>
            <Plus size={15} />
            {t('settings.deliveryFees.add')}
          </Button>
          <div className="flex items-center gap-3">
            {dirty && 'error' in parsed && (
              <Text variant="caption" className="text-destructive">
                {parsed.error}
              </Text>
            )}
            <Button variant="primary" size="sm" onClick={save} disabled={!dirty || 'error' in parsed || busy}>
              <Save size={15} />
              {t('settings.deliveryFees.save')}
            </Button>
          </div>
        </div>
      )}
    </SettingsSection>
  );
}
