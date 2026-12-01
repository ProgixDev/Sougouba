'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { ImagePlus, Send, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { ThreadPhoto } from '@/components/disputes/DisputeThread';
import { Avatar } from '@/components/insights/Insights';
import { ApiError } from '@/lib/api/client';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';
import type { ShopIssue, ShopIssueMessage } from '@/lib/types';

/** What a photo on a report may be — what every reader of the thread can draw — and how many a message carries. */
export const SHOP_ISSUE_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_SHOP_ISSUE_PHOTOS = 3;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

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
 * shop and Sougouba wrote after it — each line with its photos — and, once the
 * report is closed, the answer it was closed with.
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
        const photos = message.attachments ?? [];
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
              {/* Line breaks are the writer's: a message typed in three lines reads in three. A photo may come with no words. */}
              {message.body && (
                <Text variant="body" className="whitespace-pre-line [overflow-wrap:anywhere]" data-message-body>
                  {message.body}
                </Text>
              )}
              {photos.length > 0 && (
                <div className={cn('flex flex-wrap gap-2', message.body && 'mt-2')} data-message-photos>
                  {photos.map((photo) => (
                    <ThreadPhoto key={photo.path} photo={photo} />
                  ))}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export interface PickedPhoto {
  file: File;
  /** An object URL for the tile; revoked when the photo is taken back or sent. */
  preview: string;
}

/**
 * The photos going out with a report or a message: what was picked, each with
 * a way to take it back, and a button to add more until there are three.
 *
 * Only *picks* — whoever sends uploads them then, so something abandoned
 * halfway leaves nothing in Storage. A format or a size the API would refuse is
 * stopped here, at the pick, and `onError` is told why.
 */
export function ShopIssuePhotoPicks({
  photos,
  onChange,
  onError,
  disabled,
}: {
  photos: PickedPhoto[];
  onChange: (photos: PickedPhoto[]) => void;
  onError: (message: string | null) => void;
  disabled?: boolean;
}) {
  useLocale();
  const input = useRef<HTMLInputElement>(null);

  function pick(files: FileList | null) {
    const picked = files ? [...files] : [];
    if (picked.length === 0) return;
    if (picked.some((f) => !(SHOP_ISSUE_PHOTO_TYPES as readonly string[]).includes(f.type))) return onError(t('common.upload.format'));
    if (picked.some((f) => f.size > MAX_PHOTO_BYTES)) return onError(t('common.upload.tooLarge'));
    if (photos.length + picked.length > MAX_SHOP_ISSUE_PHOTOS) return onError(t('shopIssues.thread.tooMany'));
    onError(null);
    onChange([...photos, ...picked.map((file) => ({ file, preview: URL.createObjectURL(file) }))]);
  }

  return (
    <div className="flex flex-wrap items-center gap-2" data-shop-issue-photos>
      {photos.map((photo, index) => (
        <span key={photo.preview} className="relative">
          {/* A local preview of a file not sent yet: nothing for an image optimiser to fetch. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo.preview} alt="" className="h-16 w-16 rounded-lg border border-border object-cover" />
          <button
            type="button"
            aria-label={t('shopIssues.thread.removePhoto')}
            onClick={() => {
              URL.revokeObjectURL(photo.preview);
              onChange(photos.filter((_, i) => i !== index));
            }}
            disabled={disabled}
            className="absolute -right-1.5 -top-1.5 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-foreground text-background"
          >
            <X size={13} />
          </button>
        </span>
      ))}
      {photos.length < MAX_SHOP_ISSUE_PHOTOS && (
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={disabled}
          className="flex h-16 cursor-pointer items-center gap-2 rounded-lg border-[1.5px] border-dashed border-border-strong px-3.5 font-sans text-[0.8125rem] font-semibold text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
        >
          <ImagePlus size={17} className="text-muted-foreground" />
          {t('shopIssues.thread.addPhotos')}
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept={SHOP_ISSUE_PHOTO_TYPES.join(',')}
        multiple
        className="sr-only"
        aria-label={t('shopIssues.thread.addPhotos')}
        disabled={disabled}
        onChange={(e) => {
          pick(e.target.files);
          // The same file can be picked again after being taken back.
          e.target.value = '';
        }}
      />
    </div>
  );
}

/** Send the picked photos to Storage, in order, and return the paths a report or a message then carries. */
export async function uploadPickedPhotos(photos: PickedPhoto[], upload: (file: File) => Promise<string>): Promise<string[]> {
  const paths: string[] = [];
  for (const photo of photos) paths.push(await upload(photo.file));
  return paths;
}

/**
 * The box a message is written in, under an open report: a few words, up to
 * three photos, or photos alone. The photos go up first, then the message that
 * names them — `upload` puts one in Storage and gives its path, `onSend` writes
 * the message and gives the page the report as it then stands.
 *
 * A refusal — the report was closed meanwhile — is shown here in the server's
 * own sentence, and what was typed and picked stays.
 */
export function ShopIssueComposer({
  label,
  placeholder,
  hint,
  upload,
  onSend,
}: {
  label: string;
  placeholder: string;
  hint?: string;
  /** Puts one photo in Storage and gives its path. Without it the box takes words only — a courier's incident has no photos. */
  upload?: (file: File) => Promise<string>;
  onSend: (body: string, attachments: string[]) => Promise<void>;
}) {
  useLocale();
  const id = useId();
  const [body, setBody] = useState('');
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = (body.trim().length > 0 || photos.length > 0) && !busy;

  // Previews are object URLs: let go of the ones still held when the box goes away.
  const held = useRef(photos);
  held.current = photos;
  useEffect(() => () => held.current.forEach((p) => URL.revokeObjectURL(p.preview)), []);

  async function send() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      await onSend(body.trim(), upload ? await uploadPickedPhotos(photos, upload) : []);
      photos.forEach((p) => URL.revokeObjectURL(p.preview));
      setBody('');
      setPhotos([]);
    } catch (caught) {
      // The server's sentence for a refusal that is ours to fix; an upload that did not go through says so itself.
      const ours = caught instanceof ApiError && (caught.status === 0 || (caught.status >= 400 && caught.status < 500)) && caught.message;
      setError(ours ? caught.message : t('shopIssues.thread.failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2.5" data-shop-issue-composer>
      <label htmlFor={id} className="font-sans text-[0.8125rem] font-semibold text-foreground">
        {label}
      </label>
      <textarea
        id={id}
        value={body}
        onChange={(e) => {
          setBody(e.target.value);
          setError(null);
        }}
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
      {upload && <ShopIssuePhotoPicks photos={photos} onChange={setPhotos} onError={setError} disabled={busy} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Text variant="caption" tone={error ? 'destructive' : 'muted'} className="min-w-0 flex-1" data-composer-note>
          {error ?? hint ?? ''}
        </Text>
        <Button variant="primary" size="sm" onClick={() => void send()} disabled={!ready}>
          <Send size={15} /> {busy ? t('shopIssues.thread.sending') : t('shopIssues.thread.send')}
        </Button>
      </div>
    </div>
  );
}
