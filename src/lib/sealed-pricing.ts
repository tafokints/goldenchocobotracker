import type {
  SealedEdition,
  SealedLanguage,
  SealedProductType,
} from '@/db/schema';

export interface SealedClassification {
  productType: SealedProductType;
  language: SealedLanguage;
  edition: SealedEdition;
  packsPerUnit: number;
}

const EXCLUDED_NAME_PATTERN =
  /\b(sample|empty|art card|promotional|promo pack|theme booster|set booster|play booster|draft booster|jumpstart|bundle|gift bundle|commander deck|starter kit|prerelease|scene box|fat pack|display case empty|wrapper)\b/i;

export function slugifySealedProduct(input: string): string {
  return input
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

export function normalizeMatchKey(input: string): string {
  return input
    .toLowerCase()
    .replace(/^magic[:\s]+/i, '')
    .replace(/['’:,.-]/g, ' ')
    .replace(/\b(the gathering|mtg|display|boosters)\b/g, (m) =>
      m === 'display' ? 'box' : m === 'boosters' ? 'booster' : ''
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export function classifySealedProduct(input: {
  name: string;
  category?: string | null;
  subtype?: string | null;
  packCountHint?: number | null;
}): SealedClassification | null {
  const name = input.name.trim();
  if (!name) return null;

  const isCollectorSubtype = input.subtype?.toLowerCase() === 'collector';
  const hasCollectorInName = /\bcollector\b/i.test(name);
  if (!isCollectorSubtype && !hasCollectorInName) return null;
  if (EXCLUDED_NAME_PATTERN.test(name)) return null;

  // Determine language
  let language: SealedLanguage = 'en';
  if (/\b(japanese|jpn|jp)\b/i.test(name)) {
    language = 'ja';
  } else if (
    /\b(french|german|italian|spanish|korean|chinese|portuguese|russian|fr|de|it|es|ko|zh)\b/i.test(
      name
    )
  ) {
    language = 'other';
  }

  // Determine edition
  const edition: SealedEdition = /\b(special edition|holiday)\b/i.test(name)
    ? 'special_edition'
    : 'standard';

  // Determine productType & default packsPerUnit
  const cat = (input.category || '').toLowerCase();
  const hint =
    typeof input.packCountHint === 'number' && input.packCountHint > 0
      ? Math.round(input.packCountHint)
      : null;

  if (/\bomega\b/i.test(name)) {
    return {
      productType: 'omega_box',
      language,
      edition,
      packsPerUnit: hint ?? 1,
    };
  }

  if (cat === 'booster_case' || /\bcase\b/i.test(name)) {
    return {
      productType: 'collector_case',
      language,
      edition,
      packsPerUnit: hint ?? 72,
    };
  }

  if (cat === 'booster_box' || /\b(box|display)\b/i.test(name)) {
    return {
      productType: 'collector_box',
      language,
      edition,
      packsPerUnit: hint ?? 12,
    };
  }

  if (cat === 'booster_pack' || /\b(pack|booster)\b/i.test(name)) {
    return {
      productType: 'collector_pack',
      language,
      edition,
      packsPerUnit: hint ?? 1,
    };
  }

  return null;
}

/**
 * RFC-4180 compliant single-line CSV parser supporting quoted fields and escaped quotes.
 */
export function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

export function parsePriceToCents(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return Math.round(raw * 100);
  }
  const cleaned = raw.replace(/[$,\s]/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 100);
}

export interface ParsedPriceChartingRow {
  id: string;
  consoleName: string;
  productName: string;
  marketCents: number | null;
  salesVolume: number | null;
  tcgId: number | null;
  genre: string;
  releaseDate: string | null;
}

export function parsePriceChartingRow(
  headerIndex: Map<string, number>,
  values: string[]
): ParsedPriceChartingRow | null {
  const get = (col: string): string => {
    const idx = headerIndex.get(col);
    return idx !== undefined ? (values[idx] ?? '').trim() : '';
  };

  const id = get('id');
  const consoleName = get('console-name');
  const productName = get('product-name');
  if (!id || !productName) return null;

  // On PriceCharting sealed items, new-price is used for sealed box when loose-price is a single pack
  // (e.g., Omega Box), while most Collector Booster Boxes put sealed market price in loose-price.
  const newPriceCents = parsePriceToCents(get('new-price'));
  const loosePriceCents = parsePriceToCents(get('loose-price'));
  const marketCents = newPriceCents ?? loosePriceCents;

  const volRaw = get('sales-volume');
  const volNum = volRaw ? Number(volRaw) : NaN;
  const salesVolume = Number.isFinite(volNum) && volNum >= 0 ? Math.round(volNum) : null;

  const tcgRaw = get('tcg-id');
  const tcgNum = tcgRaw ? Number(tcgRaw) : NaN;
  const tcgId = Number.isInteger(tcgNum) && tcgNum > 0 ? tcgNum : null;

  const releaseDate = get('release-date') || null;
  const genre = get('genre');

  return {
    id,
    consoleName,
    productName,
    marketCents,
    salesVolume,
    tcgId,
    genre,
    releaseDate,
  };
}

export interface SnapshotPoint {
  snapshotDate: string; // YYYY-MM-DD
  marketCents: number;
}

export interface ComputedPriceMetrics {
  latestCents: number | null;
  change7dPct: number | null;
  change30dPct: number | null;
  change90dPct: number | null;
  allTimeHighCents: number | null;
  allTimeLowCents: number | null;
}

function findSnapshotOnOrBefore(
  sortedAsc: SnapshotPoint[],
  targetDateIso: string
): SnapshotPoint | null {
  let candidate: SnapshotPoint | null = null;
  for (const pt of sortedAsc) {
    if (pt.snapshotDate <= targetDateIso) {
      candidate = pt;
    } else {
      break;
    }
  }
  return candidate;
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const dt = new Date(`${isoDate}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function pctChange(current: number, baseline: number): number | null {
  if (baseline <= 0) return null;
  return Math.round(((current - baseline) / baseline) * 1000) / 10;
}

export function computePriceMetrics(snapshots: SnapshotPoint[]): ComputedPriceMetrics {
  const valid = snapshots
    .filter((s) => s.marketCents > 0 && /^\d{4}-\d{2}-\d{2}$/.test(s.snapshotDate))
    .sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate));

  if (valid.length === 0) {
    return {
      latestCents: null,
      change7dPct: null,
      change30dPct: null,
      change90dPct: null,
      allTimeHighCents: null,
      allTimeLowCents: null,
    };
  }

  const latest = valid[valid.length - 1];
  let ath = valid[0].marketCents;
  let atl = valid[0].marketCents;
  for (const pt of valid) {
    if (pt.marketCents > ath) ath = pt.marketCents;
    if (pt.marketCents < atl) atl = pt.marketCents;
  }

  const p7 = findSnapshotOnOrBefore(valid, shiftIsoDate(latest.snapshotDate, -7));
  const p30 = findSnapshotOnOrBefore(valid, shiftIsoDate(latest.snapshotDate, -30));
  const p90 = findSnapshotOnOrBefore(valid, shiftIsoDate(latest.snapshotDate, -90));

  return {
    latestCents: latest.marketCents,
    change7dPct: p7 ? pctChange(latest.marketCents, p7.marketCents) : null,
    change30dPct: p30 ? pctChange(latest.marketCents, p30.marketCents) : null,
    change90dPct: p90 ? pctChange(latest.marketCents, p90.marketCents) : null,
    allTimeHighCents: ath,
    allTimeLowCents: atl,
  };
}

export interface CollectorMathSummary {
  pricePerPackCents: number | null;
  tcgVsEbaySpreadCents: number | null;
  tcgVsEbaySpreadPct: number | null;
  boxVsPackSavingsPct: number | null;
  caseVsBoxSpreadPct: number | null;
}

export function computeCollectorMath(input: {
  primaryPriceCents: number | null;
  tcgMarketCents: number | null;
  ebayMarketCents: number | null;
  packsPerUnit: number;
  siblingPackPriceCents?: number | null;
  siblingBoxPriceCents?: number | null;
  productType: SealedProductType;
}): CollectorMathSummary {
  const pricePerPackCents =
    input.primaryPriceCents && input.packsPerUnit > 0
      ? Math.round(input.primaryPriceCents / input.packsPerUnit)
      : null;

  let tcgVsEbaySpreadCents: number | null = null;
  let tcgVsEbaySpreadPct: number | null = null;
  if (input.tcgMarketCents && input.ebayMarketCents && input.ebayMarketCents > 0) {
    tcgVsEbaySpreadCents = input.tcgMarketCents - input.ebayMarketCents;
    tcgVsEbaySpreadPct =
      Math.round((tcgVsEbaySpreadCents / input.ebayMarketCents) * 1000) / 10;
  }

  let boxVsPackSavingsPct: number | null = null;
  if (
    input.productType === 'collector_box' &&
    pricePerPackCents &&
    input.siblingPackPriceCents &&
    input.siblingPackPriceCents > 0
  ) {
    boxVsPackSavingsPct =
      Math.round(
        ((input.siblingPackPriceCents - pricePerPackCents) / input.siblingPackPriceCents) * 1000
      ) / 10;
  }

  let caseVsBoxSpreadPct: number | null = null;
  if (
    input.productType === 'collector_case' &&
    input.primaryPriceCents &&
    input.siblingBoxPriceCents &&
    input.siblingBoxPriceCents > 0
  ) {
    const boxesPerCase = Math.max(1, Math.round(input.packsPerUnit / 12));
    const sixBoxesCost = input.siblingBoxPriceCents * boxesPerCase;
    caseVsBoxSpreadPct =
      Math.round(((input.primaryPriceCents - sixBoxesCost) / sixBoxesCost) * 1000) / 10;
  }

  return {
    pricePerPackCents,
    tcgVsEbaySpreadCents,
    tcgVsEbaySpreadPct,
    boxVsPackSavingsPct,
    caseVsBoxSpreadPct,
  };
}

export const SEALED_PRODUCT_TYPE_LABELS: Record<SealedProductType, string> = {
  collector_box: 'Collector Box',
  collector_pack: 'Single Pack',
  collector_case: 'Sealed Case',
  omega_box: 'Omega Box',
};

export const SEALED_LANGUAGE_LABELS: Record<SealedLanguage, string> = {
  en: 'English',
  ja: 'Japanese',
  other: 'International',
};

export function formatCentsUsd(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return '—';
  const dollars = cents / 100;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: dollars >= 100 ? 0 : 2,
  }).format(dollars);
}

/**
 * Builds an Impact/TCGplayer affiliate deep link to a specific TCGplayer product page.
 */
export function buildTcgplayerAffiliateProductUrl(tcgplayerProductId: number): string {
  const target = `https://www.tcgplayer.com/product/${tcgplayerProductId}`;
  return `https://partner.tcgplayer.com/WyLbG3?u=${encodeURIComponent(target)}`;
}

/**
 * Builds an Amazon search link-out (no Amazon prices are ever stored or charted).
 */
export function buildAmazonSealedSearchUrl(productName: string): string {
  const tag = process.env.NEXT_PUBLIC_AMAZON_ASSOCIATE_TAG?.trim();
  const url = new URL('https://www.amazon.com/s');
  url.searchParams.set('k', `Magic The Gathering ${productName}`);
  if (tag) {
    url.searchParams.set('tag', tag);
  }
  return url.toString();
}
