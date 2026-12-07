import type { Metadata } from 'next';
import Link from 'next/link';
import BoxWatchStarButton from '@/components/BoxWatchStarButton';
import PriceAlertSignupButton from '@/components/PriceAlertSignupModal';
import ShareMarketCiteButton from '@/components/ShareMarketCiteButton';
import TrackedAffiliateLink from '@/components/TrackedAffiliateLink';
import {
  buildEbayAffiliateSearchUrl,
  getAffiliateDisclosureShort,
} from '@/lib/affiliate';
import {
  buildAmazonSealedSearchUrl,
  buildTcgplayerAffiliateProductUrl,
  buildTcgplayerAffiliateSearchUrl,
  computeSealedDealSignals,
  formatCentsUsd,
  formatDealsDigestMarkdown,
  SEALED_LANGUAGE_LABELS,
  SEALED_PRODUCT_TYPE_LABELS,
} from '@/lib/sealed-pricing';
import { getSealedBoxesIndexData, type SealedProductRecord } from '@/lib/sealed-store';
import { getSiteUrl, SITE_BRAND_NAME } from '@/lib/site-config';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: 'MTG Booster Box Deals, Under-MSRP Buys & Live Arbitrage Radar',
  description:
    'Daily Magic: The Gathering Collector & Play/Set/Draft Booster Box deals: boxes trading below launch MSRP, TCGplayer Low floor undercuts, TCG-vs-eBay spreads, and sealed case bulk discounts.',
  alternates: {
    canonical: `${getSiteUrl()}/boxes/deals`,
  },
  openGraph: {
    title: `MTG Booster Box Deals, Under-MSRP Buys & Arbitrage Radar | ${SITE_BRAND_NAME}`,
    description:
      'Find MTG Collector Boxes, Play/Set/Draft Boxes, Gift Bundles, and Sealed Cases trading below MSRP, below TCG Market, or across TCGplayer vs. eBay spreads.',
    url: `${getSiteUrl()}/boxes/deals`,
    images: [
      {
        url: '/api/og?view=boxes&mode=deals',
        width: 1200,
        height: 630,
        alt: `MTG Sealed Box Deals & Arbitrage Radar | ${SITE_BRAND_NAME}`,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: `MTG Booster Box Deals & Live Arbitrage Radar | ${SITE_BRAND_NAME}`,
    description:
      'Live below-MSRP boxes, TCG Low floor steals, TCG-vs-eBay ≥5% spreads, and sealed case bulk discounts.',
    images: ['/api/og?view=boxes&mode=deals'],
  },
};

function buildBuyUrls(product: SealedProductRecord, placement: string) {
  const ebayQuerySuffix =
    product.productType === 'collector_box' ||
    product.productType === 'play_box' ||
    product.productType === 'set_box' ||
    product.productType === 'draft_box'
      ? ' -empty -case -pack'
      : product.productType === 'gift_bundle'
        ? ' -empty -case'
        : '';
  const tcgUrl = product.tcgplayerProductId
    ? buildTcgplayerAffiliateProductUrl(product.tcgplayerProductId, { subId1: placement })
    : buildTcgplayerAffiliateSearchUrl(product.name, { subId1: placement });
  const ebayUrl = buildEbayAffiliateSearchUrl(`MTG ${product.name}${ebayQuerySuffix}`, {
    customId: `${placement}-${product.slug}`.slice(0, 62),
  });
  const amazonUrl = buildAmazonSealedSearchUrl(product.name);
  return { tcgUrl, ebayUrl, amazonUrl };
}

export default async function BoxDealsRadarPage() {
  const { products } = await getSealedBoxesIndexData();
  const signals = computeSealedDealSignals(products);
  const baseUrl = getSiteUrl();
  const canonicalUrl = `${baseUrl}/boxes/deals`;
  const disclosureShort = getAffiliateDisclosureShort(['Amazon', 'eBay', 'TCGplayer']);

  const latestSyncIso = (() => {
    let best = '';
    for (const p of products) {
      if (p.lastSyncedAt && p.lastSyncedAt.slice(0, 10) > best) {
        best = p.lastSyncedAt.slice(0, 10);
      }
    }
    return best || new Date().toISOString().slice(0, 10);
  })();

  const redditDigestMarkdown = formatDealsDigestMarkdown({
    msrpDeals: signals.underOrNearMsrp,
    arbitrage: signals.venueArbitrage,
    canonicalUrl,
    dateIso: latestSyncIso,
  });

  const featuredJsonLdItems = [
    ...signals.underOrNearMsrp.slice(0, 8).map((d) => ({
      product: d.product,
      priceCents: d.buyCents,
    })),
    ...signals.tcgLowUndercuts.slice(0, 6).map((u) => ({
      product: u.product,
      priceCents: u.tcgLowCents,
    })),
  ];

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name: 'MTG Sealed Booster Box Deals & Arbitrage Radar',
        url: canonicalUrl,
        description:
          'Daily Magic: The Gathering sealed booster box deals below MSRP, TCGplayer Low floor steals, cross-venue TCG-vs-eBay spreads, and sealed case bulk discounts.',
      },
      {
        '@type': 'ItemList',
        name: 'Top Live MTG Booster Box Deals',
        numberOfItems: featuredJsonLdItems.length,
        itemListElement: featuredJsonLdItems.map((entry, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          url: `${baseUrl}/boxes/${entry.product.slug}`,
          name: entry.product.name,
        })),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Sealed Boxes', item: `${baseUrl}/boxes` },
          { '@type': 'ListItem', position: 2, name: 'Deals & Arbitrage Radar', item: canonicalUrl },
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

        {/* Breadcrumb */}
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
          <span className="text-chocobo-gold font-semibold">Live Deals &amp; Arbitrage Radar</span>
        </nav>

        {/* Hero Telemetry Deck */}
        <header className="neon-dusk-card rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/35 px-2.5 py-1 font-mono text-[10px] uppercase tracking-widest text-chocobo-muted">
              <span
                className="h-1.5 w-1.5 rounded-full bg-emerald-400"
                style={{ boxShadow: '0 0 8px rgba(16,185,129,0.85)' }}
              />
              <span>Daily Deal &amp; Spread Scanner · USD · Synced {latestSyncIso}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <PriceAlertSignupButton
                mode="deals_digest"
                placement="deals-hero"
                buttonLabel="Get Deal Alerts (Email / Discord)"
                buttonClassName="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-emerald-400/45 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors cursor-pointer"
              />
              <ShareMarketCiteButton
                markdownText={redditDigestMarkdown}
                shareUrl={canonicalUrl}
                placement="deals-hero"
                label="Copy r/mtgfinance Deal Table"
              />
            </div>
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl sm:text-4xl font-bold text-white tracking-tight">
              MTG Booster Box Deals &amp; Live Arbitrage Radar
            </h1>
            <p className="max-w-3xl text-xs sm:text-sm text-chocobo-muted leading-relaxed">
              Algorithmic daily scan across {products.length} Collector-era Magic SKUs — surfacing
              boxes trading below launch MSRP, cheap TCGplayer Low asks undercutting Market, ≥5%
              TCG-vs-eBay spreads, post-release pullbacks, and discounted sealed cases.
            </p>
          </div>

          {/* Summary Stat Capsules + Anchor Jump Links */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-1">
            <a
              href="#msrp"
              className="neon-recessed rounded-xl p-3 hover:border-emerald-400/40 transition-colors"
            >
              <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                Below / Near MSRP
              </div>
              <div className="mt-1 text-xl font-bold text-emerald-300 tabular-nums">
                {signals.underOrNearMsrp.length}
              </div>
              <div className="font-mono text-[11px] text-chocobo-muted">≤ +5% vs launch MSRP</div>
            </a>

            <a
              href="#tcg-low"
              className="neon-recessed rounded-xl p-3 hover:border-sky-400/40 transition-colors"
            >
              <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                TCG Low Steals
              </div>
              <div className="mt-1 text-xl font-bold text-sky-300 tabular-nums">
                {signals.tcgLowUndercuts.length}
              </div>
              <div className="font-mono text-[11px] text-chocobo-muted">≥7% &amp; $10+ under Mkt</div>
            </a>

            <a
              href="#arbitrage"
              className="neon-recessed rounded-xl p-3 hover:border-chocobo-gold/45 transition-colors"
            >
              <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                Venue Spreads
              </div>
              <div className="mt-1 text-xl font-bold text-chocobo-gold tabular-nums">
                {signals.venueArbitrage.length}
              </div>
              <div className="font-mono text-[11px] text-chocobo-muted">TCG vs eBay ≥5%</div>
            </a>

            <a
              href="#dips"
              className="neon-recessed rounded-xl p-3 hover:border-rose-400/40 transition-colors"
            >
              <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                Post-Release Dips
              </div>
              <div className="mt-1 text-xl font-bold text-rose-300 tabular-nums">
                {signals.postReleaseDips.length}
              </div>
              <div className="font-mono text-[11px] text-chocobo-muted">30D / 90D / Off-ATH</div>
            </a>

            <a
              href="#cases"
              className="neon-recessed rounded-xl p-3 col-span-2 sm:col-span-1 hover:border-purple-400/40 transition-colors"
            >
              <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                Case Discounts
              </div>
              <div className="mt-1 text-xl font-bold text-purple-200 tabular-nums">
                {signals.caseBulkDiscounts.length}
              </div>
              <div className="font-mono text-[11px] text-chocobo-muted">Bulk vs 6 loose boxes</div>
            </a>
          </div>
        </header>

        {/* Proximate FTC / Amazon / EPN / Impact Disclosure */}
        <aside
          aria-label="Affiliate disclosure"
          className="neon-recessed rounded-xl px-4 py-2.5 text-[11px] leading-relaxed text-chocobo-muted"
        >
          {disclosureShort} Live listings can sell through intraday; verify shipping, tax, and
          seller feedback on checkout.
        </aside>

        {/* 1. BELOW / NEAR LAUNCH MSRP */}
        <section id="msrp" className="neon-bento rounded-2xl p-5 sm:p-6 space-y-4 scroll-mt-20">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-white">
                1. Boxes Below &amp; Near Launch MSRP
              </h2>
              <p className="text-xs text-chocobo-muted">
                Released English Collector Boxes, Play/Set/Draft Boxes, and Gift Bundles currently
                available below or within 5% of Wizards of the Coast launch MSRP.
              </p>
            </div>
            <span className="font-mono text-xs text-emerald-300 tabular-nums">
              {signals.underOrNearMsrp.length} active deals
            </span>
          </div>

          {signals.underOrNearMsrp.length === 0 ? (
            <p className="text-sm text-chocobo-muted">
              No tracked boxes are currently trading below +5% of launch MSRP.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {signals.underOrNearMsrp.slice(0, 18).map((deal) => {
                const { product } = deal;
                const { tcgUrl, ebayUrl, amazonUrl } = buildBuyUrls(product, 'deals-msrp');
                const belowMsrp = deal.vsMsrpPct <= 0;

                return (
                  <article
                    key={product.id}
                    className="neon-recessed rounded-xl p-4 flex flex-col justify-between gap-3 hover:border-white/20 transition-colors"
                  >
                    <div className="flex items-start gap-3">
                      <Link
                        href={`/boxes/${product.slug}`}
                        className="h-16 w-14 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#07080A] flex items-center justify-center p-1"
                      >
                        {product.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={product.imageUrl}
                            alt={product.name}
                            loading="lazy"
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <span className="font-mono text-[10px] text-chocobo-gold">
                            {product.setCode}
                          </span>
                        )}
                      </Link>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                          <Link
                            href={`/boxes/sets/${product.setCode.toLowerCase()}`}
                            className="rounded border border-chocobo-gold/35 bg-chocobo-gold/10 px-1.5 py-0.5 font-mono font-semibold text-chocobo-gold hover:bg-chocobo-gold/20"
                          >
                            {product.setCode}
                          </Link>
                          <span className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-chocobo-muted">
                            {SEALED_PRODUCT_TYPE_LABELS[product.productType]} ({product.packsPerUnit}p)
                          </span>
                          {product.isUniversesBeyond ? (
                            <span className="rounded border border-orange-400/35 bg-orange-500/10 px-1.5 py-0.5 font-semibold text-orange-200">
                              UB
                            </span>
                          ) : null}
                          <span
                            className={`rounded border px-1.5 py-0.5 font-mono font-semibold tabular-nums ${
                              belowMsrp
                                ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                                : 'border-sky-400/35 bg-sky-500/10 text-sky-200'
                            }`}
                          >
                            {deal.vsMsrpPct > 0 ? '+' : ''}
                            {deal.vsMsrpPct.toFixed(1)}% vs MSRP
                          </span>
                        </div>

                        <Link
                          href={`/boxes/${product.slug}`}
                          className="block text-sm font-semibold text-white hover:text-chocobo-gold transition-colors line-clamp-2"
                        >
                          {product.name}
                        </Link>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg border border-white/[0.06] bg-black/30 p-2.5 text-xs tabular-nums">
                      <div>
                        <div className="font-mono text-[10px] text-chocobo-muted">
                          {deal.buyVenue === 'tcg_low'
                            ? 'TCG Low'
                            : deal.buyVenue === 'tcg_market'
                              ? 'TCG Mkt'
                              : 'eBay Avg'}
                        </div>
                        <div className="font-bold text-emerald-300">
                          {formatCentsUsd(deal.buyCents)}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-[10px] text-chocobo-muted">Launch MSRP</div>
                        <div className="font-semibold text-white/85">
                          {formatCentsUsd(deal.msrpCents)}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-[10px] text-chocobo-muted">$/Pack</div>
                        <div className="font-semibold text-white">
                          {formatCentsUsd(deal.pricePerPackCents)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {deal.buyVenue === 'ebay' ? (
                          <>
                            <TrackedAffiliateLink
                              href={ebayUrl}
                              merchant="ebay"
                              placement="deals-msrp"
                              slug={product.slug}
                              setCode={product.setCode}
                              productType={product.productType}
                              priceCents={product.latestEbayMarketCents}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-full neon-pill-ember px-3 py-1 text-xs font-semibold tabular-nums hover:opacity-95"
                            >
                              <span>eBay {formatCentsUsd(deal.buyCents)}</span>
                              <span aria-hidden="true">↗</span>
                            </TrackedAffiliateLink>
                            <TrackedAffiliateLink
                              href={tcgUrl}
                              merchant="tcgplayer"
                              placement="deals-msrp"
                              slug={product.slug}
                              setCode={product.setCode}
                              productType={product.productType}
                              priceCents={product.latestTcgLowCents ?? product.latestTcgMarketCents}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-chocobo-gold/35 bg-chocobo-gold/10 px-2.5 py-1 text-xs font-semibold text-chocobo-gold hover:bg-chocobo-gold/20"
                            >
                              <span>TCG</span>
                              <span aria-hidden="true">↗</span>
                            </TrackedAffiliateLink>
                          </>
                        ) : (
                          <>
                            <TrackedAffiliateLink
                              href={tcgUrl}
                              merchant="tcgplayer"
                              placement="deals-msrp"
                              slug={product.slug}
                              setCode={product.setCode}
                              productType={product.productType}
                              priceCents={product.latestTcgLowCents ?? product.latestTcgMarketCents}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-full neon-pill-ember px-3 py-1 text-xs font-semibold tabular-nums hover:opacity-95"
                            >
                              <span>
                                TCG{' '}
                                {formatCentsUsd(
                                  product.latestTcgLowCents ?? product.latestTcgMarketCents
                                )}
                              </span>
                              <span aria-hidden="true">↗</span>
                            </TrackedAffiliateLink>
                            <TrackedAffiliateLink
                              href={ebayUrl}
                              merchant="ebay"
                              placement="deals-msrp"
                              slug={product.slug}
                              setCode={product.setCode}
                              productType={product.productType}
                              priceCents={product.latestEbayMarketCents}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
                            >
                              <span>eBay</span>
                              <span aria-hidden="true">↗</span>
                            </TrackedAffiliateLink>
                          </>
                        )}
                        <TrackedAffiliateLink
                          href={amazonUrl}
                          merchant="amazon"
                          placement="deals-msrp"
                          slug={product.slug}
                          setCode={product.setCode}
                          productType={product.productType}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.04] px-2.5 py-1 text-xs font-semibold text-white/85 hover:border-white/25"
                        >
                          <span>Amazon</span>
                          <span aria-hidden="true">↗</span>
                        </TrackedAffiliateLink>
                      </div>

                      <BoxWatchStarButton slug={product.slug} productName={product.name} compact />
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* 2. TCG LOW FLOOR UNDERCUTS */}
        {signals.tcgLowUndercuts.length > 0 ? (
          <section id="tcg-low" className="neon-bento rounded-2xl p-5 sm:p-6 space-y-4 scroll-mt-20">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold text-white">
                  2. Live TCGplayer Low Floor Steals
                </h2>
                <p className="text-xs text-chocobo-muted">
                  Boxes where the lowest active TCGplayer listing sits at least 7% (and $10+)
                  below trailing TCGplayer Market clears.
                </p>
              </div>
              <span className="font-mono text-xs text-sky-300 tabular-nums">
                {signals.tcgLowUndercuts.length} live undercuts
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {signals.tcgLowUndercuts.slice(0, 12).map((item) => {
                const { product } = item;
                const { tcgUrl, ebayUrl } = buildBuyUrls(product, 'deals-tcglow');

                return (
                  <article
                    key={product.id}
                    className="neon-recessed rounded-xl p-4 flex flex-col justify-between gap-3 hover:border-white/20 transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                        <div className="flex items-center gap-1.5">
                          <Link
                            href={`/boxes/sets/${product.setCode.toLowerCase()}`}
                            className="rounded border border-chocobo-gold/35 bg-chocobo-gold/10 px-1.5 py-0.5 font-mono font-semibold text-chocobo-gold hover:bg-chocobo-gold/20"
                          >
                            {product.setCode}
                          </Link>
                          <span className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-chocobo-muted">
                            {SEALED_PRODUCT_TYPE_LABELS[product.productType]} ({product.packsPerUnit}p)
                          </span>
                          {product.isUniversesBeyond ? (
                            <span className="rounded border border-orange-400/35 bg-orange-500/10 px-1.5 py-0.5 font-semibold text-orange-200">
                              UB
                            </span>
                          ) : null}
                        </div>
                        <span className="rounded border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 font-mono font-semibold text-sky-200 tabular-nums">
                          -{item.discountPct.toFixed(1)}% ({formatCentsUsd(item.savingsCents)} off Mkt)
                        </span>
                      </div>
                      <Link
                        href={`/boxes/${product.slug}`}
                        className="block text-sm font-semibold text-white hover:text-chocobo-gold transition-colors line-clamp-2"
                      >
                        {product.name}
                      </Link>
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-lg border border-white/[0.06] bg-black/30 p-2.5 text-xs tabular-nums">
                      <div>
                        <div className="font-mono text-[10px] text-chocobo-muted">Live TCG Low</div>
                        <div className="text-base font-bold text-sky-300">
                          {formatCentsUsd(item.tcgLowCents)}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-[10px] text-chocobo-muted">TCG Market</div>
                        <div className="text-base font-semibold text-white/85">
                          {formatCentsUsd(item.tcgMarketCents)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <TrackedAffiliateLink
                          href={tcgUrl}
                          merchant="tcgplayer"
                          placement="deals-tcglow"
                          slug={product.slug}
                          setCode={product.setCode}
                          productType={product.productType}
                          priceCents={item.tcgLowCents}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-full neon-pill-ember px-3 py-1 text-xs font-semibold tabular-nums hover:opacity-95"
                        >
                          <span>Grab TCG Low {formatCentsUsd(item.tcgLowCents)}</span>
                          <span aria-hidden="true">↗</span>
                        </TrackedAffiliateLink>
                        <TrackedAffiliateLink
                          href={ebayUrl}
                          merchant="ebay"
                          placement="deals-tcglow"
                          slug={product.slug}
                          setCode={product.setCode}
                          productType={product.productType}
                          priceCents={product.latestEbayMarketCents}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
                        >
                          <span>eBay</span>
                          <span aria-hidden="true">↗</span>
                        </TrackedAffiliateLink>
                      </div>
                      <BoxWatchStarButton slug={product.slug} productName={product.name} compact />
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* 3. CROSS-VENUE ARBITRAGE (TCGPLAYER VS EBAY SOLD >=5%) */}
        <section id="arbitrage" className="neon-bento rounded-2xl p-5 sm:p-6 space-y-4 scroll-mt-20">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-white">
                3. Cross-Venue Arbitrage (TCGplayer vs. eBay Sold ≥5%)
              </h2>
              <p className="text-xs text-chocobo-muted">
                Verified dual-source price dislocations where one marketplace clears meaningfully
                lower than the other.
              </p>
            </div>
            <Link
              href="/boxes?type=all&tag=spread&sort=spread_desc"
              className="font-mono text-xs text-chocobo-gold hover:underline"
            >
              Filter in Directory →
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {signals.venueArbitrage.slice(0, 15).map((arb) => {
              const { product, spread } = arb;
              const { tcgUrl, ebayUrl } = buildBuyUrls(product, 'deals-spread');
              const tcgCheaper = spread.cheaperVenue === 'tcg';

              return (
                <article
                  key={product.id}
                  className="neon-recessed rounded-xl p-4 flex flex-col justify-between gap-3 hover:border-white/20 transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                      <div className="flex items-center gap-1.5">
                        <Link
                          href={`/boxes/sets/${product.setCode.toLowerCase()}`}
                          className="rounded border border-chocobo-gold/35 bg-chocobo-gold/10 px-1.5 py-0.5 font-mono font-semibold text-chocobo-gold hover:bg-chocobo-gold/20"
                        >
                          {product.setCode}
                        </Link>
                        <span className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-chocobo-muted">
                          {SEALED_PRODUCT_TYPE_LABELS[product.productType]}
                        </span>
                        {product.language !== 'en' ? (
                          <span className="rounded bg-white/10 px-1.5 py-0.5 text-white/85">
                            {SEALED_LANGUAGE_LABELS[product.language]}
                          </span>
                        ) : null}
                      </div>
                      <span
                        className={`rounded border px-2 py-0.5 font-mono font-semibold tabular-nums ${
                          tcgCheaper
                            ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                            : 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                        }`}
                      >
                        {tcgCheaper ? 'TCG' : 'eBay'} -{spread.discountPct.toFixed(1)}% (
                        {formatCentsUsd(spread.absCents)})
                      </span>
                    </div>
                    <Link
                      href={`/boxes/${product.slug}`}
                      className="block text-sm font-semibold text-white hover:text-chocobo-gold transition-colors line-clamp-2"
                    >
                      {product.name}
                    </Link>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-lg border border-white/[0.06] bg-black/30 p-2.5 text-xs tabular-nums">
                    <div>
                      <div className="font-mono text-[10px] text-chocobo-muted">TCG Market</div>
                      <div
                        className={`text-base font-bold ${
                          tcgCheaper ? 'text-emerald-300' : 'text-white/85'
                        }`}
                      >
                        {formatCentsUsd(product.latestTcgMarketCents)}
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-[10px] text-chocobo-muted">eBay Sold</div>
                      <div
                        className={`text-base font-bold ${
                          !tcgCheaper ? 'text-sky-300' : 'text-white/85'
                        }`}
                      >
                        {formatCentsUsd(product.latestEbayMarketCents)}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <TrackedAffiliateLink
                        href={tcgCheaper ? tcgUrl : ebayUrl}
                        merchant={tcgCheaper ? 'tcgplayer' : 'ebay'}
                        placement="deals-spread"
                        slug={product.slug}
                        setCode={product.setCode}
                        productType={product.productType}
                        priceCents={arb.cheaperPriceCents}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-full neon-pill-ember px-3 py-1 text-xs font-semibold tabular-nums hover:opacity-95"
                      >
                        <span>
                          Shop {tcgCheaper ? 'TCGplayer' : 'eBay'}{' '}
                          {formatCentsUsd(arb.cheaperPriceCents)}
                        </span>
                        <span aria-hidden="true">↗</span>
                      </TrackedAffiliateLink>
                      <TrackedAffiliateLink
                        href={tcgCheaper ? ebayUrl : tcgUrl}
                        merchant={tcgCheaper ? 'ebay' : 'tcgplayer'}
                        placement="deals-spread-alt"
                        slug={product.slug}
                        setCode={product.setCode}
                        productType={product.productType}
                        priceCents={arb.pricierPriceCents}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.04] px-2.5 py-1 text-xs font-semibold text-white/80 hover:border-white/25"
                      >
                        <span>{tcgCheaper ? 'eBay' : 'TCG'}</span>
                        <span aria-hidden="true">↗</span>
                      </TrackedAffiliateLink>
                    </div>
                    <BoxWatchStarButton slug={product.slug} productName={product.name} compact />
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* 4. POST-RELEASE PULLBACKS & OFF-ATH ENTRY POINTS */}
        <section id="dips" className="neon-bento rounded-2xl p-5 sm:p-6 space-y-4 scroll-mt-20">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-white">
                4. Post-Release Pullbacks &amp; Off-ATH Entry Points
              </h2>
              <p className="text-xs text-chocobo-muted">
                Released English boxes (30+ days post-launch; pre-release presale spikes excluded)
                pulling back over 30D, 90D, or from post-release highs.
              </p>
            </div>
            <span className="font-mono text-xs text-rose-300 tabular-nums">
              {signals.postReleaseDips.length} pullbacks
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {signals.postReleaseDips.slice(0, 12).map((dip) => {
              const { product } = dip;
              const { tcgUrl, ebayUrl } = buildBuyUrls(product, 'deals-dip');

              return (
                <article
                  key={product.id}
                  className="neon-recessed rounded-xl p-4 flex flex-col justify-between gap-3 hover:border-white/20 transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                      <div className="flex items-center gap-1.5">
                        <Link
                          href={`/boxes/sets/${product.setCode.toLowerCase()}`}
                          className="rounded border border-chocobo-gold/35 bg-chocobo-gold/10 px-1.5 py-0.5 font-mono font-semibold text-chocobo-gold hover:bg-chocobo-gold/20"
                        >
                          {product.setCode}
                        </Link>
                        <span className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-chocobo-muted">
                          {SEALED_PRODUCT_TYPE_LABELS[product.productType]}
                        </span>
                      </div>
                      {dip.athDrawdownPct !== null && dip.athDrawdownPct < 0 ? (
                        <span className="rounded border border-rose-400/35 bg-rose-500/10 px-2 py-0.5 font-mono font-semibold text-rose-200 tabular-nums">
                          {dip.athDrawdownPct.toFixed(0)}% off ATH
                        </span>
                      ) : null}
                    </div>
                    <Link
                      href={`/boxes/${product.slug}`}
                      className="block text-sm font-semibold text-white hover:text-chocobo-gold transition-colors line-clamp-2"
                    >
                      {product.name}
                    </Link>
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-lg border border-white/[0.06] bg-black/30 p-2.5 text-xs tabular-nums">
                    <div>
                      <div className="font-mono text-[10px] text-chocobo-muted">Market</div>
                      <div className="font-bold text-white">{formatCentsUsd(dip.currentCents)}</div>
                    </div>
                    <div>
                      <div className="font-mono text-[10px] text-chocobo-muted">30D</div>
                      <div className="font-semibold text-rose-300">
                        {dip.change30dPct !== null
                          ? `${dip.change30dPct > 0 ? '+' : ''}${dip.change30dPct.toFixed(1)}%`
                          : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-[10px] text-chocobo-muted">90D</div>
                      <div className="font-semibold text-rose-300">
                        {dip.change90dPct !== null
                          ? `${dip.change90dPct > 0 ? '+' : ''}${dip.change90dPct.toFixed(1)}%`
                          : '—'}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <TrackedAffiliateLink
                        href={tcgUrl}
                        merchant="tcgplayer"
                        placement="deals-dip"
                        slug={product.slug}
                        setCode={product.setCode}
                        productType={product.productType}
                        priceCents={product.latestTcgLowCents ?? dip.currentCents}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-full neon-pill-ember px-3 py-1 text-xs font-semibold tabular-nums hover:opacity-95"
                      >
                        <span>
                          TCG {formatCentsUsd(product.latestTcgLowCents ?? dip.currentCents)}
                        </span>
                        <span aria-hidden="true">↗</span>
                      </TrackedAffiliateLink>
                      <TrackedAffiliateLink
                        href={ebayUrl}
                        merchant="ebay"
                        placement="deals-dip"
                        slug={product.slug}
                        setCode={product.setCode}
                        productType={product.productType}
                        priceCents={product.latestEbayMarketCents}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
                      >
                        <span>eBay</span>
                        <span aria-hidden="true">↗</span>
                      </TrackedAffiliateLink>
                    </div>
                    <BoxWatchStarButton slug={product.slug} productName={product.name} compact />
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* 5. SEALED CASE BULK DISCOUNTS */}
        {signals.caseBulkDiscounts.length > 0 ? (
          <section id="cases" className="neon-bento rounded-2xl p-5 sm:p-6 space-y-4 scroll-mt-20">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold text-white">
                  5. Sealed Collector Case Bulk Discounts
                </h2>
                <p className="text-xs text-chocobo-muted">
                  Factory-sealed Collector Cases priced cheaper per box than buying equivalent loose
                  Collector Displays.
                </p>
              </div>
              <span className="font-mono text-xs text-purple-200 tabular-nums">
                {signals.caseBulkDiscounts.length} bulk discounts
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {signals.caseBulkDiscounts.slice(0, 12).map((c) => {
                const { product } = c;
                const { tcgUrl, ebayUrl } = buildBuyUrls(product, 'deals-case');

                return (
                  <article
                    key={product.id}
                    className="neon-recessed rounded-xl p-4 flex flex-col justify-between gap-3 hover:border-white/20 transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                        <Link
                          href={`/boxes/sets/${product.setCode.toLowerCase()}`}
                          className="rounded border border-chocobo-gold/35 bg-chocobo-gold/10 px-1.5 py-0.5 font-mono font-semibold text-chocobo-gold hover:bg-chocobo-gold/20"
                        >
                          {product.setCode} · {c.boxesPerCase}-Box Case
                        </Link>
                        <span className="rounded border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 font-mono font-semibold text-emerald-200 tabular-nums">
                          {c.caseVsBoxSpreadPct.toFixed(1)}% (Save {formatCentsUsd(c.totalSavingsCents)})
                        </span>
                      </div>
                      <Link
                        href={`/boxes/${product.slug}`}
                        className="block text-sm font-semibold text-white hover:text-chocobo-gold transition-colors line-clamp-2"
                      >
                        {product.name}
                      </Link>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg border border-white/[0.06] bg-black/30 p-2.5 text-xs tabular-nums">
                      <div>
                        <div className="font-mono text-[10px] text-chocobo-muted">Case Price</div>
                        <div className="font-bold text-white">{formatCentsUsd(c.casePriceCents)}</div>
                      </div>
                      <div>
                        <div className="font-mono text-[10px] text-chocobo-muted">Implied / Box</div>
                        <div className="font-bold text-emerald-300">
                          {formatCentsUsd(c.impliedBoxCents)}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-[10px] text-chocobo-muted">Loose Box</div>
                        <div className="font-semibold text-white/80">
                          {formatCentsUsd(c.looseBoxCents)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <TrackedAffiliateLink
                          href={tcgUrl}
                          merchant="tcgplayer"
                          placement="deals-case"
                          slug={product.slug}
                          setCode={product.setCode}
                          productType={product.productType}
                          priceCents={c.casePriceCents}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-full neon-pill-ember px-3 py-1 text-xs font-semibold tabular-nums hover:opacity-95"
                        >
                          <span>TCG Case {formatCentsUsd(c.casePriceCents)}</span>
                          <span aria-hidden="true">↗</span>
                        </TrackedAffiliateLink>
                        <TrackedAffiliateLink
                          href={ebayUrl}
                          merchant="ebay"
                          placement="deals-case"
                          slug={product.slug}
                          setCode={product.setCode}
                          productType={product.productType}
                          priceCents={product.latestEbayMarketCents}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
                        >
                          <span>eBay</span>
                          <span aria-hidden="true">↗</span>
                        </TrackedAffiliateLink>
                      </div>
                      <BoxWatchStarButton slug={product.slug} productName={product.name} compact />
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ) : null}
      </main>
    </div>
  );
}
