import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import SealedPriceChart from '@/components/SealedPriceChart';
import {
  buildEbayAffiliateSearchUrl,
  getAffiliateDisclosureBanner,
  getAffiliateDisclosureShort,
} from '@/lib/affiliate';
import {
  buildAmazonSealedSearchUrl,
  buildTcgplayerAffiliateProductUrl,
  formatCentsUsd,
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
    return { title: `Box Not Found | ${SITE_BRAND_NAME}` };
  }
  const { product } = detail;
  const priceStr = formatCentsUsd(product.latestTcgMarketCents ?? product.latestEbayMarketCents);
  const title = `${product.name} Price History (${priceStr}) | ${SITE_BRAND_NAME}`;
  const description = `Track daily TCGplayer Market (${formatCentsUsd(product.latestTcgMarketCents)}) and eBay Sold (${formatCentsUsd(product.latestEbayMarketCents)}) price history, per-pack cost, and 30-day trends for ${product.name}.`;
  const url = `${getSiteUrl()}/boxes/${product.slug}`;

  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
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

  const { product, chartPoints, siblings, milestones, math } = detail;
  const baseUrl = getSiteUrl();
  const disclosureBanner = getAffiliateDisclosureBanner(['Amazon', 'eBay', 'TCGplayer']);
  const disclosureShort = getAffiliateDisclosureShort(['Amazon', 'eBay', 'TCGplayer']);

  const ebayUrl = buildEbayAffiliateSearchUrl(`MTG ${product.name}`, {
    customId: `box-${product.slug.slice(0, 56)}`,
  });
  const tcgUrl = product.tcgplayerProductId
    ? buildTcgplayerAffiliateProductUrl(product.tcgplayerProductId)
    : null;
  const amazonUrl = buildAmazonSealedSearchUrl(product.name);

  const primaryCents = product.latestTcgMarketCents ?? product.latestEbayMarketCents;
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
      <aside
        aria-label="Affiliate disclosure"
        className="border-b border-chocobo-gold/15 bg-chocobo-surface/90 px-4 py-2 text-center text-[11px] leading-relaxed text-chocobo-light/70"
      >
        <span className="font-semibold text-chocobo-gold">Affiliate Disclosure:</span>{' '}
        {disclosureBanner}
      </aside>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 py-8 space-y-6">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />

        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-chocobo-light/60">
          <Link href="/boxes" className="hover:text-chocobo-gold transition-colors">
            ← All Collector Boxes
          </Link>
          <span>/</span>
          <span className="text-chocobo-light/85">{product.setName}</span>
          <span>/</span>
          <span className="text-chocobo-gold">{SEALED_PRODUCT_TYPE_LABELS[product.productType]}</span>
        </nav>

        {/* Hero Summary Card */}
        <section className="rounded-xl border border-chocobo-gold/25 bg-chocobo-surface/85 p-5 sm:p-6">
          <div className="flex flex-col md:flex-row gap-6 items-start">
            <div className="h-36 w-36 sm:h-44 sm:w-44 shrink-0 overflow-hidden rounded-xl border border-chocobo-gold/25 bg-chocobo-dark/80 flex items-center justify-center p-2">
              {product.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={product.imageUrl}
                  alt={product.name}
                  className="h-full w-full object-contain"
                />
              ) : (
                <span className="font-mono text-lg text-chocobo-gold/70">{product.setCode}</span>
              )}
            </div>

            <div className="flex-1 min-w-0 space-y-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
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
                  {product.releaseDate && (
                    <span className="text-chocobo-light/55">Released {product.releaseDate}</span>
                  )}
                </div>

                <h1 className="font-serif text-2xl sm:text-3xl font-bold text-chocobo-gold">
                  {product.name}
                </h1>
              </div>

              {/* Dual-Source Prices */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-chocobo-gold/30 bg-chocobo-dark/80 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-chocobo-light/55">
                    TCGplayer Market
                  </div>
                  <div className="mt-1 font-serif text-xl sm:text-2xl font-bold text-chocobo-gold tabular-nums">
                    {formatCentsUsd(product.latestTcgMarketCents)}
                  </div>
                  {product.latestTcgLowCents && (
                    <div className="mt-0.5 text-[11px] text-chocobo-light/55 tabular-nums">
                      Low: {formatCentsUsd(product.latestTcgLowCents)}
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-orange-400/25 bg-chocobo-dark/80 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-chocobo-light/55">
                    eBay Sold (PC)
                  </div>
                  <div className="mt-1 font-serif text-xl sm:text-2xl font-bold text-orange-300 tabular-nums">
                    {formatCentsUsd(product.latestEbayMarketCents)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-chocobo-light/55 tabular-nums">
                    {product.latestSalesVolume !== null
                      ? `Vol: ${product.latestSalesVolume} tracked sales`
                      : 'PriceCharting benchmark'}
                  </div>
                </div>

                <div className="rounded-lg border border-chocobo-gold/15 bg-chocobo-dark/80 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-chocobo-light/55">
                    Implied / Pack
                  </div>
                  <div className="mt-1 font-serif text-xl sm:text-2xl font-bold text-chocobo-light tabular-nums">
                    {formatCentsUsd(math.pricePerPackCents)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-chocobo-light/55">
                    {math.boxVsPackSavingsPct !== null
                      ? `${math.boxVsPackSavingsPct > 0 ? `${math.boxVsPackSavingsPct}% below` : `${Math.abs(math.boxVsPackSavingsPct)}% above`} loose pack`
                      : `${product.packsPerUnit} pack${product.packsPerUnit === 1 ? '' : 's'} / unit`}
                  </div>
                </div>

                <div className="rounded-lg border border-chocobo-gold/15 bg-chocobo-dark/80 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-chocobo-light/55">
                    Tracked Range
                  </div>
                  <div className="mt-1 text-sm font-semibold text-chocobo-light tabular-nums">
                    H: {formatCentsUsd(product.allTimeHighCents)}
                  </div>
                  <div className="mt-0.5 text-sm text-chocobo-light/65 tabular-nums">
                    L: {formatCentsUsd(product.allTimeLowCents)}
                  </div>
                </div>
              </div>

              {/* Delta Strip */}
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                <DeltaPill label="7D Change" pct={product.change7dPct} />
                <DeltaPill label="30D Change" pct={product.change30dPct} />
                <DeltaPill label="90D Change" pct={product.change90dPct} />
                <div className="rounded-lg border border-chocobo-gold/15 bg-chocobo-dark/70 px-3 py-2 col-span-3 sm:col-span-1">
                  <div className="text-[10px] uppercase tracking-wider text-chocobo-light/50">
                    TCG vs eBay
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-chocobo-light tabular-nums">
                    {math.tcgVsEbaySpreadPct !== null
                      ? `${math.tcgVsEbaySpreadPct > 0 ? '+' : ''}${math.tcgVsEbaySpreadPct.toFixed(1)}%`
                      : '—'}
                  </div>
                </div>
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
                      className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'border-chocobo-gold bg-chocobo-gold text-chocobo-dark'
                          : 'border-chocobo-gold/20 bg-chocobo-dark/60 text-chocobo-light/80 hover:border-chocobo-gold/50 hover:text-chocobo-gold'
                      }`}
                    >
                      <span>
                        {SEALED_PRODUCT_TYPE_LABELS[sib.productType]}
                        {sib.language !== 'en' ? ` (${SEALED_LANGUAGE_LABELS[sib.language]})` : ''}
                        {sib.edition === 'special_edition' ? ' · Special Ed.' : ''}
                      </span>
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
              <div className="text-[11px] font-semibold uppercase tracking-wider text-chocobo-gold">
                Linked Serialized Chase Ledger
              </div>
              <p className="text-sm text-chocobo-light/85">
                Track every verified serialized pull, grading census, and realized sale inside{' '}
                <span className="font-semibold text-chocobo-gold">{product.trackerName}</span>.
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              <Link
                href={`/${product.trackerSlug}`}
                className="rounded-lg bg-chocobo-gold px-4 py-2 text-xs font-semibold text-chocobo-dark hover:bg-chocobo-gold/90 transition-colors"
              >
                Open Tracker →
              </Link>
              <Link
                href={`/${product.trackerSlug}/stats`}
                className="rounded-lg border border-chocobo-gold/35 px-4 py-2 text-xs font-semibold text-chocobo-gold hover:bg-chocobo-gold/10 transition-colors"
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
              <h2 className="font-serif text-xl font-bold text-chocobo-gold">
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

        {/* Buy Now Affiliate Strip */}
        <section className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/80 p-5 sm:p-6 space-y-4">
          <h2 className="font-serif text-lg font-bold text-chocobo-gold">
            Compare Live Listings (Paid Links)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {tcgUrl && (
              <a
                href={tcgUrl}
                target="_blank"
                rel="noopener noreferrer sponsored"
                className="flex items-center justify-between rounded-lg border border-chocobo-gold/35 bg-chocobo-gold/10 px-4 py-3 text-sm font-semibold text-chocobo-gold hover:bg-chocobo-gold/20 transition-colors"
              >
                <span>Shop on TCGplayer</span>
                <span className="tabular-nums">
                  {formatCentsUsd(product.latestTcgMarketCents)} →
                </span>
              </a>
            )}

            <a
              href={ebayUrl}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="flex items-center justify-between rounded-lg border border-orange-400/35 bg-orange-400/10 px-4 py-3 text-sm font-semibold text-orange-300 hover:bg-orange-400/20 transition-colors"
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
              className="flex items-center justify-between rounded-lg border border-white/20 bg-white/5 px-4 py-3 text-sm font-semibold text-chocobo-light hover:border-chocobo-gold/40 hover:text-chocobo-gold transition-colors"
            >
              <span>Check Amazon</span>
              <span>View Live Price →</span>
            </a>
          </div>
          <p className="text-[11px] leading-relaxed text-chocobo-light/55">{disclosureShort}</p>
        </section>
      </main>
    </div>
  );
}
