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
} from '@/db';
import {
  computeCollectorMath,
  type CollectorMathSummary,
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

export interface SealedProductDetail {
  product: SealedProductRecord;
  chartPoints: SealedChartPoint[];
  siblings: SealedProductRecord[];
  milestones: SerializedChartMilestone[];
  math: CollectorMathSummary;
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

async function fetchTrackerMilestones(
  trackerId: string,
  minDate?: string
): Promise<SerializedChartMilestone[]> {
  const db = getDb();
  const seriesRows = await db
    .select({ id: series.id, serialMax: series.serialMax })
    .from(series)
    .where(eq(series.trackerId, trackerId));
  if (seriesRows.length === 0) return [];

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

  return milestones.sort((a, b) => a.date.localeCompare(b.date));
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
  const product = mapProductRow(row, trackerMap);
  const siblings = siblingRows.filter((s) => s.isActive).map((s) => mapProductRow(s, trackerMap));
  const chartPoints = mergeSnapshotsToChartPoints(snapRows);

  const minDate = chartPoints.length > 0 ? chartPoints[0].date : undefined;
  const milestones = product.trackerId
    ? await fetchTrackerMilestones(product.trackerId, minDate)
    : [];

  // Find sibling EN pack / box of same edition for arbitrage math
  const siblingPack = siblings.find(
    (s) =>
      s.productType === 'collector_pack' &&
      s.language === product.language &&
      s.edition === product.edition
  );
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

  const siblingPack = linked.find(
    (p) =>
      p.productType === 'collector_pack' &&
      p.language === flagship.language &&
      p.edition === flagship.edition
  );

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
