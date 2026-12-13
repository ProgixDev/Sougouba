'use client';
import { useEffect, useState } from 'react';
import { MapPinned, Save } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { getServedArea, updateSettings, type ServedAreaCity } from '@/lib/api/settings';
import { t, tMaybe } from '@/lib/i18n';
import type { PlatformSettings } from '@/lib/types';
import { SettingsSection } from './SettingsUi';

/** Canada Post's order, east to west then the territories — the server's own. */
const PROVINCES = ['NL', 'NS', 'PE', 'NB', 'QC', 'ON', 'MB', 'SK', 'AB', 'BC', 'NT', 'NU', 'YT'] as const;

/** A province's name in the interface language; its code if the name is missing. */
const provinceName = (code: string) => tMaybe(`settings.servedProvinces.names.${code}`, code);

/** « Montréal — 2 commerces · 1 en attente · 1 livreur ». */
function cityLine(c: ServedAreaCity): string {
  const parts = [
    c.shops > 0 ? t('settings.servedProvinces.shops', { count: c.shops }) : null,
    c.pendingShops > 0 ? t('settings.servedProvinces.pendingShops', { count: c.pendingShops }) : null,
    c.couriers > 0 ? t('settings.servedProvinces.couriers', { count: c.couriers }) : null,
  ].filter(Boolean);
  return `${c.city} — ${parts.join(' · ')}`;
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((code) => b.includes(code));

/**
 * Where Sougouba delivers (migration 0091): the provinces where a customer,
 * a shop or a courier may save an address, read from the postal code. Québec
 * at launch; ticking another opens it at once, with no new version of the app.
 *
 * Saves on its own, like the payout schedule. Taking a province away asks
 * first: what is already there stays, but no new address is accepted there.
 */
export function ServedProvincesCard({
  settings,
  canManage,
  onSaved,
}: {
  settings: PlatformSettings;
  canManage: boolean;
  onSaved: (settings: PlatformSettings) => void;
}) {
  const toast = useToast();
  const stored = settings.servedProvinces ?? ['QC'];
  const [chosen, setChosen] = useState<string[]>(stored);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    setChosen(settings.servedProvinces ?? ['QC']);
  }, [settings.servedProvinces]);

  // Where shops and couriers already are. Shown only: a server that cannot
  // answer leaves the provinces without their cities, nothing else.
  const [area, setArea] = useState<Record<string, ServedAreaCity[]>>({});
  useEffect(() => {
    let alive = true;
    getServedArea()
      .then((provinces) => {
        if (alive) setArea(Object.fromEntries(provinces.map((p) => [p.code, p.cities])));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const all = PROVINCES.every((code) => chosen.includes(code));
  const dirty = !sameList(chosen, stored);
  const removed = stored.filter((code) => !chosen.includes(code));

  function toggle(code: string) {
    setChosen((current) => (current.includes(code) ? current.filter((c) => c !== code) : [...current, code]));
  }

  async function save() {
    setConfirming(false);
    setBusy(true);
    try {
      const ordered = PROVINCES.filter((code) => chosen.includes(code));
      onSaved(await updateSettings({ servedProvinces: ordered }));
      toast('success', t('settings.servedProvinces.saved'));
    } catch (error) {
      toast('error', error instanceof Error ? error.message : t('settings.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  const disabled = !canManage || busy;

  return (
    <>
      <SettingsSection icon={MapPinned} title={t('settings.servedProvinces.title')} subtitle={t('settings.servedProvinces.intro')}>
        <div className="flex flex-col gap-4 px-5 py-4 sm:px-6">
          <label className="flex items-center gap-3 font-sans text-[0.9375rem] font-semibold text-foreground">
            <input
              type="checkbox"
              className="h-4 w-4 accent-forest-600"
              checked={all}
              disabled={disabled}
              onChange={() => setChosen(all ? ['QC'] : [...PROVINCES])}
            />
            {t('settings.servedProvinces.allCanada')}
          </label>
          <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {PROVINCES.map((code) => (
              <li key={code}>
                <label className="flex items-center gap-3 font-sans text-[0.9375rem] text-foreground">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-forest-600"
                    checked={chosen.includes(code)}
                    disabled={disabled}
                    onChange={() => toggle(code)}
                  />
                  {provinceName(code)}
                </label>
                {area[code]?.length ? (
                  <ul className="mt-1 flex flex-col gap-0.5 pl-7">
                    {area[code].map((c) => (
                      <li key={c.city} className="text-[0.8125rem] text-muted-foreground">
                        {cityLine(c)}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {/* Shops or couriers are there, but nobody new can sign up yet. */}
                {area[code]?.length && !chosen.includes(code) ? (
                  <p className="mt-0.5 pl-7 text-[0.75rem] font-semibold text-terracotta-700">{t('settings.servedProvinces.notOpen')}</p>
                ) : null}
              </li>
            ))}
          </ul>
          {chosen.length === 0 && <p className="text-[0.8125rem] text-destructive">{t('settings.servedProvinces.atLeastOne')}</p>}
        </div>
        {canManage && (
          <div className="flex justify-end px-5 py-4 sm:px-6">
            <Button
              variant="primary"
              size="sm"
              onClick={() => (removed.length > 0 ? setConfirming(true) : save())}
              disabled={!dirty || chosen.length === 0 || busy}
            >
              <Save size={15} />
              {t('settings.servedProvinces.save')}
            </Button>
          </div>
        )}
      </SettingsSection>

      <ConfirmDialog
        open={confirming}
        title={t('settings.servedProvinces.removeTitle')}
        description={t('settings.servedProvinces.removeBody', {
          provinces: removed.map(provinceName).join(', '),
        })}
        confirmLabel={t('settings.servedProvinces.save')}
        tone="destructive"
        busy={busy}
        onConfirm={save}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
