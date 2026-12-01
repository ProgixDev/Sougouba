import type { Widen } from '../../types';
import type { domain as reference } from '../fr/domain';
import { plural } from '../plural';

export const domain: Widen<typeof reference> = {
  orderStatus: {
    pending: 'Pending',
    confirmed: 'Confirmed',
    preparing: 'Preparing',
    ready: 'Ready',
    out_for_delivery: 'Out for delivery',
    delivered: 'Delivered',
    cancelled: 'Cancelled',
  },
  orderAdvance: {
    pending: 'Accept order',
    confirmed: 'Start preparing',
    preparing: 'Mark as ready',
    ready: 'Hand to courier',
    out_for_delivery: 'Mark as delivered',
  },
  courierAdvance: {
    ready: 'I picked up the order',
    out_for_delivery: 'Confirm delivery',
  },
  order: {
    itemCount: plural({ one: '%{count} item', other: '%{count} items' }),
  },
  disputeReason: {
    missing_items: 'Missing items',
    wrong_order: 'Wrong order',
    quality: 'Product quality',
    late: 'Late delivery',
    other: 'Other',
  },
  dispute: {
    answered: '%{reason} · answered',
  },
  disputeThread: {
    status: {
      open: 'Pending',
      answered: 'Answered',
      resolved: 'Accepted',
      rejected: 'Refused',
    },
    you: 'You',
    shop: 'The shop',
    customer: 'The customer',
    platform: 'Sougouba',
    questionForYou: 'Question from Sougouba — for you',
    questionForShop: 'Question from Sougouba to the shop',
    questionForCustomer: 'Question from Sougouba to the customer',
    decisionTitle: 'Sougouba’s decision',
    decisionResolved: 'Claim accepted',
    decisionRejected: 'Claim refused',
    refund: 'Refund: %{amount}',
    noRefund: 'No refund',
    noExplanation: 'No explanation came with this decision.',
    waitingOnYou: 'Sougouba is waiting for your answer to decide.',
    underReview: 'Sougouba is reviewing the case and will give its decision here.',
    shopInformed: 'The shop has been notified. You will see their reply here.',
    answerExpected: 'Answer the customer below. Sougouba will then decide.',
    photoUnavailable: 'Photo unavailable',
    viewPhoto: 'View photo',
    composer: {
      label: 'Add a message',
      labelAnswer: 'Your answer',
      send: 'Send',
      addPhoto: 'Photo',
      photosHint: 'Up to 3 photos per message.',
      failed: 'Could not send. Please try again.',
    },
  },
  cancelReason: {
    changed_mind: 'I changed my mind',
    ordered_by_mistake: 'Ordered by mistake',
    wrong_address: 'Wrong delivery address',
    wrong_items: 'I want to change my order',
    too_long: 'The shop is slow to answer',
    other: 'Other',
  },
  releaseReason: {
    vehicle_problem: 'Vehicle problem',
    too_far: 'Too far for me',
    shop_delay: 'The order is not ready',
    personal: 'Something came up',
    other: 'Other',
  },
  handoverReason: {
    breakdown: 'Breakdown or flat tyre',
    accident: 'Accident',
    other: 'Other',
  },
  cancelledBy: {
    customer: 'Cancelled by the customer',
    merchant: 'Cancelled by the shop',
    admin: 'Cancelled by the Sougouba team',
    system: 'Cancelled: no courier available',
    shopNoResponse: 'Cancelled: the shop did not answer',
    unknown: 'Order cancelled',
  },
  courierIssueReason: {
    customer_absent: 'Customer not there',
    wrong_address: 'Wrong address',
    access_problem: 'Could not get in',
    shop_not_ready: 'Order not ready',
    order_incomplete: 'Order incomplete',
    cannot_deliver: 'Cannot deliver',
    other: 'Other',
  },
  shopIssueReason: {
    courier_late: 'Courier late or absent',
    courier_conduct: 'Courier’s conduct',
    customer: 'Problem with the customer',
    payment: 'Payment or refund',
    other: 'Other',
  },
  loyaltyReason: {
    order_delivered: 'Order delivered',
    referral_referred: 'Referral — welcome to Sougouba',
    referral_referrer: 'Referral — a friend joined',
    redeemed: 'Used on an order',
    order_refunded: 'Order refunded',
  },
  shopHours: {
    closedToday: 'Closed today',
    openUntil: 'Open · closes at %{time}',
    opensAt: 'Opens at %{time}',
    reopensTomorrow: 'Closed · reopens tomorrow',
  },
  vertical: {
    grocery: {
      label: 'Grocery',
      title: 'Grocers',
      /**
       * Not "1 grocery / 2 groceries": in English "groceries" is the shopping,
       * not the shops. This is the argument for message-level plurals over
       * splicing an "s" onto a stored noun.
       */
      count: plural({ one: '%{count} grocery store', other: '%{count} grocery stores' }),
    },
    restaurant: {
      label: 'Restaurant',
      title: 'Restaurants',
      count: plural({ one: '%{count} restaurant', other: '%{count} restaurants' }),
    },
  },
  sort: {
    relevance: 'Relevance',
    price_asc: 'Price: low to high',
    price_desc: 'Price: high to low',
    name: 'Alphabetical',
  },
  priceBand: {
    all: 'All prices',
    under: 'Under %{amount}',
    between: '%{from} to %{to}',
    over: 'Over %{amount}',
  },
  vehicle: {
    bike: 'Bike',
    /** The stored value is `scooter`, and "Scooter" is the honest English word — the French label says "Moto". */
    scooter: 'Scooter',
    car: 'Car',
  },
};
