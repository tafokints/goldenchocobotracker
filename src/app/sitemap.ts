import type { MetadataRoute } from 'next';
import { getTrackerIconicMap, isIconicNumber } from '@/lib/iconic-numbers';
import { getHydratedTracker, listPublishedTrackers } from '@/lib/multi-tracker';
import { listSealedProductSlugs, listSealedSetsSummary } from '@/lib/sealed-store';
import { getSiteUrl } from '@/lib/site-config';
import { DEFAULT_TRACKER_SLUG, getCards } from '@/lib/tracker-store';
import type { ResolvedCard } from '@/lib/types';

export const revalidate = 300;

const MAX_SITEMAP_CARDS_PER_SERIES = 1000;
const FALLBACK_SITE_DATE = new Date('2026-11-30T00:00:00.000Z');

function deriveCardLastModified(card: ResolvedCard): Date {
  const candidates = [
    card.priceDate,
    card.grading?.dateGraded,
    card.dateFound,
    ...card.priceHistory.map((e) => e.date),
  ];

  let latestMs = 0;
  for (const raw of candidates) {
    if (!raw) continue;
    const ms = new Date(raw).getTime();
    if (!Number.isNaN(ms) && ms > latestMs) {
      latestMs = ms;
    }
  }
  return latestMs > 0 ? new Date(latestMs) : FALLBACK_SITE_DATE;
}

function latestDateOf(dates: Date[]): Date {
  let latest = FALLBACK_SITE_DATE.getTime();
  for (const d of dates) {
    if (d.getTime() > latest) latest = d.getTime();
  }
  return new Date(latest);
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = getSiteUrl();
  const trackerPages: MetadataRoute.Sitemap = [];
  const allTrackerDates: Date[] = [];

  try {
    const published = await listPublishedTrackers();
    for (const tracker of published) {
      const trackerCardPages: MetadataRoute.Sitemap = [];
      const trackerDates: Date[] = [];

      try {
        const hydrated = await getHydratedTracker(tracker.slug);
        if (hydrated && hydrated.isPublished) {
          const isMultiSeries = hydrated.series.length > 1;
          const iconicMap = getTrackerIconicMap(hydrated.slug, hydrated.seoConfig.iconicNumbers);

          for (const s of hydrated.series) {
            const padWidth = Math.max(2, s.serialMax.toString().length);
            const seriesQuery = isMultiSeries ? `?series=${encodeURIComponent(s.slug)}` : '';
            let included = 0;

            for (const card of s.cards) {
              if (included >= MAX_SITEMAP_CARDS_PER_SERIES) break;
              // Index only discovered cards and iconic grails (avoids thin unpulled placeholder bloat)
              if (!card.found && !isIconicNumber(card.id, iconicMap)) continue;
              const padded = card.id.toString().padStart(padWidth, '0');
              const cardDate = deriveCardLastModified(card);
              trackerDates.push(cardDate);
              trackerCardPages.push({
                url: `${baseUrl}/${tracker.slug}/card/${padded}${seriesQuery}`,
                lastModified: cardDate,
                changeFrequency: card.found ? 'weekly' : 'monthly',
                priority: card.found ? 0.75 : 0.55,
              });
              included++;
            }
          }
        }
      } catch {
        // Skip individual tracker card enumeration if DB/cache is temporarily unavailable
      }

      const trackerLastModified = latestDateOf(trackerDates);
      allTrackerDates.push(trackerLastModified);

      trackerPages.push(
        {
          url: `${baseUrl}/${tracker.slug}`,
          lastModified: trackerLastModified,
          changeFrequency: 'daily',
          priority: 0.95,
        },
        {
          url: `${baseUrl}/${tracker.slug}/stats`,
          lastModified: trackerLastModified,
          changeFrequency: 'daily',
          priority: 0.85,
        },
        ...trackerCardPages
      );
    }
  } catch {
    // Graceful fallback during static build without DB access
    try {
      const defaultCards = await getCards();
      const defaultDates: Date[] = [];
      const fallbackCards: MetadataRoute.Sitemap = [];
      for (const card of defaultCards) {
        if (!card.found && !isIconicNumber(card.id)) continue;
        const padded = card.id.toString().padStart(2, '0');
        const cardDate = deriveCardLastModified(card);
        defaultDates.push(cardDate);
        fallbackCards.push({
          url: `${baseUrl}/${DEFAULT_TRACKER_SLUG}/card/${padded}`,
          lastModified: cardDate,
          changeFrequency: card.found ? 'weekly' : 'monthly',
          priority: card.found ? 0.75 : 0.55,
        });
      }
      const defaultLastModified = latestDateOf(defaultDates);
      allTrackerDates.push(defaultLastModified);
      trackerPages.push(
        {
          url: `${baseUrl}/${DEFAULT_TRACKER_SLUG}`,
          lastModified: defaultLastModified,
          changeFrequency: 'daily',
          priority: 0.95,
        },
        {
          url: `${baseUrl}/${DEFAULT_TRACKER_SLUG}/stats`,
          lastModified: defaultLastModified,
          changeFrequency: 'daily',
          priority: 0.85,
        },
        ...fallbackCards
      );
    } catch {
      // Ignore fallback error
    }
  }

  const hubLastModified = latestDateOf(allTrackerDates);

  let boxPages: MetadataRoute.Sitemap = [];
  try {
    const [sealedSlugs, sealedSets] = await Promise.all([
      listSealedProductSlugs(),
      listSealedSetsSummary(),
    ]);
    boxPages = [
      {
        url: `${baseUrl}/boxes`,
        lastModified: hubLastModified,
        changeFrequency: 'daily',
        priority: 0.95,
      },
      {
        url: `${baseUrl}/boxes/deals`,
        lastModified: hubLastModified,
        changeFrequency: 'daily',
        priority: 0.9,
      },
      {
        url: `${baseUrl}/boxes/sets`,
        lastModified: hubLastModified,
        changeFrequency: 'daily',
        priority: 0.85,
      },
      {
        url: `${baseUrl}/boxes/compare`,
        lastModified: hubLastModified,
        changeFrequency: 'daily',
        priority: 0.8,
      },
      ...sealedSets.map((set) => ({
        url: `${baseUrl}/boxes/sets/${set.setSlug}`,
        lastModified: set.lastSyncedAt ? new Date(set.lastSyncedAt) : hubLastModified,
        changeFrequency: 'daily' as const,
        priority: 0.82,
      })),
      ...sealedSlugs.map((item) => ({
        url: `${baseUrl}/boxes/${item.slug}`,
        lastModified: item.lastSyncedAt ?? hubLastModified,
        changeFrequency: 'daily' as const,
        priority: 0.75,
      })),
    ];
  } catch {
    boxPages = [
      {
        url: `${baseUrl}/boxes`,
        lastModified: hubLastModified,
        changeFrequency: 'daily',
        priority: 0.95,
      },
      {
        url: `${baseUrl}/boxes/deals`,
        lastModified: hubLastModified,
        changeFrequency: 'daily',
        priority: 0.9,
      },
      {
        url: `${baseUrl}/boxes/sets`,
        lastModified: hubLastModified,
        changeFrequency: 'daily',
        priority: 0.85,
      },
      {
        url: `${baseUrl}/boxes/compare`,
        lastModified: hubLastModified,
        changeFrequency: 'daily',
        priority: 0.8,
      },
    ];
  }

  return [
    {
      url: baseUrl,
      lastModified: hubLastModified,
      changeFrequency: 'daily',
      priority: 1,
    },
    {
      url: `${baseUrl}/partners`,
      lastModified: FALLBACK_SITE_DATE,
      changeFrequency: 'weekly',
      priority: 0.6,
    },
    {
      url: `${baseUrl}/methodology`,
      lastModified: FALLBACK_SITE_DATE,
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    {
      url: `${baseUrl}/privacy`,
      lastModified: FALLBACK_SITE_DATE,
      changeFrequency: 'monthly',
      priority: 0.4,
    },
    ...boxPages,
    ...trackerPages,
  ];
}
