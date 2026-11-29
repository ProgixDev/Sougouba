'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, CircleHelp, Star, XCircle } from 'lucide-react';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Skeleton } from '@/components/data/Skeleton';
import { Dialog } from '@/components/Dialog';
import { DisputeThread } from '@/components/disputes/DisputeThread';
import { useToast } from '@/components/Toast';
import { ApiError } from '@/lib/api/client';
import { askDisputeParty, getDispute, resolveDispute } from '@/lib/api/disputes';
import { disputeStatusMeta, DISPUTE_REASON_LABELS } from '@/lib/statusMeta';
import { formatCad, formatDateTime } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';
import type { AdminDisputeDetail, DisputeMessage } from '@/lib/types';
import { useAdmin } from '@/lib/permissions';

const fieldClass =
  'w-full rounded-lg border-[1.5px] border-border-strong bg-card p-3 font-sans text-[0.875rem] outline-none focus:border-primary focus:shadow-[0_0_0_4px_rgb(var(--color-ring)/0.12)]';
const labelClass = 'mb-1.5 block font-sans text-[0.75rem] font-semibold text-foreground';

/**
 * One dispute: its thread, the order behind it, and the three things an
 * administrator can do — ask one side a question, accept the claim (with or
 * without a refund), or reject it.
 *
 * It used to be one message each way and two buttons. The thread now holds
 * everything both sides wrote and photographed; the order's contents, its
 * delivery proof and the marks the shopper gave it sit beside it, because that
 * is what a decision is made against.
 */
export default function DisputeDetailPage() {
  useLocale();
  const { id } = useParams<{ id: string }>();
  const { can } = useAdmin();
  const toast = useToast();
  const [dispute, setDispute] = useState<AdminDisputeDetail | null | undefined>(undefined);
  const [dialog, setDialog] = useState<'resolved' | 'rejected' | 'ask' | null>(null);

  async function load() {
    // Anything but the dispute itself reads as "not found": a mistyped address
    // should say so rather than leave a skeleton up.
    setDispute(await getDispute(id).catch(() => null));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (dispute === undefined) {
    return (
      <div className="mx-auto flex max-w-content flex-col gap-4">
        <Skeleton className="h-6 w-64" />
        <Skeleton className="h-40 rounded-card" />
      </div>
    );
  }
  if (dispute === null) {
    return (
      <div className="mx-auto max-w-content">
        <Text variant="title">{t('disputes.detail.notFound')}</Text>
      </div>
    );
  }

  const meta = disputeStatusMeta(dispute.status);
  const settled = dispute.status === 'resolved' || dispute.status === 'rejected';
  // An API older than the thread sends each side's first words and nothing else.
  const messages = dispute.messages ?? threadFromColumns(dispute);
  const context = dispute.context ?? null;

  return (
    <div className="mx-auto flex max-w-content flex-col gap-6">
      <Breadcrumbs items={[{ label: t('disputes.list.title'), href: '/disputes' }, { label: `#${dispute.orderId.slice(0, 8)}` }]} />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Text as="h1" variant="display">
              {t('disputes.detail.title', { reason: DISPUTE_REASON_LABELS[dispute.reason] ?? dispute.reason })}
            </Text>
            <StatusBadge label={meta.label} tone={meta.tone} />
            {!settled && dispute.waitingOn && <StatusBadge label={t(`disputes.detail.waitingOn.${dispute.waitingOn}`)} tone="warning" />}
          </div>
          {/* Who is who: the two names used to stand side by side with nothing to tell them apart. */}
          <Text variant="body" tone="muted" className="mt-1">
            {t('disputes.detail.customer', { name: dispute.customerName ?? '—' })} ·{' '}
            {dispute.vendorId ? (
              <Link href={`/merchants/${dispute.vendorId}`} className="text-primary hover:underline">
                {t('disputes.detail.shop', { name: dispute.vendorName })}
              </Link>
            ) : (
              t('disputes.detail.shop', { name: dispute.vendorName })
            )}{' '}
            ·{' '}
            <Link href={`/orders/${dispute.orderId}`} className="text-primary hover:underline">
              {t('disputes.detail.orderLink', { id: dispute.orderId.slice(0, 8) })}
            </Link>
          </Text>
        </div>
        {!settled && can('disputes.resolve') && (
          <div className="flex flex-wrap gap-2.5">
            <Button variant="outline" onClick={() => setDialog('ask')}>
              <CircleHelp size={16} /> {t('disputes.detail.ask')}
            </Button>
            <Button variant="primary" onClick={() => setDialog('resolved')}>
              <CheckCircle2 size={16} /> {t('disputes.detail.markResolved')}
            </Button>
            <Button variant="outline" onClick={() => setDialog('rejected')}>
              <XCircle size={16} /> {t('disputes.detail.rejectClaim')}
            </Button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <Text variant="subtitle" className="mb-4">
            {t('disputes.detail.thread.title')}
          </Text>
          <DisputeThread
            messages={messages}
            viewer="admin"
            status={dispute.status}
            resolution={dispute.resolution}
            refundCad={dispute.decisionRefundCad}
            resolvedAt={dispute.resolvedAt}
          />
        </Card>

        {context && <OrderContext dispute={dispute} context={context} />}
      </div>

      <AskDialog
        open={dialog === 'ask'}
        onClose={() => setDialog(null)}
        onSend={async (to, message) => {
          setDispute(await askDisputeParty(dispute.orderId, to, message));
          setDialog(null);
          toast('success', t('disputes.detail.askDialog.sent'));
        }}
      />
      <DecideDialog
        outcome={dialog === 'resolved' || dialog === 'rejected' ? dialog : null}
        dispute={dispute}
        onClose={() => setDialog(null)}
        onDecide={async (outcome, note, refundCad) => {
          await resolveDispute(dispute.orderId, note, outcome, refundCad);
          setDialog(null);
          toast('success', outcome === 'resolved' ? t('disputes.detail.toast.resolved') : t('disputes.detail.toast.rejected'));
          await load();
        }}
      />
    </div>
  );
}

/** Each side's first words as a thread, for an API that keeps nothing more. */
function threadFromColumns(dispute: AdminDisputeDetail): DisputeMessage[] {
  const thread: DisputeMessage[] = [
    { id: 'opened', author: 'customer', kind: 'message', addressedTo: null, body: dispute.message, attachments: [], createdAt: dispute.openedAt },
  ];
  if (dispute.merchantReply) {
    thread.push({
      id: 'answered',
      author: 'merchant',
      kind: 'message',
      addressedTo: null,
      body: dispute.merchantReply,
      attachments: [],
      createdAt: dispute.answeredAt ?? dispute.openedAt,
    });
  }
  return thread;
}

/** What the server said, when the refusal has a sentence of its own; the generic one otherwise. */
function failure(error: unknown): string {
  return error instanceof ApiError && error.status >= 400 && error.status < 500 && error.message
    ? error.message
    : t('disputes.detail.toast.failed');
}

/** The order behind the dispute: what a decision is made against. */
function OrderContext({ dispute, context }: { dispute: AdminDisputeDetail; context: NonNullable<AdminDisputeDetail['context']> }) {
  useLocale();
  const proof = context.proof;
  const methods: Record<string, string> = {
    pin: t('disputes.detail.context.proofMethod.pin'),
    photo: t('disputes.detail.context.proofMethod.photo'),
    signature: t('disputes.detail.context.proofMethod.signature'),
  };
  return (
    <Card className="flex flex-col gap-5 p-5" as="section">
      <div>
        <Text variant="subtitle" className="mb-3">
          {t('disputes.detail.context.title')}
        </Text>
        <ul className="flex flex-col gap-1.5">
          {context.items.map((item, index) => (
            <li key={`${item.name}-${index}`} className="flex items-baseline justify-between gap-3">
              <Text variant="body">
                {item.qty} × {item.name}
              </Text>
              <Text variant="body" className="tabular">
                {formatCad(item.qty * item.unitPriceCad)}
              </Text>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-col gap-1 border-t border-border pt-3">
          <Line label={t('disputes.detail.context.subtotal')} value={formatCad(context.subtotalCad)} />
          <Line label={t('disputes.detail.context.delivery')} value={formatCad(context.deliveryFeeCad)} />
          <Line label={t('disputes.detail.context.total')} value={formatCad(context.totalCad)} strong />
          {dispute.refundedAt && dispute.refundAmountCad !== null && (
            <Text variant="caption" className="mt-1 text-destructive">
              {t('disputes.detail.context.alreadyRefunded', { amount: formatCad(dispute.refundAmountCad) })}
            </Text>
          )}
        </div>
      </div>

      <div>
        <Text variant="label" className="mb-1.5">
          {t('disputes.detail.context.courier')}
        </Text>
        {context.courier ? (
          <Link href={`/couriers/${context.courier.id}`} className="font-sans text-[0.875rem] text-primary hover:underline">
            {context.courier.fullName}
          </Link>
        ) : (
          <Text variant="body" tone="muted">
            {t('disputes.detail.context.noCourier')}
          </Text>
        )}
        {context.deliveredAt && (
          <Text variant="caption" tone="muted" className="mt-0.5">
            {t('disputes.detail.context.deliveredAt', { date: formatDateTime(context.deliveredAt) })}
          </Text>
        )}
      </div>

      <div>
        <Text variant="label" className="mb-1.5">
          {t('disputes.detail.context.proof')}
        </Text>
        {proof ? (
          <>
            <Text variant="body">
              {methods[proof.method] ?? proof.method} · {formatDateTime(proof.at)}
            </Text>
            {proof.note && (
              <Text variant="caption" tone="muted" className="mt-0.5">
                {proof.note}
              </Text>
            )}
            {proof.imageUrl && (
              <a href={proof.imageUrl} target="_blank" rel="noreferrer" title={t('disputes.detail.context.proofOpen')} className="mt-2 block w-fit">
                {/* A signed, short-lived link from private Storage: nothing for an image optimiser to cache. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={proof.imageUrl} alt={t('disputes.detail.context.proof')} className="h-28 w-28 rounded-lg border border-border bg-white object-cover" />
              </a>
            )}
          </>
        ) : (
          <Text variant="body" tone="muted">
            {t('disputes.detail.context.noProof')}
          </Text>
        )}
      </div>

      <div>
        <Text variant="label" className="mb-1.5">
          {t('disputes.detail.context.review')}
        </Text>
        {context.review ? (
          <>
            <Stars label={t('disputes.detail.context.reviewShop')} value={context.review.vendorRating} />
            {context.review.courierRating !== null && <Stars label={t('disputes.detail.context.reviewCourier')} value={context.review.courierRating} />}
            {context.review.comment && (
              <Text variant="caption" tone="muted" className="mt-1">
                « {context.review.comment} »
              </Text>
            )}
          </>
        ) : (
          <Text variant="body" tone="muted">
            {t('disputes.detail.context.noReview')}
          </Text>
        )}
      </div>
    </Card>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <Text variant="body" tone={strong ? 'default' : 'muted'} className={strong ? 'font-semibold' : ''}>
        {label}
      </Text>
      <Text variant="body" className={`tabular ${strong ? 'font-bold' : ''}`}>
        {value}
      </Text>
    </div>
  );
}

function Stars({ label, value }: { label: string; value: number }) {
  useLocale();
  return (
    <div className="flex items-center justify-between gap-3" title={t('disputes.detail.context.stars', { count: value })}>
      <Text variant="body">{label}</Text>
      <span className="flex items-center gap-0.5" aria-label={t('disputes.detail.context.stars', { count: value })}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Star key={n} size={14} className={n <= value ? 'fill-mustard-500 text-mustard-500' : 'text-border-strong'} />
        ))}
      </span>
    </div>
  );
}

/** A question for one side of the dispute. */
function AskDialog({ open, onClose, onSend }: { open: boolean; onClose: () => void; onSend: (to: 'customer' | 'merchant', message: string) => Promise<void> }) {
  useLocale();
  const [to, setTo] = useState<'customer' | 'merchant'>('customer');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setMessage('');
      setError(null);
      setTo('customer');
    }
  }, [open]);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      await onSend(to, message.trim());
    } catch (e) {
      setError(failure(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      title={t('disputes.detail.askDialog.title')}
      description={t('disputes.detail.askDialog.description')}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy} className="w-full sm:w-auto">
            {t('common.actions.cancel')}
          </Button>
          <Button variant="primary" onClick={send} disabled={busy || message.trim().length < 5} className="w-full sm:w-auto">
            {busy ? t('common.states.wait') : t('disputes.detail.askDialog.send')}
          </Button>
        </>
      }
    >
      <fieldset>
        <legend className={labelClass}>{t('disputes.detail.askDialog.to')}</legend>
        <div className="flex flex-wrap gap-2">
          {(['customer', 'merchant'] as const).map((side) => (
            <label
              key={side}
              className={`flex cursor-pointer items-center gap-2 rounded-full border-[1.5px] px-4 py-2 font-sans text-[0.8125rem] font-semibold ${
                to === side ? 'border-primary bg-primary/10 text-foreground' : 'border-border-strong text-muted-foreground'
              }`}
            >
              <input type="radio" name="ask-to" value={side} checked={to === side} onChange={() => setTo(side)} className="sr-only" />
              {side === 'customer' ? t('disputes.detail.askDialog.toCustomer') : t('disputes.detail.askDialog.toMerchant')}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label htmlFor="ask-message" className={labelClass}>
          {t('disputes.detail.askDialog.message')} <span className="text-destructive">*</span>
        </label>
        <textarea id="ask-message" value={message} onChange={(e) => setMessage(e.target.value)} rows={3} maxLength={2000} className={`${fieldClass} resize-none`} />
        {error && <p className="mt-1.5 font-sans text-[0.75rem] text-destructive">{error}</p>}
      </div>
    </Dialog>
  );
}

type RefundChoice = 'full' | 'partial' | 'none';

/**
 * The decision: the claim accepted — with the whole order refunded, part of it,
 * or nothing — or rejected. Always with an explanation, which both sides read.
 */
function DecideDialog({
  outcome,
  dispute,
  onClose,
  onDecide,
}: {
  outcome: 'resolved' | 'rejected' | null;
  dispute: AdminDisputeDetail;
  onClose: () => void;
  onDecide: (outcome: 'resolved' | 'rejected', note: string, refundCad?: number) => Promise<void>;
}) {
  useLocale();
  const [refund, setRefund] = useState<RefundChoice>('none');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (outcome === null) {
      setRefund('none');
      setAmount('');
      setNote('');
      setError(null);
    }
  }, [outcome]);

  if (outcome === null) return null;

  const total = dispute.orderTotalCad;
  // An order refunds once: one already refunded can still have its claim
  // accepted, and the decision then moves no more money.
  const alreadyRefunded = dispute.refundedAt !== null;
  const partial = Number(amount.replace(',', '.'));
  const partialValid = Number.isFinite(partial) && partial >= 0.01 && partial <= total;
  const refundCad =
    outcome !== 'resolved' || alreadyRefunded || refund === 'none' ? undefined : refund === 'full' ? total : partialValid ? Math.round(partial * 100) / 100 : undefined;
  const ready = note.trim().length >= 5 && (outcome !== 'resolved' || alreadyRefunded || refund !== 'partial' || partialValid);

  async function decide() {
    if (!outcome) return;
    setBusy(true);
    setError(null);
    try {
      await onDecide(outcome, note.trim(), refundCad);
    } catch (e) {
      setError(failure(e));
    } finally {
      setBusy(false);
    }
  }

  const choices: { key: RefundChoice; label: string }[] = [
    { key: 'full', label: t('disputes.detail.decide.refundFull', { amount: formatCad(total) }) },
    { key: 'partial', label: t('disputes.detail.decide.refundPartial') },
    { key: 'none', label: t('disputes.detail.decide.refundNone') },
  ];

  return (
    <Dialog
      open
      title={outcome === 'resolved' ? t('disputes.detail.decide.resolveTitle') : t('disputes.detail.decide.rejectTitle')}
      description={t('disputes.detail.decide.description')}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy} className="w-full sm:w-auto">
            {t('common.actions.cancel')}
          </Button>
          <Button variant={outcome === 'resolved' ? 'primary' : 'destructive'} onClick={decide} disabled={busy || !ready} className="w-full sm:w-auto">
            {busy ? t('common.states.wait') : outcome === 'resolved' ? t('disputes.detail.decide.confirmResolve') : t('disputes.detail.decide.confirmReject')}
          </Button>
        </>
      }
    >
      {outcome === 'resolved' &&
        (alreadyRefunded ? (
          <Text variant="caption" tone="muted">
            {t('disputes.detail.decide.alreadyRefunded', { amount: formatCad(dispute.refundAmountCad ?? 0) })}
          </Text>
        ) : (
          <fieldset>
            <legend className={labelClass}>{t('disputes.detail.decide.refund')}</legend>
            <div className="flex flex-wrap gap-2">
              {choices.map((choice) => (
                <label
                  key={choice.key}
                  className={`flex cursor-pointer items-center gap-2 rounded-full border-[1.5px] px-4 py-2 font-sans text-[0.8125rem] font-semibold ${
                    refund === choice.key ? 'border-primary bg-primary/10 text-foreground' : 'border-border-strong text-muted-foreground'
                  }`}
                >
                  <input type="radio" name="refund" value={choice.key} checked={refund === choice.key} onChange={() => setRefund(choice.key)} className="sr-only" />
                  {choice.label}
                </label>
              ))}
            </div>
            {refund === 'partial' && (
              <div className="mt-3">
                <label htmlFor="refund-amount" className={labelClass}>
                  {t('disputes.detail.decide.amount')} <span className="text-destructive">*</span>
                </label>
                <input
                  id="refund-amount"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className={`${fieldClass} max-w-[12rem] tabular`}
                />
                {amount !== '' && !partialValid && (
                  <p className="mt-1.5 font-sans text-[0.75rem] text-destructive">{t('disputes.detail.decide.amountInvalid', { max: formatCad(total) })}</p>
                )}
              </div>
            )}
          </fieldset>
        ))}
      <div>
        <label htmlFor="decision-note" className={labelClass}>
          {t('disputes.detail.decide.note')} <span className="text-destructive">*</span>
        </label>
        <textarea id="decision-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} className={`${fieldClass} resize-none`} />
        <p className="mt-1.5 font-sans text-[0.75rem] text-muted-foreground">{t('disputes.detail.decide.noteHint')}</p>
        {error && <p className="mt-1.5 font-sans text-[0.75rem] text-destructive">{error}</p>}
      </div>
    </Dialog>
  );
}
