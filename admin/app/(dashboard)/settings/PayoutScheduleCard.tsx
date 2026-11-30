'use client';
import { useEffect, useState } from 'react';
import { CalendarClock, Save } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/Toast';
import { updateSettings } from '@/lib/api/settings';
import { intlLocale, t, useLocale } from '@/lib/i18n';
import type { PlatformSettings } from '@/lib/types';
import { SettingRow, SettingsSection } from './SettingsUi';

/** 0 Sunday … 6 Saturday, listed Monday first as a week reads in Québec. */
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];

const FIELD =
  'h-10 rounded-xl border border-border bg-card px-3 font-sans text-[0.9375rem] font-semibold tabular text-foreground outline-none focus:border-forest-600 focus:ring-2 focus:ring-forest-600/15 disabled:cursor-not-allowed disabled:opacity-60';

/** A weekday's name in the interface language — 4 January 2026 was a Sunday. */
function weekdayName(day: number): string {
  const name = new Intl.DateTimeFormat(intlLocale, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 4 + day)));
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/**
 * The day and hour the weekly payouts go out — couriers, then shops — in
 * Montréal time (migration 0075). The server checks every minute, so a change
 * takes effect without a deploy, from the next occurrence of the new day: a
 * day already past this week is not run the moment it is saved.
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
  useLocale();
  const toast = useToast();
  const [weekday, setWeekday] = useState(settings.payoutWeekday ?? 5);
  const [time, setTime] = useState(settings.payoutTime ?? '03:00');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setWeekday(settings.payoutWeekday ?? 5);
    setTime(settings.payoutTime ?? '03:00');
  }, [settings.payoutWeekday, settings.payoutTime]);

  const dirty = weekday !== settings.payoutWeekday || time !== settings.payoutTime;
  const valid = /^([01]\d|2[0-3]):[0-5]\d$/.test(time);

  async function save() {
    setBusy(true);
    try {
      onSaved(await updateSettings({ payoutWeekday: weekday, payoutTime: time }));
      toast('success', t('settings.payoutSchedule.saved', { day: weekdayName(weekday), time }));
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
      <SettingRow label={t('settings.payoutSchedule.time')} hint={t('settings.payoutSchedule.timeHint')} htmlFor="setting-payoutTime">
        <input id="setting-payoutTime" type="time" value={time} onChange={(e) => setTime(e.target.value)} disabled={!canManage || busy} className={`${FIELD} w-[8rem]`} />
      </SettingRow>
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
