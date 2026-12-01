import type { Metadata } from 'next';
import SealedBoxesDirectory from '@/components/SealedBoxesDirectory';
import { getAffiliateDisclosureBanner } from '@/lib/affiliate';
import { listSealedProducts } from '@/lib/sealed-store';
import { getSiteUrl, SITE_BRAND_NAME } from '@/lib/site-config';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: `MTG Collector Booster Box Prices & History | ${SITE_BRAND_NAME}`,
  description:
    'Daily market prices, 90-day+ historical charts, and per-pack math for every Magic: The Gathering Collector Booster Box, Single Pack, Sealed Case, and Omega Box — comparing TCGplayer Market vs. eBay Sold.',
  alternates: {
    canonical: `${getSiteUrl()}/boxes`,
  },
  openGraph: {
    title: `MTG Collector Booster Box Prices & History | ${SITE_BRAND_NAME}`,
    description:
      'Compare daily TCGplayer Market vs. eBay Sold (PriceCharting) prices across all Magic: The Gathering Collector Booster Boxes, Packs, and Cases.',
    url: `${getSiteUrl()}/boxes`,
  },
};

export default async function BoxesIndexPage() {
  const products = await listSealedProducts();
  const baseUrl = getSiteUrl();
  const disclosure = getAffiliateDisclosureBanner(['Amazon', 'eBay', 'TCGplayer']);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'MTG Collector Booster Box Price Tracker',
    url: `${baseUrl}/boxes`,
    description:
      'Daily TCGplayer Market and eBay Sold price tracking across Magic: The Gathering Collector Booster Boxes, Single Packs, Cases, and Omega Boxes.',
    numberOfItems: products.length,
  };

  return (
    <div className="flex-1 flex flex-col">
      <aside
        aria-label="Affiliate disclosure"
        className="border-b border-chocobo-gold/15 bg-chocobo-surface/90 px-4 py-2 text-center text-[11px] leading-relaxed text-chocobo-light/70"
      >
        <span className="font-semibold text-chocobo-gold">Affiliate Disclosure:</span> {disclosure}
      </aside>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />

        <header className="space-y-2 border-b border-chocobo-gold/15 pb-6">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-chocobo-gold">
            Sealed Market Index · Daily Dual-Source Ledger
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-bold text-chocobo-gold tracking-wide">
            MTG Collector Booster Box Prices
          </h1>
          <p className="max-w-3xl text-sm text-chocobo-light/75">
            Track daily TCGplayer Market and eBay Sold (PriceCharting) pricing across every Magic:
            The Gathering Collector Booster Box, Single Pack, Sealed Case, Omega Box, and Japanese
            variant — linked directly to our serialized chase trackers.
          </p>
        </header>

        <SealedBoxesDirectory products={products} />
      </main>
    </div>
  );
}
