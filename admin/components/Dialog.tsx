'use client';
import { useEffect, useId } from 'react';
import { X } from 'lucide-react';
import { Text } from './ui/Text';
import { t, useLocale } from '@/lib/i18n';

/**
 * A dialog with a form of its own in it — `ConfirmDialog`'s shell, for the
 * cases its one reason field cannot hold (a decision with a refund, a question
 * with someone to put it to). A bottom sheet on a phone, a centred card above.
 */
export function Dialog({
  open,
  title,
  description,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  useLocale();
  const id = useId();

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && open) onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby={id}>
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-card bg-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-floating sm:rounded-card sm:p-6">
        <button
          type="button"
          aria-label={t('common.actions.close')}
          onClick={onClose}
          className="absolute right-4 top-4 cursor-pointer text-muted-foreground hover:text-foreground"
        >
          <X size={18} />
        </button>
        <Text as="h2" id={id} variant="title" className="pr-6">
          {title}
        </Text>
        {description && (
          <Text variant="body" tone="muted" className="mt-2">
            {description}
          </Text>
        )}
        <div className="mt-4 flex flex-col gap-4">{children}</div>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-3">{footer}</div>
      </div>
    </div>
  );
}
