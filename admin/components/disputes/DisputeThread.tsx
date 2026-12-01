'use client';
import { CircleHelp, ImageOff, Scale, Store, UserRound } from 'lucide-react';
import { Text } from '@/components/ui/Text';
import { formatCad, formatDateTime } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';
import type { DisputeAttachment, DisputeMessage } from '@/lib/types';

export interface DisputeThreadProps {
  messages: DisputeMessage[];
  /** `merchant` on the shop's portal — its own messages read « Vous ». The back office names everyone. */
  viewer: 'admin' | 'merchant';
  status: 'open' | 'answered' | 'resolved' | 'rejected';
  /** The decision's own facts, for a dispute decided before its thread existed. */
  resolution?: string | null;
  refundCad?: number | null;
  resolvedAt?: string | null;
  /**
   * `chat` lays the thread out as a conversation seen by one side: their own
   * messages on the right, the other side's on the left, Sougouba across. The
   * shop's portal reads it that way; the back office, which is no side, keeps
   * the plain list.
   */
  layout?: 'list' | 'chat';
}

/**
 * A dispute's thread on the web: every message in order with its photos, a
 * question from Sougouba marked as one, and the decision last.
 *
 * One component for the back office and the shop's portal — it is one thread;
 * only the labels change with who is reading.
 */
export function DisputeThread({ messages, viewer, status, resolution, refundCad, resolvedAt, layout = 'list' }: DisputeThreadProps) {
  useLocale();
  const settled = status === 'resolved' || status === 'rejected';
  const decisionInThread = messages.some((m) => m.kind === 'decision');

  return (
    <div className="flex flex-col gap-3">
      {messages.map((message) =>
        message.kind === 'decision' ? (
          <Decision key={message.id} accepted={status === 'resolved'} explanation={message.body} refundCad={refundCad} at={message.createdAt} />
        ) : layout === 'chat' ? (
          <ChatMessage key={message.id} message={message} viewer={viewer} />
        ) : (
          <Bubble key={message.id} message={message} viewer={viewer} />
        )
      )}
      {settled && !decisionInThread && (
        <Decision accepted={status === 'resolved'} explanation={resolution ?? ''} refundCad={refundCad} at={resolvedAt ?? null} />
      )}
    </div>
  );
}

function authorLabel(message: DisputeMessage, viewer: 'admin' | 'merchant'): string {
  if (message.author === 'admin') {
    // i18n-ignore: the platform's name, the same in both languages.
    if (message.kind !== 'request') return 'Sougouba';
    if (viewer === 'merchant' && message.addressedTo === 'merchant') return t('disputes.thread.questionForYou');
    return message.addressedTo === 'merchant' ? t('disputes.thread.questionForShop') : t('disputes.thread.questionForCustomer');
  }
  if (message.author === 'merchant') return viewer === 'merchant' ? t('disputes.thread.you') : t('disputes.thread.merchant');
  return t('disputes.thread.customer');
}

function Bubble({ message, viewer }: { message: DisputeMessage; viewer: 'admin' | 'merchant' }) {
  useLocale();
  const question = message.kind === 'request';
  const tone =
    question
      ? 'border border-primary/40 bg-primary/5'
      : message.author === 'customer'
        ? 'bg-destructive/5'
        : 'bg-muted';
  return (
    <div className={`rounded-lg p-3 ${tone}`} data-author={message.author} data-kind={message.kind}>
      <div className="mb-1 flex items-center justify-between gap-3">
        <span className="flex items-center gap-1.5">
          {question && <CircleHelp size={14} className="text-primary" />}
          <Text variant="label" className={question ? 'text-primary' : undefined}>
            {authorLabel(message, viewer)}
          </Text>
        </span>
        <Text variant="caption" tone="muted">
          {formatDateTime(message.createdAt)}
        </Text>
      </div>
      {message.body && (
        <Text variant="body" className="whitespace-pre-line">
          {message.body}
        </Text>
      )}
      {message.attachments.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {message.attachments.map((photo) => (
            <ThreadPhoto key={photo.path} photo={photo} />
          ))}
        </div>
      )}
    </div>
  );
}

/** One message of the conversation: its writer's mark beside it, on the writer's side. */
function ChatMessage({ message, viewer }: { message: DisputeMessage; viewer: 'admin' | 'merchant' }) {
  useLocale();
  const mine = viewer === 'merchant' && message.author === 'merchant';
  const sougouba = message.author === 'admin';
  if (sougouba) {
    const question = message.kind === 'request';
    return (
      <div className="flex items-start gap-3 rounded-xl border border-primary/30 bg-forest-50/70 p-3.5 dark:bg-forest-950/60" data-author={message.author} data-kind={message.kind}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-mark.png" alt="" className="h-8 w-8 shrink-0 rounded-full bg-card object-contain p-1" />
        <div className="min-w-0 flex-1">
          <div className="mb-0.5 flex flex-wrap items-center justify-between gap-x-3">
            <span className="flex items-center gap-1.5">
              {question && <CircleHelp size={14} className="text-primary" />}
              <Text variant="label" className="text-primary">
                {authorLabel(message, viewer)}
              </Text>
            </span>
            <Text variant="caption" tone="muted">
              {formatDateTime(message.createdAt)}
            </Text>
          </div>
          {message.body && (
            <Text variant="body" className="whitespace-pre-line">
              {message.body}
            </Text>
          )}
          {message.attachments.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {message.attachments.map((photo) => (
                <ThreadPhoto key={photo.path} photo={photo} />
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }
  const Icon = message.author === 'merchant' ? Store : UserRound;
  return (
    <div className={`flex items-end gap-2.5 ${mine ? 'flex-row-reverse' : ''}`} data-author={message.author} data-kind={message.kind}>
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
          mine ? 'bg-forest-600 text-white' : 'bg-terracotta-50 text-terracotta-700 dark:bg-terracotta-950 dark:text-terracotta-200'
        }`}
        aria-hidden
      >
        <Icon size={15} />
      </span>
      <div className={`flex max-w-[85%] flex-col gap-1 ${mine ? 'items-end' : 'items-start'}`}>
        <span className="flex items-center gap-2 px-1">
          <Text variant="label" tone="muted">
            {authorLabel(message, viewer)}
          </Text>
          <Text variant="caption" tone="muted">
            {formatDateTime(message.createdAt)}
          </Text>
        </span>
        <div
          className={`rounded-2xl px-4 py-3 ${
            mine
              ? 'rounded-br-md bg-forest-600 text-white'
              : 'rounded-bl-md bg-terracotta-50 text-foreground dark:bg-terracotta-950/60'
          }`}
        >
          {message.body && <p className="whitespace-pre-line font-sans text-[0.875rem] leading-relaxed">{message.body}</p>}
          {message.attachments.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {message.attachments.map((photo) => (
                <ThreadPhoto key={photo.path} photo={photo} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** A thumbnail that opens the full photo in a new tab. No link: the photo was sent and cannot be shown now — said, not hidden. */
/** One photo of a thread: a tile that opens it, or — when its link could not be signed — a tile that says it is there. */
export function ThreadPhoto({ photo }: { photo: DisputeAttachment }) {
  useLocale();
  if (!photo.url) {
    return (
      <span
        title={t('disputes.thread.photoUnavailable')}
        className="flex h-24 w-24 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground"
      >
        <ImageOff size={18} />
      </span>
    );
  }
  return (
    <a href={photo.url} target="_blank" rel="noreferrer" title={t('disputes.thread.openPhoto')} className="block">
      {/* A signed link from Storage, short-lived and private: nothing for an image optimiser to cache. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo.url} alt={t('disputes.thread.photoAlt')} className="h-24 w-24 rounded-lg border border-border object-cover" loading="lazy" />
    </a>
  );
}

function Decision({ accepted, explanation, refundCad, at }: { accepted: boolean; explanation: string; refundCad?: number | null; at: string | null }) {
  useLocale();
  return (
    <div
      className={`rounded-lg border p-3 ${accepted ? 'border-primary/40 bg-forest-50 dark:bg-forest-950' : 'border-border bg-muted'}`}
      data-kind="decision"
    >
      <div className="mb-1 flex items-center justify-between gap-3">
        <span className="flex items-center gap-1.5">
          <Scale size={14} className={accepted ? 'text-primary' : 'text-muted-foreground'} />
          <Text variant="label">{t('disputes.thread.decision')}</Text>
        </span>
        {at && (
          <Text variant="caption" tone="muted">
            {formatDateTime(at)}
          </Text>
        )}
      </div>
      <Text variant="body" className="font-semibold">
        {accepted ? t('disputes.thread.accepted') : t('disputes.thread.rejected')}
        {accepted && ` · ${refundCad ? t('disputes.thread.refund', { amount: formatCad(refundCad) }) : t('disputes.thread.noRefund')}`}
      </Text>
      <Text variant="body" tone={explanation ? 'default' : 'muted'} className="mt-1 whitespace-pre-line">
        {explanation || t('disputes.thread.noExplanation')}
      </Text>
    </div>
  );
}
