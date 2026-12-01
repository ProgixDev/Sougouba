'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, Info } from 'lucide-react';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Skeleton } from '@/components/data/Skeleton';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { OrderContacts } from '@/components/orders/OrderContacts';
import { OrderContextCard } from '@/components/orders/OrderContextCard';
import { ShopIssueComposer, ShopIssueThread, shopIssueThreadOf } from '@/components/orders/ShopIssueThread';
import { useToast } from '@/components/Toast';
import { getShopIssue, replyToShopIssue, resolveShopIssue, uploadShopIssuePhoto } from '@/lib/api/shopIssues';
import { courierIssueStatusMeta, SHOP_ISSUE_REASON_LABELS } from '@/lib/statusMeta';
import { formatDateTime } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';
import type { AdminShopIssueDetail } from '@/lib/types';
import { useAdmin } from '@/lib/permissions';

/**
 * One problem a shop reported on one of its orders, as a conversation with it.
 *
 * The report alone is a sentence — often "call me" — so the page lets the team
 * write back without closing it (the shop is told, and answers from its app),
 * and puts next to it what acting on it needs: how to reach the shop, the
 * customer and the courier, and the order itself, as a dispute shows it.
 * « Marquer traité » closes the conversation with a conclusion.
 */
export default function ShopIssueDetailPage() {
  useLocale();
  const { id } = useParams<{ id: string }>();
  const { can } = useAdmin();
  const toast = useToast();
  const [issue, setIssue] = useState<AdminShopIssueDetail | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(false);

  async function load() {
    // Anything but the report itself reads as "not found": a mistyped address
    // should say so rather than leave a skeleton up.
    setIssue(await getShopIssue(id).catch(() => null));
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
        <Text variant="title">{t('shopIssues.detail.notFound')}</Text>
      </div>
    );
  }

  const meta = courierIssueStatusMeta(issue.status);
  const open = issue.status === 'open';

  async function handleResolve(note?: string) {
    setBusy(true);
    try {
      // The note is mandatory server-side (min 5 chars): it is the answer the
      // shop reads under its own message.
      await resolveShopIssue(issue!.orderId, note ?? '');
      setDialog(false);
      toast('success', t('shopIssues.detail.resolved'));
      await load();
    } finally {
      setBusy(false);
    }
  }

  /** A message to the shop — words, photos or both — the report staying open. The server answers with the report as it then stands. */
  async function handleReply(body: string, attachments: string[]) {
    setIssue(await replyToShopIssue(issue!.orderId, body, attachments));
    toast('success', t('shopIssues.detail.replied'));
  }

  return (
    <div className="mx-auto flex max-w-content flex-col gap-6">
      <Breadcrumbs items={[{ label: t('shopIssues.list.title'), href: '/shop-issues' }, { label: `#${issue.orderId.slice(0, 8)}` }]} />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Text as="h1" variant="display">
              {t('shopIssues.detail.title', { reason: SHOP_ISSUE_REASON_LABELS[issue.reason] ?? issue.reason })}
            </Text>
            <StatusBadge label={open ? meta.label : t('shopIssues.detail.statusResolved')} tone={meta.tone} />
            {/* Whose turn it is, on an open report. Not said by an API from before the conversation. */}
            {open && issue.awaitingShop !== undefined && (
              <StatusBadge
                label={issue.awaitingShop ? t('shopIssues.list.awaitingShop') : t('shopIssues.detail.yourTurn')}
                tone={issue.awaitingShop ? 'neutral' : 'warning'}
              />
            )}
          </div>
          <Text variant="body" tone="muted" className="mt-1">
            {t('shopIssues.detail.reportedBy', { shop: issue.vendorName, date: formatDateTime(issue.at) })} ·{' '}
            <Link href={`/orders/${issue.orderId}`} className="text-primary hover:underline">
              {t('shopIssues.detail.orderLink', { id: issue.orderId.slice(0, 8) })}
            </Link>
          </Text>
        </div>
        {open && can('courier_issues.resolve') && (
          <Button variant="primary" onClick={() => setDialog(true)} disabled={busy}>
            <CheckCircle2 size={16} /> {t('shopIssues.detail.markResolved')}
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <Card className="flex flex-col gap-4 p-5 lg:col-span-2" as="section">
          <Text variant="subtitle">{t('shopIssues.detail.report')}</Text>

          <ShopIssueThread messages={shopIssueThreadOf(issue)} shopName={issue.vendorName} viewer="admin" />

          {open &&
            (can('courier_issues.resolve') ? (
              <div className="border-t border-border pt-4">
                <ShopIssueComposer
                  label={t('shopIssues.thread.adminLabel')}
                  placeholder={t('shopIssues.thread.adminPlaceholder')}
                  hint={t('shopIssues.thread.adminHint')}
                  upload={(file) => uploadShopIssuePhoto(issue.orderId, file)}
                  onSend={handleReply}
                />
              </div>
            ) : (
              <div className="flex gap-2 rounded-xl border border-dashed border-border px-3.5 py-3">
                <Info size={15} className="mt-[2px] shrink-0 text-muted-foreground" />
                <Text variant="caption" tone="muted">
                  {t('shopIssues.detail.openHint')}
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
        title={t('shopIssues.detail.confirm.title')}
        description={t('shopIssues.detail.confirm.description')}
        confirmLabel={t('shopIssues.detail.markResolved')}
        tone="primary"
        requireReason
        reasonLabel={t('shopIssues.detail.confirm.noteLabel')}
        busy={busy}
        onConfirm={handleResolve}
        onCancel={() => setDialog(false)}
      />
    </div>
  );
}
