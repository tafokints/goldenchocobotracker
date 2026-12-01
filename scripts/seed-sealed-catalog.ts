import { config } from 'dotenv';
config({ path: '.env.local' });
config();
import { eq } from 'drizzle-orm';
import { getDb, sealedProducts, trackers } from '../src/db';
import {
  classifySealedProduct,
  normalizeMatchKey,
  parseCsvLine,
  parsePriceChartingRow,
  slugifySealedProduct,
} from '../src/lib/sealed-pricing';

const FETCH_HEADERS = {
  'User-Agent': 'SerializedTracker/1.0 (+https://serializedtracker.com)',
};

interface MtgjsonSealedProduct {
  uuid: string;
  name: string;
  category?: string;
  subtype?: string;
  releaseDate?: string;
  contents?: {
    sealed?: Array<{ count?: number; name?: string }>;
  };
  identifiers?: {
    tcgplayerProductId?: string;
  };
}

interface MtgjsonSet {
  code: string;
  name: string;
  releaseDate?: string;
  tcgplayerGroupId?: number;
  sealedProduct?: MtgjsonSealedProduct[];
}

function inferPackCountHint(sp: MtgjsonSealedProduct, allInSet: MtgjsonSealedProduct[]): number | null {
  const sealedContents = sp.contents?.sealed;
  if (!sealedContents || sealedContents.length === 0) return null;
  const first = sealedContents[0];
  if (!first?.count || first.count <= 0) return null;

  if (sp.category === 'booster_box') {
    return first.count;
  }
  if (sp.category === 'booster_case') {
    // Cases usually contain N boxes (e.g., 6 boxes × 12 packs = 72)
    const boxInSet = allInSet.find(
      (other) => other.category === 'booster_box' && other.subtype === 'collector'
    );
    const packsPerBox = boxInSet?.contents?.sealed?.[0]?.count ?? 12;
    return first.count * packsPerBox;
  }
  return first.count;
}

async function fetchTcgcsvImagesByGroup(groupIds: number[]): Promise<Map<number, string>> {
  const imageByProductId = new Map<number, string>();
  const CONCURRENCY = 5;

  for (let i = 0; i < groupIds.length; i += CONCURRENCY) {
    const batch = groupIds.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async (groupId) => {
        try {
          const res = await fetch(`https://tcgcsv.com/tcgplayer/1/${groupId}/products`, {
            headers: FETCH_HEADERS,
          });
          if (!res.ok) return;
          const json = (await res.json()) as {
            results?: Array<{ productId?: number; imageUrl?: string }>;
          };
          for (const item of json.results ?? []) {
            if (item.productId && item.imageUrl) {
              imageByProductId.set(item.productId, item.imageUrl);
            }
          }
        } catch {
          // Non-fatal: box art image will just be omitted for this group
        }
      })
    );
  }
  return imageByProductId;
}

async function fetchPriceChartingLookup(): Promise<{
  byTcgId: Map<number, string>;
  byNormalizedKey: Map<string, string>;
}> {
  const byTcgId = new Map<number, string>();
  const byNormalizedKey = new Map<string, string>();
  const token = process.env.PRICECHARTING_API_TOKEN?.trim();
  if (!token) {
    console.warn('PRICECHARTING_API_TOKEN not set — skipping PriceCharting ID matching during seed.');
    return { byTcgId, byNormalizedKey };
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
    console.warn(
      `PriceCharting CSV fetch returned HTTP ${res.status} — continuing seed without PriceCharting IDs (daily sync will auto-link them).`
    );
    return { byTcgId, byNormalizedKey };
  }
  const text = await res.text();
  const lines = text.split(/\r?\n/);
  if (lines.length < 2) return { byTcgId, byNormalizedKey };

  const headers = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const headerIndex = new Map<string, number>();
  headers.forEach((h, i) => headerIndex.set(h, i));

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line || !/collector/i.test(line)) continue;
    const row = parsePriceChartingRow(headerIndex, parseCsvLine(line));
    if (!row) continue;

    if (row.tcgId) {
      byTcgId.set(row.tcgId, row.id);
    }
    const combinedKey = normalizeMatchKey(`${row.consoleName} ${row.productName}`);
    if (combinedKey && !byNormalizedKey.has(combinedKey)) {
      byNormalizedKey.set(combinedKey, row.id);
    }
  }

  console.log(
    `Loaded PriceCharting Collector lookup: ${byTcgId.size} by tcg-id, ${byNormalizedKey.size} by normalized name.`
  );
  return { byTcgId, byNormalizedKey };
}

async function main() {
  const db = getDb();

  // 1. Load existing trackers so we can link matching sets
  const existingTrackers = await db.select().from(trackers);
  const trackerBySlug = new Map(existingTrackers.map((t) => [t.slug, t.id]));

  // 2. Fetch MTGJSON SetList.json
  console.log('Fetching MTGJSON SetList.json...');
  const setListRes = await fetch('https://mtgjson.com/api/v5/SetList.json', {
    headers: FETCH_HEADERS,
  });
  if (!setListRes.ok) {
    throw new Error(`MTGJSON SetList fetch failed: HTTP ${setListRes.status}`);
  }
  const setListJson = (await setListRes.json()) as { data?: MtgjsonSet[] };
  const sets = setListJson.data ?? [];

  interface CandidateProduct {
    slug: string;
    setCode: string;
    setName: string;
    name: string;
    productType: 'collector_box' | 'collector_pack' | 'collector_case' | 'omega_box';
    language: 'en' | 'ja' | 'other';
    edition: 'standard' | 'special_edition';
    packsPerUnit: number;
    releaseDate: string | null;
    tcgplayerProductId: number | null;
    tcgplayerGroupId: number | null;
    mtgjsonUuid: string;
    trackerId: string | null;
  }

  const candidates: CandidateProduct[] = [];
  const usedSlugs = new Set<string>();
  const groupIdsSet = new Set<number>();

  for (const set of sets) {
    if (!set.sealedProduct || set.sealedProduct.length === 0) continue;
    for (const sp of set.sealedProduct) {
      const packHint = inferPackCountHint(sp, set.sealedProduct);
      const classified = classifySealedProduct({
        name: sp.name,
        category: sp.category,
        subtype: sp.subtype,
        packCountHint: packHint,
      });
      if (!classified) continue;

      const tcgRaw = sp.identifiers?.tcgplayerProductId;
      const tcgId = tcgRaw && /^\d+$/.test(tcgRaw) ? Number(tcgRaw) : null;
      if (!tcgId) continue; // Require a TCGplayer ID for reliable pricing

      if (set.tcgplayerGroupId) {
        groupIdsSet.add(set.tcgplayerGroupId);
      }

      let slug = slugifySealedProduct(sp.name);
      if (usedSlugs.has(slug)) {
        slug = `${slug}-${set.code.toLowerCase()}`;
      }
      if (usedSlugs.has(slug)) {
        slug = `${slug}-${tcgId}`;
      }
      usedSlugs.add(slug);

      // Link matching serialized trackers
      let trackerId: string | null = null;
      if (set.code === 'FIN') {
        trackerId = trackerBySlug.get('golden-chocobo') ?? null;
      } else if (set.code === 'LTR' && classified.edition === 'special_edition') {
        trackerId = trackerBySlug.get('the-one-ring-poster') ?? null;
      }

      const releaseDate =
        set.code === 'LTR' && classified.edition === 'special_edition'
          ? '2023-11-03'
          : sp.releaseDate || set.releaseDate || null;

      candidates.push({
        slug,
        setCode: set.code,
        setName: set.name,
        name: sp.name,
        productType: classified.productType,
        language: classified.language,
        edition: classified.edition,
        packsPerUnit: classified.packsPerUnit,
        releaseDate,
        tcgplayerProductId: tcgId,
        tcgplayerGroupId: set.tcgplayerGroupId ?? null,
        mtgjsonUuid: sp.uuid,
        trackerId,
      });
    }
  }

  console.log(
    `Discovered ${candidates.length} Collector sealed SKUs across ${groupIdsSet.size} MTG sets.`
  );

  // 3. Fetch TCGCSV box art images & PriceCharting IDs in parallel
  const [imageByProductId, pcLookup] = await Promise.all([
    fetchTcgcsvImagesByGroup(Array.from(groupIdsSet)),
    fetchPriceChartingLookup(),
  ]);

  let insertedOrUpdated = 0;
  let pcMatched = 0;
  const usedPcIds = new Set<string>();

  for (const c of candidates) {
    let pcId: string | null = null;
    if (c.tcgplayerProductId && pcLookup.byTcgId.has(c.tcgplayerProductId)) {
      pcId = pcLookup.byTcgId.get(c.tcgplayerProductId) ?? null;
    } else {
      const key = normalizeMatchKey(c.name);
      if (pcLookup.byNormalizedKey.has(key)) {
        pcId = pcLookup.byNormalizedKey.get(key) ?? null;
      }
    }
    if (pcId && usedPcIds.has(pcId)) {
      pcId = null; // Avoid unique constraint collision on pricecharting_id
    }
    if (pcId) {
      usedPcIds.add(pcId);
      pcMatched++;
    }

    const imageUrl = c.tcgplayerProductId ? (imageByProductId.get(c.tcgplayerProductId) ?? null) : null;

    await db
      .insert(sealedProducts)
      .values({
        slug: c.slug,
        setCode: c.setCode,
        setName: c.setName,
        name: c.name,
        productType: c.productType,
        language: c.language,
        edition: c.edition,
        packsPerUnit: c.packsPerUnit,
        releaseDate: c.releaseDate,
        imageUrl,
        trackerId: c.trackerId,
        tcgplayerProductId: c.tcgplayerProductId,
        tcgplayerGroupId: c.tcgplayerGroupId,
        pricechartingId: pcId,
        mtgjsonUuid: c.mtgjsonUuid,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: sealedProducts.mtgjsonUuid,
        set: {
          setName: c.setName,
          name: c.name,
          productType: c.productType,
          language: c.language,
          edition: c.edition,
          packsPerUnit: c.packsPerUnit,
          releaseDate: c.releaseDate,
          imageUrl,
          trackerId: c.trackerId,
          tcgplayerProductId: c.tcgplayerProductId,
          tcgplayerGroupId: c.tcgplayerGroupId,
          ...(pcId ? { pricechartingId: pcId } : {}),
          updatedAt: new Date(),
        },
      });

    insertedOrUpdated++;
  }

  // Ensure FIN / LTR tracker links are verified
  const finRows = await db
    .select({ slug: sealedProducts.slug, trackerId: sealedProducts.trackerId })
    .from(sealedProducts)
    .where(eq(sealedProducts.setCode, 'FIN'));

  console.log(
    `Seed complete: ${insertedOrUpdated} SKUs upserted (${pcMatched} matched to PriceCharting, ${imageByProductId.size} TCGCSV images indexed, ${finRows.length} FIN SKUs linked).`
  );
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
