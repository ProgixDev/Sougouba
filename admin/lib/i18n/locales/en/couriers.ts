import type { Shape } from '../../types';
import type { couriers as fr } from '../fr/couriers';

export const couriers: Shape<typeof fr> = {
  list: {
    title: 'Couriers',
    description: 'Approval queue, directory and fleet activity.',
    statuses: {
      pending: 'Pending',
      changes_requested: 'Corrections requested',
      approved: 'Approved',
      suspended: 'Suspended',
      rejected: 'Rejected',
    },
    columns: {
      courier: 'Courier',
      vehicle: 'Vehicle',
      city: 'City',
      joined: 'Joined',
      status: 'Status',
    },
    kpi: {
      online: 'Online now',
      onlineHint: { one: 'out of {count} approved courier', other: 'out of {count} approved couriers' },
      deliveries: 'Deliveries · 30 days',
      deliveriesHint: '{amount} earned, tips included',
      deliveryTime: 'Average delivery time',
      deliveryTimeHint: 'From pickup to drop-off, 30 days',
      rating: 'Average rating',
      ratingHint: { one: '{count} pending application', other: '{count} pending applications' },
    },
    byDay: {
      title: 'Deliveries per day',
      subtitle: 'Last 14 days',
    },
    fleet: {
      title: 'Fleet',
      subtitle: 'Approved couriers by vehicle',
    },
    top: {
      title: 'Most active · 30 days',
      subtitle: 'Deliveries completed',
      value: { one: '{count} delivery', other: '{count} deliveries' },
    },
    searchPlaceholder: 'Search for a courier or a city…',
    emptyTitle: 'No couriers',
    emptyDescription: 'No courier matches this filter at the moment.',
  },
  detail: {
    notFound: 'Courier not found',
    actions: {
      approve: 'Approve',
      requestChanges: 'Request corrections',
      reject: 'Reject',
      suspend: 'Suspend',
    },
    toasts: {
      approved: '{name} has been approved.',
      changesRequested: 'The file was sent back to {name} for correction.',
      rejected: '{name} has been rejected.',
      suspended: '{name} has been suspended.',
      failed: 'The decision could not be recorded.',
    },
    statusReason: 'Reason for the rejection / suspension',
    changesRequested: 'Corrections requested — waiting for the courier',
    resubmitted: 'File corrected and sent back — what had been asked',
    file: {
      title: 'Courier file',
      phone: 'Phone',
      vehicle: 'Vehicle',
      licence: 'Licence number',
      insurer: 'Insurer',
      policy: 'Insurance policy',
      expiry: 'Expiry',
      joinedOn: 'Joined on',
    },
    documents: {
      title: 'Attached documents',
      photo: 'Courier’s photo',
      photoAlt: 'Photo of {name}',
      id: 'Photo ID',
      licence: 'Driving licence',
      insurance: 'Proof of insurance',
      missing: 'Not provided',
      linkUnavailable: 'Link unavailable — reload the page',
      linksExpire: 'Links are valid for ten minutes. Reload the page for new ones.',
    },
    details: {
      title: 'Details',
      area: 'Area',
      rating: 'Rating',
      deliveries: 'Deliveries completed',
    },
    dialog: {
      rejectTitle: 'Reject this courier?',
      rejectDescription:
        'A rejection is final: the courier will read your reason, but cannot correct or resend the file. For a mistake that can be fixed, choose "Request corrections" instead.',
      changesTitle: 'Request corrections?',
      changesDescription:
        'The file goes back to the courier, who reads your message in the app, fixes it and sends it again. Say exactly what has to be redone.',
      changesReason: 'What has to be corrected',
      suspendTitle: 'Suspend this courier?',
      suspendDescription: 'The courier will be removed from the platform immediately. Give the reason for the suspension.',
    },
  },
};
