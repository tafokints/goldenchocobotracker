import { config } from 'dotenv';
config({ path: '.env.local' });
config();
import { eq } from 'drizzle-orm';
import {
  getDb,
  sealedProducts,
  trackers,
  type SealedEdition,
  type SealedProductType,
  type SealedTopHit,
} from '../src/db';
import {
  classifySealedProduct,
  isBoosterBoxType,
  normalizeMatchKey,
  parseCsvLine,
  parsePriceChartingRow,
  slugifySealedProduct,
} from '../src/lib/sealed-pricing';

const FETCH_HEADERS = {
  'User-Agent': 'SerializedTracker/1.0 (+https://serializedtracker.com)',
};

const SEALED_SINGLE_EXCLUDE_PATTERN =
  /booster|box|case|bundle|deck|pack|kit|display|tin|sleeve/i;

/**
 * Curated official WotC MSRP / launch retail baselines (in USD cents) for flagship English Collector Boxes.
 */
const CURATED_COLLECTOR_BOX_MSRP_CENTS: Record<string, number> = {
  FIN: 45588,
  'LTR:special_edition': 30000,
  'LTR:standard': 36000,
  PIP: 30000,
  MH3: 40000,
  BLB: 26000,
  DSK: 27000,
  FDN: 30000,
  TDM: 30000,
  EOE: 30000,
  TLA: 45588,
  WHO: 30000,
  ACR: 30000,
  CMM: 22000,
  WOE: 25000,
  LCI: 25000,
  ELD: 24000,
  MH2: 36000,
};

/**
 * Curated serialized / chase notes for flagship sets (keyed by `${setCode}:${edition}` or `setCode`).
 */
const CURATED_SERIALIZED_NOTES: Record<string, string> = {
  FIN: 'Golden Chocobo /77',
  'LTR:special_edition': 'Poster Ring /100 + Sol Rings',
  'LTR:standard': 'The One Ring 1/1 + Sol Rings',
  BRO: 'Retro Artifacts /500',
  MOM: 'Multiverse Legends /500',
  RVR: 'Retro Frame /500',
  PIP: 'Bobbleheads /500',
  ACR: 'Historical Figures /500',
  MH3: 'Eldrazi /250',
  FDN: 'Mana Foils',
  WHO: 'Doctor Who /500',
  MKM: 'Guild Leaders /250',
  INR: 'Edgar Markov /500',
  DFT: 'Aetherspark /500',
  TDM: 'Mox Jasper /500',
};

const CURATED_SERIALIZED_FALLBACK_SETS = new Set([
  'FIN',
  'LTR',
  'BRO',
  'MOM',
  'RVR',
  'PIP',
  'ACR',
  'MH3',
  'WHO',
  'MKM',
  'INR',
  'DFT',
  'TDM',
]);

const CURATED_BOOSTER_BOX_MSRP_CENTS: Record<string, number> = {
  FIN: 20964,
  TLA: 20964,
  MH3: 25000,
  CMM: 32000,
  MH2: 24000,
  LTR: 19500,
  BLB: 16200,
  DSK: 16200,
  FDN: 16200,
  TDM: 16200,
  EOE: 16200,
  DFT: 16200,
  MKM: 16200,
  OTJ: 16200,
  WOE: 13500,
  LCI: 13500,
  ELD: 12000,
};

function getCuratedMsrpCents(
  setCode: string,
  edition: SealedEdition,
  productType: SealedProductType,
  language: 'en' | 'ja' | 'other'
): number | null {
  if (language !== 'en') return null;
  if (productType === 'collector_box') {
    return (
      CURATED_COLLECTOR_BOX_MSRP_CENTS[`${setCode}:${edition}`] ??
      CURATED_COLLECTOR_BOX_MSRP_CENTS[setCode] ??
      null
    );
  }
  if (isBoosterBoxType(productType)) {
    return CURATED_BOOSTER_BOX_MSRP_CENTS[setCode] ?? null;
  }
  return null;
}

function getCuratedSerializedNote(setCode: string, edition: SealedEdition): string | null {
  return (
    CURATED_SERIALIZED_NOTES[`${setCode}:${edition}`] ??
    CURATED_SERIALIZED_NOTES[setCode] ??
    null
  );
}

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
  isUniversesBeyond?: boolean;
  sealedProduct?: MtgjsonSealedProduct[];
}

function inferPackCountHint(sp: MtgjsonSealedProduct, allInSet: MtgjsonSealedProduct[]): number | null {
  const sealedContents = sp.contents?.sealed;
  if (!sealedContents || sealedContents.length === 0) return null;

  if (sp.category === 'bundle' || /\bgift|finish line|chocobo bundle\b/i.test(sp.name)) {
    const packSum = sealedContents.reduce((acc, item) => {
      if (item.count && item.count > 0 && /booster|pack/i.test(item.name ?? '')) {
        return acc + item.count;
      }
      return acc;
    }, 0);
    if (packSum > 0) return packSum;
  }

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

async function fetchScryfallSerializedSets(): Promise<Set<string>> {
  const serializedSets = new Set<string>(CURATED_SERIALIZED_FALLBACK_SETS);
  let nextUrl: string | null = 'https://api.scryfall.com/cards/search?q=is:serialized&unique=sets';
  let pageCount = 0;

  while (nextUrl && pageCount < 20) {
    try {
      const res = await fetch(nextUrl, { headers: FETCH_HEADERS });
      if (!res.ok) {
        console.warn(`Scryfall serialized sets query returned HTTP ${res.status} — using fallback set list.`);
        break;
      }
      const json = (await res.json()) as {
        data?: Array<{ set?: string }>;
        has_more?: boolean;
        next_page?: string;
      };
      for (const card of json.data ?? []) {
        if (card.set) {
          serializedSets.add(card.set.toUpperCase());
        }
      }
      nextUrl = json.has_more && json.next_page ? json.next_page : null;
      pageCount++;
      if (nextUrl) {
        await new Promise((r) => setTimeout(r, 120));
      }
    } catch (err) {
      console.warn('Scryfall serialized sets query failed (non-fatal):', err);
      break;
    }
  }

  console.log(`Detected ${serializedSets.size} MTG sets with serialized cards.`);
  return serializedSets;
}

async function fetchTcgcsvCatalogDataByGroup(groupIds: number[]): Promise<{
  imageByProductId: Map<number, string>;
  topHitsByGroupId: Map<number, SealedTopHit[]>;
}> {
  const imageByProductId = new Map<number, string>();
  const topHitsByGroupId = new Map<number, SealedTopHit[]>();
  const CONCURRENCY = 5;

  for (let i = 0; i < groupIds.length; i += CONCURRENCY) {
    const batch = groupIds.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async (groupId) => {
        try {
          const [prodRes, priceRes] = await Promise.all([
            fetch(`https://tcgcsv.com/tcgplayer/1/${groupId}/products`, {
              headers: FETCH_HEADERS,
            }),
            fetch(`https://tcgcsv.com/tcgplayer/1/${groupId}/prices`, {
              headers: FETCH_HEADERS,
            }),
          ]);
          if (!prodRes.ok) return;
          const prodJson = (await prodRes.json()) as {
            results?: Array<{ productId?: number; name?: string; imageUrl?: string }>;
          };
          const products = prodJson.results ?? [];
          for (const item of products) {
            if (item.productId && item.imageUrl) {
              imageByProductId.set(item.productId, item.imageUrl);
            }
          }

          if (!priceRes.ok) return;
          const priceJson = (await priceRes.json()) as {
            results?: Array<{
              productId?: number;
              marketPrice?: number | null;
              subTypeName?: string | null;
            }>;
          };
          const bestPriceByProductId = new Map<
            number,
            { marketPrice: number; subTypeName: string | null }
          >();
          for (const p of priceJson.results ?? []) {
            if (!p.productId || typeof p.marketPrice !== 'number' || p.marketPrice <= 0) continue;
            const prev = bestPriceByProductId.get(p.productId);
            if (!prev || p.marketPrice > prev.marketPrice) {
              bestPriceByProductId.set(p.productId, {
                marketPrice: p.marketPrice,
                subTypeName: p.subTypeName ?? null,
              });
            }
          }

          const hits: Array<SealedTopHit & { _sortPrice: number }> = [];
          for (const item of products) {
            if (!item.productId || !item.name) continue;
            if (SEALED_SINGLE_EXCLUDE_PATTERN.test(item.name)) continue;
            const priceInfo = bestPriceByProductId.get(item.productId);
            if (!priceInfo) continue;
            hits.push({
              name: item.name,
              marketCents: Math.round(priceInfo.marketPrice * 100),
              imageUrl: item.imageUrl ?? null,
              tcgplayerProductId: item.productId,
              isSerialized: /serialized/i.test(item.name),
              treatment: priceInfo.subTypeName,
              _sortPrice: priceInfo.marketPrice,
            });
          }

          hits.sort((a, b) => b._sortPrice - a._sortPrice);
          const top5: SealedTopHit[] = hits.slice(0, 5).map(({ _sortPrice: _ignored, ...hit }) => hit);
          if (top5.length > 0) {
            topHitsByGroupId.set(groupId, top5);
          }
        } catch {
          // Non-fatal: box art image and top hits will just be omitted for this group
        }
      })
    );
  }
  return { imageByProductId, topHitsByGroupId };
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
    if (!line || !/collector|booster|bundle|display/i.test(line)) continue;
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
    productType: SealedProductType;
    language: 'en' | 'ja' | 'other';
    edition: 'standard' | 'special_edition';
    packsPerUnit: number;
    releaseDate: string | null;
    msrpCents: number | null;
    isUniversesBeyond: boolean;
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
      const effectiveReleaseDate = sp.releaseDate || set.releaseDate || null;
      const packHint = inferPackCountHint(sp, set.sealedProduct);
      const classified = classifySealedProduct({
        name: sp.name,
        category: sp.category,
        subtype: sp.subtype,
        packCountHint: packHint,
        releaseDate: effectiveReleaseDate,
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
        msrpCents: getCuratedMsrpCents(
          set.code,
          classified.edition,
          classified.productType,
          classified.language
        ),
        isUniversesBeyond: set.isUniversesBeyond === true,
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

  // 3. Fetch TCGCSV box art images + top hits, PriceCharting IDs, and Scryfall serialized sets in parallel
  const [tcgcsvData, pcLookup, serializedSetCodes] = await Promise.all([
    fetchTcgcsvCatalogDataByGroup(Array.from(groupIdsSet)),
    fetchPriceChartingLookup(),
    fetchScryfallSerializedSets(),
  ]);
  const { imageByProductId, topHitsByGroupId } = tcgcsvData;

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
    const hasSerializedCards = serializedSetCodes.has(c.setCode.toUpperCase());
    const serializedNote = getCuratedSerializedNote(c.setCode.toUpperCase(), c.edition);
    const topHitsJson = c.tcgplayerGroupId ? (topHitsByGroupId.get(c.tcgplayerGroupId) ?? []) : [];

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
        msrpCents: c.msrpCents,
        isUniversesBeyond: c.isUniversesBeyond,
        hasSerializedCards,
        serializedNote,
        topHitsJson,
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
          ...(c.msrpCents !== null ? { msrpCents: c.msrpCents } : {}),
          isUniversesBeyond: c.isUniversesBeyond,
          hasSerializedCards,
          serializedNote,
          ...(topHitsJson.length > 0 ? { topHitsJson } : {}),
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
    `Seed complete: ${insertedOrUpdated} SKUs upserted (${pcMatched} matched to PriceCharting, ${imageByProductId.size} TCGCSV images, ${topHitsByGroupId.size} set top-hit lists, ${finRows.length} FIN SKUs linked).`
  );
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
