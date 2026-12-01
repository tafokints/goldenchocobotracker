import { asc, desc, eq, inArray } from 'drizzle-orm';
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
  type CalendarYearPerformance,
  type CollectorBoxIndexPoint,
  type CollectorMathSummary,
  type ReleaseYearCohort,
} from './sealed-pricing';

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
  rows: Array<typeof sealedPriceSnapshots.$inferSelect>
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
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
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
        snapshotDate: sealedPriceSnapshots.snapshotDate,
        marketCents: sealedPriceSnapshots.marketCents,
      })
      .from(sealedPriceSnapshots)
      .where(eq(sealedPriceSnapshots.source, 'tcgplayer')),
  ]);

  const snapsByProd = new Map<string, Array<{ snapshotDate: string; marketCents: number }>>();
  for (const s of snapRows) {
    const arr = snapsByProd.get(s.productId) ?? [];
    arr.push({ snapshotDate: s.snapshotDate, marketCents: s.marketCents });
    snapsByProd.set(s.productId, arr);
  }

  const enrichedProducts = products.map((p) => {
    const snaps = snapsByProd.get(p.id);
    return {
      ...p,
      change1yPct: snaps ? computeOneYearChangePct(snaps) : null,
    };
  });

  const enBoxes = enrichedProducts.filter(
    (p) => p.productType === 'collector_box' && p.language === 'en'
  );

  const calendarYears = computeCalendarYearPerformance(
    enBoxes.map((b) => ({
      id: b.id,
      slug: b.slug,
      setName: `${b.setName}${b.edition === 'special_edition' ? ' (Special Edition)' : ''}`,
      snapshots: snapsByProd.get(b.id) ?? [],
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
    enBoxes.map((b) => ({
      id: b.id,
      releaseDate: b.releaseDate,
      isUniversesBeyond: b.isUniversesBeyond,
      hasSerializedCards: b.hasSerializedCards,
      snapshots: snapsByProd.get(b.id) ?? [],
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
    .select({ id: series.id, serialMin: series.serialMin, serialMax: series.serialMax })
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
  const trackerProgress: TrackerProgressSummary | null =
    totalCount > 0 ? { foundCount, totalCount, remainingCount } : null;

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
  const product: SealedProductRecord = {
    ...mapProductRow(row, trackerMap),
    change1yPct: computeOneYearChangePct(tcgSnaps),
  };
  const siblings = siblingRows.filter((s) => s.isActive).map((s) => mapProductRow(s, trackerMap));
  const chartPoints = mergeSnapshotsToChartPoints(snapRows);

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
  const siblingBox = siblings.find(
    (s) =>
      s.productType === 'collector_box' &&
      s.language === product.language &&
      s.edition === product.edition
  );

  const math = computeCollectorMath({
    primaryPriceCents: product.latestTcgMarketCents ?? product.latestEbayMarketCents,
    tcgMarketCents: product.latestTcgMarketCents,
    ebayMarketCents: product.latestEbayMarketCents,
    packsPerUnit: product.packsPerUnit,
    siblingPackPriceCents: siblingPack?.latestTcgMarketCents ?? siblingPack?.latestEbayMarketCents,
    siblingBoxPriceCents: siblingBox?.latestTcgMarketCents ?? siblingBox?.latestEbayMarketCents,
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
  const chartPoints = mergeSnapshotsToChartPoints(snapRows);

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
  const allEnBoxes = allProducts
    .filter((p) => p.productType === 'collector_box' && p.language === 'en')
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      setName: `${p.setName}${p.edition === 'special_edition' ? ' (Special Edition)' : ''}`,
      setCode: p.setCode,
      latestTcgMarketCents: p.latestTcgMarketCents,
    }));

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
    seriesBySlug[p.slug] = mergeSnapshotsToChartPoints(rows);
    const tcgSnaps = rows
      .filter((s) => s.source === 'tcgplayer')
      .map((s) => ({ snapshotDate: s.snapshotDate, marketCents: s.marketCents }));
    return {
      ...p,
      change1yPct: computeOneYearChangePct(tcgSnaps),
    };
  });

  return { products, seriesBySlug, allEnBoxes };
}
