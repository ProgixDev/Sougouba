import type { ExpoConfig } from 'expo/config';

/**
 * Firebase's two client files, kept together in `firebase/`. Both belong to the
 * Firebase project `sougouba-c10b5` and must name this app (`ca.sougouba.app`
 * on iOS, `ca.sougouba.android` on Android — the ids below): each is the registration of one app id with Firebase, so a
 * change of id means two new files, downloaded from the Firebase console. With
 * a file that names another id, Android does not build and no iPhone is sent a
 * notification.
 *
 * They are the source: each build copies them into the native projects
 * (`android/app/google-services.json`, `ios/Sougouba/GoogleService-Info.plist`).
 * Those two folders are generated and not kept in git, so a file placed only
 * there is gone at the next build — which is why the originals live here.
 *
 * `google-services.json` is what makes Android notifications possible at all:
 * Android only hands the app a push token if the build was registered with
 * Firebase, and this file is that registration. Without it
 * `getExpoPushTokenAsync` fails and an Android phone never appears in
 * `push_tokens`. The other half is on the server: the project's
 * service-account key (`FIREBASE_SERVICE_ACCOUNT_JSON` on the API host) — a
 * secret, never in this repository.
 *
 * `GoogleService-Info.plist` is its iOS counterpart: `modules/fcm-token` reads
 * it to trade the iPhone's Apple token for a Firebase one, which is what the
 * server sends to. Firebase then delivers to the phone through Apple, using
 * the APNs key uploaded in the Firebase console.
 *
 * Neither file holds a secret — they are identifiers that ship inside every
 * build — so both are committed, and a fresh clone or a cloud build finds them.
 * The two variables only exist to point a build at files kept somewhere else
 * (an EAS *file* variable holds the path EAS wrote the file to).
 */
const googleServicesFile = process.env.GOOGLE_SERVICES_JSON || './firebase/google-services.json';
const googleServiceInfoPlist = process.env.GOOGLE_SERVICE_INFO_PLIST || './firebase/GoogleService-Info.plist';

/**
 * Config as code, not JSON.
 *
 * The Mapbox native SDK is fetched at build time behind a *secret* download
 * token, and the `@rnmapbox/maps` plugin wants it as a plugin option. In
 * `app.json` that would mean committing an `sk.…` credential. Here it comes from
 * the environment (`.env`, gitignored — see `.env.example`), and the file that
 * ships in the repo names it without carrying it.
 */
const config = {
  name: 'Sougouba',
  slug: 'sougouba',
  version: '1.0.1',
  scheme: 'sougouba',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  backgroundColor: '#FAF9F7',
  // Not in the `ExpoConfig` type in this SDK, but read by prebuild — the app has
  // shipped on the new architecture since before this file was TypeScript.
  newArchEnabled: true,
  experiments: {
    typedRoutes: true,
  },
  /**
   * Over-the-air JS updates through EAS Update. `fingerprint` rather than
   * `appVersion`: the runtime version is a hash of the native project, so an
   * update built after a native dependency changed can never be served to a
   * binary that lacks it — the version string alone would not notice.
   * Publish with `npm run update:prod` (see `package.json`).
   */
  runtimeVersion: { policy: 'fingerprint' },
  updates: {
    url: 'https://u.expo.dev/e6a4ddb9-c49d-45c6-a211-d34bc3f28113',
  },
  ios: {
    supportsTablet: false,
    buildNumber: '7',
    // The client's own id, on the client's Apple Developer account
    // (2026-11-30; `pro.progix.sougouba` before, on Progix's). An id is fixed
    // at the first upload, on both stores.
    bundleIdentifier: 'ca.sougouba.app',
    // That account's team. Written into the Xcode project at prebuild, so an
    // archive is signed for it without choosing the team by hand each time.
    appleTeamId: '8365RG3SA9',
    googleServicesFile: googleServiceInfoPlist,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
    },
    // Sign in with Apple. Adds the entitlement; EAS Build turns the capability
    // on for the App ID in whichever Apple team builds it.
    usesAppleSignIn: true,
  },
  android: {
    // Not the iOS id. `ca.sougouba.app` was taken on Play by an app left in
    // Progix's Play account, and Play never frees a name, so the client's own
    // account publishes under this one (2026-12-09).
    package: 'ca.sougouba.android',
    // Kept here so a prebuild does not write `android/` back to 1: Play refuses
    // a code it has already seen.
    versionCode: 3,
    googleServicesFile,
    adaptiveIcon: {
      backgroundColor: '#1C5439',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    permissions: ['android.permission.RECORD_AUDIO'],
  },
  web: {
    favicon: './assets/favicon.png',
    bundler: 'metro',
  },
  /**
   * Per-language `InfoPlist.strings`, so the two permission prompts are asked in
   * the phone's language instead of always in French.
   *
   * **iOS only.** Android shows no developer-supplied rationale at the OS
   * prompt, so there is no counterpart to add there. The French strings stay on
   * the plugin options below as the base `Info.plist` value — that is the
   * fallback for any language not listed here, and French is the right fallback
   * for this app.
   *
   * These reach the binary only through `expo prebuild`; `ios/` is committed, so
   * editing this file alone changes nothing until the native project is
   * regenerated.
   */
  locales: {
    fr: './lib/i18n/native/fr.json',
    en: './lib/i18n/native/en.json',
  },
  plugins: [
    './plugins/with-scene-lifecycle',
    // Lets `modules/fcm-token` build, and keeps Firebase from hooking the app delegate.
    './plugins/with-firebase-messaging',
    'expo-router',
    // Sets `CFBundleAllowMixedLocalizations`, which is what lets the app present
    // English strings on a device whose region is fr_CA.
    'expo-localization',
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 260,
        resizeMode: 'contain',
        backgroundColor: '#FAF9F7',
        // Android 12+ shows the splash logo through a circle 192 dp across and
        // cuts off the rest. The logo is wide: its outermost letters sit 1.11×
        // its width apart, so at 260 the "S" and the "a" were lost. At 160 the
        // whole logo stays inside the circle, with a few dp to spare.
        android: { imageWidth: 160 },
      },
    ],
    'expo-font',
    'expo-image',
    'expo-video',
    'expo-web-browser',
    'expo-apple-authentication',
    // No `merchantIdentifier` yet: Apple Pay needs a merchant ID registered on
    // the client's own Apple Developer account. Cards work without it.
    ['@stripe/stripe-react-native', { enableGooglePay: false }],
    [
      'expo-image-picker',
      {
        photosPermission:
          "Sougouba a besoin d'accéder à vos photos pour votre photo de profil et vos images de produits.",
      },
    ],
    // No `RNMapboxMapsDownloadToken` option: the plugin deprecated it precisely
    // because it copies the secret into `gradle.properties`, which is one bad
    // `git add` away from publishing it. It reads `RNMAPBOX_MAPS_DOWNLOAD_TOKEN`
    // from the environment instead, so the credential stays in `.env`.
    // The build fails with a 401 from Mapbox's Maven/CocoaPods repo when it is
    // missing, which reads as a network error rather than a missing credential.
    '@rnmapbox/maps',
    // Remote push, through Expo's push service (FCM on Android, APNs on iOS).
    // The FCM v1 service account and APNs key are EAS credentials, uploaded
    // with `eas credentials` — nothing secret lives here. `icon` is the
    // all-white silhouette Android's status bar demands; `color` tints it.
    [
      'expo-notifications',
      {
        icon: './assets/notification-icon.png',
        color: '#1C5439',
        defaultChannel: 'orders',
      },
    ],
    [
      'expo-location',
      {
        // "While using the app" only — never "always". During a run the
        // courier's position keeps being sent while another app is in front
        // (they are navigating), but as something the courier started and can
        // see: the iPhone's `location` background mode with its blue
        // indicator, and a foreground service with its notification on
        // Android. Started that way, neither platform needs the background
        // permission, and neither store needs its justification for one. See
        // `lib/courierTracking.ts`.
        locationWhenInUsePermission:
          'Sougouba utilise votre position pour vous proposer les livraisons proches et, pendant une course, pour montrer au client où en est sa commande.',
        // Never asked for: the app only requests "while using". The system
        // still wants the sentence present once the background mode is.
        locationAlwaysAndWhenInUsePermission:
          'Sougouba utilise votre position pour vous proposer les livraisons proches et, pendant une course, pour montrer au client où en est sa commande.',
        isIosBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
        isAndroidBackgroundLocationEnabled: false,
      },
    ],
  ],
  extra: {
    router: {},
    eas: {
      projectId: 'e6a4ddb9-c49d-45c6-a211-d34bc3f28113',
    },
  },
  owner: 'mohameddev7',
};

// `newArchEnabled` is read by prebuild but absent from `ExpoConfig` in this SDK,
// so the object is widened once here rather than annotated — an annotation would
// reject the extra key, and dropping the key would silently turn the new
// architecture off.
export default config as unknown as ExpoConfig;
