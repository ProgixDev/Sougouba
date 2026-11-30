# Image credits

Every photo below is free for commercial use under the stated licence.
CC-BY and CC-BY-SA require attribution — keep this file shipped with the app,
or surface it on a credits screen before any public release.

The photos the app itself shows are listed in `data/bundledImages.ts`; the shop covers are also used by the website (`scripts/build-web-images.mjs`).

| Asset | Subject | Author | Licence | Source |
|---|---|---|---|---|
| `prd_mangue_kent` | Mangue Kent | Anurag Jamwal — Pexels | Pexels Licence | https://www.pexels.com/photo/ripe-indian-mangoes-close-up-on-yellow-background-28939331/ |
| `prd_riz_brise` | Riz brisé parfumé | MART  PRODUCTION — Pexels | Pexels Licence | https://www.pexels.com/photo/close-up-of-variety-of-rice-in-bowls-8108069/ |
| `prd_ras_el_hanout` | Ras el hanout | Engin Akyurt — Pexels | Pexels Licence | https://www.pexels.com/photo/close-up-photo-of-brown-powder-and-grains-9880451/ |
| `prd_merguez_maison` | Merguez maison | Domenico Scaglione — Pexels | Pexels Licence | https://www.pexels.com/photo/fresh-raw-sausages-with-rosemary-on-dark-background-28881687/ |
| `prd_thieboudienne` | Thiéboudienne au poisson | Keesha's  Kitchen — Pexels | Pexels Licence | https://www.pexels.com/photo/rice-with-fish-and-vegetables-on-a-serving-dish-13915043/ |
| `prd_jus_bissap` | Jus de bissap | Moisés  Fonseca — Pexels | Pexels Licence | https://www.pexels.com/photo/refreshing-hibiscus-drink-with-lime-garnish-34481088/ |
| `prd_cornes_gazelle` | Cornes de gazelle | Tamanna Rumee — Pexels | Pexels Licence | https://www.pexels.com/photo/pastry-and-flower-petals-7986469/ |
| `prd_lben` | Lben traditionnel | Denys Gromov — Pexels | Pexels Licence | https://www.pexels.com/photo/cold-drink-in-a-glass-18142603/ |
| `vnd_marche_bamako` | Marché Bamako | fajri nugroho — Pexels | Pexels Licence | https://www.pexels.com/photo/dairy-section-in-a-grocery-store-20489330/ |
| `vnd_epicerie_atlas` | Épicerie Atlas | Ayşegül  Aytören — Pexels | Pexels Licence | https://www.pexels.com/photo/traditional-spice-and-dried-goods-market-display-33914276/ |
| `vnd_boucherie_sahel` | Boucherie du Sahel | Tony Zohari — Pexels | Pexels Licence | https://www.pexels.com/photo/traditional-butcher-shop-in-stockholm-market-35023463/ |
| `vnd_saveurs_dakar` | Saveurs de Dakar | ERIC MUFASA — Pexels | Pexels Licence | https://www.pexels.com/photo/two-stainless-steel-forks-on-top-of-place-mat-1342641/ |
| `vnd_douceurs_maghreb` | Douceurs du Maghreb | Alina K — Pexels | Pexels Licence | https://www.pexels.com/photo/woman-in-white-blazer-walking-near-the-pastry-shop-9866784/ |
| `vnd_teranga` | Épicerie Teranga | Airam Dato-on — Pexels | Pexels Licence | https://www.pexels.com/photo/vibrant-farmers-market-with-fresh-produce-33554298/ |
| `vnd_souk_medina` | Souk El Medina | Moussa Idrissi — Pexels | Pexels Licence | https://www.pexels.com/photo/vibrant-moroccan-spices-at-marrakech-market-35185310/ |
| `vnd_kilimandjaro` | Marché Kilimandjaro | Uvoh Benjamin Odiri — Pexels | Pexels Licence | https://www.pexels.com/photo/vibrant-african-market-with-fresh-produce-display-31162582/ |
| `vnd_boulangerie_tanit` | Boulangerie Tanit | hissetmehurriyeti — Pexels | Pexels Licence | https://www.pexels.com/photo/brown-breads-in-clear-glass-display-cabinet-9120377/ |
| `vnd_mama_adjoa` | Chez Mama Adjoa | Lionel Ntasano — Pexels | Pexels Licence | https://www.pexels.com/photo/home-cooking-with-fresh-vegetables-on-stove-37101629/ |

## Onboarding (portrait crops)

Hand-picked for the four full-bleed onboarding slides and **not** produced by
`scripts/fetch-product-images.mjs` — that script cuts squares for product cards.
These are 1400×2800 portrait crops of the same Pexels originals, pulled straight
from the Pexels CDN by photo id (no API key needed):

```
curl -o assets/images/onboarding/<name>.jpg \
  "https://images.pexels.com/photos/<id>/pexels-photo-<id>.jpeg?auto=compress&cs=tinysrgb&dpr=2&w=700&h=1400&fit=crop"
```

| Asset | Subject | Author | Licence | Source |
|---|---|---|---|---|
| `onboarding/market` | Rayons d'une épicerie | Rachel Claire — Pexels | Pexels Licence | https://www.pexels.com/photo/wooden-shelves-with-glass-jars-filled-with-various-ingredients-5490824/ |
| `onboarding/spices` | Épices au souk de Marrakech | Moussa Idrissi — Pexels | Pexels Licence | https://www.pexels.com/photo/vibrant-moroccan-spices-at-marrakech-market-35185310/ |
| `onboarding/table` | Couscous servi | Lisa from Pexels — Pexels | Pexels Licence | https://www.pexels.com/photo/homemade-couscous-dish-on-plate-21531369/ |
| `onboarding/shopping` | Choisir ses courses au marché | Pexels | Pexels Licence | https://www.pexels.com/photo/vibrant-local-market-scene-with-vegetables-and-eggs-32162465/ |
