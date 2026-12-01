import { z } from 'zod';
import { bothText } from '../../common/i18n/bilingual.js';

/**
 * `GET /search/suggestions?q=` — what the search panel asks as the shopper
 * types.
 *
 * Two letters at least: one letter is in half the catalogue and suggests
 * nothing, and the panel does not ask before two. Sixty at most — nobody types
 * a longer search, and the term is compared against every product name.
 *
 * No limit parameters on purpose. How many rows the panel shows is a property
 * of the panel, decided here once, not something a caller should be able to
 * raise to walk the catalogue through an endpoint built for eight rows.
 */
export const searchSuggestSchema = z.object({
  q: z.string().trim().min(2, bothText('Tapez au moins 2 lettres', 'Type at least 2 letters')).max(60, bothText('Recherche trop longue', 'Search too long')),
});

export type SearchSuggestQuery = z.infer<typeof searchSuggestSchema>;
