import { frenchSpacing } from './typography';

/**
 * The three guides, one per kind of reader. The order is the order of the tabs
 * and of the home page; the slug is the first part of every address in a guide.
 */
export type GuideSlug = 'back-office' | 'commercants' | 'livreurs';

export interface Guide {
  slug: GuideSlug;
  /** As a tab and in the breadcrumb. */
  name: string;
  /** Who it is for, in a few words. */
  audience: string;
  /** One sentence on the home page and at the head of the guide. */
  summary: string;
  /** Where the things it explains are done. */
  surface: string;
}

const GUIDES: Guide[] = [
  {
    slug: 'back-office',
    name: 'Back-office',
    audience: 'L’équipe Sougouba',
    summary:
      'Valider les commerces et les livreurs, suivre les commandes, traiter les litiges, verser l’argent et régler la plateforme.',
    surface: 'pro.sougouba.ca',
  },
  {
    slug: 'commercants',
    name: 'Commerçants',
    audience: 'Épiceries et restaurants',
    summary:
      'Ouvrir sa boutique, publier son catalogue, traiter les commandes et recevoir ses versements.',
    surface: 'Application Sougouba et pro.sougouba.ca/merchant',
  },
  {
    slug: 'livreurs',
    name: 'Livreurs',
    audience: 'Livreurs partenaires',
    summary: 'S’inscrire, se mettre en service, effectuer une course et être payé.',
    surface: 'Application Sougouba',
  },
];

/** In reading order, as the home page lists them. */
export const guides: Guide[] = GUIDES.map((guide) => ({ ...guide, summary: frenchSpacing(guide.summary) }));

export function guideFor(slug: string): Guide | undefined {
  return guides.find((g) => g.slug === slug);
}
