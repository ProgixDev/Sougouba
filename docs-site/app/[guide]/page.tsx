import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { GuideIcon } from '@/components/GuideIcon';
import { SiteHeader } from '@/components/SiteHeader';
import { hrefOf, pagesOf } from '@/lib/content';
import { guideFor, guides } from '@/lib/guides';

export function generateStaticParams() {
  return guides.map((guide) => ({ guide: guide.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ guide: string }> }): Promise<Metadata> {
  const guide = guideFor((await params).guide);
  return guide ? { title: `Guide ${guide.name}`, description: guide.summary } : {};
}

/** A guide's own front page: who it is for, and its pages in reading order. */
export default async function GuidePage({ params }: { params: Promise<{ guide: string }> }) {
  const guide = guideFor((await params).guide);
  if (!guide) notFound();
  const pages = pagesOf(guide.slug);

  return (
    <div data-guide={guide.slug}>
      <SiteHeader current={guide.slug} />
      <main className="mx-auto max-w-[1320px] px-4 pb-24 sm:px-6">
        <div className="mt-8 rounded-[22px] bg-accent-soft px-6 py-9 sm:px-10 sm:py-12">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-background">
            <GuideIcon guide={guide.slug} size={23} />
          </span>
          <p className="mt-6 text-[0.875rem] font-semibold text-accent-ink">{guide.audience}</p>
          <h1 className="mt-1 font-display text-[clamp(2rem,4.5vw,3rem)] font-extrabold leading-[1.05] tracking-[-0.02em]">
            Guide {guide.name}
          </h1>
          <p className="mt-3 max-w-2xl text-[1.0625rem] leading-relaxed text-muted-foreground">{guide.summary}</p>
          <p className="mt-4 text-[0.875rem] text-muted-foreground">
            Où{'\u00a0'}: <span className="font-semibold text-foreground">{guide.surface}</span>
          </p>
        </div>

        <ol className="mt-8 grid grid-cols-1 gap-x-10 md:grid-cols-2">
          {pages.map((page, index) => (
            <li key={page.slug} className="border-b border-border">
              <Link href={hrefOf(page)} className="group flex gap-4 py-5">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-soft font-display text-[0.875rem] font-bold tabular-nums text-accent-ink">
                  {index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block font-display text-[1.125rem] font-semibold leading-snug group-hover:text-accent-ink">{page.title}</span>
                  {page.summary && <span className="mt-1 block text-[0.9375rem] leading-relaxed text-muted-foreground">{page.summary}</span>}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </main>
    </div>
  );
}
