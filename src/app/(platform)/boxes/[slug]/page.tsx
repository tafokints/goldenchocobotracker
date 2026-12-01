import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import SealedPriceChart from '@/components/SealedPriceChart';
import {
  buildEbayAffiliateSearchUrl,
  getAffiliateDisclosureShort,
} from '@/lib/affiliate';
import {
  buildAmazonSealedSearchUrl,
  buildTcgplayerAffiliateProductUrl,
  computeAthDrawdownPct,
  computeMsrpMultiple,
  formatCentsUsd,
  formatSiblingVariantLabel,
  getPrintStatus,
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
  const description = `Track daily TCGplayer Market (${formatCentsUsd(product.latestTcgMarketCents)}) and eBay Sold (${formatCentsUsd(product.latestEbayMarketCents)}) price history, per-pack cost, and 30-day trends for ${product.name}.`;
  const url = `${getSiteUrl()}/boxes/${product.slug}`;

  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title: `${title} | ${SITE_BRAND_NAME}`,
      description,
      url,
      images: product.imageUrl ? [{ url: product.imageUrl, alt: product.name }] : undefined,
    },
  };
}

function DeltaPill({ label, pct }: { label: string; pct: number | null }) {
  const positive = (pct ?? 0) > 0;
  const negative = (pct ?? 0) < 0;
  const color =
    pct === null
      ? 'text-chocobo-light/45'
      : positive
        ? 'text-emerald-300'
        : negative
          ? 'text-rose-300'
          : 'text-chocobo-light/70';

  return (
    <div className="rounded-lg border border-chocobo-gold/15 bg-chocobo-dark/70 px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-chocobo-light/50">{label}</div>
      <div className={`mt-0.5 text-sm font-semibold tabular-nums ${color}`}>
        {pct === null ? '—' : `${positive ? '+' : ''}${pct.toFixed(1)}%`}
      </div>
    </div>
  );
}

export default async function BoxDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const detail = await getSealedProductBySlug(slug);
  if (!detail) notFound();

  const { product, chartPoints, siblings, milestones, math, trackerProgress } = detail;
  const baseUrl = getSiteUrl();
  const disclosureShort = getAffiliateDisclosureShort(['Amazon', 'eBay', 'TCGplayer']);

  const ebayUrl = buildEbayAffiliateSearchUrl(`MTG ${product.name}`, {
    customId: `box-${product.slug.slice(0, 56)}`,
  });
  const tcgUrl = product.tcgplayerProductId
    ? buildTcgplayerAffiliateProductUrl(product.tcgplayerProductId)
    : null;
  const amazonUrl = buildAmazonSealedSearchUrl(product.name);

  const primaryCents = product.latestTcgMarketCents ?? product.latestEbayMarketCents;
  const hasEbayMarket = product.latestEbayMarketCents !== null;
  const hasTcgVsEbaySpread =
    hasEbayMarket &&
    math.tcgVsEbaySpreadPct !== null &&
    math.tcgVsEbaySpreadCents !== null;
  const tcgBuyAnchorCents = product.latestTcgLowCents ?? product.latestTcgMarketCents;
  const boxesPerCase = Math.max(1, Math.round(product.packsPerUnit / 12));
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

  const spreadPct = math.tcgVsEbaySpreadPct ?? 0;
  const spreadCents = math.tcgVsEbaySpreadCents ?? 0;
  const spreadColor =
    spreadPct > 0
      ? 'text-orange-300'
      : spreadPct < 0
        ? 'text-emerald-300'
        : 'text-chocobo-light/70';
  const spreadPrimaryText =
    spreadPct > 0
      ? `TCG +${spreadPct.toFixed(1)}% higher`
      : spreadPct < 0
        ? `TCG ${spreadPct.toFixed(1)}% lower`
        : 'At parity (0.0%)';
  const spreadSubText =
    Math.abs(spreadCents) >= 100
      ? spreadCents > 0
        ? `eBay ${formatCentsUsd(Math.abs(spreadCents))} cheaper`
        : `TCG ${formatCentsUsd(Math.abs(spreadCents))} cheaper`
      : null;

  const caseSpreadPct = math.caseVsBoxSpreadPct;
  const caseSpreadColor =
    caseSpreadPct === null
      ? 'text-chocobo-light/55'
      : caseSpreadPct < 0
        ? 'text-emerald-300'
        : caseSpreadPct > 0
          ? 'text-amber-300'
          : 'text-chocobo-light/65';

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    image: product.imageUrl ?? undefined,
    sku: product.tcgplayerProductId ? `TCG-${product.tcgplayerProductId}` : product.slug,
    brand: {
      '@type': 'Brand',
      name: 'Magic: The Gathering',
    },
    ...(primaryCents
      ? {
          offers: {
            '@type': 'AggregateOffer',
            priceCurrency: 'USD',
            lowPrice: ((product.latestTcgLowCents ?? primaryCents) / 100).toFixed(2),
            highPrice: (
              Math.max(
                product.latestTcgMarketCents ?? primaryCents,
                product.latestEbayMarketCents ?? primaryCents
              ) / 100
            ).toFixed(2),
            url: `${baseUrl}/boxes/${product.slug}`,
          },
        }
      : {}),
  };

  return (
    <div className="flex-1 flex flex-col">
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />

        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-chocobo-light/60">
          <Link
            href="/boxes"
            className="inline-flex min-h-[44px] items-center hover:text-chocobo-gold transition-colors"
          >
            ← All Collector Boxes
          </Link>
          <span>/</span>
          <span className="text-chocobo-light/85">{product.setName}</span>
          <span>/</span>
          <span className="text-chocobo-gold">
            {SEALED_PRODUCT_TYPE_LABELS[product.productType]}
            {isSpecialEdition ? ' · Holiday Special Edition' : ''}
          </span>
        </nav>

        {/* Hero Summary Card */}
        <section className="rounded-xl border border-chocobo-gold/25 bg-chocobo-surface/85 p-4 sm:p-6">
          <div className="grid grid-cols-[5rem_1fr] md:grid-cols-[11rem_1fr] gap-x-4 gap-y-4 md:gap-x-6 items-start">
            <div className="h-20 w-20 md:h-44 md:w-44 md:row-span-2 shrink-0 overflow-hidden rounded-xl border border-chocobo-gold/25 bg-chocobo-dark/80 flex items-center justify-center p-1.5 md:p-2">
              {product.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={product.imageUrl}
                  alt={product.name}
                  className="h-full w-full object-contain"
                />
              ) : (
                <span className="font-mono text-sm md:text-lg text-chocobo-gold/70">{product.setCode}</span>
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
                {isSpecialEdition && (
                  <span className="rounded border border-amber-400/40 bg-amber-400/15 px-2 py-0.5 font-semibold text-amber-200">
                    Holiday Special Edition
                  </span>
                )}
                <span
                  className={`rounded border px-2 py-0.5 font-semibold ${printStatusMeta.className}`}
                >
                  {printStatusMeta.label}
                </span>
                {product.isUniversesBeyond && (
                  <span className="rounded border border-orange-400/40 bg-orange-400/15 px-2 py-0.5 font-semibold text-orange-200">
                    Universes Beyond
                  </span>
                )}
                {product.hasSerializedCards && (
                  <span className="rounded border border-purple-400/40 bg-purple-400/15 px-2 py-0.5 font-semibold text-purple-200">
                    Serialized{product.serializedNote ? ` · ${product.serializedNote}` : ''}
                  </span>
                )}
                {product.releaseDate && (
                  <span className="text-chocobo-light/55">Released {product.releaseDate}</span>
                )}
              </div>

              <h1 className="font-display text-xl sm:text-2xl md:text-3xl font-bold text-chocobo-gold leading-tight">
                {product.name}
              </h1>
            </div>

            <div className="col-span-2 md:col-span-1 md:col-start-2 min-w-0 space-y-4">
              {/* Dual-Source Prices */}
              <div
                className={`grid gap-3 ${
                  hasEbayMarket ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3'
                }`}
              >
                <div className="rounded-lg border border-chocobo-gold/30 bg-chocobo-dark/80 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-chocobo-light/55">
                    TCGplayer Market
                  </div>
                  <div className="mt-1 font-display text-xl sm:text-2xl font-bold text-chocobo-gold tabular-nums">
                    {formatCentsUsd(product.latestTcgMarketCents)}
                  </div>
                  {product.latestTcgLowCents && (
                    <div className="mt-0.5 text-[11px] text-chocobo-light/55 tabular-nums">
                      Low: {formatCentsUsd(product.latestTcgLowCents)}
                    </div>
                  )}
                </div>

                {hasEbayMarket && (
                  <div className="rounded-lg border border-orange-400/25 bg-chocobo-dark/80 p-3">
                    <div className="text-[10px] uppercase tracking-wider text-chocobo-light/55">
                      eBay Sold (PC)
                    </div>
                    <div className="mt-1 font-display text-xl sm:text-2xl font-bold text-orange-300 tabular-nums">
                      {formatCentsUsd(product.latestEbayMarketCents)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-chocobo-light/55 tabular-nums">
                      {product.latestSalesVolume !== null
                        ? `Vol: ${product.latestSalesVolume} tracked sales`
                        : 'PriceCharting benchmark'}
                    </div>
                  </div>
                )}

                <div className="rounded-lg border border-chocobo-gold/15 bg-chocobo-dark/80 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-chocobo-light/55">
                    Implied / Pack
                  </div>
                  <div className="mt-1 font-display text-xl sm:text-2xl font-bold text-chocobo-light tabular-nums">
                    {formatCentsUsd(math.pricePerPackCents)}
                  </div>
                  <div
                    className={`mt-0.5 text-[11px] tabular-nums ${
                      product.productType === 'collector_case' && caseSpreadPct !== null
                        ? caseSpreadColor
                        : 'text-chocobo-light/55'
                    }`}
                  >
                    {product.productType === 'collector_case' && caseSpreadPct !== null
                      ? `${caseSpreadPct > 0 ? '+' : ''}${caseSpreadPct.toFixed(1)}% vs ${boxesPerCase} boxes`
                      : math.boxVsPackSavingsPct !== null
                        ? `${math.boxVsPackSavingsPct > 0 ? `${math.boxVsPackSavingsPct}% below` : `${Math.abs(math.boxVsPackSavingsPct)}% above`} loose pack`
                        : `${product.packsPerUnit} pack${product.packsPerUnit === 1 ? '' : 's'} / unit`}
                  </div>
                </div>

                <div
                  className={`rounded-lg border border-chocobo-gold/15 bg-chocobo-dark/80 p-3 ${
                    hasEbayMarket ? '' : 'col-span-2 sm:col-span-1'
                  }`}
                >
                  <div className="text-[10px] uppercase tracking-wider text-chocobo-light/55">
                    Tracked Range
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-sm tabular-nums">
                    <span className="font-semibold text-chocobo-light">
                      H: {formatCentsUsd(product.allTimeHighCents)}
                    </span>
                    <span className="text-chocobo-light/65">
                      L: {formatCentsUsd(product.allTimeLowCents)}
                    </span>
                  </div>
                  {(athDrawdownPct !== null || msrpMultiple !== null) && (
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums">
                      {athDrawdownPct !== null && (
                        <span
                          className={
                            athDrawdownPct === 0
                              ? 'font-medium text-emerald-300'
                              : athDrawdownPct < 0
                                ? 'text-rose-300'
                                : 'text-emerald-300'
                          }
                        >
                          {athDrawdownPct === 0
                            ? 'At ATH'
                            : `${athDrawdownPct > 0 ? '+' : ''}${athDrawdownPct.toFixed(1)}% from ATH`}
                        </span>
                      )}
                      {athDrawdownPct !== null && msrpMultiple !== null && (
                        <span className="text-chocobo-light/30" aria-hidden="true">
                          ·
                        </span>
                      )}
                      {msrpMultiple !== null && (
                        <span
                          className="font-semibold text-chocobo-gold"
                          title={`Launch MSRP ${formatCentsUsd(product.msrpCents)}`}
                        >
                          {msrpMultiple.toFixed(1)}× MSRP
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Delta Strip */}
              <div
                className={`grid gap-2 ${
                  hasTcgVsEbaySpread ? 'grid-cols-2 sm:grid-cols-5' : 'grid-cols-2 sm:grid-cols-4'
                }`}
              >
                <DeltaPill label="7D Change" pct={product.change7dPct} />
                <DeltaPill label="30D Change" pct={product.change30dPct} />
                <DeltaPill label="90D Change" pct={product.change90dPct} />
                <DeltaPill label="1Y (YoY)" pct={product.change1yPct ?? null} />
                {hasTcgVsEbaySpread && (
                  <div className="rounded-lg border border-chocobo-gold/15 bg-chocobo-dark/70 px-3 py-2 col-span-2 sm:col-span-1">
                    <div className="text-[10px] uppercase tracking-wider text-chocobo-light/50">
                      TCG vs eBay
                    </div>
                    <div className={`mt-0.5 text-sm font-semibold tabular-nums ${spreadColor}`}>
                      {spreadPrimaryText}
                    </div>
                    {spreadSubText && (
                      <div className="text-[11px] text-chocobo-light/60 tabular-nums">
                        {spreadSubText}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Compact Above-the-Fold Buy Now Quick-Link Bar */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-chocobo-light/50 mr-1">
                  Buy Now (Paid):
                </span>
                {tcgUrl && (
                  <a
                    href={tcgUrl}
                    target="_blank"
                    rel="noopener noreferrer sponsored"
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-chocobo-gold/40 bg-chocobo-gold/15 px-3 py-2 text-xs font-semibold text-chocobo-gold hover:bg-chocobo-gold/25 transition-colors tabular-nums"
                  >
                    <span>TCGplayer</span>
                    {tcgBuyAnchorCents !== null && (
                      <span className="text-chocobo-light/90">
                        {product.latestTcgLowCents !== null
                          ? `from ${formatCentsUsd(tcgBuyAnchorCents)}`
                          : formatCentsUsd(tcgBuyAnchorCents)}
                      </span>
                    )}
                    <span aria-hidden="true">→</span>
                  </a>
                )}
                <a
                  href={ebayUrl}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-orange-400/35 bg-orange-400/10 px-3 py-2 text-xs font-semibold text-orange-300 hover:bg-orange-400/20 transition-colors tabular-nums"
                >
                  <span>eBay</span>
                  {product.latestEbayMarketCents !== null && (
                    <span className="text-orange-200/90">
                      {formatCentsUsd(product.latestEbayMarketCents)}
                    </span>
                  )}
                  <span aria-hidden="true">→</span>
                </a>
                <a
                  href={amazonUrl}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-xs font-semibold text-chocobo-light hover:border-chocobo-gold/40 hover:text-chocobo-gold transition-colors"
                >
                  <span>Amazon</span>
                  <span aria-hidden="true">→</span>
                </a>
                <Link
                  href={`/boxes/compare?boxes=${encodeURIComponent(product.slug)}`}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-chocobo-gold/35 bg-chocobo-dark/70 px-3 py-2 text-xs font-semibold text-chocobo-gold hover:bg-chocobo-gold/15 transition-colors"
                >
                  <span>Compare</span>
                  <span aria-hidden="true">→</span>
                </Link>
              </div>
            </div>
          </div>

          {/* Sibling Variant Tabs */}
          {siblings.length > 1 && (
            <div className="mt-6 border-t border-chocobo-gold/15 pt-4">
              <div className="mb-2 text-[11px] uppercase tracking-wider text-chocobo-light/55">
                Other {product.setName} Collector Variants
              </div>
              <div className="flex flex-wrap gap-2">
                {siblings.map((sib) => {
                  const active = sib.slug === product.slug;
                  return (
                    <Link
                      key={sib.id}
                      href={`/boxes/${sib.slug}`}
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                        active
                          ? 'border-chocobo-gold bg-chocobo-gold text-chocobo-dark'
                          : 'border-chocobo-gold/20 bg-chocobo-dark/60 text-chocobo-light/80 hover:border-chocobo-gold/50 hover:text-chocobo-gold'
                      }`}
                    >
                      <span>{formatSiblingVariantLabel(sib)}</span>
                      <span className="opacity-80 tabular-nums">
                        {formatCentsUsd(sib.latestTcgMarketCents ?? sib.latestEbayMarketCents)}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Linked Serialized Tracker Callout */}
        {product.trackerSlug && product.trackerName && (
          <section className="rounded-xl border border-chocobo-gold/35 bg-gradient-to-r from-chocobo-gold/10 via-chocobo-surface/80 to-chocobo-surface/80 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-chocobo-gold">
                  Linked Serialized Chase Ledger
                </span>
                {trackerProgress && trackerProgress.totalCount > 0 && (
                  <span className="rounded-full border border-chocobo-gold/35 bg-chocobo-dark/70 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-chocobo-gold">
                    {trackerProgress.foundCount} / {trackerProgress.totalCount} found ·{' '}
                    {trackerProgress.remainingCount}{' '}
                    {product.trackerSlug === 'the-one-ring-poster' ? 'untracked' : 'unpulled'}
                  </span>
                )}
              </div>
              <p className="text-sm text-chocobo-light/85">
                Track every verified serialized pull, grading census, and realized sale inside{' '}
                <span className="font-semibold text-chocobo-gold">{product.trackerName}</span>.
              </p>
            </div>
            <div className="flex flex-wrap shrink-0 gap-2">
              <Link
                href={`/${product.trackerSlug}`}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-chocobo-gold px-4 py-2 text-xs font-semibold text-chocobo-dark hover:bg-chocobo-gold/90 transition-colors"
              >
                Open Tracker →
              </Link>
              <Link
                href={`/${product.trackerSlug}/stats`}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-chocobo-gold/35 px-4 py-2 text-xs font-semibold text-chocobo-gold hover:bg-chocobo-gold/10 transition-colors"
              >
                Tracker Stats
              </Link>
            </div>
          </section>
        )}

        {/* Interactive Dual-Source Price Chart */}
        <section className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/80 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="font-display text-xl font-bold text-chocobo-gold">
                Historical Market Price
              </h2>
              <p className="text-xs text-chocobo-light/60">
                Daily TCGplayer Market snapshots vs. eBay Sold (PriceCharting) benchmark.
              </p>
            </div>
            {product.lastSyncedAt && (
              <span className="text-xs text-chocobo-light/50 tabular-nums">
                Last synced {product.lastSyncedAt.slice(0, 10)}
              </span>
            )}
          </div>

          <SealedPriceChart points={chartPoints} milestones={milestones} />
        </section>

        {/* Top Chase Hits Inside This Box */}
        {topHits.length > 0 && (
          <section className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/80 p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="font-display text-xl font-bold text-chocobo-gold">
                  Top Chase Hits Inside This Box
                </h2>
                <p className="text-xs text-chocobo-light/60">
                  Highest-value single cards tracked from {product.setName} (paid affiliate links).
                </p>
              </div>
              <span className="text-xs text-chocobo-light/50 tabular-nums">
                Top {topHits.length} chase {topHits.length === 1 ? 'card' : 'cards'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {topHits.map((hit, idx) => {
                const hitUrl = hit.tcgplayerProductId
                  ? buildTcgplayerAffiliateProductUrl(hit.tcgplayerProductId)
                  : buildEbayAffiliateSearchUrl(`MTG ${product.setName} ${hit.name}`, {
                      customId: `hit-${product.slug.slice(0, 52)}`,
                    });
                const isTcgLink = Boolean(hit.tcgplayerProductId);

                return (
                  <article
                    key={`${hit.tcgplayerProductId ?? hit.name}-${idx}`}
                    className="flex flex-col rounded-lg border border-chocobo-gold/20 bg-chocobo-dark/75 p-3 hover:border-chocobo-gold/45 transition-colors"
                  >
                    <div className="relative mb-3 aspect-[5/7] w-full overflow-hidden rounded-md border border-white/10 bg-chocobo-dark/90 flex items-center justify-center p-1.5">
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

                    {(hit.isSerialized || hit.treatment) && (
                      <div className="mb-1.5 flex flex-wrap gap-1">
                        {hit.isSerialized && (
                          <span className="rounded border border-purple-400/40 bg-purple-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-purple-200">
                            Serialized
                          </span>
                        )}
                        {hit.treatment && (
                          <span className="rounded border border-chocobo-gold/30 bg-chocobo-gold/10 px-1.5 py-0.5 text-[10px] font-medium text-chocobo-gold/90">
                            {hit.treatment}
                          </span>
                        )}
                      </div>
                    )}

                    <h3 className="text-xs font-semibold text-chocobo-light leading-snug line-clamp-2">
                      {hit.name}
                    </h3>

                    <div className="mt-auto pt-3 space-y-2">
                      <div className="font-display text-base font-bold text-chocobo-gold tabular-nums">
                        {formatCentsUsd(hit.marketCents)}
                      </div>
                      <a
                        href={hitUrl}
                        target="_blank"
                        rel="noopener noreferrer sponsored"
                        className={`flex min-h-[44px] w-full items-center justify-center gap-1 rounded-md border px-2.5 py-2 text-xs font-semibold transition-colors ${
                          isTcgLink
                            ? 'border-chocobo-gold/40 bg-chocobo-gold/15 text-chocobo-gold hover:bg-chocobo-gold/25'
                            : 'border-orange-400/35 bg-orange-400/10 text-orange-300 hover:bg-orange-400/20'
                        }`}
                      >
                        <span>{isTcgLink ? 'TCGplayer' : 'eBay'}</span>
                        <span aria-hidden="true">→</span>
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* Buy Now Affiliate Strip */}
        <section className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/80 p-5 sm:p-6 space-y-4">
          <aside
            aria-label="Affiliate disclosure"
            className="rounded-lg border border-chocobo-gold/15 bg-chocobo-dark/60 px-3.5 py-2.5 text-[11px] leading-relaxed text-chocobo-light/70"
          >
            {disclosureShort}
          </aside>
          <h2 className="font-display text-lg font-bold text-chocobo-gold">
            Compare Live Listings (Paid Links)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {tcgUrl && (
              <a
                href={tcgUrl}
                target="_blank"
                rel="noopener noreferrer sponsored"
                className="flex min-h-[44px] items-center justify-between rounded-lg border border-chocobo-gold/35 bg-chocobo-gold/10 px-4 py-3 text-sm font-semibold text-chocobo-gold hover:bg-chocobo-gold/20 transition-colors"
              >
                <span>Shop on TCGplayer</span>
                <span className="tabular-nums">
                  {formatCentsUsd(tcgBuyAnchorCents)} →
                </span>
              </a>
            )}

            <a
              href={ebayUrl}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="flex min-h-[44px] items-center justify-between rounded-lg border border-orange-400/35 bg-orange-400/10 px-4 py-3 text-sm font-semibold text-orange-300 hover:bg-orange-400/20 transition-colors"
            >
              <span>Shop on eBay</span>
              <span className="tabular-nums">
                {product.latestEbayMarketCents
                  ? `${formatCentsUsd(product.latestEbayMarketCents)} →`
                  : 'View Listings →'}
              </span>
            </a>

            <a
              href={amazonUrl}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="flex min-h-[44px] items-center justify-between rounded-lg border border-white/20 bg-white/5 px-4 py-3 text-sm font-semibold text-chocobo-light hover:border-chocobo-gold/40 hover:text-chocobo-gold transition-colors"
            >
              <span>Check Amazon</span>
              <span>View Live Price →</span>
            </a>
          </div>
        </section>
      </main>
    </div>
  );
}
