import { Linking, Platform } from 'react-native';
import Purchases, { LOG_LEVEL, type PurchasesPackage } from 'react-native-purchases';

/**
 * The merchant's monthly subscription, bought through Apple or Google.
 *
 * Apple and Google refuse an app that sells a digital subscription through
 * anything but their own purchase, so inside the app the 70 $/month goes
 * through the App Store or Google Play, via RevenueCat. RevenueCat holds the
 * receipts; the API reads them from RevenueCat (`/vendors/me/subscription/store-sync`
 * and its webhook) and stays the one that says whether the shop may sell.
 *
 * The merchant is known to RevenueCat by their Sougouba user id, so a purchase
 * made on one phone follows the account, and the server can find the shop.
 */

/** The public keys (`appl_…`, `goog_…`): not secrets — they only let the app talk to RevenueCat. */
const API_KEY = Platform.select({
  ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY,
  android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY,
});

/** RevenueCat is set up once per launch; after that a new account is a `logIn`. */
let configured = false;
/** Who RevenueCat was last told is buying, so a second account on the same phone switches cleanly. */
let currentUser: string | null = null;

/** False on the web, and on a build without the key: there is no store to buy from there. */
export function storePurchasesAvailable(): boolean {
  return (Platform.OS === 'ios' || Platform.OS === 'android') && Boolean(API_KEY);
}

/** RevenueCat, set up for this user. Safe to call before every purchase. */
async function forUser(userId: string): Promise<void> {
  if (!API_KEY) throw new Error('RevenueCat key missing from this build');
  if (!configured) {
    // In development, RevenueCat says in the console why a product could not be fetched.
    // As plain logs: RevenueCat reports a sheet the merchant closed as an error,
    // and React Native's red error screen would cover the app for it.
    if (__DEV__) {
      void Purchases.setLogLevel(LOG_LEVEL.DEBUG);
      Purchases.setLogHandler((_level, message) => console.log(`[RevenueCat] ${message}`));
    }
    Purchases.configure({ apiKey: API_KEY, appUserID: userId });
    configured = true;
    currentUser = userId;
  } else if (currentUser !== userId) {
    await Purchases.logIn(userId);
    currentUser = userId;
  }
}

/** The month on sale in the store, with its price as the store writes it (« 69,99 $ CA »). Null when the store has nothing. */
export async function monthlyPackage(userId: string): Promise<PurchasesPackage | null> {
  await forUser(userId);
  const offerings = await Purchases.getOfferings();
  return offerings.current?.monthly ?? offerings.current?.availablePackages[0] ?? null;
}

/**
 * Buy it. Resolves `false` when the merchant closed the store's sheet: that is
 * a choice, not an error to show.
 */
export async function buy(userId: string, pkg: PurchasesPackage): Promise<boolean> {
  await forUser(userId);
  try {
    await Purchases.purchasePackage(pkg);
    return true;
  } catch (error) {
    if ((error as { userCancelled?: boolean | null }).userCancelled) return false;
    throw error;
  }
}

/** A merchant on a new phone, or after reinstalling: give back what this store account already paid for. */
export async function restore(userId: string): Promise<void> {
  await forUser(userId);
  await Purchases.restorePurchases();
}

/**
 * Where the merchant cancels or changes their card: only the store can, Apple
 * and Google let no app do it for them. The App Store's own sheet on iPhone;
 * Google Play's subscriptions page on Android.
 */
export async function openStoreSubscriptions(userId: string): Promise<void> {
  if (Platform.OS === 'ios') {
    await forUser(userId);
    await Purchases.showManageSubscriptions();
    return;
  }
  await Linking.openURL('https://play.google.com/store/account/subscriptions?package=ca.sougouba.android');
}

/**
 * The account signs out: purchases made next on this phone must not land on it.
 * Never throws — signing out must not wait on the store.
 */
export async function forgetStoreUser(): Promise<void> {
  if (currentUser === null) return;
  currentUser = null;
  await Purchases.logOut().catch(() => undefined);
}
