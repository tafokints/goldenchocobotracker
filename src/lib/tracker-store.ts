import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { revalidateTag, unstable_cache } from 'next/cache';
import {
  auditLogs,
  getDb,
  hasDatabaseEnv,
  priceEvents,
  serialItems,
  series,
  trackers,
} from '@/db';
import {
  COMMUNITY_RESOURCE_LINKS,
  FEATURED_AFFILIATE_LINKS,
  resolveCardLinks,
} from '@/lib/affiliate';
import { GOLDEN_CHOCOBO_ICONIC_NUMBERS } from '@/lib/iconic-numbers';
import { attachResolvedImages, resolveCardImage } from '@/lib/card-images';
import {
  CARDS_CACHE_TAG,
  getResolvedCards as getRedisResolvedCards,
  readCardsDirect as readRedisCardsDirect,
  writeCards as writeRedisCards,
} from '@/lib/redis-cards';
import type {
  ChocoboCard,
  DiscoveryKind,
  GradeSnapshot,
  GradingSubgrades,
  PriceHistoryEntry,
  PullChannel,
  ResolvedCard,
  VerificationTier,
} from '@/lib/types';

export const DEFAULT_TRACKER_SLUG = 'golden-chocobo';
export const DEFAULT_SERIES_SLUG = 'golden-chocobo';
export const HUB_CACHE_TAG = 'trackers-hub';

const RAW_GRADE_SENTINEL: GradeSnapshot = { service: 'RAW', grade: 0 };

/**
 * Serializes `gradeAtSale` for Postgres JSONB:
 * - `undefined` -> SQL `NULL` (legacy/unspecified; falls back to card's current grading in stats)
 * - `null` -> `{ service: 'RAW', grade: 0 }` sentinel (explicitly sold raw, protected against later slabbing)
 * - `GradeSnapshot` -> stored verbatim
 */
export function serializeGradeAtSale(
  gradeAtSale: GradeSnapshot | null | undefined
): GradeSnapshot | null {
  if (gradeAtSale === undefined) return null;
  if (gradeAtSale === null) return RAW_GRADE_SENTINEL;
  return gradeAtSale;
}

/**
 * Hydrates Postgres `price_events.grade_at_sale` back into `PriceHistoryEntry['gradeAtSale']`:
 * - SQL `NULL` -> `undefined`
 * - `{ service: 'RAW', ... }` -> `null` (explicit raw comp)
 * - `GradeSnapshot` -> preserved object
 */
export function hydrateGradeAtSale(
  raw: GradeSnapshot | null | undefined
): GradeSnapshot | null | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (raw.service?.trim().toUpperCase() === 'RAW') return null;
  return raw;
}

export const DEFAULT_TRACKER_CONFIG = {
  slug: DEFAULT_TRACKER_SLUG,
  customDomain: null as string | null,
  name: 'Golden Chocobo Tracker',
  game: 'mtg',
  setName: 'Magic: The Gathering × Final Fantasy',
  description:
    "Track all 77 serialized Golden Chocobo cards from Magic: The Gathering's Final Fantasy collaboration.",
  themeConfig: {
    brandTitle: 'Golden Chocobo',
    motifLabel: 'Final Fantasy · Antique Gold',
    referenceImageUrl: '/images/chocobo-01.jpg',
    accentHex: '#D6A73D',
    bgHex: '#201A15',
    fgHex: '#FFF8F0',
    ipNotice:
      'Unofficial community fan tracker — not affiliated with, endorsed, or sponsored by Wizards of the Coast or Square Enix. Magic: The Gathering and Final Fantasy are trademarks of their respective owners.',
  },
  affiliateConfig: FEATURED_AFFILIATE_LINKS,
  communityLinks: COMMUNITY_RESOURCE_LINKS,
  seoConfig: {
    title: 'Golden Chocobo Tracker — MTG Final Fantasy Serialized Cards',
    description:
      "Track all 77 serialized Golden Chocobo cards from Magic: The Gathering's Final Fantasy collaboration.",
    ogImage: '/images/chocobo-01.jpg',
    iconicNumbers: Object.fromEntries(
      Object.entries(GOLDEN_CHOCOBO_ICONIC_NUMBERS).map(([k, v]) => [String(k), v])
    ),
  },
  affiliateLinksEnabled: true,
  isPublished: true,
};

export function trackerCacheTag(slug: string): string {
  return `tracker-${slug}`;
}

export function revalidateTrackerCache(slug: string = DEFAULT_TRACKER_SLUG): void {
  try {
    revalidateTag(CARDS_CACHE_TAG);
    revalidateTag(HUB_CACHE_TAG);
    revalidateTag(trackerCacheTag(slug));
  } catch {
    // Safe no-op outside Next.js request lifecycle
  }
}

export interface TrackerContext {
  tracker: typeof trackers.$inferSelect;
  seriesList: Array<typeof series.$inferSelect>;
}

/**
 * Fetches a tracker + its ordered series list from Postgres.
 */
export async function getTrackerContextBySlug(slug: string): Promise<TrackerContext | null> {
  if (!hasDatabaseEnv()) return null;
  const db = getDb();

  const [tracker] = await db.select().from(trackers).where(eq(trackers.slug, slug)).limit(1);
  if (!tracker) return null;

  const seriesList = await db
    .select()
    .from(series)
    .where(eq(series.trackerId, tracker.id))
    .orderBy(asc(series.sortOrder), asc(series.name));

  return { tracker, seriesList };
}

/**
 * Converts sparse `serial_items` + `price_events` rows for a series into a full 1..N `ResolvedCard[]`.
 */
export async function readSeriesCardsFromPostgres(
  seriesRow: typeof series.$inferSelect
): Promise<ResolvedCard[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(serialItems)
    .where(eq(serialItems.seriesId, seriesRow.id))
    .orderBy(asc(serialItems.serialNumber));

  const itemIds = rows.map((r) => r.id);
  const eventsByItemId = new Map<string, PriceHistoryEntry[]>();

  if (itemIds.length > 0) {
    const events = await db
      .select()
      .from(priceEvents)
      .where(inArray(priceEvents.itemId, itemIds))
      .orderBy(desc(priceEvents.eventDate), desc(priceEvents.createdAt));

    const seenByItemId = new Map<string, Map<string, PriceHistoryEntry>>();

    for (const ev of events) {
      const list = eventsByItemId.get(ev.itemId) || [];
      let seenForItem = seenByItemId.get(ev.itemId);
      if (!seenForItem) {
        seenForItem = new Map<string, PriceHistoryEntry>();
        seenByItemId.set(ev.itemId, seenForItem);
      }

      const price = Math.round(ev.priceCents / 100);
      const normalizedDate = ev.eventDate.trim();
      const dedupeKey = `${price}|${normalizedDate}`;
      const existingEntry = seenForItem.get(dedupeKey);

      const hydratedGradeAtSale = hydrateGradeAtSale(ev.gradeAtSale);

      if (existingEntry) {
        if (!existingEntry.platform && ev.platform) existingEntry.platform = ev.platform;
        if (existingEntry.gradeAtSale === undefined && hydratedGradeAtSale !== undefined) {
          existingEntry.gradeAtSale = hydratedGradeAtSale;
        }
        if (!existingEntry.soldBy && ev.soldBy) existingEntry.soldBy = ev.soldBy;
        if (!existingEntry.soldTo && ev.soldTo) existingEntry.soldTo = ev.soldTo;
        if (!existingEntry.sourceUrl && ev.sourceUrl) existingEntry.sourceUrl = ev.sourceUrl;
        continue;
      }

      const entry: PriceHistoryEntry = {
        price,
        date: normalizedDate,
        platform: ev.platform ?? undefined,
        gradeAtSale: hydratedGradeAtSale,
        soldBy: ev.soldBy ?? undefined,
        soldTo: ev.soldTo ?? undefined,
        sourceUrl: ev.sourceUrl ?? undefined,
      };
      seenForItem.set(dedupeKey, entry);
      list.push(entry);
      eventsByItemId.set(ev.itemId, list);
    }
  }

  const bySerial = new Map<number, typeof serialItems.$inferSelect>();
  for (const row of rows) {
    bySerial.set(row.serialNumber, row);
  }

  const totalSlots = seriesRow.serialMax - seriesRow.serialMin + 1;
  const padWidth = Math.max(2, seriesRow.serialMax.toString().length);
  const cards: ChocoboCard[] = [];

  for (let i = 0; i < totalSlots; i++) {
    const serialNumber = seriesRow.serialMin + i;
    const row = bySerial.get(serialNumber);
    const padded = serialNumber.toString().padStart(padWidth, '0');

    if (!row) {
      cards.push({
        id: serialNumber,
        name: `${seriesRow.name} #${padded}`,
        found: false,
        priceHistory: [],
        seriesSlug: seriesRow.slug,
      });
      continue;
    }

    cards.push({
      id: serialNumber,
      name: `${seriesRow.name} #${padded}`,
      found: row.status === 'verified',
      foundBy: row.foundBy ?? undefined,
      dateFound: row.dateFound ?? undefined,
      pullChannel: row.pullChannel ?? undefined,
      region: row.region ?? undefined,
      sourceUrl: row.sourceUrl ?? undefined,
      marketplaceUrl: row.marketplaceUrl ?? undefined,
      marketplaceLabel: row.marketplaceLabel ?? undefined,
      image: row.imageUrl ?? undefined,
      price: row.latestPriceCents !== null ? Math.round(row.latestPriceCents / 100) : undefined,
      priceDate: row.latestPriceDate ?? undefined,
      priceHistory: eventsByItemId.get(row.id) || [],
      grading:
        row.gradingService && row.grade !== null
          ? {
              service: row.gradingService,
              grade: row.grade,
              gradeLabel: row.gradeLabel ?? undefined,
              certNumber: row.certNumber ?? undefined,
              dateGraded: row.dateGraded ?? undefined,
              subgrades: row.subgrades ?? undefined,
            }
          : undefined,
      verificationTier: row.verificationTier ?? undefined,
      discoveryKind: row.discoveryKind ?? undefined,
      notes: row.notes ?? undefined,
      seriesSlug: seriesRow.slug,
    });
  }

  // Only resolve local `public/images/chocobo-XX.jpg` automatically for the golden-chocobo series;
  // other trackers use explicit R2/remote `imageUrl`s.
  if (seriesRow.slug === DEFAULT_SERIES_SLUG) {
    return attachResolvedImages(cards);
  }

  return cards.map((card) => ({
    ...card,
    resolvedImage: card.image ? resolveCardImage(card) : null,
  }));
}

async function readDefaultTrackerCardsUncached(): Promise<ResolvedCard[]> {
  if (hasDatabaseEnv()) {
    try {
      const ctx = await getTrackerContextBySlug(DEFAULT_TRACKER_SLUG);
      if (ctx && ctx.seriesList.length > 0) {
        return readSeriesCardsFromPostgres(ctx.seriesList[0]);
      }
    } catch (error) {
      console.warn('Postgres not ready yet, falling back to Upstash Redis:', error);
    }
  }
  return attachResolvedImages(await readRedisCardsDirect());
}

const getCachedDefaultTrackerCards = unstable_cache(
  async (): Promise<ResolvedCard[]> => readDefaultTrackerCardsUncached(),
  ['tracker-cards-default-v2'],
  {
    revalidate: 300,
    tags: [CARDS_CACHE_TAG, trackerCacheTag(DEFAULT_TRACKER_SLUG)],
  }
);

/**
 * Primary read entrypoint for Golden Chocobo pages & APIs.
 * Automatically reads from Neon Postgres once migrated, or falls back transparently to Upstash Redis.
 */
export async function getCards(): Promise<ResolvedCard[]> {
  if (!hasDatabaseEnv()) {
    return getRedisResolvedCards();
  }
  return getCachedDefaultTrackerCards();
}

export async function getCardsFresh(): Promise<ResolvedCard[]> {
  return readDefaultTrackerCardsUncached();
}

export async function getCardById(id: number): Promise<ResolvedCard | null> {
  const cards = await getCards();
  return cards.find((card) => card.id === id) ?? null;
}

export interface AuditActor {
  id: string;
  login?: string;
}

export interface UpsertSerialPatch {
  found?: boolean;
  foundBy?: string;
  dateFound?: string;
  pullChannel?: PullChannel;
  region?: string;
  sourceUrl?: string;
  marketplaceUrl?: string;
  marketplaceLabel?: string;
  imageUrl?: string;
  price?: number;
  priceDate?: string;
  addPriceHistoryEntry?: PriceHistoryEntry;
  grading?: {
    service: string;
    grade: number;
    gradeLabel?: string | null;
    certNumber?: string | null;
    dateGraded?: string | null;
    subgrades?: GradingSubgrades | null;
  };
  verificationTier?: VerificationTier | null;
  discoveryKind?: DiscoveryKind | null;
  notes?: string;
}

/**
 * Applies a validated admin/approved patch to either Neon Postgres (with audit logging)
 * or Upstash Redis (when `DATABASE_URL` is not yet active).
 */
export async function applyCardPatch(
  serialNumber: number,
  patch: UpsertSerialPatch,
  actor: AuditActor,
  options?: { trackerSlug?: string; seriesId?: string; action?: string }
): Promise<ResolvedCard> {
  const trackerSlug = options?.trackerSlug || DEFAULT_TRACKER_SLUG;

  if (hasDatabaseEnv()) {
    const ctx = await getTrackerContextBySlug(trackerSlug);
    const targetSeries = options?.seriesId
      ? ctx?.seriesList.find((s) => s.id === options.seriesId)
      : ctx?.seriesList[0];

    if (ctx && targetSeries) {
      const db = getDb();
      const [existing] = await db
        .select()
        .from(serialItems)
        .where(
          and(
            eq(serialItems.seriesId, targetSeries.id),
            eq(serialItems.serialNumber, serialNumber)
          )
        )
        .limit(1);

      const hasSaleEvidence =
        patch.price !== undefined || Boolean(patch.addPriceHistoryEntry);
      const hasEvidencePromotion =
        hasSaleEvidence || Boolean(patch.grading) || Boolean(patch.imageUrl);

      const nextStatus: 'unfound' | 'verified' =
        patch.found === true
          ? 'verified'
          : patch.found === false
            ? 'unfound'
            : existing?.status === 'verified'
              ? 'verified'
              : hasEvidencePromotion
                ? 'verified'
                : 'unfound';

      const wasUnfound = existing?.status !== 'verified';
      const inferredDiscoveryKind: DiscoveryKind | null =
        patch.discoveryKind !== undefined
          ? patch.discoveryKind
          : (existing?.discoveryKind ??
            (wasUnfound && nextStatus === 'verified' && patch.found !== true
              ? hasSaleEvidence
                ? 'completed_sale'
                : 'first_sighting'
              : null));

      const newPriceCents =
        patch.price !== undefined
          ? Math.round(patch.price * 100)
          : patch.addPriceHistoryEntry
            ? Math.round(patch.addPriceHistoryEntry.price * 100)
            : undefined;

      const newPriceDate =
        patch.priceDate ??
        patch.addPriceHistoryEntry?.date ??
        (patch.price !== undefined ? new Date().toISOString().split('T')[0] : undefined);

      let shouldUpdateLatestPrice = newPriceCents !== undefined;
      if (
        shouldUpdateLatestPrice &&
        existing?.latestPriceDate &&
        newPriceDate &&
        new Date(newPriceDate).getTime() < new Date(existing.latestPriceDate).getTime()
      ) {
        // Adding a historical sale older than the current latest sale shouldn't overwrite latestPrice
        shouldUpdateLatestPrice = false;
      }

      const nextDateFound =
        patch.dateFound !== undefined
          ? patch.dateFound
          : (existing?.dateFound ??
            (wasUnfound && nextStatus === 'verified'
              ? (patch.addPriceHistoryEntry?.date ??
                patch.priceDate ??
                patch.grading?.dateGraded ??
                null)
              : null));

      const nextValues = {
        seriesId: targetSeries.id,
        serialNumber,
        status: nextStatus,
        foundBy: patch.foundBy !== undefined ? patch.foundBy : (existing?.foundBy ?? null),
        dateFound: nextDateFound,
        pullChannel:
          patch.pullChannel !== undefined ? patch.pullChannel : (existing?.pullChannel ?? null),
        region: patch.region !== undefined ? patch.region : (existing?.region ?? null),
        sourceUrl: patch.sourceUrl !== undefined ? patch.sourceUrl : (existing?.sourceUrl ?? null),
        marketplaceUrl:
          patch.marketplaceUrl !== undefined
            ? patch.marketplaceUrl
            : (existing?.marketplaceUrl ?? null),
        marketplaceLabel:
          patch.marketplaceLabel !== undefined
            ? patch.marketplaceLabel
            : (existing?.marketplaceLabel ?? null),
        imageUrl: patch.imageUrl !== undefined ? patch.imageUrl : (existing?.imageUrl ?? null),
        latestPriceCents: shouldUpdateLatestPrice
          ? (newPriceCents ?? existing?.latestPriceCents ?? null)
          : (existing?.latestPriceCents ?? null),
        latestPriceDate: shouldUpdateLatestPrice
          ? (newPriceDate ?? existing?.latestPriceDate ?? null)
          : (existing?.latestPriceDate ?? null),
        gradingService: patch.grading
          ? patch.grading.service
          : (existing?.gradingService ?? null),
        grade: patch.grading ? patch.grading.grade : (existing?.grade ?? null),
        gradeLabel: patch.grading
          ? patch.grading.gradeLabel !== undefined
            ? patch.grading.gradeLabel
            : (existing?.gradeLabel ?? null)
          : (existing?.gradeLabel ?? null),
        certNumber: patch.grading
          ? patch.grading.certNumber !== undefined
            ? patch.grading.certNumber
            : (existing?.certNumber ?? null)
          : (existing?.certNumber ?? null),
        dateGraded: patch.grading
          ? patch.grading.dateGraded !== undefined
            ? patch.grading.dateGraded
            : (existing?.dateGraded ?? null)
          : (existing?.dateGraded ?? null),
        subgrades: patch.grading
          ? patch.grading.subgrades !== undefined
            ? patch.grading.subgrades
            : (existing?.subgrades ?? null)
          : (existing?.subgrades ?? null),
        verificationTier:
          patch.verificationTier !== undefined
            ? patch.verificationTier
            : (existing?.verificationTier ?? null),
        discoveryKind: inferredDiscoveryKind,
        notes: patch.notes !== undefined ? patch.notes : (existing?.notes ?? null),
        updatedAt: new Date(),
      };

      const [savedItem] = existing
        ? await db
            .update(serialItems)
            .set(nextValues)
            .where(eq(serialItems.id, existing.id))
            .returning()
        : await db.insert(serialItems).values(nextValues).returning();

      const priceEventToInsert: PriceHistoryEntry | null =
        patch.addPriceHistoryEntry ??
        (patch.price !== undefined
          ? {
              price: patch.price,
              date: newPriceDate || new Date().toISOString().split('T')[0],
            }
          : null);

      if (priceEventToInsert) {
        const priceCents = Math.round(priceEventToInsert.price * 100);
        const eventDate = priceEventToInsert.date.trim();
        const [existingEvent] = await db
          .select({ id: priceEvents.id })
          .from(priceEvents)
          .where(
            and(
              eq(priceEvents.itemId, savedItem.id),
              eq(priceEvents.priceCents, priceCents),
              eq(priceEvents.eventDate, eventDate)
            )
          )
          .limit(1);

        if (!existingEvent) {
          await db.insert(priceEvents).values({
            itemId: savedItem.id,
            priceCents,
            currency: 'USD',
            eventType: 'sale',
            eventDate,
            platform: priceEventToInsert.platform ?? null,
            gradeAtSale: serializeGradeAtSale(priceEventToInsert.gradeAtSale),
            sourceUrl: priceEventToInsert.sourceUrl ?? null,
            soldBy: priceEventToInsert.soldBy ?? null,
            soldTo: priceEventToInsert.soldTo ?? null,
          });
        }
      }

      await db.insert(auditLogs).values({
        actorId: actor.id,
        actorLogin: actor.login ?? null,
        action: options?.action || 'item.update',
        entityType: 'serial_item',
        entityId: savedItem.id,
        beforeJson: existing ?? null,
        afterJson: savedItem,
      });

      revalidateTrackerCache(trackerSlug);

      const refreshed = await readSeriesCardsFromPostgres(targetSeries);
      const updated = refreshed.find((c) => c.id === serialNumber);
      if (updated) return updated;
    }
  }

  // Redis fallback path (Phase 1 & 2 compatibility before Neon Postgres is configured)
  const cards = await readRedisCardsDirect();
  const cardIndex = cards.findIndex((c) => c.id === serialNumber);
  if (cardIndex === -1) {
    throw new Error('Card not found');
  }

  const current = cards[cardIndex];
  const updatedHistory: PriceHistoryEntry[] = [];
  const seenKeys = new Set<string>();
  for (const entry of current.priceHistory || []) {
    const normalizedDate = entry.date.trim();
    const key = `${Math.round(entry.price * 100)}|${normalizedDate}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    updatedHistory.push({ ...entry, date: normalizedDate });
  }

  const incomingEntry: PriceHistoryEntry | null =
    patch.addPriceHistoryEntry ??
    (patch.price !== undefined
      ? {
          price: patch.price,
          date: patch.priceDate || new Date().toISOString().split('T')[0],
        }
      : null);

  if (incomingEntry) {
    const normalizedDate = incomingEntry.date.trim();
    const incomingKey = `${Math.round(incomingEntry.price * 100)}|${normalizedDate}`;
    if (!seenKeys.has(incomingKey)) {
      seenKeys.add(incomingKey);
      updatedHistory.push({ ...incomingEntry, date: normalizedDate });
    }
  }
  updatedHistory.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const latestFromHistory = updatedHistory[0];

  const hasRedisSaleEvidence =
    patch.price !== undefined || Boolean(patch.addPriceHistoryEntry);
  const hasRedisEvidencePromotion =
    hasRedisSaleEvidence || Boolean(patch.grading) || Boolean(patch.imageUrl);
  const nextRedisFound =
    patch.found !== undefined ? patch.found : current.found || hasRedisEvidencePromotion;

  const mergedRedisGrading = patch.grading
    ? {
        service: patch.grading.service,
        grade: patch.grading.grade,
        gradeLabel:
          patch.grading.gradeLabel !== undefined
            ? (patch.grading.gradeLabel ?? undefined)
            : current.grading?.gradeLabel,
        certNumber:
          patch.grading.certNumber !== undefined
            ? (patch.grading.certNumber ?? undefined)
            : current.grading?.certNumber,
        dateGraded:
          patch.grading.dateGraded !== undefined
            ? (patch.grading.dateGraded ?? undefined)
            : current.grading?.dateGraded,
        subgrades:
          patch.grading.subgrades !== undefined
            ? (patch.grading.subgrades ?? undefined)
            : current.grading?.subgrades,
      }
    : current.grading;

  cards[cardIndex] = {
    ...current,
    found: nextRedisFound,
    foundBy: patch.foundBy !== undefined ? patch.foundBy : current.foundBy,
    dateFound: patch.dateFound !== undefined ? patch.dateFound : current.dateFound,
    pullChannel: patch.pullChannel !== undefined ? patch.pullChannel : current.pullChannel,
    region: patch.region !== undefined ? patch.region : current.region,
    sourceUrl: patch.sourceUrl !== undefined ? patch.sourceUrl : current.sourceUrl,
    marketplaceUrl:
      patch.marketplaceUrl !== undefined ? patch.marketplaceUrl : current.marketplaceUrl,
    marketplaceLabel:
      patch.marketplaceLabel !== undefined ? patch.marketplaceLabel : current.marketplaceLabel,
    image: patch.imageUrl !== undefined ? patch.imageUrl : current.image,
    price:
      patch.price !== undefined
        ? patch.price
        : latestFromHistory
          ? latestFromHistory.price
          : current.price,
    priceDate:
      patch.priceDate !== undefined
        ? patch.priceDate
        : latestFromHistory
          ? latestFromHistory.date
          : current.priceDate,
    priceHistory: updatedHistory,
    grading: mergedRedisGrading,
    verificationTier:
      patch.verificationTier !== undefined
        ? (patch.verificationTier ?? undefined)
        : current.verificationTier,
    discoveryKind:
      patch.discoveryKind !== undefined
        ? (patch.discoveryKind ?? undefined)
        : current.discoveryKind,
    notes: patch.notes !== undefined ? patch.notes : current.notes,
  };

  await writeRedisCards(cards);
  revalidateTrackerCache(trackerSlug);

  return attachResolvedImages([cards[cardIndex]])[0];
}

/**
 * Helper used during migration to classify legacy `card.link` into clean Postgres columns.
 */
export function splitLegacyCardLinks(card: ChocoboCard) {
  return resolveCardLinks(card);
}
