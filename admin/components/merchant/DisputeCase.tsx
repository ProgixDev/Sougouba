'use client';
import { useRef, useState } from 'react';
import { Camera, Check, Clock3, ImagePlus, Lightbulb, MessageCircleWarning, Receipt, Scale, Send, X } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { Badge, type Tone } from '@/components/ui/Badge';
import { useToast } from '@/components/Toast';
import { DisputeThread } from '@/components/disputes/DisputeThread';
import { TextArea } from './fields';
import { Callout } from './PortalUi';
import { ApiError } from '@/lib/api/client';
import { DISPUTE_PHOTO_TYPES, replyToDispute, uploadDisputePhoto } from '@/lib/api/merchantOrders';
import { disputeMessagesOf, isDisputeSettled } from '@/lib/disputeThread';
import { DISPUTE_REASON_LABELS } from '@/lib/statusMeta';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/cn';
import { t, useLocale } from '@/lib/i18n';
import type { Order } from '@/lib/types';

type Dispute = NonNullable<Order['dispute']>;

const STATUS_TONE: Record<Dispute['status'], Tone> = { open: 'destructive', answered: 'warning', resolved: 'success', rejected: 'neutral' };

/**
 * A customer's dispute, as the shop's case file: where it stands — the claim,
 * the shop's answer, Sougouba's decision — the conversation, and, until
 * Sougouba decides, the shop's next message with its photos.
 */
export function DisputeCase({ order, onChange }: { order: Order; onChange: (order: Order) => void }) {
  useLocale();
  const dispute = order.dispute!;
  const messages = disputeMessagesOf(dispute);
  const settled = isDisputeSettled(dispute);
  const answered = messages.some((m) => m.author === 'merchant');
  const waitingOnShop = dispute.waitingOn === 'merchant';
  // Only with a server that keeps threads: an older one holds one answer and would write a second over it.
  const canReply = !settled && Boolean(dispute.messages);

  return (
    <Card as="section" className="overflow-hidden" data-dispute-case>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
            <MessageCircleWarning size={17} />
          </div>
          <div className="min-w-0">
            <Text as="h2" variant="subtitle">
              {t('portal.orders.detail.dispute.title', { reason: DISPUTE_REASON_LABELS[dispute.reason] })}
            </Text>
            <Text variant="caption" tone="muted">
              {t('portal.orders.detail.dispute.openedOn', { date: formatDateTime(dispute.openedAt) })}
            </Text>
          </div>
        </div>
        <Badge tone={STATUS_TONE[dispute.status]}>{t(`status.dispute.${dispute.status}`)}</Badge>
      </div>

      <Steps answered={answered} settled={settled} waitingOnShop={waitingOnShop || (!answered && !settled)} />

      <div className="grid grid-cols-1 gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="flex min-w-0 flex-col gap-5">
          {!settled && (
            <Callout tone={waitingOnShop || !answered ? 'warning' : 'info'} icon={waitingOnShop || !answered ? Clock3 : Scale} title={
              waitingOnShop ? t('portal.orders.detail.dispute.waitingOnYou') : !answered ? t('portal.orders.detail.dispute.answerTitle') : t('portal.orders.detail.dispute.withSougouba')
            }>
              {waitingOnShop || !answered ? t('portal.orders.detail.dispute.answerExpected') : t('portal.orders.detail.dispute.stillOpen')}
            </Callout>
          )}

          <DisputeThread
            messages={messages}
            viewer="merchant"
            layout="chat"
            status={dispute.status}
            resolution={dispute.resolution}
            refundCad={dispute.refundAmountCad}
            resolvedAt={dispute.resolvedAt}
          />

          {canReply ? (
            <Composer orderId={order.id} onSent={onChange} />
          ) : !settled ? (
            <Text variant="caption" tone="muted">
              {t('portal.orders.detail.dispute.note')}
            </Text>
          ) : null}
        </div>

        {!settled && (
          <aside className="flex h-fit flex-col gap-3 rounded-xl bg-muted/50 p-4">
            <p className="flex items-center gap-2 font-sans text-[0.8125rem] font-semibold text-foreground">
              <Lightbulb size={15} className="text-mustard-600" /> {t('portal.orders.detail.dispute.tips.title')}
            </p>
            <Tip icon={Camera}>{t('portal.orders.detail.dispute.tips.photo')}</Tip>
            <Tip icon={Receipt}>{t('portal.orders.detail.dispute.tips.receipt')}</Tip>
            <Tip icon={Scale}>{t('portal.orders.detail.dispute.tips.facts')}</Tip>
          </aside>
        )}
      </div>
    </Card>
  );
}

function Tip({ icon: Icon, children }: { icon: typeof Camera; children: React.ReactNode }) {
  useLocale();
  return (
    <p className="flex items-start gap-2 font-sans text-[0.75rem] leading-relaxed text-muted-foreground">
      <Icon size={14} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** Where the dispute stands, in three steps: the claim, the shop's answer, the decision. */
function Steps({ answered, settled, waitingOnShop }: { answered: boolean; settled: boolean; waitingOnShop: boolean }) {
  useLocale();
  const steps = [
    { key: 'claim', label: t('portal.orders.detail.dispute.steps.claim'), state: 'done' as const },
    { key: 'answer', label: t('portal.orders.detail.dispute.steps.answer'), state: settled || (answered && !waitingOnShop) ? ('done' as const) : ('current' as const) },
    { key: 'decision', label: t('portal.orders.detail.dispute.steps.decision'), state: settled ? ('done' as const) : answered && !waitingOnShop ? ('current' as const) : ('todo' as const) },
  ];
  return (
    <ol className="flex items-center gap-2 border-b border-border bg-muted/30 px-5 py-3.5 sm:px-6">
      {steps.map((step, index) => (
        <li key={step.key} className="flex min-w-0 flex-1 items-center gap-2">
          <span
            className={cn(
              'flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-sans text-[0.75rem] font-bold',
              step.state === 'done' && 'bg-forest-600 text-white',
              step.state === 'current' && 'bg-mustard-500 text-mustard-950 ring-4 ring-mustard-500/20',
              step.state === 'todo' && 'bg-muted text-muted-foreground'
            )}
            aria-hidden
          >
            {step.state === 'done' ? <Check size={14} strokeWidth={3} /> : index + 1}
          </span>
          <span className={cn('truncate font-sans text-[0.8125rem]', step.state === 'todo' ? 'text-muted-foreground' : 'font-semibold text-foreground')}>
            {step.label}
            <span className="sr-only"> — {t(`portal.orders.detail.dispute.steps.state.${step.state}`)}</span>
          </span>
          {index < steps.length - 1 && <span className={cn('hidden h-0.5 min-w-4 flex-1 rounded-full sm:block', step.state === 'done' ? 'bg-forest-500' : 'bg-border')} aria-hidden />}
        </li>
      ))}
    </ol>
  );
}

const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

/** The shop's next message: a few words, up to three photos — the packed bag, the receipt — dropped or picked. */
function Composer({ orderId, onSent }: { orderId: string; onSent: (order: Order) => void }) {
  useLocale();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  const [photos, setPhotos] = useState<{ file: File; preview: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  function pick(files: FileList | File[] | null) {
    if (!files) return;
    const picked = [...files];
    if (picked.length === 0) return;
    if (picked.some((f) => !(DISPUTE_PHOTO_TYPES as readonly string[]).includes(f.type) || f.size > MAX_PHOTO_BYTES)) {
      setError(t('portal.orders.detail.dispute.badPhoto'));
      return;
    }
    if (photos.length + picked.length > MAX_PHOTOS) {
      setError(t('portal.orders.detail.dispute.tooMany'));
      return;
    }
    setError(null);
    setPhotos([...photos, ...picked.map((file) => ({ file, preview: URL.createObjectURL(file) }))]);
  }

  function remove(index: number) {
    URL.revokeObjectURL(photos[index].preview);
    setPhotos(photos.filter((_, i) => i !== index));
  }

  async function send() {
    if (busy || message.trim().length === 0) return;
    setBusy(true);
    setError(null);
    try {
      // The photos go up first, then the message that names them.
      const attachments: string[] = [];
      for (const photo of photos) attachments.push(await uploadDisputePhoto(orderId, photo.file));
      onSent(await replyToDispute(orderId, message.trim(), attachments));
      photos.forEach((p) => URL.revokeObjectURL(p.preview));
      setMessage('');
      setPhotos([]);
      toast('success', t('portal.orders.detail.dispute.sent'));
    } catch (e) {
      setError(e instanceof ApiError && e.status >= 400 && e.status < 500 && e.message ? e.message : t('portal.orders.detail.dispute.failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border p-4" data-dispute-reply>
      <TextArea
        label={t('portal.orders.detail.dispute.reply')}
        value={message}
        onChange={(value) => {
          setMessage(value);
          setError(null);
        }}
        rows={3}
        maxLength={2000}
        error={error ?? undefined}
        required
      />

      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (photos.length < MAX_PHOTOS) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          pick(e.dataTransfer.files);
        }}
        className={cn('flex flex-wrap items-center gap-2 rounded-xl border-[1.5px] border-dashed p-3 transition-colors', dragging ? 'border-primary bg-forest-50/60 dark:bg-forest-950/50' : 'border-border-strong')}
      >
        {photos.map((photo, index) => (
          <span key={photo.preview} className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.preview} alt="" className="h-16 w-16 rounded-lg border border-border object-cover" />
            <button
              type="button"
              aria-label={t('portal.orders.detail.dispute.removePhoto')}
              onClick={() => remove(index)}
              disabled={busy}
              className="absolute -right-1.5 -top-1.5 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-foreground text-background"
            >
              <X size={13} />
            </button>
          </span>
        ))}
        {photos.length < MAX_PHOTOS && (
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={busy}
            className="flex min-h-16 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg px-3 py-2 font-sans text-[0.8125rem] text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <ImagePlus size={17} />
            <span>
              <span className="font-semibold text-foreground">{t('portal.orders.detail.dispute.addPhotos')}</span> · {t('portal.orders.detail.dispute.dropHint')}
            </span>
          </button>
        )}
        <input
          ref={input}
          type="file"
          accept={DISPUTE_PHOTO_TYPES.join(',')}
          multiple
          className="sr-only"
          aria-label={t('portal.orders.detail.dispute.addPhotos')}
          disabled={busy}
          onChange={(e) => {
            pick(e.target.files);
            // The same file can be picked again after being removed.
            e.target.value = '';
          }}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Text variant="caption" tone="muted">
          {t('portal.orders.detail.dispute.photosHint')}
        </Text>
        <Button variant="primary" onClick={send} disabled={busy || message.trim().length === 0}>
          <Send size={15} /> {busy ? t('common.states.wait') : t('portal.orders.detail.dispute.send')}
        </Button>
      </div>
    </div>
  );
}
