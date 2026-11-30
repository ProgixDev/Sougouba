import Link from 'next/link';
import Image from 'next/image';
import { guides, type GuideSlug } from '@/lib/guides';
import { Search } from './Search';
import { ThemeToggle } from './ThemeToggle';

/**
 * The bar on every page: the way home, the three guides, the search.
 * `current` is the guide being read, lit in its own colour.
 */
export function SiteHeader({ current }: { current?: GuideSlug }) {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-[1320px] items-center gap-4 px-4 sm:px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="Guides Sougouba — accueil">
          <Image src="/logo-mark.png" alt="" width={36} height={32} priority />
          <span className="font-display text-[1.0625rem] font-bold leading-none">
            Sougouba
            {/* Hidden on a phone: the search field needs the room more than the word does. */}
            <span className="ml-1.5 hidden font-sans text-[0.8125rem] font-medium text-muted-foreground sm:inline">Guides</span>
          </span>
        </Link>

        <nav aria-label="Les guides" className="ml-2 hidden items-center gap-1 md:flex">
          {guides.map((guide) => {
            const active = guide.slug === current;
            return (
              <Link
                key={guide.slug}
                href={`/${guide.slug}/`}
                data-guide={guide.slug}
                aria-current={active ? 'page' : undefined}
                className={`rounded-full px-3.5 py-1.5 text-[0.875rem] font-semibold transition-colors ${
                  active ? 'bg-accent-soft text-accent-ink' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {guide.name}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2">
          <Search />
          <ThemeToggle />
        </div>
      </div>

      {/* On a phone the three guides sit on their own line: three words do not fit beside a search field. */}
      <nav aria-label="Les guides" className="flex gap-1 overflow-x-auto border-t border-border px-4 py-2 md:hidden">
        {guides.map((guide) => {
          const active = guide.slug === current;
          return (
            <Link
              key={guide.slug}
              href={`/${guide.slug}/`}
              data-guide={guide.slug}
              aria-current={active ? 'page' : undefined}
              className={`shrink-0 rounded-full px-3 py-1 text-[0.8125rem] font-semibold ${
                active ? 'bg-accent-soft text-accent-ink' : 'text-muted-foreground'
              }`}
            >
              {guide.name}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
