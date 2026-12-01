'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, Hourglass, Info, Repeat2 } from 'lucide-react';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Skeleton } from '@/components/data/Skeleton';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Callout } from '@/components/merchant/PortalUi';
import { CourierIssueThread, courierIssueThreadOf } from '@/components/orders/CourierIssueThread';
import { OrderContacts } from '@/components/orders/OrderContacts';
import { OrderContextCard } from '@/components/orders/OrderContextCard';
import { ShopIssueComposer } from '@/components/orders/ShopIssueThread';
import { useToast } from '@/components/Toast';
import { getCourierIssue, replyToCourierIssue, resolveCourierIssue } from '@/lib/api/courierIssues';
import { handOverOrder } from '@/lib/api/orders';
import { formatCad } from '@/lib/format';
import { courierIssueStatusMeta, COURIER_ISSUE_REASON_LABELS } from '@/lib/statusMeta';
import { formatDateTime } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';
import type { AdminCourierIssueDetail } from '@/lib/types';
import { useAdmin } from '@/lib/permissions';

/**
 * One problem a courier reported on a run, as a conversation with them.
 *
 * The report alone is a sentence from someone standing at a door, so the page
 * lets the team write back without closing it (the courier is told, and
 * answers from the app), and puts next to it what acting on it needs: how to
 * reach the customer, the shop and the courier, and the order itself.
 * « Marquer résolu » closes the conversation with what was done.
 *
 * A customer who does not answer the door needs none of that: the courier
 * waits, then leaves the order there, and the delivery closes the incident by
 * itself. While it lasts, the page says so — it is the one moment a call from
 * the back office changes how the delivery ends.
 */
export default function CourierIssueDetailPage() {
  useLocale();
  const { id } = useParams<{ id: string }>();
  const { can } = useAdmin();
  const toast = useToast();
  const [issue, setIssue] = useState<AdminCourierIssueDetail | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [confirmingHandover, setConfirmingHandover] = useState(false);

  async function load() {
    // Anything but the incident itself reads as "not found": a mistyped address
    // should say so rather than leave a skeleton up.
    setIssue(await getCourierIssue(id).catch(() => null));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (issue === undefined) {
    return (
      <div className="mx-auto flex max-w-content flex-col gap-4">
        <Skeleton className="h-6 w-64" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Skeleton className="h-48 rounded-card lg:col-span-2" />
          <Skeleton className="h-72 rounded-card" />
        </div>
      </div>
    );
  }
  if (issue === null) {
    return (
      <div className="mx-auto max-w-content">
        <Text variant="title">{t('courierIssues.detail.notFound')}</Text>
      </div>
    );
  }

  const meta = courierIssueStatusMeta(issue.status);
  const open = issue.status === 'open';
  const courierName = issue.courierName ?? t('courierIssues.detail.unassignedCourier');
  const waitOver = issue.wait ? Date.parse(issue.wait.readyAt) <= Date.now() : false;

  // The courier cannot go on with the order in hand (0089): the answer is
  // another courier, sent from here. Closes this incident by itself.
  const cannotDeliver = issue.reason === 'cannot_deliver';
  async function handleHandover() {
    setBusy(true);
    try {
      const outcome = await handOverOrder(issue!.orderId);
      toast('success', t('orders.detail.handover.done', { amount: formatCad(outcome.payCad), km: `${outcome.doneKm} km` })); // i18n-ignore: the unit.
      await load();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : t('orders.detail.handover.failed'));
    } finally {
      setConfirmingHandover(false);
      setBusy(false);
    }
  }

  async function handleResolve(note?: string) {
    setBusy(true);
    try {
      // The note is mandatory server-side (min 5 chars): it is the answer the
      // courier reads under their own message.
      await resolveCourierIssue(issue!.orderId, note ?? '');
      setDialog(false);
      toast('success', t('courierIssues.detail.resolved'));
      await load();
    } finally {
      setBusy(false);
    }
  }

  /** A message to the courier, the incident staying open. The server answers with the incident as it then stands. */
  async function handleReply(body: string) {
    setIssue(await replyToCourierIssue(issue!.orderId, body));
    toast('success', t('courierIssues.detail.replied'));
  }

  return (
    <div className="mx-auto flex max-w-content flex-col gap-6">
      <Breadcrumbs items={[{ label: t('courierIssues.list.title'), href: '/courier-issues' }, { label: `#${issue.orderId.slice(0, 8)}` }]} />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Text as="h1" variant="display">
              {t('courierIssues.detail.title', { reason: COURIER_ISSUE_REASON_LABELS[issue.reason] ?? issue.reason })}
            </Text>
            <StatusBadge label={meta.label} tone={meta.tone} />
            {/* Whose turn it is, on an open incident. Not said by an API from before the conversation. */}
            {open && issue.awaitingCourier !== undefined && !issue.wait && (
              <StatusBadge
                label={issue.awaitingCourier ? t('courierIssues.detail.awaitingCourier') : t('courierIssues.detail.yourTurn')}
                tone={issue.awaitingCourier ? 'neutral' : 'warning'}
              />
            )}
          </div>
          <Text variant="body" tone="muted" className="mt-1">
            {courierName} · {issue.vendorName} ·{' '}
            <Link href={`/orders/${issue.orderId}`} className="text-primary hover:underline">
              {t('courierIssues.detail.orderLink', { id: issue.orderId.slice(0, 8) })}
            </Link>
          </Text>
        </div>
        {open && can('courier_issues.resolve') && (
          <Button variant="primary" onClick={() => setDialog(true)} disabled={busy}>
            <CheckCircle2 size={16} /> {t('courierIssues.detail.markResolved')}
          </Button>
        )}
      </div>

      {open && cannotDeliver && issue.orderStatus === 'out_for_delivery' && (
        <Callout tone="danger" icon={Repeat2} title={t('courierIssues.detail.cannotDeliver.title')}>
          <p>{t('courierIssues.detail.cannotDeliver.body')}</p>
          {can('courier_issues.resolve') && (
            <div className="mt-3">
              <Button variant="primary" size="sm" onClick={() => setConfirmingHandover(true)} disabled={busy}>
                <Repeat2 size={15} /> {t('orders.detail.handover.action')}
              </Button>
            </div>
          )}
        </Callout>
      )}

      {/* A courier at a door, right now: the customer has been told, and the delivery will close this by itself. */}
      {open && issue.wait && (
        <div data-absent-wait>
          <Callout tone="warning" icon={Hourglass} title={t('courierIssues.detail.waiting.title')}>
            {t(waitOver ? 'courierIssues.detail.waiting.over' : 'courierIssues.detail.waiting.running', { ready: formatDateTime(issue.wait.readyAt) })}
          </Callout>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <Card className="flex flex-col gap-4 p-5 lg:col-span-2" as="section">
          <Text variant="subtitle">{t('courierIssues.detail.report')}</Text>

          <CourierIssueThread messages={courierIssueThreadOf(issue)} courierName={courierName} />

          {open &&
            (can('courier_issues.resolve') ? (
              <div className="border-t border-border pt-4">
                <ShopIssueComposer
                  label={t('courierIssues.thread.adminLabel')}
                  placeholder={t('courierIssues.thread.adminPlaceholder')}
                  hint={t('courierIssues.thread.adminHint')}
                  onSend={handleReply}
                />
              </div>
            ) : (
              <div className="flex gap-2 rounded-xl border border-dashed border-border px-3.5 py-3">
                <Info size={15} className="mt-[2px] shrink-0 text-muted-foreground" />
                <Text variant="caption" tone="muted">
                  {t('courierIssues.detail.openHint')}
                </Text>
              </div>
            ))}
        </Card>

        <div className="flex flex-col gap-6">
          {issue.contacts !== undefined && <OrderContacts contacts={issue.contacts} />}
          {issue.context && <OrderContextCard context={issue.context} status={issue.orderStatus} />}
        </div>
      </div>

      <ConfirmDialog
        open={dialog}
        title={t('courierIssues.detail.confirm.title')}
        description={t('courierIssues.detail.confirm.description')}
        confirmLabel={t('courierIssues.detail.markResolved')}
        tone="primary"
        requireReason
        reasonLabel={t('courierIssues.detail.confirm.noteLabel')}
        busy={busy}
        onConfirm={handleResolve}
        onCancel={() => setDialog(false)}
      />

      <ConfirmDialog
        open={confirmingHandover}
        title={t('orders.detail.handover.confirmTitle')}
        description={t('orders.detail.handover.confirmBody', { name: courierName })}
        confirmLabel={t('orders.detail.handover.action')}
        busy={busy}
        onConfirm={handleHandover}
        onCancel={() => setConfirmingHandover(false)}
      />
    </div>
  );
}
