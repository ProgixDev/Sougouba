import { allPages, hrefOf } from '@/lib/content';
import { guideFor } from '@/lib/guides';

// Written once, when the site is built: a plain file beside the pages.
export const dynamic = 'force-static';

/** What the search field reads: every page's title, summary, headings and words. */
export function GET() {
  return Response.json(
    allPages().map((page) => ({
      guide: page.guide,
      guideName: guideFor(page.guide)?.name ?? page.guide,
      href: hrefOf(page),
      title: page.title,
      summary: page.summary,
      headings: page.anchors,
      text: page.text,
    }))
  );
}
