import { config } from 'dotenv';
config({ path: '.env.local' });
config();
import { and, eq, sql } from 'drizzle-orm';
import { getDb, sealedPriceSnapshots, sealedProducts, sealedSyncRuns } from '../src/db';
import {
  buildPriceChartingCandidateKeys,
  computePriceMetrics,
  isPlausiblePriceChartingComp,
  normalizeMatchKey,
  parseCsvLine,
  parsePriceChartingRow,
  parsePriceToCents,
} from '../src/lib/sealed-pricing';
import { dispatchPriceAlertNotifications } from '../src/lib/price-alerts';

const FETCH_HEADERS = {
  'User-Agent': 'SerializedTracker/1.0 (+https://serializedtracker.com)',
};

function todayUtcIso(): string {
  return new Date().toISOString().slice(0, 10);
}

interface TcgPriceRecord {
  productId: number;
  lowPrice: number | null;
  midPrice: number | null;
  highPrice: number | null;
  marketPrice: number | null;
}

/**
 * Resolves TCGplayer Market price in cents while preventing unsold troll `midPrice` asks
 * (e.g., $1,025 mid vs $50 low on zero-sale packs) from inflating Market & ATH when `marketPrice` is null.
 */
function resolveSafeTcgMarketCents(rec: TcgPriceRecord | undefined): number | null {
  if (!rec) return null;
  const market = parsePriceToCents(rec.marketPrice);
  if (market) return market;
  const low = parsePriceToCents(rec.lowPrice);
  const mid = parsePriceToCents(rec.midPrice);
  if (low && mid) {
    return mid <= Math.round(low * 1.6) ? mid : low;
  }
  return low ?? mid;
}

async function fetchTcgcsvPrices(groupIds: number[]): Promise<Map<number, TcgPriceRecord>> {
  const byProductId = new Map<number, TcgPriceRecord>();
  const CONCURRENCY = 5;

  for (let i = 0; i < groupIds.length; i += CONCURRENCY) {
    const batch = groupIds.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async (groupId) => {
        try {
          const res = await fetch(`https://tcgcsv.com/tcgplayer/1/${groupId}/prices`, {
            headers: FETCH_HEADERS,
          });
          if (!res.ok) return;
          const json = (await res.json()) as { results?: TcgPriceRecord[] };
          for (const rec of json.results ?? []) {
            if (!rec.productId) continue;
            // Prefer the row that has a non-null marketPrice
            const existing = byProductId.get(rec.productId);
            if (!existing || (!existing.marketPrice && rec.marketPrice)) {
              byProductId.set(rec.productId, rec);
            }
          }
        } catch {
          // Continue other groups
        }
      })
    );
  }
  return byProductId;
}

async function fetchPriceChartingRows() {
  const token = process.env.PRICECHARTING_API_TOKEN?.trim();
  if (!token) {
    console.warn('PRICECHARTING_API_TOKEN not configured — skipping PriceCharting sync.');
    return null;
  }

  let res = await fetch(
    `https://www.pricecharting.com/price-guide/download-custom?t=${encodeURIComponent(token)}&category=magic-cards`,
    { headers: FETCH_HEADERS }
  );
  if (res.status === 503 || res.status === 429) {
    console.warn(`PriceCharting returned HTTP ${res.status}; retrying once in 6s...`);
    await new Promise((r) => setTimeout(r, 6000));
    res = await fetch(
      `https://www.pricecharting.com/price-guide/download-custom?t=${encodeURIComponent(token)}&category=magic-cards`,
      { headers: FETCH_HEADERS }
    );
  }
  if (!res.ok) {
    throw new Error(`PriceCharting CSV fetch failed: HTTP ${res.status}`);
  }
  const text = await res.text();
  const lines = text.split(/\r?\n/);
  if (lines.length < 2) return null;

  const headers = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const headerIndex = new Map<string, number>();
  headers.forEach((h, i) => headerIndex.set(h, i));

  const byPcId = new Map<string, ReturnType<typeof parsePriceChartingRow>>();
  const byTcgId = new Map<number, ReturnType<typeof parsePriceChartingRow>>();
  const byNormKey = new Map<string, ReturnType<typeof parsePriceChartingRow>>();

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line || !/collector|booster|bundle|display/i.test(line)) continue;
    const row = parsePriceChartingRow(headerIndex, parseCsvLine(line));
    if (!row) continue;

    byPcId.set(row.id, row);
    if (row.tcgId) byTcgId.set(row.tcgId, row);
    const key = normalizeMatchKey(`${row.consoleName} ${row.productName}`);
    if (key) {
      const existing = byNormKey.get(key);
      const nextClean = !/\b(case|minimal|sample|empty)\b/i.test(row.productName);
      const existingClean = existing
        ? !/\b(case|minimal|sample|empty)\b/i.test(existing.productName)
        : false;
      const shouldSet =
        !existing ||
        (nextClean && !existingClean) ||
        (nextClean === existingClean && Boolean(row.marketCents && !existing.marketCents));
      if (shouldSet) byNormKey.set(key, row);
    }
  }

  return { byPcId, byTcgId, byNormKey };
}

async function main() {
  const db = getDb();
  const today = todayUtcIso();
  const trigger = (process.env.SYNC_TRIGGER as 'github_cron' | 'admin_manual') || 'github_cron';

  const [run] = await db
    .insert(sealedSyncRuns)
    .values({ trigger, status: 'running' })
    .returning();

  let tcgUpdatedCount = 0;
  let pcUpdatedCount = 0;
  let unmatchedCount = 0;
  const errors: string[] = [];

  try {
    const products = await db
      .select()
      .from(sealedProducts)
      .where(eq(sealedProducts.isActive, true));

    const uniqueGroupIds = Array.from(
      new Set(
        products
          .map((p) => p.tcgplayerGroupId)
          .filter((id): id is number => typeof id === 'number' && id > 0)
      )
    );

    console.log(
      `Syncing ${products.length} active Collector SKUs across ${uniqueGroupIds.length} TCGCSV groups for ${today}...`
    );

    const [tcgPrices, pcMaps] = await Promise.all([
      fetchTcgcsvPrices(uniqueGroupIds),
      fetchPriceChartingRows().catch((err) => {
        errors.push(`PriceCharting: ${err instanceof Error ? err.message : String(err)}`);
        return null;
      }),
    ]);

    const tcgLatestLowMap = new Map<string, number | null>();
    const pcLatestMap = new Map<
      string,
      { marketCents: number; salesVolume: number | null; matchedPcId: string }
    >();
    const claimedPcIds = new Set(
      products.map((p) => p.pricechartingId).filter((id): id is string => Boolean(id))
    );

    // 1. Upsert today's TCGCSV snapshots
    for (const p of products) {
      if (p.tcgplayerProductId) {
        const rec = tcgPrices.get(p.tcgplayerProductId);
        const marketCents = resolveSafeTcgMarketCents(rec);
        const lowCents = parsePriceToCents(rec?.lowPrice);
        const midCents = parsePriceToCents(rec?.midPrice);
        const highCents = parsePriceToCents(rec?.highPrice);

        if (marketCents) {
          await db
            .insert(sealedPriceSnapshots)
            .values({
              productId: p.id,
              source: 'tcgplayer',
              snapshotDate: today,
              marketCents,
              lowCents,
              midCents,
              highCents,
            })
            .onConflictDoUpdate({
              target: [
                sealedPriceSnapshots.productId,
                sealedPriceSnapshots.source,
                sealedPriceSnapshots.snapshotDate,
              ],
              set: {
                marketCents: sql`excluded.market_cents`,
                lowCents: sql`excluded.low_cents`,
                midCents: sql`excluded.mid_cents`,
                highCents: sql`excluded.high_cents`,
              },
            });
          tcgLatestLowMap.set(p.id, lowCents);
          tcgUpdatedCount++;
        }
      }

      // 2. Upsert today's PriceCharting snapshots (enforcing language parity so JP SKUs never match EN rows)
      if (pcMaps) {
        const isRowLanguageMatch = (
          row: ReturnType<typeof parsePriceChartingRow> | undefined
        ) => {
          if (!row) return false;
          const rowIsJa = /\b(japanese|jpn|jp)\b/i.test(`${row.consoleName} ${row.productName}`);
          if (p.language === 'ja') return rowIsJa;
          if (p.language === 'en') return !rowIsJa;
          return false;
        };

        const latestTcgCents = p.tcgplayerProductId
          ? resolveSafeTcgMarketCents(tcgPrices.get(p.tcgplayerProductId)) ?? p.latestTcgMarketCents
          : p.latestTcgMarketCents;
        const byIdCand = p.pricechartingId ? pcMaps.byPcId.get(p.pricechartingId) : undefined;
        const byTcgCand = p.tcgplayerProductId ? pcMaps.byTcgId.get(p.tcgplayerProductId) : undefined;
        let byKeyCand: ReturnType<typeof parsePriceChartingRow> | undefined;
        for (const candKey of buildPriceChartingCandidateKeys(p)) {
          const hit = pcMaps.byNormKey.get(candKey);
          if (
            hit &&
            isRowLanguageMatch(hit) &&
            isPlausiblePriceChartingComp({
              pcProductName: hit.productName,
              pcMarketCents: hit.marketCents,
              tcgMarketCents: latestTcgCents,
              productType: p.productType,
              edition: p.edition,
            })
          ) {
            byKeyCand = hit;
            break;
          }
        }
        const pcRow = isRowLanguageMatch(byIdCand)
          ? byIdCand
          : isRowLanguageMatch(byTcgCand)
            ? byTcgCand
            : byKeyCand;

        if (pcRow && pcRow.marketCents) {
          await db
            .insert(sealedPriceSnapshots)
            .values({
              productId: p.id,
              source: 'pricecharting',
              snapshotDate: today,
              marketCents: pcRow.marketCents,
              salesVolume: pcRow.salesVolume,
            })
            .onConflictDoUpdate({
              target: [
                sealedPriceSnapshots.productId,
                sealedPriceSnapshots.source,
                sealedPriceSnapshots.snapshotDate,
              ],
              set: {
                marketCents: sql`excluded.market_cents`,
                salesVolume: sql`excluded.sales_volume`,
              },
            });
          pcLatestMap.set(p.id, {
            marketCents: pcRow.marketCents,
            salesVolume: pcRow.salesVolume,
            matchedPcId: pcRow.id,
          });
          pcUpdatedCount++;
        } else if (!p.pricechartingId) {
          unmatchedCount++;
        }
      }
    }

    // Purge any stale 'pricecharting' snapshots on products whose pricechartingId is null and had no valid match today
    for (const p of products) {
      if (!p.pricechartingId && !pcLatestMap.has(p.id) && p.language !== 'en') {
        await db
          .delete(sealedPriceSnapshots)
          .where(
            and(
              eq(sealedPriceSnapshots.productId, p.id),
              eq(sealedPriceSnapshots.source, 'pricecharting')
            )
          );
      }
    }

    // 3. Recompute rollups for all active products from snapshots
    const allSnaps = await db.select().from(sealedPriceSnapshots);
    const tcgSnapsByProd = new Map<string, Array<{ snapshotDate: string; marketCents: number }>>();
    const pcSnapsByProd = new Map<string, Array<{ snapshotDate: string; marketCents: number }>>();

    for (const s of allSnaps) {
      const map = s.source === 'tcgplayer' ? tcgSnapsByProd : pcSnapsByProd;
      const arr = map.get(s.productId) ?? [];
      arr.push({ snapshotDate: s.snapshotDate, marketCents: s.marketCents });
      map.set(s.productId, arr);
    }

    for (const p of products) {
      const rawTcgSnaps = tcgSnapsByProd.get(p.id) ?? [];
      const pcSnaps = pcSnapsByProd.get(p.id) ?? [];
      // Scrub historical single-ask `midPrice` spikes on single packs (e.g. $2,000 vs $50 on VOW Hanger Pack)
      const latestRaw =
        rawTcgSnaps.length > 0 ? rawTcgSnaps[rawTcgSnaps.length - 1].marketCents : null;
      const tcgSnaps =
        p.productType === 'collector_pack' && latestRaw && latestRaw <= 20_000
          ? rawTcgSnaps.filter((s) => s.marketCents <= latestRaw * 8)
          : rawTcgSnaps;
      const primarySnaps = tcgSnaps.length > 0 ? tcgSnaps : pcSnaps;
      if (primarySnaps.length === 0) continue;

      const filterOpts = { releaseDate: p.releaseDate, todayIso: today };
      const metrics = computePriceMetrics(primarySnaps, filterOpts);
      const pcMetrics = pcSnaps.length > 0 ? computePriceMetrics(pcSnaps, filterOpts) : null;
      const pcLatest = pcLatestMap.get(p.id);
      const tcgLow = tcgLatestLowMap.get(p.id);
      const syncedThisRun = tcgLatestLowMap.has(p.id) || pcLatestMap.has(p.id);
      let newPcId: string | undefined;
      if (!p.pricechartingId && pcLatest?.matchedPcId && !claimedPcIds.has(pcLatest.matchedPcId)) {
        claimedPcIds.add(pcLatest.matchedPcId);
        newPcId = pcLatest.matchedPcId;
      }

      await db
        .update(sealedProducts)
        .set({
          latestTcgMarketCents: tcgSnaps.length > 0 ? metrics.latestCents : p.latestTcgMarketCents,
          ...(tcgLow !== undefined ? { latestTcgLowCents: tcgLow } : {}),
          ...(newPcId ? { pricechartingId: newPcId } : {}),
          ...(pcLatest
            ? {
                latestEbayMarketCents: pcLatest.marketCents,
                latestSalesVolume: pcLatest.salesVolume,
              }
            : pcMetrics?.latestCents
              ? { latestEbayMarketCents: pcMetrics.latestCents }
              : {}),
          change7dPct: metrics.change7dPct,
          change30dPct: metrics.change30dPct,
          change90dPct: metrics.change90dPct,
          allTimeHighCents: metrics.allTimeHighCents,
          allTimeLowCents: metrics.allTimeLowCents,
          ...(syncedThisRun ? { lastSyncedAt: new Date() } : {}),
          updatedAt: new Date(),
        })
        .where(eq(sealedProducts.id, p.id));
    }

    // 3.5 Evaluate & dispatch Email / Discord price-drop & deal alerts (non-fatal)
    try {
      const alertSummary = await dispatchPriceAlertNotifications(db);
      if (alertSummary.triggeredCount > 0 || alertSummary.sentGroups > 0) {
        console.log(
          `Price alerts: evaluated=${alertSummary.activeCount}, triggered=${alertSummary.triggeredCount}, sentGroups=${alertSummary.sentGroups}, skippedNoEmailKey=${alertSummary.skippedNoEmailKey}`
        );
      }
    } catch (alertErr) {
      const msg = alertErr instanceof Error ? alertErr.message : String(alertErr);
      console.warn('Price alerts dispatch warning:', msg);
      errors.push(`Alerts: ${msg}`);
    }

    // 4. Optional ISR cache revalidation webhook
    const revalidateUrl = process.env.REVALIDATE_BOXES_URL?.trim();
    const revalidateSecret = process.env.REVALIDATE_SECRET?.trim();
    if (revalidateUrl && revalidateSecret) {
      try {
        const revRes = await fetch(revalidateUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${revalidateSecret}`,
            'Content-Type': 'application/json',
          },
        });
        console.log(`ISR revalidate webhook: HTTP ${revRes.status}`);
      } catch (err) {
        errors.push(`Revalidate: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    const finalStatus = errors.length > 0 ? 'partial' : 'success';
    await db
      .update(sealedSyncRuns)
      .set({
        status: finalStatus,
        tcgUpdatedCount,
        pcUpdatedCount,
        unmatchedCount,
        errorSummary: errors.length > 0 ? errors.join(' | ') : null,
        finishedAt: new Date(),
      })
      .where(eq(sealedSyncRuns.id, run.id));

    console.log(
      `Sync ${finalStatus}: TCGCSV=${tcgUpdatedCount}, PriceCharting=${pcUpdatedCount}, Unmatched=${unmatchedCount}`
    );
  } catch (err) {
    await db
      .update(sealedSyncRuns)
      .set({
        status: 'failed',
        tcgUpdatedCount,
        pcUpdatedCount,
        unmatchedCount,
        errorSummary: err instanceof Error ? err.message : String(err),
        finishedAt: new Date(),
      })
      .where(eq(sealedSyncRuns.id, run.id));
    throw err;
  }
}

main().catch((err) => {
  console.error('Sync failed:', err);
  process.exit(1);
});
