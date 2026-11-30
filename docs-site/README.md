# Sougouba — user guides

The guides for the people who use Sougouba, in French, as a website meant for **docs.sougouba.ca**:

| Guide | For | Pages |
|---|---|---|
| Back-office | The Sougouba team, on pro.sougouba.ca | 13 |
| Commerçants | Shops and restaurants: the app and the merchant space | 9 |
| Livreurs | Couriers, in the app | 6 |

A static site (Next.js, `output: 'export'`): the pages are written ahead of time, there is no server and no database. Search runs in the reader's browser from one small file built with the pages.

## Run it

```bash
cd docs-site
npm install
npm run dev        # http://localhost:4330
npm run build      # the finished site, in out/
```

## Write a page

A page is one Markdown file: `content/<guide>/NN-slug.md`. The number orders the guide and never shows; the rest of the name is the address (`content/back-office/05-litiges.md` → `/back-office/litiges/`). Nothing else lists the pages: adding a file adds the page, its place in the menu, the previous/next links and its search entry.

```markdown
---
title: Traiter un litige
summary: One sentence, shown under the title, on the guide's page and in search.
---

Text…

## A section            ← becomes an entry in "Sur cette page"

1. A numbered list is drawn as steps.
2. Write what is on the button in **bold**, exactly as the screen says it.

> [!NOTE]
> A note. Also > [!TIP] (Astuce) and > [!WARNING] (Attention).

![What the picture shows](/captures/back-office/litige.webp "The caption under it.")
```

- Link to another page with its address: `[Valider un commerce](/back-office/commercants/#decider)`. A section's anchor is its title in lower case, accents removed, words joined by `-`.
- Spaces before `: ; ? !` and inside `« »` are turned into no-break spaces when the site is built; write plain spaces.
- Before writing what a button says, find it in `admin/lib/i18n/locales/fr/` (back office and merchant space) or `lib/i18n/locales/fr/` (the app). The guides use the screens' own words.

## Screenshots

The back-office and merchant-space pictures are taken by a script, from the real screens:

```bash
cd admin && npm install      # once: the script runs the back office
cd ../docs-site
npm run captures                    # every picture
npm run captures -- litige produits # only these (a name, or guide/name)
```

It starts the back office locally (`next dev` in `admin/`, port 4325) pointed at a **stand-in API** (`scripts/captures/stand-in-api.mjs`, port 4415) full of invented shops, couriers and customers, opens each screen in headless Chrome and saves it as WebP in `public/captures/<guide>/`. The real API, database and Stripe are never contacted: the three addresses the back office reads are pointed at the stand-in for the run, and a shot fails if its page asks any other server for data.

- The list of shots, and what to click or type before each, is `SHOTS` in `scripts/captures.mjs`. Most leave out the menu column; a dialog is framed on its own.
- A screen that changed may need new stand-in data: the stand-in logs `[stand-in] no answer for …` for every request it does not know.
- Pictures are taken at twice their size and shown at half; the page reads each WebP's size from the file.
- Needs Google Chrome (or `CHROME_PATH`) and ports 4325, 4415 and 9231 free.

**The phone app is not captured by the script.** Its pictures are added by hand: a WebP in `public/captures/<guide>/`, named `….phone.webp` so the page shows it at a phone's width. The courier guide has no pictures yet for that reason.

## Put it online (docs.sougouba.ca)

On Vercel, as its own project:

1. **Add New → Project**, import the repository.
2. **Root Directory**: `docs-site`. The framework is detected (Next.js); keep the default build.
3. Deploy, then **Settings → Domains** → add `docs.sougouba.ca`.
4. At the DNS provider of sougouba.ca, add the record Vercel shows for it (a `CNAME` for `docs`).

Any static host works too: `npm run build`, then publish the `out/` folder.
