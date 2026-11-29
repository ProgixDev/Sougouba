'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Skeleton } from '@/components/data/Skeleton';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { getShopIssue, resolveShopIssue } from '@/lib/api/shopIssues';
import { courierIssueStatusMeta, SHOP_ISSUE_REASON_LABELS } from '@/lib/statusMeta';
import { formatDateTime } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';
import type { AdminShopIssue } from '@/lib/types';
import { useAdmin } from '@/lib/permissions';

export default function ShopIssueDetailPage() {
  useLocale();
  const { id } = useParams<{ id: string }>();
  const { can } = useAdmin();
  const toast = useToast();
  const [issue, setIssue] = useState<AdminShopIssue | null | undefined>(undefined);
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
        <Skeleton className="h-40 rounded-card" />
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

  return (
    <div className="mx-auto flex max-w-content flex-col gap-6">
      <Breadcrumbs items={[{ label: t('shopIssues.list.title'), href: '/shop-issues' }, { label: `#${issue.orderId.slice(0, 8)}` }]} />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Text as="h1" variant="display">
              {t('shopIssues.detail.title', { reason: SHOP_ISSUE_REASON_LABELS[issue.reason] ?? issue.reason })}
            </Text>
            <StatusBadge label={issue.status === 'resolved' ? t('shopIssues.list.tabs.resolved') : meta.label} tone={meta.tone} />
          </div>
          <Text variant="body" tone="muted" className="mt-1">
            <Link href={`/merchants/${issue.vendorId}`} className="text-primary hover:underline">
              {issue.vendorName}
            </Link>{' '}
            ·{' '}
            <Link href={`/orders/${issue.orderId}`} className="text-primary hover:underline">
              {t('shopIssues.detail.orderLink', { id: issue.orderId.slice(0, 8) })}
            </Link>
          </Text>
          {/* Who the report may be about: the order's courier, and its customer. */}
          <Text variant="caption" tone="muted" className="mt-1">
            {issue.courierId ? (
              <Link href={`/couriers/${issue.courierId}`} className="hover:underline">
                {issue.courierName ?? '—'}
              </Link>
            ) : (
              t('shopIssues.detail.noCourier')
            )}
            {issue.customerName ? ` · ${t('shopIssues.detail.customer', { name: issue.customerName })}` : ''}
          </Text>
        </div>
        {issue.status === 'open' && can('courier_issues.resolve') && (
          <Button variant="primary" onClick={() => setDialog(true)} disabled={busy}>
            <CheckCircle2 size={16} /> {t('shopIssues.detail.markResolved')}
          </Button>
        )}
      </div>

      <Card className="p-5">
        <Text variant="subtitle" className="mb-3">
          {t('shopIssues.detail.report')}
        </Text>
        <div className="rounded-lg bg-destructive/5 p-3">
          <div className="mb-1 flex items-center justify-between">
            <Text variant="label">{issue.vendorName}</Text>
            <Text variant="caption" tone="muted">
              {formatDateTime(issue.at)}
            </Text>
          </div>
          <Text variant="body" className="whitespace-pre-line">
            {issue.message}
          </Text>
        </div>
        {issue.status === 'resolved' && issue.resolution && (
          <div className="mt-3 rounded-lg bg-muted p-3">
            <div className="mb-1 flex items-center justify-between">
              <Text variant="label">Sougouba</Text>
              {issue.resolvedAt && (
                <Text variant="caption" tone="muted">
                  {t('shopIssues.detail.resolvedOn', { date: formatDateTime(issue.resolvedAt) })}
                </Text>
              )}
            </div>
            <Text variant="body" className="whitespace-pre-line">
              {issue.resolution}
            </Text>
          </div>
        )}
      </Card>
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
