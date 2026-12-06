import type { Metadata } from 'next';
import Link from 'next/link';
import BoxComparator from '@/components/BoxComparator';
import { getAffiliateDisclosureShort } from '@/lib/affiliate';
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
  title: 'Compare MTG Sealed Booster Boxes Side by Side',
  description:
    'Compare up to 4 Magic: The Gathering Collector & Play/Set/Draft Booster Boxes side by side with normalized % return, $/pack, TCGplayer Market vs. eBay Sold pricing, and MSRP multiples.',
  alternates: {
    canonical: `${getSiteUrl()}/boxes/compare`,
  },
  openGraph: {
    title: `Compare MTG Sealed Booster Boxes | ${SITE_BRAND_NAME}`,
    description:
      'Side-by-side price history, % return, per-pack cost, ATH drawdown, and MSRP multiple comparison for Magic: The Gathering Collector & Booster Boxes.',
    url: `${getSiteUrl()}/boxes/compare`,
    images: [
      {
        url: '/api/og?view=boxes',
        width: 1200,
        height: 630,
        alt: `Compare MTG Sealed Booster Boxes | ${SITE_BRAND_NAME}`,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: `Compare MTG Sealed Booster Boxes | ${SITE_BRAND_NAME}`,
    description:
      'Side-by-side price history, % return, per-pack cost, and dual-source comps for MTG sealed boxes.',
    images: ['/api/og?view=boxes'],
  },
};

function parseRequestedSlugs(raw: string | string[] | undefined): string[] {
  const joined = Array.isArray(raw) ? raw.join(',') : (raw ?? '');
  if (joined.trim().toLowerCase() === 'none') {
    return [];
  }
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
  const disclosureShort = getAffiliateDisclosureShort(['TCGplayer', 'eBay']);

  return (
    <div className="flex-1 flex flex-col">
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-5 sm:py-8 space-y-5 sm:space-y-6">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-chocobo-muted">
          <Link href="/boxes" className="hover:text-chocobo-gold transition-colors">
            ← Back to Sealed Boxes
          </Link>
          <span>/</span>
          <span className="text-chocobo-gold">Compare</span>
        </nav>

        <header className="space-y-2 border-b border-white/[0.07] pb-4 sm:pb-5">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-widest text-chocobo-gold">
            Side-by-Side Sealed Telemetry
          </p>
          <h1 className="text-2xl sm:text-4xl font-bold text-white tracking-tight">
            Compare MTG Sealed Boxes
          </h1>
          <p className="max-w-3xl text-xs sm:text-sm text-chocobo-muted">
            Compare up to 4 Collector Boxes, Play/Set/Draft Booster Boxes, Gift Bundles, Cases, or
            Packs on normalized % return, raw USD price, or per-pack cost.
          </p>
        </header>

        <BoxComparator
          initialProducts={products}
          initialSeriesBySlug={seriesBySlug}
          allEnBoxes={allEnBoxes}
          disclosureText={disclosureShort}
        />
      </main>
    </div>
  );
}
