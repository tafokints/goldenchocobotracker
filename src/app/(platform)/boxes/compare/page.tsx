import type { Metadata } from 'next';
import Link from 'next/link';
import BoxComparator from '@/components/BoxComparator';
import { getSealedProductsForComparison } from '@/lib/sealed-store';
import { getSiteUrl, SITE_BRAND_NAME } from '@/lib/site-config';

export const revalidate = 3600;

const DEFAULT_COMPARE_SLUGS = [
  'final-fantasy-collector-booster-box',
  'the-lord-of-the-rings-tales-of-middle-earth-special-edition-collector-booster-box',
  'fallout-collector-booster-box',
];

interface ComparePageProps {
  searchParams: Promise<{ boxes?: string | string[] }>;
}

export const metadata: Metadata = {
  title: 'Compare MTG Collector Booster Boxes Side by Side',
  description:
    'Compare up to 4 Magic: The Gathering Collector Booster Boxes side by side with normalized % return charts, TCGplayer Market vs. eBay Sold pricing, ATH drawdown, and MSRP multiples.',
  alternates: {
    canonical: `${getSiteUrl()}/boxes/compare`,
  },
  openGraph: {
    title: `Compare MTG Collector Booster Boxes | ${SITE_BRAND_NAME}`,
    description:
      'Side-by-side price history, % return charts, ATH drawdown, and MSRP multiple comparison for Magic: The Gathering Collector Booster Boxes.',
    url: `${getSiteUrl()}/boxes/compare`,
  },
};

function parseRequestedSlugs(raw: string | string[] | undefined): string[] {
  const joined = Array.isArray(raw) ? raw.join(',') : (raw ?? '');
  const parsed = joined
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const unique = Array.from(new Set(parsed)).slice(0, 4);
  return unique.length > 0 ? unique : DEFAULT_COMPARE_SLUGS;
}

export default async function CompareBoxesPage({ searchParams }: ComparePageProps) {
  const params = await searchParams;
  const slugs = parseRequestedSlugs(params.boxes);
  const { products, seriesBySlug, allEnBoxes } = await getSealedProductsForComparison(slugs);

  return (
    <div className="flex-1 flex flex-col">
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-5 sm:py-10 space-y-5 sm:space-y-6">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-chocobo-light/60">
          <Link href="/boxes" className="hover:text-chocobo-gold transition-colors">
            ← Back to Collector Boxes
          </Link>
          <span>/</span>
          <span className="text-chocobo-gold">Compare</span>
        </nav>

        <header className="space-y-2 border-b border-chocobo-gold/15 pb-4 sm:pb-6">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-chocobo-gold">
            Side-by-Side Sealed Analysis
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-chocobo-gold tracking-wide">
            Compare Collector Booster Boxes
          </h1>
          <p className="max-w-3xl text-sm text-chocobo-light/75">
            Compare up to 4 English Collector Booster Boxes on normalized % return or raw USD price,
            all-time high drawdown, MSRP multiple, print status, and live dual-source pricing.
          </p>
        </header>

        <BoxComparator
          initialProducts={products}
          initialSeriesBySlug={seriesBySlug}
          allEnBoxes={allEnBoxes}
        />
      </main>
    </div>
  );
}
