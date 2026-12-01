import type { MetadataRoute } from 'next';
import { isIconicNumber, normalizeIconicMap } from '@/lib/iconic-numbers';
import { getHydratedTracker, listPublishedTrackers } from '@/lib/multi-tracker';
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

  const cardPages: MetadataRoute.Sitemap = [];
  const defaultCardDates: Date[] = [];

  try {
    const defaultCards = await getCards();
    for (const card of defaultCards) {
      // Index only discovered cards and iconic grails (avoids thin unpulled placeholder bloat)
      if (!card.found && !isIconicNumber(card.id)) continue;
      const padded = card.id.toString().padStart(2, '0');
      const cardDate = deriveCardLastModified(card);
      defaultCardDates.push(cardDate);
      cardPages.push({
        url: `${baseUrl}/card/${padded}`,
        lastModified: cardDate,
        changeFrequency: card.found ? 'weekly' : 'monthly',
        priority: card.found ? 0.75 : 0.55,
      });
    }
  } catch {
    // Graceful fallback if store unavailable during static build
  }

  const defaultLastModified = latestDateOf(defaultCardDates);
  const extraTrackerPages: MetadataRoute.Sitemap = [];
  const allTrackerDates: Date[] = [defaultLastModified];

  try {
    const published = await listPublishedTrackers();
    for (const tracker of published) {
      if (tracker.slug === DEFAULT_TRACKER_SLUG) continue;

      const trackerCardPages: MetadataRoute.Sitemap = [];
      const trackerDates: Date[] = [];

      try {
        const hydrated = await getHydratedTracker(tracker.slug);
        if (hydrated && hydrated.isPublished) {
          const isMultiSeries = hydrated.series.length > 1;
          const iconicMap = normalizeIconicMap(hydrated.seoConfig.iconicNumbers, {});

          for (const s of hydrated.series) {
            const padWidth = Math.max(2, s.serialMax.toString().length);
            const seriesQuery = isMultiSeries ? `?series=${encodeURIComponent(s.slug)}` : '';
            let included = 0;

            for (const card of s.cards) {
              if (included >= MAX_SITEMAP_CARDS_PER_SERIES) break;
              if (!card.found && !isIconicNumber(card.id, iconicMap)) continue;
              const padded = card.id.toString().padStart(padWidth, '0');
              const cardDate = deriveCardLastModified(card);
              trackerDates.push(cardDate);
              trackerCardPages.push({
                url: `${baseUrl}/t/${tracker.slug}/card/${padded}${seriesQuery}`,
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

      extraTrackerPages.push(
        {
          url: `${baseUrl}/t/${tracker.slug}`,
          lastModified: trackerLastModified,
          changeFrequency: 'daily',
          priority: 0.9,
        },
        {
          url: `${baseUrl}/t/${tracker.slug}/stats`,
          lastModified: trackerLastModified,
          changeFrequency: 'daily',
          priority: 0.8,
        },
        ...trackerCardPages
      );
    }
  } catch {
    // Graceful fallback during static build without DB access
  }

  const hubLastModified = latestDateOf(allTrackerDates);

  return [
    {
      url: baseUrl,
      lastModified: defaultLastModified,
      changeFrequency: 'daily',
      priority: 1,
    },
    {
      url: `${baseUrl}/hub`,
      lastModified: hubLastModified,
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/stats`,
      lastModified: defaultLastModified,
      changeFrequency: 'daily',
      priority: 0.85,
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
    ...extraTrackerPages,
    ...cardPages,
  ];
}
