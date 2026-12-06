import type { Metadata } from 'next';
import Link from 'next/link';
import BoxesWorkspace from '@/components/BoxesWorkspace';
import { getSealedBoxesIndexData } from '@/lib/sealed-store';
import { getSiteUrl, SITE_BRAND_NAME } from '@/lib/site-config';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: 'MTG Booster Box Prices, Spreads & Market Index',
  description:
    'Instant Magic: The Gathering Collector & Play/Set/Draft Booster Box prices (USD), TCGplayer Low floors, eBay Sold spreads, per-pack math, and historical charts.',
  alternates: {
    canonical: `${getSiteUrl()}/boxes`,
  },
  openGraph: {
    title: `MTG Booster Box Prices, Spreads & Market Index | ${SITE_BRAND_NAME}`,
    description:
      'Compare daily TCGplayer Market, TCG Low, and eBay Sold prices across MTG Collector Boxes, Play/Set/Draft Booster Boxes, Gift Bundles, Packs, and Cases.',
    url: `${getSiteUrl()}/boxes`,
    images: [
      {
        url: '/api/og?view=boxes',
        width: 1200,
        height: 630,
        alt: `MTG Booster Box Prices & Market Index | ${SITE_BRAND_NAME}`,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: `MTG Booster Box Prices, Spreads & Market Index | ${SITE_BRAND_NAME}`,
    description:
      'Daily TCGplayer Market, TCG Low buy floors, eBay Sold spreads, and cohort indices across MTG Collector & Booster Boxes.',
    images: ['/api/og?view=boxes'],
  },
};

export default async function BoxesIndexPage() {
  const { products, calendarYears, releaseCohorts, indexSeries } = await getSealedBoxesIndexData();
  const baseUrl = getSiteUrl();

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'MTG Booster Box Price & Market Index Tracker',
    url: `${baseUrl}/boxes`,
    description:
      'Daily TCGplayer Market, TCG Low, and eBay Sold price tracking across Magic: The Gathering Collector Boxes, Play/Set/Draft Booster Boxes, Gift Bundles, Packs, and Cases.',
    numberOfItems: products.length,
  };

  return (
    <div className="flex-1 flex flex-col">
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-5 sm:py-8 space-y-4 sm:space-y-5">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />

        <header className="space-y-2 pb-1">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 font-mono text-[10px] uppercase tracking-widest text-chocobo-muted">
            <span
              className="h-1.5 w-1.5 rounded-full bg-chocobo-gold"
              style={{ boxShadow: '0 0 8px rgba(255,90,31,0.85)' }}
            />
            <span>Sealed Market Telemetry · Dual-Source Ledger</span>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <h1 className="text-2xl sm:text-4xl font-bold text-white tracking-tight">
              MTG Booster Box Prices &amp; Metrics
            </h1>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link
                href="/boxes/deals"
                className="inline-flex items-center justify-center rounded-full neon-pill-ember px-4 py-2 text-xs font-semibold transition-opacity hover:opacity-95"
              >
                Live Deals &amp; Spreads →
              </Link>
              <Link
                href="/boxes/sets"
                className="inline-flex items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.04] px-4 py-2 text-xs font-semibold text-white hover:border-chocobo-gold/55 hover:text-chocobo-gold transition-colors"
              >
                Browse by Set →
              </Link>
              <Link
                href="/boxes/compare"
                className="inline-flex items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.04] px-4 py-2 text-xs font-semibold text-white hover:border-chocobo-gold/55 hover:text-chocobo-gold transition-colors"
              >
                Compare Boxes →
              </Link>
            </div>
          </div>
          <p className="max-w-3xl text-xs sm:text-sm text-chocobo-muted">
            Live USD pricing across Collector-era sealed Magic (Oct 2019 · Throne of Eldraine to
            present): Collector Boxes, Play/Set/Draft Booster Boxes, Gift Bundles, Cases, and Packs
            — featuring TCG Low buy floors, eBay spreads, and zero-login watchlist P&amp;L.
          </p>
        </header>

        <BoxesWorkspace
          products={products}
          calendarYears={calendarYears}
          releaseCohorts={releaseCohorts}
          indexSeries={indexSeries}
        />
      </main>
    </div>
  );
}
