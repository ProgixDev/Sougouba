/**
 * A stand-in for the Sougouba API, for the guides' screenshots only.
 *
 * The back office and the merchant portal are run locally (`next dev` in
 * `admin/`) and pointed here instead of at the real server, so every screen is
 * drawn by the real code with invented people in it: no real account, order or
 * shop appears in the guides, and nothing here reaches the live API, database
 * or Stripe. Names, addresses and numbers are made up; any likeness is chance.
 *
 * It answers only what the captured screens ask, in the shapes of
 * `admin/lib/types.ts` and `admin/lib/api/*`. A request it does not know is
 * logged and answered 404, so a screen that changes shows up as a gap here
 * rather than as a silently empty picture.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.STAND_IN_PORT ?? 4415);
const REPO = join(HERE, '..', '..', '..');

// ── time and ids ────────────────────────────────────────────────────────────

const MIN = 60_000;
const DAY_MIN = 24 * 60;
const ago = (minutes) => new Date(Date.now() - minutes * MIN).toISOString();
const inDays = (days) => new Date(Date.now() + days * DAY_MIN * MIN).toISOString();
const ymd = (iso) => iso.slice(0, 10);
/** A stable, random-looking uuid per name, so a screenshot taken twice shows the same order numbers. */
const uuid = (name) => {
  const h = createHash('md5').update(`sougouba-docs:${name}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const round2 = (n) => Math.round(n * 100) / 100;

/** Next Friday, the payout day, as `YYYY-MM-DD`. */
function nextFriday() {
  const d = new Date();
  d.setDate(d.getDate() + (((5 - d.getDay() + 7) % 7) || 7));
  return ymd(d.toISOString());
}

// ── the permission catalogue, read from the server's own source ─────────────

/** `PERMISSION_GROUPS` from `api/src/admin/permissions.ts`, without loading NestJS to get it. */
function permissionGroups() {
  const source = readFileSync(join(REPO, 'api/src/admin/permissions.ts'), 'utf8');
  const literal = source.slice(source.indexOf('export const PERMISSION_GROUPS'), source.indexOf('export const PERMISSIONS:'));
  const groups = [];
  for (const m of literal.matchAll(/area: '([^']+)'|\{ key: '([^']+)', label: '([^']+)' \}/g)) {
    if (m[1]) groups.push({ area: m[1], permissions: [] });
    else groups.at(-1).permissions.push({ key: m[2], label: m[3] });
  }
  return groups;
}
const GROUPS = permissionGroups();
const ALL = GROUPS.flatMap((g) => g.permissions.map((p) => p.key));
const only = (...prefixes) => ALL.filter((k) => prefixes.some((p) => k.startsWith(p)));

// ── the cast ────────────────────────────────────────────────────────────────

const ADMIN = { id: uuid('admin'), fullName: 'Amina Diop', email: 'amina.diop@exemple.ca' };

const PORTRAIT = 'demo/portrait.svg';
const photo = (name) => `catalog/${name}.jpg`;

const SHOPS = {
  souk: { id: uuid('shop-souk'), name: 'Souk El Medina', slug: 'souk-el-medina', vendorType: 'grocery', city: 'Montréal', street: '6420, rue Saint-Hubert', postal: 'H2S 2M2', owner: 'Yasmine Haddad', status: 'approved' },
  teranga: { id: uuid('shop-teranga'), name: 'Teranga', slug: 'teranga', vendorType: 'restaurant', city: 'Montréal', street: '1250, rue Ontario Est', postal: 'H2L 1R5', owner: 'Mamadou Ndiaye', status: 'approved' },
  atlas: { id: uuid('shop-atlas'), name: 'Épicerie Atlas', slug: 'epicerie-atlas', vendorType: 'grocery', city: 'Laval', street: '1875, boulevard des Laurentides', postal: 'H7M 2P9', owner: 'Rachid El Amrani', status: 'approved' },
  tanit: { id: uuid('shop-tanit'), name: 'Café Tanit', slug: 'cafe-tanit', vendorType: 'restaurant', city: 'Montréal', street: '4321, rue Saint-Denis', postal: 'H2J 2K9', owner: 'Sami Ben Youssef', status: 'approved' },
  douceurs: { id: uuid('shop-douceurs'), name: 'Douceurs du Maghreb', slug: 'douceurs-du-maghreb', vendorType: 'restaurant', city: 'Longueuil', street: '890, chemin de Chambly', postal: 'J4H 3M3', owner: 'Nadia Bouzid', status: 'approved' },
  kilimandjaro: { id: uuid('shop-kili'), name: 'Marché Kilimandjaro', slug: 'marche-kilimandjaro', vendorType: 'grocery', city: 'Montréal-Nord', street: '10450, boulevard Pie-IX', postal: 'H1H 3Z4', owner: 'Grace Mwangi', status: 'pending' },
  dakar: { id: uuid('shop-dakar'), name: 'Saveurs de Dakar', slug: 'saveurs-de-dakar', vendorType: 'grocery', city: 'Montréal', street: '7215, rue Saint-Michel', postal: 'H2A 2Z9', owner: 'Ousmane Fall', status: 'pending' },
  sahel: { id: uuid('shop-sahel'), name: 'Boucherie du Sahel', slug: 'boucherie-du-sahel', vendorType: 'grocery', city: 'Laval', street: '455, boulevard Cartier Ouest', postal: 'H7N 2J7', owner: 'Ibrahim Traoré', status: 'pending' },
  baobab: { id: uuid('shop-baobab'), name: 'Le Baobab', slug: 'le-baobab', vendorType: 'restaurant', city: 'Montréal', street: '3150, rue Masson', postal: 'H1Y 1Y2', owner: 'Aïcha Coulibaly', status: 'changes_requested' },
};

const COURIERS = {
  moussa: { id: uuid('courier-moussa'), fullName: 'Moussa Konaté', vehicle: 'scooter', city: 'Montréal', status: 'pending' },
  yacine: { id: uuid('courier-yacine'), fullName: 'Yacine Benali', vehicle: 'bike', city: 'Montréal', status: 'approved' },
  fatou: { id: uuid('courier-fatou'), fullName: 'Fatou Sow', vehicle: 'car', city: 'Laval', status: 'approved' },
  karim: { id: uuid('courier-karim'), fullName: 'Karim Haddad', vehicle: 'bike', city: 'Montréal', status: 'approved' },
  julie: { id: uuid('courier-julie'), fullName: 'Julie Tremblay', vehicle: 'car', city: 'Longueuil', status: 'approved' },
};

const CUSTOMERS = ['Awa Diallo', 'Olivier Gagnon', 'Leïla Mansouri', 'Ismaël Doumbia', 'Sophie Bergeron', 'Nadia Rahmani', 'Thomas Côté', 'Mariam Keita'];

// ── catalogue of the shop the merchant guide follows (Souk El Medina) ──────

const SECTIONS = [
  { id: uuid('sec-epices'), nameFr: 'Épices', position: 0 },
  { id: uuid('sec-seche'), nameFr: 'Épicerie sèche', position: 1 },
  { id: uuid('sec-boucherie'), nameFr: 'Boucherie halal', position: 2 },
  { id: uuid('sec-frais'), nameFr: 'Produits frais', position: 3 },
  { id: uuid('sec-boissons'), nameFr: 'Boissons', position: 4 },
  { id: uuid('sec-patisserie'), nameFr: 'Pâtisseries', position: 5 },
];
const CATEGORIES = [
  { id: uuid('cat-epices'), nameFr: 'Épices et condiments' },
  { id: uuid('cat-cereales'), nameFr: 'Céréales et féculents' },
  { id: uuid('cat-viandes'), nameFr: 'Viandes et poissons' },
  { id: uuid('cat-fruits'), nameFr: 'Fruits et légumes' },
  { id: uuid('cat-boissons'), nameFr: 'Boissons' },
  { id: uuid('cat-sucre'), nameFr: 'Pâtisseries et douceurs' },
];
const product = (key, name, section, category, priceCad, stockQty, extra = {}) => ({
  id: uuid(`prd-${key}`),
  categoryId: CATEGORIES[category].id,
  sectionId: SECTIONS[section].id,
  name,
  description: '',
  priceCad,
  imageUrl: '',
  stockQty,
  isAvailable: true,
  tags: [],
  ...extra,
});
const PRODUCTS = [
  product('ras', 'Ras el hanout 100 g', 0, 0, 5.99, 42, {
    imageUrl: photo('prd_ras_el_hanout'),
    description: 'Mélange de 27 épices moulues sur place : cumin, coriandre, cannelle, gingembre, curcuma, rose séchée. Pour les tajines, couscous et grillades.',
    tags: ['maison', 'sans gluten'],
    compareAtPriceCad: 6.99,
    nutrition: { calories: 320, proteinG: 12, fatG: 14, weightG: 100 },
  }),
  product('cumin', 'Cumin moulu 200 g', 0, 0, 4.49, 3),
  product('riz', 'Riz brisé parfumé 5 kg', 1, 1, 14.99, 18, { imageUrl: photo('prd_riz_brise'), tags: ['thieboudienne'] }),
  product('semoule', 'Semoule fine de blé dur 2 kg', 1, 1, 6.49, 25),
  product('merguez', 'Merguez maison, 500 g', 2, 2, 11.5, 12, { imageUrl: photo('prd_merguez_maison'), tags: ['halal', 'frais'] }),
  product('lben', 'Lben, lait fermenté 1 L', 3, 3, 3.79, 0, { imageUrl: photo('prd_lben'), tags: ['frais'] }),
  product('mangue', 'Mangue Kent', 3, 3, 2.99, 36, { imageUrl: photo('prd_mangue_kent') }),
  product('bissap', 'Jus de bissap 1 L', 4, 4, 4.99, 20, { imageUrl: photo('prd_jus_bissap'), tags: ['maison'] }),
  product('cornes', 'Cornes de gazelle, boîte de 12', 5, 5, 13.99, 9, { imageUrl: photo('prd_cornes_gazelle'), tags: ['maison'] }),
  product('dattes', 'Dattes Deglet Nour 1 kg', 5, 5, 8.99, 0, { isAvailable: false }),
];

// ── orders ──────────────────────────────────────────────────────────────────

const ORDER = {
  dispute: uuid('order-dispute'),
  delivered: uuid('order-delivered'),
  shopIssue: uuid('order-shop-issue'),
  pending: uuid('order-pending'),
};

/** The order the back-office guide opens: delivered, with its courier and proof. */
function adminOrderDetail(id) {
  const items = [
    { id: uuid('oi1'), productId: PRODUCTS[2].id, name: 'Riz brisé parfumé 5 kg', qty: 1, unitPriceCad: 14.99, lineTotalCad: 14.99 },
    { id: uuid('oi2'), productId: PRODUCTS[0].id, name: 'Ras el hanout 100 g', qty: 2, unitPriceCad: 5.99, lineTotalCad: 11.98 },
    { id: uuid('oi3'), productId: PRODUCTS[7].id, name: 'Jus de bissap 1 L', qty: 3, unitPriceCad: 4.99, lineTotalCad: 14.97 },
  ];
  const subtotal = 41.94;
  return {
    id,
    status: 'delivered',
    createdAt: ago(190),
    stripePaymentIntentId: 'pi_exemple_000000000000',
    customer: { id: uuid('cust-awa'), fullName: 'Awa Diallo', avatarUrl: null, memberSince: ago(80 * DAY_MIN) },
    customerName: 'Awa Diallo',
    vendor: { id: SHOPS.souk.id, name: SHOPS.souk.name, slug: SHOPS.souk.slug, vendorType: 'grocery', city: 'Montréal', addressStreet: SHOPS.souk.street, addressPostalCode: SHOPS.souk.postal },
    items,
    totals: { subtotalCad: subtotal, gstCad: 0.6, qstCad: 1.2, deliveryFeeCad: 4.99, pointsRedeemed: null, pointsDiscountCad: null, couponCode: null, couponDiscountCad: null, totalCad: 48.73 },
    refund: null,
    receipt: { number: 'R-000184', emailedAt: ago(110) },
    cancellation: null,
    releases: [],
    deliveryAddress: { label: 'Maison', street: '5180, avenue Papineau', city: 'Montréal', postalCode: 'H2H 1W1', lat: 45.5372, lng: -73.5791 },
    deliveryInstructions: { unit: 'App. 3', doorCode: null, notes: 'Sonnez deux fois, merci !', dropoff: 'hand' },
    statusHistory: [
      { status: 'pending', at: ago(190) },
      { status: 'confirmed', at: ago(187) },
      { status: 'preparing', at: ago(184) },
      { status: 'ready', at: ago(168) },
      { status: 'out_for_delivery', at: ago(152) },
      { status: 'delivered', at: ago(131) },
    ],
    delivery: {
      courier: { id: COURIERS.yacine.id, fullName: COURIERS.yacine.fullName, phone: '514 555-0142', vehicle: 'bike' },
      acceptedAt: ago(166),
      pickedUpAt: ago(152),
      deliveredAt: ago(131),
      pickupEtaMin: 9,
      dropoffEtaMin: 14,
      distanceKm: 3.2,
      tipCad: 3,
      earningsCad: 9.38,
      paidOutAt: null,
      proof: { method: 'pin', imagePath: null, note: null, at: ago(131) },
    },
    dispute: null,
    courierIssue: null,
    shopIssue: null,
  };
}

const listRow = (name, status, minutesAgo, customer, shop, total, extra = {}) => ({
  id: uuid(name),
  status,
  createdAt: ago(minutesAgo),
  subtotalCad: round2(total / 1.17),
  totalCad: total,
  customerId: uuid(`cust-${customer}`),
  customerName: customer,
  vendorId: shop.id,
  vendorName: shop.name,
  vendorType: shop.vendorType,
  courierName: null,
  refundedAt: null,
  refundAmountCad: null,
  hasDispute: false,
  hasCourierIssue: false,
  ...extra,
});
const ORDER_ROWS = [
  listRow('order-pending', 'pending', 4, 'Thomas Côté', SHOPS.teranga, 38.4),
  listRow('order-l2', 'preparing', 12, 'Mariam Keita', SHOPS.souk, 27.15),
  listRow('order-l3', 'ready', 21, 'Olivier Gagnon', SHOPS.tanit, 22.8),
  listRow('order-l4', 'out_for_delivery', 33, 'Sophie Bergeron', SHOPS.atlas, 64.1, { courierName: 'Fatou Sow' }),
  { ...listRow('order-delivered', 'delivered', 190, 'Awa Diallo', SHOPS.souk, 48.73), id: ORDER.delivered, courierName: 'Yacine Benali' },
  { ...listRow('order-dispute', 'delivered', 1520, 'Leïla Mansouri', SHOPS.souk, 55.26), id: ORDER.dispute, courierName: 'Karim Haddad', hasDispute: true },
  listRow('order-l7', 'delivered', 1610, 'Ismaël Doumbia', SHOPS.douceurs, 31.5, { courierName: 'Julie Tremblay' }),
  listRow('order-l8', 'cancelled', 1700, 'Nadia Rahmani', SHOPS.teranga, 42.0, { refundedAt: ago(1690), refundAmountCad: 42.0 }),
  { ...listRow('order-shop-issue', 'delivered', 2900, 'Olivier Gagnon', SHOPS.atlas, 73.45), id: ORDER.shopIssue, courierName: 'Fatou Sow' },
  listRow('order-l10', 'delivered', 3050, 'Sophie Bergeron', SHOPS.tanit, 19.9, { courierName: 'Yacine Benali' }),
];

// ── the dispute both guides show ─────────────────────────────────────────────

const disputeMessages = (forMerchant) => [
  {
    id: uuid('dm1'),
    author: 'customer',
    kind: 'message',
    addressedTo: null,
    body: 'Il manque les merguez dans ma commande : j’ai été facturée pour 2 paquets et je n’en ai reçu aucun. Le reste est bien arrivé.',
    attachments: [{ path: 'demo/sac.jpg', url: media(photo('prd_riz_brise')) }],
    createdAt: ago(1380),
  },
  {
    id: uuid('dm2'),
    author: 'merchant',
    kind: 'message',
    addressedTo: null,
    body: 'Bonjour, nous avons préparé les deux paquets. Ils étaient au fond du sac isotherme, avec le lben.',
    attachments: [],
    createdAt: ago(1300),
  },
  {
    id: uuid('dm3'),
    author: 'admin',
    kind: 'request',
    addressedTo: 'merchant',
    body: 'Merci. Avez-vous une photo du sac avant le départ du livreur ?',
    attachments: [],
    createdAt: ago(240),
  },
  ...(forMerchant
    ? []
    : [
        {
          id: uuid('dm4'),
          author: 'merchant',
          kind: 'message',
          addressedTo: null,
          body: 'Non, pas pour cette commande. Nous proposons de rembourser un paquet.',
          attachments: [],
          createdAt: ago(95),
        },
      ]),
];

const DISPUTE_CONTEXT = {
  items: [
    { name: 'Merguez maison, 500 g', qty: 2, unitPriceCad: 11.5 },
    { name: 'Lben, lait fermenté 1 L', qty: 2, unitPriceCad: 3.79 },
    { name: 'Semoule fine de blé dur 2 kg', qty: 1, unitPriceCad: 6.49 },
    { name: 'Mangue Kent', qty: 4, unitPriceCad: 2.99 },
  ],
  subtotalCad: 49.03,
  deliveryFeeCad: 5.49,
  totalCad: 55.26,
  courier: { id: COURIERS.karim.id, fullName: COURIERS.karim.fullName },
  pickedUpAt: ago(1560),
  deliveredAt: ago(1535),
  proof: { method: 'pin', note: null, at: ago(1535), imageUrl: null },
  review: { vendorRating: 2, courierRating: 5, comment: 'Livreur très aimable, mais il manquait les merguez.', createdAt: ago(1400) },
};

function adminDispute() {
  return {
    orderId: ORDER.dispute,
    reason: 'missing_items',
    message: disputeMessages(false)[0].body,
    status: 'answered',
    openedAt: ago(1380),
    merchantReply: 'Non, pas pour cette commande. Nous proposons de rembourser un paquet.',
    answeredAt: ago(95),
    resolvedAt: null,
    orderTotalCad: 55.26,
    orderStatus: 'delivered',
    orderCreatedAt: ago(1610),
    refundedAt: null,
    refundAmountCad: null,
    customerName: 'Leïla Mansouri',
    vendorName: SHOPS.souk.name,
    vendorId: SHOPS.souk.id,
    resolution: null,
    decisionRefundCad: null,
    waitingOn: null,
    messages: disputeMessages(false),
    context: DISPUTE_CONTEXT,
  };
}

// ── shared bits of the merchant's orders (the app's `Order`) ────────────────

const address = (street, postalCode, city = 'Montréal') => ({ id: uuid(street), label: 'Maison', street, city, postalCode, lat: 45.54, lng: -73.6, isDefault: true });
function merchantOrder(id, { status, minutesAgo, customer, items, deliveryFeeCad = 4.99, extra = {} }) {
  const subtotal = round2(items.reduce((s, i) => s + i.qty * i.unitPriceCad, 0));
  const gst = round2(subtotal * 0.05 * 0.1);
  const qst = round2(subtotal * 0.09975 * 0.1);
  const order = ['pending', 'confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered'];
  const upTo = status === 'cancelled' ? 1 : order.indexOf(status) + 1;
  return {
    id,
    customerId: uuid(`cust-${customer}`),
    customerName: customer,
    vendorId: SHOPS.souk.id,
    vendorName: SHOPS.souk.name,
    items,
    status,
    subtotalCad: subtotal,
    gstCad: gst,
    qstCad: qst,
    deliveryFeeCad,
    totalCad: round2(subtotal + gst + qst + deliveryFeeCad),
    deliveryAddress: address('5180, avenue Papineau', 'H2H 1W1'),
    createdAt: ago(minutesAgo),
    statusHistory: [
      ...order.slice(0, upTo).map((s, i) => ({ status: s, at: ago(minutesAgo - i * 6) })),
      ...(status === 'cancelled' ? [{ status: 'cancelled', at: ago(minutesAgo - 5) }] : []),
    ],
    ...extra,
  };
}
const item = (p, qty) => ({ productId: p.id, name: p.name, qty, unitPriceCad: p.priceCad });

const MERCHANT_ORDERS = [
  merchantOrder(ORDER.pending, { status: 'pending', minutesAgo: 3, customer: 'Thomas Côté', items: [item(PRODUCTS[4], 2), item(PRODUCTS[3], 1)] }),
  merchantOrder(uuid('mo-2'), { status: 'preparing', minutesAgo: 14, customer: 'Mariam Keita', items: [item(PRODUCTS[0], 1), item(PRODUCTS[6], 4), item(PRODUCTS[7], 2)] }),
  merchantOrder(uuid('mo-3'), { status: 'out_for_delivery', minutesAgo: 41, customer: 'Sophie Bergeron', items: [item(PRODUCTS[2], 1), item(PRODUCTS[8], 1)] }),
  merchantOrder(ORDER.delivered, { status: 'delivered', minutesAgo: 190, customer: 'Awa Diallo', items: [item(PRODUCTS[2], 1), item(PRODUCTS[0], 2), item(PRODUCTS[7], 3)], extra: { review: { vendorRating: 5, courierRating: 5, comment: 'Tout était parfait, merci !', createdAt: ago(100) } } }),
  merchantOrder(ORDER.dispute, {
    status: 'delivered',
    minutesAgo: 1610,
    customer: 'Leïla Mansouri',
    deliveryFeeCad: 5.49,
    items: [item(PRODUCTS[4], 2), item(PRODUCTS[5], 2), item(PRODUCTS[3], 1), item(PRODUCTS[6], 4)],
    extra: {
      dispute: {
        reason: 'missing_items',
        message: disputeMessages(true)[0].body,
        openedAt: ago(1380),
        status: 'open',
        merchantReply: disputeMessages(true)[1].body,
        answeredAt: ago(1300),
        messages: disputeMessages(true),
        resolution: null,
        refundAmountCad: null,
        waitingOn: 'merchant',
        resolvedAt: null,
      },
    },
  }),
  merchantOrder(uuid('mo-6'), { status: 'delivered', minutesAgo: 1900, customer: 'Ismaël Doumbia', items: [item(PRODUCTS[1], 2), item(PRODUCTS[2], 1)] }),
  merchantOrder(uuid('mo-7'), { status: 'cancelled', minutesAgo: 2600, customer: 'Nadia Rahmani', items: [item(PRODUCTS[8], 2)], extra: { cancellation: { by: 'customer', reason: 'changed_mind', note: null, at: ago(2595) } } }),
  merchantOrder(uuid('mo-8'), { status: 'delivered', minutesAgo: 3100, customer: 'Olivier Gagnon', items: [item(PRODUCTS[0], 1), item(PRODUCTS[4], 1)] }),
];

// ── routes ──────────────────────────────────────────────────────────────────

function media(path) {
  return `http://localhost:${PORT}/storage/v1/object/public/${path}`;
}
const page = (items, url) => {
  const offset = Number(url.searchParams.get('offset') ?? 0);
  const limit = Number(url.searchParams.get('limit') ?? 20);
  return { items: items.slice(offset, offset + limit), total: items.length, limit, offset };
};

const QUEUES = {
  vendorsPending: 3,
  vendorsApproved: 14,
  couriersPending: 2,
  couriersApproved: 23,
  couriersOnline: 6,
  ordersToday: 37,
  ordersActive: 9,
  ordersUnassigned: 2,
  disputesOpen: 2,
  courierIssuesOpen: 1,
  supportWaiting: 1,
  shopIssuesOpen: 1,
  customers: 1284,
};

function overview(range) {
  const series = Array.from({ length: range }, (_, i) => {
    const date = ymd(new Date(Date.now() - (range - 1 - i) * DAY_MIN * MIN).toISOString());
    const weekday = new Date(`${date}T12:00:00`).getDay();
    const weekend = weekday === 5 || weekday === 6 || weekday === 0;
    const orders = Math.round(22 + i * 0.45 + (weekend ? 11 : 0) + ((i * 7) % 5));
    return { date, orders, gmv: round2(orders * (44 + ((i * 13) % 9))) };
  });
  const gmv = round2(series.reduce((s, d) => s + d.gmv, 0));
  const orders = series.reduce((s, d) => s + d.orders, 0);
  return {
    range,
    from: series[0].date,
    to: series.at(-1).date,
    gmvCad: gmv,
    gmvDeltaPct: 18.4,
    orderCount: orders,
    orderDeltaPct: 12.1,
    commissionRevenueCad: round2(gmv * 0.12 * 0.88),
    refundedCad: 212.4,
    averageOrderValueCad: round2(gmv / orders),
    series,
    topVendors: [
      { vendorId: SHOPS.souk.id, name: SHOPS.souk.name, vendorType: 'grocery', revenueCad: 9840.5, orderCount: 211 },
      { vendorId: SHOPS.teranga.id, name: SHOPS.teranga.name, vendorType: 'restaurant', revenueCad: 7322.1, orderCount: 176 },
      { vendorId: SHOPS.atlas.id, name: SHOPS.atlas.name, vendorType: 'grocery', revenueCad: 6105.75, orderCount: 98 },
      { vendorId: SHOPS.tanit.id, name: SHOPS.tanit.name, vendorType: 'restaurant', revenueCad: 4410.0, orderCount: 152 },
      { vendorId: SHOPS.douceurs.id, name: SHOPS.douceurs.name, vendorType: 'restaurant', revenueCad: 3388.9, orderCount: 87 },
    ],
    ordersByVertical: [
      { vertical: 'grocery', orders: Math.round(orders * 0.58) },
      { vertical: 'restaurant', orders: Math.round(orders * 0.42) },
    ],
    queues: QUEUES,
  };
}

const vendorRow = (s, minutesAgo, extra = {}) => ({
  id: s.id,
  name: s.name,
  slug: s.slug,
  vendorType: s.vendorType,
  city: s.city,
  addressStreet: s.street,
  addressPostalCode: s.postal,
  status: s.status,
  statusReason: null,
  reviewedAt: s.status === 'pending' ? null : ago(minutesAgo - 60),
  createdAt: ago(minutesAgo),
  ownerName: s.owner,
  legalName: `${s.name} inc.`,
  neq: '1176543210',
  contactName: s.owner,
  contactPhone: '514 555-0199',
  mapaqNumber: 'MAPAQ-QC-2025-04817',
  submittedAt: ago(minutesAgo),
  ...extra,
});
const VENDOR_ROWS = [
  vendorRow(SHOPS.kilimandjaro, 300),
  vendorRow(SHOPS.dakar, 1450),
  vendorRow(SHOPS.sahel, 2900),
  vendorRow(SHOPS.baobab, 4300, { statusReason: 'Le permis MAPAQ joint est illisible : merci d’en joindre une photo nette.' }),
  vendorRow(SHOPS.souk, 70 * DAY_MIN),
  vendorRow(SHOPS.teranga, 66 * DAY_MIN),
  vendorRow(SHOPS.atlas, 51 * DAY_MIN),
  vendorRow(SHOPS.tanit, 40 * DAY_MIN),
  vendorRow(SHOPS.douceurs, 22 * DAY_MIN),
];

function vendorDetail(s) {
  const pending = s.status === 'pending';
  const doc = (kind, file) => ({ kind, path: `demo/${file}`, url: media(`demo/${file}`) });
  return {
    id: s.id,
    slug: s.slug,
    name: s.name,
    vendorType: s.vendorType,
    specialtyFr: s.vendorType === 'grocery' ? 'Épicerie d’Afrique de l’Est' : 'Cuisine sénégalaise',
    logoUrl: null,
    coverUrl: null,
    city: s.city,
    neighborhood: s.city,
    address: { street: s.street, city: s.city, postalCode: s.postal, lat: 45.59, lng: -73.64 },
    rating: pending ? 0 : 4.7,
    reviewCount: pending ? 0 : 86,
    deliveryEtaMin: 40,
    isHalalCertified: true,
    status: s.status,
    statusReason: null,
    reviewedAt: null,
    reviewer: null,
    owner: { id: uuid(`owner-${s.slug}`), fullName: s.owner, email: 'grace.mwangi@exemple.ca', avatarUrl: null, memberSince: ago(300) },
    subscription: { status: 'inactive', currentPeriodEnd: null, cancelAt: null, priceCad: null, required: false, offlineAt: null, free: false, offlineCause: null },
    registration: {
      legalName: 'Marché Kilimandjaro inc.',
      neq: '1176543210',
      gstNumber: '812345678 RT0001',
      qstNumber: '1219876543 TQ0001',
      contactName: s.owner,
      contactPhone: '514 555-0177',
      mapaqNumber: 'MAPAQ-QC-2025-04817',
      mapaqExpiresOn: ymd(inDays(420)),
      payoutMethod: 'stripe',
      submittedAt: ago(300),
      documents: [doc('id', 'piece-identite.pdf'), doc('business_number', 'immatriculation.pdf'), doc('mapaq', 'permis-mapaq.pdf')],
    },
    categories: [{ id: CATEGORIES[0].id, slug: 'epices', nameFr: 'Épices et condiments' }],
    hours: [1, 2, 3, 4, 5, 6, 0].map((day) => ({ day, open: '09:00', close: day === 0 ? '17:00' : '20:00', closed: false })),
    sections: SECTIONS.slice(0, 4),
    stats: { productCount: 0, orderCount: 0, revenueCad: 0, lastOrderAt: null, openDisputes: 0 },
    createdAt: ago(300),
    updatedAt: ago(300),
  };
}

function courierDetail(c) {
  const doc = (kind, file) => ({ kind, path: `demo/${file}`, url: media(`demo/${file}`) });
  return {
    id: c.id,
    userId: uuid(`user-${c.id}`),
    fullName: c.fullName,
    photoUrl: media(PORTRAIT),
    phone: '438 555-0163',
    vehicle: c.vehicle,
    plate: 'K42 TRX',
    licenceNumber: 'K2563-180494-07',
    city: c.city,
    postalCode: 'H2R 2N1',
    base: { lat: 45.54, lng: -73.62 },
    rating: 0,
    deliveryCount: 0,
    status: c.status,
    statusReason: null,
    reviewedAt: null,
    reviewer: null,
    isOnline: false,
    lastSeenAt: null,
    joinedAt: ago(200),
    account: { id: uuid(`user-${c.id}`), fullName: c.fullName, email: 'moussa.konate@exemple.ca', avatarUrl: null, memberSince: ago(260) },
    insurance: { insurerName: 'Mutuelle Saint-Laurent', policyNumber: 'MSL-88231-04', expiry: '08/2027' },
    documents: [doc('id', 'piece-identite.pdf'), doc('licence', 'permis.pdf'), doc('insurance', 'assurance.pdf')],
    payout: null,
    stats: { runCount: 0, deliveredCount: 0, earningsTotalCad: 0, unpaidCad: 0, tipsTotalCad: 0, avgDistanceKm: 0, lastDeliveredAt: null, openIssues: 0 },
  };
}

const SHOP_ISSUE = {
  orderId: ORDER.shopIssue,
  reason: 'courier_late',
  message: 'La commande était prête à 11 h 40. Le livreur est arrivé à 12 h 35 et le client a appelé deux fois. Il faut voir ce qui s’est passé.',
  at: ago(2860),
  status: 'open',
  resolution: null,
  resolvedAt: null,
  orderStatus: 'delivered',
  customerName: 'Olivier Gagnon',
  totalCad: 73.45,
  vendorId: SHOPS.atlas.id,
  vendorName: SHOPS.atlas.name,
  courierId: COURIERS.fatou.id,
  courierName: COURIERS.fatou.fullName,
  context: {
    items: [
      { name: 'Attiéké 1 kg', qty: 2, unitPriceCad: 6.5 },
      { name: 'Huile de palme rouge 1 L', qty: 1, unitPriceCad: 9.99 },
      { name: 'Poisson braisé, barquette', qty: 2, unitPriceCad: 17.5 },
      { name: 'Gingembre frais 500 g', qty: 1, unitPriceCad: 4.25 },
    ],
    subtotalCad: 62.24,
    deliveryFeeCad: 6.49,
    totalCad: 73.45,
    courier: { id: COURIERS.fatou.id, fullName: COURIERS.fatou.fullName },
    pickedUpAt: ago(2905),
    deliveredAt: ago(2880),
    proof: { method: 'photo', note: null, at: ago(2880), imageUrl: null },
    review: null,
  },
  contacts: {
    shop: { id: SHOPS.atlas.id, name: SHOPS.atlas.name, contactName: SHOPS.atlas.owner, phone: '450 555-0118', email: 'contact@epicerie-atlas.exemple.ca' },
    customer: { id: uuid('cust-olivier'), name: 'Olivier Gagnon', phone: '514 555-0126', email: 'olivier.gagnon@exemple.ca' },
    courier: { id: COURIERS.fatou.id, name: COURIERS.fatou.fullName, phone: '450 555-0133', email: 'fatou.sow@exemple.ca' },
  },
};

function supportConversation() {
  const id = uuid('support-1');
  const messages = [
    { role: 'user', content: 'Bonjour, ma commande chez Teranga est annulée mais je ne vois pas le remboursement sur ma carte.', at: 52 },
    { role: 'assistant', content: 'Bonjour Thomas. Votre commande du 28 novembre a bien été annulée par le restaurant, et un remboursement de 38,40 $ est parti le même jour. Selon votre banque, il apparaît sous 5 à 10 jours ouvrables.', at: 51 },
    { role: 'user', content: 'Ça fait déjà une semaine. Je voudrais parler à quelqu’un de l’équipe, s’il vous plaît.', at: 47 },
    { role: 'system', content: 'Conversation transmise à l’équipe Sougouba.', at: 47 },
  ].map((m, i) => ({ id: uuid(`sm${i}`), role: m.role, content: m.content, createdAt: ago(m.at), authorName: null }));
  return {
    id,
    status: 'escalated',
    customer: { id: uuid('cust-thomas'), fullName: 'Thomas Côté' },
    escalatedAt: ago(47),
    lastMessageAt: ago(47),
    resolvedAt: null,
    lastMessage: { role: 'user', preview: messages[2].content },
    awaitingTeam: true,
    customerEmail: 'thomas.cote@exemple.ca',
    resolvedByName: null,
    messages,
    recentOrders: [
      { id: uuid('order-l8'), status: 'cancelled', totalCad: 38.4, createdAt: ago(3 * DAY_MIN), vendorName: SHOPS.teranga.name },
      { id: uuid('order-t2'), status: 'delivered', totalCad: 24.1, createdAt: ago(12 * DAY_MIN), vendorName: SHOPS.tanit.name },
    ],
  };
}

const REVIEWS = [
  { orderId: ORDER.dispute, vendor: { id: SHOPS.souk.id, name: SHOPS.souk.name }, customerName: 'Leïla Mansouri', courierName: 'Karim Haddad', vendorRating: 2, courierRating: 5, comment: 'Livreur très aimable, mais il manquait les merguez.', createdAt: ago(1400), commentHiddenAt: null, removedAt: null, moderationReason: null },
  { orderId: uuid('order-r2'), vendor: { id: SHOPS.teranga.id, name: SHOPS.teranga.name }, customerName: 'Ismaël Doumbia', courierName: 'Julie Tremblay', vendorRating: 5, courierRating: 5, comment: 'Le meilleur thiéboudienne de Montréal. Livré encore chaud !', createdAt: ago(2100), commentHiddenAt: null, removedAt: null, moderationReason: null },
  { orderId: uuid('order-r3'), vendor: { id: SHOPS.tanit.id, name: SHOPS.tanit.name }, customerName: 'Sophie Bergeron', courierName: 'Yacine Benali', vendorRating: 4, courierRating: 4, comment: 'Très bon, mais appelez plutôt le gérant au 514 555-0000, il fait des prix.', createdAt: ago(3300), commentHiddenAt: ago(3200), removedAt: null, moderationReason: 'Coordonnées personnelles dans le commentaire' },
];

function payoutOwed() {
  const row = (c, pendingCad, runCount, oldestMin, account, last = null) => ({
    courierId: c.id,
    courierName: c.fullName,
    photoUrl: null,
    courierStatus: 'approved',
    pendingCad,
    runCount,
    oldestAt: ago(oldestMin),
    accountId: account ? 'acct_exemple' : null,
    connectStatus: account,
    lastAttempt: last,
  });
  return [
    row(COURIERS.yacine, 312.45, 34, 4 * DAY_MIN, 'active'),
    row(COURIERS.fatou, 268.9, 21, 4 * DAY_MIN, 'active'),
    row(COURIERS.julie, 174.3, 15, 3 * DAY_MIN, 'active', { status: 'failed', reason: 'stripe_error', error: 'Compte bancaire refusé par la banque', at: ago(3 * DAY_MIN) }),
    row(COURIERS.karim, 96.75, 9, 2 * DAY_MIN, null, { status: 'skipped', reason: 'no_account', error: null, at: ago(3 * DAY_MIN) }),
  ];
}

/** Last Friday, 3 a.m.: when the automatic run goes. */
const lastFriday = (() => {
  const d = new Date();
  d.setDate(d.getDate() - (((d.getDay() - 5 + 7) % 7) || 7));
  d.setHours(3, 0, 12, 0);
  return d;
})();
const LAST_RUN = { id: uuid('run-1'), trigger: 'schedule', status: 'done', startedAt: lastFriday.toISOString(), finishedAt: new Date(lastFriday.getTime() + 41_000).toISOString(), paidCount: 19, skippedCount: 1, failedCount: 1, paidCad: 3184.6 };

const STATEMENT_TOTALS = (orderCount, goods, refunds = 0) => {
  const commission = round2(goods * 0.88 * 0.12);
  const coupons = round2(goods * 0.02);
  const earned = round2(goods - commission - coupons);
  return {
    orderCount,
    goodsCad: goods,
    gstCad: round2(goods * 0.004),
    qstCad: round2(goods * 0.008),
    couponsCad: coupons,
    commissionCad: commission,
    commissionRate: 0.12,
    earnedCad: earned,
    refundCount: refunds ? 1 : 0,
    refundsCad: refunds,
    openingCad: 0,
    payoutCount: 4,
    paidCad: round2(earned - refunds),
    balanceCad: 0,
  };
};

const MERCHANT_PAYOUTS = [0, 7, 14, 21].map((days, i) => ({
  id: uuid(`mp-${i}`),
  amountCad: [612.4, 588.15, 701.3, 495.9][i],
  orderCount: [24, 22, 27, 19][i],
  status: 'paid',
  createdAt: ago((3 + days) * DAY_MIN),
  paidAt: ago((3 + days) * DAY_MIN - 30),
}));

function analytics(days) {
  const buckets = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = ymd(new Date(Date.now() - i * DAY_MIN * MIN).toISOString());
    const orderCount = 4 + ((i * 5) % 6) + (i % 7 === 1 ? 4 : 0);
    buckets.push({ date, orderCount, revenueCad: round2(orderCount * (27 + ((i * 11) % 8))) });
  }
  return {
    revenueCad: round2(buckets.reduce((s, b) => s + b.revenueCad, 0)),
    orderCount: buckets.reduce((s, b) => s + b.orderCount, 0),
    buckets,
    statusCounts: { delivered: 180, cancelled: 6, pending: 1, preparing: 1, out_for_delivery: 1 },
    activeCount: 3,
  };
}

const ADMIN_MEMBERS = [
  { id: ADMIN.id, fullName: ADMIN.fullName, email: ADMIN.email, lastSignInAt: ago(18), memberSince: ago(120 * DAY_MIN), role: { id: 'r-owner', slug: 'owner', name: 'Propriétaire' } },
  { id: uuid('admin-2'), fullName: 'Marc-André Pelletier', email: 'marc-andre.pelletier@exemple.ca', lastSignInAt: ago(200), memberSince: ago(90 * DAY_MIN), role: { id: 'r-ops', slug: 'operations', name: 'Opérations' } },
  { id: uuid('admin-3'), fullName: 'Salma Idrissi', email: 'salma.idrissi@exemple.ca', lastSignInAt: ago(1500), memberSince: ago(45 * DAY_MIN), role: { id: 'r-support', slug: 'support', name: 'Support client' } },
];
const ROLES = [
  { id: 'r-owner', slug: 'owner', name: 'Propriétaire', description: 'Tous les droits, y compris les administrateurs et les paramètres de la plateforme.', permissions: ALL, isSystem: true, adminCount: 1 },
  { id: 'r-ops', slug: 'operations', name: 'Opérations', description: 'Dossiers des commerçants et des livreurs, commandes, incidents de livraison, spécialités.', permissions: only('dashboard', 'orders.view', 'vendors', 'couriers', 'courier_issues', 'shop_issues', 'specialties'), isSystem: true, adminCount: 1 },
  { id: 'r-support', slug: 'support', name: 'Support client', description: 'Assistance, litiges, blocage de comptes et modération des contenus.', permissions: only('dashboard', 'orders.view', 'disputes', 'support', 'users', 'moderation'), isSystem: true, adminCount: 1 },
  { id: 'r-finance', slug: 'finance', name: 'Finance', description: 'Commandes, remboursements, virements des livreurs, lecture des paramètres et du journal.', permissions: only('dashboard', 'orders', 'payouts', 'settings.view', 'audit'), isSystem: true, adminCount: 0 },
  { id: 'r-readonly', slug: 'readonly', name: 'Lecture seule', description: 'Consulte tout le tableau de bord, sans rien pouvoir modifier.', permissions: ALL.filter((k) => k.endsWith('.view')), isSystem: true, adminCount: 0 },
];

const SETTINGS = {
  commissionRate: 0.12,
  monthlySubscriptionCad: 70,
  subscriptionRequired: false,
  subscriptionGraceDays: 7,
  subscriptionTrialDays: 90,
  payoutAccountRequired: false,
  pointsPerCad: 10,
  pointsPerCadRedeemed: 100,
  maxRedemptionShare: 0.2,
  pointsExpiryMonths: 12,
  referralRewardPoints: 300,
  referralMinFirstOrderCad: 30,
  doublePointsActive: false,
  noCourierAlertMin: 15,
  noCourierCancelMin: 60,
  shopConfirmRemindMin: 5,
  shopConfirmCancelMin: 15,
  courierLateRemindMin: 10,
  courierLateReleaseMin: 20,
};

const ACTIVITY = [
  ['dispute.request', 'Commande #' + ORDER.dispute.slice(0, 8), 'Avez-vous une photo du sac ?'],
  ['vendor.approve', SHOPS.douceurs.name, null],
  ['courier.approve', COURIERS.julie.fullName, null],
  ['vendor_issue.resolve', 'Commande #' + uuid('order-x').slice(0, 8), 'Client rappelé, livraison refaite.'],
  ['settings.update', 'Paramètres', null],
  ['coupon.deactivate', 'NOEL50', 'Réduction supérieure à la marge du commerce'],
];

// Merchant-side "who am I" and the shop.
const MERCHANT_USER = { id: uuid('merchant-user'), fullName: SHOPS.souk.owner, email: 'yasmine.haddad@exemple.ca' };
const MY_SHOP = {
  id: SHOPS.souk.id,
  name: SHOPS.souk.name,
  vendorType: 'grocery',
  specialtyFr: 'Épicerie maghrébine',
  logoUrl: '',
  coverUrl: 'catalog/vnd_souk_medina.jpg',
  categoryIds: [CATEGORIES[0].id, CATEGORIES[1].id, CATEGORIES[2].id],
  city: 'Montréal',
  address: { street: SHOPS.souk.street, city: 'Montréal', postalCode: SHOPS.souk.postal },
  deliveryEtaMin: 35,
  isHalalCertified: true,
  hours: [1, 2, 3, 4, 5, 6, 0].map((day) => ({ day, open: day === 0 ? '10:00' : '09:00', close: day === 0 ? '18:00' : day === 5 || day === 6 ? '21:00' : '20:00', closed: false })),
  sections: SECTIONS,
  status: 'approved',
  isOpen: true,
};

const COUPONS = [
  { id: uuid('cp1'), code: 'BIENVENUE10', discountType: 'percentage', discountValue: 10, usageLimit: 200, usedCount: 37, startsAt: ago(30 * DAY_MIN), endsAt: inDays(60), createdAt: ago(30 * DAY_MIN), active: true },
  { id: uuid('cp2'), code: 'RAMADAN5', discountType: 'fixed', discountValue: 5, usageLimit: null, usedCount: 112, startsAt: ago(200 * DAY_MIN), endsAt: ago(170 * DAY_MIN), createdAt: ago(200 * DAY_MIN), active: false },
];

// ── the server ──────────────────────────────────────────────────────────────

const json = (res, status, body) => {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': '*',
  });
  res.end(body === undefined ? '' : JSON.stringify(body));
};

/** A plain portrait for the courier's file: a figure, not a person. */
const PORTRAIT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><rect width="240" height="240" fill="#E8F1EC"/><circle cx="120" cy="98" r="44" fill="#246B47"/><path d="M40 232c6-48 40-76 80-76s74 28 80 76z" fill="#246B47"/></svg>`;

function handle(req, res) {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const p = url.pathname;
  if (req.method === 'OPTIONS') return json(res, 204);

  // Pictures: the repository's own catalogue photos, and the portrait above.
  if (p.startsWith('/storage/v1/object/public/')) {
    const rel = decodeURIComponent(p.slice('/storage/v1/object/public/'.length));
    if (rel === PORTRAIT) {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Access-Control-Allow-Origin': '*' });
      return res.end(PORTRAIT_SVG);
    }
    if (/^catalog\/[a-z_]+\.jpg$/.test(rel)) {
      try {
        const body = readFileSync(join(REPO, 'assets/images', rel));
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Access-Control-Allow-Origin': '*' });
        return res.end(body);
      } catch {}
    }
    return json(res, 404, { message: 'no such picture' });
  }

  // ── back office ──
  if (p === '/admin/me') return json(res, 200, { ...ADMIN, memberSince: ago(120 * DAY_MIN), lastSignInAt: ago(18), role: { id: 'r-owner', slug: 'owner', name: 'Propriétaire', description: ROLES[0].description }, permissions: ALL });
  if (p === '/admin/me/activity') {
    const items = ACTIVITY.map(([action, subjectLabel, reason], i) => ({ id: `a${i}`, actorId: ADMIN.id, actorName: ADMIN.fullName, action, subjectType: 'order', subjectId: null, subjectLabel, reason, changes: null, createdAt: ago(40 + i * 290) }));
    return json(res, 200, page(items, url));
  }
  if (p === '/admin/permissions') return json(res, 200, GROUPS);
  if (p === '/admin/stats') return json(res, 200, QUEUES);
  if (p === '/admin/stats/overview') return json(res, 200, overview(Number(url.searchParams.get('range') ?? 30)));

  if (p === '/admin/vendors') {
    const status = url.searchParams.get('status');
    return json(res, 200, page(VENDOR_ROWS.filter((v) => !status || v.status === status), url));
  }
  if (p === '/admin/insights/vendors') {
    return json(res, 200, {
      byStatus: { pending: 3, changes_requested: 1, approved: 14, suspended: 1, rejected: 2, subscription_hold: 0 },
      byType: { grocery: 9, restaurant: 5 },
      new30: 4,
      avgRating: 4.6,
      avgApprovalHours: 19,
      sales30: 31840.25,
      orders30: 724,
      signupsByWeek: Array.from({ length: 8 }, (_, i) => ({ week: ymd(new Date(Date.now() - (7 - i) * 7 * DAY_MIN * MIN).toISOString()), count: [1, 0, 2, 1, 3, 1, 2, 2][i] })),
      top: [SHOPS.souk, SHOPS.teranga, SHOPS.atlas, SHOPS.tanit, SHOPS.douceurs].map((s, i) => ({ id: s.id, name: s.name, sales: [9840.5, 7322.1, 6105.75, 4410, 3388.9][i], orders: [211, 176, 98, 152, 87][i] })),
    });
  }
  const vendor = Object.values(SHOPS).find((s) => p === `/admin/vendors/${s.id}`);
  if (vendor) return json(res, 200, vendorDetail(vendor));
  if (/^\/admin\/vendors\/[^/]+\/statements$/.test(p)) return json(res, 200, []);
  if (/^\/admin\/payouts\/merchants\/[^/]+\/account$/.test(p)) return json(res, 200, { state: 'not_started' });

  const courier = Object.values(COURIERS).find((c) => p === `/admin/couriers/${c.id}`);
  if (courier) return json(res, 200, courierDetail(courier));

  if (p === '/admin/orders') {
    const status = url.searchParams.get('status');
    return json(res, 200, page(ORDER_ROWS.filter((o) => !status || o.status === status), url));
  }
  if (p === '/admin/insights/orders') {
    return json(res, 200, {
      today: 37,
      orders30: 724,
      gmv30: 31840.25,
      avgBasket: 43.98,
      cancelRate: 4.1,
      refunded30: 212.4,
      active: 9,
      unassigned: 2,
      byStatus: { pending: 1, confirmed: 2, preparing: 3, ready: 2, out_for_delivery: 1, delivered: 690, cancelled: 25 },
      byDay: Array.from({ length: 14 }, (_, i) => ({ date: ymd(new Date(Date.now() - (13 - i) * DAY_MIN * MIN).toISOString()), count: 20 + ((i * 7) % 11), gmv: round2((20 + ((i * 7) % 11)) * 44) })),
    });
  }
  if (p === '/admin/orders/waiting-for-courier') {
    return json(res, 200, {
      alertAfterMin: 15,
      cancelAfterMin: 60,
      orders: [
        { orderId: uuid('order-l3'), vendorId: SHOPS.tanit.id, vendorName: SHOPS.tanit.name, customerName: 'Olivier Gagnon', totalCad: 22.8, waitingSince: ago(21), waitingMin: 21, alerted: true, offers: 2 },
        { orderId: uuid('order-w2'), vendorId: SHOPS.douceurs.id, vendorName: SHOPS.douceurs.name, customerName: 'Mariam Keita', totalCad: 35.6, waitingSince: ago(38), waitingMin: 38, alerted: true, offers: 0 },
      ],
    });
  }
  if (p === '/admin/orders/late-pickups') {
    return json(res, 200, {
      remindAfterMin: 10,
      releaseAfterMin: 20,
      pickups: [{ orderId: uuid('order-lp'), courierId: COURIERS.karim.id, courierName: COURIERS.karim.fullName, vendorId: SHOPS.atlas.id, vendorName: SHOPS.atlas.name, customerName: 'Sophie Bergeron', totalCad: 41.3, acceptedAt: ago(55), dueAt: ago(42), lateMin: 42, reminded: true, hasOpenIssue: true }],
    });
  }
  if (p === '/admin/orders/awaiting-shop') {
    return json(res, 200, {
      remindAfterMin: 5,
      cancelAfterMin: 15,
      orders: [{ orderId: uuid('order-aw'), vendorId: SHOPS.teranga.id, vendorName: SHOPS.teranga.name, customerName: 'Nadia Rahmani', totalCad: 29.95, waitingSince: ago(26 * 60), waitingMin: 26 * 60, reminded: true }],
    });
  }
  if (p.startsWith('/admin/orders/') && !p.slice('/admin/orders/'.length).includes('/')) return json(res, 200, adminOrderDetail(p.split('/').pop()));

  if (p === `/admin/disputes/${ORDER.dispute}`) return json(res, 200, adminDispute());
  if (p === `/admin/shop-issues/${ORDER.shopIssue}`) return json(res, 200, SHOP_ISSUE);
  if (p === `/admin/support/${uuid('support-1')}`) return json(res, 200, supportConversation());

  if (p === '/admin/insights/moderation') return json(res, 200, { reviews: 418, avgReview: 4.6, lowReviews30: 6, commentsHidden: 3, reviewsRemoved: 1, couponsActive: 9, couponUses: 642, products: 1260, productsHidden: 2 });
  if (p === '/admin/reviews') return json(res, 200, page(REVIEWS, url));
  if (p === '/admin/coupons' || p === '/admin/products') return json(res, 200, page([], url));

  if (p === '/admin/payouts/insights') {
    const owed = payoutOwed();
    return json(res, 200, { owedCad: round2(owed.reduce((s, r) => s + r.pendingCad, 0)), owedCouriers: owed.length, owedRuns: owed.reduce((s, r) => s + r.runCount, 0), oldestUnpaidAt: ago(4 * DAY_MIN), noAccountCad: 96.75, noAccountCouriers: 1, paid30Cad: 12940.2, paid30Couriers: 21, failed30: 1, paidAllTimeCad: 48210.55, lastRun: LAST_RUN });
  }
  if (p === '/admin/payouts/owed') return json(res, 200, page(payoutOwed(), url));
  if (p === '/admin/payouts/attempts' || p === '/admin/payouts/runs') return json(res, 200, page([], url));

  if (p === '/admin/settings') return json(res, 200, SETTINGS);
  if (p === '/admin/settings/subscription-impact') return json(res, 200, { shops: 14, notInOrder: 9, enforceable: true, graceDays: 7, trialDays: 90, withoutPayoutAccount: 3, payoutEnforceable: true });

  if (p === '/admin/admins') return json(res, 200, ADMIN_MEMBERS);
  if (p === '/admin/roles') return json(res, 200, ROLES);

  // ── merchant portal ──
  if (p === '/me') return json(res, 200, MERCHANT_USER);
  if (p === '/vendors/me') return json(res, 200, MY_SHOP);
  if (p === '/vendors/me/analytics') return json(res, 200, analytics(Number(url.searchParams.get('days') ?? 30)));
  if (p === '/vendors/me/orders/pulse') return json(res, 200, { waiting: 1, newestWaitingAt: MERCHANT_ORDERS[0].createdAt, active: 3, signature: 'docs' });
  if (p === '/vendors/me/orders') {
    const status = url.searchParams.get('status');
    return json(res, 200, page(MERCHANT_ORDERS.filter((o) => !status || o.status === status), url));
  }
  const mine = MERCHANT_ORDERS.find((o) => p === `/vendors/me/orders/${o.id}`);
  if (mine) return json(res, 200, mine);
  if (p === '/vendors/me/products') {
    const section = url.searchParams.get('sectionId');
    return json(res, 200, page(PRODUCTS.filter((x) => !section || x.sectionId === section), url));
  }
  const mineProduct = PRODUCTS.find((x) => p === `/vendors/me/products/${x.id}`);
  if (mineProduct) return json(res, 200, mineProduct);
  if (p === '/categories') return json(res, 200, CATEGORIES);
  if (p === '/vendors/me/coupons') return json(res, 200, page(COUPONS, url));
  if (p === '/vendors/me/subscription') return json(res, 200, { status: 'inactive', priceCad: 70, currentPeriodEnd: null, cancelAt: null, available: true, required: false, offline: false, offlineAt: null, freeUntil: inDays(64), firstChargeAt: inDays(65), offlineCause: null });
  if (p === '/vendors/me/plan') return json(res, 200, { commissionRate: 0.12, monthlySubscriptionCad: 70 });
  if (p === '/vendors/me/stripe/status') return json(res, 200, { onboarded: true, payoutsEnabled: true });
  if (p === '/vendors/me/payouts') return json(res, 200, { enabled: true, pendingCad: 538.7, orderCount: 21, nextPayoutOn: nextFriday(), payouts: MERCHANT_PAYOUTS });
  if (p === '/vendors/me/statements') {
    const month = (back) => {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - back);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    };
    return json(res, 200, {
      current: { period: month(0), totals: { ...STATEMENT_TOTALS(78, 2398.4), payoutCount: 4, paidCad: 1859.97, balanceCad: 0 } },
      statements: [1, 2, 3].map((back, i) => ({
        id: uuid(`st-${back}`),
        number: `REL-${month(back).replace('-', '')}-0007`,
        period: month(back),
        issuedAt: new Date(`${month(back - 1)}-01T06:00:00Z`).toISOString(),
        emailedAt: new Date(`${month(back - 1)}-01T06:05:00Z`).toISOString(),
        totals: STATEMENT_TOTALS([96, 88, 71][i], [2876.3, 2640.1, 2101.75][i], i === 0 ? 23 : 0),
      })),
    });
  }

  console.error(`[stand-in] no answer for ${req.method} ${p}${url.search}`);
  return json(res, 404, { statusCode: 404, message: `Not here: ${p}`, error: 'Not Found' });
}

export const ids = { ORDER, SHOPS, COURIERS, PRODUCTS, SUPPORT: uuid('support-1') };

export function startStandIn(port = PORT) {
  return new Promise((resolve) => {
    const server = createServer(handle).listen(port, '127.0.0.1', () => resolve(server));
  });
}

// Run on its own (`node scripts/captures/stand-in-api.mjs`) to look at a screen by hand.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await startStandIn();
  console.log(`stand-in API on http://localhost:${PORT}`);
}
