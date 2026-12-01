import type { Shape } from '../../types';
import type { courierIssues as fr } from '../fr/courierIssues';

export const courierIssues: Shape<typeof fr> = {
  list: {
    title: 'Courier incidents',
    description: 'Problems reported by couriers during a run.',
    tabs: {
      open: 'Open',
      resolved: 'Resolved',
      all: 'All',
    },
    columns: {
      order: 'Order',
      courier: 'Courier',
      shop: 'Shop',
      reason: 'Reason',
      reported: 'Reported',
      status: 'Status',
    },
    kpis: {
      open: 'Open',
      openHint: 'A courier is waiting for a decision',
      resolved: 'Resolved',
      reported30: '{count} reported in 30 days',
      avgTime: 'Average time',
      avgTimeHint: 'From report to resolution',
    },
    reasons: {
      title: 'Reasons',
      subtitle: 'All incidents, by cause',
    },
    empty: {
      title: 'No incidents',
      description: 'No incidents match this filter right now.',
    },
  },
  detail: {
    cannotDeliver: {
      title: 'The courier has the order and cannot deliver it',
      body: 'Send another courier: the order goes back in search, to be collected where they are, and they are paid for the distance done. This closes the incident. If nobody can take it over, cancel the order from its page.',
    },
    notFound: 'Incident not found',
    title: 'Incident — {reason}',
    unassignedCourier: 'No courier assigned',
    orderLink: 'Order #{id}',
    markResolved: 'Mark as resolved',
    report: 'Conversation with the courier',
    resolvedOn: 'Resolved on {date}',
    statusResolved: 'Resolved',
    yourTurn: 'Your turn to answer',
    awaitingCourier: 'Waiting for the courier',
    answer: 'Sougouba’s answer',
    closedByDelivery: 'Closed by the delivery',
    replied: 'Message sent to the courier.',
    openHint: 'You can read this incident. Answering it takes the right to resolve incidents.',
    waiting: {
      title: 'The courier is waiting at the door',
      running: 'The customer has been told. The courier may leave the order at the door at {ready}. A call to the customer is what helps most.',
      over: 'The wait has been over since {ready}: the courier may leave the order at the door, with a photo.',
    },
    confirm: {
      title: 'Mark this incident as resolved?',
      description: 'Explain what was done — the courier reads this note as the answer, and it stays on record.',
      noteLabel: 'Resolution note',
    },
    resolved: 'Incident marked as resolved.',
  },
  thread: {
    adminLabel: 'Answer the courier',
    adminPlaceholder: 'Tell them what to do, or ask a question…',
    adminHint: 'The courier is told and can answer you. The incident stays open: “Mark as resolved” closes it.',
  },
  auto: {
    absentWait: 'Customer cannot be reached at delivery: the courier is waiting at the door.',
    leftAtDoor: 'Order left at the door after the wait, with a photo.',
    handedOver: 'The customer turned up: order handed over.',
  },
};
