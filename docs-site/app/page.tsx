import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { GuideIcon } from '@/components/GuideIcon';
import { SiteHeader } from '@/components/SiteHeader';
import { hrefOf, pagesOf } from '@/lib/content';
import { guides } from '@/lib/guides';
import { frenchSpacing } from '@/lib/typography';

/**
 * The way in: three guides, one per kind of reader. Each door shows where the
 * guide starts and the first things people come for, so most readers leave this
 * page on the first click.
 */
export default function HomePage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-[1320px] px-4 pb-24 pt-12 sm:px-6 sm:pt-16">
        <div className="max-w-2xl">
          <h1 className="font-display text-[clamp(2.25rem,5vw,3.5rem)] font-extrabold leading-[1.02] tracking-[-0.025em]">
            Sougouba, pas à pas
          </h1>
          <p className="mt-4 text-[1.0625rem] leading-relaxed text-muted-foreground">
            {frenchSpacing(
              'Trois guides, un par métier. Choisissez le vôtre : chaque page explique une tâche, dans l’ordre où on la fait, avec les écrans tels que vous les verrez.'
            )}
          </p>
        </div>

        <ul className="mt-12 grid grid-cols-1 gap-5 lg:grid-cols-3">
          {guides.map((guide) => {
            const pages = pagesOf(guide.slug);
            return (
              <li key={guide.slug} data-guide={guide.slug} className="flex">
                <article className="flex w-full flex-col overflow-hidden rounded-[22px] border border-border bg-card">
                  <Link href={`/${guide.slug}/`} className="group block bg-accent-soft px-6 pb-6 pt-7">
                    <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent text-background">
                      <GuideIcon guide={guide.slug} size={21} />
                    </span>
                    <p className="mt-5 text-[0.8125rem] font-semibold text-accent-ink">{guide.audience}</p>
                    <h2 className="mt-1 flex items-center gap-2 font-display text-[1.75rem] font-bold leading-tight tracking-[-0.015em]">
                      {guide.name}
                      <ArrowRight size={20} className="text-accent transition-transform group-hover:translate-x-1" aria-hidden />
                    </h2>
                    <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">{guide.summary}</p>
                  </Link>

                  <ol className="flex flex-1 flex-col px-3 py-3">
                    {pages.slice(0, 5).map((page, index) => (
                      <li key={page.slug}>
                        <Link
                          href={hrefOf(page)}
                          className="flex items-baseline gap-3 rounded-xl px-3 py-2 text-[0.9375rem] transition-colors hover:bg-muted"
                        >
                          <span className="w-4 shrink-0 text-right font-display text-[0.8125rem] font-bold tabular-nums text-accent-ink">
                            {index + 1}
                          </span>
                          <span className="font-medium">{page.title}</span>
                        </Link>
                      </li>
                    ))}
                  </ol>
                  {pages.length > 5 && (
                    <Link
                      href={`/${guide.slug}/`}
                      className="border-t border-border px-6 py-3 text-[0.8125rem] font-semibold text-accent-ink hover:bg-muted"
                    >
                      Les {pages.length} pages du guide
                    </Link>
                  )}
                </article>
              </li>
            );
          })}
        </ul>
      </main>
    </>
  );
}
