import type { Locale } from '../common/i18n/bilingual.js';
import type { PushContent } from './push.service.js';

export type { Locale };

/**
 * Every push the platform sends, in both languages the app ships.
 *
 * Rendered on the server because a notification is drawn by the OS before the
 * app runs — there is no client-side i18n to lean on. The device's language is
 * stored with its token (`push_tokens.locale`).
 *
 * Short on purpose: a lock screen shows roughly one line of body text.
 */
/**
 * The same `#A1B2` reference the app shows (`lib/orderRef.ts`), so a merchant
 * reading a push and a shopper reading their receipt name the order alike.
 * FNV-1a over the order id; must stay byte-for-byte in step with the app's.
 */
export function orderReference(orderId: string): string {
  let hash = 2166136261;
  for (let i = 0; i < orderId.length; i++) {
    hash ^= orderId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `#${(hash >>> 0).toString(16).toUpperCase().padStart(4, '0').slice(-4)}`;
}

/** `12,50 $` in French, `$12.50` in English — how each locale writes Canadian dollars. */
export function money(amountCad: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === 'fr' ? 'fr-CA' : 'en-CA', {
    style: 'currency',
    currency: 'CAD',
  }).format(amountCad);
}

/** `12 décembre` / `December 12` — a date as a lock screen has room for, on Montréal's calendar. */
export function day(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === 'fr' ? 'fr-CA' : 'en-CA', {
    day: 'numeric',
    month: 'long',
    timeZone: 'America/Montreal',
  }).format(new Date(iso));
}

/**
 * The last day of a period that ends at `iso`. A shop's free period ends at
 * midnight, so the instant it ends belongs to the day *after* its last free
 * day: "free until the 30th" for a shop taken offline as the 30th begins would
 * cost it the day it thought it had.
 */
export function lastDay(iso: string, locale: Locale): string {
  return day(new Date(new Date(iso).getTime() - 1).toISOString(), locale);
}

type Copy<P> = (params: P, locale: Locale) => PushContent;

/**
 * When a shop on a free period is to subscribe: once it is over — the app
 * offers the subscription only then, Apple and Google charging on the day of
 * purchase — and before the shop goes offline, `offlineOn`.
 */
function subscribeWhen(freeUntil: string, offlineOn: string, l: Locale): string {
  const later = new Date(offlineOn).getTime() > new Date(freeUntil).getTime();
  if (l === 'fr') {
    return later
      ? `Abonnez-vous depuis l’application à partir du ${day(freeUntil, l)}, au plus tard le ${lastDay(offlineOn, l)}, pour que votre boutique reste en ligne.`
      : `Abonnez-vous depuis l’application le ${day(freeUntil, l)} pour que votre boutique reste en ligne.`;
  }
  return later
    ? `Subscribe from the app from ${day(freeUntil, l)}, by ${lastDay(offlineOn, l)} at the latest, to keep your shop online.`
    : `Subscribe from the app on ${day(freeUntil, l)} to keep your shop online.`;
}

const pick = (locale: Locale, fr: PushContent, en: PushContent) =>
  locale === 'fr' ? fr : en;

interface OrderParams {
  ref: string;
  vendor: string;
}

/**
 * Shopper-facing: the order moved. One push per step, as the cahier des charges
 * asks (« notifications à chaque étape de la livraison ») — accepted, being
 * prepared, ready, on its way, delivered.
 *
 * Each body says what is true at that step and nothing about the next one:
 * `ready` does not promise a courier, because one may not have accepted yet.
 */
export const customerCopy = {
  /** The courier carrying the order cannot go on; another is being sent (migration 0088). */
  courierChanging: (({ ref, vendor }, l) =>
    pick(
      l,
      {
        title: 'Un autre livreur prend le relais',
        body: `Commande ${ref} (${vendor}) : votre livreur a eu un problème en route. Un autre livreur récupère votre commande et vous l’apporte.`,
      },
      {
        title: 'Another courier is taking over',
        body: `Order ${ref} (${vendor}): your courier ran into a problem on the way. Another courier is collecting your order and bringing it to you.`,
      },
    )) as Copy<{ ref: string; vendor: string }>,

  confirmed: (({ ref, vendor }, l) =>
    pick(
      l,
      {
        title: 'Commande acceptée',
        body: `${vendor} a accepté votre commande ${ref}.`,
      },
      {
        title: 'Order accepted',
        body: `${vendor} accepted your order ${ref}.`,
      },
    )) as Copy<OrderParams>,

  preparing: (({ ref, vendor }, l) =>
    pick(
      l,
      {
        title: 'Commande en préparation',
        body: `${vendor} prépare votre commande ${ref}.`,
      },
      {
        title: 'Order being prepared',
        body: `${vendor} is preparing your order ${ref}.`,
      },
    )) as Copy<OrderParams>,

  ready: (({ ref, vendor }, l) =>
    pick(
      l,
      {
        title: 'Commande prête',
        body: `Votre commande ${ref} est prête chez ${vendor}. Elle attend son livreur.`,
      },
      {
        title: 'Order ready',
        body: `Your order ${ref} is ready at ${vendor}. It is waiting for its courier.`,
      },
    )) as Copy<OrderParams>,

  outForDelivery: (({ ref, vendor }, l) =>
    pick(
      l,
      {
        title: 'Votre commande est en route',
        body: `Le livreur a récupéré ${ref} chez ${vendor}.`,
      },
      {
        title: 'Your order is on its way',
        body: `Your courier picked up ${ref} from ${vendor}.`,
      },
    )) as Copy<OrderParams>,

  delivered: (({ ref, vendor }, l) =>
    pick(
      l,
      {
        title: 'Commande livrée',
        body: `Votre commande ${ref} de ${vendor} est arrivée. Bon appétit !`,
      },
      {
        title: 'Order delivered',
        body: `Your order ${ref} from ${vendor} has arrived. Enjoy!`,
      },
    )) as Copy<OrderParams>,

  cancelled: (({ ref, vendor }, l) =>
    pick(
      l,
      {
        title: 'Commande annulée',
        body: `${vendor} a annulé votre commande ${ref}.`,
      },
      {
        title: 'Order cancelled',
        body: `${vendor} cancelled your order ${ref}.`,
      },
    )) as Copy<OrderParams>,

  /**
   * The order was cancelled by someone other than the shopper. Who did it
   * changes the first sentence; whether the money is already on its way back
   * changes the second — a refund that Stripe has not confirmed is not promised
   * on a lock screen.
   */
  cancelledBy: (({ ref, vendor, by, reason, refunded }, l) => {
    const fr =
      by === 'merchant'
        ? `${vendor} a annulé votre commande ${ref}.`
        : by === 'system'
          ? reason === 'shop_no_response'
            ? `${vendor} n’a pas répondu à votre commande ${ref} : elle est annulée.`
            : `Aucun livreur n’était disponible pour votre commande ${ref} : elle est annulée.`
          : `Sougouba a annulé votre commande ${ref}.`;
    const en =
      by === 'merchant'
        ? `${vendor} cancelled your order ${ref}.`
        : by === 'system'
          ? reason === 'shop_no_response'
            ? `${vendor} did not answer your order ${ref}, so it was cancelled.`
            : `No courier was available for your order ${ref}, so it was cancelled.`
          : `Sougouba cancelled your order ${ref}.`;
    return pick(
      l,
      { title: 'Commande annulée', body: refunded ? `${fr} Vous êtes remboursé.` : fr },
      { title: 'Order cancelled', body: refunded ? `${en} You have been refunded.` : en },
    );
  }) as Copy<OrderParams & { by: 'merchant' | 'admin' | 'system'; reason?: string | null; refunded: boolean }>,

  disputeResolved: (({ ref }, l) =>
    pick(
      l,
      {
        title: 'Votre signalement a été traité',
        body: `Consultez la décision pour la commande ${ref}.`,
      },
      {
        title: 'Your report was reviewed',
        body: `See the decision for order ${ref}.`,
      },
    )) as Copy<{ ref: string }>,

  /** The shop wrote in the thread of the shopper's dispute. */
  disputeShopReplied: (({ ref }, l) =>
    pick(
      l,
      {
        title: 'Le commerce a répondu à votre signalement',
        body: `Commande ${ref} — lisez sa réponse dans l’application.`,
      },
      {
        title: 'The shop answered your report',
        body: `Order ${ref} — read the answer in the app.`,
      },
    )) as Copy<{ ref: string }>,

  /** The platform asked the shopper something before deciding. */
  disputeQuestion: (({ ref }, l) =>
    pick(
      l,
      {
        title: 'Sougouba a une question sur votre signalement',
        body: `Commande ${ref} — votre réponse aide à trancher.`,
      },
      {
        title: 'Sougouba has a question about your report',
        body: `Order ${ref} — your answer helps us decide.`,
      },
    )) as Copy<{ ref: string }>,

  supportReplied: ((_params, l) =>
    pick(
      l,
      {
        title: 'L’équipe Sougouba vous a répondu',
        body: 'Ouvrez l’assistance pour lire la réponse.',
      },
      {
        title: 'The Sougouba team replied',
        body: 'Open support to read the answer.',
      },
    )) as Copy<Record<string, never>>,
  /** The courier is at the door and cannot reach the shopper: they wait, then leave the order there. */
  courierWaiting: (({ ref, minutes }, l) =>
    pick(
      l,
      {
        title: 'Votre livreur est à votre porte',
        body: `Commande ${ref} — il vous attend ${minutes} min, puis déposera la commande à la porte.`,
      },
      {
        title: 'Your courier is at your door',
        body: `Order ${ref} — they will wait ${minutes} min, then leave the order at the door.`,
      },
    )) as Copy<{ ref: string; minutes: number }>,

  /** Nobody came: the order is at the door, with a photo of where. */
  leftAtDoor: (({ ref }, l) =>
    pick(
      l,
      {
        title: 'Commande déposée à votre porte',
        body: `Commande ${ref} — vous étiez injoignable : votre livreur l’a laissée à la porte, photo à l’appui.`,
      },
      {
        title: 'Order left at your door',
        body: `Order ${ref} — we could not reach you: your courier left it at the door, with a photo.`,
      },
    )) as Copy<{ ref: string }>,
};

/** Merchant-facing. */
export const merchantCopy = {
  newOrder: (({ ref, items, totalCad }, l) =>
    pick(
      l,
      {
        title: 'Nouvelle commande',
        body: `${ref} · ${items} article${items > 1 ? 's' : ''} · ${money(totalCad, l)}`,
      },
      {
        title: 'New order',
        body: `${ref} · ${items} item${items > 1 ? 's' : ''} · ${money(totalCad, l)}`,
      },
    )) as Copy<{ ref: string; items: number; totalCad: number }>,

  /** The back office wrote to the shop on the problem it reported, without closing it. */
  shopIssueReplied: (({ ref }, l) =>
    pick(
      l,
      {
        title: 'Sougouba vous a répondu',
        body: `Commande ${ref} — lisez le message et répondez dans l’application.`,
      },
      {
        title: 'Sougouba replied to you',
        body: `Order ${ref} — read the message and answer in the app.`,
      },
    )) as Copy<{ ref: string }>,

  /** The back office closed the problem the shop reported on an order. */
  shopIssueResolved: (({ ref }, l) =>
    pick(
      l,
      {
        title: 'Votre signalement a été traité',
        body: `Commande ${ref} — lisez la réponse de Sougouba dans l’application.`,
      },
      {
        title: 'Your report was dealt with',
        body: `Order ${ref} — read Sougouba's answer in the app.`,
      },
    )) as Copy<{ ref: string }>,

  disputeOpened: (({ ref }, l) =>
    pick(
      l,
      {
        title: 'Un client signale un problème',
        body: `Commande ${ref} — répondez depuis l'app.`,
      },
      {
        title: 'A customer reported a problem',
        body: `Order ${ref} — reply from the app.`,
      },
    )) as Copy<{ ref: string }>,

  /** The shopper added to the thread of a dispute on one of the shop's orders. */
  disputeCustomerWrote: (({ ref }, l) =>
    pick(
      l,
      {
        title: 'Nouveau message dans un litige',
        body: `Commande ${ref} — le client a ajouté un message.`,
      },
      {
        title: 'New message in a dispute',
        body: `Order ${ref} — the customer added a message.`,
      },
    )) as Copy<{ ref: string }>,

  /** The platform asked the shop something before deciding. */
  disputeQuestion: (({ ref }, l) =>
    pick(
      l,
      {
        title: 'Sougouba a une question sur un litige',
        body: `Commande ${ref} — votre réponse aide à trancher.`,
      },
      {
        title: 'Sougouba has a question about a dispute',
        body: `Order ${ref} — your answer helps us decide.`,
      },
    )) as Copy<{ ref: string }>,

  /** The platform decided a dispute on one of the shop's orders. */
  disputeDecided: (({ ref }, l) =>
    pick(
      l,
      {
        title: 'Sougouba a rendu sa décision',
        body: `Litige de la commande ${ref} — lisez la décision dans l’application.`,
      },
      {
        title: 'Sougouba has decided',
        body: `Dispute on order ${ref} — read the decision in the app.`,
      },
    )) as Copy<{ ref: string }>,

  /** An order in the shop's queue was cancelled by someone else: stop preparing it. */
  orderCancelled: (({ ref, by, reason, saleKept }, l) =>
    pick(
      l,
      {
        title: 'Commande annulée',
        body:
          // The courier left with it and it never arrived: the shop did its part, and is paid for it.
          saleKept
            ? `Commande ${ref} annulée après sa remise au livreur. Votre vente vous reste acquise : elle vous est payée comme une commande livrée.`
            : by === 'customer'
            ? `Le client a annulé la commande ${ref}. Ne la préparez pas.`
            : by === 'system'
              ? reason === 'shop_no_response'
                ? `Commande ${ref} annulée : elle n’a pas été acceptée à temps. Le client est remboursé.`
                : `Commande ${ref} annulée : aucun livreur n’était disponible.`
              : `Sougouba a annulé la commande ${ref}.`,
      },
      {
        title: 'Order cancelled',
        body:
          saleKept
            ? `Order ${ref} was cancelled after you handed it to the courier. You keep the sale: it is paid to you like a delivered order.`
            : by === 'customer'
            ? `The customer cancelled order ${ref}. Do not prepare it.`
            : by === 'system'
              ? reason === 'shop_no_response'
                ? `Order ${ref} was cancelled: it was not accepted in time. The customer is refunded.`
                : `Order ${ref} was cancelled: no courier was available.`
              : `Sougouba cancelled order ${ref}.`,
      },
    )) as Copy<{ ref: string; by: 'customer' | 'admin' | 'system'; reason?: string | null; saleKept?: boolean }>,

  /**
   * An order is still waiting for the shop's answer. Sent once, before the
   * order is cancelled for lack of one; `minutesLeft` is null when automatic
   * cancellation is switched off, and the push then only nudges.
   */
  orderWaiting: (({ ref, minutesLeft }, l) =>
    pick(
      l,
      {
        title: 'Une commande attend votre réponse',
        body:
          minutesLeft === null
            ? `Commande ${ref} : acceptez-la ou refusez-la depuis l’app.`
            : `Commande ${ref} : acceptez-la, sinon elle sera annulée dans ${minutesLeft} min.`,
      },
      {
        title: 'An order is waiting for your answer',
        body:
          minutesLeft === null
            ? `Order ${ref}: accept or decline it from the app.`
            : `Order ${ref}: accept it, or it will be cancelled in ${minutesLeft} min.`,
      },
    )) as Copy<{ ref: string; minutesLeft: number | null }>,

  subscriptionPaymentFailed: (({ offlineAt }, l) =>
    pick(
      l,
      {
        title: 'Paiement de l’abonnement refusé',
        body:
          offlineAt === null
            ? 'Mettez votre carte à jour depuis votre profil pour régler l’abonnement Sougouba.'
            : `Mettez votre carte à jour avant le ${day(offlineAt, l)}, sinon votre boutique sera mise hors ligne.`,
      },
      {
        title: 'Subscription payment declined',
        body:
          offlineAt === null
            ? 'Update your card from your profile to pay the Sougouba subscription.'
            : `Update your card before ${day(offlineAt, l)}, or your shop will be taken offline.`,
      },
    )) as Copy<{ offlineAt: string | null }>,

  shopTakenOffline: (({ cause, afterFreePeriod }, l) =>
    pick(
      l,
      {
        title: 'Votre boutique est hors ligne',
        body: afterFreePeriod && (cause === 'never_subscribed' || cause === 'canceled')
          ? 'Votre période gratuite est terminée. Souscrivez l’abonnement depuis l’application pour la remettre en ligne.'
          : {
              never_subscribed: 'Souscrivez l’abonnement Sougouba depuis votre profil pour la mettre en ligne.',
              past_due: 'Le paiement de l’abonnement est en retard. Réglez-le depuis votre profil pour la remettre en ligne.',
              canceled: 'Votre abonnement a pris fin. Réabonnez-vous depuis votre profil pour la remettre en ligne.',
              no_payout_account: 'Configurez vos versements depuis l’application : sans compte où vous payer, les clients ne peuvent pas commander.',
            }[cause],
      },
      {
        title: 'Your shop is offline',
        body: afterFreePeriod && (cause === 'never_subscribed' || cause === 'canceled')
          ? 'Your free period is over. Subscribe from the app to put your shop back online.'
          : {
              never_subscribed: 'Subscribe to Sougouba from your profile to put it online.',
              past_due: 'The subscription payment is late. Pay it from your profile to put the shop back online.',
              canceled: 'Your subscription has ended. Subscribe again from your profile to put the shop back online.',
              no_payout_account: 'Set up your payouts from the app: with no account to pay you into, customers cannot order.',
            }[cause],
      },
    )) as Copy<{ cause: 'never_subscribed' | 'past_due' | 'canceled' | 'no_payout_account'; afterFreePeriod?: boolean }>,

  /** The subscription has just become required, and this shop was given a free period from today. */
  subscriptionNowRequired: (({ freeUntil, offlineOn }, l) =>
    pick(
      l,
      {
        title: 'L’abonnement Sougouba devient obligatoire',
        body: `Votre boutique reste en ligne gratuitement jusqu’au ${lastDay(freeUntil, l)}. ${subscribeWhen(freeUntil, offlineOn, l)}`,
      },
      {
        title: 'The Sougouba subscription is now required',
        body: `Your shop stays online for free until ${lastDay(freeUntil, l)}. ${subscribeWhen(freeUntil, offlineOn, l)}`,
      },
    )) as Copy<{ freeUntil: string; offlineOn: string }>,

  /**
   * The shop is selling on its free period, which ends on `freeUntil`; it goes
   * offline on `offlineOn` unless it has subscribed.
   */
  freePeriodEnding: (({ freeUntil, offlineOn }, l) =>
    pick(
      l,
      {
        title: `Votre période gratuite se termine le ${lastDay(freeUntil, l)}`,
        body: subscribeWhen(freeUntil, offlineOn, l),
      },
      {
        title: `Your free period ends on ${lastDay(freeUntil, l)}`,
        body: subscribeWhen(freeUntil, offlineOn, l),
      },
    )) as Copy<{ freeUntil: string; offlineOn: string }>,

  shopBackOnline: ((_params, l) =>
    pick(
      l,
      {
        title: 'Votre boutique est de nouveau en ligne',
        // Said without naming what was settled: it is sent for a subscription paid and for payouts set up alike.
        body: 'Tout est en règle : vous pouvez recevoir des commandes.',
      },
      {
        title: 'Your shop is back online',
        body: 'Everything is in order — you can take orders again.',
      },
    )) as Copy<Record<string, never>>,
};

/** Merchant or courier: the back office approved their application. */
export const applicationCopy = {
  vendorApproved: (({ name, awaitingSubscription, awaitingPayouts, freeUntil }, l) =>
    pick(
      l,
      {
        title: 'Votre boutique est approuvée',
        body: awaitingPayouts
          ? `Dernière étape : configurez vos versements depuis l’application pour mettre ${name} en ligne.`
          : awaitingSubscription
          ? `Souscrivez l’abonnement depuis votre profil pour mettre ${name} en ligne.`
          : freeUntil
            ? `${name} est en ligne, gratuitement jusqu’au ${lastDay(freeUntil, l)}. Vous pourrez ensuite vous abonner depuis l’application pour le rester.`
            : `${name} est en ligne : vous pouvez recevoir des commandes.`,
      },
      {
        title: 'Your shop is approved',
        body: awaitingPayouts
          ? `One last step: set up your payouts from the app to put ${name} online.`
          : awaitingSubscription
          ? `Subscribe from your profile to put ${name} online.`
          : freeUntil
            ? `${name} is live, free until ${lastDay(freeUntil, l)}. You can then subscribe from the app to stay online.`
            : `${name} is live — you can start taking orders.`,
      },
    )) as Copy<{ name: string; awaitingSubscription: boolean; awaitingPayouts?: boolean; freeUntil?: string | null }>,

  courierApproved: ((_, l) =>
    pick(
      l,
      {
        title: 'Votre inscription est approuvée',
        body: 'Passez en ligne pour recevoir vos premières courses.',
      },
      {
        title: 'Your application is approved',
        body: 'Go online to receive your first deliveries.',
      },
    )) as Copy<Record<string, never>>,

  /**
   * The file came back with something to fix, or was refused. Neither carries
   * the administrator's words: what was asked, and why a file was turned
   * down, are read in the app — a lock screen is somewhere other people look.
   */
  needsChanges: ((_, l) =>
    pick(
      l,
      {
        title: 'Votre dossier demande une correction',
        body: 'Ouvrez Sougouba pour voir ce qui est à corriger, puis renvoyez-le.',
      },
      {
        title: 'Your file needs a correction',
        body: 'Open Sougouba to see what to fix, then send it again.',
      },
    )) as Copy<Record<string, never>>,

  refused: ((_, l) =>
    pick(
      l,
      {
        title: 'Votre dossier a été examiné',
        body: 'Ouvrez Sougouba pour lire la décision.',
      },
      {
        title: 'Your file has been reviewed',
        body: 'Open Sougouba to read the decision.',
      },
    )) as Copy<Record<string, never>>,
};

/** Courier-facing. */
export const courierCopy = {
  /** The back office is sending another courier for the order this one cannot deliver (migration 0088). */
  handoverDecided: (({ ref }, l) =>
    pick(
      l,
      {
        title: 'Un autre livreur prend le relais',
        body: `Commande ${ref} : gardez-la avec vous et restez sur place. Nous vous prévenons dès qu’un livreur vient la chercher.`,
      },
      {
        title: 'Another courier is taking over',
        body: `Order ${ref}: keep it with you and stay where you are. We will tell you as soon as a courier is coming for it.`,
      },
    )) as Copy<{ ref: string }>,

  /** The order a courier was holding for another to collect was cancelled: nobody is coming for it. */
  heldOrderCancelled: (({ ref }, l) =>
    pick(
      l,
      {
        title: 'Commande annulée',
        body: `Commande ${ref} : personne ne viendra la chercher. Vous l’avez encore — Sougouba vous dit quoi en faire.`,
      },
      {
        title: 'Order cancelled',
        body: `Order ${ref}: nobody is coming for it. You still have it — Sougouba will tell you what to do with it.`,
      },
    )) as Copy<{ ref: string }>,

  /** A courier accepted the hand-over: the one holding the order is told who is coming. */
  handoverTaken: (({ ref, name }, l) =>
    pick(
      l,
      {
        title: `${name} vient chercher la commande`,
        body: `Commande ${ref} : remettez-la-lui dès son arrivée. Votre course est payée pour la distance parcourue.`,
      },
      {
        title: `${name} is coming for the order`,
        body: `Order ${ref}: hand it over when they arrive. Your run is paid for the distance done.`,
      },
    )) as Copy<{ ref: string; name: string }>,

  /** The customer has said the order the courier is carrying has not arrived. */
  customerWaiting: (({ ref }, l) =>
    pick(
      l,
      {
        title: 'Le client attend sa commande',
        body: `Commande ${ref} : le client signale ne pas l’avoir reçue. Livrez-la, ou signalez ce qui vous bloque depuis la course.`,
      },
      {
        title: 'The customer is waiting for their order',
        body: `Order ${ref}: the customer says it has not arrived. Deliver it, or report what is stopping you from the run.`,
      },
    )) as Copy<{ ref: string }>,

  /** A delivery in progress is past its estimated arrival: one reminder, and where to say what is wrong. */
  deliveryLate: (({ ref, lateMin }, l) =>
    pick(
      l,
      {
        title: 'Votre livraison est en retard',
        body: `Commande ${ref} : ${lateMin} min de retard. Tout va bien ? Si quelque chose vous bloque, signalez-le depuis la course.`,
      },
      {
        title: 'Your delivery is running late',
        body: `Order ${ref}: ${lateMin} min late. Everything all right? If something is stopping you, report it from the run.`,
      },
    )) as Copy<{ ref: string; lateMin: number }>,

  /** The back office wrote on the incident the courier reported: it is the courier's turn. */
  issueReplied: (({ ref }, l) =>
    pick(
      l,
      { title: 'Sougouba vous a répondu', body: `Course ${ref} — lisez le message et répondez dans l’application.` },
      { title: 'Sougouba replied to you', body: `Run ${ref} — read the message and answer in the app.` },
    )) as Copy<{ ref: string }>,

  /** The back office closed the incident the courier reported. */
  issueResolved: (({ ref }, l) =>
    pick(
      l,
      { title: 'Votre signalement a été traité', body: `Course ${ref} — lisez la réponse de Sougouba dans l’application.` },
      { title: 'Your report was dealt with', body: `Run ${ref} — read Sougouba’s answer in the app.` },
    )) as Copy<{ ref: string }>,

  /**
   * The back office answered the change a courier asked to their file. Not the
   * reason of a refusal: the app shows it, and a lock screen is somewhere other
   * people look.
   */
  changeDecided: (({ approved }, l) =>
    pick(
      l,
      approved
        ? { title: 'Votre dossier est à jour', body: 'La modification que vous avez demandée est approuvée.' }
        : { title: 'Modification non retenue', body: 'Ouvrez votre profil pour lire la réponse de Sougouba.' },
      approved
        ? { title: 'Your file is up to date', body: 'The change you asked for is approved.' }
        : { title: 'Change not accepted', body: 'Open your profile to read Sougouba’s answer.' },
    )) as Copy<{ approved: boolean }>,

  /** A motor vehicle's insurance is about to run out: time to send the new one. */
  insuranceExpiring: (({ days }, l) =>
    pick(
      l,
      {
        title: 'Votre assurance arrive à échéance',
        body:
          days <= 0
            ? 'Elle expire aujourd’hui. Envoyez la nouvelle depuis votre profil pour continuer à livrer.'
            : `Elle expire dans ${days} jour${days > 1 ? 's' : ''}. Envoyez la nouvelle depuis votre profil pour continuer à livrer.`,
      },
      {
        title: 'Your insurance is about to expire',
        body:
          days <= 0
            ? 'It expires today. Send the new one from your profile to keep delivering.'
            : `It expires in ${days} day${days > 1 ? 's' : ''}. Send the new one from your profile to keep delivering.`,
      },
    )) as Copy<{ days: number }>,

  /** It has run out: the courier cannot go on shift until the new one is approved. */
  insuranceExpired: ((_, l) =>
    pick(
      l,
      {
        title: 'Votre assurance est échue',
        body: 'Vous ne pouvez plus vous mettre en service. Envoyez la nouvelle depuis votre profil.',
      },
      {
        title: 'Your insurance has expired',
        body: 'You can no longer go on shift. Send the new one from your profile.',
      },
    )) as Copy<Record<string, never>>,

  newOffer: (({ vendor, km, earningsCad }, l) =>
    pick(
      l,
      {
        title: 'Nouvelle course disponible',
        body: `${vendor} · ${km.toFixed(1).replace('.', ',')} km · ${money(earningsCad, l)} — acceptez vite.`,
      },
      {
        title: 'New delivery available',
        body: `${vendor} · ${km.toFixed(1)} km · ${money(earningsCad, l)} — accept it fast.`,
      },
    )) as Copy<{ vendor: string; km: number; earningsCad: number }>,

  /**
   * The courier accepted a run and is late at the shop. Sent once, before the
   * run is taken back; `minutesLeft` is null when it never is automatically.
   */
  pickupOverdue: (({ ref, vendor, minutesLeft }, l) =>
    pick(
      l,
      {
        title: `${vendor} vous attend`,
        body:
          minutesLeft === null
            ? `Commande ${ref} : récupérez-la, ou rendez la course si vous ne pouvez pas.`
            : `Commande ${ref} : récupérez-la ou rendez la course. Sinon elle sera confiée à un autre livreur dans ${minutesLeft} min.`,
      },
      {
        title: `${vendor} is waiting for you`,
        body:
          minutesLeft === null
            ? `Order ${ref}: pick it up, or hand the run back if you cannot.`
            : `Order ${ref}: pick it up or hand the run back. Otherwise it goes to another courier in ${minutesLeft} min.`,
      },
    )) as Copy<OrderParams & { minutesLeft: number | null }>,

  /** The run was taken back because the courier never came for it. */
  runTakenBack: (({ ref, vendor }, l) =>
    pick(
      l,
      {
        title: 'Course retirée',
        body: `La commande ${ref} (${vendor}) n’a pas été récupérée à temps : elle a été confiée à un autre livreur.`,
      },
      {
        title: 'Delivery reassigned',
        body: `Order ${ref} (${vendor}) was not picked up in time, so it went to another courier.`,
      },
    )) as Copy<OrderParams>,

  /** The order a courier was carrying, or heading to, no longer exists as a delivery. */
  runCancelled: (({ ref, vendor }, l) =>
    pick(
      l,
      {
        title: 'Course annulée',
        body: `La commande ${ref} (${vendor}) a été annulée. Vous êtes libre pour une autre course.`,
      },
      {
        title: 'Delivery cancelled',
        body: `Order ${ref} (${vendor}) was cancelled. You are free for another delivery.`,
      },
    )) as Copy<OrderParams>,
};

/** Either side of an order's chat: who wrote, and the start of what they wrote. */
export const chatCopy = {
  newMessage: (({ name, text }, l) => {
    const body = text.length > 140 ? `${text.slice(0, 139)}…` : text;
    return pick(
      l,
      { title: name ? `Message de ${name}` : 'Nouveau message', body },
      { title: name ? `Message from ${name}` : 'New message', body },
    );
  }) as Copy<{ name: string; text: string }>,
};

// ── email ───────────────────────────────────────────────────────────────────

/**
 * The free period's reminder, as an email. In both languages, French first:
 * unlike a push, an email is not sent to a device whose language is known.
 *
 * `chargedOn` is the day the card would be charged if the merchant subscribed
 * today — never before the free period ends, which is the sentence that makes
 * subscribing early cost nothing.
 */
export function freePeriodEndingMail(input: {
  shop: string;
  freeUntil: string;
  priceCad: number;
  offlineOn: string;
}): { subject: string; text: string } {
  const { shop, freeUntil, priceCad, offlineOn } = input;
  const later = new Date(offlineOn).getTime() > new Date(freeUntil).getTime();
  const part = (l: Locale): string[] =>
    l === 'fr'
      ? [
          'Bonjour,',
          '',
          `La période gratuite de ${shop} sur Sougouba se termine le ${lastDay(freeUntil, l)}.`,
          '',
          `Pour que votre boutique reste en ligne ensuite, souscrivez l’abonnement mensuel de ${money(priceCad, l)} depuis l’application, à partir du ${day(freeUntil, l)} : onglet Boutique, puis « Souscrire l’abonnement ». Vous n’êtes facturé qu’à partir de ce jour-là.`,
          '',
          `Sans abonnement ${later ? `au plus tard le ${lastDay(offlineOn, l)}` : 'ce jour-là'}, votre boutique sera mise hors ligne : les clients ne la verront plus et vous ne recevrez plus de nouvelles commandes. Les commandes déjà reçues se poursuivent, et la boutique revient en ligne dès que l’abonnement est souscrit.`,
          '',
          'L’équipe Sougouba',
        ]
      : [
          'Hello,',
          '',
          `${shop}'s free period on Sougouba ends on ${lastDay(freeUntil, l)}.`,
          '',
          `To keep your shop online after that, start the ${money(priceCad, l)} monthly subscription from the app from ${day(freeUntil, l)}: Shop tab, then "Subscribe". You are only charged from that day on.`,
          '',
          `Without a subscription ${later ? `by ${lastDay(offlineOn, l)} at the latest` : 'that day'}, your shop will be taken offline: customers will no longer see it and you will receive no new orders. Orders already received are carried through, and the shop comes back online as soon as you subscribe.`,
          '',
          'The Sougouba team',
        ];
  return {
    subject: `Votre période gratuite Sougouba se termine le ${lastDay(freeUntil, 'fr')}`,
    text: [...part('fr'), '', '———', '', ...part('en')].join('\n'),
  };
}

/**
 * To the administrators who can pay: transfers Stripe refused because the
 * available balance was short. They go again on their own as soon as money
 * arrives (`PayoutRetryService`); the email says what is missing, so someone
 * can add it, or look, before a courier or a shop asks where their money is.
 */
export function payoutsRefusedMail(input: {
  shops: { name: string; amountCad: number }[];
  couriers: { count: number; amountCad: number };
  availableCad: number | null;
}): { subject: string; text: string } {
  const { shops, couriers, availableCad } = input;
  const refusedCad = Math.round((shops.reduce((s, x) => s + x.amountCad, 0) + couriers.amountCad) * 100) / 100;
  const missingCad = availableCad === null ? null : Math.max(0, Math.round((refusedCad - availableCad) * 100) / 100);
  const part = (l: Locale): string[] => {
    const lines = [
      ...shops.map((s) => `  • ${s.name || (l === 'fr' ? 'Commerce' : 'Shop')} : ${money(s.amountCad, l)}`),
      ...(couriers.count > 0
        ? [
            l === 'fr'
              ? `  • ${couriers.count} livreur${couriers.count > 1 ? 's' : ''} : ${money(couriers.amountCad, l)}`
              : `  • ${couriers.count} courier${couriers.count > 1 ? 's' : ''}: ${money(couriers.amountCad, l)}`,
          ]
        : []),
    ];
    return l === 'fr'
      ? [
          'Bonjour,',
          '',
          'Stripe a refusé ces virements, faute de solde disponible suffisant :',
          ...lines,
          '',
          availableCad === null
            ? `Total refusé : ${money(refusedCad, l)}.`
            : `Solde disponible dans Stripe : ${money(availableCad, l)} — il manque ${money(missingCad ?? 0, l)}.`,
          '',
          'Ils repartiront tout seuls dès que le solde le permettra : à chaque arrivée d’argent, et toutes les heures. Vous pouvez aussi les lancer depuis le back-office, page Virements.',
          '',
          'L’équipe Sougouba',
        ]
      : [
          'Hello,',
          '',
          'Stripe refused these transfers: the available balance was too low.',
          ...lines,
          '',
          availableCad === null
            ? `Total refused: ${money(refusedCad, l)}.`
            : `Available in Stripe: ${money(availableCad, l)} — ${money(missingCad ?? 0, l)} short.`,
          '',
          'They will go out on their own as soon as the balance allows: whenever money arrives, and every hour. You can also send them from the back office, Payouts page.',
          '',
          'The Sougouba team',
        ];
  };
  return {
    subject:
      missingCad !== null && missingCad > 0
        ? `Virements refusés : il manque ${money(missingCad, 'fr')} dans Stripe`
        : `Virements refusés par Stripe : ${money(refusedCad, 'fr')}`,
    text: [...part('fr'), '', '———', '', ...part('en')].join('\n'),
  };
}
