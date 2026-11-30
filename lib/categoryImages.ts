import type { ImageSourcePropType } from 'react-native';

import { productImages } from '@/data/bundledImages';

/**
 * The photo that stands for each category in the Home strip.
 *
 * Each one is a real product from that category's own shelf rather than a
 * generic stand-in — the mangoes, the ras el hanout and the thieboudienne are
 * the same photographs the shopper meets further down the catalogue, so the
 * strip previews the goods instead of labelling them.
 *
 * Picked for how they survive a 64px circular crop: a single subject, filling
 * the frame, readable at a glance. Anything absent falls back to the tinted
 * placeholder in CategoryCircle.
 *
 * ⚠️ Keyed by the category's **slug**, which is the same on every database. It
 * was keyed by the prototype's ids (`cat_produce`…); the real ones are uuids,
 * so not one photo was found and the strip showed eight tinted icons.
 */
export const categoryImages: Record<string, ImageSourcePropType | undefined> = {
  'fruits-legumes': productImages.prd_mangue_kent,
  'epices-condiments': productImages.prd_ras_el_hanout,
  'viande-halal': productImages.prd_merguez_maison,
  boissons: productImages.prd_jus_bissap,
  'plats-prepares': productImages.prd_thieboudienne,
  'produits-laitiers': productImages.prd_lben,
  'cereales-legumineuses': productImages.prd_riz_brise,
  'pains-patisseries': productImages.prd_cornes_gazelle,
};
