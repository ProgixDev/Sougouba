import type { ImageSourcePropType } from 'react-native';

/**
 * The few photographs that ship inside the app: art for screens that have none
 * of their own to show — the category strip on Home, the two covers of
 * "Épicerie / Restaurant", the band behind a shopper's profile.
 *
 * Kept by hand. Every `require` here is an image in the app's download, so the
 * list is what is drawn and nothing more: a shop's cover and a product's photo
 * come from the server (`CatalogImage`'s `path`), not from here. Each file's
 * author and licence is in `assets/images/CREDITS.md`.
 *
 * Metro cannot resolve `require()` with a computed path, so every entry is literal.
 */
export const productImages = {
  prd_mangue_kent: require('@/assets/images/catalog/prd_mangue_kent.jpg'),
  prd_ras_el_hanout: require('@/assets/images/catalog/prd_ras_el_hanout.jpg'),
  prd_merguez_maison: require('@/assets/images/catalog/prd_merguez_maison.jpg'),
  prd_jus_bissap: require('@/assets/images/catalog/prd_jus_bissap.jpg'),
  prd_thieboudienne: require('@/assets/images/catalog/prd_thieboudienne.jpg'),
  prd_lben: require('@/assets/images/catalog/prd_lben.jpg'),
  prd_riz_brise: require('@/assets/images/catalog/prd_riz_brise.jpg'),
  prd_cornes_gazelle: require('@/assets/images/catalog/prd_cornes_gazelle.jpg'),
} satisfies Record<string, ImageSourcePropType>;

export const vendorImages = {
  vnd_souk_medina: require('@/assets/images/catalog/vnd_souk_medina.jpg'),
  vnd_teranga: require('@/assets/images/catalog/vnd_teranga.jpg'),
} satisfies Record<string, ImageSourcePropType>;
