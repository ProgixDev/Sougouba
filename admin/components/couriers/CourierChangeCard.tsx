'use client';
import { useState } from 'react';
import { ArrowRight, CheckCircle2, ExternalLink, FilePenLine, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { approveCourierChange, rejectCourierChange } from '@/lib/api/couriers';
import { formatDateTime } from '@/lib/format';
import { t, lazy, useLocale } from '@/lib/i18n';
import { VEHICLE_LABELS } from '@/lib/statusMeta';
import type { AdminCourierChange, CourierDocumentKind, CourierFileField } from '@/lib/types';

const FIELD_LABELS: Record<CourierFileField, string> = lazy(() => ({
  fullName: t('couriers.changes.fields.fullName'),
  vehicle: t('couriers.changes.fields.vehicle'),
  plate: t('couriers.changes.fields.plate'),
  licenceNumber: t('couriers.changes.fields.licenceNumber'),
  insurerName: t('couriers.changes.fields.insurerName'),
  policyNumber: t('couriers.changes.fields.policyNumber'),
  insuranceExpiry: t('couriers.changes.fields.insuranceExpiry'),
}));

const DOCUMENT_LABELS: Record<CourierDocumentKind, string> = lazy(() => ({
  id: t('couriers.detail.documents.id'),
  licence: t('couriers.detail.documents.licence'),
  insurance: t('couriers.detail.documents.insurance'),
}));

/** A value of the file as a person reads it: a vehicle by its name, nothing as a dash. */
function shown(field: CourierFileField, value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  return field === 'vehicle' ? (VEHICLE_LABELS[value as keyof typeof VEHICLE_LABELS] ?? value) : value;
}

/**
 * A change a courier asked to their approved file, for an administrator to
 * decide: what the file said when they asked, what they want it to say, the
 * papers they sent, and the two answers.
 *
 * The courier is working on the file as it stands while this waits — which is
 * what the card says first, so nobody approves in a hurry to "unblock" someone
 * who is not blocked. Approving writes the request onto the file; refusing
 * leaves it untouched and takes a reason the courier reads in the app.
 */
export function CourierChangeCard({ request, canDecide, onDecided }: { request: AdminCourierChange; canDecide: boolean; onDecided: () => void }) {
  useLocale();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [refusing, setRefusing] = useState(false);

  async function decide(approve: boolean, reason?: string) {
    setBusy(true);
    try {
      if (approve) await approveCourierChange(request.id);
      else await rejectCourierChange(request.id, reason ?? '');
      toast(approve ? 'success' : 'info', t(approve ? 'couriers.changes.toasts.approved' : 'couriers.changes.toasts.rejected', { name: request.courierName }));
    } catch (error) {
      // The server's sentence when the request moved meanwhile: decided, cancelled or replaced.
      toast('error', error instanceof Error ? error.message : t('couriers.detail.toasts.failed'));
    }
    setBusy(false);
    setRefusing(false);
    onDecided();
  }

  return (
    <Card elevated={false} className="border-mustard-500/50 bg-mustard-50/60 p-5 dark:bg-mustard-950/40" as="section">
      {/* `Card` passes no attribute of its own through: the hook a test finds this by is on what it holds. */}
      <div data-courier-change>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <FilePenLine size={17} className="shrink-0 text-mustard-700 dark:text-mustard-200" />
            <Text variant="subtitle">{t('couriers.changes.title')}</Text>
          </div>
          <Text variant="caption" tone="muted" className="mt-1">
            {t('couriers.changes.askedOn', { date: formatDateTime(request.createdAt) })} · {t('couriers.changes.stillWorking')}
          </Text>
        </div>
        {canDecide && (
          <div className="flex flex-wrap gap-2.5">
            <Button variant="primary" onClick={() => decide(true)} disabled={busy}>
              <CheckCircle2 size={16} /> {t('couriers.changes.approve')}
            </Button>
            <Button variant="destructive" onClick={() => setRefusing(true)} disabled={busy}>
              <XCircle size={16} /> {t('couriers.changes.reject')}
            </Button>
          </div>
        )}
      </div>

      {request.note && (
        <blockquote className="mt-4 rounded-xl border border-border bg-card px-4 py-3">
          <Text variant="label" tone="muted">
            {t('couriers.changes.note')}
          </Text>
          <Text variant="body" className="mt-0.5 whitespace-pre-line [overflow-wrap:anywhere]">
            {request.note}
          </Text>
        </blockquote>
      )}

      <div className="mt-4 overflow-hidden rounded-xl border border-border bg-card">
        {request.changed.length === 0 ? (
          <Text variant="body" tone="muted" className="px-4 py-3">
            {t('couriers.changes.papersOnly')}
          </Text>
        ) : (
          <table className="w-full border-collapse text-left" data-change-table>
            <thead>
              <tr className="border-b border-border">
                <th className="px-4 py-2.5 font-sans text-[0.75rem] font-semibold uppercase tracking-wide text-muted-foreground">{t('couriers.changes.columns.field')}</th>
                <th className="px-4 py-2.5 font-sans text-[0.75rem] font-semibold uppercase tracking-wide text-muted-foreground">{t('couriers.changes.columns.current')}</th>
                <th className="px-4 py-2.5 font-sans text-[0.75rem] font-semibold uppercase tracking-wide text-muted-foreground">{t('couriers.changes.columns.asked')}</th>
              </tr>
            </thead>
            <tbody>
              {request.changed.map((field) => (
                <tr key={field} className="border-b border-border last:border-b-0" data-field={field}>
                  <td className="px-4 py-3 font-sans text-[0.875rem] text-muted-foreground">{FIELD_LABELS[field]}</td>
                  <td className="px-4 py-3 font-sans text-[0.875rem] text-foreground">{shown(field, request.previous[field])}</td>
                  <td className="px-4 py-3 font-sans text-[0.875rem] font-semibold text-foreground">
                    <span className="inline-flex items-center gap-2">
                      <ArrowRight size={14} className="shrink-0 text-muted-foreground" />
                      {shown(field, request.requested[field])}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="mt-4">
        <Text variant="label" tone="muted" className="mb-2">
          {t('couriers.changes.papers')}
        </Text>
        {request.documents.length === 0 ? (
          <Text variant="body" tone="muted">
            {t('couriers.changes.noPapers')}
          </Text>
        ) : (
          <ul className="flex flex-col divide-y divide-border rounded-xl border border-border bg-card" data-change-papers>
            {request.documents.map((doc) => (
              <li key={doc.kind} className="flex items-center justify-between gap-3 px-4 py-3">
                <Text variant="body" className="font-medium">
                  {DOCUMENT_LABELS[doc.kind]}
                </Text>
                {doc.url ? (
                  <a href={doc.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
                    {t('common.actions.open')} <ExternalLink size={14} />
                  </a>
                ) : (
                  <Text variant="caption" tone="muted">
                    {t('couriers.detail.documents.linkUnavailable')}
                  </Text>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={refusing}
        title={t('couriers.changes.dialog.title')}
        description={t('couriers.changes.dialog.description')}
        confirmLabel={t('couriers.changes.reject')}
        tone="destructive"
        requireReason
        reasonLabel={t('couriers.changes.dialog.reason')}
        busy={busy}
        onConfirm={(reason) => decide(false, reason)}
        onCancel={() => setRefusing(false)}
      />
      </div>
    </Card>
  );
}
