import { asc, desc, eq, inArray } from 'drizzle-orm';
import { unstable_cache } from 'next/cache';
import {
  getDb,
  hasDatabaseEnv,
  priceEvents,
  sealedPriceSnapshots,
  sealedProducts,
  sealedSyncRuns,
  serialItems,
  series,
  trackers,
  type SealedEdition,
  type SealedLanguage,
  type SealedProductType,
  type SealedTopHit,
} from '@/db';
import {
  computeCalendarYearPerformance,
  computeCollectorBoxIndexSeries,
  computeCollectorMath,
  computeOneYearChangePct,
  computeReleaseYearCohorts,
  downsampleSparkline,
  isBoosterBoxType,
  SEALED_PRODUCT_TYPE_LABELS,
  type CalendarYearPerformance,
  type CollectorBoxIndexPoint,
  type CollectorMathSummary,
  type ReleaseYearCohort,
} from './sealed-pricing';

export const SEALED_BOXES_CACHE_TAG = 'sealed-boxes';

export interface SealedProductRecord {
  id: string;
  slug: string;
  setCode: string;
  setName: string;
  name: string;
  productType: SealedProductType;
  language: SealedLanguage;
  edition: SealedEdition;
  packsPerUnit: number;
  releaseDate: string | null;
  msrpCents: number | null;
  isUniversesBeyond: boolean;
  hasSerializedCards: boolean;
  serializedNote: string | null;
  topHitsJson: SealedTopHit[];
  imageUrl: string | null;
  trackerId: string | null;
  trackerSlug: string | null;
  trackerName: string | null;
  tcgplayerProductId: number | null;
  tcgplayerGroupId: number | null;
  pricechartingId: string | null;
  latestTcgMarketCents: number | null;
  latestTcgLowCents: number | null;
  latestEbayMarketCents: number | null;
  latestSalesVolume: number | null;
  change7dPct: number | null;
  change30dPct: number | null;
  change90dPct: number | null;
  change1yPct?: number | null;
  sparklineCents?: number[];
  allTimeHighCents: number | null;
  allTimeLowCents: number | null;
  lastSyncedAt: string | null;
}

export interface SealedChartPoint {
  date: string; // YYYY-MM-DD
  tcgMarketCents: number | null;
  tcgLowCents: number | null;
  ebayMarketCents: number | null;
  salesVolume: number | null;
}

export interface SerializedChartMilestone {
  date: string; // YYYY-MM-DD
  label: string;
  detail: string;
  kind: 'sale' | 'pull';
}

export interface TrackerProgressSummary {
  foundCount: number;
  totalCount: number;
  remainingCount: number;
  unattributedSlabs: number;
  maxEstSealed: number | null;
}

export interface SealedProductDetail {
  product: SealedProductRecord;
  chartPoints: SealedChartPoint[];
  siblings: SealedProductRecord[];
  milestones: SerializedChartMilestone[];
  math: CollectorMathSummary;
  trackerProgress?: TrackerProgressSummary | null;
}

export interface TrackerSealedBoxSummary {
  product: SealedProductRecord;
  chartPoints: SealedChartPoint[];
  math: CollectorMathSummary;
}

function mapProductRow(
  row: typeof sealedProducts.$inferSelect,
  trackerMap: Map<string, { slug: string; name: string }>
): SealedProductRecord {
  const tracker = row.trackerId ? trackerMap.get(row.trackerId) : undefined;
  return {
    id: row.id,
    slug: row.slug,
    setCode: row.setCode,
    setName: row.setName,
    name: row.name,
    productType: row.productType,
    language: row.language,
    edition: row.edition,
    packsPerUnit: row.packsPerUnit,
    releaseDate: row.releaseDate,
    msrpCents: row.msrpCents,
    isUniversesBeyond: row.isUniversesBeyond,
    hasSerializedCards: row.hasSerializedCards,
    serializedNote: row.serializedNote,
    topHitsJson: Array.isArray(row.topHitsJson) ? row.topHitsJson : [],
    imageUrl: row.imageUrl,
    trackerId: row.trackerId,
    trackerSlug: tracker?.slug ?? null,
    trackerName: tracker?.name ?? null,
    tcgplayerProductId: row.tcgplayerProductId,
    tcgplayerGroupId: row.tcgplayerGroupId,
    pricechartingId: row.pricechartingId,
    latestTcgMarketCents: row.latestTcgMarketCents,
    latestTcgLowCents: row.latestTcgLowCents,
    latestEbayMarketCents: row.latestEbayMarketCents,
    latestSalesVolume: row.latestSalesVolume,
    change7dPct: row.change7dPct,
    change30dPct: row.change30dPct,
    change90dPct: row.change90dPct,
    allTimeHighCents: row.allTimeHighCents,
    allTimeLowCents: row.allTimeLowCents,
    lastSyncedAt: row.lastSyncedAt ? row.lastSyncedAt.toISOString() : null,
  };
}

function mergeSnapshotsToChartPoints(
  rows: Array<typeof sealedPriceSnapshots.$inferSelect>,
  releaseDate?: string | null
): SealedChartPoint[] {
  const byDate = new Map<string, SealedChartPoint>();
  for (const r of rows) {
    const existing = byDate.get(r.snapshotDate) ?? {
      date: r.snapshotDate,
      tcgMarketCents: null,
      tcgLowCents: null,
      ebayMarketCents: null,
      salesVolume: null,
    };
    if (r.source === 'tcgplayer') {
      existing.tcgMarketCents = r.marketCents;
      existing.tcgLowCents = r.lowCents ?? existing.tcgLowCents;
    } else if (r.source === 'pricecharting') {
      existing.ebayMarketCents = r.marketCents;
      existing.salesVolume = r.salesVolume ?? existing.salesVolume;
    }
    byDate.set(r.snapshotDate, existing);
  }
  const sorted = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  if (releaseDate && /^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) {
    const todayIso = new Date().toISOString().slice(0, 10);
    if (releaseDate <= todayIso) {
      const postRelease = sorted.filter((pt) => pt.date >= releaseDate);
      if (postRelease.length > 0) {
        return postRelease;
      }
    }
  }
  return sorted;
}

export async function listSealedProducts(): Promise<SealedProductRecord[]> {
  if (!hasDatabaseEnv()) return [];
  const db = getDb();
  const [rows, trackerRows] = await Promise.all([
    db
      .select()
      .from(sealedProducts)
      .where(eq(sealedProducts.isActive, true))
      .orderBy(desc(sealedProducts.releaseDate), asc(sealedProducts.name)),
    db.select({ id: trackers.id, slug: trackers.slug, name: trackers.name }).from(trackers),
  ]);

  const trackerMap = new Map(trackerRows.map((t) => [t.id, { slug: t.slug, name: t.name }]));
  return rows.map((r) => mapProductRow(r, trackerMap));
}

export interface SealedBoxesIndexData {
  products: SealedProductRecord[];
  calendarYears: CalendarYearPerformance[];
  releaseCohorts: ReleaseYearCohort[];
  indexSeries: CollectorBoxIndexPoint[];
}

export async function getSealedBoxesIndexData(): Promise<SealedBoxesIndexData> {
  if (!hasDatabaseEnv()) {
    return { products: [], calendarYears: [], releaseCohorts: [], indexSeries: [] };
  }
  const db = getDb();
  const [products, snapRows] = await Promise.all([
    listSealedProducts(),
    db
      .select({
        productId: sealedPriceSnapshots.productId,
        source: sealedPriceSnapshots.source,
        snapshotDate: sealedPriceSnapshots.snapshotDate,
        marketCents: sealedPriceSnapshots.marketCents,
      })
      .from(sealedPriceSnapshots),
  ]);

  const tcgSnapsByProd = new Map<string, Array<{ snapshotDate: string; marketCents: number }>>();
  const pcSnapsByProd = new Map<string, Array<{ snapshotDate: string; marketCents: number }>>();
  for (const s of snapRows) {
    const targetMap = s.source === 'tcgplayer' ? tcgSnapsByProd : pcSnapsByProd;
    const arr = targetMap.get(s.productId) ?? [];
    arr.push({ snapshotDate: s.snapshotDate, marketCents: s.marketCents });
    targetMap.set(s.productId, arr);
  }

  const enrichedProducts = products.map((p) => {
    const tcgSnaps = tcgSnapsByProd.get(p.id);
    const pcSnaps = pcSnapsByProd.get(p.id);
    const snaps = tcgSnaps && tcgSnaps.length > 0 ? tcgSnaps : pcSnaps;
    const filterOpts = { releaseDate: p.releaseDate };
    return {
      ...p,
      change1yPct: snaps ? computeOneYearChangePct(snaps, filterOpts) : null,
      sparklineCents: snaps ? downsampleSparkline(snaps, 14, 90, filterOpts) : [],
    };
  });

  const enBoxes = enrichedProducts.filter(
    (p) => p.productType === 'collector_box' && p.language === 'en'
  );
  const enIndexBoxes = enrichedProducts.filter(
    (p) =>
      p.language === 'en' &&
      (p.productType === 'collector_box' || isBoosterBoxType(p.productType))
  );

  const calendarYears = computeCalendarYearPerformance(
    enBoxes.map((b) => ({
      id: b.id,
      slug: b.slug,
      setName: `${b.setName}${b.edition === 'special_edition' ? ' (Special Edition)' : ''}`,
      releaseDate: b.releaseDate,
      snapshots: tcgSnapsByProd.get(b.id) ?? pcSnapsByProd.get(b.id) ?? [],
    }))
  );

  const releaseCohorts = computeReleaseYearCohorts(
    enBoxes.map((b) => ({
      slug: b.slug,
      setName: `${b.setName}${b.edition === 'special_edition' ? ' (Special Edition)' : ''}`,
      releaseDate: b.releaseDate,
      primaryPriceCents: b.latestTcgMarketCents ?? b.latestEbayMarketCents,
      change1yPct: b.change1yPct ?? null,
    }))
  );

  const indexSeries = computeCollectorBoxIndexSeries(
    enIndexBoxes.map((b) => ({
      id: b.id,
      productType: b.productType,
      releaseDate: b.releaseDate,
      isUniversesBeyond: b.isUniversesBeyond,
      hasSerializedCards: b.hasSerializedCards,
      snapshots: tcgSnapsByProd.get(b.id) ?? pcSnapsByProd.get(b.id) ?? [],
    }))
  );

  return {
    products: enrichedProducts,
    calendarYears,
    releaseCohorts,
    indexSeries,
  };
}

export async function listSealedProductSlugs(): Promise<
  Array<{ slug: string; lastSyncedAt: Date | null }>
> {
  if (!hasDatabaseEnv()) return [];
  const db = getDb();
  return db
    .select({ slug: sealedProducts.slug, lastSyncedAt: sealedProducts.lastSyncedAt })
    .from(sealedProducts)
    .where(eq(sealedProducts.isActive, true));
}

async function fetchTrackerMilestonesAndProgress(
  trackerId: string,
  minDate?: string
): Promise<{
  milestones: SerializedChartMilestone[];
  trackerProgress: TrackerProgressSummary | null;
}> {
  const db = getDb();
  const seriesRows = await db
    .select({
      id: series.id,
      serialMin: series.serialMin,
      serialMax: series.serialMax,
      registryCensus: series.registryCensus,
    })
    .from(series)
    .where(eq(series.trackerId, trackerId));
  if (seriesRows.length === 0) return { milestones: [], trackerProgress: null };

  const seriesIds = seriesRows.map((s) => s.id);
  const items = await db
    .select({
      id: serialItems.id,
      serialNumber: serialItems.serialNumber,
      seriesId: serialItems.seriesId,
      dateFound: serialItems.dateFound,
      status: serialItems.status,
      gradingService: serialItems.gradingService,
    })
    .from(serialItems)
    .where(inArray(serialItems.seriesId, seriesIds));

  const seriesTotal = seriesRows.reduce(
    (sum, s) => sum + Math.max(0, s.serialMax - s.serialMin + 1),
    0
  );
  const totalCount = Math.max(seriesTotal, items.length);
  const foundCount = items.filter((i) => i.status === 'verified').length;
  const remainingCount = Math.max(0, totalCount - foundCount);

  let unattributedSlabs = 0;
  let maxEstSealed: number | null = null;
  const primaryCensus = seriesRows[0]?.registryCensus;
  if (primaryCensus && Array.isArray(primaryCensus.entries) && primaryCensus.entries.length > 0) {
    const auditedServices = new Set(
      primaryCensus.entries.map((entry) => entry.service.trim().toUpperCase())
    );
    const totalAuditedPop = primaryCensus.entries.reduce(
      (sum, entry) => sum + Math.max(0, entry.totalGraded),
      0
    );
    const trackedInAuditedServices = items.filter(
      (i) =>
        i.status === 'verified' &&
        i.gradingService &&
        auditedServices.has(i.gradingService.trim().toUpperCase())
    ).length;
    unattributedSlabs = Math.max(0, totalAuditedPop - trackedInAuditedServices);
    if (unattributedSlabs > 0) {
      maxEstSealed = Math.max(0, totalCount - foundCount - unattributedSlabs);
    }
  }

  const trackerProgress: TrackerProgressSummary | null =
    totalCount > 0
      ? { foundCount, totalCount, remainingCount, unattributedSlabs, maxEstSealed }
      : null;

  const itemIds = items.map((i) => i.id);
  const itemById = new Map(items.map((i) => [i.id, i]));
  const padWidth = Math.max(
    2,
    Math.max(...seriesRows.map((s) => s.serialMax.toString().length))
  );

  const milestones: SerializedChartMilestone[] = [];
  if (itemIds.length > 0) {
    const sales = await db
      .select()
      .from(priceEvents)
      .where(inArray(priceEvents.itemId, itemIds))
      .orderBy(desc(priceEvents.priceCents));

    for (const ev of sales) {
      if (ev.eventType !== 'sale' || !/^\d{4}-\d{2}-\d{2}$/.test(ev.eventDate)) continue;
      if (minDate && ev.eventDate < minDate) continue;
      const item = itemById.get(ev.itemId);
      if (!item) continue;
      const padded = item.serialNumber.toString().padStart(padWidth, '0');
      const dollars = Math.round(ev.priceCents / 100).toLocaleString('en-US');
      milestones.push({
        date: ev.eventDate,
        label: `#${padded} Sold`,
        detail: `#${padded} sold for $${dollars}${ev.platform ? ` (${ev.platform})` : ''}`,
        kind: 'sale',
      });
      if (milestones.length >= 6) break;
    }
  }

  return {
    milestones: milestones.sort((a, b) => a.date.localeCompare(b.date)),
    trackerProgress,
  };
}

export async function getSealedProductBySlug(slug: string): Promise<SealedProductDetail | null> {
  if (!hasDatabaseEnv()) return null;
  const db = getDb();

  const [row] = await db
    .select()
    .from(sealedProducts)
    .where(eq(sealedProducts.slug, slug))
    .limit(1);

  if (!row || !row.isActive) return null;

  const [snapRows, siblingRows, trackerRows] = await Promise.all([
    db
      .select()
      .from(sealedPriceSnapshots)
      .where(eq(sealedPriceSnapshots.productId, row.id))
      .orderBy(asc(sealedPriceSnapshots.snapshotDate)),
    db
      .select()
      .from(sealedProducts)
      .where(eq(sealedProducts.setCode, row.setCode))
      .orderBy(asc(sealedProducts.productType), asc(sealedProducts.language), asc(sealedProducts.name)),
    db.select({ id: trackers.id, slug: trackers.slug, name: trackers.name }).from(trackers),
  ]);

  const trackerMap = new Map(trackerRows.map((t) => [t.id, { slug: t.slug, name: t.name }]));
  const tcgSnaps = snapRows
    .filter((s) => s.source === 'tcgplayer')
    .map((s) => ({ snapshotDate: s.snapshotDate, marketCents: s.marketCents }));
  const pcSnaps = snapRows
    .filter((s) => s.source === 'pricecharting')
    .map((s) => ({ snapshotDate: s.snapshotDate, marketCents: s.marketCents }));
  const primarySnaps = tcgSnaps.length > 0 ? tcgSnaps : pcSnaps;
  const product: SealedProductRecord = {
    ...mapProductRow(row, trackerMap),
    change1yPct: computeOneYearChangePct(primarySnaps, { releaseDate: row.releaseDate }),
  };
  const siblings = siblingRows.filter((s) => s.isActive).map((s) => mapProductRow(s, trackerMap));
  const chartPoints = mergeSnapshotsToChartPoints(snapRows, row.releaseDate);

  const minDate = chartPoints.length > 0 ? chartPoints[0].date : undefined;
  const { milestones, trackerProgress } = product.trackerId
    ? await fetchTrackerMilestonesAndProgress(product.trackerId, minDate)
    : { milestones: [], trackerProgress: null };

  // Find sibling pack / box of same language & edition for arbitrage math.
  // Prefer standard loose collector_pack (excluding Minimal Packaging / Hanger / Omega) before falling back.
  const matchingPacks = siblings.filter(
    (s) =>
      s.productType === 'collector_pack' &&
      s.language === product.language &&
      s.edition === product.edition
  );
  const siblingPack =
    matchingPacks.find((s) => !/minimal packaging|hanger|omega/i.test(s.name)) ??
    matchingPacks[0];
  const sameLangBox = siblings.find(
    (s) =>
      s.productType === 'collector_box' &&
      s.language === product.language &&
      s.edition === product.edition
  );
  const enCollectorBox = siblings.find(
    (s) =>
      s.productType === 'collector_box' &&
      s.language === 'en' &&
      s.edition === product.edition
  );
  const isHangerCase = product.productType === 'collector_case' && /\bhanger\b/i.test(product.name);
  const caseSiblingBox = !isHangerCase ? sameLangBox : undefined;

  // Prefer English Play Box -> Set Box -> Draft Box when pairing against English Collector Box
  const boosterPriority: SealedProductType[] = ['play_box', 'set_box', 'draft_box'];
  const pairedBooster =
    product.language === 'en'
      ? boosterPriority
          .map((t) => siblings.find((s) => s.productType === t && s.language === 'en'))
          .find((s): s is SealedProductRecord => Boolean(s))
      : undefined;

  const caseEffectivePriceCents =
    product.productType === 'collector_case' &&
    product.latestTcgLowCents &&
    product.latestTcgMarketCents &&
    product.latestTcgLowCents > product.latestTcgMarketCents
      ? product.latestTcgLowCents
      : (product.latestTcgMarketCents ?? product.latestEbayMarketCents);

  const math = computeCollectorMath({
    primaryPriceCents: caseEffectivePriceCents,
    tcgMarketCents: product.latestTcgMarketCents,
    ebayMarketCents: product.latestEbayMarketCents,
    packsPerUnit: product.packsPerUnit,
    siblingPackPriceCents: siblingPack?.latestTcgMarketCents ?? siblingPack?.latestEbayMarketCents,
    siblingBoxPriceCents:
      caseSiblingBox?.latestTcgLowCents ??
      caseSiblingBox?.latestTcgMarketCents ??
      caseSiblingBox?.latestEbayMarketCents,
    siblingBoxPacksPerUnit: caseSiblingBox?.packsPerUnit ?? null,
    pairedBoosterBox: pairedBooster
      ? {
          priceCents:
            pairedBooster.latestTcgMarketCents ?? pairedBooster.latestEbayMarketCents,
          label: SEALED_PRODUCT_TYPE_LABELS[pairedBooster.productType],
          slug: pairedBooster.slug,
        }
      : null,
    pairedCollectorBox: enCollectorBox
      ? {
          priceCents: enCollectorBox.latestTcgMarketCents ?? enCollectorBox.latestEbayMarketCents,
          slug: enCollectorBox.slug,
        }
      : null,
    productType: product.productType,
  });

  return {
    product,
    chartPoints,
    siblings,
    milestones,
    math,
    trackerProgress,
  };
}

export async function getSealedBoxSummaryForTracker(
  trackerId: string
): Promise<TrackerSealedBoxSummary | null> {
  if (!hasDatabaseEnv()) return null;
  const db = getDb();

  const linked = await db
    .select()
    .from(sealedProducts)
    .where(eq(sealedProducts.trackerId, trackerId));

  if (linked.length === 0) return null;

  // Prefer English Collector Booster Box
  const flagship =
    linked.find((p) => p.productType === 'collector_box' && p.language === 'en') ??
    linked.find((p) => p.productType === 'collector_box') ??
    linked[0];

  const [snapRows, trackerRows] = await Promise.all([
    db
      .select()
      .from(sealedPriceSnapshots)
      .where(eq(sealedPriceSnapshots.productId, flagship.id))
      .orderBy(asc(sealedPriceSnapshots.snapshotDate)),
    db
      .select({ id: trackers.id, slug: trackers.slug, name: trackers.name })
      .from(trackers)
      .where(eq(trackers.id, trackerId)),
  ]);

  const trackerMap = new Map(trackerRows.map((t) => [t.id, { slug: t.slug, name: t.name }]));
  const product = mapProductRow(flagship, trackerMap);
  const chartPoints = mergeSnapshotsToChartPoints(snapRows, flagship.releaseDate);

  const matchingPacks = linked.filter(
    (p) =>
      p.productType === 'collector_pack' &&
      p.language === flagship.language &&
      p.edition === flagship.edition
  );
  const siblingPack =
    matchingPacks.find((p) => !/minimal packaging|hanger|omega/i.test(p.name)) ??
    matchingPacks[0];

  const math = computeCollectorMath({
    primaryPriceCents: product.latestTcgMarketCents ?? product.latestEbayMarketCents,
    tcgMarketCents: product.latestTcgMarketCents,
    ebayMarketCents: product.latestEbayMarketCents,
    packsPerUnit: product.packsPerUnit,
    siblingPackPriceCents: siblingPack?.latestTcgMarketCents ?? siblingPack?.latestEbayMarketCents,
    productType: product.productType,
  });

  return { product, chartPoints, math };
}

export async function listRecentSealedSyncRuns(limit = 8) {
  if (!hasDatabaseEnv()) return [];
  const db = getDb();
  const rows = await db
    .select()
    .from(sealedSyncRuns)
    .orderBy(desc(sealedSyncRuns.startedAt))
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    trigger: r.trigger,
    status: r.status,
    tcgUpdatedCount: r.tcgUpdatedCount,
    pcUpdatedCount: r.pcUpdatedCount,
    unmatchedCount: r.unmatchedCount,
    errorSummary: r.errorSummary,
    startedAt: r.startedAt.toISOString(),
    finishedAt: r.finishedAt ? r.finishedAt.toISOString() : null,
  }));
}

export async function getSealedProductsForComparison(slugs: string[]): Promise<{
  products: SealedProductRecord[];
  seriesBySlug: Record<string, SealedChartPoint[]>;
  allEnBoxes: Array<{
    slug: string;
    name: string;
    setName: string;
    setCode: string;
    latestTcgMarketCents: number | null;
  }>;
}> {
  if (!hasDatabaseEnv()) {
    return { products: [], seriesBySlug: {}, allEnBoxes: [] };
  }

  const allProducts = await listSealedProducts();
  const typeRank = (t: SealedProductType): number => {
    if (t === 'collector_box') return 0;
    if (isBoosterBoxType(t)) return 1;
    if (t === 'gift_bundle') return 2;
    if (t === 'collector_case') return 3;
    if (t === 'omega_box') return 4;
    return 5;
  };
  const allEnBoxes = [...allProducts]
    .sort((a, b) => {
      const rankDiff = typeRank(a.productType) - typeRank(b.productType);
      if (rankDiff !== 0) return rankDiff;
      if (a.language !== b.language) return a.language === 'en' ? -1 : 1;
      return (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '');
    })
    .map((p) => {
      const editionSuffix = p.edition === 'special_edition' ? ' (Special Edition)' : '';
      const langSuffix = p.language !== 'en' ? ` [${p.language.toUpperCase()}]` : '';
      const typeSuffix = ` · ${SEALED_PRODUCT_TYPE_LABELS[p.productType]}`;
      return {
        slug: p.slug,
        name: p.name,
        setName: `${p.setName}${editionSuffix}${typeSuffix}${langSuffix}`,
        setCode: p.setCode,
        latestTcgMarketCents: p.latestTcgMarketCents ?? p.latestEbayMarketCents,
      };
    });

  const uniqueSlugs = Array.from(new Set(slugs.map((s) => s.trim()).filter(Boolean))).slice(0, 6);
  const bySlug = new Map(allProducts.map((p) => [p.slug, p]));
  const matched = uniqueSlugs
    .map((slug) => bySlug.get(slug))
    .filter((p): p is SealedProductRecord => Boolean(p));

  if (matched.length === 0) {
    return { products: [], seriesBySlug: {}, allEnBoxes };
  }

  const db = getDb();
  const snapRows = await db
    .select()
    .from(sealedPriceSnapshots)
    .where(
      inArray(
        sealedPriceSnapshots.productId,
        matched.map((p) => p.id)
      )
    )
    .orderBy(asc(sealedPriceSnapshots.snapshotDate));

  const snapsByProd = new Map<string, Array<typeof sealedPriceSnapshots.$inferSelect>>();
  for (const r of snapRows) {
    const arr = snapsByProd.get(r.productId) ?? [];
    arr.push(r);
    snapsByProd.set(r.productId, arr);
  }

  const seriesBySlug: Record<string, SealedChartPoint[]> = {};
  const products = matched.map((p) => {
    const rows = snapsByProd.get(p.id) ?? [];
    seriesBySlug[p.slug] = mergeSnapshotsToChartPoints(rows, p.releaseDate);
    const tcgSnaps = rows
      .filter((s) => s.source === 'tcgplayer')
      .map((s) => ({ snapshotDate: s.snapshotDate, marketCents: s.marketCents }));
    const pcSnaps = rows
      .filter((s) => s.source === 'pricecharting')
      .map((s) => ({ snapshotDate: s.snapshotDate, marketCents: s.marketCents }));
    const primarySnaps = tcgSnaps.length > 0 ? tcgSnaps : pcSnaps;
    return {
      ...p,
      change1yPct: computeOneYearChangePct(primarySnaps, { releaseDate: p.releaseDate }),
    };
  });

  return { products, seriesBySlug, allEnBoxes };
}

export interface QuickSearchBoxItem {
  slug: string;
  name: string;
  setName: string;
  setCode: string;
  productType: SealedProductType;
  language: SealedLanguage;
  edition: SealedEdition;
  releaseDate: string | null;
  isUniversesBeyond: boolean;
  hasSerializedCards: boolean;
  serializedNote: string | null;
  primaryPriceCents: number | null;
  change30dPct: number | null;
}

export interface HubBoxMoverItem {
  slug: string;
  name: string;
  setName: string;
  setCode: string;
  productType: SealedProductType;
  primaryPriceCents: number | null;
  pctChange: number;
}

export interface HubBoxMoversSummary {
  totalSkus: number;
  collectorBoxCount: number;
  boosterBoxCount: number;
  medianCollectorCents: number | null;
  medianBoosterCents: number | null;
  moverWindow: '30D' | '90D';
  topGainer: HubBoxMoverItem | null;
  topDip: HubBoxMoverItem | null;
}

function medianSortedCents(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

const getCachedQuickSearchBoxes = unstable_cache(
  async (): Promise<QuickSearchBoxItem[]> => {
    if (!hasDatabaseEnv()) return [];
    const products = await listSealedProducts();
    return products.map((p) => ({
      slug: p.slug,
      name: p.name,
      setName: p.setName,
      setCode: p.setCode,
      productType: p.productType,
      language: p.language,
      edition: p.edition,
      releaseDate: p.releaseDate,
      isUniversesBeyond: p.isUniversesBeyond,
      hasSerializedCards: p.hasSerializedCards,
      serializedNote: p.serializedNote,
      primaryPriceCents: p.latestTcgMarketCents ?? p.latestEbayMarketCents,
      change30dPct: p.change30dPct,
    }));
  },
  ['sealed-quick-search-boxes-v1'],
  { revalidate: 3600, tags: [SEALED_BOXES_CACHE_TAG] }
);

export async function getQuickSearchBoxes(): Promise<QuickSearchBoxItem[]> {
  try {
    return await getCachedQuickSearchBoxes();
  } catch {
    return [];
  }
}

const getCachedHubBoxMoversSummary = unstable_cache(
  async (): Promise<HubBoxMoversSummary | null> => {
    if (!hasDatabaseEnv()) return null;
    const products = await listSealedProducts();
    if (products.length === 0) return null;

    const todayIso = new Date().toISOString().slice(0, 10);
    const isReleased = (releaseDate: string | null) => !releaseDate || releaseDate <= todayIso;
    const hasPostReleaseAgeDays = (releaseDate: string | null, minDays: number) => {
      if (!releaseDate || !/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) return true;
      if (releaseDate > todayIso) return false;
      const ageDays =
        (Date.parse(`${todayIso}T00:00:00Z`) - Date.parse(`${releaseDate}T00:00:00Z`)) / 86_400_000;
      return ageDays >= minDays;
    };

    const enCollectorBoxes = products.filter(
      (p) => p.productType === 'collector_box' && p.language === 'en' && isReleased(p.releaseDate)
    );
    const enBoosterBoxes = products.filter(
      (p) => isBoosterBoxType(p.productType) && p.language === 'en' && isReleased(p.releaseDate)
    );

    const collectorPrices = enCollectorBoxes
      .map((p) => p.latestTcgMarketCents ?? p.latestEbayMarketCents)
      .filter((v): v is number => v !== null && v > 0);
    const boosterPrices = enBoosterBoxes
      .map((p) => p.latestTcgMarketCents ?? p.latestEbayMarketCents)
      .filter((v): v is number => v !== null && v > 0);

    const releasedFlagship = products.filter(
      (p) =>
        p.language === 'en' &&
        (p.productType === 'collector_box' || isBoosterBoxType(p.productType)) &&
        isReleased(p.releaseDate)
    );

    const pickWindow = (
      windowLabel: '30D' | '90D',
      minAgeDays: number,
      getter: (p: SealedProductRecord) => number | null
    ) => {
      const candidates = releasedFlagship
        .filter((p) => hasPostReleaseAgeDays(p.releaseDate, minAgeDays))
        .map((p) => ({ p, pct: getter(p) }))
        .filter((x): x is { p: SealedProductRecord; pct: number } => x.pct !== null);
      if (candidates.length === 0) return null;
      const best = candidates.reduce((a, b) => (b.pct > a.pct ? b : a));
      const worst = candidates.reduce((a, b) => (b.pct < a.pct ? b : a));
      const toItem = ({ p, pct }: { p: SealedProductRecord; pct: number }): HubBoxMoverItem => ({
        slug: p.slug,
        name: p.name,
        setName: p.setName,
        setCode: p.setCode,
        productType: p.productType,
        primaryPriceCents: p.latestTcgMarketCents ?? p.latestEbayMarketCents,
        pctChange: pct,
      });
      return {
        moverWindow: windowLabel,
        topGainer: toItem(best),
        topDip: toItem(worst),
      };
    };

    const movers =
      pickWindow('30D', 30, (p) => p.change30dPct) ??
      pickWindow('90D', 90, (p) => p.change90dPct);

    return {
      totalSkus: products.length,
      collectorBoxCount: enCollectorBoxes.length,
      boosterBoxCount: enBoosterBoxes.length,
      medianCollectorCents: medianSortedCents(collectorPrices),
      medianBoosterCents: medianSortedCents(boosterPrices),
      moverWindow: movers?.moverWindow ?? '30D',
      topGainer: movers?.topGainer ?? null,
      topDip: movers?.topDip ?? null,
    };
  },
  ['sealed-hub-box-movers-v1'],
  { revalidate: 3600, tags: [SEALED_BOXES_CACHE_TAG] }
);

export async function getHubBoxMoversSummary(): Promise<HubBoxMoversSummary | null> {
  try {
    return await getCachedHubBoxMoversSummary();
  } catch {
    return null;
  }
}

export interface SealedSetSummary {
  setCode: string; // Uppercase Scryfall code, e.g. 'FIN'
  setSlug: string; // Canonical lowercase URL slug, e.g. 'fin'
  setName: string;
  releaseDate: string | null;
  isUniversesBeyond: boolean;
  hasSerializedCards: boolean;
  serializedNote: string | null;
  trackerSlug: string | null;
  trackerName: string | null;
  skuCount: number;
  collectorBox: SealedProductRecord | null;
  specialEditionCollectorBox: SealedProductRecord | null;
  boosterBox: SealedProductRecord | null;
  draftBox: SealedProductRecord | null;
  giftBundle: SealedProductRecord | null;
  collectorToBoosterRatio: number | null;
  heroImageUrl: string | null;
  lastSyncedAt: string | null;
}

export interface SealedSetDetail extends SealedSetSummary {
  products: SealedProductRecord[];
  flagshipProduct: SealedProductRecord | null;
  flagshipChartPoints: SealedChartPoint[];
  topHits: SealedTopHit[];
  trackerProgress: TrackerProgressSummary | null;
}

function skuSortRank(p: SealedProductRecord): number {
  const langPenalty = p.language === 'en' ? 0 : p.language === 'ja' ? 20 : 30;
  const editionBonus = p.edition === 'standard' ? 0 : 1;
  switch (p.productType) {
    case 'collector_box':
      return 1 + editionBonus + langPenalty;
    case 'play_box':
      return 4 + editionBonus + langPenalty;
    case 'set_box':
      return 5 + editionBonus + langPenalty;
    case 'draft_box':
      return 6 + editionBonus + langPenalty;
    case 'gift_bundle':
      return 8 + editionBonus + langPenalty;
    case 'collector_case':
      return 10 + editionBonus + langPenalty;
    case 'omega_box':
      return 13 + editionBonus + langPenalty;
    case 'collector_pack':
      return 15 + editionBonus + langPenalty;
    default:
      return 50;
  }
}

function summarizeSetProducts(
  setCodeUpper: string,
  items: SealedProductRecord[]
): SealedSetSummary {
  const sorted = [...items].sort(
    (a, b) => skuSortRank(a) - skuSortRank(b) || a.name.localeCompare(b.name)
  );
  const collectorBox =
    sorted.find(
      (p) => p.productType === 'collector_box' && p.language === 'en' && p.edition === 'standard'
    ) ??
    sorted.find((p) => p.productType === 'collector_box' && p.language === 'en') ??
    sorted.find((p) => p.productType === 'collector_box') ??
    null;

  const specialEditionCollectorBox =
    sorted.find(
      (p) =>
        p.productType === 'collector_box' &&
        p.language === 'en' &&
        p.edition === 'special_edition'
    ) ?? null;

  const boosterPriority: SealedProductType[] = ['play_box', 'set_box', 'draft_box'];
  const boosterBox =
    boosterPriority
      .map((t) => sorted.find((p) => p.productType === t && p.language === 'en'))
      .find((p): p is SealedProductRecord => Boolean(p)) ?? null;

  const draftBox =
    sorted.find((p) => p.productType === 'draft_box' && p.language === 'en') ?? null;

  const giftBundle =
    sorted.find((p) => p.productType === 'gift_bundle' && p.language === 'en') ?? null;

  const collectorPrice = collectorBox
    ? (collectorBox.latestTcgMarketCents ?? collectorBox.latestEbayMarketCents)
    : null;
  const boosterPrice = boosterBox
    ? (boosterBox.latestTcgMarketCents ?? boosterBox.latestEbayMarketCents)
    : null;
  const collectorToBoosterRatio =
    collectorPrice && boosterPrice && boosterPrice > 0
      ? Math.round((collectorPrice / boosterPrice) * 10) / 10
      : null;

  const flagship = collectorBox ?? boosterBox ?? giftBundle ?? sorted[0];
  const releaseDate =
    collectorBox?.releaseDate ??
    boosterBox?.releaseDate ??
    flagship?.releaseDate ??
    sorted.find((p) => p.releaseDate)?.releaseDate ??
    null;

  const serializedCarrier = sorted.find((p) => p.hasSerializedCards);
  const trackerCarrier = sorted.find((p) => p.trackerSlug);
  const latestSync = sorted
    .map((p) => p.lastSyncedAt)
    .filter((v): v is string => Boolean(v))
    .sort((a, b) => b.localeCompare(a))[0] ?? null;

  return {
    setCode: setCodeUpper,
    setSlug: setCodeUpper.toLowerCase(),
    setName: flagship?.setName ?? sorted[0]?.setName ?? setCodeUpper,
    releaseDate,
    isUniversesBeyond: sorted.some((p) => p.isUniversesBeyond),
    hasSerializedCards: Boolean(serializedCarrier),
    serializedNote: serializedCarrier?.serializedNote ?? null,
    trackerSlug: trackerCarrier?.trackerSlug ?? null,
    trackerName: trackerCarrier?.trackerName ?? null,
    skuCount: sorted.length,
    collectorBox,
    specialEditionCollectorBox,
    boosterBox,
    draftBox,
    giftBundle,
    collectorToBoosterRatio,
    heroImageUrl:
      collectorBox?.imageUrl ??
      boosterBox?.imageUrl ??
      giftBundle?.imageUrl ??
      sorted.find((p) => p.imageUrl)?.imageUrl ??
      null,
    lastSyncedAt: latestSync,
  };
}

export async function listSealedSetsSummary(): Promise<SealedSetSummary[]> {
  if (!hasDatabaseEnv()) return [];
  const products = await listSealedProducts();
  const byCode = new Map<string, SealedProductRecord[]>();
  for (const p of products) {
    const key = p.setCode.trim().toUpperCase();
    if (!key) continue;
    const arr = byCode.get(key) ?? [];
    arr.push(p);
    byCode.set(key, arr);
  }

  return Array.from(byCode.entries())
    .map(([code, items]) => summarizeSetProducts(code, items))
    .sort(
      (a, b) =>
        (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '') ||
        a.setName.localeCompare(b.setName)
    );
}

export async function getSealedSetByCode(rawCode: string): Promise<SealedSetDetail | null> {
  if (!hasDatabaseEnv()) return null;
  const cleanCode = rawCode.trim().toUpperCase();
  if (!/^[A-Z0-9]{2,8}$/.test(cleanCode)) return null;

  const db = getDb();
  const [rows, trackerRows] = await Promise.all([
    db.select().from(sealedProducts).where(eq(sealedProducts.setCode, cleanCode)),
    db.select({ id: trackers.id, slug: trackers.slug, name: trackers.name }).from(trackers),
  ]);

  const activeRows = rows.filter((r) => r.isActive);
  if (activeRows.length === 0) return null;

  const trackerMap = new Map(trackerRows.map((t) => [t.id, { slug: t.slug, name: t.name }]));
  const rawProducts = activeRows.map((r) => mapProductRow(r, trackerMap));

  const snapRows = await db
    .select()
    .from(sealedPriceSnapshots)
    .where(
      inArray(
        sealedPriceSnapshots.productId,
        rawProducts.map((p) => p.id)
      )
    )
    .orderBy(asc(sealedPriceSnapshots.snapshotDate));

  const snapsByProd = new Map<string, Array<typeof sealedPriceSnapshots.$inferSelect>>();
  for (const s of snapRows) {
    const arr = snapsByProd.get(s.productId) ?? [];
    arr.push(s);
    snapsByProd.set(s.productId, arr);
  }

  const enriched = rawProducts
    .map((p) => {
      const pSnaps = snapsByProd.get(p.id) ?? [];
      const tcg = pSnaps
        .filter((s) => s.source === 'tcgplayer')
        .map((s) => ({ snapshotDate: s.snapshotDate, marketCents: s.marketCents }));
      const pc = pSnaps
        .filter((s) => s.source === 'pricecharting')
        .map((s) => ({ snapshotDate: s.snapshotDate, marketCents: s.marketCents }));
      const primary = tcg.length > 0 ? tcg : pc;
      const filterOpts = { releaseDate: p.releaseDate };
      return {
        ...p,
        change1yPct: computeOneYearChangePct(primary, filterOpts),
        sparklineCents: downsampleSparkline(primary, 14, 90, filterOpts),
      };
    })
    .sort((a, b) => skuSortRank(a) - skuSortRank(b) || a.name.localeCompare(b.name));

  const summary = summarizeSetProducts(cleanCode, enriched);
  const flagshipProduct =
    summary.collectorBox ?? summary.boosterBox ?? summary.giftBundle ?? enriched[0] ?? null;
  const flagshipChartPoints = flagshipProduct
    ? mergeSnapshotsToChartPoints(
        snapsByProd.get(flagshipProduct.id) ?? [],
        flagshipProduct.releaseDate
      )
    : [];

  // Deduplicate top hits across set SKUs (preferring Collector Box -> Booster Box)
  const hitByKey = new Map<string, SealedTopHit>();
  for (const p of enriched) {
    for (const hit of p.topHitsJson) {
      if (!hit || !hit.name || hit.marketCents <= 0) continue;
      const key = hit.tcgplayerProductId
        ? `id:${hit.tcgplayerProductId}`
        : `name:${hit.name.toLowerCase()}`;
      const existing = hitByKey.get(key);
      if (!existing || hit.marketCents > existing.marketCents) {
        hitByKey.set(key, hit);
      }
    }
  }
  const topHits = Array.from(hitByKey.values())
    .sort((a, b) => b.marketCents - a.marketCents)
    .slice(0, 6);

  const trackerCarrier = enriched.find((p) => p.trackerId);
  const { trackerProgress } = trackerCarrier?.trackerId
    ? await fetchTrackerMilestonesAndProgress(trackerCarrier.trackerId)
    : { trackerProgress: null };

  return {
    ...summary,
    products: enriched,
    flagshipProduct,
    flagshipChartPoints,
    topHits,
    trackerProgress,
  };
}
