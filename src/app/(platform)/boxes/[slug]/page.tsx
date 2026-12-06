import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import BoxHeroPriceSuite from '@/components/BoxHeroPriceSuite';
import ConsignmentQuoteButton from '@/components/ConsignmentQuoteModal';
import SealedPriceChart from '@/components/SealedPriceChart';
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
  computeAthDrawdownPct,
  computeMsrpMultiple,
  computeTopHitsSummary,
  formatBoxRedditCitation,
  formatCentsUsd,
  formatSiblingVariantLabel,
  getPrintStatus,
  isSerializedCardName,
  SEALED_LANGUAGE_LABELS,
  SEALED_PRODUCT_TYPE_LABELS,
} from '@/lib/sealed-pricing';
import { getSealedProductBySlug } from '@/lib/sealed-store';
import { getSiteUrl, SITE_BRAND_NAME } from '@/lib/site-config';

export const revalidate = 3600;

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const detail = await getSealedProductBySlug(slug);
  if (!detail) {
    return { title: 'Box Not Found' };
  }
  const { product } = detail;
  const priceStr = formatCentsUsd(product.latestTcgMarketCents ?? product.latestEbayMarketCents);
  const title = `${product.name} Price History (${priceStr})`;
  const description = `Track daily TCGplayer Market (${formatCentsUsd(product.latestTcgMarketCents)}), TCG Low buy floor, and eBay Sold (${formatCentsUsd(product.latestEbayMarketCents)}) price history, per-pack cost, and 30-day trends for ${product.name}.`;
  const url = `${getSiteUrl()}/boxes/${product.slug}`;
  const ogUrl = `/api/og?view=box&slug=${encodeURIComponent(product.slug)}`;

  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title: `${title} | ${SITE_BRAND_NAME}`,
      description,
      url,
      images: [{ url: ogUrl, width: 1200, height: 630, alt: `${product.name} Market Price` }],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${title} | ${SITE_BRAND_NAME}`,
      description,
      images: [ogUrl],
    },
  };
}

export default async function BoxDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const detail = await getSealedProductBySlug(slug);
  if (!detail) notFound();

  const { product, chartPoints, siblings, milestones, math, trackerProgress } = detail;
  const baseUrl = getSiteUrl();
  const disclosureShort = getAffiliateDisclosureShort(['Amazon', 'eBay', 'TCGplayer']);

  const ebayQuerySuffix =
    product.productType === 'collector_box' ||
    product.productType === 'play_box' ||
    product.productType === 'set_box' ||
    product.productType === 'draft_box'
      ? ' -empty -case -pack'
      : product.productType === 'gift_bundle'
        ? ' -empty -case'
        : '';
  const ebayUrl = buildEbayAffiliateSearchUrl(`MTG ${product.name}${ebayQuerySuffix}`, {
    customId: `box-${product.slug.slice(0, 56)}`,
  });
  const ebaySoldUrl = buildEbayAffiliateSearchUrl(`MTG ${product.name}${ebayQuerySuffix}`, {
    customId: `sold-${product.slug.slice(0, 55)}`,
    soldOnly: true,
  });
  const tcgUrl = product.tcgplayerProductId
    ? buildTcgplayerAffiliateProductUrl(product.tcgplayerProductId, { subId1: 'box-hero' })
    : buildTcgplayerAffiliateSearchUrl(product.name, { subId1: 'box-hero' });
  const tcgStripUrl = product.tcgplayerProductId
    ? buildTcgplayerAffiliateProductUrl(product.tcgplayerProductId, { subId1: 'box-strip' })
    : buildTcgplayerAffiliateSearchUrl(product.name, { subId1: 'box-strip' });
  const amazonUrl = buildAmazonSealedSearchUrl(product.name);
  const canonicalUrl = `${baseUrl}/boxes/${product.slug}`;
  const setHubHref = `/boxes/sets/${product.setCode.toLowerCase()}`;

  const primaryCents = product.latestTcgMarketCents ?? product.latestEbayMarketCents;
  const tcgBuyAnchorCents = product.latestTcgLowCents ?? product.latestTcgMarketCents;
  const isSpecialEdition = product.edition === 'special_edition';
  const printStatus = getPrintStatus(product.releaseDate);
  const printStatusMeta = {
    pre_release: {
      label: 'Pre-Release',
      className: 'border-sky-400/40 bg-sky-400/15 text-sky-200',
    },
    recent: {
      label: 'Recent Release',
      className: 'border-emerald-400/40 bg-emerald-400/15 text-emerald-200',
    },
    out_of_print: {
      label: 'Out of Print',
      className: 'border-amber-400/35 bg-amber-400/10 text-amber-200',
    },
  }[printStatus];
  const athDrawdownPct = computeAthDrawdownPct(primaryCents, product.allTimeHighCents);
  const msrpMultiple = computeMsrpMultiple(primaryCents, product.msrpCents);
  const topHits = (product.topHitsJson ?? []).slice(0, 5);
  const hitsSummary = computeTopHitsSummary(topHits, primaryCents);

  const allVenuePrices = [
    product.latestTcgLowCents,
    product.latestTcgMarketCents,
    product.latestEbayMarketCents,
  ].filter((v): v is number => typeof v === 'number' && v > 0);
  const offerCount = Math.max(
    1,
    (product.latestTcgMarketCents ? 1 : 0) + (product.latestEbayMarketCents ? 1 : 0)
  );
  const setSinglesTcgUrl = buildTcgplayerAffiliateSearchUrl(product.setName, {
    subId1: 'box-singles-escape',
  });

  const redditCitation = formatBoxRedditCitation({
    name: product.name,
    setCode: product.setCode,
    tcgMarketCents: product.latestTcgMarketCents,
    tcgLowCents: product.latestTcgLowCents,
    ebayMarketCents: product.latestEbayMarketCents,
    pricePerPackCents: math.pricePerPackCents,
    change30dPct: product.change30dPct,
    change90dPct: product.change90dPct,
    canonicalUrl,
  });

  const lowAskExceedsMkt =
    product.latestTcgLowCents !== null &&
    product.latestTcgMarketCents !== null &&
    product.latestTcgLowCents > product.latestTcgMarketCents;

  const faqItems: Array<{ q: string; a: string }> = [
    {
      q: `What is the current market price of ${product.name}?`,
      a: `${product.name} (${product.setCode}) currently tracks at ${formatCentsUsd(primaryCents)} USD market${
        product.latestTcgLowCents
          ? lowAskExceedsMkt
            ? `, with a lowest active TCGplayer ask of ${formatCentsUsd(product.latestTcgLowCents)}`
            : `, with a lowest active TCGplayer listing floor of ${formatCentsUsd(product.latestTcgLowCents)}`
          : ''
      }${
        product.latestEbayMarketCents
          ? ` and realized eBay Sold comps averaging ${formatCentsUsd(product.latestEbayMarketCents)}`
          : ''
      }. Across ${product.packsPerUnit} ${
        product.packsPerUnit === 1 ? 'pack' : 'packs'
      }, the implied cost is ${formatCentsUsd(math.pricePerPackCents)} per pack.`,
    },
    ...(product.msrpCents
      ? [
          {
            q: `What was launch MSRP for ${product.name}?`,
            a: `Launch MSRP reference for ${product.name} is ${formatCentsUsd(product.msrpCents)}${
              msrpMultiple !== null
                ? `, meaning current secondary market prices trade at ${msrpMultiple.toFixed(1)}× MSRP`
                : ''
            }.`,
          },
        ]
      : []),
    {
      q: `Does ${product.name} contain serialized cards?`,
      a: product.hasSerializedCards
        ? `Yes — ${product.setName} Collector Boosters can contain serialized cards${
            product.serializedNote ? ` (${product.serializedNote})` : ''
          }. Note that serialized headliners only appear in Collector Booster packs (including Collector Packs inside Gift Bundles), not standard Play, Set, or Draft Boosters.`
        : `No — ${product.name} is not flagged with serialized numbered cards in our catalog.`,
    },
  ];

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Product',
        name: product.name,
        image: product.imageUrl ?? undefined,
        sku: product.tcgplayerProductId ? `TCG-${product.tcgplayerProductId}` : product.slug,
        brand: {
          '@type': 'Brand',
          name: 'Magic: The Gathering',
        },
        ...(allVenuePrices.length > 0
          ? {
              offers: {
                '@type': 'AggregateOffer',
                priceCurrency: 'USD',
                offerCount,
                lowPrice: (Math.min(...allVenuePrices) / 100).toFixed(2),
                highPrice: (Math.max(...allVenuePrices) / 100).toFixed(2),
                url: canonicalUrl,
              },
            }
          : {}),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Sealed Boxes', item: `${baseUrl}/boxes` },
          {
            '@type': 'ListItem',
            position: 2,
            name: product.setName,
            item: `${baseUrl}${setHubHref}`,
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: product.name,
            item: canonicalUrl,
          },
        ],
      },
      {
        '@type': 'FAQPage',
        mainEntity: faqItems.map((item) => ({
          '@type': 'Question',
          name: item.q,
          acceptedAnswer: { '@type': 'Answer', text: item.a },
        })),
      },
    ],
  };

  const remainingSupplyLabel =
    trackerProgress && trackerProgress.totalCount > 0
      ? trackerProgress.maxEstSealed !== null
        ? `≤${trackerProgress.maxEstSealed} est. sealed`
        : `${trackerProgress.remainingCount} unpulled`
      : null;

  return (
    <div className="flex-1 flex flex-col">
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />

        {/* Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-2 text-xs text-chocobo-light/60"
        >
          <Link
            href="/boxes"
            className="inline-flex min-h-[44px] items-center hover:text-chocobo-gold transition-colors"
          >
            ← All Sealed Boxes
          </Link>
          <span>/</span>
          <Link
            href={setHubHref}
            className="text-chocobo-light/85 hover:text-chocobo-gold transition-colors"
          >
            {product.setName}
          </Link>
          <span>/</span>
          <span className="text-chocobo-gold">
            {SEALED_PRODUCT_TYPE_LABELS[product.productType]}
            {isSpecialEdition ? ' · Holiday Special Edition' : ''}
          </span>
        </nav>

        {/* Hero Summary Card */}
        <section className="neon-bento rounded-2xl p-4 sm:p-6">
          <div className="grid grid-cols-[5rem_1fr] md:grid-cols-[11rem_1fr] gap-x-4 gap-y-4 md:gap-x-6 items-start">
            <div className="neon-recessed h-20 w-20 md:h-44 md:w-44 md:row-span-2 shrink-0 overflow-hidden rounded-xl flex items-center justify-center p-1.5 md:p-2">
              {product.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={product.imageUrl}
                  alt={product.name}
                  className="h-full w-full object-contain"
                />
              ) : (
                <span className="font-mono text-sm md:text-lg text-chocobo-gold/70">
                  {product.setCode}
                </span>
              )}
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs">
                <span className="rounded border border-chocobo-gold/35 bg-chocobo-gold/10 px-2 py-0.5 font-mono font-semibold text-chocobo-gold">
                  {product.setCode}
                </span>
                <span className="rounded border border-white/15 bg-white/5 px-2 py-0.5 text-chocobo-light/80">
                  {SEALED_PRODUCT_TYPE_LABELS[product.productType]} · {product.packsPerUnit}{' '}
                  {product.packsPerUnit === 1 ? 'pack' : 'packs'}
                </span>
                <span className="rounded border border-white/15 bg-white/5 px-2 py-0.5 text-chocobo-light/80">
                  {SEALED_LANGUAGE_LABELS[product.language]}
                </span>
                {isSpecialEdition ? (
                  <span className="rounded border border-amber-400/40 bg-amber-400/15 px-2 py-0.5 font-semibold text-amber-200">
                    Holiday Special Edition
                  </span>
                ) : null}
                <span
                  className={`rounded border px-2 py-0.5 font-semibold ${printStatusMeta.className}`}
                >
                  {printStatusMeta.label}
                </span>
                {product.isUniversesBeyond ? (
                  <Link
                    href="/boxes?tag=ub"
                    className="rounded border border-orange-400/40 bg-orange-400/15 px-2 py-0.5 font-semibold text-orange-200 hover:bg-orange-400/25 transition-colors"
                  >
                    Universes Beyond
                  </Link>
                ) : null}
                {product.hasSerializedCards ? (
                  <Link
                    href="/boxes?tag=serialized"
                    className="rounded border border-purple-400/40 bg-purple-400/15 px-2 py-0.5 font-semibold text-purple-200 hover:bg-purple-400/25 transition-colors"
                  >
                    Serialized{product.serializedNote ? ` · ${product.serializedNote}` : ''}
                  </Link>
                ) : null}
                {product.releaseDate ? (
                  <span className="text-chocobo-light/55">
                    {printStatus === 'pre_release' ? 'Releases' : 'Released'} {product.releaseDate}
                  </span>
                ) : null}
              </div>

              <h1 className="text-xl sm:text-2xl md:text-3xl font-bold text-white tracking-tight leading-tight">
                {product.name}
              </h1>
            </div>

            <BoxHeroPriceSuite
              product={product}
              math={math}
              athDrawdownPct={athDrawdownPct}
              msrpMultiple={msrpMultiple}
              tcgUrl={tcgUrl}
              ebayUrl={ebayUrl}
              amazonUrl={amazonUrl}
            />
          </div>

          {/* Sibling Variant Tabs */}
          {siblings.length > 1 ? (
            <div className="mt-6 border-t border-white/[0.07] pt-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                  All {product.setName} Tracked Sealed SKUs
                </span>
                <Link
                  href={setHubHref}
                  className="font-mono text-[11px] font-semibold text-chocobo-gold hover:underline"
                >
                  Open {product.setCode} Set Matrix →
                </Link>
              </div>
              <div className="flex flex-wrap gap-2">
                {siblings.map((sib) => {
                  const active = sib.slug === product.slug;
                  return (
                    <Link
                      key={sib.id}
                      href={`/boxes/${sib.slug}`}
                      className={`inline-flex min-h-[38px] items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all ${
                        active
                          ? 'border-transparent neon-pill-ember'
                          : 'border-white/10 bg-white/[0.03] text-white/80 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      <span>{formatSiblingVariantLabel(sib)}</span>
                      <span className="font-mono text-[11px] opacity-85 tabular-nums">
                        {formatCentsUsd(sib.latestTcgMarketCents ?? sib.latestEbayMarketCents)}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ) : null}
        </section>

        {/* Linked Serialized Tracker Callout */}
        {product.trackerSlug && product.trackerName ? (
          <section className="neon-dusk-card rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-chocobo-gold">
                  Linked Serialized Chase Ledger
                </span>
                {trackerProgress && trackerProgress.totalCount > 0 ? (
                  <span className="rounded-full border border-white/[0.12] bg-black/40 px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-white">
                    {trackerProgress.foundCount} / {trackerProgress.totalCount} found ·{' '}
                    {remainingSupplyLabel}
                  </span>
                ) : null}
              </div>
              <p className="text-sm text-white/85">
                Track every verified serialized pull, grading census, and realized sale inside{' '}
                <span className="font-semibold text-white">{product.trackerName}</span>.
              </p>
            </div>
            <div className="flex flex-wrap shrink-0 gap-2">
              <Link
                href={`/${product.trackerSlug}`}
                className="inline-flex min-h-[40px] items-center justify-center rounded-full neon-pill-ember px-4 py-2 text-xs font-semibold transition-opacity hover:opacity-95"
              >
                Open Tracker →
              </Link>
              <Link
                href={`/${product.trackerSlug}/stats`}
                className="inline-flex min-h-[40px] items-center justify-center rounded-full border border-white/15 bg-black/30 px-4 py-2 text-xs font-semibold text-white hover:border-white/30 transition-colors"
              >
                Tracker Stats
              </Link>
            </div>
          </section>
        ) : null}

        {/* Interactive Dual-Source Price Chart */}
        <section className="neon-bento rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-bold text-white">
                Historical Market Price
              </h2>
              <p className="text-xs text-chocobo-muted">
                Daily TCGplayer Market, TCG Low buy floor, and eBay Sold (PriceCharting) benchmark.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ShareMarketCiteButton
                markdownText={redditCitation}
                shareUrl={canonicalUrl}
                placement="box-detail"
                compact
              />
              {product.lastSyncedAt ? (
                <span className="font-mono text-[11px] text-chocobo-muted tabular-nums">
                  SYNC {product.lastSyncedAt.slice(0, 10)}
                </span>
              ) : null}
            </div>
          </div>

          <SealedPriceChart points={chartPoints} milestones={milestones} />
        </section>

        {/* Top Chase Hits Inside This Box */}
        {topHits.length > 0 ? (
          <section className="neon-bento rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-xl font-bold text-white">
                  Top Chase Hits Inside {product.setName}
                </h2>
                <p className="text-xs text-chocobo-muted">
                  Highest-value single cards tracked from {product.setName} (paid affiliate links —
                  note some treatments are Collector-Booster exclusive).
                </p>
              </div>
              <span className="font-mono text-[11px] text-chocobo-muted tabular-nums">
                Top {topHits.length} chase {topHits.length === 1 ? 'card' : 'cards'}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-black/25 px-3.5 py-2 text-xs">
              <span className="text-chocobo-muted">
                Prefer buying guaranteed singles instead of cracking packs?
              </span>
              <TrackedAffiliateLink
                href={setSinglesTcgUrl}
                merchant="tcgplayer"
                placement="box-singles-escape"
                slug={product.slug}
                setCode={product.setCode}
                className="font-semibold text-chocobo-gold hover:underline"
              >
                Shop All {product.setName} Singles on TCGplayer (Paid) ↗
              </TrackedAffiliateLink>
            </div>

            {/* Chase Sum vs. Box Cost Reality Bar */}
            {hitsSummary ? (
              <div className="neon-recessed grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-xl p-3.5 text-xs">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                    Top {hitsSummary.hitCount} Hits Combined
                  </div>
                  <div className="mt-0.5 text-base font-bold text-white tabular-nums">
                    {formatCentsUsd(hitsSummary.top5SumCents)}
                  </div>
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                    Top Non-Serialized Hit
                  </div>
                  <div className="mt-0.5 text-base font-bold text-sky-300 tabular-nums">
                    {hitsSummary.topNonSerializedHitCents !== null
                      ? formatCentsUsd(hitsSummary.topNonSerializedHitCents)
                      : 'Serialized Only'}
                  </div>
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                    Top-{hitsSummary.hitCount} Sum vs. Unit Price
                  </div>
                  <div
                    className={`mt-0.5 text-base font-bold tabular-nums ${
                      hitsSummary.top5ToBoxRatioPct !== null && hitsSummary.top5ToBoxRatioPct < 100
                        ? 'text-rose-300'
                        : 'text-emerald-300'
                    }`}
                  >
                    {hitsSummary.top5ToBoxRatioPct !== null
                      ? `${hitsSummary.top5ToBoxRatioPct.toFixed(0)}% of unit cost`
                      : '—'}
                  </div>
                  {trackerProgress && trackerProgress.totalCount > 0 && remainingSupplyLabel ? (
                    <div className="font-mono text-[11px] text-chocobo-gold tabular-nums">
                      {remainingSupplyLabel} ({trackerProgress.foundCount}/{trackerProgress.totalCount}{' '}
                      tracked)
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {topHits.map((hit, idx) => {
                const hitUrl = hit.tcgplayerProductId
                  ? buildTcgplayerAffiliateProductUrl(hit.tcgplayerProductId, {
                      subId1: 'box-hit',
                    })
                  : buildEbayAffiliateSearchUrl(`MTG ${product.setName} ${hit.name}`, {
                      customId: `hit-${product.slug.slice(0, 52)}`,
                    });
                const isTcgLink = Boolean(hit.tcgplayerProductId);
                const hitIsSerialized = Boolean(
                  hit.isSerialized || isSerializedCardName(hit.name)
                );

                return (
                  <article
                    key={`${hit.tcgplayerProductId ?? hit.name}-${idx}`}
                    className="neon-recessed flex flex-col rounded-xl p-3 hover:border-white/20 transition-colors"
                  >
                    <div className="relative mb-3 aspect-[5/7] w-full overflow-hidden rounded-lg border border-white/10 bg-[#07080A] flex items-center justify-center p-1.5">
                      {hit.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={hit.imageUrl}
                          alt={hit.name}
                          loading="lazy"
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <span className="font-mono text-xs text-chocobo-gold/60">
                          {product.setCode}
                        </span>
                      )}
                    </div>

                    {hitIsSerialized || hit.treatment ? (
                      <div className="mb-1.5 flex flex-wrap gap-1">
                        {hitIsSerialized ? (
                          <span className="rounded border border-purple-400/40 bg-purple-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-purple-200">
                            Serialized
                          </span>
                        ) : null}
                        {hit.treatment ? (
                          <span className="rounded border border-chocobo-gold/30 bg-chocobo-gold/10 px-1.5 py-0.5 text-[10px] font-medium text-chocobo-gold/90">
                            {hit.treatment}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    <h3 className="text-xs font-semibold text-white leading-snug line-clamp-2">
                      {hit.name}
                    </h3>

                    <div className="mt-auto pt-3 space-y-2">
                      <div className="text-base font-bold text-white tabular-nums">
                        {formatCentsUsd(hit.marketCents)}
                      </div>
                      <TrackedAffiliateLink
                        href={hitUrl}
                        merchant={isTcgLink ? 'tcgplayer' : 'ebay'}
                        placement="box-hit"
                        slug={product.slug}
                        setCode={product.setCode}
                        priceCents={hit.marketCents}
                        className={`flex min-h-[40px] w-full items-center justify-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                          isTcgLink
                            ? 'border-chocobo-gold/40 bg-chocobo-gold/15 text-chocobo-gold hover:bg-chocobo-gold/25'
                            : 'border-emerald-400/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                        }`}
                      >
                        <span>{isTcgLink ? 'TCGplayer' : 'eBay'}</span>
                        <span aria-hidden="true">→</span>
                      </TrackedAffiliateLink>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* Buy Now Affiliate Strip */}
        <section className="neon-bento rounded-2xl p-5 sm:p-6 space-y-4">
          <aside
            aria-label="Affiliate disclosure"
            className="neon-recessed rounded-xl px-3.5 py-2.5 text-[11px] leading-relaxed text-chocobo-muted"
          >
            {disclosureShort}
          </aside>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-white">
              Compare Live Listings (Paid Links)
            </h2>
            <TrackedAffiliateLink
              href={ebaySoldUrl}
              merchant="ebay"
              placement="box-sold-comps"
              slug={product.slug}
              setCode={product.setCode}
              productType={product.productType}
              priceCents={product.latestEbayMarketCents}
              className="font-mono text-xs text-emerald-300 hover:underline"
            >
              View eBay Sold Comps ↗
            </TrackedAffiliateLink>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <TrackedAffiliateLink
              href={tcgStripUrl}
              merchant="tcgplayer"
              placement="box-strip"
              slug={product.slug}
              setCode={product.setCode}
              productType={product.productType}
              priceCents={tcgBuyAnchorCents}
              className="flex min-h-[44px] items-center justify-between rounded-xl neon-pill-ember px-4 py-3 text-sm font-semibold transition-opacity hover:opacity-95"
            >
              <span>Shop on TCGplayer</span>
              <span className="tabular-nums">{formatCentsUsd(tcgBuyAnchorCents)} →</span>
            </TrackedAffiliateLink>

            <TrackedAffiliateLink
              href={ebayUrl}
              merchant="ebay"
              placement="box-strip"
              slug={product.slug}
              setCode={product.setCode}
              productType={product.productType}
              priceCents={product.latestEbayMarketCents}
              className="flex min-h-[44px] items-center justify-between rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors"
            >
              <span>Shop on eBay</span>
              <span className="tabular-nums">
                {product.latestEbayMarketCents
                  ? `Sold avg ${formatCentsUsd(product.latestEbayMarketCents)} →`
                  : 'View Listings →'}
              </span>
            </TrackedAffiliateLink>

            <TrackedAffiliateLink
              href={amazonUrl}
              merchant="amazon"
              placement="box-strip"
              slug={product.slug}
              setCode={product.setCode}
              productType={product.productType}
              className="flex min-h-[44px] items-center justify-between rounded-xl border border-white/[0.14] bg-white/[0.04] px-4 py-3 text-sm font-semibold text-white hover:border-white/30 transition-colors"
            >
              <span>Check Amazon</span>
              <span>View Live Price →</span>
            </TrackedAffiliateLink>
          </div>
        </section>

        {/* High-Value Factory-Sealed Case / Display Buyout & Consignment Concierge ($500+) */}
        {primaryCents && primaryCents >= 50_000 ? (
          <section className="neon-dusk-card rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-chocobo-gold">
                Private Sealed Concierge · High-Value SKU
              </div>
              <p className="text-xs sm:text-sm text-white/90 leading-relaxed">
                Holding factory-sealed units or cases of{' '}
                <span className="font-semibold text-white">{product.name}</span>? Request
                confidential cash buyout or vault consignment quotes before paying ~13% marketplace
                fees.
              </p>
            </div>
            <div className="shrink-0">
              <ConsignmentQuoteButton
                trackerSlug="boxes"
                seriesSlug={product.slug}
                trackerName={product.name}
                defaultCondition={
                  product.productType === 'collector_case'
                    ? 'Factory Sealed Case (Unopened Stopper Tape)'
                    : 'Factory Sealed Boxes (Clean Shrinkwrap)'
                }
                defaultValueBand={
                  primaryCents >= 5_000_000
                    ? '$50,000 – $150,000'
                    : primaryCents >= 1_500_000
                      ? '$15,000 – $50,000'
                      : primaryCents >= 500_000
                        ? '$5,000 – $15,000'
                        : '$1,500 – $5,000'
                }
                buttonLabel="Compare Private Buyout Quotes →"
                buttonClassName="inline-flex min-h-[40px] items-center justify-center rounded-full border border-chocobo-gold/50 bg-black/40 px-4 py-2 text-xs font-semibold text-chocobo-gold hover:border-chocobo-gold hover:text-white transition-colors cursor-pointer"
              />
            </div>
          </section>
        ) : null}

        {/* Visible FAQ Section (matches FAQPage JSON-LD) */}
        <section className="neon-bento rounded-2xl p-5 sm:p-6 space-y-3">
          <h2 className="text-lg font-bold text-white">
            {product.name} Market &amp; Buying FAQ
          </h2>
          <div className="space-y-2.5">
            {faqItems.map((item, idx) => (
              <details
                key={idx}
                open={idx === 0}
                className="neon-recessed group rounded-xl px-4 py-3"
              >
                <summary className="cursor-pointer text-sm font-semibold text-white list-none flex items-center justify-between gap-2">
                  <span>{item.q}</span>
                  <span className="font-mono text-xs text-chocobo-gold group-open:rotate-45 transition-transform">
                    +
                  </span>
                </summary>
                <p className="mt-2 text-xs sm:text-sm text-chocobo-muted leading-relaxed">
                  {item.a}
                </p>
              </details>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
