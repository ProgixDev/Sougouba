'use client';
import { useEffect, useState } from 'react';
import { Banknote, CalendarRange, Download, FileText, Loader2 } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/data/Skeleton';
import { PageHeader } from '@/components/insights/Insights';
import { NextPayoutCard, RecentPayouts, usePayouts } from '@/components/merchant/PayoutsCard';
import { PortalSection } from '@/components/merchant/PortalUi';
import { getMyStatementUrl, listMyStatements, statementMonth, type Statement, type StatementTotals } from '@/lib/api/statements';
import { formatCad, formatPercent } from '@/lib/format';
import { cn } from '@/lib/cn';
import { t, useLocale } from '@/lib/i18n';

type Loaded = Awaited<ReturnType<typeof listMyStatements>>;

/**
 * The shop's money, on the web: the next payout first — how much, which
 * Friday, into which account — then the month so far, drawn as where each
 * dollar of its sales went, the payouts already made, and every statement
 * issued, each a PDF. The same figures the mobile app shows.
 */
export default function MerchantStatementsPage() {
  useLocale();
  const payouts = usePayouts();
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [openFailed, setOpenFailed] = useState(false);

  useEffect(() => {
    listMyStatements().then(setData).catch(() => setFailed(true));
  }, []);

  async function open(statement: Statement) {
    // Opened before the request, while this is still the click: a tab opened
    // after an `await` is a pop-up, and browsers block those.
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    setOpeningId(statement.id);
    setOpenFailed(false);
    try {
      const url = await getMyStatementUrl(statement.id);
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch {
      tab?.close();
      setOpenFailed(true);
    } finally {
      setOpeningId(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader icon={Banknote} title={t('portal.statements.title')} description={t('portal.statements.description')} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <NextPayoutCard {...payouts} />
        {data ? <MonthCard period={data.current.period} totals={data.current.totals} /> : failed ? null : <Skeleton className="h-64 rounded-card" />}
      </div>

      {failed && (
        <Text variant="body" tone="destructive">
          {t('portal.statements.loadFailed')}
        </Text>
      )}

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        {data && (
          <PortalSection icon={CalendarRange} title={t('portal.statements.monthDetail', { month: statementMonth(data.current.period) })} subtitle={t('portal.statements.provisional')}>
            <Figures totals={data.current.totals} />
          </PortalSection>
        )}
        <RecentPayouts summary={payouts.summary} />
      </div>

      {data && (
        <PortalSection icon={FileText} title={t('portal.statements.issued')} subtitle={t('portal.statements.issuedHint')} rows>
          {data.statements.length === 0 ? (
            <Text variant="body" tone="muted" className="px-5 py-6 sm:px-6">
              {t('portal.statements.empty')}
            </Text>
          ) : (
            data.statements.map((statement) => (
              <div key={statement.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-3.5 sm:grid-cols-[auto_minmax(0,1fr)_8rem_8rem_auto] sm:px-6">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                  <FileText size={18} />
                </span>
                <div className="min-w-0">
                  <Text variant="body" className="font-semibold capitalize">
                    {statementMonth(statement.period)}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {statement.number} · {t('portal.statements.orderCount', { count: statement.totals.orderCount })}
                  </Text>
                </div>
                <div className="hidden text-right sm:block">
                  <Text variant="body" className="font-semibold tabular">
                    {formatCad(statement.totals.earnedCad)}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {t('portal.statements.lines.earned')}
                  </Text>
                </div>
                <div className="hidden text-right sm:block">
                  <Text variant="body" className={cn('font-semibold tabular', statement.totals.balanceCad < 0 && 'text-destructive')}>
                    {formatCad(Math.abs(statement.totals.balanceCad))}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {statement.totals.balanceCad < 0 ? t('portal.statements.owedToSougouba') : t('portal.statements.owedToYou')}
                  </Text>
                </div>
                <Button variant="outline" size="sm" onClick={() => open(statement)} disabled={openingId === statement.id} aria-label={t('portal.statements.download', { month: statementMonth(statement.period) })}>
                  {openingId === statement.id ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} {t('portal.statements.pdf')}
                </Button>
              </div>
            ))
          )}
        </PortalSection>
      )}

      {openFailed && (
        <Text variant="body" tone="destructive">
          {t('portal.statements.openFailed')}
        </Text>
      )}

      <Text variant="caption" tone="muted">
        {t('portal.statements.notInvoice')}
      </Text>
    </div>
  );
}

/**
 * The month so far, as one bar: of what customers paid for the shop's
 * products, the part that is the shop's, Sougouba's commission, and the promo
 * codes the shop offered.
 */
function MonthCard({ period, totals }: { period: string; totals: StatementTotals }) {
  useLocale();
  const sales = totals.goodsCad + totals.gstCad + totals.qstCad;
  const parts = [
    { key: 'earned', label: t('portal.statements.lines.earned'), value: totals.earnedCad, className: 'bg-forest-500' },
    { key: 'commission', label: t('portal.statements.lines.commission'), value: totals.commissionCad, className: 'bg-terracotta-500' },
    { key: 'coupons', label: t('portal.statements.lines.coupons'), value: totals.couponsCad, className: 'bg-mustard-500' },
  ].filter((part) => part.value > 0);
  const whole = parts.reduce((sum, part) => sum + part.value, 0);

  return (
    <Card as="section" className="flex flex-col gap-5 p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <Text variant="label" tone="muted">
            {t('portal.statements.currentMonth')}
          </Text>
          <Text as="h2" variant="subtitle" className="mt-0.5 capitalize">
            {statementMonth(period)}
          </Text>
        </div>
        <span className="rounded-full bg-muted px-2.5 py-1 font-sans text-[0.75rem] font-semibold text-muted-foreground">
          {t('portal.statements.orderCount', { count: totals.orderCount })}
        </span>
      </div>

      <div>
        <Text variant="caption" tone="muted">
          {t('portal.statements.yourShare')}
        </Text>
        <p className="font-display text-[2.25rem] font-extrabold leading-none tabular">{formatCad(totals.earnedCad)}</p>
        <Text variant="caption" tone="muted" className="mt-1">
          {t('portal.statements.ofSales', { amount: formatCad(sales) })}
        </Text>
      </div>

      {whole > 0 ? (
        <div className="flex flex-col gap-3">
          <div className="flex h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label={t('portal.statements.split')}>
            {parts.map((part) => (
              <span key={part.key} className={part.className} style={{ width: `${(part.value / whole) * 100}%` }} />
            ))}
          </div>
          <ul className="flex flex-col gap-1.5">
            {parts.map((part) => (
              <li key={part.key} className="flex items-center justify-between gap-3 font-sans text-[0.8125rem]">
                <span className="flex items-center gap-2 text-muted-foreground">
                  <span className={cn('h-2.5 w-2.5 rounded-full', part.className)} />
                  {part.label}
                  <span className="tabular text-muted-foreground/70">{formatPercent(part.value / whole)}</span>
                </span>
                <span className="font-semibold tabular">{formatCad(part.value)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <Text variant="body" tone="muted">
          {t('portal.statements.noSalesYet')}
        </Text>
      )}
    </Card>
  );
}

/** The month's money column: what the orders were worth to the shop, what came off, what was sent, what is left. */
function Figures({ totals }: { totals: StatementTotals }) {
  useLocale();
  const owed = totals.balanceCad < 0;
  return (
    <dl className="flex flex-col font-sans text-[0.875rem]">
      <Line label={t('portal.statements.lines.delivered', { count: totals.orderCount })} value={formatCad(totals.goodsCad + totals.gstCad + totals.qstCad)} />
      {totals.couponsCad > 0 && <Line label={t('portal.statements.lines.coupons')} value={formatCad(-totals.couponsCad)} minus />}
      <Line label={t('portal.statements.lines.commission')} value={formatCad(-totals.commissionCad)} minus />
      <Line label={t('portal.statements.lines.earned')} value={formatCad(totals.earnedCad)} strong />
      {totals.refundCount > 0 && <Line label={t('portal.statements.lines.refunds')} value={formatCad(-totals.refundsCad)} minus />}
      {totals.openingCad !== 0 && <Line label={t('portal.statements.lines.opening')} value={formatCad(totals.openingCad)} />}
      {totals.payoutCount > 0 && <Line label={t('portal.statements.lines.paid')} value={formatCad(-totals.paidCad)} minus />}
      <div className={cn('mt-3 flex items-baseline justify-between gap-4 rounded-xl px-4 py-3', owed ? 'bg-destructive/5' : 'bg-forest-50 dark:bg-forest-950')}>
        <dt className="font-semibold">{owed ? t('portal.statements.lines.balanceOwed') : t('portal.statements.lines.balance')}</dt>
        <dd className={cn('text-[1.25rem] font-bold tabular', owed ? 'text-destructive' : 'text-primary')}>{formatCad(Math.abs(totals.balanceCad))}</dd>
      </div>
    </dl>
  );
}

function Line({ label, value, minus, strong }: { label: string; value: string; minus?: boolean; strong?: boolean }) {
  useLocale();
  return (
    <div className={cn('flex items-baseline justify-between gap-4 border-b border-dashed border-border py-2.5', strong && 'border-solid')}>
      <dt className={strong ? 'font-semibold text-foreground' : 'text-muted-foreground'}>{label}</dt>
      <dd className={cn('tabular', strong ? 'font-bold' : 'font-medium', minus && 'text-muted-foreground')}>{value}</dd>
    </div>
  );
}
