'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, Copy, DollarSign, Percent, Receipt, Sparkles, TicketPercent, TrendingUp, Users } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { PageHeader, KpiCard } from '@/components/insights/Insights';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Skeleton } from '@/components/data/Skeleton';
import { EmptyState } from '@/components/data/EmptyState';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { Callout, Chip, Segmented, TextField } from '@/components/merchant/PortalUi';
import { createCoupon, deactivateCoupon, listMyCoupons, type Coupon, type CouponInput } from '@/lib/api/merchantBilling';
import { useMerchantPortal } from '@/lib/merchantPortal';
import { failureMessage, parseCount, parseMoney } from '@/lib/merchantForm';
import { formatCad, formatDate, formatNumber, formatPercent } from '@/lib/format';
import { cn } from '@/lib/cn';
import { t, useLocale } from '@/lib/i18n';

type Errors = { code?: string; value?: string; usageLimit?: string; validDays?: string };
type Filter = 'active' | 'ended' | 'all';

const DAY_MS = 86_400_000;
/** The most the API lists at once — more codes than a shop keeps. */
const LOAD_LIMIT = 100;

/**
 * The shop's promo codes, on the web: create one — seeing the ticket the
 * customer will type before it exists — see how far each has gone, end one
 * early. Same rules as the mobile app's screen; the API checks both.
 */
export default function MerchantCouponsPage() {
  useLocale();
  const toast = useToast();
  const { vendorName } = useMerchantPortal();
  const [coupons, setCoupons] = useState<Coupon[] | null>(null);
  const [total, setTotal] = useState(0);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>('active');
  const [ending, setEnding] = useState<Coupon | null>(null);
  const [endingBusy, setEndingBusy] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    listMyCoupons({ offset: 0, limit: LOAD_LIMIT })
      .then((page) => {
        setCoupons(page.items);
        setTotal(page.total);
      })
      .catch(() => setFailed(true));
  }, []);
  useEffect(load, [load]);

  async function end() {
    if (!ending) return;
    setEndingBusy(true);
    try {
      await deactivateCoupon(ending.id);
      toast('success', t('portal.coupons.ended', { code: ending.code }));
      load();
    } catch (error) {
      toast('error', failureMessage(error, t('portal.coupons.endFailed')));
    } finally {
      setEndingBusy(false);
      setEnding(null);
    }
  }

  const active = coupons?.filter((c) => c.active) ?? [];
  const ended = coupons?.filter((c) => !c.active) ?? [];
  const shown = filter === 'active' ? active : filter === 'ended' ? ended : coupons ?? [];
  const uses = coupons?.reduce((sum, c) => sum + c.usedCount, 0) ?? 0;
  const best = coupons?.reduce<Coupon | null>((top, c) => (c.usedCount > (top?.usedCount ?? 0) ? c : top), null) ?? null;
  // What the codes cost the shop, and the sales they came with — it funds its own discounts.
  const discountCad = coupons?.reduce((sum, c) => sum + (c.stats?.discountCad ?? 0), 0) ?? 0;
  const salesCad = coupons?.reduce((sum, c) => sum + (c.stats?.salesCad ?? 0), 0) ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader icon={TicketPercent} title={t('nav.merchant.coupons')} description={t('portal.coupons.description')} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 2xl:grid-cols-4">
        <KpiCard
          icon={TicketPercent}
          label={t('portal.coupons.kpi.active')}
          value={formatNumber(active.length)}
          hint={t('portal.coupons.kpi.activeHint', { count: ended.length })}
          loading={coupons === null && !failed}
        />
        <KpiCard
          icon={Users}
          tone="mustard"
          label={t('portal.coupons.kpi.uses')}
          value={formatNumber(uses)}
          hint={t('portal.coupons.kpi.usesHint')}
          loading={coupons === null && !failed}
        />
        <KpiCard
          icon={TrendingUp}
          tone="terracotta"
          label={t('portal.coupons.kpi.best')}
          value={best ? best.code : '—'}
          hint={best ? t('portal.coupons.kpi.bestHint', { count: best.usedCount }) : t('portal.coupons.kpi.bestNone')}
          loading={coupons === null && !failed}
        />
        <KpiCard
          icon={Receipt}
          tone="terracotta"
          label={t('portal.coupons.kpi.discount')}
          value={formatCad(discountCad)}
          hint={t('portal.coupons.kpi.discountHint', { amount: formatCad(salesCad) })}
          loading={coupons === null && !failed}
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,25rem)]">
        <div className="lg:sticky lg:top-6 lg:order-last">
          <CreateCoupon vendorName={vendorName} onCreated={load} />
        </div>

        <Card as="section" className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
            <Text as="h2" variant="subtitle">
              {t('portal.coupons.listTitle')}
            </Text>
            <div role="tablist" aria-label={t('portal.coupons.listTitle')} className="flex gap-1 rounded-full bg-muted p-1">
              {(
                [
                  ['active', t('portal.coupons.filters.active'), active.length],
                  ['ended', t('portal.coupons.filters.ended'), ended.length],
                  ['all', t('portal.coupons.filters.all'), coupons?.length ?? 0],
                ] as const
              ).map(([key, label, count]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={filter === key}
                  onClick={() => setFilter(key)}
                  className={cn(
                    'cursor-pointer rounded-full px-3 py-1.5 font-sans text-[0.75rem] font-semibold transition-colors',
                    filter === key ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {label} <span className="tabular opacity-60">{count}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-3 p-4 sm:p-5">
            {failed ? (
              <Text variant="body" tone="destructive">
                {t('portal.coupons.loadFailed')}
              </Text>
            ) : coupons === null ? (
              <>
                <Skeleton className="h-28 rounded-2xl" />
                <Skeleton className="h-28 rounded-2xl" />
              </>
            ) : shown.length === 0 ? (
              <EmptyState
                icon={TicketPercent}
                title={filter === 'ended' ? t('portal.coupons.emptyEndedTitle') : t('portal.coupons.emptyTitle')}
                description={filter === 'ended' ? t('portal.coupons.emptyEndedDescription') : t('portal.coupons.emptyDescription')}
              />
            ) : (
              shown.map((coupon) => <CouponTicket key={coupon.id} coupon={coupon} onEnd={() => setEnding(coupon)} />)
            )}
            {total > LOAD_LIMIT && (
              <Text variant="caption" tone="muted">
                {t('portal.coupons.firstOnly', { count: LOAD_LIMIT })}
              </Text>
            )}
          </div>
        </Card>
      </div>

      <ConfirmDialog
        open={ending !== null}
        title={t('portal.coupons.confirmEnd.title', { code: ending?.code ?? '' })}
        description={t('portal.coupons.confirmEnd.description')}
        confirmLabel={t('portal.coupons.confirmEnd.confirmLabel')}
        tone="destructive"
        busy={endingBusy}
        onConfirm={end}
        onCancel={() => setEnding(null)}
      />
    </div>
  );
}

// ── one code, as a ticket ───────────────────────────────────────────────────

function discountText(type: CouponInput['discountType'], value: number): string {
  return type === 'percentage' ? formatPercent(value / 100) : formatCad(value);
}

function CouponTicket({ coupon, onEnd }: { coupon: Coupon; onEnd: () => void }) {
  useLocale();
  const toast = useToast();
  const now = Date.now();
  const endsAt = coupon.endsAt ? new Date(coupon.endsAt).getTime() : null;
  const daysLeft = endsAt ? Math.max(0, Math.ceil((endsAt - now) / DAY_MS)) : null;
  const share = coupon.usageLimit ? Math.min(1, coupon.usedCount / coupon.usageLimit) : null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(coupon.code);
      toast('success', t('portal.coupons.copied', { code: coupon.code }));
    } catch {
      toast('error', t('portal.coupons.copyFailed'));
    }
  }

  const validity = coupon.active
    ? endsAt
      ? daysLeft
        ? t('portal.coupons.until', { date: formatDate(coupon.endsAt!), count: daysLeft })
        : t('portal.coupons.untilToday', { date: formatDate(coupon.endsAt!) })
      : t('portal.coupons.noEndDate')
    : endsAt && endsAt < now
      ? t('portal.coupons.expiredOn', { date: formatDate(coupon.endsAt!) })
      : t('portal.coupons.stoppedEarly');

  return (
    <article className={cn('flex overflow-hidden rounded-2xl border border-border bg-card', !coupon.active && 'opacity-70')}>
      <div
        className={cn(
          'flex w-24 shrink-0 flex-col items-center justify-center px-2 py-4 text-center sm:w-28',
          coupon.active ? 'bg-forest-50 text-forest-800 dark:bg-forest-950 dark:text-forest-100' : 'bg-muted text-muted-foreground'
        )}
      >
        <span className="font-display text-[1.375rem] font-extrabold leading-none tabular sm:text-[1.5rem]">−{discountText(coupon.discountType, coupon.discountValue)}</span>
        <span className="mt-1 font-sans text-[0.6875rem] font-semibold">{t('portal.coupons.off')}</span>
      </div>
      {/* The tear line of a ticket. */}
      <div className="relative w-0 border-l-2 border-dashed border-border" aria-hidden>
        <span className="absolute -left-[9px] -top-2 h-4 w-4 rounded-full bg-background" />
        <span className="absolute -bottom-2 -left-[9px] h-4 w-4 rounded-full bg-background" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2.5 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[1.0625rem] font-bold tracking-[0.08em] text-foreground">{coupon.code}</span>
          <button
            type="button"
            onClick={copy}
            aria-label={t('portal.coupons.copy', { code: coupon.code })}
            title={t('portal.coupons.copy', { code: coupon.code })}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Copy size={14} />
          </button>
          <Badge tone={coupon.active ? 'success' : 'neutral'}>{coupon.active ? t('portal.coupons.stateActive') : t('portal.coupons.stateEnded')}</Badge>
          {coupon.active && (
            <Button variant="danger" size="sm" onClick={onEnd} className="ml-auto">
              {t('portal.coupons.end')}
            </Button>
          )}
        </div>
        <div>
          <div className="flex items-baseline justify-between gap-3 font-sans text-[0.8125rem]">
            <span className="text-foreground">
              {coupon.usedCount === 0
                ? coupon.usageLimit
                  ? t('portal.coupons.neverUsedOf', { limit: coupon.usageLimit })
                  : t('portal.coupons.neverUsed')
                : coupon.usageLimit
                  ? t('portal.coupons.usedOf', { count: coupon.usedCount, limit: coupon.usageLimit })
                  : t('portal.coupons.used', { count: coupon.usedCount })}
            </span>
            {share !== null && <span className="tabular text-muted-foreground">{formatPercent(share)}</span>}
          </div>
          {share !== null && (
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
              <div className={cn('h-full rounded-full', coupon.active ? 'bg-forest-500' : 'bg-neutral-400')} style={{ width: `${Math.max(share * 100, 2)}%` }} />
            </div>
          )}
        </div>
        {coupon.stats && coupon.stats.orders > 0 && (
          <dl className="grid grid-cols-3 gap-2 rounded-xl bg-muted/60 px-3 py-2.5">
            {[
              { label: t('portal.coupons.stats.orders'), value: formatNumber(coupon.stats.orders) },
              { label: t('portal.coupons.stats.sales'), value: formatCad(coupon.stats.salesCad) },
              { label: t('portal.coupons.stats.discount'), value: `−${formatCad(coupon.stats.discountCad)}` },
            ].map((stat) => (
              <div key={stat.label} className="min-w-0">
                <dd className="truncate font-sans text-[0.875rem] font-bold tabular text-foreground">{stat.value}</dd>
                <dt className="truncate font-sans text-[0.6875rem] text-muted-foreground">{stat.label}</dt>
              </div>
            ))}
          </dl>
        )}
        <span className="flex items-center gap-1.5 font-sans text-[0.75rem] text-muted-foreground">
          <CalendarClock size={13} /> {validity}
        </span>
      </div>
    </article>
  );
}

// ── a new code ──────────────────────────────────────────────────────────────

const PERCENT_PICKS = [5, 10, 15, 20];
const AMOUNT_PICKS = [5, 10, 15];
const DAY_PICKS = [7, 30, 90];

function CreateCoupon({ vendorName, onCreated }: { vendorName: string; onCreated: () => void }) {
  useLocale();
  const toast = useToast();
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<CouponInput['discountType']>('percentage');
  const [value, setValue] = useState('');
  const [usageLimit, setUsageLimit] = useState('');
  const [validDays, setValidDays] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  const percentage = discountType === 'percentage';
  const amount = percentage ? parseCount(value) : parseMoney(value);
  const limit = usageLimit.trim() ? parseCount(usageLimit) : null;
  const days = validDays.trim() ? parseCount(validDays) : null;

  /** A code from the shop's name and the discount: « SOUK10 ». */
  const suggestion = useMemo(() => {
    const word = (vendorName.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().match(/[A-Z0-9]{3,}/g) ?? ['PROMO'])[0].slice(0, 8);
    return `${word}${amount !== null && amount > 0 ? Math.round(amount) : 10}`.slice(0, 20);
  }, [vendorName, amount]);

  function set(setter: (v: string) => void, key: keyof Errors) {
    return (next: string) => {
      setter(next);
      if (errors[key]) setErrors((current) => ({ ...current, [key]: undefined }));
    };
  }

  async function create(event: React.FormEvent) {
    event.preventDefault();
    const next: Errors = {};
    const cleanCode = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{3,20}$/.test(cleanCode)) next.code = t('portal.coupons.errors.code');
    if (percentage ? amount === null || amount < 1 || amount > 90 : amount === null || amount <= 0 || amount > 500) {
      next.value = percentage ? t('portal.coupons.errors.percentage') : t('portal.coupons.errors.amount');
    }
    if (usageLimit.trim() && (limit === null || limit < 1 || limit > 100_000)) next.usageLimit = t('portal.coupons.errors.usageLimit');
    if (validDays.trim() && (days === null || days < 1 || days > 365)) next.validDays = t('portal.coupons.errors.validDays');
    setErrors(next);
    if (Object.keys(next).length > 0 || amount === null) return;

    setSaving(true);
    try {
      await createCoupon({
        code: cleanCode,
        discountType,
        discountValue: amount,
        ...(limit != null ? { usageLimit: limit } : {}),
        ...(days != null ? { validDays: days } : {}),
      });
      toast('success', t('portal.coupons.created', { code: cleanCode }));
      setCode('');
      setValue('');
      setUsageLimit('');
      setValidDays('');
      onCreated();
    } catch (error) {
      toast('error', failureMessage(error, t('portal.coupons.createFailed')));
    } finally {
      setSaving(false);
    }
  }

  const previewValue =
    amount !== null && amount > 0 ? discountText(discountType, amount) : percentage ? t('portal.coupons.preview.emptyPercent') : t('portal.coupons.preview.emptyAmount');

  return (
    <Card as="section" className="overflow-hidden">
      <div className="flex items-center gap-3 border-b border-border px-5 py-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-forest-50 text-forest-700 dark:bg-forest-950 dark:text-forest-200">
          <Sparkles size={17} />
        </div>
        <Text as="h2" variant="subtitle">
          {t('portal.coupons.form.title')}
        </Text>
      </div>

      <form onSubmit={create} noValidate className="flex flex-col gap-5 p-5">
        {/* What the customer will be given, before it exists. */}
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-forest-600 to-forest-800 p-5 text-white shadow-card" aria-hidden>
          <span className="absolute -left-3 top-1/2 h-6 w-6 -translate-y-1/2 rounded-full bg-card" />
          <span className="absolute -right-3 top-1/2 h-6 w-6 -translate-y-1/2 rounded-full bg-card" />
          <p className="font-sans text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-white/70">{vendorName || t('portal.coupons.preview.shop')}</p>
          <p className="mt-1 font-display text-[2rem] font-extrabold leading-none tabular">−{previewValue}</p>
          <p className="mt-1 font-sans text-[0.75rem] text-white/80">{t('portal.coupons.preview.onProducts')}</p>
          <div className="mt-4 flex items-center justify-between gap-3 border-t border-dashed border-white/30 pt-3">
            <span className="font-mono text-[1.0625rem] font-bold tracking-[0.12em]">{code.trim() || t('portal.coupons.preview.code')}</span>
            <span className="text-right font-sans text-[0.6875rem] text-white/75">
              {limit ? t('portal.coupons.preview.limit', { count: limit }) : t('portal.coupons.preview.unlimited')}
              <br />
              {days ? t('portal.coupons.preview.days', { count: days }) : t('portal.coupons.preview.noEnd')}
            </span>
          </div>
        </div>

        <div>
          <TextField
            label={t('portal.coupons.form.code')}
            required
            value={code}
            maxLength={20}
            error={errors.code}
            helper={t('portal.coupons.form.codeHelper')}
            onChange={(next) => set(setCode, 'code')(next.toUpperCase().replace(/\s/g, ''))}
          />
          <button
            type="button"
            onClick={() => set(setCode, 'code')(suggestion)}
            className="mt-1.5 inline-flex cursor-pointer items-center gap-1 font-sans text-[0.75rem] font-semibold text-primary hover:underline"
          >
            <Sparkles size={12} /> {t('portal.coupons.form.suggest', { code: suggestion })}
          </button>
        </div>

        <div className="flex flex-col gap-2">
          <span className="font-sans text-[0.8125rem] font-medium text-foreground">{t('portal.coupons.form.type')}</span>
          <Segmented<CouponInput['discountType']>
            label={t('portal.coupons.form.type')}
            value={discountType}
            onChange={(next) => {
              setDiscountType(next);
              setValue('');
              setErrors((current) => ({ ...current, value: undefined }));
            }}
            options={[
              { value: 'percentage', label: t('portal.coupons.form.typePercentage'), icon: Percent },
              { value: 'fixed', label: t('portal.coupons.form.typeFixed'), icon: DollarSign },
            ]}
          />
        </div>

        <div>
          <TextField
            label={percentage ? t('portal.coupons.form.percentage') : t('portal.coupons.form.amount')}
            required
            value={value}
            error={errors.value}
            helper={percentage ? t('portal.coupons.form.percentageHelper') : t('portal.coupons.form.amountHelper')}
            onChange={set(setValue, 'value')}
            inputMode={percentage ? 'numeric' : 'decimal'}
            unit={percentage ? '%' : '$'}
            align="right"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {(percentage ? PERCENT_PICKS : AMOUNT_PICKS).map((pick) => (
              <Chip key={pick} active={amount === pick} onClick={() => set(setValue, 'value')(String(pick))}>
                {percentage ? formatPercent(pick / 100) : formatCad(pick)}
              </Chip>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <TextField
            label={t('portal.coupons.form.usageLimit')}
            value={usageLimit}
            error={errors.usageLimit}
            placeholder={t('portal.coupons.form.unlimited')}
            helper={t('portal.coupons.form.usageLimitHelper')}
            onChange={set(setUsageLimit, 'usageLimit')}
            inputMode="numeric"
            align="right"
          />
          <div>
            <TextField
              label={t('portal.coupons.form.validDays')}
              value={validDays}
              error={errors.validDays}
              placeholder={t('portal.coupons.form.noEnd')}
              onChange={set(setValidDays, 'validDays')}
              inputMode="numeric"
              unit={t('portal.coupons.form.daysUnit')}
              align="right"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {DAY_PICKS.map((pick) => (
                <Chip key={pick} active={days === pick} onClick={() => set(setValidDays, 'validDays')(String(pick))}>
                  {t('portal.coupons.form.daysPick', { count: pick })}
                </Chip>
              ))}
              <Chip active={!validDays.trim()} onClick={() => set(setValidDays, 'validDays')('')}>
                {t('portal.coupons.form.noEnd')}
              </Chip>
            </div>
          </div>
        </div>

        <Callout>{t('portal.coupons.fundedNote')}</Callout>

        <Button type="submit" size="lg" disabled={saving} className="w-full">
          {saving ? t('portal.coupons.form.creating') : t('portal.coupons.form.create')}
        </Button>
      </form>
    </Card>
  );
}
