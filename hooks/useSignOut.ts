import { useCallback } from 'react';
import { LogOut } from 'lucide-react-native';

import { dialog } from '@/lib/dialog';
import { useT } from '@/lib/i18n/useT';
import { useSessionStore } from '@/store/useSessionStore';

/**
 * "Se déconnecter", shared by the three profile screens — asked once first.
 *
 * The row signed out the moment it was touched, and on every profile it sits
 * at the bottom of a scrolling screen, where a touch meant to scroll lands. It
 * costs more than a sign-in to undo: the cart is emptied and this phone stops
 * ringing for new orders and delivery offers until someone signs back in.
 *
 * A plain two-button dialog, not the typed word `useDeleteAccount` asks for:
 * signing back in brings everything back, so one question is enough.
 */
export function useSignOut(): { confirmSignOut: () => void } {
  const t = useT();
  const signOut = useSessionStore((s) => s.signOut);

  const confirmSignOut = useCallback(() => {
    dialog.confirm({
      title: t('common.signOut.confirmTitle'),
      message: t('common.signOut.confirmBody'),
      icon: LogOut,
      confirmLabel: t('common.signOut.confirmAction'),
      destructive: true,
      onConfirm: signOut,
    });
  }, [signOut, t]);

  return { confirmSignOut };
}
