import type { MetadataRoute } from 'next';
import { getHydratedTracker, listPublishedTrackers } from '@/lib/multi-tracker';
import { getSiteUrl } from '@/lib/site-config';
import { DEFAULT_TRACKER_SLUG } from '@/lib/tracker-store';
import { TOTAL_CHOCOBO_CARDS } from '@/lib/validation';

const MAX_SERIES_SITEMAP_CARDS = 500;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = getSiteUrl();
  const lastModified = new Date();

  const cardPages: MetadataRoute.Sitemap = Array.from({ length: TOTAL_CHOCOBO_CARDS }, (_, i) => {
    const padded = (i + 1).toString().padStart(2, '0');
    return {
      url: `${baseUrl}/card/${padded}`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.7,
    };
  });

  const extraTrackerPages: MetadataRoute.Sitemap = [];
  try {
    const published = await listPublishedTrackers();
    for (const tracker of published) {
      if (tracker.slug === DEFAULT_TRACKER_SLUG) continue;
      extraTrackerPages.push(
        {
          url: `${baseUrl}/t/${tracker.slug}`,
          lastModified,
          changeFrequency: 'daily',
          priority: 0.9,
        },
        {
          url: `${baseUrl}/t/${tracker.slug}/stats`,
          lastModified,
          changeFrequency: 'daily',
          priority: 0.75,
        }
      );

      try {
        const hydrated = await getHydratedTracker(tracker.slug);
        if (hydrated && hydrated.isPublished) {
          const isMultiSeries = hydrated.series.length > 1;
          for (const s of hydrated.series) {
            const count = s.serialMax - s.serialMin + 1;
            if (count <= 0 || count > MAX_SERIES_SITEMAP_CARDS) continue;
            const padWidth = Math.max(2, s.serialMax.toString().length);
            const seriesQuery = isMultiSeries ? `?series=${encodeURIComponent(s.slug)}` : '';
            for (let serial = s.serialMin; serial <= s.serialMax; serial++) {
              const padded = serial.toString().padStart(padWidth, '0');
              extraTrackerPages.push({
                url: `${baseUrl}/t/${tracker.slug}/card/${padded}${seriesQuery}`,
                lastModified,
                changeFrequency: 'weekly',
                priority: 0.65,
              });
            }
          }
        }
      } catch {
        // Skip individual tracker card enumeration if DB/cache is temporarily unavailable
      }
    }
  } catch {
    // Graceful fallback during static build without DB access
  }

  return [
    {
      url: baseUrl,
      lastModified,
      changeFrequency: 'daily',
      priority: 1,
    },
    {
      url: `${baseUrl}/hub`,
      lastModified,
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/stats`,
      lastModified,
      changeFrequency: 'daily',
      priority: 0.85,
    },
    {
      url: `${baseUrl}/methodology`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    {
      url: `${baseUrl}/privacy`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.4,
    },
    ...extraTrackerPages,
    ...cardPages,
  ];
}
