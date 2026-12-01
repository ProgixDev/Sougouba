'use client';
import { useId, useState } from 'react';
import { Send } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { Avatar } from '@/components/insights/Insights';
import { ApiError } from '@/lib/api/client';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';
import type { ShopIssue, ShopIssueMessage } from '@/lib/types';

/**
 * The conversation on a report, as the server sends it — or, from a server
 * older than the conversation (0082), the two ends it always had: what the shop
 * wrote, and the answer the report was closed with.
 */
export function shopIssueThreadOf(issue: Pick<ShopIssue, 'message' | 'at' | 'resolution' | 'resolvedAt' | 'messages'>): ShopIssueMessage[] {
  if (issue.messages?.length) return issue.messages;
  return [
    { id: 'report', author: 'shop', body: issue.message, at: issue.at },
    ...(issue.resolution && issue.resolvedAt
      ? [{ id: 'resolution', author: 'admin' as const, body: issue.resolution, at: issue.resolvedAt, closing: true }]
      : []),
  ];
}

/**
 * A shop's report as a conversation: what the shop first wrote, everything the
 * shop and Sougouba wrote after it, and — once the report is closed — the
 * answer it was closed with.
 *
 * One component for the back office and the shop's portal: it is one thread,
 * and only the name on the shop's lines changes with who is reading — the
 * shop's own in the back office, « Vous » in its portal.
 */
export function ShopIssueThread({ messages, shopName, viewer }: { messages: ShopIssueMessage[]; shopName: string; viewer: 'admin' | 'shop' }) {
  useLocale();
  return (
    <ol className="flex flex-col gap-3" data-shop-issue-thread>
      {messages.map((message) => {
        const fromShop = message.author === 'shop';
        return (
          <li key={message.id} className="flex items-start gap-3" data-author={message.author}>
            {fromShop ? (
              <Avatar name={shopName} size={36} />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-forest-500 to-forest-700 font-display text-[0.875rem] font-bold text-white">
                S
              </div>
            )}
            <div className={cn('min-w-0 flex-1 rounded-2xl rounded-tl-md px-4 py-3', fromShop ? 'bg-muted' : 'bg-forest-50 dark:bg-forest-950')}>
              <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3">
                <Text variant="body" className="font-semibold">
                  {/* i18n-ignore: the platform's name, the same in both languages. */}
                  {fromShop ? (viewer === 'shop' ? t('shopIssues.thread.you') : shopName) : message.closing ? t('shopIssues.detail.answer') : 'Sougouba'}
                </Text>
                <Text variant="caption" tone="muted">
                  {message.closing ? t('shopIssues.detail.resolvedOn', { date: formatDateTime(message.at) }) : formatDateTime(message.at)}
                </Text>
              </div>
              {/* Line breaks are the writer's: a message typed in three lines reads in three. */}
              <Text variant="body" className="whitespace-pre-line [overflow-wrap:anywhere]">
                {message.body}
              </Text>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The box a message is written in, under an open report. `onSend` writes it
 * and gives the page the report as it then stands; a refusal — the report was
 * closed meanwhile — is shown here in the server's own sentence, and what was
 * typed stays.
 */
export function ShopIssueComposer({
  label,
  placeholder,
  hint,
  onSend,
}: {
  label: string;
  placeholder: string;
  hint?: string;
  onSend: (body: string) => Promise<void>;
}) {
  useLocale();
  const id = useId();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = body.trim().length > 0 && !busy;

  async function send() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      await onSend(body.trim());
      setBody('');
    } catch (caught) {
      setError(caught instanceof ApiError && caught.status >= 400 && caught.status < 500 && caught.message ? caught.message : t('shopIssues.thread.failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2" data-shop-issue-composer>
      <label htmlFor={id} className="font-sans text-[0.8125rem] font-semibold text-foreground">
        {label}
      </label>
      <textarea
        id={id}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        // ⌘/Ctrl + Entrée sends, as in every other box of this kind.
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send();
        }}
        rows={3}
        maxLength={2000}
        placeholder={placeholder}
        disabled={busy}
        className={cn(
          'w-full resize-y rounded-lg border-[1.5px] border-border-strong bg-card p-3 font-sans text-[0.875rem]',
          'outline-none focus:border-primary focus:shadow-[0_0_0_4px_rgb(var(--color-ring)/0.12)] disabled:opacity-60'
        )}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Text variant="caption" tone={error ? 'destructive' : 'muted'} className="min-w-0 flex-1">
          {error ?? hint ?? ''}
        </Text>
        <Button variant="primary" size="sm" onClick={() => void send()} disabled={!ready}>
          <Send size={15} /> {busy ? t('shopIssues.thread.sending') : t('shopIssues.thread.send')}
        </Button>
      </div>
    </div>
  );
}
