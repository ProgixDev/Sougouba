'use client';
import { useEffect, useState } from 'react';
import { Bike, Save } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useToast } from '@/components/Toast';
import { updateSettings } from '@/lib/api/settings';
import { t, useLocale } from '@/lib/i18n';
import type { PlatformSettings } from '@/lib/types';
import { NumberField, SettingRow, SettingsSection } from './SettingsUi';

interface Draft {
  base: string;
  perKm: string;
  perMin: string;
  pickupMax: string;
}

function toDraft(settings: PlatformSettings): Draft {
  return {
    base: String(settings.courierBaseFareCad ?? 0),
    perKm: String(settings.courierPerKmCad ?? 0),
    perMin: String(settings.courierPerMinCad ?? 0),
    pickupMax: String(settings.courierPickupMaxKm ?? 0),
  };
}

/** A rate as the API takes it, or null when it is not a price within its limit. */
function rate(value: string, max: number): number | null {
  const n = Number(value.replace(',', '.'));
  return value.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= max ? n : null;
}

/**
 * What a courier is paid for a run, before the tip (migration 0078): a flat
 * part, a part per road kilometre from the shop to the customer, a part per
 * minute of driving with traffic.
 *
 * While the fee is by bands, the kilometres and minutes to the shop are paid
 * at the same rates on top (migration 0080) — Sougouba's cost — up to the
 * ceiling set here (migration 0081): a courier farther away is paid what that
 * distance pays, and 0 pays no trip to the shop at all. The field is not
 * offered while the customer pays the courier's fare, where that trip is not
 * paid.
 *
 * It is also the customer's delivery fee while "the courier's fare" is the way
 * in force (`DeliveryFeesCard`) — so a change here then moves what customers
 * pay as well. Orders already placed keep the fare they were priced with.
 */
export function CourierRatesCard({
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
  const [draft, setDraft] = useState<Draft>(() => toDraft(settings));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDraft(toDraft(settings));
    // Only when the saved rates move, not on every render of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.courierBaseFareCad, settings.courierPerKmCad, settings.courierPerMinCad, settings.courierPickupMaxKm]);

  const base = rate(draft.base, 100);
  const perKm = rate(draft.perKm, 20);
  const perMin = rate(draft.perMin, 10);
  // Absent from an API older than migration 0081: the ceiling is then not offered, nor sent.
  const pickupKnown = settings.courierPickupMaxKm !== undefined;
  const pickupMax = rate(draft.pickupMax, 100);
  const valid = base !== null && perKm !== null && perMin !== null && (!pickupKnown || pickupMax !== null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(settings));
  const customersPayIt = settings.deliveryFeeMode === 'courier_fare';
  // The trip to the shop is paid while the fee is by bands and the ceiling leaves something to pay.
  const pickupPaid = !customersPayIt && (settings.courierPickupMaxKm ?? 1) > 0;

  async function save() {
    if (base === null || perKm === null || perMin === null) return;
    if (pickupKnown && pickupMax === null) return;
    setBusy(true);
    try {
      onSaved(
        await updateSettings({
          courierBaseFareCad: base,
          courierPerKmCad: perKm,
          courierPerMinCad: perMin,
          ...(pickupKnown && pickupMax !== null ? { courierPickupMaxKm: pickupMax } : {}),
        })
      );
      toast('success', t('settings.courierRates.saved'));
    } catch (error) {
      toast('error', error instanceof Error ? error.message : t('settings.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  const disabled = !canManage || busy;

  return (
    <SettingsSection
      icon={Bike}
      title={t('settings.courierRates.title')}
      subtitle={customersPayIt ? t('settings.courierRates.introFare') : t('settings.courierRates.introBands')}
    >
      <SettingRow label={t('settings.courierRates.base')} hint={t('settings.courierRates.baseHint')} htmlFor="setting-courierBaseFareCad">
        <NumberField id="setting-courierBaseFareCad" value={draft.base} onChange={(v) => setDraft((d) => ({ ...d, base: v }))} unit={t('settings.units.cad')} step={0.05} min={0} max={100} disabled={disabled} />
      </SettingRow>
      <SettingRow label={t('settings.courierRates.perKm')} hint={t(pickupPaid ? 'settings.courierRates.perKmHintBands' : 'settings.courierRates.perKmHint')} htmlFor="setting-courierPerKmCad">
        <NumberField id="setting-courierPerKmCad" value={draft.perKm} onChange={(v) => setDraft((d) => ({ ...d, perKm: v }))} unit={t('settings.units.cadPerKm')} step={0.05} min={0} max={20} disabled={disabled} />
      </SettingRow>
      <SettingRow label={t('settings.courierRates.perMin')} hint={t(pickupPaid ? 'settings.courierRates.perMinHintBands' : 'settings.courierRates.perMinHint')} htmlFor="setting-courierPerMinCad">
        <NumberField id="setting-courierPerMinCad" value={draft.perMin} onChange={(v) => setDraft((d) => ({ ...d, perMin: v }))} unit={t('settings.units.cadPerMin')} step={0.05} min={0} max={10} disabled={disabled} />
      </SettingRow>
      {pickupKnown && !customersPayIt && (
        <SettingRow label={t('settings.courierRates.pickupMax')} hint={t('settings.courierRates.pickupMaxHint')} htmlFor="setting-courierPickupMaxKm">
          <NumberField id="setting-courierPickupMaxKm" value={draft.pickupMax} onChange={(v) => setDraft((d) => ({ ...d, pickupMax: v }))} unit={t('settings.units.km')} step={0.5} min={0} max={100} disabled={disabled} />
        </SettingRow>
      )}
      {canManage && (
        <div className="flex items-center justify-end gap-3 px-5 py-4 sm:px-6">
          {dirty && !valid && (
            <Text variant="caption" className="text-destructive">
              {t('settings.courierRates.bad')}
            </Text>
          )}
          <Button variant="primary" size="sm" onClick={save} disabled={!dirty || !valid || busy}>
            <Save size={15} />
            {t('settings.courierRates.save')}
          </Button>
        </div>
      )}
    </SettingsSection>
  );
}
