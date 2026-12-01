import { config } from 'dotenv';
config({ path: '.env.local' });
config();
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { eq, inArray, sql } from 'drizzle-orm';
import { getDb, sealedPriceSnapshots, sealedProducts, sealedSyncRuns } from '../src/db';
import { computePriceMetrics, parsePriceToCents } from '../src/lib/sealed-pricing';

const FETCH_HEADERS = {
  'User-Agent': 'SerializedTracker/1.0 (+https://serializedtracker.com)',
};

/**
 * Streams MTGJSON AllPrices.json.gz and extracts ONLY the JSON objects for `targetUuids`
 * so memory stays tiny even though AllPrices.json is >500MB uncompressed.
 */
async function extractMtgjsonPricesForUuids(
  targetUuids: Set<string>
): Promise<Map<string, Record<string, number>>> {
  const results = new Map<string, Record<string, number>>();
  const res = await fetch('https://mtgjson.com/api/v5/AllPrices.json.gz', {
    headers: FETCH_HEADERS,
  });
  if (!res.ok || !res.body) {
    throw new Error(`MTGJSON AllPrices.json.gz fetch failed: HTTP ${res.status}`);
  }

  // Build quick lookup: `"<uuid>":`
  const needleMap = new Map<string, string>();
  for (const uuid of targetUuids) {
    needleMap.set(`"${uuid}":`, uuid);
  }

  const gunzip = createGunzip();
  const nodeStream = Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream);
  nodeStream.pipe(gunzip);

  let tail = '';
  let activeUuid: string | null = null;
  let captureBuf = '';
  let braceDepth = 0;
  let inString = false;
  let escapeNext = false;

  const UUID_KEY_REGEX = /"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"\s*:\s*\{/g;

  for await (const rawChunk of gunzip) {
    const chunk = tail + (rawChunk as Buffer).toString('utf8');
    tail = '';

    let pos = 0;
    while (pos < chunk.length) {
      if (!activeUuid) {
        UUID_KEY_REGEX.lastIndex = pos;
        const match = UUID_KEY_REGEX.exec(chunk);
        if (!match) {
          // Keep last 64 chars in case a UUID key spans chunk boundary
          tail = chunk.slice(Math.max(0, chunk.length - 64));
          break;
        }
        const matchedUuid = match[1];
        if (!targetUuids.has(matchedUuid)) {
          pos = match.index + match[0].length;
          continue;
        }
        activeUuid = matchedUuid;
        // Start capturing from the opening '{'
        pos = match.index + match[0].length - 1;
        captureBuf = '';
        braceDepth = 0;
        inString = false;
        escapeNext = false;
      }

      if (activeUuid) {
        let endIdx = -1;
        for (let i = pos; i < chunk.length; i++) {
          const ch = chunk[i];
          if (escapeNext) {
            escapeNext = false;
            continue;
          }
          if (inString) {
            if (ch === '\\') escapeNext = true;
            else if (ch === '"') inString = false;
            continue;
          }
          if (ch === '"') {
            inString = true;
          } else if (ch === '{') {
            braceDepth++;
          } else if (ch === '}') {
            braceDepth--;
            if (braceDepth === 0) {
              endIdx = i;
              break;
            }
          }
        }

        if (endIdx === -1) {
          captureBuf += chunk.slice(pos);
          break;
        } else {
          captureBuf += chunk.slice(pos, endIdx + 1);
          try {
            const parsed = JSON.parse(captureBuf) as {
              paper?: {
                tcgplayer?: {
                  retail?: {
                    normal?: Record<string, number>;
                    foil?: Record<string, number>;
                  };
                };
              };
            };
            const retail = parsed.paper?.tcgplayer?.retail;
            const dateMap = retail?.normal ?? retail?.foil;
            if (dateMap && Object.keys(dateMap).length > 0) {
              results.set(activeUuid, dateMap);
            }
          } catch {
            // Ignore malformed individual entry
          }
          activeUuid = null;
          captureBuf = '';
          pos = endIdx + 1;
          if (results.size >= targetUuids.size) {
            gunzip.destroy();
            return results;
          }
        }
      }
    }
  }

  return results;
}

async function main() {
  const db = getDb();

  const [run] = await db
    .insert(sealedSyncRuns)
    .values({ trigger: 'backfill', status: 'running' })
    .returning();

  try {
    const products = await db.select().from(sealedProducts);
    const uuidToProduct = new Map<string, (typeof products)[number]>();
    for (const p of products) {
      if (p.mtgjsonUuid) uuidToProduct.set(p.mtgjsonUuid, p);
    }

    console.log(
      `Streaming MTGJSON AllPrices.json.gz for ${uuidToProduct.size} tracked Collector SKUs...`
    );
    const priceHistories = await extractMtgjsonPricesForUuids(new Set(uuidToProduct.keys()));
    console.log(`Extracted 90-day TCGplayer histories for ${priceHistories.size} SKUs.`);

    let totalSnapshots = 0;
    const touchedProductIds: string[] = [];

    for (const [uuid, dateMap] of priceHistories.entries()) {
      const product = uuidToProduct.get(uuid);
      if (!product) continue;

      const rows: Array<typeof sealedPriceSnapshots.$inferInsert> = [];
      for (const [dateStr, priceVal] of Object.entries(dateMap)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
        const cents = parsePriceToCents(priceVal);
        if (!cents) continue;
        rows.push({
          productId: product.id,
          source: 'tcgplayer',
          snapshotDate: dateStr,
          marketCents: cents,
        });
      }

      if (rows.length === 0) continue;

      // Batch upsert snapshots for this product
      const CHUNK = 50;
      for (let i = 0; i < rows.length; i += CHUNK) {
        const slice = rows.slice(i, i + CHUNK);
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
            },
          });
      }

      totalSnapshots += rows.length;
      touchedProductIds.push(product.id);
    }

    // Recompute rollups for all touched products
    if (touchedProductIds.length > 0) {
      const allSnaps = await db
        .select()
        .from(sealedPriceSnapshots)
        .where(inArray(sealedPriceSnapshots.productId, touchedProductIds));

      const byProd = new Map<string, Array<{ snapshotDate: string; marketCents: number }>>();
      for (const s of allSnaps) {
        if (s.source !== 'tcgplayer') continue;
        const arr = byProd.get(s.productId) ?? [];
        arr.push({ snapshotDate: s.snapshotDate, marketCents: s.marketCents });
        byProd.set(s.productId, arr);
      }

      for (const [productId, snaps] of byProd.entries()) {
        const metrics = computePriceMetrics(snaps);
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
          .where(eq(sealedProducts.id, productId));
      }
    }

    await db
      .update(sealedSyncRuns)
      .set({
        status: 'success',
        tcgUpdatedCount: touchedProductIds.length,
        finishedAt: new Date(),
      })
      .where(eq(sealedSyncRuns.id, run.id));

    console.log(
      `Backfill complete: ${totalSnapshots} snapshots upserted across ${touchedProductIds.length} SKUs.`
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
  }
}

main().catch((err) => {
  console.error('Backfill failed:', err);
  process.exit(1);
});
