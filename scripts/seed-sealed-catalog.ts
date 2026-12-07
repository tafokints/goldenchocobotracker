import { config } from 'dotenv';
config({ path: '.env.local' });
config();
import { eq, lt, notInArray } from 'drizzle-orm';
import {
  getDb,
  sealedProducts,
  trackers,
  type SealedEdition,
  type SealedProductType,
  type SealedTopHit,
} from '../src/db';
import {
  buildPriceChartingCandidateKeys,
  classifySealedProduct,
  COLLECTOR_ERA_MIN_RELEASE_DATE,
  isBoosterBoxType,
  isPlausiblePriceChartingComp,
  isSerializedCardName,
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

const COLLECTOR_EXCLUSIVE_HIT_PATTERN =
  /\b(surge foil|textured foil|neon ink|fracture foil|raised foil|galaxy foil|halo foil|gilded foil|confetti foil|mana foil|poster|scrolls of middle-earth|chocobo track foil)\b/i;

const LTR_HOLIDAY_EXCLUSIVE_HIT_PATTERN =
  /\b(borderless poster|poster|scrolls of middle-earth|silver foil| Hildebrandt)\b/i;

const CURATED_UB_SET_CODES = new Set([
  'FIN',
  'LTR',
  'PIP',
  'WHO',
  'ACR',
  'TLA',
  'SPM',
  'TMT',
  'TRK',
  'HOB',
  'MSH',
  'MDD',
  'NAU',
  'MAR',
]);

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
  FDN: 29988,
  TDM: 29988,
  EOE: 29988,
  ECL: 29988,
  SOS: 29988,
  FRA: 29988,
  DFT: 29988,
  INR: 29988,
  TLA: 45588,
  SPM: 45588,
  TMT: 45588,
  TRK: 45588,
  HOB: 45588,
  MSH: 45588,
  MDD: 45588,
  NAU: 45588,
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
  'LTR:standard': 'One Ring 1/1 (Pulled) + Sol Rings',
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
  FIN: 20970,
  TLA: 20970,
  SPM: 20970,
  TMT: 20970,
  TRK: 20970,
  HOB: 20970,
  MSH: 20970,
  MDD: 20970,
  NAU: 20970,
  MH3: 25000,
  CMM: 32000,
  MH2: 24000,
  LTR: 19500,
  BLB: 16200,
  DSK: 16200,
  FDN: 16200,
  TDM: 16470,
  EOE: 16470,
  DFT: 16470,
  ECL: 16470,
  SOS: 16470,
  FRA: 16470,
  INR: 19980,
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
  language: 'en' | 'ja' | 'other',
  productName: string,
  isUb: boolean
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
  if (productType === 'gift_bundle') {
    if (/\bchocobo bundle\b/i.test(productName)) return 10999;
    if (/\bcommander'?s bundle\b/i.test(productName)) return 10999;
    if (isUb || setCode === 'MH3' || setCode === 'CMM') return 8999;
    return 7999;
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

function isActualBoosterPackContent(itemName: string | undefined): boolean {
  if (!itemName) return false;
  return (
    /\b(booster|pack)\b/i.test(itemName) &&
    !/\b(topper|promo|sample|welcome|art card|land pack)\b/i.test(itemName)
  );
}

function extractBoxBoosterCount(sp: MtgjsonSealedProduct | undefined): number | null {
  const sealedContents = sp?.contents?.sealed;
  if (!sealedContents || sealedContents.length === 0) return null;
  const packEntry =
    sealedContents.find(
      (item) => item.count && item.count > 0 && isActualBoosterPackContent(item.name)
    ) ?? sealedContents.find((item) => item.count && item.count >= 4);
  return packEntry?.count && packEntry.count > 0 ? packEntry.count : null;
}

function bundleContainsCollectorBooster(sp: MtgjsonSealedProduct): boolean {
  if (/\bchocobo bundle\b/i.test(sp.name)) return false;
  const sealedContents = sp.contents?.sealed;
  if (!sealedContents || sealedContents.length === 0) return true;
  return sealedContents.some(
    (item) => item.count && item.count > 0 && /\bcollector\b/i.test(item.name ?? '')
  );
}

function inferPackCountHint(sp: MtgjsonSealedProduct, allInSet: MtgjsonSealedProduct[]): number | null {
  const sealedContents = sp.contents?.sealed;
  if (!sealedContents || sealedContents.length === 0) {
    if (sp.category === 'booster_case' && /\bmaster case\b/i.test(sp.name)) {
      const boxInSet = allInSet.find(
        (other) => other.category === 'booster_box' && other.subtype === 'collector'
      );
      return 24 * (extractBoxBoosterCount(boxInSet) ?? 12);
    }
    return null;
  }

  if (
    sp.category === 'bundle' ||
    /\b(gift|finish line|chocobo|nightmare|compleat|commander'?s|codex|arcanum|beam me up) bundle\b/i.test(
      sp.name
    )
  ) {
    const packSum = sealedContents.reduce((acc, item) => {
      if (item.count && item.count > 0 && isActualBoosterPackContent(item.name)) {
        return acc + item.count;
      }
      return acc;
    }, 0);
    if (packSum > 0) return packSum;
  }

  if (sp.category === 'booster_box') {
    return extractBoxBoosterCount(sp);
  }

  const first = sealedContents[0];
  if (!first?.count || first.count <= 0) return null;

  if (sp.category === 'booster_case') {
    const boxInSet = allInSet.find(
      (other) => other.category === 'booster_box' && other.subtype === 'collector'
    );
    const packsPerBox = extractBoxBoosterCount(boxInSet) ?? 12;
    const isMasterCase = /\bmaster case\b/i.test(sp.name);
    // Master Cases in MTGJSON often list `4x Inner Case` (`count: 4`, `name: '... Case'`) = 24 boxes
    if (isMasterCase && (/\bcase\b/i.test(first.name ?? '') || first.count <= 6)) {
      const innerCase = allInSet.find(
        (other) =>
          other.category === 'booster_case' &&
          other.uuid !== sp.uuid &&
          !/\bmaster case\b/i.test(other.name)
      );
      const boxesPerInner = innerCase?.contents?.sealed?.[0]?.count ?? 6;
      const totalBoxes = /\bcase\b/i.test(first.name ?? '')
        ? first.count * boxesPerInner
        : 24;
      return totalBoxes * packsPerBox;
    }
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

interface TcgcsvGroupProduct {
  productId: number;
  name: string;
  imageUrl: string | null;
}

function buildTop5WithNonSerializedFloor(
  sortedHits: Array<SealedTopHit & { _sortPrice: number }>
): SealedTopHit[] {
  const top5 = sortedHits.slice(0, 5);
  if (top5.length === 0) return [];
  // Ensure at least 1 non-serialized card appears in Top 5 when available so
  // `Top Non-Serialized Hit` never degrades to 'Serialized Only' (e.g., RVR).
  if (top5.length === 5 && top5.every((h) => h.isSerialized)) {
    const bestNonSerialized = sortedHits.find((h) => !h.isSerialized);
    if (bestNonSerialized) {
      top5[4] = bestNonSerialized;
    }
  }
  return top5.map(({ _sortPrice: _ignored, ...hit }) => hit);
}

async function fetchTcgcsvCatalogDataByGroup(
  groupMeta: Map<number, { setCode: string }>
): Promise<{
  imageByProductId: Map<number, string>;
  collectorTopHitsByKey: Map<string, SealedTopHit[]>;
  boosterTopHitsByGroupId: Map<number, SealedTopHit[]>;
  jpProductsByGroupId: Map<number, TcgcsvGroupProduct[]>;
}> {
  const imageByProductId = new Map<number, string>();
  const collectorTopHitsByKey = new Map<string, SealedTopHit[]>();
  const boosterTopHitsByGroupId = new Map<number, SealedTopHit[]>();
  const jpProductsByGroupId = new Map<number, TcgcsvGroupProduct[]>();
  const groupIds = Array.from(groupMeta.keys());
  const CONCURRENCY = 5;

  for (let i = 0; i < groupIds.length; i += CONCURRENCY) {
    const batch = groupIds.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async (groupId) => {
        try {
          const setCode = (groupMeta.get(groupId)?.setCode ?? '').toUpperCase();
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
          const jpItems: TcgcsvGroupProduct[] = [];
          for (const item of products) {
            if (item.productId && item.imageUrl) {
              imageByProductId.set(item.productId, item.imageUrl);
            }
            if (item.productId && item.name && /\b(japanese|jpn)\b/i.test(item.name)) {
              jpItems.push({
                productId: item.productId,
                name: item.name,
                imageUrl: item.imageUrl ?? null,
              });
            }
          }
          if (jpItems.length > 0) {
            jpProductsByGroupId.set(groupId, jpItems);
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

          const allHits: Array<SealedTopHit & { _sortPrice: number }> = [];
          for (const item of products) {
            if (!item.productId || !item.name) continue;
            if (SEALED_SINGLE_EXCLUDE_PATTERN.test(item.name)) continue;
            const priceInfo = bestPriceByProductId.get(item.productId);
            if (!priceInfo) continue;
            allHits.push({
              name: item.name,
              marketCents: Math.round(priceInfo.marketPrice * 100),
              imageUrl: item.imageUrl ?? null,
              tcgplayerProductId: item.productId,
              isSerialized: isSerializedCardName(item.name),
              treatment: priceInfo.subTypeName,
              _sortPrice: priceInfo.marketPrice,
            });
          }

          allHits.sort((a, b) => b._sortPrice - a._sortPrice);

          if (setCode === 'LTR') {
            // Isolate Holiday Special Edition Poster/Scroll hits from June 2023 Standard LTR
            const standardHits = allHits.filter(
              (h) => !LTR_HOLIDAY_EXCLUSIVE_HIT_PATTERN.test(h.name)
            );
            const specialHits = allHits;
            const stdTop5 = buildTop5WithNonSerializedFloor(standardHits);
            const seTop5 = buildTop5WithNonSerializedFloor(specialHits);
            if (stdTop5.length > 0) collectorTopHitsByKey.set(`${groupId}:standard`, stdTop5);
            if (seTop5.length > 0) collectorTopHitsByKey.set(`${groupId}:special_edition`, seTop5);
          } else {
            const top5 = buildTop5WithNonSerializedFloor(allHits);
            if (top5.length > 0) {
              collectorTopHitsByKey.set(`${groupId}:standard`, top5);
              collectorTopHitsByKey.set(`${groupId}:special_edition`, top5);
            }
          }

          const boosterPullable = allHits.filter(
            (h) =>
              !h.isSerialized &&
              !COLLECTOR_EXCLUSIVE_HIT_PATTERN.test(h.name) &&
              !COLLECTOR_EXCLUSIVE_HIT_PATTERN.test(h.treatment ?? '')
          );
          const boosterTop5 = boosterPullable
            .slice(0, 5)
            .map(({ _sortPrice: _ignored, ...hit }) => hit);
          if (boosterTop5.length > 0) {
            boosterTopHitsByGroupId.set(groupId, boosterTop5);
          }
        } catch {
          // Non-fatal: box art image and top hits will just be omitted for this group
        }
      })
    );
  }
  return {
    imageByProductId,
    collectorTopHitsByKey,
    boosterTopHitsByGroupId,
    jpProductsByGroupId,
  };
}

interface PriceChartingSeedEntry {
  id: string;
  productName: string;
  marketCents: number | null;
  isJapanese: boolean;
}

function isPreferredNormKeyCandidate(
  next: PriceChartingSeedEntry,
  existing: PriceChartingSeedEntry | undefined
): boolean {
  if (!existing) return true;
  const nextClean = !/\b(case|minimal|sample|empty)\b/i.test(next.productName);
  const existingClean = !/\b(case|minimal|sample|empty)\b/i.test(existing.productName);
  if (nextClean && !existingClean) return true;
  if (!nextClean && existingClean) return false;
  return Boolean(next.marketCents && !existing.marketCents);
}

async function fetchPriceChartingLookup(): Promise<{
  byTcgId: Map<number, PriceChartingSeedEntry>;
  byNormalizedKey: Map<string, PriceChartingSeedEntry>;
}> {
  const byTcgId = new Map<number, PriceChartingSeedEntry>();
  const byNormalizedKey = new Map<string, PriceChartingSeedEntry>();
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

    const isJapanese = /\b(japanese|jpn|jp)\b/i.test(`${row.consoleName} ${row.productName}`);
    const entry: PriceChartingSeedEntry = {
      id: row.id,
      productName: row.productName,
      marketCents: row.marketCents,
      isJapanese,
    };
    if (row.tcgId) {
      byTcgId.set(row.tcgId, entry);
    }
    const combinedKey = normalizeMatchKey(`${row.consoleName} ${row.productName}`);
    if (
      combinedKey &&
      isPreferredNormKeyCandidate(entry, byNormalizedKey.get(combinedKey))
    ) {
      byNormalizedKey.set(combinedKey, entry);
    }
  }

  console.log(
    `Loaded PriceCharting Collector lookup: ${byTcgId.size} by tcg-id, ${byNormalizedKey.size} by normalized name.`
  );
  return { byTcgId, byNormalizedKey };
}

async function main() {
  const db = getDb();

  // 1. Load existing trackers + existing sealed_products rows to prevent unique constraint collisions
  const [existingTrackers, existingProducts] = await Promise.all([
    db.select().from(trackers),
    db
      .select({
        slug: sealedProducts.slug,
        tcgplayerProductId: sealedProducts.tcgplayerProductId,
        pricechartingId: sealedProducts.pricechartingId,
        mtgjsonUuid: sealedProducts.mtgjsonUuid,
      })
      .from(sealedProducts),
  ]);
  const trackerBySlug = new Map(existingTrackers.map((t) => [t.slug, t.id]));
  const existingUuidBySlug = new Map(existingProducts.map((r) => [r.slug, r.mtgjsonUuid]));
  const existingUuidByTcgId = new Map(
    existingProducts
      .filter((r): r is typeof r & { tcgplayerProductId: number } => r.tcgplayerProductId !== null)
      .map((r) => [r.tcgplayerProductId, r.mtgjsonUuid])
  );
  const existingUuidByPcId = new Map(
    existingProducts
      .filter((r): r is typeof r & { pricechartingId: string } => r.pricechartingId !== null)
      .map((r) => [r.pricechartingId, r.mtgjsonUuid])
  );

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
    hasCollectorPackSlot: boolean;
  }

  const candidates: CandidateProduct[] = [];
  const usedSlugs = new Set<string>();
  const usedTcgProductIds = new Set<number>();
  const groupMeta = new Map<number, { setCode: string; setName: string; releaseDate: string | null; isUb: boolean }>();

  for (const set of sets) {
    if (!set.sealedProduct || set.sealedProduct.length === 0) continue;
    const setCodeUpper = set.code.toUpperCase();
    const isSetUb = set.isUniversesBeyond === true || CURATED_UB_SET_CODES.has(setCodeUpper);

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
      if (!tcgId || usedTcgProductIds.has(tcgId)) continue;
      const ownerForTcg = existingUuidByTcgId.get(tcgId);
      if (ownerForTcg && ownerForTcg !== sp.uuid) continue;
      usedTcgProductIds.add(tcgId);

      if (set.tcgplayerGroupId) {
        groupMeta.set(set.tcgplayerGroupId, {
          setCode: set.code,
          setName: set.name,
          releaseDate: set.releaseDate ?? null,
          isUb: isSetUb,
        });
      }

      let slug = slugifySealedProduct(sp.name);
      if (
        usedSlugs.has(slug) ||
        (existingUuidBySlug.has(slug) && existingUuidBySlug.get(slug) !== sp.uuid)
      ) {
        slug = `${slug}-${set.code.toLowerCase()}`;
      }
      if (
        usedSlugs.has(slug) ||
        (existingUuidBySlug.has(slug) && existingUuidBySlug.get(slug) !== sp.uuid)
      ) {
        slug = `${slug}-${tcgId}`;
      }
      usedSlugs.add(slug);

      const hasCollectorPackSlot =
        classified.productType === 'gift_bundle'
          ? bundleContainsCollectorBooster(sp)
          : !isBoosterBoxType(classified.productType);

      // Link matching serialized trackers ONLY to SKUs containing Collector Boosters
      let trackerId: string | null = null;
      if (
        setCodeUpper === 'FIN' &&
        classified.language === 'en' &&
        hasCollectorPackSlot
      ) {
        trackerId = trackerBySlug.get('golden-chocobo') ?? null;
      } else if (
        setCodeUpper === 'LTR' &&
        classified.edition === 'special_edition' &&
        hasCollectorPackSlot
      ) {
        trackerId = trackerBySlug.get('the-one-ring-poster') ?? null;
      } else if (
        setCodeUpper === 'INR' &&
        classified.language === 'en' &&
        hasCollectorPackSlot
      ) {
        trackerId = trackerBySlug.get('edgar-markov') ?? null;
      }

      const releaseDate =
        setCodeUpper === 'LTR' && classified.edition === 'special_edition'
          ? '2023-11-03'
          : setCodeUpper === 'LTR' &&
              classified.edition === 'standard' &&
              sp.releaseDate === '2023-02-22'
            ? '2023-06-23'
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
          setCodeUpper,
          classified.edition,
          classified.productType,
          classified.language,
          sp.name,
          isSetUb
        ),
        isUniversesBeyond: isSetUb,
        tcgplayerProductId: tcgId,
        tcgplayerGroupId: set.tcgplayerGroupId ?? null,
        mtgjsonUuid: sp.uuid,
        trackerId,
        hasCollectorPackSlot,
      });
    }
  }

  console.log(
    `Discovered ${candidates.length} MTGJSON sealed SKUs across ${groupMeta.size} MTG sets.`
  );

  // 3. Fetch TCGCSV box art images + edition-scoped top hits + JP Collector SKUs, PriceCharting IDs, and Scryfall serialized sets in parallel
  const [tcgcsvData, pcLookup, serializedSetCodes] = await Promise.all([
    fetchTcgcsvCatalogDataByGroup(groupMeta),
    fetchPriceChartingLookup(),
    fetchScryfallSerializedSets(),
  ]);
  const {
    imageByProductId,
    collectorTopHitsByKey,
    boosterTopHitsByGroupId,
    jpProductsByGroupId,
  } = tcgcsvData;

  // 3b. Append Japanese Collector Boxes/Cases/Packs discovered via TCGCSV group products
  let jpAddedCount = 0;
  for (const [groupId, jpProducts] of jpProductsByGroupId.entries()) {
    const meta = groupMeta.get(groupId);
    if (!meta) continue;
    const enCollectorBox = candidates.find(
      (c) =>
        c.setCode === meta.setCode &&
        c.productType === 'collector_box' &&
        c.language === 'en'
    );
    for (const jp of jpProducts) {
      if (usedTcgProductIds.has(jp.productId)) continue;
      const jpUuid = `tcgcsv-jp-${jp.productId}`;
      const ownerForJpTcg = existingUuidByTcgId.get(jp.productId);
      if (ownerForJpTcg && ownerForJpTcg !== jpUuid) continue;
      const classified = classifySealedProduct({
        name: jp.name,
        releaseDate: meta.releaseDate,
      });
      if (!classified || classified.language !== 'ja') continue;

      usedTcgProductIds.add(jp.productId);
      const packsPerUnit =
        classified.productType === 'collector_box'
          ? (enCollectorBox?.packsPerUnit ?? classified.packsPerUnit)
          : classified.productType === 'collector_case' && enCollectorBox
            ? Math.round((classified.packsPerUnit / 12) * enCollectorBox.packsPerUnit)
            : classified.packsPerUnit;

      let slug = slugifySealedProduct(jp.name);
      if (
        usedSlugs.has(slug) ||
        (existingUuidBySlug.has(slug) && existingUuidBySlug.get(slug) !== jpUuid)
      ) {
        slug = `${slug}-${meta.setCode.toLowerCase()}`;
      }
      if (
        usedSlugs.has(slug) ||
        (existingUuidBySlug.has(slug) && existingUuidBySlug.get(slug) !== jpUuid)
      ) {
        slug = `${slug}-${jp.productId}`;
      }
      usedSlugs.add(slug);

      candidates.push({
        slug,
        setCode: meta.setCode,
        setName: meta.setName,
        name: jp.name,
        productType: classified.productType,
        language: 'ja',
        edition: classified.edition,
        packsPerUnit,
        releaseDate:
          meta.setCode.toUpperCase() === 'LTR' && classified.edition === 'special_edition'
            ? '2023-11-03'
            : meta.releaseDate,
        msrpCents: null,
        isUniversesBeyond: meta.isUb,
        tcgplayerProductId: jp.productId,
        tcgplayerGroupId: groupId,
        mtgjsonUuid: jpUuid,
        trackerId: null,
        hasCollectorPackSlot: !isBoosterBoxType(classified.productType),
      });
      jpAddedCount++;
    }
  }
  if (jpAddedCount > 0) {
    console.log(`Discovered ${jpAddedCount} additional Japanese Collector SKUs via TCGCSV.`);
  }

  let insertedOrUpdated = 0;
  let pcMatched = 0;
  const usedPcIds = new Set<string>();

  // Clear any previously mis-linked non-English PriceCharting IDs before upserting so English SKUs can claim them
  await db
    .update(sealedProducts)
    .set({ pricechartingId: null, latestEbayMarketCents: null, latestSalesVolume: null })
    .where(eq(sealedProducts.language, 'ja'));
  existingUuidByPcId.clear();
  const refreshedPcOwners = await db
    .select({
      pricechartingId: sealedProducts.pricechartingId,
      mtgjsonUuid: sealedProducts.mtgjsonUuid,
    })
    .from(sealedProducts);
  for (const r of refreshedPcOwners) {
    if (r.pricechartingId) existingUuidByPcId.set(r.pricechartingId, r.mtgjsonUuid);
  }

  for (const c of candidates) {
    const wantsJa = c.language === 'ja';
    let pcId: string | null = null;
    if (c.tcgplayerProductId && pcLookup.byTcgId.has(c.tcgplayerProductId)) {
      const hit = pcLookup.byTcgId.get(c.tcgplayerProductId);
      if (hit && hit.isJapanese === wantsJa) {
        pcId = hit.id;
      }
    }
    if (!pcId && (c.language === 'en' || c.language === 'ja')) {
      const candidateKeys = buildPriceChartingCandidateKeys(c);
      for (const key of candidateKeys) {
        const hit = pcLookup.byNormalizedKey.get(key);
        if (
          hit &&
          hit.isJapanese === wantsJa &&
          isPlausiblePriceChartingComp({
            pcProductName: hit.productName,
            pcMarketCents: hit.marketCents,
            productType: c.productType,
            edition: c.edition,
          })
        ) {
          pcId = hit.id;
          break;
        }
      }
    }
    if (
      pcId &&
      (usedPcIds.has(pcId) ||
        (existingUuidByPcId.has(pcId) && existingUuidByPcId.get(pcId) !== c.mtgjsonUuid))
    ) {
      pcId = null; // Avoid unique constraint collision on pricecharting_id
    }
    if (pcId) {
      usedPcIds.add(pcId);
      pcMatched++;
    }

    const setCodeUpper = c.setCode.toUpperCase();
    const imageUrl = c.tcgplayerProductId ? (imageByProductId.get(c.tcgplayerProductId) ?? null) : null;
    // Play/Set/Draft boxes and 0-Collector-pack bundles (Chocobo Bundle) have 0% serialized odds;
    // serialized headliners in modern sets (FIN, INR, DFT, TDM, etc.) are English-pack-exclusive.
    const isSerializedEligibleSku = c.hasCollectorPackSlot && c.language === 'en';
    const hasSerializedCards = isSerializedEligibleSku && serializedSetCodes.has(setCodeUpper);
    const serializedNote = hasSerializedCards
      ? getCuratedSerializedNote(setCodeUpper, c.edition)
      : null;

    const topHitsJson =
      c.tcgplayerGroupId && c.language === 'en'
        ? !c.hasCollectorPackSlot
          ? (boosterTopHitsByGroupId.get(c.tcgplayerGroupId) ?? [])
          : (collectorTopHitsByKey.get(`${c.tcgplayerGroupId}:${c.edition}`) ?? [])
        : [];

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
          topHitsJson,
          imageUrl,
          trackerId: c.trackerId,
          tcgplayerProductId: c.tcgplayerProductId,
          tcgplayerGroupId: c.tcgplayerGroupId,
          ...((pcLookup.byTcgId.size > 0 || c.language !== 'en') ? { pricechartingId: pcId } : {}),
          isActive: true,
          updatedAt: new Date(),
        },
      });

    insertedOrUpdated++;
  }

  // Deactivate any legacy pre-Oct-2019 rows AND any previously misclassified rows (e.g. 2-card promo packs)
  const activeUuids = candidates.map((c) => c.mtgjsonUuid);
  if (activeUuids.length > 0) {
    await db
      .update(sealedProducts)
      .set({ isActive: false, updatedAt: new Date() })
      .where(notInArray(sealedProducts.mtgjsonUuid, activeUuids));
  }
  await db
    .update(sealedProducts)
    .set({ isActive: false, updatedAt: new Date() })
    .where(lt(sealedProducts.releaseDate, COLLECTOR_ERA_MIN_RELEASE_DATE));

  // Ensure FIN / LTR tracker links are verified
  const finRows = await db
    .select({ slug: sealedProducts.slug, trackerId: sealedProducts.trackerId })
    .from(sealedProducts)
    .where(eq(sealedProducts.setCode, 'FIN'));

  console.log(
    `Seed complete: ${insertedOrUpdated} SKUs upserted (${pcMatched} matched to PriceCharting, ${imageByProductId.size} TCGCSV images, ${collectorTopHitsByKey.size} collector top-hit lists, ${finRows.length} FIN SKUs).`
  );
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
