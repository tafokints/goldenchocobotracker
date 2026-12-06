import type { Metadata } from 'next';
import Link from 'next/link';
import HubAdminLink from '@/components/HubAdminLink';
import HubDirectory from '@/components/HubDirectory';
import { listPublishedTrackers } from '@/lib/multi-tracker';
import { formatCentsUsd, SEALED_PRODUCT_TYPE_LABELS } from '@/lib/sealed-pricing';
import { getHubBoxMoversSummary } from '@/lib/sealed-store';
import { getSiteUrl, SITE_BRAND_NAME } from '@/lib/site-config';
import { DEFAULT_TRACKER_SLUG } from '@/lib/tracker-store';

export const revalidate = 300;

const HUB_TITLE = `${SITE_BRAND_NAME} — MTG Booster Box Prices, Deals & Serialized Card Trackers`;
const HUB_DESCRIPTION =
  'Live Magic: The Gathering Collector & Booster Box prices, below-MSRP deals, TCGplayer vs. eBay spreads, 58 expansion set hubs, and community-verified serialized card trackers.';

const FLAGSHIP_SET_LINKS: Array<{ code: string; label: string }> = [
  { code: 'fin', label: 'Final Fantasy (FIN)' },
  { code: 'ltr', label: 'Lord of the Rings (LTR)' },
  { code: 'mh3', label: 'Modern Horizons 3 (MH3)' },
  { code: 'blb', label: 'Bloomburrow (BLB)' },
  { code: 'fdn', label: 'Foundations (FDN)' },
  { code: 'pip', label: 'Fallout (PIP)' },
  { code: 'tdm', label: 'Tarkir: Dragonstorm (TDM)' },
  { code: 'cmm', label: 'Commander Masters (CMM)' },
];

export const metadata: Metadata = {
  title: {
    absolute: HUB_TITLE,
  },
  description: HUB_DESCRIPTION,
  alternates: {
    canonical: '/',
  },
  openGraph: {
    type: 'website',
    url: getSiteUrl(),
    siteName: SITE_BRAND_NAME,
    title: HUB_TITLE,
    description: HUB_DESCRIPTION,
    images: [
      {
        url: '/api/og?view=hub',
        width: 1200,
        height: 630,
        alt: HUB_TITLE,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: HUB_TITLE,
    description: HUB_DESCRIPTION,
    images: ['/api/og?view=hub'],
  },
};

export default async function HubHomePage() {
  const [trackerList, boxPulse] = await Promise.all([
    listPublishedTrackers(),
    getHubBoxMoversSummary(),
  ]);
  const siteUrl = getSiteUrl();

  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${siteUrl}/#website`,
        name: SITE_BRAND_NAME,
        alternateName: [
          'Serialized Card Tracker',
          'Golden Chocobo Tracker',
          'MTG Booster Box Price Tracker',
        ],
        url: siteUrl,
        description: HUB_DESCRIPTION,
        potentialAction: {
          '@type': 'SearchAction',
          target: {
            '@type': 'EntryPoint',
            urlTemplate: `${siteUrl}/boxes?type=all&q={search_term_string}`,
          },
          'query-input': 'required name=search_term_string',
        },
      },
      {
        '@type': 'CollectionPage',
        '@id': `${siteUrl}/#hub`,
        url: siteUrl,
        name: HUB_TITLE,
        description: HUB_DESCRIPTION,
        isPartOf: { '@id': `${siteUrl}/#website` },
        mainEntity: {
          '@type': 'ItemList',
          numberOfItems: trackerList.length,
          itemListElement: trackerList.map((tracker, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name: tracker.name,
            url: `${siteUrl}/${tracker.slug}`,
          })),
        },
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <main className="w-full max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 pt-3 sm:pt-6 pb-8 space-y-5 sm:space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4 border-b border-chocobo-gold/20 pb-3.5 sm:pb-4">
          <div>
            <h1 className="font-display text-xl sm:text-3xl font-bold text-chocobo-gold">
              Serialized Card Trackers &amp; Sealed Market
            </h1>
            <p className="text-xs sm:text-sm text-chocobo-muted mt-1">
              Community-verified pull tracking, official grading census comparisons, and realized
              sale comps across flagship serialized runs.
            </p>
          </div>
          <HubAdminLink />
        </div>

        <section
          aria-label="MTG Booster Box Market Pulse"
          className="rounded-xl border border-chocobo-gold/30 bg-chocobo-surface/90 p-4 sm:p-5 space-y-3.5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-semibold uppercase tracking-widest px-2 py-0.5 rounded bg-chocobo-recessed border border-chocobo-gold/30 text-chocobo-gold">
                  Sealed Market Pulse
                </span>
                <h2 className="font-display text-base sm:text-lg font-bold text-chocobo-gold">
                  MTG Booster Box Prices &amp; Metrics
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-chocobo-muted">
                {boxPulse
                  ? `Track ${boxPulse.totalSkus} MTG sealed SKUs across Collector Boxes, Play/Set/Draft Boxes, Gift Bundles, Packs, and Cases — press "/" anywhere to jump to a box.`
                  : 'Track MTG Collector & Play/Set/Draft Booster Boxes with daily TCGplayer Market, TCG Low, eBay Sold spreads, and per-pack math.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link
                href="/boxes"
                className="inline-flex items-center justify-center rounded-md bg-chocobo-gold px-3.5 py-2 text-xs font-bold text-chocobo-dark hover:bg-chocobo-gold/90 transition-colors whitespace-nowrap"
              >
                Collector Boxes &rarr;
              </Link>
              <Link
                href="/boxes/deals"
                className="inline-flex items-center justify-center rounded-md border border-emerald-400/45 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors whitespace-nowrap"
              >
                Live Deals
              </Link>
              {boxPulse && boxPulse.boosterBoxCount > 0 ? (
                <Link
                  href="/boxes?type=booster"
                  className="inline-flex items-center justify-center rounded-md border border-chocobo-gold/40 bg-chocobo-gold/10 px-3 py-2 text-xs font-semibold text-chocobo-gold hover:bg-chocobo-gold/20 transition-colors whitespace-nowrap"
                >
                  Booster Boxes
                </Link>
              ) : (
                <Link
                  href="/boxes/compare"
                  className="inline-flex items-center justify-center rounded-md border border-chocobo-gold/40 bg-chocobo-gold/10 px-3 py-2 text-xs font-semibold text-chocobo-gold hover:bg-chocobo-gold/20 transition-colors whitespace-nowrap"
                >
                  Compare Boxes
                </Link>
              )}
              <Link
                href="/boxes?view=my-boxes"
                className="inline-flex items-center justify-center rounded-md border border-white/15 bg-chocobo-dark/70 px-3 py-2 text-xs font-medium text-chocobo-light/85 hover:border-chocobo-gold/40 hover:text-chocobo-gold transition-colors whitespace-nowrap"
              >
                ★ My Boxes
              </Link>
            </div>
          </div>

          {boxPulse ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
              <Link
                href="/boxes"
                className="rounded-lg border border-chocobo-gold/15 bg-chocobo-dark/70 p-2.5 hover:border-chocobo-gold/40 transition-colors"
              >
                <div className="text-[10px] uppercase tracking-wider text-chocobo-light/50">
                  Median Collector Box
                </div>
                <div className="mt-0.5 font-display text-base sm:text-lg font-bold text-chocobo-gold tabular-nums">
                  {formatCentsUsd(boxPulse.medianCollectorCents)}
                </div>
                <div className="text-[11px] text-chocobo-light/50 tabular-nums">
                  {boxPulse.collectorBoxCount} English boxes · USD
                </div>
              </Link>

              {boxPulse.boosterBoxCount > 0 ? (
                <Link
                  href="/boxes?type=booster"
                  className="rounded-lg border border-chocobo-gold/15 bg-chocobo-dark/70 p-2.5 hover:border-chocobo-gold/40 transition-colors"
                >
                  <div className="text-[10px] uppercase tracking-wider text-chocobo-light/50">
                    Median Booster Box
                  </div>
                  <div className="mt-0.5 font-display text-base sm:text-lg font-bold text-chocobo-light tabular-nums">
                    {formatCentsUsd(boxPulse.medianBoosterCents)}
                  </div>
                  <div className="text-[11px] text-chocobo-light/50 tabular-nums">
                    {boxPulse.boosterBoxCount} Play/Set/Draft
                  </div>
                </Link>
              ) : (
                <Link
                  href="/boxes?view=index"
                  className="rounded-lg border border-chocobo-gold/15 bg-chocobo-dark/70 p-2.5 hover:border-chocobo-gold/40 transition-colors"
                >
                  <div className="text-[10px] uppercase tracking-wider text-chocobo-light/50">
                    Market Index &amp; Vintages
                  </div>
                  <div className="mt-0.5 font-display text-base sm:text-lg font-bold text-chocobo-light tabular-nums">
                    {boxPulse.totalSkus} SKUs
                  </div>
                  <div className="text-[11px] text-chocobo-light/50 tabular-nums">
                    Base-100 Cohort Index →
                  </div>
                </Link>
              )}

              {boxPulse.topGainer ? (
                <Link
                  href={`/boxes/${boxPulse.topGainer.slug}`}
                  className="rounded-lg border border-chocobo-gold/15 bg-chocobo-dark/70 p-2.5 hover:border-chocobo-gold/40 transition-colors"
                >
                  <div className="text-[10px] uppercase tracking-wider text-chocobo-light/50">
                    Top {boxPulse.moverWindow} Gainer
                  </div>
                  <div className="mt-0.5 truncate text-xs sm:text-sm font-semibold text-chocobo-light">
                    {boxPulse.topGainer.setName}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] tabular-nums">
                    <span className="font-semibold text-emerald-300">
                      +{boxPulse.topGainer.pctChange.toFixed(1)}%
                    </span>
                    <span className="text-chocobo-light/50">·</span>
                    <span className="text-chocobo-gold">
                      {formatCentsUsd(boxPulse.topGainer.primaryPriceCents)}
                    </span>
                  </div>
                </Link>
              ) : null}

              {boxPulse.topDip ? (
                <Link
                  href={`/boxes/${boxPulse.topDip.slug}`}
                  className="rounded-lg border border-chocobo-gold/15 bg-chocobo-dark/70 p-2.5 hover:border-chocobo-gold/40 transition-colors"
                >
                  <div className="text-[10px] uppercase tracking-wider text-chocobo-light/50">
                    Biggest {boxPulse.moverWindow} Dip
                  </div>
                  <div className="mt-0.5 truncate text-xs sm:text-sm font-semibold text-chocobo-light">
                    {boxPulse.topDip.setName}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] tabular-nums">
                    <span className="font-semibold text-rose-300">
                      {boxPulse.topDip.pctChange > 0 ? '+' : ''}
                      {boxPulse.topDip.pctChange.toFixed(1)}%
                    </span>
                    <span className="text-chocobo-light/50">·</span>
                    <span className="text-chocobo-light/70">
                      {SEALED_PRODUCT_TYPE_LABELS[boxPulse.topDip.productType]}
                    </span>
                  </div>
                </Link>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-chocobo-gold/15 text-[11px]">
            <span className="text-chocobo-muted font-medium mr-1">Popular Sets:</span>
            {FLAGSHIP_SET_LINKS.map((s) => (
              <Link
                key={s.code}
                href={`/boxes/sets/${s.code}`}
                className="rounded-full border border-chocobo-gold/25 bg-chocobo-dark/75 px-2.5 py-0.5 text-chocobo-light/85 hover:border-chocobo-gold hover:text-chocobo-gold transition-colors"
              >
                {s.label}
              </Link>
            ))}
            <Link
              href="/boxes/sets"
              className="ml-1 font-semibold text-chocobo-gold hover:underline"
            >
              All Sets →
            </Link>
          </div>
        </section>

        <HubDirectory trackers={trackerList} defaultTrackerSlug={DEFAULT_TRACKER_SLUG} />
      </main>
    </>
  );
}
