/**
 * Takes the guides' screenshots: `npm run captures` (from `docs-site/`).
 *
 * Runs the real back office and merchant portal (`admin/`, `next dev`) against
 * a stand-in API filled with invented people (`captures/stand-in-api.mjs`),
 * opens each screen in headless Chrome, and saves it as WebP under
 * `public/captures/<guide>/`. Nothing reaches the real API: the three
 * addresses the back office reads are pointed at the stand-in for this run,
 * and the run stops if a page asks any other server for data.
 *
 * `npm run captures -- litige commandes` retakes only the shots named.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, sleep } from './captures/chrome.mjs';
import { ids, startStandIn } from './captures/stand-in-api.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ADMIN_DIR = join(HERE, '..', '..', 'admin');
const OUT = join(HERE, '..', 'public', 'captures');
const API_PORT = 4415;
const WEB_PORT = 4325;
const API = `http://localhost:${API_PORT}`;
const WEB = `http://localhost:${WEB_PORT}`;
const WIDTH = 1280;
const HEIGHT = 800;

// ── sessions: unsigned, accepted by the stand-in only ───────────────────────

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function session(userId, email) {
  const exp = Math.floor(Date.now() / 1000) + 86_400;
  return JSON.stringify({
    access_token: `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: userId, exp, role: 'authenticated', email })}.docs`,
    refresh_token: 'docs',
    token_type: 'bearer',
    expires_in: 86_400,
    expires_at: exp,
    user: { id: userId, email, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
  });
}

// ── what to do on a page ────────────────────────────────────────────────────

const q = JSON.stringify;
/** True once `text` is on the page and nothing is still loading. */
const shows = (text) =>
  `document.body.innerText.includes(${q(text)}) && !document.querySelector('[aria-busy="true"], .animate-pulse')`;
/** Click the first button, link, tab, choice or label whose text is `label` (or whose first line is, for a card). */
const click = (label, scope = 'document') =>
  `(() => { const el = [...${scope}.querySelectorAll('button, a, label, [role="tab"], [role="radio"]')].find((x) => { const t = x.innerText.trim(); return t === ${q(label)} || t.split('\\n')[0].trim() === ${q(label)}; }); if (!el) throw new Error('no button ' + ${q(label)}); el.click(); return true; })()`;
/** Type into the field labelled `label`, the way a person would: React sees an input event. */
const type = (label, value, scope = 'document') => `(() => {
  const labels = [...${scope}.querySelectorAll('label')];
  const tag = labels.find((l) => l.innerText.trim().startsWith(${q(label)}));
  const field = tag && (tag.control || tag.querySelector('input, textarea') || document.getElementById(tag.htmlFor));
  if (!field) throw new Error('no field ' + ${q(label)});
  const proto = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  field.focus();
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(field, ${q(value)});
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.blur();
  return true;
})()`;
/** Scroll so the element holding `text` sits `offset` px below the top of the viewport. */
const scrollToText = (text, offset = 90) => `(() => {
  const el = [...document.querySelectorAll('h1, h2, h3, p, span, div')].find((x) => x.childElementCount === 0 && x.innerText.trim() === ${q(text)});
  if (!el) throw new Error('no text ' + ${q(text)});
  const top = el.getBoundingClientRect().top + window.scrollY - ${offset};
  const scroller = document.querySelector('main')?.closest('[class*="overflow-y-auto"]');
  (scroller && scroller.scrollHeight > scroller.clientHeight ? scroller : window).scrollTo(0, top);
  return true;
})()`;
/**
 * What part of the window a shot keeps. `window`: all of it. `content`: all but
 * the menu column, the same on every page, which would take a fifth of a
 * picture the guide shows about 700 px wide. `dialog`: the open dialog, with a
 * margin of the page around it.
 */
const MENU_WIDTH = 280;
function frameOf(frame) {
  if (frame === 'window') return `({ x: scrollX, y: scrollY, width: innerWidth, height: innerHeight })`;
  if (frame === 'content') return `({ x: scrollX + ${MENU_WIDTH}, y: scrollY, width: innerWidth - ${MENU_WIDTH}, height: innerHeight })`;
  // The dialog element is the full-screen overlay; the panel is its child that does not cover the screen.
  return `(() => {
    const boxes = [...${DIALOG}.children].map((c) => c.getBoundingClientRect()).filter((b) => b.width < innerWidth - 1 || b.height < innerHeight - 1);
    const r = boxes.sort((p, q) => q.width * q.height - p.width * p.height)[0];
    const m = 32, x = Math.max(0, r.left - m), y = Math.max(0, r.top - m);
    return { x: scrollX + x, y: scrollY + y, width: Math.min(innerWidth, r.right + m) - x, height: Math.min(innerHeight, r.bottom + m) - y };
  })()`;
}

/** The open dialog, for clicks and typing inside it — not the phone-width menu, which is a dialog too. */
const DIALOG = `document.querySelector('[role="dialog"]:not([aria-label="Navigation"])')`;

const A = ids;
const SHOTS = [
  // back office, before signing in
  { guide: 'back-office', name: 'connexion', url: '/login', session: false, ready: shows('Connexion à la console') },

  // back office
  { guide: 'back-office', name: 'apercu', url: '/', ready: shows('Meilleurs commerçants'), settle: 1200, frame: 'window' },
  { guide: 'back-office', name: 'commercants', url: '/merchants', ready: shows('Marché Kilimandjaro') },
  { guide: 'back-office', name: 'commercant-dossier', url: `/merchants/${A.SHOPS.kilimandjaro.id}`, ready: shows("Dossier d'inscription") },
  { guide: 'back-office', name: 'livreur-dossier', url: `/couriers/${A.COURIERS.moussa.id}`, ready: shows('Dossier du livreur') },
  { guide: 'back-office', name: 'commandes', url: '/orders', ready: shows('À traiter maintenant') },
  { guide: 'back-office', name: 'commande-fiche', url: `/orders/${A.ORDER.delivered}`, ready: shows('Riz brisé parfumé 5 kg') },
  { guide: 'back-office', name: 'litige', url: `/disputes/${A.ORDER.dispute}`, ready: shows('Fil de la réclamation') },
  {
    guide: 'back-office',
    name: 'litige-decision',
    frame: 'dialog',
    url: `/disputes/${A.ORDER.dispute}`,
    ready: shows('Fil de la réclamation'),
    steps: [click('Accepter la réclamation'), 'wait:dialog', click('Partiel', DIALOG), type('Montant à rembourser', '11.50', DIALOG), type('Explication de la décision', 'Le commerce n’a pas pu montrer que les deux paquets étaient dans le sac. Un paquet de merguez vous est remboursé, comme il l’a proposé.', DIALOG)],
  },
  { guide: 'back-office', name: 'signalement', url: `/shop-issues/${A.ORDER.shopIssue}`, ready: shows('Contacts') },
  { guide: 'back-office', name: 'support', url: `/support/${A.SUPPORT}`, ready: shows('Thomas Côté') },
  { guide: 'back-office', name: 'moderation', url: '/moderation', ready: shows('Leïla Mansouri') },
  { guide: 'back-office', name: 'virements', url: '/payouts', ready: shows('Yacine Benali') },
  { guide: 'back-office', name: 'parametres', url: '/settings', ready: shows('Délais automatiques'), steps: [click('Délais automatiques')], settle: 900 },
  {
    guide: 'back-office',
    name: 'administrateur-ajout',
    frame: 'dialog',
    url: '/admins',
    ready: shows('Marc-André Pelletier'),
    steps: [click('Ajouter un administrateur'), 'wait:dialog', type('Nom et prénom', 'Julien Roy', DIALOG), type('Courriel professionnel', 'julien.roy@exemple.ca', DIALOG), click('Support client', DIALOG)],
  },
  { guide: 'back-office', name: 'compte-securite', url: '/account#security', ready: shows('Déconnecter les autres') },

  // merchant portal, before signing in
  { guide: 'commercants', name: 'connexion', url: '/merchant/login', session: false, ready: shows('Recevoir un code') },

  // merchant portal
  { guide: 'commercants', name: 'apercu', url: '/merchant', ready: shows('Commandes récentes'), settle: 1200, frame: 'window' },
  { guide: 'commercants', name: 'boutique', url: '/merchant/shop#vitrine', ready: shows('Votre vitrine') },
  { guide: 'commercants', name: 'horaires', url: '/merchant/shop#horaires', ready: shows('Copier le lundi sur toute la semaine'), steps: [scrollToText('Horaires d’ouverture', 40)] },
  { guide: 'commercants', name: 'produits', url: '/merchant/products', ready: shows('Ras el hanout 100 g') },
  { guide: 'commercants', name: 'produit-fiche', url: `/merchant/products/${A.PRODUCTS[0].id}`, ready: shows('Ras el hanout 100 g') },
  { guide: 'commercants', name: 'commandes', url: '/merchant/orders', ready: shows('Thomas Côté') },
  { guide: 'commercants', name: 'commande-fiche', url: `/merchant/orders/${A.ORDER.delivered}`, ready: shows('Awa Diallo') },
  { guide: 'commercants', name: 'codes-promo', url: '/merchant/coupons', ready: shows('BIENVENUE10') },
  { guide: 'commercants', name: 'releves', url: '/merchant/statements', ready: shows('Relevés émis') },
  { guide: 'commercants', name: 'litige', url: `/merchant/orders/${A.ORDER.dispute}`, ready: shows('Sougouba attend votre réponse pour trancher.'), steps: [scrollToText('Litige — Articles manquants', 100)] },
];

// ── the run ─────────────────────────────────────────────────────────────────

const wanted = new Set(process.argv.slice(2));
const shots = wanted.size ? SHOTS.filter((s) => wanted.has(s.name) || wanted.has(`${s.guide}/${s.name}`)) : SHOTS;
if (shots.length === 0) {
  console.error(`No shot named ${[...wanted].join(', ')}.`);
  process.exit(1);
}

const api = await startStandIn(API_PORT);
const web = spawn('npx', ['next', 'dev', '-p', String(WEB_PORT)], {
  cwd: ADMIN_DIR,
  env: {
    ...process.env,
    // Set here, these win over `admin/.env.local`: the run never sees the real servers.
    NEXT_PUBLIC_API_URL: API,
    NEXT_PUBLIC_SUPABASE_URL: API,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'stand-in',
    NEXT_TELEMETRY_DISABLED: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let webLog = '';
web.stdout.on('data', (d) => (webLog += d));
web.stderr.on('data', (d) => (webLog += d));

let chrome;
const failures = [];
try {
  for (const deadline = Date.now() + 120_000; ; ) {
    try {
      if ((await fetch(`${WEB}/login`)).status < 500) break;
    } catch {}
    if (Date.now() > deadline) throw new Error(`The back office did not start:\n${webLog.slice(-2000)}`);
    await sleep(500);
  }

  chrome = await launchChrome();
  const page = await chrome.newPage();
  await page.setViewport(WIDTH, HEIGHT);
  // The guides are French: dates, numbers and the time fields drawn as a French-Canadian reader sees them.
  await page.send('Emulation.setLocaleOverride', { locale: 'fr-CA' });
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }] });

  let signedIn = false;
  for (const shot of [...shots].sort((a, b) => Number(a.session !== false) - Number(b.session !== false))) {
    const label = `${shot.guide}/${shot.name}`;
    try {
      if (shot.session !== false && !signedIn) {
        await page.goto(`${WEB}/login`);
        await page.waitFor(`document.readyState === 'complete'`);
        await page.evaluate(`
          localStorage.setItem('sb-localhost-auth-token', ${q(session('admin', 'amina.diop@exemple.ca'))});
          localStorage.setItem('sougouba-merchant-auth', ${q(session('merchant', 'yasmine.haddad@exemple.ca'))});
          localStorage.setItem('sougouba-admin-lang', 'fr');
          localStorage.setItem('sougouba-admin-theme', 'light');
          true`);
        signedIn = true;
      }
      if (shot.session === false) {
        await page.goto(`${WEB}/login`);
        await page.waitFor(`document.readyState === 'complete'`);
        await page.evaluate(`localStorage.clear(); localStorage.setItem('sougouba-admin-lang', 'fr'); localStorage.setItem('sougouba-admin-theme', 'light'); true`);
      }
      await page.goto(`${WEB}${shot.url}`);
      await page.waitFor(shot.ready, { timeout: 90_000, label: `${label}: ${shot.ready}` });
      await sleep(400);
      for (const step of shot.steps ?? []) {
        if (step === 'wait:dialog') await page.waitFor(`!!${DIALOG}`, { label: `${label}: dialog` });
        else await page.evaluate(step);
        await sleep(350);
      }
      // Fonts in, transitions over, the dev-mode badge gone.
      await page.evaluate(`document.fonts.ready.then(() => true)`);
      await sleep(shot.settle ?? 600);
      await page.evaluate(`document.querySelectorAll('nextjs-portal').forEach((n) => n.remove()); true`);

      const foreign = await page.evaluate(
        `[...new Set(performance.getEntriesByType('resource').map((e) => new URL(e.name).host))].filter((h) => !/^localhost(:\\d+)?$/.test(h) && !/(^|\\.)(googleapis|gstatic)\\.com$/.test(h))`
      );
      if (foreign.length) throw new Error(`asked another server: ${foreign.join(', ')}`);

      mkdirSync(join(OUT, shot.guide), { recursive: true });
      // Signed out there is no menu column to leave out.
      const frame = shot.frame ?? (shot.session === false ? 'window' : 'content');
      const clip = await page.evaluate(frameOf(frame));
      writeFileSync(join(OUT, shot.guide, `${shot.name}.webp`), await page.screenshot({ clip }));
      console.log(`✓ ${label}`);
    } catch (error) {
      failures.push(label);
      console.error(`✗ ${label}: ${error.message}`);
    }
  }
} finally {
  chrome?.close();
  web.kill('SIGTERM');
  api.close();
}

if (failures.length) {
  console.error(`\n${failures.length} screenshot(s) not taken: ${failures.join(', ')}`);
  process.exit(1);
}
