import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { Redis } from '@upstash/redis';
import { revalidateTag, unstable_cache } from 'next/cache';
import {
  getDb,
  hasDatabaseEnv,
  serialItems,
  series,
  trackers,
  type RegistryCensusSnapshot,
  type TrackerSeoConfig,
  type TrackerThemeConfig,
} from '@/db';
import type { TrackerSponsorConfig } from '@/lib/affiliate';
import { hasRedisEnv } from '@/lib/redis-cards';
import { normalizeHost } from '@/lib/routing';
import {
  DEFAULT_SERIES_SLUG,
  DEFAULT_TRACKER_CONFIG,
  DEFAULT_TRACKER_SLUG,
  HUB_CACHE_TAG,
  getCards,
  getTrackerContextBySlug,
  readSeriesCardsFromPostgres,
  trackerCacheTag,
} from '@/lib/tracker-store';
import type { ResolvedCard } from '@/lib/types';

export { HUB_CACHE_TAG };
export const DOMAIN_REDIS_PREFIX = 'tracker:domain:';

export interface TrackerSummary {
  id: string;
  slug: string;
  customDomain: string | null;
  name: string;
  game: string;
  setName: string;
  description: string;
  accentHex: string;
  bgHex: string;
  motifLabel?: string;
  referenceImageUrl?: string;
  seriesCount: number;
  totalSerials: number;
  foundCount: number;
  affiliateLinksEnabled: boolean;
  isPublished: boolean;
}

export interface SeriesWithCards {
  id: string;
  slug: string;
  name: string;
  serialMin: number;
  serialMax: number;
  totalCount: number;
  foundCount: number;
  registryCensus?: RegistryCensusSnapshot | null;
  cards: ResolvedCard[];
}

export interface HydratedTracker {
  id: string;
  slug: string;
  customDomain: string | null;
  name: string;
  game: string;
  setName: string;
  description: string;
  themeConfig: TrackerThemeConfig;
  seoConfig: TrackerSeoConfig;
  affiliateConfig: typeof DEFAULT_TRACKER_CONFIG.affiliateConfig;
  sponsorConfig: TrackerSponsorConfig | null;
  communityLinks: typeof DEFAULT_TRACKER_CONFIG.communityLinks;
  affiliateLinksEnabled: boolean;
  isPublished: boolean;
  series: SeriesWithCards[];
}

export function revalidateHubCache(): void {
  try {
    revalidateTag(HUB_CACHE_TAG);
  } catch {
    // Safe no-op outside Next.js request context
  }
}

/**
 * Syncs custom domain -> tracker slug mapping to Upstash Redis so Edge Middleware
 * can resolve newly added custom domains in ~2ms without touching Postgres.
 */
export async function syncDomainRouteInRedis(
  customDomain: string | null | undefined,
  trackerSlug: string,
  previousDomain?: string | null
): Promise<void> {
  if (!hasRedisEnv()) return;
  const redis = Redis.fromEnv();

  if (previousDomain) {
    const cleanPrev = normalizeHost(previousDomain);
    if (cleanPrev && cleanPrev !== normalizeHost(customDomain)) {
      await redis.del(`${DOMAIN_REDIS_PREFIX}${cleanPrev}`);
    }
  }

  if (customDomain) {
    const clean = normalizeHost(customDomain);
    if (clean) {
      await redis.set(`${DOMAIN_REDIS_PREFIX}${clean}`, trackerSlug);
    }
  }
}

async function fetchPublishedTrackersUncached(): Promise<TrackerSummary[]> {
  if (hasDatabaseEnv()) {
    try {
      const db = getDb();
      const trackerRows = await db
        .select()
        .from(trackers)
        .where(eq(trackers.isPublished, true))
        .orderBy(asc(trackers.createdAt));

      if (trackerRows.length > 0) {
        const trackerIds = trackerRows.map((t) => t.id);
        const allSeriesRows = await db
          .select()
          .from(series)
          .where(inArray(series.trackerId, trackerIds))
          .orderBy(asc(series.sortOrder));

        const foundBySeriesId = new Map<string, number>();
        if (allSeriesRows.length > 0) {
          const seriesIds = allSeriesRows.map((s) => s.id);
          const verifiedCounts = await db
            .select({
              seriesId: serialItems.seriesId,
              foundCount: sql<number>`count(*)::int`,
            })
            .from(serialItems)
            .where(and(inArray(serialItems.seriesId, seriesIds), eq(serialItems.status, 'verified')))
            .groupBy(serialItems.seriesId);

          for (const row of verifiedCounts) {
            foundBySeriesId.set(row.seriesId, Number(row.foundCount) || 0);
          }
        }

        const seriesByTrackerId = new Map<string, typeof allSeriesRows>();
        for (const s of allSeriesRows) {
          const list = seriesByTrackerId.get(s.trackerId) || [];
          list.push(s);
          seriesByTrackerId.set(s.trackerId, list);
        }

        return trackerRows.map((t) => {
          const seriesRows = seriesByTrackerId.get(t.id) || [];
          let totalSerials = 0;
          let foundCount = 0;

          for (const s of seriesRows) {
            totalSerials += s.serialMax - s.serialMin + 1;
            foundCount += foundBySeriesId.get(s.id) ?? 0;
          }

          return {
            id: t.id,
            slug: t.slug,
            customDomain: t.customDomain,
            name: t.name,
            game: t.game,
            setName: t.setName,
            description: t.description,
            accentHex: t.themeConfig?.accentHex || '#D6A73D',
            bgHex: t.themeConfig?.bgHex || '#1B1612',
            motifLabel:
              t.themeConfig?.motifLabel ||
              (t.slug === DEFAULT_TRACKER_SLUG ? DEFAULT_TRACKER_CONFIG.themeConfig.motifLabel : undefined),
            referenceImageUrl:
              t.themeConfig?.referenceImageUrl ||
              (t.slug === DEFAULT_TRACKER_SLUG
                ? DEFAULT_TRACKER_CONFIG.themeConfig.referenceImageUrl
                : undefined),
            seriesCount: seriesRows.length,
            totalSerials,
            foundCount,
            affiliateLinksEnabled: t.affiliateLinksEnabled,
            isPublished: t.isPublished,
          };
        });
      }
    } catch (error) {
      console.warn('Postgres hub query not ready yet, falling back to default tracker:', error);
    }
  }

  // Fallback before Postgres is provisioned: show Golden Chocobo Tracker seamlessly in /hub
  const defaultCards = await getCards();
  return [
    {
      id: 'default-golden-chocobo',
      slug: DEFAULT_TRACKER_SLUG,
      customDomain: DEFAULT_TRACKER_CONFIG.customDomain,
      name: DEFAULT_TRACKER_CONFIG.name,
      game: DEFAULT_TRACKER_CONFIG.game,
      setName: DEFAULT_TRACKER_CONFIG.setName,
      description: DEFAULT_TRACKER_CONFIG.description,
      accentHex: DEFAULT_TRACKER_CONFIG.themeConfig.accentHex,
      bgHex: DEFAULT_TRACKER_CONFIG.themeConfig.bgHex,
      motifLabel: DEFAULT_TRACKER_CONFIG.themeConfig.motifLabel,
      referenceImageUrl: DEFAULT_TRACKER_CONFIG.themeConfig.referenceImageUrl,
      seriesCount: 1,
      totalSerials: defaultCards.length || 77,
      foundCount: defaultCards.filter((c) => c.found).length,
      affiliateLinksEnabled: true,
      isPublished: true,
    },
  ];
}

const getCachedPublishedTrackers = unstable_cache(
  async () => fetchPublishedTrackersUncached(),
  ['published-trackers-hub-v3'],
  { revalidate: 300, tags: [HUB_CACHE_TAG] }
);

export async function listPublishedTrackers(): Promise<TrackerSummary[]> {
  return getCachedPublishedTrackers();
}

async function hydrateTrackerUncached(slug: string): Promise<HydratedTracker | null> {
  if (hasDatabaseEnv()) {
    try {
      const ctx = await getTrackerContextBySlug(slug);
      if (ctx) {
        const seriesWithCards: SeriesWithCards[] = [];
        for (const s of ctx.seriesList) {
          const cards = await readSeriesCardsFromPostgres(s);
          seriesWithCards.push({
            id: s.id,
            slug: s.slug,
            name: s.name,
            serialMin: s.serialMin,
            serialMax: s.serialMax,
            totalCount: cards.length,
            foundCount: cards.filter((c) => c.found).length,
            registryCensus: s.registryCensus ?? null,
            cards,
          });
        }

        const isDefault = ctx.tracker.slug === DEFAULT_TRACKER_SLUG;
        const resolvedAffiliateConfig =
          ctx.tracker.affiliateConfig && ctx.tracker.affiliateConfig.length > 0
            ? ctx.tracker.affiliateConfig
            : isDefault
              ? DEFAULT_TRACKER_CONFIG.affiliateConfig
              : [];
        const resolvedCommunityLinks =
          ctx.tracker.communityLinks && ctx.tracker.communityLinks.length > 0
            ? ctx.tracker.communityLinks
            : isDefault
              ? DEFAULT_TRACKER_CONFIG.communityLinks
              : [];

        return {
          id: ctx.tracker.id,
          slug: ctx.tracker.slug,
          customDomain: ctx.tracker.customDomain,
          name: ctx.tracker.name,
          game: ctx.tracker.game,
          setName: ctx.tracker.setName,
          description: ctx.tracker.description,
          themeConfig: {
            ...(isDefault ? DEFAULT_TRACKER_CONFIG.themeConfig : {}),
            ...ctx.tracker.themeConfig,
            accentHex: ctx.tracker.themeConfig?.accentHex || '#D6A73D',
            bgHex: ctx.tracker.themeConfig?.bgHex || '#1B1612',
            fgHex: ctx.tracker.themeConfig?.fgHex || '#F6EFE4',
          },
          seoConfig: {
            ...(isDefault ? DEFAULT_TRACKER_CONFIG.seoConfig : {}),
            ...(ctx.tracker.seoConfig || {}),
          },
          affiliateConfig: resolvedAffiliateConfig,
          sponsorConfig: ctx.tracker.sponsorConfig ?? null,
          communityLinks: resolvedCommunityLinks,
          affiliateLinksEnabled: ctx.tracker.affiliateLinksEnabled,
          isPublished: ctx.tracker.isPublished,
          series: seriesWithCards,
        };
      }
    } catch (error) {
      console.warn(`Postgres tracker query failed for ${slug}, checking fallback:`, error);
    }
  }

  // Fallback for `/t/golden-chocobo` before Postgres migration runs
  if (slug === DEFAULT_TRACKER_SLUG) {
    const cards = await getCards();
    return {
      id: 'default-golden-chocobo',
      slug: DEFAULT_TRACKER_SLUG,
      customDomain: DEFAULT_TRACKER_CONFIG.customDomain,
      name: DEFAULT_TRACKER_CONFIG.name,
      game: DEFAULT_TRACKER_CONFIG.game,
      setName: DEFAULT_TRACKER_CONFIG.setName,
      description: DEFAULT_TRACKER_CONFIG.description,
      themeConfig: DEFAULT_TRACKER_CONFIG.themeConfig,
      seoConfig: DEFAULT_TRACKER_CONFIG.seoConfig,
      affiliateConfig: DEFAULT_TRACKER_CONFIG.affiliateConfig,
      sponsorConfig: null,
      communityLinks: DEFAULT_TRACKER_CONFIG.communityLinks,
      affiliateLinksEnabled: true,
      isPublished: true,
      series: [
        {
          id: 'default-series',
          slug: DEFAULT_SERIES_SLUG,
          name: 'Golden Chocobo',
          serialMin: 1,
          serialMax: cards.length || 77,
          totalCount: cards.length || 77,
          foundCount: cards.filter((c) => c.found).length,
          registryCensus: null,
          cards,
        },
      ],
    };
  }

  return null;
}

export async function getHydratedTracker(slug: string): Promise<HydratedTracker | null> {
  const cached = unstable_cache(
    async () => hydrateTrackerUncached(slug),
    [`hydrated-tracker-${slug}-v4`],
    {
      revalidate: 300,
      tags: [HUB_CACHE_TAG, trackerCacheTag(slug)],
    }
  );
  return cached();
}
