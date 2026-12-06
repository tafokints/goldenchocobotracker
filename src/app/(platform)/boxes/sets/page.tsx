import type { Metadata } from 'next';
import Link from 'next/link';
import { formatCentsUsd, getPrintStatus, SEALED_PRODUCT_TYPE_LABELS } from '@/lib/sealed-pricing';
import { listSealedSetsSummary } from '@/lib/sealed-store';
import { getSiteUrl, SITE_BRAND_NAME } from '@/lib/site-config';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: 'MTG Booster Box Prices by Set — Collector vs Play, Set & Draft Boxes',
  description:
    'Compare Magic: The Gathering Collector Booster Box vs. Play, Set, and Draft Booster Box prices across every Collector-era MTG expansion (2019–present).',
  alternates: {
    canonical: `${getSiteUrl()}/boxes/sets`,
  },
  openGraph: {
    title: `MTG Booster Box Prices by Set | ${SITE_BRAND_NAME}`,
    description:
      'Side-by-side Collector Box, Play/Set/Draft Box, Gift Bundle, Case, and Pack prices across every Collector-era Magic expansion.',
    url: `${getSiteUrl()}/boxes/sets`,
    images: [
      {
        url: '/api/og?view=boxes',
        width: 1200,
        height: 630,
        alt: `MTG Booster Box Prices by Set | ${SITE_BRAND_NAME}`,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: `MTG Booster Box Prices by Set | ${SITE_BRAND_NAME}`,
    description:
      'Compare Collector Box vs. Play/Set/Draft Booster Box prices and multiples across all Collector-era MTG sets.',
    images: ['/api/og?view=boxes'],
  },
};

export default async function SealedSetsDirectoryPage() {
  const sets = await listSealedSetsSummary();
  const baseUrl = getSiteUrl();

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name: 'MTG Sealed Booster Box Prices by Set',
        url: `${baseUrl}/boxes/sets`,
        numberOfItems: sets.length,
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Sealed Boxes', item: `${baseUrl}/boxes` },
          { '@type': 'ListItem', position: 2, name: 'Sets', item: `${baseUrl}/boxes/sets` },
        ],
      },
    ],
  };

  return (
    <div className="flex-1 flex flex-col">
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-5 sm:py-8 space-y-6">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />

        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-2 text-xs text-chocobo-light/65"
        >
          <Link
            href="/boxes"
            className="inline-flex min-h-[36px] items-center hover:text-chocobo-gold transition-colors"
          >
            ← All Sealed Boxes
          </Link>
          <span>/</span>
          <span className="text-chocobo-gold font-semibold">All Tracked MTG Sets ({sets.length})</span>
        </nav>

        <header className="space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 font-mono text-[10px] uppercase tracking-widest text-chocobo-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-chocobo-gold" />
            <span>Expansion Sealed Matrix · {sets.length} Sets · USD</span>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <h1 className="text-2xl sm:text-4xl font-bold text-white tracking-tight">
              MTG Sealed Box Prices by Expansion
            </h1>
            <Link
              href="/boxes/deals"
              className="inline-flex items-center justify-center self-start sm:self-auto rounded-full neon-pill-ember px-4 py-2 text-xs font-semibold hover:opacity-95 shrink-0"
            >
              Live Deals &amp; Spreads →
            </Link>
          </div>
          <p className="max-w-3xl text-xs sm:text-sm text-chocobo-muted">
            Select any Collector-era Magic: The Gathering set (Throne of Eldraine · Oct 2019 to
            present) to compare Collector Boxes, Play/Set/Draft Boxes, Gift Bundles, Cases, Single
            Packs, and top chase singles side by side.
          </p>
        </header>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {sets.map((set) => {
            const collectorPrice = set.collectorBox
              ? (set.collectorBox.latestTcgMarketCents ?? set.collectorBox.latestEbayMarketCents)
              : null;
            const boosterPrice = set.boosterBox
              ? (set.boosterBox.latestTcgMarketCents ?? set.boosterBox.latestEbayMarketCents)
              : null;
            const isPreRelease = getPrintStatus(set.releaseDate) === 'pre_release';

            return (
              <Link
                key={set.setCode}
                href={`/boxes/sets/${set.setSlug}`}
                className="neon-bento group rounded-2xl p-4 flex flex-col justify-between gap-3 hover:border-chocobo-gold/45 transition-colors"
              >
                <div className="flex items-start gap-3">
                  <div className="neon-recessed h-16 w-14 shrink-0 overflow-hidden rounded-xl flex items-center justify-center p-1">
                    {set.heroImageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={set.heroImageUrl}
                        alt={set.setName}
                        loading="lazy"
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <span className="font-mono text-xs text-chocobo-gold">{set.setCode}</span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className="rounded border border-chocobo-gold/35 bg-chocobo-gold/10 px-1.5 py-0.5 font-mono font-semibold text-chocobo-gold">
                        {set.setCode}
                      </span>
                      <span className="font-mono text-chocobo-muted">
                        {set.skuCount} {set.skuCount === 1 ? 'SKU' : 'SKUs'}
                      </span>
                      {isPreRelease ? (
                        <span className="rounded border border-sky-400/35 bg-sky-400/15 px-1.5 py-0.5 font-semibold text-sky-200">
                          Pre-Release
                        </span>
                      ) : null}
                      {set.isUniversesBeyond ? (
                        <span className="rounded border border-orange-400/35 bg-orange-500/10 px-1.5 py-0.5 font-semibold text-orange-200">
                          UB
                        </span>
                      ) : null}
                      {set.hasSerializedCards ? (
                        <span className="rounded border border-purple-400/35 bg-purple-500/10 px-1.5 py-0.5 font-semibold text-purple-200">
                          Serialized
                        </span>
                      ) : null}
                    </div>
                    <h2 className="text-base font-bold text-white group-hover:text-chocobo-gold transition-colors line-clamp-1 font-sans">
                      {set.setName}
                    </h2>
                    {set.releaseDate ? (
                      <div className="font-mono text-[11px] text-chocobo-muted">
                        {isPreRelease ? 'Releases' : 'Released'} {set.releaseDate}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="neon-recessed grid grid-cols-3 gap-2 rounded-xl p-2.5 text-xs tabular-nums">
                  <div>
                    <div className="font-mono text-[10px] text-chocobo-muted">Collector</div>
                    <div className="font-bold text-white">{formatCentsUsd(collectorPrice)}</div>
                  </div>
                  <div>
                    <div className="font-mono text-[10px] text-chocobo-muted">
                      {set.boosterBox
                        ? SEALED_PRODUCT_TYPE_LABELS[set.boosterBox.productType]
                        : 'Booster'}
                    </div>
                    <div className="font-bold text-white/90">{formatCentsUsd(boosterPrice)}</div>
                  </div>
                  <div>
                    <div className="font-mono text-[10px] text-chocobo-muted">Coll / Booster</div>
                    <div className="font-semibold text-chocobo-gold">
                      {set.collectorToBoosterRatio !== null
                        ? `${set.collectorToBoosterRatio.toFixed(1)}×`
                        : '—'}
                    </div>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </main>
    </div>
  );
}
