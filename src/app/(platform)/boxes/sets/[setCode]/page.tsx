import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import BoxWatchStarButton from '@/components/BoxWatchStarButton';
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
  formatCentsUsd,
  formatSiblingVariantLabel,
  getPrintStatus,
  isSerializedCardName,
  resolveSetQueryAlias,
  SEALED_LANGUAGE_LABELS,
  SEALED_PRODUCT_TYPE_LABELS,
} from '@/lib/sealed-pricing';
import {
  getSealedSetByCode,
  listSealedSetsSummary,
  type SealedProductRecord,
} from '@/lib/sealed-store';
import { getSiteUrl, SITE_BRAND_NAME } from '@/lib/site-config';

export const revalidate = 3600;

interface PageProps {
  params: Promise<{ setCode: string }>;
}

export async function generateStaticParams() {
  try {
    const sets = await listSealedSetsSummary();
    return sets.map((s) => ({ setCode: s.setSlug }));
  } catch {
    return [];
  }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { setCode } = await params;
  const aliasCode = resolveSetQueryAlias(setCode);
  const detail =
    (await getSealedSetByCode(setCode)) ??
    (aliasCode ? await getSealedSetByCode(aliasCode) : null);
  if (!detail) {
    return { title: 'MTG Set Not Found' };
  }

  const collectorPrice = detail.collectorBox
    ? formatCentsUsd(
        detail.collectorBox.latestTcgMarketCents ?? detail.collectorBox.latestEbayMarketCents
      )
    : null;
  const boosterLabel = detail.boosterBox
    ? SEALED_PRODUCT_TYPE_LABELS[detail.boosterBox.productType]
    : 'Booster Box';
  const boosterPrice = detail.boosterBox
    ? formatCentsUsd(
        detail.boosterBox.latestTcgMarketCents ?? detail.boosterBox.latestEbayMarketCents
      )
    : null;

  const title = detail.collectorBox
    ? `${detail.setName} (${detail.setCode}) Booster Box Prices — Collector vs ${boosterLabel}`
    : `${detail.setName} (${detail.setCode}) Booster Box Prices & Set Matrix`;
  const description = `Live ${detail.setName} (${detail.setCode}) sealed MTG prices: ${
    collectorPrice ? `Collector Box ${collectorPrice}, ` : ''
  }${boosterPrice ? `${boosterLabel} ${boosterPrice}, ` : ''}TCGplayer Low floors, eBay Sold comps, per-pack math, and top chase cards across ${detail.skuCount} tracked SKUs.`;
  const canonicalUrl = `${getSiteUrl()}/boxes/sets/${detail.setSlug}`;

  return {
    title,
    description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title: `${title} | ${SITE_BRAND_NAME}`,
      description,
      url: canonicalUrl,
      images: [
        {
          url: `/api/og?view=set&code=${encodeURIComponent(detail.setCode)}`,
          width: 1200,
          height: 630,
          alt: `${detail.setName} (${detail.setCode}) Sealed Booster Box Prices`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${title} | ${SITE_BRAND_NAME}`,
      description,
      images: [`/api/og?view=set&code=${encodeURIComponent(detail.setCode)}`],
    },
  };
}

function buildSkuAffiliateUrls(p: SealedProductRecord, subId: string) {
  const ebayQuerySuffix =
    p.productType === 'collector_box' ||
    p.productType === 'play_box' ||
    p.productType === 'set_box' ||
    p.productType === 'draft_box'
      ? ' -empty -case -pack'
      : p.productType === 'gift_bundle'
        ? ' -empty -case'
        : '';
  const tcgUrl = p.tcgplayerProductId
    ? buildTcgplayerAffiliateProductUrl(p.tcgplayerProductId, { subId1: subId })
    : buildTcgplayerAffiliateSearchUrl(p.name, { subId1: subId });
  const ebayUrl = buildEbayAffiliateSearchUrl(`MTG ${p.name}${ebayQuerySuffix}`, {
    customId: `${subId}-${p.slug}`.slice(0, 62),
  });
  const amazonUrl = buildAmazonSealedSearchUrl(p.name);
  return { tcgUrl, ebayUrl, amazonUrl };
}

export default async function SetSealedHubPage({ params }: PageProps) {
  const { setCode } = await params;
  const detail = await getSealedSetByCode(setCode);
  if (!detail) {
    const aliasCode = resolveSetQueryAlias(setCode);
    if (aliasCode) {
      const aliased = await getSealedSetByCode(aliasCode);
      if (aliased) {
        permanentRedirect(`/boxes/sets/${aliased.setSlug}`);
      }
    }
    notFound();
  }

  if (setCode !== detail.setSlug) {
    permanentRedirect(`/boxes/sets/${detail.setSlug}`);
  }

  const baseUrl = getSiteUrl();
  const canonicalUrl = `${baseUrl}/boxes/sets/${detail.setSlug}`;
  const disclosureShort = getAffiliateDisclosureShort(['Amazon', 'eBay', 'TCGplayer']);

  const collectorPrice = detail.collectorBox
    ? (detail.collectorBox.latestTcgMarketCents ?? detail.collectorBox.latestEbayMarketCents)
    : null;
  const boosterPrice = detail.boosterBox
    ? (detail.boosterBox.latestTcgMarketCents ?? detail.boosterBox.latestEbayMarketCents)
    : null;
  const boosterLabel = detail.boosterBox
    ? SEALED_PRODUCT_TYPE_LABELS[detail.boosterBox.productType]
    : 'Booster Box';

  const compareSlugs = detail.products
    .filter(
      (p) =>
        p.language === 'en' &&
        (p.productType === 'collector_box' ||
          p.productType === 'play_box' ||
          p.productType === 'set_box' ||
          p.productType === 'draft_box' ||
          p.productType === 'gift_bundle')
    )
    .slice(0, 4)
    .map((p) => p.slug);
  const compareHref =
    compareSlugs.length > 0
      ? `/boxes/compare?boxes=${encodeURIComponent(compareSlugs.join(','))}`
      : '/boxes/compare';

  const setMarkdownTable = [
    `**${detail.setName.replace(/\|/g, '\\|')} (${detail.setCode}) — Sealed Box & Pack Prices (USD)**`,
    '',
    '| SKU | Packs | TCG Market | TCG Low | eBay Sold | $/Pack |',
    '| :--- | ---: | ---: | ---: | ---: | ---: |',
    ...detail.products.map((p) => {
      const primary = p.latestTcgMarketCents ?? p.latestEbayMarketCents;
      const perPack = primary && p.packsPerUnit > 0 ? Math.round(primary / p.packsPerUnit) : null;
      return `| ${formatSiblingVariantLabel(p).replace(/\|/g, '\\|')} | ${p.packsPerUnit} | ${formatCentsUsd(p.latestTcgMarketCents)} | ${formatCentsUsd(p.latestTcgLowCents)} | ${formatCentsUsd(p.latestEbayMarketCents)} | ${formatCentsUsd(perPack)} |`;
    }),
    '',
    `Source & historical charts: ${canonicalUrl}`,
  ].join('\n');

  const printStatus = getPrintStatus(detail.releaseDate);
  const printStatusLabel =
    printStatus === 'pre_release'
      ? 'Upcoming Pre-Release'
      : printStatus === 'recent'
        ? 'Recent Print Window'
        : 'Out-of-Print / Post-Rotation Era';

  const seCollectorPrice = detail.specialEditionCollectorBox
    ? (detail.specialEditionCollectorBox.latestTcgMarketCents ??
      detail.specialEditionCollectorBox.latestEbayMarketCents)
    : null;
  const draftBoxPrice = detail.draftBox
    ? (detail.draftBox.latestTcgMarketCents ?? detail.draftBox.latestEbayMarketCents)
    : null;

  const faqItems: Array<{ q: string; a: string }> = [
    detail.collectorBox
      ? {
          q: `How much is a Magic: The Gathering ${detail.setName} Collector Booster Box?`,
          a: `The ${detail.collectorBox.name} currently tracks at ${formatCentsUsd(collectorPrice)} USD market (${
            detail.collectorBox.latestTcgLowCents
              ? `TCGplayer Low floor ${formatCentsUsd(detail.collectorBox.latestTcgLowCents)}`
              : 'dual-source tracked'
          }${
            detail.collectorBox.latestEbayMarketCents
              ? `, eBay Sold avg ${formatCentsUsd(detail.collectorBox.latestEbayMarketCents)}`
              : ''
          }), or roughly ${formatCentsUsd(
            collectorPrice && detail.collectorBox.packsPerUnit > 0
              ? Math.round(collectorPrice / detail.collectorBox.packsPerUnit)
              : null
          )} per pack across ${detail.collectorBox.packsPerUnit} Collector Boosters.${
            detail.specialEditionCollectorBox && seCollectorPrice
              ? ` The separate ${detail.specialEditionCollectorBox.name} trades at ${formatCentsUsd(seCollectorPrice)} market.`
              : ''
          }`,
        }
      : {
          q: `How much is a Magic: The Gathering ${detail.setName} ${boosterLabel}?`,
          a: detail.boosterBox && boosterPrice
            ? `${detail.setName} (${detail.setCode}) was released without a Collector Booster Box; the flagship ${detail.boosterBox.name} currently tracks at ${formatCentsUsd(boosterPrice)} USD market (${
                detail.boosterBox.latestTcgLowCents
                  ? `TCGplayer Low floor ${formatCentsUsd(detail.boosterBox.latestTcgLowCents)}`
                  : 'dual-source tracked'
              }), or roughly ${formatCentsUsd(
                detail.boosterBox.packsPerUnit > 0
                  ? Math.round(boosterPrice / detail.boosterBox.packsPerUnit)
                  : null
              )} per pack across ${detail.boosterBox.packsPerUnit} boosters.`
            : `${detail.setName} currently tracks ${detail.skuCount} sealed SKUs in USD on ${SITE_BRAND_NAME}; see the comparison matrix above for live market and floor pricing.`,
        },
    ...(detail.collectorBox && detail.boosterBox && collectorPrice && boosterPrice
      ? [
          {
            q: `How does the ${detail.setName} Collector Box compare to the ${boosterLabel}?`,
            a: `A ${detail.setName} Collector Booster Box (${formatCentsUsd(collectorPrice)}, ${detail.collectorBox.packsPerUnit} packs) trades at ${
              detail.collectorToBoosterRatio?.toFixed(1) ?? '—'
            }× the price of a ${detail.setName} ${boosterLabel} (${formatCentsUsd(boosterPrice)}, ${detail.boosterBox.packsPerUnit} packs). Collector Boosters concentrate exclusive foil treatments${
              detail.hasSerializedCards ? ' and serialized chase cards' : ''
            }, whereas ${
              detail.boosterBox.productType === 'set_box'
                ? `Set Boxes (${formatCentsUsd(Math.round(boosterPrice / detail.boosterBox.packsPerUnit))}/pack) are tuned for casual pack cracking rather than Limited play${
                    detail.draftBox && draftBoxPrice
                      ? ` — choose the ${detail.setName} Draft Box (${formatCentsUsd(draftBoxPrice)}) for 8-player Booster Draft`
                      : ''
                  }.`
                : `${boosterLabel} displays provide lower cost per pack (${formatCentsUsd(
                    Math.round(boosterPrice / detail.boosterBox.packsPerUnit)
                  )}/pack) for Limited draft and play.`
            }`,
          },
        ]
      : []),
    {
      q: `Does ${detail.setName} (${detail.setCode}) contain serialized cards?`,
      a:
        detail.setCode === 'LTR'
          ? `Yes, split across two distinct Collector releases: June 2023 Standard Collector Boxes carried serialized Elven (/300), Dwarven (/700), and Human (/900) Sol Rings (plus the 1/1 One Ring, already pulled), while November 2023 Special Edition Holiday Collector Boxes exclusively carry serialized Silver-Foil Poster cards (/100)${
              detail.trackerProgress && detail.trackerName
                ? `, with ${detail.trackerProgress.foundCount} of ${detail.trackerProgress.totalCount} Poster One Rings verified inside ${detail.trackerName}`
                : ''
            }.`
          : detail.hasSerializedCards
            ? `Yes — English Collector Boosters in ${detail.setName} feature serialized chase cards${
                detail.serializedNote ? ` (${detail.serializedNote})` : ''
              }.${
                detail.trackerProgress && detail.trackerName
                  ? ` ${SITE_BRAND_NAME} has verified ${detail.trackerProgress.foundCount} of ${detail.trackerProgress.totalCount} copies inside ${detail.trackerName}.`
                  : ''
              }`
            : `No — ${detail.setName} (${detail.setCode}) is not flagged with numbered serialized headliner cards in our catalog; value is driven by borderless, showcase, and foil chase singles.`,
    },
    ...(detail.topHits.length > 0
      ? [
          {
            q: `What are the top chase cards in ${detail.setName}?`,
            a: `The highest-value tracked singles in ${detail.setName} include ${detail.topHits
              .slice(0, 4)
              .map((h) => `${h.name} (${formatCentsUsd(h.marketCents)})`)
              .join(', ')}.`,
          },
        ]
      : []),
  ];

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name: `${detail.setName} (${detail.setCode}) Sealed Booster Box Prices`,
        url: canonicalUrl,
        numberOfItems: detail.products.length,
      },
      {
        '@type': 'ItemList',
        name: `${detail.setName} Sealed Products`,
        numberOfItems: detail.products.length,
        itemListElement: detail.products.map((p, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          url: `${baseUrl}/boxes/${p.slug}`,
          name: p.name,
        })),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Sealed Boxes', item: `${baseUrl}/boxes` },
          { '@type': 'ListItem', position: 2, name: 'Sets', item: `${baseUrl}/boxes/sets` },
          {
            '@type': 'ListItem',
            position: 3,
            name: `${detail.setName} (${detail.setCode})`,
            item: canonicalUrl,
          },
        ],
      },
      {
        '@type': 'FAQPage',
        mainEntity: faqItems.map((item) => ({
          '@type': 'Question',
          name: item.q,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.a,
          },
        })),
      },
    ],
  };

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
          className="flex flex-wrap items-center gap-2 text-xs text-chocobo-light/65"
        >
          <Link
            href="/boxes"
            className="inline-flex min-h-[36px] items-center hover:text-chocobo-gold transition-colors"
          >
            ← All Sealed Boxes
          </Link>
          <span>/</span>
          <Link
            href="/boxes/sets"
            className="inline-flex min-h-[36px] items-center hover:text-chocobo-gold transition-colors"
          >
            All Sets
          </Link>
          <span>/</span>
          <span className="text-chocobo-gold font-semibold">
            {detail.setName} ({detail.setCode})
          </span>
        </nav>

        {/* Set Hero Bento */}
        <section className="neon-bento rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="neon-recessed h-20 w-20 sm:h-24 sm:w-24 shrink-0 overflow-hidden rounded-xl flex items-center justify-center p-2">
                {detail.heroImageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={detail.heroImageUrl}
                    alt={detail.setName}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <span className="font-mono text-base font-bold text-chocobo-gold">
                    {detail.setCode}
                  </span>
                )}
              </div>

              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="rounded border border-chocobo-gold/40 bg-chocobo-gold/10 px-2 py-0.5 font-mono font-semibold text-chocobo-gold">
                    {detail.setCode}
                  </span>
                  <span className="rounded border border-white/15 bg-white/5 px-2 py-0.5 text-chocobo-light/85">
                    {printStatusLabel}
                  </span>
                  {detail.isUniversesBeyond ? (
                    <Link
                      href="/boxes?tag=ub"
                      className="rounded border border-orange-400/40 bg-orange-400/15 px-2 py-0.5 font-semibold text-orange-200 hover:bg-orange-400/25"
                    >
                      Universes Beyond
                    </Link>
                  ) : null}
                  {detail.hasSerializedCards ? (
                    <Link
                      href="/boxes?tag=serialized"
                      className="rounded border border-purple-400/40 bg-purple-400/15 px-2 py-0.5 font-semibold text-purple-200 hover:bg-purple-400/25"
                    >
                      Serialized{detail.serializedNote ? ` · ${detail.serializedNote}` : ''}
                    </Link>
                  ) : null}
                  <span className="rounded border border-white/15 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-chocobo-muted">
                    USD
                  </span>
                  {detail.releaseDate ? (
                    <span className="text-chocobo-muted font-mono text-[11px]">
                      {printStatus === 'pre_release' ? 'Releases' : 'Released'} {detail.releaseDate}
                    </span>
                  ) : null}
                </div>

                <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold text-white tracking-tight">
                  {detail.setName} Sealed Box Prices
                </h1>
                <p className="text-xs sm:text-sm text-chocobo-muted max-w-2xl">
                  Side-by-side market prices, TCGplayer Low buy floors, eBay Sold comps, and
                  per-pack economics across all {detail.skuCount} tracked {detail.setName} sealed
                  products.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link
                href={compareHref}
                className="inline-flex min-h-[38px] items-center justify-center rounded-full neon-pill-ember px-4 py-1.5 text-xs font-semibold hover:opacity-95"
              >
                Compare {detail.setCode} Charts →
              </Link>
              <ShareMarketCiteButton
                markdownText={setMarkdownTable}
                shareUrl={canonicalUrl}
                placement={`set-hub-${detail.setSlug}`}
                label="Copy Set Price Table"
              />
            </div>
          </div>

          {/* 4-Card Set Summary Telemetry */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="neon-recessed rounded-xl p-3.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                Collector Booster Box
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-white tabular-nums">
                {formatCentsUsd(collectorPrice)}
              </div>
              <div className="mt-1 font-mono text-[11px] text-sky-300 tabular-nums">
                {detail.collectorBox?.latestTcgLowCents
                  ? `TCG Low ${formatCentsUsd(detail.collectorBox.latestTcgLowCents)}${
                      seCollectorPrice ? ` · SE ${formatCentsUsd(seCollectorPrice)}` : ''
                    }`
                  : detail.collectorBox
                    ? `${detail.collectorBox.packsPerUnit} packs`
                    : 'Not issued for set'}
              </div>
            </div>

            <div className="neon-recessed rounded-xl p-3.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                {boosterLabel}
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-white tabular-nums">
                {formatCentsUsd(boosterPrice)}
              </div>
              <div className="mt-1 font-mono text-[11px] text-sky-300 tabular-nums">
                {detail.boosterBox?.latestTcgLowCents
                  ? `TCG Low ${formatCentsUsd(detail.boosterBox.latestTcgLowCents)}`
                  : detail.boosterBox
                    ? `${detail.boosterBox.packsPerUnit} packs`
                    : 'Collector-only set'}
              </div>
            </div>

            <div className="neon-recessed rounded-xl p-3.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                Collector / Booster Ratio
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-chocobo-gold tabular-nums">
                {detail.collectorToBoosterRatio !== null
                  ? `${detail.collectorToBoosterRatio.toFixed(1)}×`
                  : '—'}
              </div>
              <div className="mt-1 font-mono text-[11px] text-chocobo-muted">
                {detail.giftBundle
                  ? `Bundle ${formatCentsUsd(
                      detail.giftBundle.latestTcgMarketCents ??
                        detail.giftBundle.latestEbayMarketCents
                    )}`
                  : 'Display box multiple'}
              </div>
            </div>

            <div className="neon-recessed rounded-xl p-3.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                Tracked Set SKUs
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-white tabular-nums">
                {detail.skuCount}
              </div>
              <div className="mt-1 font-mono text-[11px] text-chocobo-muted tabular-nums">
                {detail.lastSyncedAt ? `Synced ${detail.lastSyncedAt.slice(0, 10)}` : 'USD Daily'}
              </div>
            </div>
          </div>
        </section>

        {/* Proximate Affiliate Disclosure */}
        <aside
          aria-label="Affiliate disclosure"
          className="neon-recessed rounded-xl px-4 py-2.5 text-[11px] leading-relaxed text-chocobo-muted"
        >
          {disclosureShort}
        </aside>

        {/* Complete Set Sealed SKU Comparison Matrix */}
        <section className="neon-bento rounded-2xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-xl font-bold text-white">
                All {detail.setName} Sealed SKUs Compared
              </h2>
              <p className="text-xs text-chocobo-muted">
                Click any SKU for full historical charts, ATL→ATH range position, and seller net
                payout math.
              </p>
            </div>
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-white/10 font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                  <th className="py-2.5 pr-3">Product / Variant</th>
                  <th className="py-2.5 px-2 text-right">Packs</th>
                  <th className="py-2.5 px-2 text-right">TCG Market</th>
                  <th className="py-2.5 px-2 text-right">TCG Low</th>
                  <th className="py-2.5 px-2 text-right">eBay Sold</th>
                  <th className="py-2.5 px-2 text-right">$/Pack</th>
                  <th className="py-2.5 px-2 text-right">30D</th>
                  <th className="py-2.5 pl-3 text-right">Buy / Watch</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] tabular-nums">
                {detail.products.map((p) => {
                  const primary = p.latestTcgMarketCents ?? p.latestEbayMarketCents;
                  const perPack =
                    primary && p.packsPerUnit > 0 ? Math.round(primary / p.packsPerUnit) : null;
                  const { tcgUrl, ebayUrl, amazonUrl } = buildSkuAffiliateUrls(
                    p,
                    `set-${detail.setSlug}`
                  );
                  const c30 = p.change30dPct;

                  return (
                    <tr key={p.id} className="hover:bg-white/[0.025] transition-colors">
                      <td className="py-3 pr-3">
                        <Link
                          href={`/boxes/${p.slug}`}
                          className="font-semibold text-white hover:text-chocobo-gold transition-colors block"
                        >
                          {formatSiblingVariantLabel(p)}
                        </Link>
                        <div className="text-[11px] text-chocobo-muted">
                          {p.name} · {SEALED_LANGUAGE_LABELS[p.language]}
                        </div>
                      </td>
                      <td className="py-3 px-2 text-right font-mono text-chocobo-muted">
                        {p.packsPerUnit}
                      </td>
                      <td className="py-3 px-2 text-right font-bold text-white">
                        {formatCentsUsd(p.latestTcgMarketCents)}
                      </td>
                      <td className="py-3 px-2 text-right font-mono text-sky-300">
                        {formatCentsUsd(p.latestTcgLowCents)}
                      </td>
                      <td className="py-3 px-2 text-right font-mono text-emerald-300">
                        {formatCentsUsd(p.latestEbayMarketCents)}
                      </td>
                      <td className="py-3 px-2 text-right font-mono text-white/90">
                        {formatCentsUsd(perPack)}
                      </td>
                      <td
                        className={`py-3 px-2 text-right font-mono font-semibold ${
                          c30 === null
                            ? 'text-white/30'
                            : c30 > 0
                              ? 'text-emerald-300'
                              : c30 < 0
                                ? 'text-rose-300'
                                : 'text-chocobo-muted'
                        }`}
                      >
                        {c30 === null ? '—' : `${c30 > 0 ? '+' : ''}${c30.toFixed(1)}%`}
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <TrackedAffiliateLink
                            href={tcgUrl}
                            merchant="tcgplayer"
                            placement={`set-${detail.setSlug}`}
                            slug={p.slug}
                            setCode={p.setCode}
                            productType={p.productType}
                            priceCents={p.latestTcgLowCents ?? p.latestTcgMarketCents}
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-full neon-pill-ember px-2.5 py-1 text-[11px] font-semibold hover:opacity-95"
                          >
                            <span>TCG</span>
                            <span aria-hidden="true">↗</span>
                          </TrackedAffiliateLink>
                          <TrackedAffiliateLink
                            href={ebayUrl}
                            merchant="ebay"
                            placement={`set-${detail.setSlug}`}
                            slug={p.slug}
                            setCode={p.setCode}
                            productType={p.productType}
                            priceCents={p.latestEbayMarketCents}
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
                          >
                            <span>eBay</span>
                            <span aria-hidden="true">↗</span>
                          </TrackedAffiliateLink>
                          <TrackedAffiliateLink
                            href={amazonUrl}
                            merchant="amazon"
                            placement={`set-${detail.setSlug}`}
                            slug={p.slug}
                            setCode={p.setCode}
                            productType={p.productType}
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.04] px-2 py-1 text-[11px] font-semibold text-chocobo-muted hover:text-white"
                          >
                            <span>Amz</span>
                            <span aria-hidden="true">↗</span>
                          </TrackedAffiliateLink>
                          <BoxWatchStarButton slug={p.slug} productName={p.name} compact />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Responsive SKU Stack (zero horizontal table scroll on phones) */}
          <div className="md:hidden space-y-2.5">
            {detail.products.map((p) => {
              const primary = p.latestTcgMarketCents ?? p.latestEbayMarketCents;
              const perPack =
                primary && p.packsPerUnit > 0 ? Math.round(primary / p.packsPerUnit) : null;
              const { tcgUrl, ebayUrl, amazonUrl } = buildSkuAffiliateUrls(
                p,
                `set-${detail.setSlug}-m`
              );
              const c30 = p.change30dPct;

              return (
                <article key={p.id} className="neon-recessed rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={`/boxes/${p.slug}`}
                        className="text-sm font-semibold text-white hover:text-chocobo-gold transition-colors block"
                      >
                        {formatSiblingVariantLabel(p)}
                      </Link>
                      <div className="mt-0.5 text-[11px] text-chocobo-muted">
                        {p.packsPerUnit} packs · {SEALED_LANGUAGE_LABELS[p.language]}
                        {c30 !== null ? (
                          <span
                            className={`ml-1.5 font-mono font-semibold ${
                              c30 > 0
                                ? 'text-emerald-300'
                                : c30 < 0
                                  ? 'text-rose-300'
                                  : 'text-chocobo-muted'
                            }`}
                          >
                            ({c30 > 0 ? '+' : ''}
                            {c30.toFixed(1)}% 30D)
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <BoxWatchStarButton slug={p.slug} productName={p.name} compact />
                  </div>

                  <div className="grid grid-cols-3 gap-2 border-t border-white/[0.06] pt-2 text-xs tabular-nums">
                    <div>
                      <div className="font-mono text-[10px] text-chocobo-muted">TCG Market</div>
                      <div className="font-bold text-white">
                        {formatCentsUsd(p.latestTcgMarketCents)}
                      </div>
                      {p.latestTcgLowCents ? (
                        <div className="font-mono text-[10px] text-sky-300">
                          Low {formatCentsUsd(p.latestTcgLowCents)}
                        </div>
                      ) : null}
                    </div>
                    <div>
                      <div className="font-mono text-[10px] text-chocobo-muted">eBay Sold</div>
                      <div className="font-semibold text-emerald-300">
                        {formatCentsUsd(p.latestEbayMarketCents)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-[10px] text-chocobo-muted">$/Pack</div>
                      <div className="font-semibold text-white/90">{formatCentsUsd(perPack)}</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <TrackedAffiliateLink
                      href={tcgUrl}
                      merchant="tcgplayer"
                      placement={`set-${detail.setSlug}-m`}
                      slug={p.slug}
                      setCode={p.setCode}
                      productType={p.productType}
                      priceCents={p.latestTcgLowCents ?? p.latestTcgMarketCents}
                      className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-full neon-pill-ember px-3 py-1 text-xs font-semibold hover:opacity-95"
                    >
                      <span>TCGplayer</span>
                      <span aria-hidden="true">↗</span>
                    </TrackedAffiliateLink>
                    <TrackedAffiliateLink
                      href={ebayUrl}
                      merchant="ebay"
                      placement={`set-${detail.setSlug}-m`}
                      slug={p.slug}
                      setCode={p.setCode}
                      productType={p.productType}
                      priceCents={p.latestEbayMarketCents}
                      className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
                    >
                      <span>eBay</span>
                      <span aria-hidden="true">↗</span>
                    </TrackedAffiliateLink>
                    <TrackedAffiliateLink
                      href={amazonUrl}
                      merchant="amazon"
                      placement={`set-${detail.setSlug}-m`}
                      slug={p.slug}
                      setCode={p.setCode}
                      productType={p.productType}
                      className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.04] px-3 py-1 text-xs font-semibold text-chocobo-muted hover:text-white"
                    >
                      <span>Amazon</span>
                      <span aria-hidden="true">↗</span>
                    </TrackedAffiliateLink>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Linked Serialized Grail Tracker Callout */}
        {detail.trackerSlug && detail.trackerName ? (
          <section className="neon-dusk-card rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-chocobo-gold">
                  Linked Serialized Grail Census
                </span>
                {detail.trackerProgress && detail.trackerProgress.totalCount > 0 ? (
                  <span className="rounded-full border border-white/[0.12] bg-black/40 px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-white">
                    {detail.trackerProgress.foundCount} / {detail.trackerProgress.totalCount}{' '}
                    verified
                  </span>
                ) : null}
              </div>
              <p className="text-sm text-white/85">
                Inspect every publicly surfaced serial number, PSA/BGS/CGC pop report, and realized
                auction comp inside{' '}
                <span className="font-semibold text-white">{detail.trackerName}</span>
                {detail.setCode === 'LTR'
                  ? ' (exclusive to Special Edition Holiday Collector Boosters).'
                  : '.'}
              </p>
            </div>
            <Link
              href={`/${detail.trackerSlug}`}
              className="inline-flex min-h-[40px] items-center justify-center rounded-full neon-pill-ember px-4 py-2 text-xs font-semibold hover:opacity-95 shrink-0"
            >
              Open {detail.trackerName} →
            </Link>
          </section>
        ) : null}

        {/* Flagship Historical Chart */}
        {detail.flagshipProduct && detail.flagshipChartPoints.length > 0 ? (
          <section className="neon-bento rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-xl font-bold text-white">
                  {detail.flagshipProduct.name} — Price History
                </h2>
                <p className="text-xs text-chocobo-muted">
                  Flagship display trajectory across TCGplayer Market, TCG Low, and eBay Sold.
                </p>
              </div>
              <Link
                href={`/boxes/${detail.flagshipProduct.slug}`}
                className="font-mono text-xs text-chocobo-gold hover:underline"
              >
                Open Full SKU Page →
              </Link>
            </div>
            <SealedPriceChart points={detail.flagshipChartPoints} milestones={[]} />
          </section>
        ) : null}

        {/* Top Chase Hits in Set */}
        {detail.topHits.length > 0 ? (
          <section className="neon-bento rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-xl font-bold text-white">
                  Top Chase Singles in {detail.setName}
                </h2>
                <p className="text-xs text-chocobo-muted">
                  Highest-value single cards driving {detail.setName} sealed box expected value (paid
                  affiliate links).
                </p>
              </div>
              <TrackedAffiliateLink
                href={buildTcgplayerAffiliateSearchUrl(detail.setName, {
                  subId1: `set-singles-${detail.setSlug}`,
                })}
                merchant="tcgplayer"
                placement={`set-singles-${detail.setSlug}`}
                setCode={detail.setCode}
                className="font-mono text-xs font-semibold text-chocobo-gold hover:underline shrink-0"
              >
                Shop All {detail.setName} Singles on TCGplayer ↗
              </TrackedAffiliateLink>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {detail.topHits.map((hit, idx) => {
                const isTcg = Boolean(hit.tcgplayerProductId);
                const hitUrl = hit.tcgplayerProductId
                  ? buildTcgplayerAffiliateProductUrl(hit.tcgplayerProductId, {
                      subId1: `set-hit-${detail.setSlug}`,
                    })
                  : buildEbayAffiliateSearchUrl(`MTG ${detail.setName} ${hit.name}`, {
                      customId: `set-hit-${detail.setSlug}`,
                    });
                const isSer = Boolean(hit.isSerialized || isSerializedCardName(hit.name));

                return (
                  <article
                    key={`${hit.tcgplayerProductId ?? hit.name}-${idx}`}
                    className="neon-recessed rounded-xl p-3.5 flex items-center gap-3.5"
                  >
                    <div className="h-20 w-14 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#07080A] flex items-center justify-center p-1">
                      {hit.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={hit.imageUrl}
                          alt={hit.name}
                          loading="lazy"
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <span className="font-mono text-[10px] text-chocobo-gold">
                          {detail.setCode}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      {isSer ? (
                        <span className="inline-block rounded border border-purple-400/40 bg-purple-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-purple-200">
                          Serialized
                        </span>
                      ) : null}
                      <h3 className="text-xs font-semibold text-white line-clamp-2">{hit.name}</h3>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-sm font-bold text-white tabular-nums">
                          {formatCentsUsd(hit.marketCents)}
                        </span>
                        <TrackedAffiliateLink
                          href={hitUrl}
                          merchant={isTcg ? 'tcgplayer' : 'ebay'}
                          placement={`set-hit-${detail.setSlug}`}
                          setCode={detail.setCode}
                          priceCents={hit.marketCents}
                          className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-chocobo-gold/40 bg-chocobo-gold/15 px-2.5 py-1 text-[11px] font-semibold text-chocobo-gold hover:bg-chocobo-gold/25"
                        >
                          <span>{isTcg ? 'TCGplayer' : 'eBay'}</span>
                          <span aria-hidden="true">↗</span>
                        </TrackedAffiliateLink>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* Set Sealed Buying FAQ (matches FAQPage JSON-LD) */}
        <section className="neon-bento rounded-2xl p-5 sm:p-6 space-y-3">
          <h2 className="text-xl font-bold text-white">
            {detail.setName} ({detail.setCode}) Sealed Buying FAQ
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
