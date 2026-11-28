import { useCallback } from 'react';
import { Alert } from 'react-native';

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
    Alert.alert(t('common.signOut.confirmTitle'), t('common.signOut.confirmBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.signOut.confirmAction'), style: 'destructive', onPress: signOut },
    ]);
  }, [signOut, t]);

  return { confirmSignOut };
}
