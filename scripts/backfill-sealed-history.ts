import { config } from 'dotenv';
config({ path: '.env.local' });
config();

import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { eq, sql } from 'drizzle-orm';
import { getDb, sealedPriceSnapshots, sealedProducts, sealedSyncRuns } from '../src/db';
import { computePriceMetrics, parsePriceToCents } from '../src/lib/sealed-pricing';

const execFileAsync = promisify(execFile);

const FETCH_HEADERS = {
  'User-Agent': 'SerializedTracker/1.0 (+https://serializedtracker.com)',
};

/**
 * Generates a curated list of historical UTC dates from `2024-02-08` (earliest TCGCSV archive)
 * up to yesterday:
 * - Daily for the last 14 days
 * - Every 3 days for days 15..90
 * - Every 14 days from day 91 back to 2024-02-08
 */
function buildBackfillDates(): string[] {
  const dates = new Set<string>();
  const now = new Date();
  const earliest = new Date('2024-02-08T00:00:00.000Z');

  const addDaysAgo = (daysAgo: number) => {
    const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    dt.setUTCDate(dt.getUTCDate() - daysAgo);
    if (dt >= earliest) {
      dates.add(dt.toISOString().slice(0, 10));
    }
  };

  // Daily for last 14 days
  for (let d = 1; d <= 14; d++) addDaysAgo(d);
  // Every 3 days for days 15..90 (plus exact 30d and 90d anchors)
  addDaysAgo(30);
  addDaysAgo(90);
  for (let d = 17; d <= 90; d += 3) addDaysAgo(d);
  // Every 14 days from day 91 back to 2024-02-08
  const maxDays = Math.ceil((now.getTime() - earliest.getTime()) / 86_400_000);
  for (let d = 104; d <= maxDays; d += 14) addDaysAgo(d);
  dates.add('2024-02-08');

  return Array.from(dates).sort();
}

interface TcgPriceRecord {
  productId: number;
  lowPrice: number | null;
  midPrice: number | null;
  highPrice: number | null;
  marketPrice: number | null;
}

function resolveSafeTcgMarketCents(rec: TcgPriceRecord): number | null {
  const market = parsePriceToCents(rec.marketPrice);
  if (market) return market;
  const low = parsePriceToCents(rec.lowPrice);
  const mid = parsePriceToCents(rec.midPrice);
  if (low && mid) {
    return mid <= Math.round(low * 1.6) ? mid : low;
  }
  return low ?? mid;
}

async function fetchArchiveWithRetry(url: string, maxAttempts = 3): Promise<Response | null> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, { headers: FETCH_HEADERS });
      if (res.ok) return res;
      if (res.status === 404) return null;
    } catch (err) {
      if (attempt === maxAttempts) {
        console.warn(
          `Skipping ${url} after ${maxAttempts} attempts (${err instanceof Error ? err.message : String(err)})`
        );
        return null;
      }
    }
    await new Promise((r) => setTimeout(r, 1200 * attempt));
  }
  return null;
}

async function processArchiveDate(
  dateStr: string,
  groupIds: number[],
  productByTcgId: Map<number, string>,
  tempRoot: string
): Promise<Array<typeof sealedPriceSnapshots.$inferInsert>> {
  const url = `https://tcgcsv.com/archive/tcgplayer/prices-${dateStr}.ppmd.7z`;
  const res = await fetchArchiveWithRetry(url);
  if (!res) {
    return [];
  }

  const workDir = path.join(tempRoot, dateStr);
  await fs.mkdir(workDir, { recursive: true });
  const archivePath = path.join(workDir, 'prices.7z');

  try {
    const buf = Buffer.from(await res.arrayBuffer());
    await fs.writeFile(archivePath, buf);

    // Extract ONLY category 1 (Magic: The Gathering)
    await execFileAsync('tar', ['-xf', archivePath, '-C', workDir, `${dateStr}/1`], {
      maxBuffer: 10 * 1024 * 1024,
    }).catch(async () => {
      // Some archives may not match directory prefix; extract all Magic group paths explicitly
      const targets = groupIds.map((g) => `${dateStr}/1/${g}/prices`);
      await execFileAsync('tar', ['-xf', archivePath, '-C', workDir, ...targets], {
        maxBuffer: 10 * 1024 * 1024,
      }).catch(() => {});
    });

    const snapshots: Array<typeof sealedPriceSnapshots.$inferInsert> = [];
    const seenProductIds = new Set<string>();

    for (const groupId of groupIds) {
      const priceFile = path.join(workDir, dateStr, '1', String(groupId), 'prices');
      let raw: string;
      try {
        raw = await fs.readFile(priceFile, 'utf8');
      } catch {
        continue;
      }

      let parsed: { results?: TcgPriceRecord[] };
      try {
        parsed = JSON.parse(raw) as { results?: TcgPriceRecord[] };
      } catch {
        continue;
      }

      for (const rec of parsed.results ?? []) {
        if (!rec.productId) continue;
        const dbProductId = productByTcgId.get(rec.productId);
        if (!dbProductId || seenProductIds.has(dbProductId)) continue;

        const marketCents = resolveSafeTcgMarketCents(rec);
        if (!marketCents) continue;

        seenProductIds.add(dbProductId);
        snapshots.push({
          productId: dbProductId,
          source: 'tcgplayer',
          snapshotDate: dateStr,
          marketCents,
          lowCents: parsePriceToCents(rec.lowPrice),
          midCents: parsePriceToCents(rec.midPrice),
          highCents: parsePriceToCents(rec.highPrice),
        });
      }
    }

    return snapshots;
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function main() {
  const db = getDb();

  const [run] = await db
    .insert(sealedSyncRuns)
    .values({ trigger: 'backfill', status: 'running' })
    .returning();

  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'tcgcsv-backfill-'));

  try {
    const products = await db
      .select()
      .from(sealedProducts)
      .where(eq(sealedProducts.isActive, true));

    const productByTcgId = new Map<number, string>();
    const groupIdsSet = new Set<number>();
    for (const p of products) {
      if (p.tcgplayerProductId) productByTcgId.set(p.tcgplayerProductId, p.id);
      if (p.tcgplayerGroupId) groupIdsSet.add(p.tcgplayerGroupId);
    }

    const existingDateCounts = await db
      .select({
        snapshotDate: sealedPriceSnapshots.snapshotDate,
        cnt: sql<number>`count(*)::int`,
      })
      .from(sealedPriceSnapshots)
      .where(eq(sealedPriceSnapshots.source, 'tcgplayer'))
      .groupBy(sealedPriceSnapshots.snapshotDate);
    const completeDates = new Set(
      existingDateCounts.filter((r) => r.cnt >= 240).map((r) => r.snapshotDate)
    );

    const groupIds = Array.from(groupIdsSet);
    const allDates = buildBackfillDates();
    const dates = allDates.filter((d) => !completeDates.has(d));
    console.log(
      `Backfilling ${dates.length} remaining dates (${completeDates.size}/${allDates.length} already complete) for ${productByTcgId.size} SKUs across ${groupIds.length} sets...`
    );

    let totalSnapshots = 0;
    let processedDates = 0;
    const CONCURRENCY = 3;

    for (let i = 0; i < dates.length; i += CONCURRENCY) {
      const batch = dates.slice(i, i + CONCURRENCY);
      const batchResults = await Promise.all(
        batch.map((d) => processArchiveDate(d, groupIds, productByTcgId, tempRoot))
      );

      const rows = batchResults.flat();
      if (rows.length > 0) {
        const CHUNK = 150;
        for (let c = 0; c < rows.length; c += CHUNK) {
          const slice = rows.slice(c, c + CHUNK);
          await db
            .insert(sealedPriceSnapshots)
            .values(slice)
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
        }
        totalSnapshots += rows.length;
      }

      processedDates += batch.length;
      if (processedDates % 15 === 0 || processedDates === dates.length) {
        console.log(
          `Progress: ${processedDates}/${dates.length} dates (${totalSnapshots} snapshots upserted)`
        );
      }
    }

    // Recompute rollups (7d, 30d, 90d, ATH, ATL) across all active products
    console.log('Recomputing 7d/30d/90d deltas and ATH/ATL rollups...');
    const allSnaps = await db.select().from(sealedPriceSnapshots);
    const tcgByProd = new Map<string, Array<{ snapshotDate: string; marketCents: number }>>();
    for (const s of allSnaps) {
      if (s.source !== 'tcgplayer') continue;
      const arr = tcgByProd.get(s.productId) ?? [];
      arr.push({ snapshotDate: s.snapshotDate, marketCents: s.marketCents });
      tcgByProd.set(s.productId, arr);
    }

    let updatedProducts = 0;
    for (const p of products) {
      const snaps = tcgByProd.get(p.id);
      if (!snaps || snaps.length === 0) continue;
      const metrics = computePriceMetrics(snaps, { releaseDate: p.releaseDate });
      await db
        .update(sealedProducts)
        .set({
          latestTcgMarketCents: metrics.latestCents,
          change7dPct: metrics.change7dPct,
          change30dPct: metrics.change30dPct,
          change90dPct: metrics.change90dPct,
          allTimeHighCents: metrics.allTimeHighCents,
          allTimeLowCents: metrics.allTimeLowCents,
          lastSyncedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(sealedProducts.id, p.id));
      updatedProducts++;
    }

    await db
      .update(sealedSyncRuns)
      .set({
        status: 'success',
        tcgUpdatedCount: updatedProducts,
        finishedAt: new Date(),
      })
      .where(eq(sealedSyncRuns.id, run.id));

    console.log(
      `Historical backfill complete: ${totalSnapshots} snapshots across ${updatedProducts} SKUs.`
    );
  } catch (err) {
    await db
      .update(sealedSyncRuns)
      .set({
        status: 'failed',
        errorSummary: err instanceof Error ? err.message : String(err),
        finishedAt: new Date(),
      })
      .where(eq(sealedSyncRuns.id, run.id));
    throw err;
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((err) => {
  console.error('Backfill failed:', err);
  process.exit(1);
});
