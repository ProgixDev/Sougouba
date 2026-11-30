'use client';
import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Save } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/Toast';
import { updateSettings } from '@/lib/api/settings';
import { timeZoneLabel } from '@/lib/format';
import { intlLocale, t, useLocale } from '@/lib/i18n';
import type { PlatformSettings } from '@/lib/types';
import { SettingRow, SettingsSection } from './SettingsUi';

/** 0 Sunday … 6 Saturday, listed Monday first as a week reads in Québec. */
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];

const FIELD =
  'h-10 rounded-xl border border-border bg-card px-3 font-sans text-[0.9375rem] font-semibold tabular text-foreground outline-none focus:border-forest-600 focus:ring-2 focus:ring-forest-600/15 disabled:cursor-not-allowed disabled:opacity-60';

const DEFAULT_ZONE = 'America/Montreal';

/** The zones Sougouba's own cities and its neighbours keep, offered first. */
const CANADA_ZONES = [
  'America/Montreal',
  'America/Toronto',
  'America/Halifax',
  'America/St_Johns',
  'America/Winnipeg',
  'America/Regina',
  'America/Edmonton',
  'America/Vancouver',
];

/** Every other zone this browser knows, by name. None on a browser too old to list them. */
function otherZones(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone').filter((zone) => !CANADA_ZONES.includes(zone));
  } catch {
    return [];
  }
}

/** A weekday's name in the interface language — 4 January 2026 was a Sunday. */
function weekdayName(day: number): string {
  const name = new Intl.DateTimeFormat(intlLocale, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 4 + day)));
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/**
 * The day and hour the weekly payouts go out — couriers, then shops
 * (migration 0075) — and the time zone that hour is read in (migration 0077,
 * Montréal unless changed). The server checks every minute, so a change takes
 * effect without a deploy, from the next occurrence of the new day: a day
 * already past this week is not run the moment it is saved.
 */
export function PayoutScheduleCard({
  settings,
  canManage,
  onSaved,
}: {
  settings: PlatformSettings;
  canManage: boolean;
  onSaved: (settings: PlatformSettings) => void;
}) {
  const toast = useToast();
  const [weekday, setWeekday] = useState(settings.payoutWeekday ?? 5);
  const [time, setTime] = useState(settings.payoutTime ?? '03:00');
  // Absent from an API older than migration 0077: the choice is then not offered.
  const zoneKnown = settings.payoutTimeZone !== undefined;
  const [zone, setZone] = useState(settings.payoutTimeZone ?? DEFAULT_ZONE);
  const [busy, setBusy] = useState(false);
  const locale = useLocale();
  const zones = useMemo(() => {
    const label = (id: string) => ({ id, label: timeZoneLabel(id) });
    const others = otherZones();
    // A stored zone this browser does not list — an older name for one it does — stays selectable.
    const stored = settings.payoutTimeZone;
    if (stored && !CANADA_ZONES.includes(stored) && !others.includes(stored)) others.unshift(stored);
    return { canada: CANADA_ZONES.map(label), others: others.map(label) };
    // Labels carry the offset as the language writes it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale, settings.payoutTimeZone]);

  useEffect(() => {
    setWeekday(settings.payoutWeekday ?? 5);
    setTime(settings.payoutTime ?? '03:00');
    setZone(settings.payoutTimeZone ?? DEFAULT_ZONE);
  }, [settings.payoutWeekday, settings.payoutTime, settings.payoutTimeZone]);

  const dirty = weekday !== settings.payoutWeekday || time !== settings.payoutTime || (zoneKnown && zone !== settings.payoutTimeZone);
  const valid = /^([01]\d|2[0-3]):[0-5]\d$/.test(time);

  async function save() {
    setBusy(true);
    try {
      onSaved(await updateSettings({ payoutWeekday: weekday, payoutTime: time, ...(zoneKnown ? { payoutTimeZone: zone } : {}) }));
      toast('success', t('settings.payoutSchedule.saved', { day: weekdayName(weekday), time, zone: timeZoneLabel(zone) }));
    } catch (error) {
      toast('error', error instanceof Error ? error.message : t('settings.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsSection icon={CalendarClock} title={t('settings.payoutSchedule.title')} subtitle={t('settings.payoutSchedule.intro')}>
      <SettingRow label={t('settings.payoutSchedule.day')} htmlFor="setting-payoutWeekday">
        <select id="setting-payoutWeekday" value={weekday} onChange={(e) => setWeekday(Number(e.target.value))} disabled={!canManage || busy} className={FIELD}>
          {WEEKDAYS.map((day) => (
            <option key={day} value={day}>
              {weekdayName(day)}
            </option>
          ))}
        </select>
      </SettingRow>
      <SettingRow label={t('settings.payoutSchedule.time')} htmlFor="setting-payoutTime">
        <input id="setting-payoutTime" type="time" value={time} onChange={(e) => setTime(e.target.value)} disabled={!canManage || busy} className={`${FIELD} w-[8rem]`} />
      </SettingRow>
      {zoneKnown && (
        <SettingRow label={t('settings.payoutSchedule.timeZone')} hint={t('settings.payoutSchedule.timeZoneHint')} htmlFor="setting-payoutTimeZone">
          <select id="setting-payoutTimeZone" value={zone} onChange={(e) => setZone(e.target.value)} disabled={!canManage || busy} className={`${FIELD} max-w-[18rem]`}>
            <optgroup label={t('settings.payoutSchedule.zonesCanada')}>
              {zones.canada.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.label}
                </option>
              ))}
            </optgroup>
            {zones.others.length > 0 && (
              <optgroup label={t('settings.payoutSchedule.zonesOther')}>
                {zones.others.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.label}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </SettingRow>
      )}
      {canManage && (
        <div className="flex justify-end px-5 py-4 sm:px-6">
          <Button variant="primary" size="sm" onClick={save} disabled={!dirty || !valid || busy}>
            <Save size={15} />
            {t('settings.payoutSchedule.save')}
          </Button>
        </div>
      )}
    </SettingsSection>
  );
}
