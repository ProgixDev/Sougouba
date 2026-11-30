import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { marked } from 'marked';
import { guides, type GuideSlug } from './guides';
import { frenchSpacing, frenchSpacingHtml } from './typography';

/**
 * The guides' pages, read from `content/<guide>/NN-slug.md` when the site is
 * built.
 *
 * A page is a Markdown file: a few lines of front matter (`title`, `summary`),
 * then the text. The number in the file name is the page's place in its guide
 * and never shows; the rest of the name is its address. Writing a page is
 * writing a file — nothing else lists the pages.
 *
 * Three things are added to plain Markdown, each by a convention GitHub also
 * reads, so a page stays legible where it is written:
 *   - `> [!NOTE]`, `> [!TIP]`, `> [!WARNING]` at the head of a quote: a callout;
 *   - an image with a title — `![alt](/captures/x.webp "Caption")`: a figure,
 *     shown narrow when its file name ends in `.phone.webp` (a phone's screen);
 *   - `##` headings: the page's own table of contents.
 */

export interface Heading {
  id: string;
  text: string;
}

export interface Page {
  guide: GuideSlug;
  slug: string;
  title: string;
  summary: string;
  /** Rendered once, at build. */
  html: string;
  /** The `##` sections: the page's table of contents. */
  headings: Heading[];
  /** Every `##` and `###` section, for the search to land on the right one. */
  anchors: Heading[];
  /** The words alone, for the search. */
  text: string;
}

const CONTENT = join(process.cwd(), 'content');
const PUBLIC = join(process.cwd(), 'public');

/**
 * A WebP's size in pixels, from its header. Screenshots are taken at twice
 * their size (`scripts/captures.mjs`), so a page shows them at half: sharp on
 * a dense screen, never wider than the screen they show.
 */
function webpSize(file: Buffer): { width: number; height: number } | null {
  if (file.toString('ascii', 0, 4) !== 'RIFF' || file.toString('ascii', 8, 12) !== 'WEBP') return null;
  const chunk = file.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return { width: 1 + file.readUIntLE(24, 3), height: 1 + file.readUIntLE(27, 3) };
  if (chunk === 'VP8 ') return { width: file.readUInt16LE(26) & 0x3fff, height: file.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L') {
    const bits = file.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return null;
}

/** `width="…" height="…"` for a picture in `public/`, or nothing if it is missing or not a WebP. */
function sizeAttributes(src: string): string {
  const path = join(PUBLIC, src.replace(/^\/+/, ''));
  if (!existsSync(path)) {
    console.warn(`[guides] picture not found: ${src} — take it with \`npm run captures\`.`);
    return '';
  }
  const size = webpSize(readFileSync(path));
  return size ? ` width="${Math.round(size.width / 2)}" height="${Math.round(size.height / 2)}"` : '';
}

const CALLOUTS: Record<string, { kind: string; label: string }> = {
  NOTE: { kind: 'note', label: 'À noter' },
  TIP: { kind: 'tip', label: 'Astuce' },
  WARNING: { kind: 'warning', label: 'Attention' },
};

/** `Approuver un commerce` → `approuver-un-commerce`. */
function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, '’')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function frontMatter(source: string): { meta: Record<string, string>; body: string } {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(source);
  if (!match) return { meta: {}, body: source };
  const meta: Record<string, string> = {};
  for (const line of match[1].split('\n')) {
    const at = line.indexOf(':');
    if (at > 0) meta[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return { meta, body: source.slice(match[0].length) };
}

function render(markdown: string): { html: string; headings: Heading[]; anchors: Heading[] } {
  let html = marked.parse(markdown, { gfm: true, async: false }) as string;
  const headings: Heading[] = [];
  const anchors: Heading[] = [];
  const used = new Set<string>();

  // Headings carry an address, and `##` ones make the page's table of contents.
  html = html.replace(/<h([23])>([\s\S]*?)<\/h\1>/g, (_all, level: string, inner: string) => {
    const text = stripTags(inner);
    let id = slugify(text) || 'section';
    for (let n = 2; used.has(id); n++) id = `${slugify(text)}-${n}`;
    used.add(id);
    if (level === '2') headings.push({ id, text: frenchSpacing(text) });
    anchors.push({ id, text: frenchSpacing(text) });
    return `<h${level} id="${id}"><a class="anchor" href="#${id}">${inner}</a></h${level}>`;
  });

  // `> [!NOTE]` … : a callout, with its name in the reader's language.
  html = html.replace(
    /<blockquote>\s*<p>\[!(NOTE|TIP|WARNING)\]\s*([\s\S]*?)<\/blockquote>/g,
    (_all, key: string, rest: string) => {
      const { kind, label } = CALLOUTS[key];
      return `<aside class="callout callout-${kind}"><p class="callout-label">${label}</p><p>${rest}</aside>`;
    }
  );

  // An image alone in its paragraph is a figure: framed, captioned by its title, opened in full on a click.
  html = html.replace(
    /<p><img src="([^"]+)" alt="([^"]*)"(?: title="([^"]*)")?\s*\/?><\/p>/g,
    (_all, src: string, alt: string, title?: string) =>
      `<figure${/\.phone\.[a-z]+$/.test(src) ? ' class="phone"' : ''}><a href="${src}" target="_blank" rel="noreferrer"><img src="${src}" alt="${alt}"${sizeAttributes(src)} loading="lazy" decoding="async"></a>${
        title ? `<figcaption>${title}</figcaption>` : ''
      }</figure>`
  );

  // A table scrolls inside itself on a phone rather than widening the page.
  html = html.replace(/<table>/g, '<div class="table-scroll"><table>').replace(/<\/table>/g, '</table></div>');

  return { html: frenchSpacingHtml(html), headings, anchors };
}

let cache: Page[] | null = null;

/** Every page of every guide, in reading order. */
export function allPages(): Page[] {
  if (cache) return cache;
  const pages: Page[] = [];
  for (const guide of guides) {
    const dir = join(CONTENT, guide.slug);
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
      const { meta, body } = frontMatter(readFileSync(join(dir, file), 'utf8'));
      const slug = file.replace(/^\d+-/, '').replace(/\.md$/, '');
      if (!meta.title) throw new Error(`content/${guide.slug}/${file} has no title`);
      const { html, headings, anchors } = render(body);
      pages.push({
        guide: guide.slug,
        slug,
        title: frenchSpacing(meta.title),
        summary: frenchSpacing(meta.summary ?? ''),
        html,
        headings,
        anchors,
        text: stripTags(html),
      });
    }
  }
  cache = pages;
  return pages;
}

export function pagesOf(guide: GuideSlug): Page[] {
  return allPages().filter((p) => p.guide === guide);
}

export function pageFor(guide: string, slug: string): Page | undefined {
  return allPages().find((p) => p.guide === guide && p.slug === slug);
}

/** `/back-office/commandes/` */
export function hrefOf(page: Pick<Page, 'guide' | 'slug'>): string {
  return `/${page.guide}/${page.slug}/`;
}
