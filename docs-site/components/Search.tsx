'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Search as SearchIcon } from 'lucide-react';

interface Entry {
  guide: string;
  guideName: string;
  href: string;
  title: string;
  summary: string;
  headings: { id: string; text: string }[];
  text: string;
}

interface Hit {
  href: string;
  title: string;
  guideName: string;
  guide: string;
  /** The section the words were found in, or the page's summary. */
  where: string;
  score: number;
  /** The words typed, together and in order, are on the page. */
  phrase: boolean;
}

/** "Épices" and "epices" are the same word to someone typing. */
function fold(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ');
}

/** Words that say nothing about what is looked for: "mot de passe" is about "mot" and "passe". */
const SMALL_WORDS = new Set(
  'a au aux avec ce ces d de des du en et l la le les ma mes mon ou par pour sa se ses son sur un une votre vos'.split(' ')
);

/** `word` at the start of a word of `text`: "rembours" finds "remboursement", "pas" does not find "repas". */
function hasWord(text: string, word: string): boolean {
  return new RegExp(`(^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(text);
}

function search(entries: Entry[], query: string): Hit[] {
  const phrase = fold(query).replace(/\s+/g, ' ').trim();
  const all = phrase.split(' ').filter((w) => w.length > 1);
  const words = all.filter((w) => !SMALL_WORDS.has(w));
  const terms = words.length ? words : all;
  if (terms.length === 0) return [];
  const hits: Hit[] = [];
  for (const e of entries) {
    const title = fold(e.title);
    const body = fold(e.text);
    if (!terms.every((w) => hasWord(title, w) || hasWord(body, w))) continue;
    // The exact phrase outweighs its words; a word in the title outweighs one in a section name, then in the text.
    let score = 0;
    if (title.includes(phrase)) score += 20;
    if (body.includes(phrase)) score += 6;
    for (const w of terms) score += (hasWord(title, w) ? 8 : 0) + (hasWord(body, w) ? 1 : 0);
    let best: { id: string; text: string } | null = null;
    let bestScore = 0;
    for (const h of e.headings) {
      const name = fold(h.text);
      const s = (name.includes(phrase) ? 12 : 0) + terms.filter((w) => hasWord(name, w)).length * 4;
      if (s > bestScore) [best, bestScore] = [h, s];
    }
    score += bestScore;
    hits.push({
      href: best ? `${e.href}#${best.id}` : e.href,
      title: e.title,
      guideName: e.guideName,
      guide: e.guide,
      where: best ? best.text : e.summary,
      score,
      phrase: title.includes(phrase) || body.includes(phrase),
    });
  }
  // When some pages hold the very phrase, the ones that only hold its words scattered are noise.
  const exact = hits.filter((h) => h.phrase);
  return (exact.length ? exact : hits).sort((a, b) => b.score - a.score).slice(0, 8);
}

/**
 * Search across the three guides. The index is one small file, fetched the
 * first time the field is used and searched on this computer: there is no
 * server behind the site to ask.
 */
export function Search() {
  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  function load() {
    if (entries) return;
    fetch('/search-index.json')
      .then((r) => r.json())
      .then(setEntries)
      .catch(() => setEntries([]));
  }

  const hits = useMemo(() => (entries ? search(entries, query) : []), [entries, query]);
  useEffect(() => setActive(0), [query]);

  // "/" jumps to the field, as it does on most documentation sites; a click elsewhere closes the list.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName ?? '');
      if (e.key === '/' && !typing) {
        e.preventDefault();
        input.current?.focus();
      }
    }
    function onDown(e: MouseEvent) {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    }
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, []);

  const showList = open && query.trim().length > 1;

  return (
    <div ref={box} className="relative w-full max-w-xs">
      <label className="flex h-10 items-center gap-2 rounded-full border border-border bg-card px-3.5 text-muted-foreground focus-within:border-accent">
        <SearchIcon size={15} className="shrink-0" aria-hidden />
        <input
          ref={input}
          type="search"
          value={query}
          placeholder="Rechercher dans les guides"
          aria-label="Rechercher dans les guides"
          role="combobox"
          aria-expanded={showList}
          aria-controls="search-results"
          autoComplete="off"
          onFocus={() => {
            load();
            setOpen(true);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
              input.current?.blur();
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((i) => Math.min(i + 1, hits.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, 0));
            } else if (e.key === 'Enter' && hits[active]) {
              window.location.href = hits[active].href;
            }
          }}
          className="h-full w-full min-w-0 bg-transparent text-[0.875rem] text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
        />
        <kbd className="hidden rounded-md border border-border px-1.5 text-[0.6875rem] font-semibold sm:block">/</kbd>
      </label>

      {showList && (
        <div
          id="search-results"
          role="listbox"
          className="absolute right-0 top-12 z-50 w-[min(26rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-card shadow-floating"
        >
          {entries === null ? (
            <p className="px-4 py-3 text-[0.875rem] text-muted-foreground">Recherche…</p>
          ) : hits.length === 0 ? (
            <p className="px-4 py-3 text-[0.875rem] text-muted-foreground">Rien trouvé pour « {query.trim()} ». Essayez un autre mot.</p>
          ) : (
            <ul>
              {hits.map((hit, i) => (
                <li key={hit.href} role="option" aria-selected={i === active} data-guide={hit.guide}>
                  <Link
                    href={hit.href}
                    onClick={() => setOpen(false)}
                    onMouseEnter={() => setActive(i)}
                    className={`block border-b border-border px-4 py-2.5 last:border-0 ${i === active ? 'bg-accent-soft' : ''}`}
                  >
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="truncate text-[0.875rem] font-semibold">{hit.title}</span>
                      <span className="shrink-0 text-[0.6875rem] font-semibold text-accent-ink">{hit.guideName}</span>
                    </span>
                    <span className="line-clamp-1 text-[0.8125rem] text-muted-foreground">{hit.where}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
