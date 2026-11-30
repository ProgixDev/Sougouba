import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight } from 'lucide-react';
import { SiteHeader } from '@/components/SiteHeader';
import { allPages, hrefOf, pageFor, pagesOf, type Page } from '@/lib/content';
import { guideFor } from '@/lib/guides';

export function generateStaticParams() {
  return allPages().map((page) => ({ guide: page.guide, page: page.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ guide: string; page: string }> }): Promise<Metadata> {
  const { guide, page: slug } = await params;
  const page = pageFor(guide, slug);
  return page ? { title: page.title, description: page.summary } : {};
}

/**
 * One page of a guide: the guide's pages on the left, the text in the middle,
 * this page's sections on the right. On a phone the two lists fold away above
 * the text.
 */
export default async function ArticlePage({ params }: { params: Promise<{ guide: string; page: string }> }) {
  const { guide: guideSlug, page: slug } = await params;
  const guide = guideFor(guideSlug);
  const page = pageFor(guideSlug, slug);
  if (!guide || !page) notFound();

  const pages = pagesOf(guide.slug);
  const index = pages.findIndex((p) => p.slug === page.slug);
  const previous = pages[index - 1];
  const next = pages[index + 1];

  return (
    <div data-guide={guide.slug}>
      <SiteHeader current={guide.slug} />
      <div className="mx-auto grid max-w-[1320px] grid-cols-1 gap-x-12 px-4 pb-24 sm:px-6 lg:grid-cols-[250px_minmax(0,1fr)] xl:grid-cols-[250px_minmax(0,1fr)_210px]">
        {/* The guide's pages */}
        <aside className="lg:sticky lg:top-16 lg:max-h-[calc(100dvh-4rem)] lg:self-start lg:overflow-y-auto lg:py-8">
          <details className="group mt-4 rounded-2xl border border-border bg-card lg:hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[0.875rem] font-semibold [&::-webkit-details-marker]:hidden">
              Les pages du guide
              <ChevronDown size={16} className="transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="border-t border-border px-2 py-2">
              <PageList pages={pages} current={page.slug} />
            </div>
          </details>
          <nav aria-label={`Guide ${guide.name}`} className="hidden lg:block">
            <Link href={`/${guide.slug}/`} className="mb-3 block px-3 text-[0.8125rem] font-semibold text-accent-ink hover:underline">
              Guide {guide.name}
            </Link>
            <PageList pages={pages} current={page.slug} />
          </nav>
        </aside>

        <main className="min-w-0 pt-8 lg:pt-10">
          <nav aria-label="Fil d’Ariane" className="flex flex-wrap items-center gap-1 text-[0.8125rem] text-muted-foreground">
            <Link href="/" className="hover:text-foreground">Guides</Link>
            <ChevronRight size={13} aria-hidden />
            <Link href={`/${guide.slug}/`} className="hover:text-foreground">{guide.name}</Link>
            <ChevronRight size={13} aria-hidden />
            <span className="text-foreground">{page.title}</span>
          </nav>

          <h1 className="mt-4 font-display text-[clamp(1.875rem,4vw,2.5rem)] font-extrabold leading-[1.08] tracking-[-0.02em]">
            {page.title}
          </h1>
          {page.summary && <p className="mt-3 max-w-[46rem] text-[1.0625rem] leading-relaxed text-muted-foreground">{page.summary}</p>}

          <article className="article mt-8 max-w-[46rem]" dangerouslySetInnerHTML={{ __html: page.html }} />

          <nav aria-label="Pages voisines" className="mt-16 grid max-w-[46rem] grid-cols-1 gap-3 border-t border-border pt-6 sm:grid-cols-2">
            {previous ? (
              <Link href={hrefOf(previous)} className="group rounded-2xl border border-border px-4 py-3 hover:border-accent">
                <span className="flex items-center gap-1.5 text-[0.75rem] font-semibold text-muted-foreground">
                  <ArrowLeft size={13} aria-hidden /> Page précédente
                </span>
                <span className="mt-0.5 block font-display text-[1rem] font-semibold group-hover:text-accent-ink">{previous.title}</span>
              </Link>
            ) : (
              <span />
            )}
            {next && (
              <Link href={hrefOf(next)} className="group rounded-2xl border border-border px-4 py-3 text-right hover:border-accent">
                <span className="flex items-center justify-end gap-1.5 text-[0.75rem] font-semibold text-muted-foreground">
                  Page suivante <ArrowRight size={13} aria-hidden />
                </span>
                <span className="mt-0.5 block font-display text-[1rem] font-semibold group-hover:text-accent-ink">{next.title}</span>
              </Link>
            )}
          </nav>
        </main>

        {/* This page's sections */}
        {page.headings.length > 1 && (
          <aside className="hidden xl:sticky xl:top-16 xl:block xl:max-h-[calc(100dvh-4rem)] xl:self-start xl:overflow-y-auto xl:py-10">
            <p className="text-[0.75rem] font-semibold text-muted-foreground">Sur cette page</p>
            <ul className="mt-3 space-y-2 border-l border-border">
              {page.headings.map((heading) => (
                <li key={heading.id}>
                  <a href={`#${heading.id}`} className="-ml-px block border-l border-transparent pl-3 text-[0.8125rem] leading-snug text-muted-foreground hover:border-accent hover:text-foreground">
                    {heading.text}
                  </a>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </div>
  );
}

function PageList({ pages, current }: { pages: Page[]; current: string }) {
  return (
    <ol className="space-y-0.5">
      {pages.map((page, index) => {
        const active = page.slug === current;
        return (
          <li key={page.slug}>
            <Link
              href={hrefOf(page)}
              aria-current={active ? 'page' : undefined}
              className={`flex items-baseline gap-2.5 rounded-xl px-3 py-2 text-[0.875rem] leading-snug transition-colors ${
                active ? 'bg-accent-soft font-semibold text-accent-ink' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <span className="w-4 shrink-0 text-right text-[0.75rem] tabular-nums opacity-70">{index + 1}</span>
              {page.title}
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
