'use client';
import { createContext, useContext } from 'react';

/**
 * What a portal page can ask of the frame around it.
 *
 * `refreshSession` re-reads the shop behind the session. The frame reads it
 * once, when the portal opens; a page that has just changed where the shop
 * stands — paying the subscription brings an offline shop back — calls this so
 * the badge in the top bar stops saying otherwise. `vendorName` is the shop's
 * name as the frame knows it — enough to suggest a promo code from.
 */
export const MerchantPortalContext = createContext<{ refreshSession: () => void; vendorName: string }>({ refreshSession: () => undefined, vendorName: '' });

export const useMerchantPortal = () => useContext(MerchantPortalContext);
