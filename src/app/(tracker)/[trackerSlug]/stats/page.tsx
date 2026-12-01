import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import ConsignmentQuoteButton from '@/components/ConsignmentQuoteModal';
import LazyStatsCharts from '@/components/LazyStatsCharts';
import TrackerAffiliateSection from '@/components/TrackerAffiliateSection';
import TrackerSealedBoxSection from '@/components/TrackerSealedBoxSection';
import TrackerSponsorBanner from '@/components/TrackerSponsorBanner';
import { isAffiliateUrl, isSafeHttpUrl } from '@/lib/affiliate';
import { formatCompactUsd } from '@/lib/format';
import { getTrackerIconicMap } from '@/lib/iconic-numbers';
import { getHydratedTracker, listPublishedTrackers } from '@/lib/multi-tracker';
import { isValidTrackerSlug } from '@/lib/routing';
import { getSealedBoxSummaryForTracker } from '@/lib/sealed-store';
import { getSiteUrl, SITE_BRAND_NAME } from '@/lib/site-config';
import {
  buildPopulationReport,
  computeCardStats,
  getLatestSaleGradeDisplay,
} from '@/lib/stats';
import { resolveTrackerPalette } from '@/lib/theme';

export const revalidate = 300;
export const dynamicParams = true;

export async function generateStaticParams(): Promise<Array<{ trackerSlug: string }>> {
  const trackers = await listPublishedTrackers().catch(() => []);
  return trackers.map((t) => ({ trackerSlug: t.slug }));
}

interface TrackerStatsPageProps {
  params: Promise<{ trackerSlug: string }>;
}

function formatCompAge(timestamp: number, nowMs: number): string {
  const days = Math.max(0, Math.floor((nowMs - timestamp) / 86_400_000));
  if (days < 1) return 'Today';
  if (days < 30) return `${days}d ago`;
  const months = Math.max(1, Math.round(days / 30.4375));
  return `${months} mo ago`;
}

export async function generateMetadata({ params }: TrackerStatsPageProps): Promise<Metadata> {
  const { trackerSlug } = await params;
  if (!isValidTrackerSlug(trackerSlug)) {
    return {
      title: {
        absolute: `Statistics Not Found | ${SITE_BRAND_NAME}`,
      },
    };
  }
  const tracker = await getHydratedTracker(trackerSlug);
  if (!tracker) {
    return {
      title: {
        absolute: `Statistics Not Found | ${SITE_BRAND_NAME}`,
      },
    };
  }

  const title = `${tracker.name} Statistics & Market Analytics | ${SITE_BRAND_NAME}`;
  const description = `Live pull progress, realized sale comps, raw vs. graded spreads, and grading population report for ${tracker.name} (${tracker.setName}).`;
  const ogImageUrl = `/api/og?tracker=${tracker.slug}&view=stats`;
  const canonicalPath = `/${tracker.slug}/stats`;
  const pageUrl = `${getSiteUrl()}${canonicalPath}`;

  return {
    title: {
      absolute: title,
    },
    description,
    alternates: {
      canonical: canonicalPath,
      types: {
        'application/rss+xml': `/feed.xml?tracker=${tracker.slug}`,
      },
    },
    openGraph: {
      type: 'website',
      title,
      description,
      url: pageUrl,
      siteName: SITE_BRAND_NAME,
      images: [{ url: ogImageUrl, width: 1200, height: 630, alt: `${tracker.name} Statistics` }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImageUrl],
    },
  };
}

export default async function DynamicTrackerStatsPage({ params }: TrackerStatsPageProps) {
  const { trackerSlug } = await params;
  if (!isValidTrackerSlug(trackerSlug)) {
    notFound();
  }
  const tracker = await getHydratedTracker(trackerSlug);
  if (!tracker || !tracker.isPublished) {
    notFound();
  }

  const nowMs = Date.now();
  const sealedBoxSummary = await getSealedBoxSummaryForTracker(tracker.id).catch(() => null);
  const isMultiSeries = tracker.series.length > 1;
  const allCards = tracker.series.flatMap((s) => s.cards);
  const maxSerial = tracker.series.reduce((max, s) => Math.max(max, s.serialMax), 77);
  const padWidth = Math.max(2, maxSerial.toString().length);
  const iconicMap = getTrackerIconicMap(tracker.slug, tracker.seoConfig.iconicNumbers);
  const stats = computeCardStats(allCards, { iconicMap, nowMs });
  const popReport = buildPopulationReport(allCards, padWidth);
  const palette = resolveTrackerPalette(tracker.themeConfig);

  const cardHref = (paddedId: string, seriesSlug?: string) =>
    isMultiSeries && seriesSlug
      ? `/${tracker.slug}/card/${paddedId}?series=${encodeURIComponent(seriesSlug)}`
      : `/${tracker.slug}/card/${paddedId}`;

  const cardKey = (id: number, seriesSlug?: string) => `${seriesSlug ?? 'primary'}-${id}`;

  const seriesWithCensus = tracker.series.filter(
    (s) => s.registryCensus && s.registryCensus.entries.length > 0
  );

  let officialRegistryTotal = 0;
  let unattributedRegistrySlabs = 0;
  const registryServiceSet = new Set<string>();

  for (const seriesEntry of seriesWithCensus) {
    const census = seriesEntry.registryCensus!;
    const auditedServices = new Set(
      census.entries.map((entry) => entry.service.trim().toUpperCase())
    );
    let seriesAuditedPop = 0;
    for (const entry of census.entries) {
      const count = Math.max(0, entry.totalGraded);
      seriesAuditedPop += count;
      officialRegistryTotal += count;
      registryServiceSet.add(entry.service.trim().toUpperCase());
    }
    const trackedInAuditedServices = seriesEntry.cards.filter(
      (card) =>
        card.found &&
        card.grading &&
        auditedServices.has(card.grading.service.trim().toUpperCase())
    ).length;
    unattributedRegistrySlabs += Math.max(0, seriesAuditedPop - trackedInAuditedServices);
  }

  const hasRegistryCensus = seriesWithCensus.length > 0 && officialRegistryTotal > 0;
  const estSealed = Math.max(0, stats.remainingCount - unattributedRegistrySlabs);
  const registryServicesLabel = Array.from(registryServiceSet).join('/') || 'PSA/CGC';

  const compLedgerRows = [...stats.priceHistory].sort(
    (a, b) => b.timestamp - a.timestamp || a.cardId - b.cardId
  );

  const showStaleCompWarning =
    stats.daysSinceLastSale !== null && stats.daysSinceLastSale > 180;

  const defaultConsignmentValueBand =
    stats.pricedCount > 0 && stats.medianPrice > 0
      ? stats.medianPrice >= 150_000
        ? '$150,000+'
        : stats.medianPrice >= 50_000
          ? '$50,000 – $150,000'
          : stats.medianPrice >= 15_000
            ? '$15,000 – $50,000'
            : stats.medianPrice >= 5_000
              ? '$5,000 – $15,000'
              : 'Under $5,000'
      : 'Unsure / Need Comp Check';

  const siteUrl = getSiteUrl();
  const statsUrl = `${siteUrl}/${tracker.slug}/stats`;
  const firstMonth = stats.findsByMonth[0]?.month ?? '2025-06';
  const latestMonth =
    stats.findsByMonth[stats.findsByMonth.length - 1]?.month ??
    new Date(nowMs).toISOString().slice(0, 7);

  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: `${tracker.name} Statistics & Market Analytics`,
    description: `Live pull progress, realized sale comps, raw vs. graded spreads, and population census for ${tracker.name} (${tracker.setName}).`,
    url: statsUrl,
    mainEntity: {
      '@type': 'Dataset',
      name: `${tracker.name} Market & Pull Statistics`,
      description: `Verified serialized discovery, grading, and realized sale statistics for ${tracker.name}.`,
      numberOfItems: stats.foundCount,
      temporalCoverage: `${firstMonth}/${latestMonth}`,
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <main className="w-full max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 pt-3 sm:pt-6 pb-8 space-y-5 sm:space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4 border-b border-chocobo-gold/20 pb-3.5 sm:pb-4">
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-3xl font-bold text-chocobo-gold">
            {tracker.name} &mdash; Statistics
          </h1>
          <p className="text-xs sm:text-sm text-chocobo-muted mt-1">
            {tracker.setName} &middot; Verified pull velocity, realized sale comps, raw vs. graded
            spreads, and population census.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs w-full sm:w-auto">
          <a
            href={`/api/export?tracker=${encodeURIComponent(tracker.slug)}&format=csv`}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center min-h-[38px] sm:min-h-0 border border-chocobo-gold/60 hover:bg-chocobo-gold hover:text-chocobo-dark text-chocobo-gold font-semibold py-2 sm:py-1.5 px-3 rounded transition-colors whitespace-nowrap"
          >
            Download CSV
          </a>
          <a
            href={`/api/export?tracker=${encodeURIComponent(tracker.slug)}&format=events-csv`}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center min-h-[38px] sm:min-h-0 border border-chocobo-gold/40 hover:border-chocobo-gold hover:bg-chocobo-gold/10 text-chocobo-light py-2 sm:py-1.5 px-3 rounded transition-colors whitespace-nowrap"
          >
            Sales CSV
          </a>
          <a
            href={`/api/export?tracker=${encodeURIComponent(tracker.slug)}&format=json`}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center min-h-[38px] sm:min-h-0 border border-chocobo-gold/40 hover:border-chocobo-gold hover:bg-chocobo-gold/10 text-chocobo-light py-2 sm:py-1.5 px-3 rounded transition-colors whitespace-nowrap"
          >
            Download JSON
          </a>
          <a
            href={`/feed.xml?tracker=${encodeURIComponent(tracker.slug)}`}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center min-h-[38px] sm:min-h-0 border border-chocobo-light/15 hover:border-chocobo-gold/50 text-chocobo-muted hover:text-chocobo-light py-2 sm:py-1.5 px-3 rounded transition-colors whitespace-nowrap"
          >
            RSS Feed
          </a>
          <Link
            href={`/${tracker.slug}/submit`}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center min-h-[38px] sm:min-h-0 border border-chocobo-light/15 hover:border-chocobo-gold/50 text-chocobo-muted hover:text-chocobo-light py-2 sm:py-1.5 px-3 rounded transition-colors whitespace-nowrap"
          >
            Submit Update
          </Link>
        </div>
      </div>

      <TrackerSponsorBanner sponsor={tracker.sponsorConfig} />

      {/* Stale-Comp Freshness Banner */}
      {showStaleCompWarning && stats.latestSaleDate && (
        <div
          role="note"
          aria-label="Realized comp freshness notice"
          className="rounded-lg border border-chocobo-gold/45 bg-chocobo-gold/12 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs sm:text-sm"
        >
          <div className="flex items-start sm:items-center gap-2.5">
            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-chocobo-gold/20 border border-chocobo-gold/50 text-chocobo-gold-bright shrink-0 mt-0.5 sm:mt-0">
              Stale Comps
            </span>
            <p className="text-chocobo-light leading-relaxed">
              Last verified realized sale was{' '}
              <strong className="text-chocobo-gold-bright tabular-nums">
                {stats.latestSaleDate}
              </strong>{' '}
              <span className="tabular-nums">({stats.daysSinceLastSale} days ago)</span> &mdash;
              active asking prices are excluded from comps.
            </p>
          </div>
          <Link
            href={`/${tracker.slug}/submit?type=price_sale`}
            className="text-xs font-semibold text-chocobo-gold-bright hover:underline shrink-0 whitespace-nowrap"
          >
            Report Realized Sale &rarr;
          </Link>
        </div>
      )}

      {/* Primary Overview KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-4">
        <div className="bg-chocobo-surface p-3.5 sm:p-4 rounded-lg border border-chocobo-gold/30">
          <p className="text-[11px] sm:text-xs font-medium text-chocobo-muted">Cards Found</p>
          <p className="font-sans text-xl sm:text-3xl font-bold text-chocobo-gold mt-1 sm:mt-1.5 tabular-nums">
            {stats.foundCount}/{stats.totalCards}
          </p>
          <p className="text-[11px] sm:text-xs text-chocobo-muted mt-1 tabular-nums">
            {hasRegistryCensus ? (
              <>
                {stats.remainingCount} untracked &middot; &le;{estSealed} est. sealed
              </>
            ) : (
              <>
                {stats.foundPercentage.toFixed(1)}% &middot; {stats.remainingCount} unpulled
              </>
            )}
          </p>
        </div>

        <div className="bg-chocobo-surface p-3.5 sm:p-4 rounded-lg border border-chocobo-gold/30">
          <p className="text-[11px] sm:text-xs font-medium text-chocobo-muted">Median Sale</p>
          <p className="font-sans text-xl sm:text-3xl font-bold text-emerald-400 mt-1 sm:mt-1.5 tabular-nums">
            {stats.pricedCount > 0 ? `$${Math.round(stats.medianPrice).toLocaleString()}` : '—'}
          </p>
          <p className="text-[11px] sm:text-xs text-chocobo-muted mt-1">
            Across {stats.pricedCount} priced {stats.pricedCount === 1 ? 'card' : 'cards'}
          </p>
        </div>

        <div className="bg-chocobo-surface p-3.5 sm:p-4 rounded-lg border border-chocobo-gold/30">
          <p className="text-[11px] sm:text-xs font-medium text-chocobo-muted">Average Sale</p>
          <p className="font-sans text-xl sm:text-3xl font-bold text-chocobo-gold mt-1 sm:mt-1.5 tabular-nums">
            {stats.pricedCount > 0 ? `$${Math.round(stats.averagePrice).toLocaleString()}` : '—'}
          </p>
          <p className="text-[11px] sm:text-xs text-chocobo-muted mt-1 tabular-nums">
            {stats.pricedCount > 0
              ? `${formatCompactUsd(stats.lowestPrice)} – ${formatCompactUsd(stats.highestPrice)}`
              : 'No sales logged'}
          </p>
        </div>

        <div className="bg-chocobo-surface p-3.5 sm:p-4 rounded-lg border border-chocobo-gold/30">
          <p className="text-[11px] sm:text-xs font-medium text-chocobo-muted">
            {hasRegistryCensus ? 'Tracked Slabs' : 'Graded Pop'}
          </p>
          <p className="font-sans text-xl sm:text-3xl font-bold text-sky-400 mt-1 sm:mt-1.5 tabular-nums">
            {stats.gradingStats.totalGraded}
          </p>
          <p className="text-[11px] sm:text-xs text-chocobo-muted mt-1 tabular-nums">
            {hasRegistryCensus ? (
              <>
                {stats.gradingStats.totalGraded > 0
                  ? `Avg Grade: ${stats.gradingStats.averageGrade.toFixed(1)} · `
                  : ''}
                Registry: {officialRegistryTotal}+ {registryServicesLabel}
              </>
            ) : stats.gradingStats.totalGraded > 0 ? (
              `Avg Grade: ${stats.gradingStats.averageGrade.toFixed(1)}`
            ) : (
              'No slabs logged'
            )}
          </p>
        </div>

        <div className="col-span-2 sm:col-span-1 bg-chocobo-surface p-3.5 sm:p-4 rounded-lg border border-chocobo-gold/30">
          <p className="text-[11px] sm:text-xs font-medium text-chocobo-muted">Pull Pace</p>
          <p className="font-sans text-xl sm:text-3xl font-bold text-chocobo-gold mt-1 sm:mt-1.5 tabular-nums">
            {stats.discoveryVelocity.avgDaysBetweenPulls !== null
              ? `${stats.discoveryVelocity.avgDaysBetweenPulls.toFixed(1)}d`
              : '—'}
          </p>
          <p className="text-[11px] sm:text-xs text-chocobo-muted mt-1 tabular-nums">
            {stats.discoveryVelocity.daysSinceLastPull !== null
              ? `${stats.discoveryVelocity.daysSinceLastPull}d since last pull`
              : 'Avg days between pulls'}
          </p>
        </div>
      </div>

      {sealedBoxSummary && <TrackerSealedBoxSection summary={sealedBoxSummary} />}

      {/* Raw vs. Graded Market Comparison */}
      {(stats.rawVsGraded.rawCount > 0 || stats.rawVsGraded.gradedCount > 0) && (
        <section
          aria-label="Raw versus graded sale prices"
          className="bg-chocobo-surface p-5 sm:p-6 rounded-lg border border-chocobo-gold/25"
        >
          <div className="flex flex-wrap justify-between items-baseline gap-2 mb-4">
            <h2 className="font-display text-lg sm:text-xl font-bold text-chocobo-gold">
              Raw vs. Graded Market Comparison
            </h2>
            {stats.rawVsGraded.gradedPremiumPct !== null && (
              <span
                className={`text-xs font-semibold px-2.5 py-1 rounded border tabular-nums ${
                  stats.rawVsGraded.gradedPremiumPct >= 0
                    ? 'bg-emerald-950/70 border-emerald-500/35 text-emerald-300'
                    : 'bg-red-950/70 border-red-500/35 text-red-300'
                }`}
              >
                Graded Median Premium:{' '}
                {stats.rawVsGraded.gradedPremiumPct >= 0 ? '+' : ''}
                {stats.rawVsGraded.gradedPremiumPct.toFixed(1)}%
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-chocobo-recessed border border-chocobo-gold/20 rounded-md p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-chocobo-muted">
                  Ungraded (Raw) &middot; {stats.rawVsGraded.rawCount} priced{' '}
                  {stats.rawVsGraded.rawCount === 1 ? 'sale' : 'sales'}
                </p>
                {stats.rawVsGraded.rawCount > 0 && stats.rawVsGraded.rawCount < 5 && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-chocobo-gold/15 border border-chocobo-gold/45 text-chocobo-gold-bright tabular-nums">
                    Low sample · n={stats.rawVsGraded.rawCount}
                  </span>
                )}
              </div>
              <p className="font-sans text-2xl font-bold text-chocobo-gold mt-1 tabular-nums">
                Median:{' '}
                {stats.rawVsGraded.rawCount > 0
                  ? `$${Math.round(stats.rawVsGraded.rawMedian).toLocaleString()}`
                  : '—'}
              </p>
              <p className="text-xs text-chocobo-muted mt-0.5 tabular-nums">
                Average:{' '}
                {stats.rawVsGraded.rawCount > 0
                  ? `$${Math.round(stats.rawVsGraded.rawAverage).toLocaleString()}`
                  : '—'}
              </p>
            </div>
            <div className="bg-chocobo-recessed border border-sky-400/25 rounded-md p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-sky-300">
                  Graded (PSA / BGS / CGC / TAG / SGC) &middot; {stats.rawVsGraded.gradedCount}{' '}
                  priced {stats.rawVsGraded.gradedCount === 1 ? 'sale' : 'sales'}
                </p>
                {stats.rawVsGraded.gradedCount > 0 && stats.rawVsGraded.gradedCount < 5 && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-chocobo-gold/15 border border-chocobo-gold/45 text-chocobo-gold-bright tabular-nums">
                    Low sample · n={stats.rawVsGraded.gradedCount}
                  </span>
                )}
              </div>
              <p className="font-sans text-2xl font-bold text-sky-400 mt-1 tabular-nums">
                Median:{' '}
                {stats.rawVsGraded.gradedCount > 0
                  ? `$${Math.round(stats.rawVsGraded.gradedMedian).toLocaleString()}`
                  : '—'}
              </p>
              <p className="text-xs text-chocobo-muted mt-0.5 tabular-nums">
                Average:{' '}
                {stats.rawVsGraded.gradedCount > 0
                  ? `$${Math.round(stats.rawVsGraded.gradedAverage).toLocaleString()}`
                  : '—'}
              </p>
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-chocobo-gold/15 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
            <p className="text-chocobo-muted">
              Own a raw or slabbed copy of {tracker.series[0]?.name || tracker.name}? Compare
              confidential grading prep, vault, or multi-house auction consignment options.
            </p>
            <ConsignmentQuoteButton
              trackerSlug={tracker.slug}
              trackerName={tracker.series[0]?.name || tracker.name}
              padWidth={padWidth}
              defaultValueBand={defaultConsignmentValueBand}
              defaultInquiryType="grading_concierge"
              buttonLabel="Get Confidential Quotes →"
              buttonClassName="shrink-0 inline-flex items-center justify-center min-h-[36px] text-xs font-semibold px-3 py-1.5 rounded border border-chocobo-gold/50 bg-chocobo-recessed text-chocobo-gold hover:bg-chocobo-gold hover:text-chocobo-dark transition-colors"
            />
          </div>
        </section>
      )}

      {/* Official Registry Census vs. Tracked Slabs Bounty Board + Tracked Population Report */}
      {(seriesWithCensus.length > 0 || popReport.totalGraded > 0) && (
        <section
          id="pop-report"
          aria-label="Population report and official registry census"
          className="scroll-mt-16 space-y-5"
        >
          {/* Official Registry Census vs. Tracked Slabs Bounty Board */}
          {seriesWithCensus.map((seriesEntry) => {
            const census = seriesEntry.registryCensus!;
            const seriesPop = buildPopulationReport(seriesEntry.cards, padWidth);
            const attributedByService = new Map(
              seriesPop.groups.map((g) => [g.service.toUpperCase(), g])
            );
            const auditedServices = new Set(
              census.entries.map((entry) => entry.service.trim().toUpperCase())
            );

            const censusRows = census.entries.map((entry) => {
              const serviceKey = entry.service.trim().toUpperCase();
              const trackedGroup = attributedByService.get(serviceKey);
              const attributedCards = trackedGroup
                ? trackedGroup.tiers.flatMap((t) => t.cards).sort((a, b) => a.id - b.id)
                : [];
              const unattributedCount = Math.max(0, entry.totalGraded - attributedCards.length);

              return {
                service: serviceKey,
                officialTotal: entry.totalGraded,
                topTierLabel: entry.topTierLabel,
                topTierCount: entry.topTierCount,
                breakdownNote: entry.breakdownNote,
                sourceUrl: entry.sourceUrl,
                attributedCards,
                unattributedCount,
              };
            });

            // Also display tracked services not covered in the official registry census (e.g. BGS)
            const extraTrackedGroups = seriesPop.groups.filter(
              (group) => !auditedServices.has(group.service.toUpperCase())
            );

            const totalOfficialAudited = censusRows.reduce((sum, r) => sum + r.officialTotal, 0);
            const totalOpenBounties = censusRows.reduce((sum, r) => sum + r.unattributedCount, 0);

            return (
              <div
                key={`census-${seriesEntry.id}`}
                className="bg-chocobo-surface p-5 sm:p-6 rounded-lg border border-chocobo-gold/35 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-lg sm:text-xl font-bold text-chocobo-gold">
                        Official Registry Census vs. Tracked Slabs
                      </h2>
                      {totalOpenBounties > 0 && (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded text-[11px] font-semibold bg-chocobo-gold/15 border border-chocobo-gold/45 text-chocobo-gold-bright tabular-nums">
                          {totalOpenBounties}+ Open Bounties
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-chocobo-muted mt-1">
                      {isMultiSeries ? `${seriesEntry.name} · ` : ''}
                      Registry pop audit as of{' '}
                      <span className="text-chocobo-light tabular-nums">{census.auditDate}</span>{' '}
                      &middot; {totalOfficialAudited} slabs verified in official PSA/CGC censuses
                    </p>
                  </div>
                  <Link
                    href={`/${tracker.slug}/submit?type=grading_update`}
                    className="inline-flex items-center justify-center min-h-[38px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 rounded-md bg-chocobo-gold hover:bg-chocobo-gold-bright text-chocobo-dark text-xs font-semibold transition-colors"
                  >
                    Own one of the unattributed slabs? Submit Cert + Serial &rarr;
                  </Link>
                </div>

                {/* Mobile Bounty Cards (< sm) */}
                <div className="sm:hidden space-y-2.5">
                  {censusRows.map((row) => (
                    <div
                      key={`mobile-census-${row.service}`}
                      className="rounded-md border border-chocobo-gold/25 bg-chocobo-recessed p-3.5 space-y-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-sky-950/80 border border-sky-400/35 text-sky-300 font-semibold">
                            {row.service}
                          </span>
                          <span className="font-semibold text-chocobo-light tabular-nums">
                            {row.officialTotal} Official Pop
                          </span>
                        </span>
                        <span className="px-2 py-0.5 rounded bg-chocobo-gold/15 border border-chocobo-gold/45 text-chocobo-gold-bright font-semibold tabular-nums">
                          {row.unattributedCount} Unattributed
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1 text-chocobo-muted">
                        <span>
                          {row.breakdownNote ||
                            (row.topTierCount !== undefined && row.topTierLabel
                              ? `${row.topTierCount} ${row.topTierLabel}`
                              : 'Official registry total')}
                        </span>
                        {isSafeHttpUrl(row.sourceUrl) && (
                          <a
                            href={row.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-chocobo-gold hover:underline font-medium"
                          >
                            Registry Pop &rarr;
                          </a>
                        )}
                      </div>
                      <div className="pt-2 border-t border-chocobo-gold/15 flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-chocobo-muted mr-1">Attributed:</span>
                        {row.attributedCards.length > 0 ? (
                          row.attributedCards.map((cardRef) => (
                            <Link
                              key={cardKey(cardRef.id, cardRef.seriesSlug)}
                              href={cardHref(cardRef.paddedId, cardRef.seriesSlug)}
                              className="inline-flex items-center px-2 py-0.5 rounded bg-chocobo-surface border border-chocobo-gold/35 font-display text-xs font-semibold text-chocobo-gold tabular-nums"
                            >
                              #{cardRef.paddedId}
                            </Link>
                          ))
                        ) : (
                          <span className="text-chocobo-muted italic">None attributed yet</span>
                        )}
                      </div>
                    </div>
                  ))}

                  {extraTrackedGroups.map((group) => {
                    const cards = group.tiers.flatMap((t) => t.cards).sort((a, b) => a.id - b.id);
                    return (
                      <div
                        key={`mobile-extra-${group.service}`}
                        className="rounded-md border border-chocobo-gold/20 bg-chocobo-recessed/70 p-3.5 space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2 py-0.5 rounded bg-sky-950/80 border border-sky-400/35 text-sky-300 font-semibold">
                            {group.service}
                          </span>
                          <span className="text-chocobo-muted">
                            Registry pop not publicly split
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-chocobo-muted mr-1">
                            Attributed ({cards.length}):
                          </span>
                          {cards.map((cardRef) => (
                            <Link
                              key={cardKey(cardRef.id, cardRef.seriesSlug)}
                              href={cardHref(cardRef.paddedId, cardRef.seriesSlug)}
                              className="inline-flex items-center px-2 py-0.5 rounded bg-chocobo-surface border border-chocobo-gold/35 font-display text-xs font-semibold text-chocobo-gold tabular-nums"
                            >
                              #{cardRef.paddedId}
                            </Link>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Side-by-Side Comparison Table (sm+) */}
                <div className="hidden sm:block overflow-x-auto rounded-md border border-chocobo-gold/25">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-chocobo-recessed text-[11px] uppercase tracking-wider text-chocobo-muted border-b border-chocobo-gold/20">
                        <th scope="col" className="py-2.5 px-3.5 font-semibold">
                          Grading Registry
                        </th>
                        <th scope="col" className="py-2.5 px-3.5 font-semibold">
                          Official Registry Pop
                        </th>
                        <th scope="col" className="py-2.5 px-3.5 font-semibold">
                          Attributed Serials
                        </th>
                        <th scope="col" className="py-2.5 px-3.5 font-semibold text-right">
                          Unattributed Open Bounties
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-chocobo-gold/15">
                      {censusRows.map((row) => (
                        <tr
                          key={`desktop-census-${row.service}`}
                          className="hover:bg-chocobo-gold/[0.04] transition-colors"
                        >
                          <td className="py-3 px-3.5 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded bg-sky-950/80 border border-sky-400/35 text-sky-300 text-xs font-semibold tracking-wide">
                                {row.service}
                              </span>
                              {isSafeHttpUrl(row.sourceUrl) && (
                                <a
                                  href={row.sourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-xs text-chocobo-gold hover:underline font-medium"
                                >
                                  Official Pop &rarr;
                                </a>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3.5">
                            <p className="font-semibold text-chocobo-light tabular-nums">
                              {row.officialTotal} total graded
                              {row.topTierCount !== undefined && row.topTierLabel ? (
                                <span className="text-sky-300 font-medium">
                                  {' '}
                                  &middot; {row.topTierCount} {row.topTierLabel}
                                </span>
                              ) : null}
                            </p>
                            {row.breakdownNote && (
                              <p className="text-xs text-chocobo-muted mt-0.5">
                                {row.breakdownNote}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-3.5">
                            {row.attributedCards.length > 0 ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs text-chocobo-muted tabular-nums mr-1">
                                  {row.attributedCards.length} tracked:
                                </span>
                                {row.attributedCards.map((cardRef) => (
                                  <Link
                                    key={cardKey(cardRef.id, cardRef.seriesSlug)}
                                    href={cardHref(cardRef.paddedId, cardRef.seriesSlug)}
                                    className="inline-flex items-center px-2 py-0.5 rounded bg-chocobo-recessed border border-chocobo-gold/30 hover:border-chocobo-gold hover:bg-chocobo-gold/15 font-display text-xs font-semibold text-chocobo-gold tabular-nums transition-colors"
                                  >
                                    #{cardRef.paddedId}
                                  </Link>
                                ))}
                              </div>
                            ) : (
                              <span className="text-xs text-chocobo-muted italic">
                                0 attributed yet
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3.5 text-right whitespace-nowrap">
                            <span className="inline-flex items-center px-2.5 py-1 rounded text-xs font-semibold bg-chocobo-gold/15 border border-chocobo-gold/45 text-chocobo-gold-bright tabular-nums">
                              {row.unattributedCount} {row.service} open
                            </span>
                          </td>
                        </tr>
                      ))}

                      {extraTrackedGroups.map((group) => {
                        const cards = group.tiers
                          .flatMap((t) => t.cards)
                          .sort((a, b) => a.id - b.id);
                        return (
                          <tr
                            key={`desktop-extra-${group.service}`}
                            className="hover:bg-chocobo-gold/[0.04] transition-colors"
                          >
                            <td className="py-3 px-3.5 whitespace-nowrap">
                              <span className="px-2 py-0.5 rounded bg-sky-950/80 border border-sky-400/35 text-sky-300 text-xs font-semibold tracking-wide">
                                {group.service}
                              </span>
                            </td>
                            <td className="py-3 px-3.5 text-xs text-chocobo-muted">
                              Official serialized census not publicly split
                            </td>
                            <td className="py-3 px-3.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs text-chocobo-muted tabular-nums mr-1">
                                  {cards.length} tracked:
                                </span>
                                {cards.map((cardRef) => (
                                  <Link
                                    key={cardKey(cardRef.id, cardRef.seriesSlug)}
                                    href={cardHref(cardRef.paddedId, cardRef.seriesSlug)}
                                    className="inline-flex items-center px-2 py-0.5 rounded bg-chocobo-recessed border border-chocobo-gold/30 hover:border-chocobo-gold hover:bg-chocobo-gold/15 font-display text-xs font-semibold text-chocobo-gold tabular-nums transition-colors"
                                  >
                                    #{cardRef.paddedId}
                                  </Link>
                                ))}
                              </div>
                            </td>
                            <td className="py-3 px-3.5 text-right whitespace-nowrap text-xs text-chocobo-muted">
                              Community-reported
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {census.excludedLookalikesNote && (
                  <p className="text-xs text-chocobo-muted bg-chocobo-recessed/70 border border-chocobo-gold/15 rounded-md px-3.5 py-2.5 leading-relaxed">
                    <strong className="text-chocobo-light">Data Hygiene Footnote:</strong>{' '}
                    {census.excludedLookalikesNote}
                  </p>
                )}
              </div>
            );
          })}

          {/* Tracked Population Report */}
          {popReport.totalGraded > 0 && (
            <div className="bg-chocobo-surface p-5 sm:p-6 rounded-lg border border-chocobo-gold/25 space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg sm:text-xl font-bold text-chocobo-gold">
                    Tracked Population Report
                  </h2>
                  <p className="text-xs text-chocobo-muted mt-0.5">
                    Verified slabs grouped by grading service and tier &middot; click any serial to
                    inspect
                  </p>
                </div>
                <span className="text-xs text-chocobo-muted tabular-nums">
                  {popReport.totalGraded} graded of {stats.foundCount} found (
                  {stats.foundCount > 0
                    ? ((popReport.totalGraded / stats.foundCount) * 100).toFixed(0)
                    : 0}
                  %)
                </span>
              </div>

              {/* Service Subtotal Strip */}
              <div className="flex flex-wrap gap-2">
                {popReport.groups.map((group) => {
                  const servicePct = ((group.totalCount / popReport.totalGraded) * 100).toFixed(0);
                  return (
                    <div
                      key={group.service}
                      className="inline-flex items-center gap-2 bg-chocobo-recessed border border-chocobo-gold/20 rounded-md px-3 py-1.5 text-xs tabular-nums"
                    >
                      <span className="font-semibold text-sky-300">{group.service}</span>
                      <span className="text-chocobo-light font-semibold">{group.totalCount}</span>
                      <span className="text-chocobo-muted">({servicePct}%)</span>
                    </div>
                  );
                })}
              </div>

              {/* Mobile Zero-Overflow Pop Ledger Cards (< sm) */}
              <div className="sm:hidden space-y-3">
                {popReport.groups.map((group) => {
                  const groupShare = ((group.totalCount / popReport.totalGraded) * 100).toFixed(1);
                  return (
                    <div
                      key={`mobile-${group.service}`}
                      className="rounded-md border border-chocobo-gold/20 overflow-hidden bg-chocobo-recessed/50"
                    >
                      <div className="bg-chocobo-recessed px-3 py-2 flex items-center justify-between gap-2 border-b border-chocobo-gold/20 text-xs">
                        <span className="inline-flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-sky-950/80 border border-sky-400/35 text-sky-300 font-semibold tracking-wide">
                            {group.service}
                          </span>
                          <span className="text-chocobo-light font-medium tabular-nums">
                            {group.totalCount} {group.totalCount === 1 ? 'slab' : 'slabs'}
                          </span>
                        </span>
                        <span className="text-chocobo-muted tabular-nums">{groupShare}%</span>
                      </div>
                      <div className="divide-y divide-chocobo-gold/10">
                        {group.tiers.map((tier) => {
                          const tierPct = (tier.cards.length / popReport.totalGraded) * 100;
                          return (
                            <div
                              key={`mobile-${group.service}-${tier.key}`}
                              className="px-3 py-2.5 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-medium text-chocobo-light">
                                  {tier.label}
                                </span>
                                <span className="tabular-nums text-chocobo-muted shrink-0">
                                  <strong className="text-chocobo-gold">
                                    {tier.cards.length}
                                  </strong>{' '}
                                  ({tierPct.toFixed(1)}%)
                                </span>
                              </div>
                              <div
                                className="w-full h-1.5 rounded-full bg-chocobo-dark border border-chocobo-gold/15 overflow-hidden"
                                aria-hidden="true"
                              >
                                <div
                                  className="h-full bg-sky-400/75 rounded-full"
                                  style={{ width: `${Math.max(4, tierPct)}%` }}
                                />
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {tier.cards.map((cardRef) => (
                                  <Link
                                    key={cardKey(cardRef.id, cardRef.seriesSlug)}
                                    href={cardHref(cardRef.paddedId, cardRef.seriesSlug)}
                                    className="inline-flex items-center justify-center min-h-[34px] px-2.5 py-1 rounded bg-chocobo-recessed border border-chocobo-gold/30 hover:border-chocobo-gold hover:bg-chocobo-gold/15 font-display text-xs font-semibold text-chocobo-gold tabular-nums transition-colors"
                                  >
                                    #{cardRef.paddedId}
                                  </Link>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Grouped Pop Ledger Table (sm+) */}
              <div className="hidden sm:block overflow-x-auto rounded-md border border-chocobo-gold/20">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-chocobo-recessed text-[11px] uppercase tracking-wider text-chocobo-muted border-b border-chocobo-gold/20">
                      <th scope="col" className="py-2.5 px-3.5 font-semibold">
                        Grade Tier
                      </th>
                      <th
                        scope="col"
                        className="py-2.5 px-3 font-semibold text-right whitespace-nowrap"
                      >
                        Pop
                      </th>
                      <th
                        scope="col"
                        className="py-2.5 px-3 font-semibold text-right whitespace-nowrap"
                      >
                        % of Graded
                      </th>
                      <th scope="col" className="py-2.5 px-3.5 font-semibold">
                        Tracked Serials
                      </th>
                    </tr>
                  </thead>
                  {popReport.groups.map((group) => {
                    const groupShare = ((group.totalCount / popReport.totalGraded) * 100).toFixed(
                      1
                    );
                    return (
                      <tbody
                        key={group.service}
                        className="divide-y divide-chocobo-gold/10 border-t border-chocobo-gold/25 first:border-t-0"
                      >
                        <tr className="bg-chocobo-recessed/70">
                          <th
                            scope="colgroup"
                            colSpan={4}
                            className="py-2 px-3.5 text-xs font-semibold text-chocobo-light"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-2">
                                <span className="px-2 py-0.5 rounded bg-sky-950/80 border border-sky-400/35 text-sky-300 font-semibold tracking-wide">
                                  {group.service}
                                </span>
                                <span className="text-chocobo-muted font-normal tabular-nums">
                                  {group.totalCount} {group.totalCount === 1 ? 'slab' : 'slabs'}
                                </span>
                              </span>
                              <span className="text-chocobo-muted font-normal tabular-nums">
                                {groupShare}% of graded pop
                              </span>
                            </div>
                          </th>
                        </tr>
                        {group.tiers.map((tier) => {
                          const tierPct = (tier.cards.length / popReport.totalGraded) * 100;
                          return (
                            <tr
                              key={`${group.service}-${tier.key}`}
                              className="hover:bg-chocobo-gold/[0.04] transition-colors"
                            >
                              <td className="py-2.5 px-3.5 font-medium text-chocobo-light whitespace-nowrap">
                                {tier.label}
                              </td>
                              <td className="py-2.5 px-3 text-right font-semibold text-chocobo-gold tabular-nums whitespace-nowrap">
                                {tier.cards.length}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-2">
                                  <div
                                    className="hidden sm:block w-14 h-1.5 rounded-full bg-chocobo-recessed border border-chocobo-gold/15 overflow-hidden"
                                    aria-hidden="true"
                                  >
                                    <div
                                      className="h-full bg-sky-400/75 rounded-full"
                                      style={{ width: `${Math.max(4, tierPct)}%` }}
                                    />
                                  </div>
                                  <span className="text-xs text-chocobo-muted tabular-nums w-11 text-right">
                                    {tierPct.toFixed(1)}%
                                  </span>
                                </div>
                              </td>
                              <td className="py-2.5 px-3.5">
                                <div className="flex flex-wrap gap-1.5">
                                  {tier.cards.map((cardRef) => (
                                    <Link
                                      key={cardKey(cardRef.id, cardRef.seriesSlug)}
                                      href={cardHref(cardRef.paddedId, cardRef.seriesSlug)}
                                      className="inline-flex items-center px-2 py-0.5 rounded bg-chocobo-recessed border border-chocobo-gold/30 hover:border-chocobo-gold hover:bg-chocobo-gold/15 font-display text-xs font-semibold text-chocobo-gold tabular-nums transition-colors"
                                    >
                                      #{cardRef.paddedId}
                                    </Link>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    );
                  })}
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Institutional Realized Comp Ledger */}
      {compLedgerRows.length > 0 && (
        <section
          aria-label="Verified realized sales ledger"
          className="bg-chocobo-surface p-5 sm:p-6 rounded-lg border border-chocobo-gold/25 space-y-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-chocobo-gold">
                Verified Realized Comp Ledger
              </h2>
              <p className="text-xs text-chocobo-muted mt-0.5">
                Completed sales only &middot; unsold asking listings are excluded from comps
              </p>
            </div>
            <span className="text-xs text-chocobo-muted tabular-nums">
              {compLedgerRows.length} realized{' '}
              {compLedgerRows.length === 1 ? 'transaction' : 'transactions'}
            </span>
          </div>

          {/* Mobile Comp Cards (< sm) */}
          <div className="sm:hidden space-y-2.5">
            {compLedgerRows.map((entry, idx) => {
              const paddedId = entry.cardId.toString().padStart(padWidth, '0');
              const ageLabel = formatCompAge(entry.timestamp, nowMs);
              const conditionLabel = entry.isGraded
                ? entry.gradeDisplay || 'Graded'
                : 'Raw';

              return (
                <div
                  key={`mobile-comp-${cardKey(entry.cardId, entry.seriesSlug)}-${entry.date}-${entry.price}-${idx}`}
                  className="rounded-md border border-chocobo-gold/20 bg-chocobo-recessed p-3.5 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      href={cardHref(paddedId, entry.seriesSlug)}
                      className="font-display text-sm font-bold text-chocobo-gold hover:underline tabular-nums"
                    >
                      #{paddedId}
                    </Link>
                    <span className="text-sm font-bold text-emerald-400 tabular-nums">
                      ${entry.price.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border ${
                        entry.isGraded
                          ? 'bg-sky-950/80 border-sky-400/35 text-sky-300'
                          : 'bg-chocobo-gold/15 border-chocobo-gold/45 text-chocobo-gold-bright'
                      }`}
                    >
                      {conditionLabel}
                    </span>
                    <span className="text-chocobo-muted tabular-nums">{entry.date}</span>
                    <span className="px-1.5 py-0.5 rounded bg-chocobo-surface border border-chocobo-gold/20 text-[10px] text-chocobo-muted tabular-nums">
                      {ageLabel}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-chocobo-gold/10 text-chocobo-muted">
                    <span>{entry.platform || 'Verified Sale'}</span>
                    {isSafeHttpUrl(entry.sourceUrl) ? (
                      <a
                        href={entry.sourceUrl}
                        target="_blank"
                        rel={
                          isAffiliateUrl(entry.sourceUrl)
                            ? 'sponsored noopener noreferrer'
                            : 'noopener noreferrer'
                        }
                        className="text-chocobo-gold hover:underline font-semibold"
                      >
                        {isAffiliateUrl(entry.sourceUrl) ? 'Proof (Paid Link) →' : 'Proof →'}
                      </a>
                    ) : (
                      <span>—</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Comp Table (sm+) */}
          <div className="hidden sm:block overflow-x-auto rounded-md border border-chocobo-gold/20">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-chocobo-recessed text-[11px] uppercase tracking-wider text-chocobo-muted border-b border-chocobo-gold/20">
                  <th scope="col" className="py-2.5 px-3.5 font-semibold">
                    Serial
                  </th>
                  <th scope="col" className="py-2.5 px-3.5 font-semibold">
                    Sale Date &amp; Age
                  </th>
                  <th scope="col" className="py-2.5 px-3.5 font-semibold">
                    Condition / Grade at Sale
                  </th>
                  <th scope="col" className="py-2.5 px-3.5 font-semibold">
                    Platform
                  </th>
                  <th scope="col" className="py-2.5 px-3.5 font-semibold text-right">
                    Realized Price
                  </th>
                  <th scope="col" className="py-2.5 px-3.5 font-semibold text-right">
                    Proof
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-chocobo-gold/10">
                {compLedgerRows.map((entry, idx) => {
                  const paddedId = entry.cardId.toString().padStart(padWidth, '0');
                  const ageLabel = formatCompAge(entry.timestamp, nowMs);
                  const conditionLabel = entry.isGraded
                    ? entry.gradeDisplay || 'Graded'
                    : 'Raw';

                  return (
                    <tr
                      key={`desktop-comp-${cardKey(entry.cardId, entry.seriesSlug)}-${entry.date}-${entry.price}-${idx}`}
                      className="hover:bg-chocobo-gold/[0.04] transition-colors"
                    >
                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        <Link
                          href={cardHref(paddedId, entry.seriesSlug)}
                          className="inline-flex items-center px-2 py-0.5 rounded bg-chocobo-recessed border border-chocobo-gold/30 hover:border-chocobo-gold hover:bg-chocobo-gold/15 font-display text-xs font-semibold text-chocobo-gold tabular-nums transition-colors"
                        >
                          #{paddedId}
                        </Link>
                      </td>
                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        <span className="text-chocobo-light tabular-nums">{entry.date}</span>
                        <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded bg-chocobo-recessed border border-chocobo-gold/20 text-[11px] text-chocobo-muted tabular-nums">
                          {ageLabel}
                        </span>
                      </td>
                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold border ${
                            entry.isGraded
                              ? 'bg-sky-950/80 border-sky-400/35 text-sky-300'
                              : 'bg-chocobo-gold/15 border-chocobo-gold/45 text-chocobo-gold-bright'
                          }`}
                        >
                          {conditionLabel}
                        </span>
                      </td>
                      <td className="py-2.5 px-3.5 text-chocobo-muted whitespace-nowrap">
                        {entry.platform || 'Verified Sale'}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-semibold text-emerald-400 tabular-nums whitespace-nowrap">
                        ${entry.price.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                        {isSafeHttpUrl(entry.sourceUrl) ? (
                          <a
                            href={entry.sourceUrl}
                            target="_blank"
                            rel={
                              isAffiliateUrl(entry.sourceUrl)
                                ? 'sponsored noopener noreferrer'
                                : 'noopener noreferrer'
                            }
                            className="text-xs font-semibold text-chocobo-gold hover:underline"
                          >
                            {isAffiliateUrl(entry.sourceUrl) ? 'Proof (Paid Link) →' : 'Proof →'}
                          </a>
                        ) : (
                          <span className="text-xs text-chocobo-muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Iconic & Grail Serial Numbers Watchlist */}
      {stats.iconicWatchlist.length > 0 && (
        <section
          aria-label="Iconic serial numbers watchlist"
          className="bg-chocobo-surface p-5 sm:p-6 rounded-lg border border-chocobo-gold/25"
        >
          <div className="flex flex-wrap justify-between items-baseline gap-2 mb-4">
            <h2 className="font-display text-lg sm:text-xl font-bold text-chocobo-gold">
              ★ Iconic &amp; Grail Numbers Watchlist
            </h2>
            <span className="text-xs text-chocobo-muted">
              {stats.iconicWatchlist.filter((i) => !i.found).length} of{' '}
              {stats.iconicWatchlist.length} iconic numbers still unpulled
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {stats.iconicWatchlist.map((item) => (
              <Link
                key={cardKey(item.cardId, item.seriesSlug)}
                href={cardHref(item.paddedId, item.seriesSlug)}
                className={`rounded-md border p-3.5 flex items-center justify-between gap-3 transition-colors ${
                  item.found
                    ? 'bg-chocobo-gold/10 border-chocobo-gold/45 hover:border-chocobo-gold'
                    : 'bg-chocobo-recessed border-chocobo-light/10 hover:border-chocobo-gold/45'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-chocobo-gold tabular-nums">
                    <span className="font-display">#{item.paddedId}</span> &middot; {item.label}
                  </p>
                  <p className="text-xs text-chocobo-muted truncate mt-0.5">
                    {item.found
                      ? `${item.foundBy ? `Found by ${item.foundBy}` : 'Verified'}${item.gradingLabel ? ` · ${item.gradingLabel}` : ''}`
                      : 'Still unpulled'}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span
                    className={`inline-block rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${
                      item.found
                        ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-500/30'
                        : 'bg-chocobo-gold/15 border border-chocobo-gold/45 text-chocobo-gold-bright'
                    }`}
                  >
                    {item.found ? 'Found' : 'Unpulled'}
                  </span>
                  {typeof item.price === 'number' && (
                    <p className="text-xs font-semibold text-emerald-400 tabular-nums mt-1">
                      {formatCompactUsd(item.price)}
                    </p>
                  )}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {isMultiSeries && (
        <section
          aria-label="Progress by series"
          className="bg-chocobo-surface p-5 sm:p-6 rounded-lg border border-chocobo-gold/25"
        >
          <h2 className="font-display text-lg sm:text-xl font-bold text-chocobo-gold mb-4">
            Progress by Series
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {tracker.series.map((s) => {
              const pct = s.totalCount > 0 ? (s.foundCount / s.totalCount) * 100 : 0;
              return (
                <div
                  key={s.id}
                  className="bg-chocobo-recessed border border-chocobo-gold/20 rounded-md p-4 space-y-2"
                >
                  <p className="font-display font-bold text-chocobo-gold">{s.name}</p>
                  <p className="text-xs text-chocobo-muted tabular-nums">
                    <span className="text-chocobo-light font-semibold">{s.foundCount}</span> /{' '}
                    {s.totalCount} found ({pct.toFixed(1)}%)
                  </p>
                  <div className="w-full h-1.5 rounded-full bg-chocobo-dark border border-chocobo-gold/20 overflow-hidden">
                    <div
                      className="h-full bg-chocobo-gold rounded-full"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {stats.foundCount > 0 ? (
        <LazyStatsCharts
          priceRanges={stats.priceRanges}
          findsByMonth={stats.findsByMonth}
          priceHistory={stats.priceHistory}
          gradingStats={stats.gradingStats}
          pullChannelDistribution={stats.pullChannelDistribution}
          regionDistribution={stats.regionDistribution}
          accentHex={palette.accentHex}
          bgHex={palette.bgHex}
          mutedHex={palette.mutedHex}
        />
      ) : (
        <div className="bg-chocobo-surface border border-chocobo-gold/20 rounded-lg text-center py-12 text-chocobo-muted text-sm">
          No discoveries logged yet for this tracker.
        </div>
      )}

      {/* Multi-Sale Resale & Flip Tracker */}
      {stats.resaleFlips.length > 0 && (
        <section
          aria-label="Multi-sale resale history"
          className="bg-chocobo-surface p-5 sm:p-6 rounded-lg border border-chocobo-gold/25"
        >
          <h2 className="font-display text-lg sm:text-xl font-bold text-chocobo-gold mb-4">
            Multi-Sale Resale &amp; Flip Tracker
          </h2>
          <div className="space-y-2">
            {stats.resaleFlips.map((flip) => (
              <Link
                key={cardKey(flip.cardId, flip.seriesSlug)}
                href={cardHref(flip.paddedId, flip.seriesSlug)}
                className="flex flex-col sm:flex-row sm:flex-wrap sm:justify-between sm:items-center gap-2 bg-chocobo-recessed hover:bg-chocobo-gold/10 border border-chocobo-gold/20 rounded-md px-3.5 sm:px-4 py-3 sm:py-2.5 text-sm transition-colors"
              >
                <div className="flex items-center justify-between sm:justify-start gap-2">
                  <span className="font-semibold text-chocobo-gold tabular-nums">
                    <span className="font-display">#{flip.paddedId}</span>{' '}
                    <span className="text-xs font-normal text-chocobo-muted">
                      ({flip.salesCount} sales)
                    </span>
                  </span>
                  <span
                    className={`sm:hidden text-xs font-semibold px-2 py-0.5 rounded tabular-nums ${
                      flip.changePct >= 0
                        ? 'bg-emerald-950/80 text-emerald-300'
                        : 'bg-red-950/80 text-red-300'
                    }`}
                  >
                    {flip.changePct >= 0 ? '+' : ''}
                    {flip.changePct.toFixed(1)}%
                  </span>
                </div>
                <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs sm:text-sm text-chocobo-light tabular-nums">
                  <span className="whitespace-nowrap">
                    ${flip.firstPrice.toLocaleString()}{' '}
                    <span className="text-chocobo-muted">({flip.firstDate})</span>
                  </span>
                  <span className="text-chocobo-muted" aria-hidden="true">
                    &rarr;
                  </span>
                  <span className="whitespace-nowrap">
                    <strong className="text-emerald-400">
                      ${flip.latestPrice.toLocaleString()}
                    </strong>{' '}
                    <span className="text-chocobo-muted">({flip.latestDate})</span>
                  </span>
                </span>
                <span
                  className={`hidden sm:inline-block text-xs font-semibold px-2 py-0.5 rounded tabular-nums ${
                    flip.changePct >= 0
                      ? 'bg-emerald-950/80 text-emerald-300'
                      : 'bg-red-950/80 text-red-300'
                  }`}
                >
                  {flip.changePct >= 0 ? '+' : ''}
                  {flip.changePct.toFixed(1)}%
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Top Discoverers & Recent Discoveries */}
      {stats.foundCount > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {stats.topFinders.length > 0 && (
            <div className="bg-chocobo-surface p-5 sm:p-6 rounded-lg border border-chocobo-gold/25">
              <h2 className="font-display text-lg sm:text-xl font-bold text-chocobo-gold mb-4">
                Top Discoverers
              </h2>
              <div className="divide-y divide-chocobo-gold/10 text-sm">
                {stats.topFinders.map((finder, index) => (
                  <div key={finder.finder} className="flex justify-between items-center py-2">
                    <span className="text-chocobo-light truncate pr-2">
                      <span className="text-chocobo-muted tabular-nums mr-2">{index + 1}.</span>
                      {finder.finder}
                    </span>
                    <span className="text-chocobo-gold font-semibold tabular-nums text-xs shrink-0">
                      {finder.count} {finder.count === 1 ? 'card' : 'cards'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-chocobo-surface p-5 sm:p-6 rounded-lg border border-chocobo-gold/25">
            <h2 className="font-display text-lg sm:text-xl font-bold text-chocobo-gold mb-4">
              Recent Discoveries
            </h2>
            <div className="divide-y divide-chocobo-gold/10 text-sm">
              {stats.recentDiscoveries.map((card) => {
                const paddedId = card.id.toString().padStart(padWidth, '0');
                return (
                  <div
                    key={cardKey(card.id, card.seriesSlug)}
                    className="flex justify-between items-center gap-3 py-2"
                  >
                    <Link
                      href={cardHref(paddedId, card.seriesSlug)}
                      className="text-chocobo-light hover:text-chocobo-gold transition-colors truncate"
                    >
                      <span className="font-display font-bold text-chocobo-gold mr-1.5">
                        #{paddedId}
                      </span>
                      {card.foundBy || 'Verified Sighting'}
                    </Link>
                    <div className="flex items-center gap-2 shrink-0 text-xs tabular-nums">
                      {typeof card.price === 'number' && (
                        <span className="text-emerald-400 font-semibold">
                          {formatCompactUsd(card.price)}
                        </span>
                      )}
                      <span className="text-chocobo-muted">{card.dateFound || '—'}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Price Extremes (Highest & Lowest Reported Sales) */}
      {(stats.highestPriced.length > 0 || stats.lowestPriced.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-chocobo-surface p-5 sm:p-6 rounded-lg border border-chocobo-gold/25">
            <h2 className="font-display text-lg sm:text-xl font-bold text-chocobo-gold mb-4">
              Highest Reported Sales
            </h2>
            <div className="divide-y divide-chocobo-gold/10 text-sm">
              {stats.highestPriced.map((card) => {
                const paddedId = card.id.toString().padStart(padWidth, '0');
                const gradeLabel = getLatestSaleGradeDisplay(card) ?? 'Raw (Ungraded)';
                return (
                  <div
                    key={cardKey(card.id, card.seriesSlug)}
                    className="flex justify-between items-center gap-2 py-2"
                  >
                    <Link
                      href={cardHref(paddedId, card.seriesSlug)}
                      className="text-chocobo-light hover:text-chocobo-gold transition-colors truncate"
                    >
                      <span className="font-display font-bold text-chocobo-gold mr-1.5">
                        #{paddedId}
                      </span>
                      {gradeLabel}
                      {card.priceDate ? ` · ${card.priceDate}` : ''}
                    </Link>
                    <span className="text-emerald-400 font-semibold tabular-nums shrink-0">
                      ${card.price?.toLocaleString()}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-chocobo-surface p-5 sm:p-6 rounded-lg border border-chocobo-gold/25">
            <h2 className="font-display text-lg sm:text-xl font-bold text-chocobo-gold mb-4">
              Lowest Reported Sales
            </h2>
            <div className="divide-y divide-chocobo-gold/10 text-sm">
              {stats.lowestPriced.map((card) => {
                const paddedId = card.id.toString().padStart(padWidth, '0');
                const gradeLabel = getLatestSaleGradeDisplay(card) ?? 'Raw (Ungraded)';
                return (
                  <div
                    key={cardKey(card.id, card.seriesSlug)}
                    className="flex justify-between items-center gap-2 py-2"
                  >
                    <Link
                      href={cardHref(paddedId, card.seriesSlug)}
                      className="text-chocobo-light hover:text-chocobo-gold transition-colors truncate"
                    >
                      <span className="font-display font-bold text-chocobo-gold mr-1.5">
                        #{paddedId}
                      </span>
                      {gradeLabel}
                      {card.priceDate ? ` · ${card.priceDate}` : ''}
                    </Link>
                    <span className="text-chocobo-gold font-semibold tabular-nums shrink-0">
                      ${card.price?.toLocaleString()}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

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
