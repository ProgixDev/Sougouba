'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { MerchantSidebar, MerchantTopbar, type MerchantCounts } from '@/components/layout/MerchantNav';
import { NewOrderWatch } from '@/components/merchant/NewOrderWatch';
import { SubscriptionGate } from '@/components/merchant/SubscriptionGate';
import { ToastProvider } from '@/components/Toast';
import { getMerchantSession, type MerchantSession } from '@/lib/merchantAuth';
import { MerchantPortalContext } from '@/lib/merchantPortal';
import { useLocale } from '@/lib/i18n';

/**
 * The merchant portal's frame: the same floating column and top bar as the
 * back office, with a shop's sections in them.
 */
export default function MerchantPortalLayout({ children }: { children: React.ReactNode }) {
  useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<MerchantSession | null | undefined>(undefined);
  const [counts, setCounts] = useState<MerchantCounts>({ ordersToConfirm: 0 });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMobileNavOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    let active = true;
    getMerchantSession()
      .then((s) => {
        if (!active) return;
        if (!s) router.replace('/merchant/login');
        else setSession(s);
      })
      // The API unreachable is not "signed out" — but the portal cannot render
      // anything without it, and the login page says why when it is tried.
      .catch(() => active && router.replace('/merchant/login'));
    return () => {
      active = false;
    };
  }, [router]);

  // How many orders wait for the shop — kept current by `NewOrderWatch` below,
  // which also announces a new one. Same object while the number is the same,
  // so a quiet check does not redraw the frame.
  const onWaiting = useCallback(
    (waiting: number) => setCounts((now) => (now.ordersToConfirm === waiting ? now : { ordersToConfirm: waiting })),
    []
  );

  /** Asked for by a page that just changed where the shop stands. A failure leaves the frame as it was. */
  const refreshSession = useCallback(() => {
    getMerchantSession()
      .then((s) => s && setSession(s))
      .catch(() => undefined);
  }, []);
  const vendorName = session?.vendorName ?? '';
  const portal = useMemo(() => ({ refreshSession, vendorName }), [refreshSession, vendorName]);

  if (!session) return null;

  return (
    <MerchantPortalContext.Provider value={portal}>
      <ToastProvider>
        <NewOrderWatch onCount={onWaiting} />
        <div className="flex h-dvh overflow-hidden bg-background">
          <MerchantSidebar session={session} counts={counts} mobileOpen={mobileNavOpen} onCloseMobile={() => setMobileNavOpen(false)} />
          <div className="flex min-w-0 flex-1 flex-col">
            <MerchantTopbar session={session} counts={counts} onOpenMenu={() => setMobileNavOpen(true)} />
            <main className="flex-1 overflow-y-auto p-4 sm:p-5 md:p-8">
              <div className="mx-auto max-w-content">
                {/* A shop offline for its subscription gets the pay screen in place of its pages — its orders and payouts aside. */}
                <SubscriptionGate onHold={session.vendorStatus === 'subscription_hold'} pathname={pathname}>
                  {children}
                </SubscriptionGate>
              </div>
            </main>
          </div>
        </div>
      </ToastProvider>
    </MerchantPortalContext.Provider>
  );
}
