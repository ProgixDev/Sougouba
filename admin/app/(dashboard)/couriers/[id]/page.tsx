'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { CheckCircle2, XCircle, Ban, Phone, Car, Clock, ShieldCheck, MapPin, ExternalLink, PencilLine, PackageX } from 'lucide-react';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { Avatar } from '@/components/insights/Insights';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Skeleton } from '@/components/data/Skeleton';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CourierChangeCard } from '@/components/couriers/CourierChangeCard';
import { useToast } from '@/components/Toast';
import { getCourier, approveCourier, rejectCourier, requestCourierChanges, suspendCourier } from '@/lib/api/couriers';
import { courierStatusMeta, VEHICLE_LABELS } from '@/lib/statusMeta';
import { formatDate } from '@/lib/format';
import { mediaUrl } from '@/lib/media';
import { t, lazy, useLocale } from '@/lib/i18n';
import type { AdminCourierDetail, CourierDocumentKind } from '@/lib/types';
import { useAdmin } from '@/lib/permissions';

export default function CourierDetailPage() {
  useLocale();
  const { id } = useParams<{ id: string }>();
  const { can } = useAdmin();
  const toast = useToast();

  const [courier, setCourier] = useState<AdminCourierDetail | null | undefined>(undefined);
  const [dialog, setDialog] = useState<'changes' | 'reject' | 'suspend' | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    // The decision reason is `statusReason` on the row now, not a separate
    // localStorage notes map.
    try {
      setCourier(await getCourier(id));
    } catch {
      setCourier(null);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (courier === undefined) {
    return (
      <div className="mx-auto flex max-w-content flex-col gap-4">
        <Skeleton className="h-6 w-64" />
        <Skeleton className="h-40 rounded-card" />
      </div>
    );
  }
  if (courier === null) {
    return (
      <div className="mx-auto max-w-content">
        <Text variant="title">{t('couriers.detail.notFound')}</Text>
      </div>
    );
  }

  const meta = courierStatusMeta(courier.status);
  // In a public bucket, unlike the papers below: no signed link, and it does not expire.
  const portrait = mediaUrl(courier.photoUrl ?? courier.account.avatarUrl);

  async function handleApprove() {
    setBusy(true);
    try {
      await approveCourier(courier!.id);
      toast('success', t('couriers.detail.toasts.approved', { name: courier!.fullName }));
    } catch (error) {
      toast('error', error instanceof Error ? error.message : t('couriers.detail.toasts.failed'));
    }
    setBusy(false);
    load();
  }

  /**
   * Three decisions that need a reason, three distinct calls — see the
   * merchant page for why reject and suspend are not one. Asking for
   * corrections is the third: the file goes back to the courier, open.
   */
  async function handleDecision(reason?: string) {
    const decision = dialog;
    setBusy(true);
    try {
      if (decision === 'changes') await requestCourierChanges(courier!.id, reason ?? '');
      else if (decision === 'reject') await rejectCourier(courier!.id, reason ?? '');
      else await suspendCourier(courier!.id, reason ?? '');
      toast(
        'info',
        t(
          decision === 'changes'
            ? 'couriers.detail.toasts.changesRequested'
            : decision === 'reject'
              ? 'couriers.detail.toasts.rejected'
              : 'couriers.detail.toasts.suspended',
          { name: courier!.fullName }
        )
      );
    } catch (error) {
      toast('error', error instanceof Error ? error.message : t('couriers.detail.toasts.failed'));
    }
    setBusy(false);
    setDialog(null);
    load();
  }

  return (
    <div className="mx-auto flex max-w-content flex-col gap-6">
      <Breadcrumbs items={[{ label: t('couriers.list.title'), href: '/couriers' }, { label: courier.fullName }]} />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {/* The courier's own portrait first: it is the one a customer is shown.
                The account's is the same photo, kept as the fallback for a file
                whose portrait was saved before the two were written together. */}
            <Avatar name={courier.fullName} src={courier.photoUrl ?? courier.account.avatarUrl} size={48} />
            <Text as="h1" variant="display">
              {courier.fullName}
            </Text>
            <StatusBadge label={meta.label} tone={meta.tone} />
          </div>
          <Text variant="body" tone="muted" className="mt-1">
            {VEHICLE_LABELS[courier.vehicle]} · {courier.city}
          </Text>
        </div>
        {can('couriers.decide') && (
        <div className="flex flex-wrap gap-2.5">
          {courier.status !== 'approved' && courier.status !== 'rejected' && (
            <Button variant="primary" onClick={handleApprove} disabled={busy}>
              <CheckCircle2 size={16} /> {t('couriers.detail.actions.approve')}
            </Button>
          )}
          {/* The answer for a file that is fixable: a blurred photo, a mistyped number. */}
          {courier.status === 'pending' && (
            <Button variant="outline" onClick={() => setDialog('changes')} disabled={busy}>
              <PencilLine size={16} /> {t('couriers.detail.actions.requestChanges')}
            </Button>
          )}
          {/* Also while it waits on the courier: a correction that never comes still has to be closed. */}
          {(courier.status === 'pending' || courier.status === 'changes_requested') && (
            <Button variant="destructive" onClick={() => setDialog('reject')} disabled={busy}>
              <XCircle size={16} /> {t('couriers.detail.actions.reject')}
            </Button>
          )}
          {courier.status === 'approved' && (
            <Button variant="destructive" onClick={() => setDialog('suspend')} disabled={busy}>
              <Ban size={16} /> {t('couriers.detail.actions.suspend')}
            </Button>
          )}
        </div>
        )}
      </div>

      {/* The same words mean three things: what is asked of the courier, what
          had been asked of a file that has since come back, or why a file was
          closed. Only the last is the red of a decision against someone. */}
      {courier.statusReason && (courier.status === 'changes_requested' || courier.status === 'pending') ? (
        <Card elevated={false} className="border-mustard-500/40 bg-mustard-50 p-4 dark:bg-mustard-950">
          <Text variant="label">
            {t(courier.status === 'pending' ? 'couriers.detail.resubmitted' : 'couriers.detail.changesRequested')}
          </Text>
          <Text variant="body" className="mt-1">
            {courier.statusReason}
          </Text>
        </Card>
      ) : courier.statusReason && (
        <Card elevated={false} className="border-destructive/30 bg-destructive/5 p-4">
          <Text variant="label" tone="destructive">
            {t('couriers.detail.statusReason')}
          </Text>
          <Text variant="body" className="mt-1">
            {courier.statusReason}
          </Text>
        </Card>
      )}

      {/* Insurance that has run out is the one thing on an approved file that
          stops a courier by itself: said here, where the file is read. */}
      {courier.status === 'approved' && courier.insuranceStanding === 'expired' && (
        <Card elevated={false} className="border-destructive/30 bg-destructive/5 p-4">
          <div data-insurance-expired>
            <Text variant="label" tone="destructive">
              {t('couriers.detail.insurance.expiredTitle')}
            </Text>
            <Text variant="body" className="mt-1">
              {t('couriers.detail.insurance.expiredBody')}
            </Text>
          </div>
        </Card>
      )}

      {/* A change the courier asked to this file, waiting for a decision. */}
      {courier.changeRequest && <CourierChangeCard request={courier.changeRequest} canDecide={can('couriers.decide')} onDecided={load} />}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <Text variant="subtitle" className="mb-4">
            {t('couriers.detail.file.title')}
          </Text>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={t('couriers.detail.file.phone')} value={courier.phone} icon={Phone} />
            <Field label={t('couriers.detail.file.vehicle')} value={`${VEHICLE_LABELS[courier.vehicle]}${courier.plate ? ` · ${courier.plate}` : ''}`} icon={Car} />
            {courier.licenceNumber && <Field label={t('couriers.detail.file.licence')} value={courier.licenceNumber} icon={ShieldCheck} />}
            {courier.insurance && (
              <>
                <Field label={t('couriers.detail.file.insurer')} value={courier.insurance.insurerName} icon={ShieldCheck} />
                <Field label={t('couriers.detail.file.policy')} value={courier.insurance.policyNumber} icon={ShieldCheck} />
                <Field
                  label={t('couriers.detail.file.expiry')}
                  value={courier.insurance.expiry}
                  icon={ShieldCheck}
                  badge={
                    courier.insuranceStanding === 'expired'
                      ? { label: t('couriers.detail.insurance.expired'), tone: 'destructive' }
                      : courier.insuranceStanding === 'expiring'
                        ? { label: t('couriers.detail.insurance.expiring', { days: Math.max(0, courier.insuranceDaysLeft ?? 0) }), tone: 'warning' }
                        : undefined
                  }
                />
              </>
            )}
            <Field label={t('couriers.detail.file.joinedOn')} value={formatDate(courier.joinedAt)} icon={ShieldCheck} />
          </dl>

          {/* Every paper this vehicle calls for is listed, attached or not: a
              file that came without one — from a build of the app that could not
              attach any — must say so, not look complete. */}
          <div className="mt-5">
            <Text variant="label" tone="muted" className="mb-2">
              {t('couriers.detail.documents.title')}
            </Text>
            <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
              {/* The portrait leads the list: it is what the reviewer sets beside
                  the piece of ID, and what the customer is shown at the door.
                  Large enough to compare a face — the header's is a thumbnail. */}
              <li className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex items-center gap-3">
                  {portrait && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={portrait}
                      alt={t('couriers.detail.documents.photoAlt', { name: courier.fullName })}
                      className="h-20 w-20 shrink-0 rounded-xl bg-muted object-cover"
                    />
                  )}
                  <Text variant="body" className="font-medium">
                    {t('couriers.detail.documents.photo')}
                  </Text>
                </div>
                {portrait ? (
                  <a
                    href={portrait}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
                  >
                    {t('common.actions.open')} <ExternalLink size={14} />
                  </a>
                ) : (
                  <Text variant="caption" tone="destructive" className="font-semibold">
                    {t('couriers.detail.documents.missing')}
                  </Text>
                )}
              </li>
              {expectedDocuments(courier.vehicle).map((kind) => {
                const doc = courier.documents?.find((d) => d.kind === kind);
                return (
                  <li key={kind} className="flex items-center justify-between gap-3 px-4 py-3">
                    <Text variant="body" className="font-medium">
                      {DOCUMENT_LABELS[kind]}
                    </Text>
                    {!doc ? (
                      <Text variant="caption" tone="destructive" className="font-semibold">
                        {t('couriers.detail.documents.missing')}
                      </Text>
                    ) : doc.url ? (
                      <a
                        href={doc.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
                      >
                        {t('common.actions.open')} <ExternalLink size={14} />
                      </a>
                    ) : (
                      <Text variant="caption" tone="muted">
                        {t('couriers.detail.documents.linkUnavailable')}
                      </Text>
                    )}
                  </li>
                );
              })}
            </ul>
            {courier.documents && courier.documents.length > 0 && (
              <Text variant="caption" tone="muted" className="mt-2">
                {t('couriers.detail.documents.linksExpire')}
              </Text>
            )}
          </div>
        </Card>

        <Card className="p-5">
          <Text variant="subtitle" className="mb-4">
            {t('couriers.detail.details.title')}
          </Text>
          <dl className="flex flex-col gap-4">
            <Field label={t('couriers.detail.details.area')} value={courier.city} icon={MapPin} />
            {courier.status === 'approved' && (
              <>
                <Field label={t('couriers.detail.details.rating')} value={courier.rating.toFixed(1)} icon={ShieldCheck} />
                <Field label={t('couriers.detail.details.deliveries')} value={String(courier.deliveryCount)} icon={ShieldCheck} />
                {/* How many of them ran late — said only when the server counts it. */}
                {courier.stats?.lateDeliveries !== undefined && (
                  <Field
                    label={t('couriers.detail.details.lateDeliveries')}
                    value={t('couriers.detail.details.lateOf', { late: courier.stats.lateDeliveries, total: courier.deliveryCount })}
                    icon={Clock}
                  />
                )}
                {/* Picked up and never delivered — not the same thing as late. */}
                {courier.stats?.notDelivered !== undefined && (
                  <Field label={t('couriers.detail.details.notDelivered')} value={String(courier.stats.notDelivered)} icon={PackageX} />
                )}
              </>
            )}
          </dl>
        </Card>
      </div>

      <ConfirmDialog
        open={dialog !== null}
        title={
          dialog === 'changes'
            ? t('couriers.detail.dialog.changesTitle')
            : dialog === 'reject'
              ? t('couriers.detail.dialog.rejectTitle')
              : t('couriers.detail.dialog.suspendTitle')
        }
        description={
          dialog === 'changes'
            ? t('couriers.detail.dialog.changesDescription')
            : dialog === 'reject'
              ? t('couriers.detail.dialog.rejectDescription')
              : t('couriers.detail.dialog.suspendDescription')
        }
        confirmLabel={
          dialog === 'changes'
            ? t('couriers.detail.actions.requestChanges')
            : dialog === 'reject'
              ? t('couriers.detail.actions.reject')
              : t('couriers.detail.actions.suspend')
        }
        tone={dialog === 'changes' ? 'primary' : 'destructive'}
        requireReason
        reasonLabel={dialog === 'changes' ? t('couriers.detail.dialog.changesReason') : t('common.confirm.reason')}
        busy={busy}
        onConfirm={handleDecision}
        onCancel={() => setDialog(null)}
      />
    </div>
  );
}

/** What a file should carry: ID for everyone, the licence and the insurance for a motor vehicle. */
function expectedDocuments(vehicle: AdminCourierDetail['vehicle']): CourierDocumentKind[] {
  return vehicle === 'bike' ? ['id'] : ['id', 'licence', 'insurance'];
}

const DOCUMENT_LABELS: Record<CourierDocumentKind, string> = lazy(() => ({
  id: t('couriers.detail.documents.id'),
  licence: t('couriers.detail.documents.licence'),
  insurance: t('couriers.detail.documents.insurance'),
}));

function Field({
  label,
  value,
  icon: Icon,
  badge,
}: {
  label: string;
  value: string;
  icon: typeof Phone;
  /** Something about the value worth a second look: an expiry that is close, or past. */
  badge?: { label: string; tone: 'warning' | 'destructive' };
}) {
  useLocale();
  return (
    <div className="flex flex-wrap gap-2.5">
      <Icon size={15} className="mt-0.5 shrink-0 text-muted-foreground" />
      <div>
        <Text variant="caption" tone="muted">
          {label}
        </Text>
        <div className="flex flex-wrap items-center gap-2">
          <Text variant="body" className="font-medium">
            {value}
          </Text>
          {badge && <StatusBadge label={badge.label} tone={badge.tone} />}
        </div>
      </div>
    </div>
  );
}
