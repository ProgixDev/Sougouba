import type { Shape } from '../../types';
import type { waitlist as fr } from '../fr/waitlist';

export const waitlist: Shape<typeof fr> = {
  title: 'Waiting list',
  description: 'The addresses left on the web site to be told when the apps open.',
  count: { one: '{count} signed up', other: '{count} signed up' },
  export: 'Export (CSV)',
  exportEmpty: 'Nothing to export yet.',
  email: 'Email address',
  source: 'Source',
  date: 'Signed up',
  sources: {
    landing: 'Web site',
  },
  emptyTitle: 'Nobody yet',
  emptyDescription: 'Addresses left in « Me prévenir » on sougouba.ca will show here.',
  loadFailed: 'The list could not be loaded.',
};
