import type { Shape } from '../../types';
import type { shopIssues as fr } from '../fr/shopIssues';

export const shopIssues: Shape<typeof fr> = {
  list: {
    title: 'Shop reports',
    description: 'Problems shops report on their orders: a courier, a customer, a payment.',
    tabs: {
      open: 'Open',
      resolved: 'Dealt with',
      all: 'All',
    },
    columns: {
      order: 'Order',
      shop: 'Shop',
      reason: 'Reason',
      courier: 'Courier',
      reported: 'Reported',
      status: 'Status',
    },
    empty: {
      title: 'No reports',
      description: 'No report matches this filter for now.',
    },
  },
  detail: {
    notFound: 'Report not found',
    title: 'Report — {reason}',
    noCourier: 'No courier assigned',
    customer: 'Customer: {name}',
    orderLink: 'Order #{id}',
    shopLink: 'Shop file',
    markResolved: 'Mark as dealt with',
    report: 'The shop’s message',
    resolvedOn: 'Dealt with on {date}',
    confirm: {
      title: 'Mark this report as dealt with?',
      description: 'Explain what was done. The note is added to the report: it is the answer the shop will read in its app.',
      noteLabel: 'Answer to the shop',
    },
    resolved: 'Report marked as dealt with. The shop is told.',
  },
};
