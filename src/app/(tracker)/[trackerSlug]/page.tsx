import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import LatestActivityStrip from '@/components/LatestActivityStrip';
import MultiTrackerGrid from '@/components/MultiTrackerGrid';
import PosterSpotlightButton from '@/components/PosterSpotlightButton';
import ProgressBar from '@/components/ProgressBar';
import TrackerAffiliateSection from '@/components/TrackerAffiliateSection';
import TrackerSponsorBanner from '@/components/TrackerSponsorBanner';
import { buildRecentActivity } from '@/lib/activity';
import { findPrimaryAffiliateLink } from '@/lib/affiliate';
import { getTrackerIconicMap } from '@/lib/iconic-numbers';
import { getHydratedTracker, listPublishedTrackers } from '@/lib/multi-tracker';
import { isValidTrackerSlug } from '@/lib/routing';
import { formatCentsUsd } from '@/lib/sealed-pricing';
import { getSealedBoxSummaryForTracker } from '@/lib/sealed-store';
import { getSiteUrl, SITE_BRAND_NAME } from '@/lib/site-config';

export const revalidate = 300;
export const dynamicParams = true;

export async function generateStaticParams(): Promise<Array<{ trackerSlug: string }>> {
  const trackers = await listPublishedTrackers().catch(() => []);
  return trackers.map((t) => ({ trackerSlug: t.slug }));
}

interface TrackerPageProps {
  params: Promise<{ trackerSlug: string }>;
}

export async function generateMetadata({ params }: TrackerPageProps): Promise<Metadata> {
  const { trackerSlug } = await params;
  if (!isValidTrackerSlug(trackerSlug)) {
    return { title: { absolute: `Tracker Not Found | ${SITE_BRAND_NAME}` } };
  }
  const tracker = await getHydratedTracker(trackerSlug);
  if (!tracker || !tracker.isPublished) {
    return { title: { absolute: `Tracker Not Found | ${SITE_BRAND_NAME}` } };
  }

  const pageTitle = `${tracker.name} | ${SITE_BRAND_NAME}`;
  const ogImage = `/api/og?tracker=${encodeURIComponent(tracker.slug)}&view=home`;
  const canonicalPath = `/${tracker.slug}`;

  return {
    title: {
      absolute: pageTitle,
    },
    description: tracker.description,
    alternates: {
      canonical: canonicalPath,
      types: {
        'application/rss+xml': `/feed.xml?tracker=${encodeURIComponent(tracker.slug)}`,
      },
    },
    openGraph: {
      type: 'website',
      title: pageTitle,
      description: tracker.description,
      url: `${getSiteUrl()}${canonicalPath}`,
      siteName: SITE_BRAND_NAME,
      images: [
        {
          url: ogImage,
          width: 1200,
          height: 630,
          alt: tracker.name,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: pageTitle,
      description: tracker.description,
      images: [ogImage],
    },
  };
}

export default async function DynamicTrackerPage({ params }: TrackerPageProps) {
  const { trackerSlug } = await params;
  if (!isValidTrackerSlug(trackerSlug)) {
    notFound();
  }
  const tracker = await getHydratedTracker(trackerSlug);
  if (!tracker || !tracker.isPublished) {
    notFound();
  }

  const totalCount = tracker.series.reduce((sum, s) => sum + s.totalCount, 0);
  const foundCount = tracker.series.reduce((sum, s) => sum + s.foundCount, 0);
  const sealedBoxSummary = await getSealedBoxSummaryForTracker(tracker.id).catch(() => null);
  const boxMarketCents =
    sealedBoxSummary?.product.latestTcgMarketCents ??
    sealedBoxSummary?.product.latestEbayMarketCents ??
    null;
  const iconicMap = getTrackerIconicMap(tracker.slug, tracker.seoConfig.iconicNumbers);
  const primarySeries = tracker.series[0];

  // Aggregate recent activity across ALL series (preserving each series's canonical serial padWidth)
  const recentActivity = tracker.series
    .flatMap((s) => {
      const seriesPadWidth = Math.max(2, s.serialMax.toString().length);
      return buildRecentActivity(s.cards, {
        limit: 12,
        iconicMap,
        padWidth: seriesPadWidth,
      });
    })
    .sort((a, b) => b.timestamp - a.timestamp || b.cardId - a.cardId)
    .slice(0, 6);

  // Compute true supply context when an official registry census is attached
  const registryCensus = primarySeries?.registryCensus ?? null;
  let supplyContext: {
    verifiedCount: number;
    unattributedSlabs: number;
    maxEstSealed: number;
    servicesLabel: string;
  } | null = null;

  if (primarySeries && registryCensus && registryCensus.entries.length > 0) {
    const auditedServices = new Set(
      registryCensus.entries.map((entry) => entry.service.trim().toUpperCase())
    );
    const totalAuditedPop = registryCensus.entries.reduce(
      (sum, entry) => sum + Math.max(0, entry.totalGraded),
      0
    );
    const trackedInAuditedServices = primarySeries.cards.filter(
      (card) =>
        card.found &&
        card.grading &&
        auditedServices.has(card.grading.service.trim().toUpperCase())
    ).length;
    const unattributedSlabs = Math.max(0, totalAuditedPop - trackedInAuditedServices);
    const maxEstSealed = Math.max(
      0,
      primarySeries.totalCount - primarySeries.foundCount - unattributedSlabs
    );

    if (unattributedSlabs > 0) {
      supplyContext = {
        verifiedCount: primarySeries.foundCount,
        unattributedSlabs,
        maxEstSealed,
        servicesLabel: registryCensus.entries.map((entry) => entry.service).join('/'),
      };
    }
  }

  const referenceImageUrl = tracker.themeConfig.referenceImageUrl;
  const motifLabel = tracker.themeConfig.motifLabel;
  const siteUrl = getSiteUrl();
  const trackerUrl = `${siteUrl}/${tracker.slug}`;

  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: tracker.name,
    description: tracker.description,
    url: trackerUrl,
    isPartOf: {
      '@type': 'WebSite',
      name: SITE_BRAND_NAME,
      url: siteUrl,
    },
    mainEntity: {
      '@type': 'Dataset',
      name: `${tracker.name} Serialized Card Registry`,
      description: tracker.description,
      url: trackerUrl,
      numberOfItems: totalCount,
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <main className="w-full max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 pt-2.5 sm:pt-5 pb-8 space-y-2.5 sm:space-y-4">
      {/* Thematic Hero + Progress Band */}
      <section
        aria-label="Overall tracker progress"
        className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-5 items-center bg-chocobo-surface border border-chocobo-gold/30 rounded-lg px-3 py-3 sm:px-5 sm:py-4"
      >
        <div className="lg:col-span-7 flex items-center gap-3 sm:gap-4 min-w-0">
          {referenceImageUrl && (
            <PosterSpotlightButton
              imageUrl={referenceImageUrl}
              title={tracker.name}
              setName={tracker.setName}
              loreHeadline={tracker.themeConfig.loreHeadline}
              loreBlurb={tracker.themeConfig.loreBlurb}
              artistName={tracker.themeConfig.artistName}
              cardCode={tracker.themeConfig.cardCode}
            />
          )}
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
              <span className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-chocobo-recessed border border-chocobo-gold/30 text-chocobo-gold">
                {tracker.game}
              </span>
              {motifLabel && (
                <span className="text-[10px] sm:text-[11px] font-medium px-2 py-0.5 rounded bg-chocobo-gold/10 border border-chocobo-gold/25 text-chocobo-gold-bright">
                  {motifLabel}
                </span>
              )}
              <span className="hidden sm:inline text-xs text-chocobo-muted truncate">
                {tracker.setName}
              </span>
            </div>
            <h1 className="font-display text-lg sm:text-3xl font-bold tracking-wide text-chocobo-gold leading-tight">
              {tracker.name}
            </h1>
            {tracker.description && (
              <p className="text-xs sm:text-sm text-chocobo-muted leading-snug sm:leading-relaxed line-clamp-2 sm:line-clamp-none">
                {tracker.description}
              </p>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-2 sm:space-y-2.5">
          <ProgressBar
            current={foundCount}
            total={totalCount}
            remainingLabel={supplyContext ? 'untracked' : 'unpulled'}
          />

          {supplyContext && (
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-md bg-chocobo-recessed/80 border border-chocobo-gold/20 px-2.5 py-1.5 text-[11px] text-chocobo-light/90 tabular-nums">
              <span>
                <strong className="text-chocobo-gold-bright font-semibold">
                  {supplyContext.verifiedCount} verified
                </strong>{' '}
                &middot; {supplyContext.unattributedSlabs}+ unattributed{' '}
                {supplyContext.servicesLabel} slabs &middot; &le;{supplyContext.maxEstSealed} est.
                sealed
              </span>
              <Link
                href={`/${tracker.slug}/stats#pop-report`}
                className="text-chocobo-gold hover:text-chocobo-gold-bright font-semibold hover:underline whitespace-nowrap"
              >
                Pop Census &rarr;
              </Link>
            </div>
          )}

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end gap-2 text-xs">
            {sealedBoxSummary && (
              <Link
                href={`/boxes/${sealedBoxSummary.product.slug}`}
                className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1 min-h-[38px] sm:min-h-0 border border-chocobo-gold/40 bg-chocobo-gold/10 hover:bg-chocobo-gold/20 hover:border-chocobo-gold text-chocobo-gold-bright font-semibold py-1.5 px-3 rounded transition-colors tabular-nums whitespace-nowrap"
              >
                {boxMarketCents !== null
                  ? `Collector Box: ${formatCentsUsd(boxMarketCents)} →`
                  : 'Collector Box Index →'}
              </Link>
            )}
            {(() => {
              const primaryShopLink = tracker.affiliateLinksEnabled
                ? findPrimaryAffiliateLink(tracker.affiliateConfig, 'eBay')
                : null;
              return primaryShopLink ? (
                <a
                  href={primaryShopLink.url}
                  target="_blank"
                  rel="sponsored noopener noreferrer"
                  className="col-span-2 sm:col-span-1 inline-flex items-center justify-center min-h-[38px] sm:min-h-0 border border-chocobo-gold/40 bg-chocobo-recessed hover:border-chocobo-gold hover:text-chocobo-gold-bright text-chocobo-gold py-1.5 px-3 rounded transition-colors"
                >
                  Shop {primaryShopLink.merchant} (Paid Link) &rarr;
                </a>
              ) : null;
            })()}
            <Link
              href={`/${tracker.slug}/stats`}
              className="inline-flex items-center justify-center min-h-[38px] sm:min-h-0 border border-chocobo-light/15 hover:border-chocobo-gold/50 text-chocobo-muted hover:text-chocobo-light py-1.5 px-3 rounded transition-colors"
            >
              Tracker Stats
            </Link>
            <Link
              href={`/${tracker.slug}/submit`}
              className="inline-flex items-center justify-center min-h-[38px] sm:min-h-0 border border-chocobo-gold/60 hover:bg-chocobo-gold hover:text-chocobo-dark text-chocobo-gold font-semibold py-1.5 px-3 rounded transition-colors"
            >
              Submit Update
            </Link>
          </div>
        </div>
      </section>

      <TrackerSponsorBanner sponsor={tracker.sponsorConfig} />

      {recentActivity.length > 0 && (
        <LatestActivityStrip
          events={recentActivity}
          cardHrefPrefix={`/${tracker.slug}/card`}
          includeSeriesParam={tracker.series.length > 1}
        />
      )}

      <MultiTrackerGrid
        trackerSlug={tracker.slug}
        seriesList={tracker.series}
        iconicMap={iconicMap}
        hasCensusSlabs={Boolean(supplyContext)}
      />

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
