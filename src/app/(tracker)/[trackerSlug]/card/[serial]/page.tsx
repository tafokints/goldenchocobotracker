import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import CardImageZoom, { CopyCertButton } from '@/components/CardImageZoom';
import ConsignmentQuoteButton from '@/components/ConsignmentQuoteModal';
import CopyLinkButton from '@/components/CopyLinkButton';
import TrackerAffiliateSection from '@/components/TrackerAffiliateSection';
import {
  findPrimaryAffiliateLink,
  isAffiliateUrl,
  isSafeHttpUrl,
  resolveCardLinks,
} from '@/lib/affiliate';
import { formatCompactUsd } from '@/lib/format';
import {
  formatGradingDisplay,
  formatMatrixGradeShort,
  SUBGRADE_LABELS,
} from '@/lib/grading';
import { getGradingCertUrl } from '@/lib/grading-certs';
import { getIconicLabel, getTrackerIconicMap, isIconicNumber } from '@/lib/iconic-numbers';
import { getHydratedTracker, listPublishedTrackers } from '@/lib/multi-tracker';
import { isValidTrackerSlug } from '@/lib/routing';
import { getSiteUrl, SITE_BRAND_NAME } from '@/lib/site-config';
import { DEFAULT_TRACKER_SLUG } from '@/lib/tracker-store';
import {
  DISCOVERY_KIND_LABELS,
  PULL_CHANNEL_LABELS,
  VERIFICATION_TIER_LABELS,
  type GradingSubgrades,
  type VerificationTier,
} from '@/lib/types';

export const revalidate = 300;
export const dynamicParams = true;

export async function generateStaticParams(): Promise<
  Array<{ trackerSlug: string; serial: string }>
> {
  try {
    const published = await listPublishedTrackers();
    const params: Array<{ trackerSlug: string; serial: string }> = [];
    for (const summary of published) {
      const hydrated = await getHydratedTracker(summary.slug);
      if (!hydrated || !hydrated.isPublished) continue;
      for (const s of hydrated.series) {
        const padWidth = Math.max(2, s.serialMax.toString().length);
        for (const card of s.cards) {
          if (!card.found) continue;
          params.push({
            trackerSlug: hydrated.slug,
            serial: card.id.toString().padStart(padWidth, '0'),
          });
        }
      }
    }
    return params;
  } catch {
    return [];
  }
}

interface DynamicCardPageProps {
  params: Promise<{ trackerSlug: string; serial: string }>;
  searchParams: Promise<{ series?: string }>;
}

const VERIFICATION_TIER_STYLES: Record<VerificationTier, string> = {
  photo_stamp_verified: 'bg-emerald-950/75 border-emerald-500/35 text-emerald-300',
  slab_cert_verified: 'bg-sky-950/80 border-sky-400/35 text-sky-300',
  masked_op_confirmed: 'bg-chocobo-gold/15 border-chocobo-gold/55 text-chocobo-gold-bright',
  community_claim: 'bg-white/5 border-white/15 text-chocobo-muted',
};

const MOBILE_SUBGRADE_LABELS: Record<keyof GradingSubgrades, string> = {
  centering: 'Cent',
  corners: 'Corn',
  edges: 'Edge',
  surface: 'Surf',
};

function parseStrictSerial(rawSerial: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(rawSerial)) return null;
  const parsed = Number.parseInt(rawSerial, 10);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

export async function generateMetadata({
  params,
  searchParams,
}: DynamicCardPageProps): Promise<Metadata> {
  const { trackerSlug, serial } = await params;
  if (!isValidTrackerSlug(trackerSlug)) {
    return { title: { absolute: `Serial Not Found | ${SITE_BRAND_NAME}` } };
  }
  const tracker = await getHydratedTracker(trackerSlug);
  if (!tracker || !tracker.isPublished || tracker.series.length === 0) {
    return { title: { absolute: `Serial Not Found | ${SITE_BRAND_NAME}` } };
  }

  const requestedSeriesSlug =
    tracker.series.length > 1 ? (await searchParams).series : undefined;
  const activeSeries =
    (requestedSeriesSlug && tracker.series.find((s) => s.slug === requestedSeriesSlug)) ||
    tracker.series[0];
  const serialNum = parseStrictSerial(serial, activeSeries.serialMin, activeSeries.serialMax);
  if (serialNum === null) {
    return { title: { absolute: `Serial Not Found | ${SITE_BRAND_NAME}` } };
  }

  const padWidth = Math.max(2, activeSeries.serialMax.toString().length);
  const padded = serialNum.toString().padStart(padWidth, '0');
  const seriesSuffix =
    tracker.series.length > 1 ? `?series=${encodeURIComponent(activeSeries.slug)}` : '';
  const seriesQuery =
    tracker.series.length > 1 ? `&series=${encodeURIComponent(activeSeries.slug)}` : '';
  const canonicalPath = `/${tracker.slug}/card/${padded}${seriesSuffix}`;
  const ogImage = `/api/og?tracker=${encodeURIComponent(tracker.slug)}&card=${padded}${seriesQuery}`;

  const card = activeSeries.cards.find((c) => c.id === serialNum);
  const statusSummary = card?.found
    ? [
        card.discoveryKind === 'first_sighting'
          ? 'Sighted'
          : card.discoveryKind === 'completed_sale'
            ? 'Verified sale'
            : `Found${card.foundBy ? ` by ${card.foundBy}` : ''}`,
        card.grading ? formatGradingDisplay(card.grading) : null,
        typeof card.price === 'number' ? `Realized sale $${card.price.toLocaleString()}` : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : 'Not yet reported found';

  const pageTitle = `${activeSeries.name} #${padded}/${activeSeries.serialMax} | ${SITE_BRAND_NAME}`;
  const description = `${activeSeries.name} #${padded} of ${activeSeries.serialMax} (${tracker.setName}): ${statusSummary}. View grading, cert verification, and realized sale history.`;

  return {
    title: {
      absolute: pageTitle,
    },
    description,
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      title: pageTitle,
      description,
      url: `${getSiteUrl()}${canonicalPath}`,
      siteName: SITE_BRAND_NAME,
      images: [
        {
          url: ogImage,
          width: 1200,
          height: 630,
          alt: `${activeSeries.name} #${padded}/${activeSeries.serialMax}`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: pageTitle,
      description,
      images: [ogImage],
    },
  };
}

export default async function DynamicTrackerCardPage({
  params,
  searchParams,
}: DynamicCardPageProps) {
  const { trackerSlug, serial } = await params;
  if (!isValidTrackerSlug(trackerSlug)) {
    notFound();
  }
  const tracker = await getHydratedTracker(trackerSlug);

  if (!tracker || !tracker.isPublished || tracker.series.length === 0) {
    notFound();
  }

  const requestedSeriesSlug =
    tracker.series.length > 1 ? (await searchParams).series : undefined;
  const activeSeries =
    (requestedSeriesSlug && tracker.series.find((s) => s.slug === requestedSeriesSlug)) ||
    tracker.series[0];

  const serialNum = parseStrictSerial(serial, activeSeries.serialMin, activeSeries.serialMax);
  if (serialNum === null) {
    notFound();
  }

  const padWidth = Math.max(2, activeSeries.serialMax.toString().length);
  const padded = serialNum.toString().padStart(padWidth, '0');
  const seriesSuffix =
    tracker.series.length > 1 ? `?series=${encodeURIComponent(activeSeries.slug)}` : '';
  const seriesQueryParam =
    tracker.series.length > 1 ? `&series=${encodeURIComponent(activeSeries.slug)}` : '';

  if (serial !== padded) {
    permanentRedirect(`/${tracker.slug}/card/${padded}${seriesSuffix}`);
  }

  const card = activeSeries.cards.find((c) => c.id === serialNum);
  if (!card) {
    notFound();
  }

  const prevNum = serialNum === activeSeries.serialMin ? activeSeries.serialMax : serialNum - 1;
  const nextNum = serialNum === activeSeries.serialMax ? activeSeries.serialMin : serialNum + 1;
  const sharePath = `/${tracker.slug}/card/${padded}${seriesSuffix}`;

  const { pullSourceUrl, marketplaceUrl, marketplaceLabel, isMarketplaceAffiliate } =
    resolveCardLinks(card);
  const certLookupUrl = getGradingCertUrl(card.grading?.service, card.grading?.certNumber);
  const iconicMap = getTrackerIconicMap(tracker.slug, tracker.seoConfig.iconicNumbers);
  const iconicLabel = getIconicLabel(card.id, iconicMap);
  const hasIconicNumbers = Object.keys(iconicMap).length > 0;

  const subgradeEntries = card.grading?.subgrades
    ? SUBGRADE_LABELS.filter((item) => {
        const val = card.grading?.subgrades?.[item.key];
        return typeof val === 'number' && Number.isFinite(val);
      })
    : [];

  const isFirstSighting = card.discoveryKind === 'first_sighting';
  const isCompletedSale = card.discoveryKind === 'completed_sale';
  const discoveryHeading = isFirstSighting
    ? 'Sighting Details'
    : isCompletedSale
      ? 'Sale Discovery & Provenance'
      : 'Discovery Details';
  const attributionLabel = isFirstSighting
    ? marketplaceUrl
      ? 'Listed by:'
      : 'Sighted via:'
    : isCompletedSale
      ? 'Seller / Source:'
      : 'Found by:';
  const dateLabel = isFirstSighting
    ? 'First Sighted:'
    : isCompletedSale
      ? 'Sale Date:'
      : 'Date found:';
  const sourceLinkLabel = isFirstSighting
    ? 'View Sighting Post'
    : isCompletedSale
      ? 'View Source Post'
      : 'View Discovery Post';

  // Nearby Found Cards & Unpulled Grails for discovery continuity
  const nearbyFoundCards = activeSeries.cards
    .filter((item) => item.found && item.id !== serialNum)
    .sort((a, b) => {
      const distDiff = Math.abs(a.id - serialNum) - Math.abs(b.id - serialNum);
      return distDiff !== 0 ? distDiff : a.id - b.id;
    })
    .slice(0, 4)
    .sort((a, b) => a.id - b.id);

  const totalUnpulledGrailsCount = hasIconicNumbers
    ? activeSeries.cards.filter((item) => !item.found && isIconicNumber(item.id, iconicMap)).length
    : 0;
  const unpulledGrails = hasIconicNumbers
    ? activeSeries.cards.filter(
        (item) => item.id !== serialNum && !item.found && isIconicNumber(item.id, iconicMap)
      )
    : [];
  const displayedGrails =
    unpulledGrails.length > 0
      ? unpulledGrails
      : hasIconicNumbers
        ? activeSeries.cards
            .filter((item) => item.id !== serialNum && isIconicNumber(item.id, iconicMap))
            .slice(0, 6)
        : [];
  const currentIsUnpulledGrail =
    hasIconicNumbers && !card.found && isIconicNumber(card.id, iconicMap);

  const isBlackLabel = Boolean(
    card.grading?.gradeLabel?.toLowerCase().includes('black label')
  );
  const cardMetaParts = [
    tracker.themeConfig.cardCode,
    tracker.themeConfig.artistName ? `Art by ${tracker.themeConfig.artistName}` : null,
  ].filter((part): part is string => Boolean(part));

  const siteUrl = getSiteUrl();
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: `${activeSeries.name} #${padded}/${activeSeries.serialMax}`,
    url: `${siteUrl}${sharePath}`,
    description: card.found
      ? `${activeSeries.name} #${padded}/${activeSeries.serialMax} verified on ${tracker.name}${
          card.grading ? ` (${formatGradingDisplay(card.grading)})` : ''
        }.`
      : `${activeSeries.name} #${padded}/${activeSeries.serialMax} has not yet been reported found.`,
    ...(card.resolvedImage
      ? {
          primaryImageOfPage: card.resolvedImage.startsWith('http')
            ? card.resolvedImage
            : `${siteUrl}${card.resolvedImage}`,
        }
      : {}),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <main className="w-full max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 pt-3 sm:pt-6 pb-8 space-y-5 sm:space-y-6">
        <div className="max-w-4xl mx-auto space-y-4 sm:space-y-5">
          <nav
            aria-label="Breadcrumb and card navigation"
            className="flex items-center justify-between gap-2 text-xs sm:text-sm"
          >
            <Link
              href={`/${tracker.slug}${seriesSuffix}`}
              className="inline-flex items-center min-h-[36px] sm:min-h-0 px-2.5 py-1.5 sm:p-0 rounded-md sm:rounded-none border border-chocobo-gold/20 sm:border-0 bg-chocobo-surface sm:bg-transparent text-chocobo-muted hover:text-chocobo-gold transition-colors truncate"
            >
              &larr; {tracker.name}
            </Link>
            <div className="flex items-center gap-2 sm:gap-4 tabular-nums shrink-0">
              <Link
                href={`/${tracker.slug}/card/${prevNum.toString().padStart(padWidth, '0')}${seriesSuffix}`}
                className="inline-flex items-center min-h-[36px] sm:min-h-0 px-2.5 py-1.5 sm:p-0 rounded-md sm:rounded-none border border-chocobo-gold/25 sm:border-0 bg-chocobo-surface sm:bg-transparent text-chocobo-gold hover:text-chocobo-gold-bright transition-colors"
              >
                &larr; #{prevNum.toString().padStart(padWidth, '0')}
              </Link>
              <Link
                href={`/${tracker.slug}/card/${nextNum.toString().padStart(padWidth, '0')}${seriesSuffix}`}
                className="inline-flex items-center min-h-[36px] sm:min-h-0 px-2.5 py-1.5 sm:p-0 rounded-md sm:rounded-none border border-chocobo-gold/25 sm:border-0 bg-chocobo-surface sm:bg-transparent text-chocobo-gold hover:text-chocobo-gold-bright transition-colors"
              >
                #{nextNum.toString().padStart(padWidth, '0')} &rarr;
              </Link>
            </div>
          </nav>

          <article className="bg-chocobo-surface border border-chocobo-gold/40 rounded-lg p-4 sm:p-6 md:p-8 grid grid-cols-1 md:grid-cols-2 gap-5 md:gap-8 items-start">
            <div className="w-full max-w-[260px] sm:max-w-[320px] md:max-w-none mx-auto">
              {card.resolvedImage ? (
                <CardImageZoom
                  src={card.resolvedImage}
                  alt={`${activeSeries.name} #${padded}/${activeSeries.serialMax}`}
                  priority
                  sizes="(max-width: 640px) 260px, (max-width: 768px) 320px, 400px"
                />
              ) : (
                <div
                  className={`aspect-[3/4] w-full rounded-lg border flex flex-col items-center justify-center p-6 text-center select-none ${
                    card.found
                      ? 'border-chocobo-gold/25 bg-chocobo-recessed/80'
                      : 'border-chocobo-light/10 bg-chocobo-dark/80'
                  }`}
                >
                  <span
                    className={`font-display text-4xl sm:text-5xl font-bold tabular-nums ${
                      card.found ? 'text-chocobo-gold/80' : 'text-chocobo-muted/45'
                    }`}
                  >
                    #{padded}
                  </span>
                  <span className="text-xs uppercase tracking-widest text-chocobo-muted/70 mt-3">
                    {card.found ? 'Photo Pending' : 'Unpulled'}
                  </span>
                  <span className="text-xs text-chocobo-muted/50 mt-1 tabular-nums">
                    Serialized / {activeSeries.serialMax}
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-4 sm:space-y-5">
              <div>
                <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
                  <h1 className="font-display text-xl sm:text-2xl md:text-3xl font-bold text-chocobo-gold tabular-nums">
                    {activeSeries.name} #{padded}/{activeSeries.serialMax}
                  </h1>
                  <span
                    className={`inline-block rounded px-2.5 py-0.5 text-xs font-semibold ${
                      card.found
                        ? 'bg-emerald-950/90 text-emerald-300 border border-emerald-500/30'
                        : 'bg-white/5 text-chocobo-muted border border-white/10'
                    }`}
                  >
                    {card.found ? 'Found' : 'Unpulled'}
                  </span>
                  {card.verificationTier && (
                    <span
                      className={`inline-block rounded px-2.5 py-0.5 text-xs font-medium border ${VERIFICATION_TIER_STYLES[card.verificationTier]}`}
                    >
                      {VERIFICATION_TIER_LABELS[card.verificationTier]}
                    </span>
                  )}
                  {iconicLabel && (
                    <span className="rounded px-2.5 py-0.5 text-xs font-medium bg-chocobo-gold/15 border border-chocobo-gold/45 text-chocobo-gold-bright">
                      ★ {iconicLabel}
                    </span>
                  )}
                </div>
                <p className="text-xs sm:text-sm text-chocobo-muted mt-1">{tracker.setName}</p>
                {cardMetaParts.length > 0 && (
                  <p className="text-xs text-chocobo-muted/85 mt-0.5">
                    {cardMetaParts.join(' · ')}
                  </p>
                )}
                <div className="pt-3 grid grid-cols-1 sm:flex sm:flex-wrap gap-2">
                  <Link
                    href={`/${tracker.slug}/submit?series=${encodeURIComponent(activeSeries.slug)}&card=${padded}`}
                    className="inline-flex items-center justify-center min-h-[40px] sm:min-h-0 border border-chocobo-gold/70 hover:bg-chocobo-gold hover:text-chocobo-dark text-chocobo-gold text-xs font-semibold py-2 sm:py-1.5 px-3.5 sm:px-3 rounded transition-colors"
                  >
                    Suggest Update for #{padded} &rarr;
                  </Link>
                  <CopyLinkButton
                    path={sharePath}
                    label="Copy Share Link"
                    className="inline-flex items-center justify-center min-h-[40px] sm:min-h-0 border border-chocobo-gold/60 hover:bg-chocobo-gold/15 text-chocobo-light text-xs font-semibold py-2 sm:py-1.5 px-3.5 sm:px-3 rounded transition-colors"
                  />
                  <ConsignmentQuoteButton
                    trackerSlug={tracker.slug}
                    trackerName={activeSeries.name}
                    seriesSlug={activeSeries.slug}
                    serialNumber={card.id}
                    padWidth={padWidth}
                    defaultCondition={
                      card.grading ? formatGradingDisplay(card.grading) : 'Ungraded / Raw'
                    }
                    defaultValueBand={
                      typeof card.price === 'number' && card.price >= 100_000
                        ? '$150,000+'
                        : tracker.slug === DEFAULT_TRACKER_SLUG
                          ? card.grading
                            ? '$150,000+'
                            : '$50,000 – $150,000'
                          : undefined
                    }
                    defaultInquiryType="sell_consign"
                    buttonLabel={
                      card.found ? 'Sell / Consign Quotes →' : `Pulled #${padded}? Get Quotes →`
                    }
                    buttonClassName="inline-flex items-center justify-center min-h-[40px] sm:min-h-0 border border-chocobo-light/20 bg-chocobo-recessed hover:border-chocobo-gold/60 hover:text-chocobo-gold text-chocobo-light text-xs font-semibold py-2 sm:py-1.5 px-3.5 sm:px-3 rounded transition-colors"
                  />
                </div>
              </div>

              {/* Whale-First Hoisted Slab / Grading Block */}
              {card.grading && (
                <section
                  aria-label="Grading details"
                  className={`p-4 rounded-md space-y-2.5 border ${
                    isBlackLabel
                      ? 'bg-chocobo-dark border-chocobo-gold/65 shadow-inner shadow-chocobo-gold/10'
                      : 'bg-chocobo-recessed border-sky-400/30'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <h2 className="font-sans text-xs uppercase tracking-wider font-bold text-chocobo-gold">
                        Grading &amp; Slab
                      </h2>
                      {isBlackLabel && (
                        <span className="rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider bg-chocobo-gold/15 border border-chocobo-gold/55 text-chocobo-gold-bright">
                          Black Label
                        </span>
                      )}
                    </div>
                    {card.grading.dateGraded && (
                      <span className="text-xs text-chocobo-muted tabular-nums">
                        Graded {card.grading.dateGraded}
                      </span>
                    )}
                  </div>
                  <p
                    className={`text-xl font-bold leading-snug ${
                      isBlackLabel ? 'text-chocobo-gold-bright' : 'text-sky-300'
                    }`}
                  >
                    {formatGradingDisplay(card.grading)}
                  </p>
                  {subgradeEntries.length > 0 && (
                    <div
                      className="grid grid-cols-4 gap-1.5 sm:gap-2 pt-0.5"
                      aria-label="Grading subgrades"
                    >
                      {subgradeEntries.map((item) => {
                        const score = card.grading?.subgrades?.[item.key];
                        const isPerfect = score === 10;
                        return (
                          <div
                            key={item.key}
                            className={`rounded-md border px-1.5 sm:px-2 py-1.5 text-center ${
                              isPerfect
                                ? 'bg-chocobo-gold/10 border-chocobo-gold/45'
                                : 'bg-chocobo-surface/85 border-chocobo-light/15'
                            }`}
                          >
                            <span className="block text-[10px] uppercase tracking-normal sm:tracking-wider text-chocobo-muted leading-none">
                              <span className="sm:hidden">{MOBILE_SUBGRADE_LABELS[item.key]}</span>
                              <span className="hidden sm:inline">{item.label}</span>
                            </span>
                            <span
                              className={`block text-sm font-bold tabular-nums mt-1 ${
                                isPerfect ? 'text-chocobo-gold-bright' : 'text-chocobo-light'
                              }`}
                            >
                              {score}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {card.grading.certNumber && (
                    <p className="text-sm text-chocobo-light tabular-nums pt-0.5">
                      <span className="text-chocobo-muted">Cert #:</span>{' '}
                      {certLookupUrl ? (
                        <a
                          href={certLookupUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-chocobo-gold hover:text-chocobo-gold-bright hover:underline font-semibold"
                        >
                          {card.grading.certNumber} (Verify &rarr;)
                        </a>
                      ) : (
                        <span className="font-medium">{card.grading.certNumber}</span>
                      )}
                      <CopyCertButton certNumber={card.grading.certNumber} />
                    </p>
                  )}
                </section>
              )}

              {/* Whale-First Hoisted Latest Realized Sale */}
              {typeof card.price === 'number' && (
                <section
                  aria-label="Latest realized sale"
                  className="bg-chocobo-recessed border border-emerald-500/25 p-4 rounded-md"
                >
                  <h2 className="font-sans text-xs uppercase tracking-wider font-bold text-chocobo-gold">
                    Latest Realized Sale
                  </h2>
                  <p className="font-sans text-2xl font-bold text-emerald-400 tabular-nums mt-1">
                    ${card.price.toLocaleString()}
                  </p>
                  {card.priceDate && (
                    <p className="text-xs text-chocobo-muted tabular-nums mt-0.5">
                      Reported {card.priceDate}
                    </p>
                  )}
                </section>
              )}

              {/* Editorial / Verification Notes Callout */}
              {card.notes && (
                <section
                  aria-label="Ledger verification note"
                  className="border-l-2 border-chocobo-gold/65 bg-chocobo-recessed/85 rounded-r-md px-4 py-3 text-xs sm:text-sm text-chocobo-light/90 leading-relaxed"
                >
                  <h2 className="font-sans text-[11px] uppercase tracking-wider font-semibold text-chocobo-gold mb-1">
                    Ledger Note
                  </h2>
                  <p>{card.notes}</p>
                </section>
              )}

              {/* Discovery / Sighting Details */}
              <section
                aria-label="Discovery details"
                className="bg-chocobo-recessed border border-chocobo-gold/20 p-4 rounded-md space-y-2 text-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-sans text-xs uppercase tracking-wider font-bold text-chocobo-gold">
                    {discoveryHeading}
                  </h2>
                  {card.discoveryKind && (
                    <span className="text-[11px] font-medium text-chocobo-muted">
                      {DISCOVERY_KIND_LABELS[card.discoveryKind]}
                    </span>
                  )}
                </div>
                {card.found ? (
                  <>
                    {(card.foundBy || (!isFirstSighting && !isCompletedSale)) && (
                      <p className="text-chocobo-light">
                        <span className="text-chocobo-muted">{attributionLabel}</span>{' '}
                        <span className="font-medium">{card.foundBy || 'Unknown'}</span>
                      </p>
                    )}
                    {card.dateFound && (
                      <p className="text-chocobo-light tabular-nums">
                        <span className="text-chocobo-muted">{dateLabel}</span> {card.dateFound}
                      </p>
                    )}
                    {card.pullChannel && (
                      <p className="text-chocobo-light">
                        <span className="text-chocobo-muted">Pull Origin:</span>{' '}
                        {PULL_CHANNEL_LABELS[card.pullChannel]}
                      </p>
                    )}
                    {card.region && (
                      <p className="text-chocobo-light">
                        <span className="text-chocobo-muted">Region:</span> {card.region}
                      </p>
                    )}
                    {pullSourceUrl && (
                      <p className="text-chocobo-light">
                        <span className="text-chocobo-muted">
                          {isFirstSighting ? 'Sighting Source:' : 'Pull Source:'}
                        </span>{' '}
                        <a
                          href={pullSourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-chocobo-gold hover:underline"
                        >
                          {sourceLinkLabel}
                        </a>
                      </p>
                    )}
                    {marketplaceUrl && (
                      <p className="text-chocobo-light">
                        <span className="text-chocobo-muted">Marketplace:</span>{' '}
                        <a
                          href={marketplaceUrl}
                          target="_blank"
                          rel={
                            isMarketplaceAffiliate
                              ? 'sponsored noopener noreferrer'
                              : 'noopener noreferrer'
                          }
                          className="text-chocobo-gold hover:underline"
                        >
                          View on {marketplaceLabel}
                          {isMarketplaceAffiliate ? ' (Paid Link)' : ''}
                        </a>
                      </p>
                    )}
                  </>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-sm text-chocobo-muted">
                      This serialized copy has not yet been reported pulled.
                    </p>
                    {(() => {
                      const primaryShopLink = tracker.affiliateLinksEnabled
                        ? findPrimaryAffiliateLink(tracker.affiliateConfig, 'eBay')
                        : null;
                      return primaryShopLink ? (
                        <a
                          href={primaryShopLink.url}
                          target="_blank"
                          rel="sponsored noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-chocobo-gold hover:text-chocobo-gold-bright hover:underline"
                        >
                          Browse Active {primaryShopLink.merchant} Listings (Paid Link) &rarr;
                        </a>
                      ) : null;
                    })()}
                  </div>
                )}
              </section>

              {/* Sale History */}
              {card.priceHistory && card.priceHistory.length > 0 && (
                <section
                  aria-label="Sale history"
                  className="bg-chocobo-recessed border border-chocobo-gold/20 p-4 rounded-md"
                >
                  <h2 className="font-sans text-xs uppercase tracking-wider font-bold text-chocobo-gold mb-2.5">
                    Sale History
                  </h2>
                  <div className="divide-y divide-chocobo-gold/15">
                    {card.priceHistory.map((entry, idx) => {
                      const safeEntryUrl = isSafeHttpUrl(entry.sourceUrl) ? entry.sourceUrl : null;
                      const entryIsAffiliate = safeEntryUrl ? isAffiliateUrl(safeEntryUrl) : false;

                      return (
                        <div
                          key={`${entry.date}-${entry.price}-${idx}`}
                          className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-1.5 sm:gap-4 py-2.5 first:pt-0 last:pb-0 text-sm"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-emerald-400 font-semibold tabular-nums">
                                ${entry.price.toLocaleString()}
                              </p>
                              {entry.gradeAtSale ? (
                                <span className="inline-block rounded px-1.5 py-0.5 text-[10px] font-medium bg-sky-950/80 border border-sky-400/35 text-sky-300">
                                  {formatGradingDisplay(entry.gradeAtSale)}
                                </span>
                              ) : entry.gradeAtSale === null ? (
                                <span className="inline-block rounded px-1.5 py-0.5 text-[10px] font-medium bg-white/5 border border-white/15 text-chocobo-muted">
                                  Raw
                                </span>
                              ) : null}
                              {entry.platform && (
                                <span className="inline-block rounded px-1.5 py-0.5 text-[10px] font-medium bg-chocobo-surface border border-chocobo-gold/25 text-chocobo-light/85">
                                  {entry.platform}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-chocobo-muted tabular-nums">{entry.date}</p>
                          </div>

                          <div className="sm:text-right text-xs text-chocobo-muted space-y-0.5">
                            {entry.soldBy && <p>From: {entry.soldBy}</p>}
                            {entry.soldTo && <p>To: {entry.soldTo}</p>}
                            {safeEntryUrl && (
                              <a
                                href={safeEntryUrl}
                                target="_blank"
                                rel={
                                  entryIsAffiliate
                                    ? 'sponsored noopener noreferrer'
                                    : 'noopener noreferrer'
                                }
                                className="inline-block text-chocobo-gold hover:text-chocobo-gold-bright hover:underline font-medium py-0.5"
                              >
                                View Proof &rarr;
                                {entryIsAffiliate ? ' (Paid Link)' : ''}
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          </article>

          {/* Discovery Continuity Strip */}
          {(nearbyFoundCards.length > 0 || displayedGrails.length > 0) && (
            <section
              aria-label="Explore nearby found cards and unpulled grails"
              className="bg-chocobo-surface border border-chocobo-gold/25 rounded-lg p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base sm:text-lg font-bold text-chocobo-gold">
                  Explore Nearby &amp; Unpulled Grails
                </h2>
                <div className="flex items-center gap-2 text-xs">
                  <Link
                    href={`/${tracker.slug}?view=matrix${seriesQueryParam}`}
                    className="inline-flex items-center min-h-[34px] sm:min-h-0 px-2.5 py-1 sm:p-0 rounded border border-chocobo-gold/20 sm:border-0 bg-chocobo-recessed sm:bg-transparent text-chocobo-muted hover:text-chocobo-gold transition-colors"
                  >
                    {activeSeries.serialMin}&ndash;{activeSeries.serialMax} Wall &rarr;
                  </Link>
                  {hasIconicNumbers && (
                    <Link
                      href={`/${tracker.slug}?view=matrix&quick=unpulled-iconic${seriesQueryParam}`}
                      className="inline-flex items-center min-h-[34px] sm:min-h-0 px-2.5 py-1 sm:p-0 rounded border border-chocobo-gold/30 sm:border-0 bg-chocobo-recessed sm:bg-transparent text-chocobo-gold hover:text-chocobo-gold-bright font-medium transition-colors"
                    >
                      Unpulled Grails &rarr;
                    </Link>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {nearbyFoundCards.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-chocobo-muted">
                      Nearby Verified Cards
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {nearbyFoundCards.map((neighbor) => {
                        const neighborPadded = neighbor.id.toString().padStart(padWidth, '0');
                        const neighborIconic = getIconicLabel(neighbor.id, iconicMap);
                        const neighborShortGrade = neighbor.grading
                          ? formatMatrixGradeShort(neighbor.grading)
                          : null;

                        return (
                          <Link
                            key={neighbor.id}
                            href={`/${tracker.slug}/card/${neighborPadded}${seriesSuffix}`}
                            className="group rounded-md border border-chocobo-gold/20 bg-chocobo-recessed/80 hover:border-chocobo-gold/60 hover:bg-chocobo-gold/10 px-3 py-2 transition-colors"
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="font-display text-sm font-bold text-chocobo-gold group-hover:text-chocobo-gold-bright tabular-nums">
                                #{neighborPadded}
                                {neighborIconic && (
                                  <span
                                    aria-label={neighborIconic}
                                    className="ml-1 text-xs text-chocobo-gold-bright font-sans"
                                  >
                                    ★
                                  </span>
                                )}
                              </span>
                              {typeof neighbor.price === 'number' ? (
                                <span className="text-[11px] font-semibold text-emerald-400 tabular-nums">
                                  {formatCompactUsd(neighbor.price)}
                                </span>
                              ) : neighborShortGrade ? (
                                <span className="text-[11px] font-medium text-sky-300 tabular-nums">
                                  {neighborShortGrade}
                                </span>
                              ) : null}
                            </div>
                            <p className="text-[11px] text-chocobo-muted truncate mt-0.5 tabular-nums">
                              {neighborShortGrade && typeof neighbor.price === 'number'
                                ? `${neighborShortGrade} · ${neighbor.dateFound || 'Verified'}`
                                : neighbor.foundBy ||
                                  (neighbor.discoveryKind === 'first_sighting'
                                    ? `Sighted ${neighbor.dateFound || ''}`.trim()
                                    : neighbor.dateFound || 'Verified')}
                            </p>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                )}

                {displayedGrails.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-chocobo-muted tabular-nums">
                      {unpulledGrails.length > 0
                        ? currentIsUnpulledGrail
                          ? `Other Unpulled Grails (${unpulledGrails.length} more)`
                          : `Unpulled Iconic Grails (${totalUnpulledGrailsCount} left)`
                        : 'Iconic Grails'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {displayedGrails.map((grail) => {
                        const grailPadded = grail.id.toString().padStart(padWidth, '0');
                        const grailLabel = getIconicLabel(grail.id, iconicMap);

                        return (
                          <Link
                            key={grail.id}
                            href={`/${tracker.slug}/card/${grailPadded}${seriesSuffix}`}
                            className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-0 rounded-md border border-chocobo-gold/30 bg-chocobo-recessed/80 hover:border-chocobo-gold hover:bg-chocobo-gold/10 px-2.5 py-1.5 text-xs transition-colors"
                          >
                            <span
                              className="text-chocobo-gold-bright leading-none"
                              aria-hidden="true"
                            >
                              ★
                            </span>
                            <span className="font-display font-bold text-chocobo-gold tabular-nums">
                              #{grailPadded}
                            </span>
                            {grailLabel && (
                              <span className="text-chocobo-light/85">{grailLabel}</span>
                            )}
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>

        <TrackerAffiliateSection
          setName={tracker.setName}
          affiliateLinksEnabled={tracker.affiliateLinksEnabled}
          affiliateLinks={tracker.affiliateConfig}
          communityLinks={tracker.communityLinks}
        />
      </main>
    </>
  );
}
