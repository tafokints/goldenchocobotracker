import type { Metadata } from 'next';
import HubAdminLink from '@/components/HubAdminLink';
import HubDirectory from '@/components/HubDirectory';
import { listPublishedTrackers } from '@/lib/multi-tracker';
import { getSiteUrl, SITE_BRAND_NAME } from '@/lib/site-config';
import { DEFAULT_TRACKER_SLUG } from '@/lib/tracker-store';

export const revalidate = 300;

const HUB_TITLE = `${SITE_BRAND_NAME} — Multi-Set Serialized Card Trackers`;
const HUB_DESCRIPTION =
  'Browse live community trackers for Magic: The Gathering and serialized collectible card runs, including pull progress, official grading census comparisons, and realized sale comps.';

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
  const trackerList = await listPublishedTrackers();
  const siteUrl = getSiteUrl();

  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${siteUrl}/#website`,
        name: SITE_BRAND_NAME,
        alternateName: ['Serialized Card Tracker', 'Golden Chocobo Tracker'],
        url: siteUrl,
        description: HUB_DESCRIPTION,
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
              Serialized Card Trackers
            </h1>
            <p className="text-xs sm:text-sm text-chocobo-muted mt-1">
              Community-verified pull tracking, official grading census comparisons, and realized
              sale comps across flagship serialized runs.
            </p>
          </div>
          <HubAdminLink />
        </div>

        <HubDirectory trackers={trackerList} defaultTrackerSlug={DEFAULT_TRACKER_SLUG} />
      </main>
    </>
  );
}
