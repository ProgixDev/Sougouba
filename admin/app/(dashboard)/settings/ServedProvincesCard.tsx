'use client';
import { useEffect, useState } from 'react';
import { MapPinned, Plus, Save, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { getServedArea, searchCities, updateSettings, type ServedAreaCity } from '@/lib/api/settings';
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

/** "Montréal" and "montreal " are one city. */
const fold = (city: string) => city.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** The lists of the provinces given, in Canada Post's order — what is compared and sent. */
function listsOf(cities: Record<string, string[]>, codes: readonly string[]): Record<string, string[]> {
  return Object.fromEntries(PROVINCES.filter((code) => codes.includes(code) && (cities[code]?.length ?? 0) > 0).map((code) => [code, cities[code]]));
}

/**
 * Where Sougouba delivers (migration 0091): the provinces where a customer,
 * a shop or a courier may save an address, read from the postal code. Québec
 * at launch; ticking another opens it at once, with no new version of the app.
 *
 * A ticked province can be limited to some cities (migration 0092): the
 * address forms then offer those cities to pick from, and the server checks
 * the address really is there.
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
  const storedCities = settings.servedCities ?? {};
  const [chosen, setChosen] = useState<string[]>(stored);
  // Per province, the cities it is limited to, and which provinces are in
  // « certaines villes » mode — kept apart so a list can be emptied and refilled.
  const [cities, setCities] = useState<Record<string, string[]>>(storedCities);
  const [limited, setLimited] = useState<string[]>(Object.keys(storedCities));
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    setChosen(settings.servedProvinces ?? ['QC']);
    setCities(settings.servedCities ?? {});
    setLimited(Object.keys(settings.servedCities ?? {}));
  }, [settings.servedProvinces, settings.servedCities]);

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

  /** What is sent: the lists of ticked provinces in « certaines villes » mode. */
  const citiesPayload = listsOf(cities, chosen.filter((code) => limited.includes(code)));
  const emptyLimit = PROVINCES.filter((code) => chosen.includes(code) && limited.includes(code) && !(cities[code]?.length ?? 0));

  const all = PROVINCES.every((code) => chosen.includes(code));
  const citiesChanged = JSON.stringify(citiesPayload) !== JSON.stringify(listsOf(storedCities, Object.keys(storedCities)));
  const dirty = !sameList(chosen, stored) || citiesChanged;
  const removed = stored.filter((code) => !chosen.includes(code));
  const citiesKnown = settings.servedCities !== undefined;

  function toggle(code: string) {
    setChosen((current) => (current.includes(code) ? current.filter((c) => c !== code) : [...current, code]));
  }

  function setMode(code: string, onlySome: boolean) {
    setLimited((current) => (onlySome ? [...new Set([...current, code])] : current.filter((c) => c !== code)));
  }

  function addCity(code: string, raw: string) {
    const city = raw.trim();
    if (!city) return;
    setCities((current) => {
      const list = current[code] ?? [];
      if (list.some((c) => fold(c) === fold(city))) return current;
      return { ...current, [code]: [...list, city] };
    });
  }

  function removeCity(code: string, city: string) {
    setCities((current) => ({ ...current, [code]: (current[code] ?? []).filter((c) => c !== city) }));
  }

  async function save() {
    setConfirming(false);
    setBusy(true);
    try {
      const ordered = PROVINCES.filter((code) => chosen.includes(code));
      onSaved(await updateSettings({ servedProvinces: ordered, ...(citiesKnown ? { servedCities: citiesPayload } : {}) }));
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
          <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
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
                {citiesKnown && chosen.includes(code) && (
                  <ProvinceCities
                    code={code}
                    onlySome={limited.includes(code)}
                    cities={cities[code] ?? []}
                    suggestions={(area[code] ?? []).map((c) => c.city)}
                    disabled={disabled}
                    onMode={(onlySome) => setMode(code, onlySome)}
                    onAdd={(city) => addCity(code, city)}
                    onRemove={(city) => removeCity(code, city)}
                  />
                )}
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
          {emptyLimit.length > 0 && (
            <p className="text-[0.8125rem] text-destructive">
              {t('settings.servedProvinces.emptyCities', { provinces: emptyLimit.map(provinceName).join(', ') })}
            </p>
          )}
        </div>
        {canManage && (
          <div className="flex justify-end px-5 py-4 sm:px-6">
            <Button
              variant="primary"
              size="sm"
              onClick={() => (removed.length > 0 ? setConfirming(true) : save())}
              disabled={!dirty || chosen.length === 0 || emptyLimit.length > 0 || busy}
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

/**
 * Under a ticked province: served whole, or only in some cities (migration
 * 0092). The cities where shops already are can be added in one click.
 */
function ProvinceCities({
  code,
  onlySome,
  cities,
  suggestions,
  disabled,
  onMode,
  onAdd,
  onRemove,
}: {
  code: string;
  onlySome: boolean;
  cities: string[];
  suggestions: string[];
  disabled: boolean;
  onMode: (onlySome: boolean) => void;
  onAdd: (city: string) => void;
  onRemove: (city: string) => void;
}) {
  const [draft, setDraft] = useState('');
  const offered = suggestions.filter((s) => !cities.some((c) => fold(c) === fold(s)));

  // Mapbox's cities of this province for what is typed, a moment after the last key.
  const [found, setFound] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const query = draft.trim();
    if (query.length < 2) {
      setFound([]);
      return;
    }
    let alive = true;
    setSearching(true);
    const timer = setTimeout(() => {
      searchCities(code, query)
        .then((names) => {
          if (alive) setFound(names.filter((n) => !cities.some((c) => fold(c) === fold(n))));
        })
        .catch(() => {
          if (alive) setFound([]);
        })
        .finally(() => {
          if (alive) setSearching(false);
        });
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [draft, code, cities]);
  const radio = 'h-3.5 w-3.5 accent-forest-600';

  return (
    <div className="mt-2 flex flex-col gap-2 pl-7">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem] text-foreground">
        <label className="flex items-center gap-2">
          <input type="radio" className={radio} name={`mode-${code}`} checked={!onlySome} disabled={disabled} onChange={() => onMode(false)} />
          {t('settings.servedProvinces.wholeProvince')}
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" className={radio} name={`mode-${code}`} checked={onlySome} disabled={disabled} onChange={() => onMode(true)} />
          {t('settings.servedProvinces.someCities')}
        </label>
      </div>
      {onlySome && (
        <>
          {cities.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {cities.map((city) => (
                <li key={city}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onRemove(city)}
                    className="flex items-center gap-1 rounded-full bg-forest-600/10 px-2.5 py-1 text-[0.8125rem] font-semibold text-forest-700 disabled:opacity-60"
                    aria-label={t('settings.servedProvinces.removeCity', { city })}
                  >
                    {city}
                    <X size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {/* Only a city Mapbox knows in this province can be added: typed, then picked. */}
          <div className="flex flex-col gap-1.5">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={disabled}
              maxLength={80}
              placeholder={t('settings.servedProvinces.cityPlaceholder')}
              className="h-9 min-w-0 rounded-xl border border-border bg-card px-3 text-[0.875rem] text-foreground outline-none focus:border-forest-600 focus:ring-2 focus:ring-forest-600/15 disabled:opacity-60"
            />
            {draft.trim().length >= 2 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[0.75rem] text-muted-foreground">
                {searching ? (
                  t('settings.servedProvinces.searching')
                ) : found.length === 0 ? (
                  t('settings.servedProvinces.noCityFound')
                ) : (
                  found.map((city) => (
                    <button
                      key={city}
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        onAdd(city);
                        setDraft('');
                      }}
                      className="flex items-center gap-1 rounded-full border border-forest-600 px-2.5 py-1 text-[0.8125rem] font-semibold text-forest-700 hover:bg-forest-600/10 disabled:opacity-60"
                    >
                      <Plus size={12} />
                      {city}
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
          {offered.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[0.75rem] text-muted-foreground">
              {t('settings.servedProvinces.suggested')}
              {offered.map((city) => (
                <button
                  key={city}
                  type="button"
                  disabled={disabled}
                  onClick={() => onAdd(city)}
                  className="rounded-full border border-border px-2 py-0.5 font-semibold text-foreground hover:border-forest-600 disabled:opacity-60"
                >
                  + {city}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
