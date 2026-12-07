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

const EXCLUDED_COLLECTOR_NAME_PATTERN =
  /\b(sample|empty|art card|promotional|promo pack|theme booster|set booster|play booster|draft booster|jumpstart|bundle|gift bundle|commander deck|commander decks|starter kit|prerelease|scene box|fat pack|display case empty|wrapper)\b/i;

const EXCLUDED_BOOSTER_BOX_NAME_PATTERN =
  /\b(sample|empty|art card|promotional|promo pack|theme booster|jumpstart|bundle|gift bundle|commander deck|commander decks|starter kit|prerelease|scene box|fat pack|display case empty|wrapper|case|minimal packaging|hanger|sleeved|omega|beyond booster|epilogue booster|value booster|welcome booster|box topper|clue edition)\b/i;

export const COLLECTOR_ERA_MIN_RELEASE_DATE = '2019-10-01';

export function isBoosterBoxType(
  type: SealedProductType
): type is 'play_box' | 'set_box' | 'draft_box' {
  return type === 'play_box' || type === 'set_box' || type === 'draft_box';
}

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
    .replace(/&/g, ' and ')
    .replace(/^magic[:\s]+/i, '')
    .replace(/^the\s+/i, '')
    .replace(/['’:,.\-()[\]/]+/g, ' ')
    .replace(/\b(the gathering|mtg|display|boosters)\b/g, (m) =>
      m === 'display' ? 'box' : m === 'boosters' ? 'booster' : ''
    )
    .replace(/\s+/g, ' ')
    .replace(/^the\s+/i, '')
    .trim();
}

/**
 * Generates ordered PriceCharting normalized lookup keys for a sealed SKU so systematic
 * PriceCharting naming differences (dropped leading "The", trailing "[Special Edition]",
 * or Draft Booster Boxes titled simply "Booster Box") resolve cleanly.
 */
export function buildPriceChartingCandidateKeys(product: {
  name: string;
  setName: string;
  productType: SealedProductType;
  edition: SealedEdition;
}): string[] {
  const keys: string[] = [];
  const pushKey = (raw: string) => {
    const norm = normalizeMatchKey(raw);
    if (norm && !keys.includes(norm)) keys.push(norm);
  };

  pushKey(product.name);

  // PriceCharting formats Holiday/SE boxes as `{Set} Collector Booster Box [Special Edition]`
  if (product.edition === 'special_edition') {
    const withoutInlineSe = product.name.replace(/\b(special edition|holiday)\b/gi, ' ');
    pushKey(`${withoutInlineSe} special edition`);
    if (product.productType === 'collector_box') {
      pushKey(`${product.setName} collector booster box special edition`);
    } else if (product.productType === 'collector_pack') {
      pushKey(`${product.setName} collector booster pack special edition`);
    }
  }

  // Canonical `{SetName} {Type}` fallback when MTGJSON includes subtitle prefixes
  if (
    product.edition === 'standard' &&
    !/\b(minimal packaging|hanger|sleeved|omega|case|master case)\b/i.test(product.name)
  ) {
    if (product.productType === 'collector_box') {
      pushKey(`${product.setName} collector booster box`);
    } else if (product.productType === 'play_box') {
      pushKey(`${product.setName} play booster box`);
    } else if (product.productType === 'set_box') {
      pushKey(`${product.setName} set booster box`);
    } else if (product.productType === 'draft_box') {
      pushKey(`${product.setName} draft booster box`);
      // PriceCharting frequently titles 2019-2023 Draft Booster Boxes simply `Booster Box`
      pushKey(`${product.setName} booster box`);
    } else if (product.productType === 'collector_pack') {
      pushKey(`${product.setName} collector booster pack`);
    }
  }

  return keys;
}

/**
 * Guards fallback PriceCharting name matches against cross-SKU contamination (e.g., preventing
 * a loose booster pack, prerelease kit, or 6-box case from binding to a standard display box).
 */
export function isPlausiblePriceChartingComp(input: {
  pcProductName: string;
  pcMarketCents: number | null;
  tcgMarketCents?: number | null;
  productType: SealedProductType;
  edition?: SealedEdition;
}): boolean {
  const lower = input.pcProductName.toLowerCase();
  const wantsSpecial = input.edition === 'special_edition';
  const rowHasSpecial = /\b(special edition|holiday)\b/i.test(lower);
  if (wantsSpecial !== rowHasSpecial) return false;

  if (input.productType !== 'collector_case' && /\bcase\b/i.test(lower)) return false;
  if (input.productType !== 'omega_box' && /\bomega\b/i.test(lower)) return false;
  if (
    (input.productType === 'collector_box' || isBoosterBoxType(input.productType)) &&
    /\b(pack|bundle|prerelease|deck|starter|jumpstart|theme|sample|empty)\b/i.test(lower)
  ) {
    return false;
  }
  if (input.productType === 'draft_box' && /\b(collector|set|play)\b/i.test(lower)) {
    return false;
  }

  if (
    input.pcMarketCents &&
    input.pcMarketCents > 0 &&
    input.tcgMarketCents &&
    input.tcgMarketCents > 0
  ) {
    const ratio = input.pcMarketCents / input.tcgMarketCents;
    if (ratio < 0.45 || ratio > 2.15) return false;
  }

  return true;
}

export function classifySealedProduct(input: {
  name: string;
  category?: string | null;
  subtype?: string | null;
  packCountHint?: number | null;
  releaseDate?: string | null;
}): SealedClassification | null {
  const name = input.name.trim();
  if (!name) return null;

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

  const cat = (input.category || '').toLowerCase();
  const sub = (input.subtype || '').toLowerCase();
  const hint =
    typeof input.packCountHint === 'number' && input.packCountHint > 0
      ? Math.round(input.packCountHint)
      : null;

  const isPreCollectorEra =
    typeof input.releaseDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(input.releaseDate) &&
    input.releaseDate < COLLECTOR_ERA_MIN_RELEASE_DATE;

  // 1. Gift / Finish Line / Collector-pack Bundles (English, 2019-10-01+)
  const isNamedPremiumBundle =
    /\b(gift bundle|gift edition bundle|finish line bundle|chocobo bundle|nightmare bundle|compleat bundle|commander'?s bundle|codex bundle)\b/i.test(
      name
    );
  const isMtgjsonPremiumBundle =
    cat === 'bundle' && (sub === 'gift_bundle' || sub === 'premium');

  if (
    (isNamedPremiumBundle || isMtgjsonPremiumBundle) &&
    cat !== 'booster_pack' &&
    sub !== 'secret_lair_bundle' &&
    !/\b(case|empty|sample|wrapper|secret lair|bundle booster)\b/i.test(name) &&
    !/\b(booster|pack)\s*$/i.test(name)
  ) {
    if (language !== 'en' || isPreCollectorEra) return null;
    return {
      productType: 'gift_bundle',
      language: 'en',
      edition,
      packsPerUnit: hint ?? 9,
    };
  }

  // 2. Collector Ecosystem (Boxes, Cases, Packs, Omega across EN/JP/Intl, 2019-10-01+)
  const isCollectorSubtype = sub === 'collector';
  const hasCollectorInName = /\bcollector\b/i.test(name);
  if (isCollectorSubtype || hasCollectorInName) {
    if (isPreCollectorEra) return null;
    if (EXCLUDED_COLLECTOR_NAME_PATTERN.test(name)) return null;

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

  // 3. Flagship Non-Collector Booster Boxes: Play, Set, and Draft Displays (English, 2019-10-01+)
  if (language !== 'en' || isPreCollectorEra) return null;
  if (EXCLUDED_BOOSTER_BOX_NAME_PATTERN.test(name)) return null;
  if (cat && cat !== 'booster_box') return null;

  const hasExplicitBoxWord = /\b(booster box|booster display|boosters box|play box|set box|draft box)\b/i.test(
    name
  );
  if (cat !== 'booster_box' && !hasExplicitBoxWord) return null;
  if (/\b(booster pack|loose pack|single pack|sleeved booster)\b/i.test(name)) return null;

  const isMasters24PackSet = /\b(double masters|commander masters|commander legends)\b/i.test(name);
  const is30PackPlayEra =
    typeof input.releaseDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(input.releaseDate) &&
    input.releaseDate >= '2025-02-01';

  if (sub === 'play' || /\bplay booster/i.test(name)) {
    return {
      productType: 'play_box',
      language: 'en',
      edition,
      packsPerUnit: hint ?? (is30PackPlayEra ? 30 : 36),
    };
  }

  if (sub === 'set' || /\bset booster/i.test(name)) {
    return {
      productType: 'set_box',
      language: 'en',
      edition,
      packsPerUnit: hint ?? (isMasters24PackSet ? 24 : 30),
    };
  }

  if (
    sub === 'draft' ||
    /\bdraft booster/i.test(name) ||
    (cat === 'booster_box' &&
      (sub === 'default' || sub === '') &&
      typeof input.releaseDate === 'string' &&
      input.releaseDate >= COLLECTOR_ERA_MIN_RELEASE_DATE)
  ) {
    return {
      productType: 'draft_box',
      language: 'en',
      edition,
      packsPerUnit: hint ?? (isMasters24PackSet ? 24 : 36),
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

  // On PriceCharting sealed items, Omega Boxes store the sealed 1-pack retail box in `new-price`
  // (while `loose-price` tracks a loose booster pack). Standard Collector/Booster Boxes, Packs,
  // Bundles, and Cases track active realized eBay comps in `loose-price`.
  const newPriceCents = parsePriceToCents(get('new-price'));
  const loosePriceCents = parsePriceToCents(get('loose-price'));
  const isOmegaBox = /\bomega\b/i.test(productName);
  const marketCents = isOmegaBox
    ? (newPriceCents ?? loosePriceCents)
    : (loosePriceCents ?? newPriceCents);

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
  targetDateIso: string,
  maxStaleDays: number
): SnapshotPoint | null {
  const earliestAllowedIso = shiftIsoDate(targetDateIso, -maxStaleDays);
  let candidate: SnapshotPoint | null = null;
  for (const pt of sortedAsc) {
    if (pt.snapshotDate <= targetDateIso) {
      candidate = pt;
    } else {
      break;
    }
  }
  if (!candidate || candidate.snapshotDate < earliestAllowedIso) {
    return null;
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

export interface PriceHistoryFilterOptions {
  releaseDate?: string | null;
  todayIso?: string;
}

/**
 * Once a product has officially released (`releaseDate <= todayIso`), strips pre-release
 * presale hype snapshots (`snapshotDate < releaseDate`) so post-launch ATH, ATL, 30D/90D/1Y
 * movers, and sparklines reflect true post-release market trading. Falls back to raw valid
 * snapshots for upcoming pre-orders or launch-day SKUs with zero post-release snapshots yet.
 */
export function filterPostReleaseSnapshots(
  snapshots: SnapshotPoint[],
  options?: PriceHistoryFilterOptions
): SnapshotPoint[] {
  const valid = snapshots
    .filter((s) => s.marketCents > 0 && /^\d{4}-\d{2}-\d{2}$/.test(s.snapshotDate))
    .sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate));

  const releaseDate = options?.releaseDate;
  if (!releaseDate || !/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) {
    return valid;
  }
  const todayIso = options?.todayIso ?? new Date().toISOString().slice(0, 10);
  if (releaseDate > todayIso) {
    return valid;
  }
  const postRelease = valid.filter((s) => s.snapshotDate >= releaseDate);
  return postRelease.length > 0 ? postRelease : valid;
}

export function computePriceMetrics(
  snapshots: SnapshotPoint[],
  options?: PriceHistoryFilterOptions
): ComputedPriceMetrics {
  const valid = filterPostReleaseSnapshots(snapshots, options);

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

  // Max staleness bounds: 7D (-7d..-11d), 30D (-30d..-37d), 90D (-90d..-104d)
  const p7 = findSnapshotOnOrBefore(valid, shiftIsoDate(latest.snapshotDate, -7), 4);
  const p30 = findSnapshotOnOrBefore(valid, shiftIsoDate(latest.snapshotDate, -30), 7);
  const p90 = findSnapshotOnOrBefore(valid, shiftIsoDate(latest.snapshotDate, -90), 14);

  return {
    latestCents: latest.marketCents,
    change7dPct: p7 ? pctChange(latest.marketCents, p7.marketCents) : null,
    change30dPct: p30 ? pctChange(latest.marketCents, p30.marketCents) : null,
    change90dPct: p90 ? pctChange(latest.marketCents, p90.marketCents) : null,
    allTimeHighCents: ath,
    allTimeLowCents: atl,
  };
}

function findNearestSnapshotWithin(
  sortedAsc: SnapshotPoint[],
  targetDateIso: string,
  maxBeforeDays: number,
  maxAfterDays: number,
  strictlyBeforeDateIso: string
): SnapshotPoint | null {
  const minIso = shiftIsoDate(targetDateIso, -maxBeforeDays);
  const maxIso = shiftIsoDate(targetDateIso, maxAfterDays);
  const targetMs = Date.parse(`${targetDateIso}T00:00:00.000Z`);
  let best: SnapshotPoint | null = null;
  let bestAbsDiff = Infinity;

  for (const pt of sortedAsc) {
    if (pt.snapshotDate >= strictlyBeforeDateIso) break;
    if (pt.snapshotDate < minIso) continue;
    if (pt.snapshotDate > maxIso) break;
    const diff = Math.abs(Date.parse(`${pt.snapshotDate}T00:00:00.000Z`) - targetMs);
    if (diff <= bestAbsDiff) {
      bestAbsDiff = diff;
      best = pt;
    }
  }
  return best;
}

/**
 * Computes 1-year (365d) YoY % change using a [-28d, +14d] nearest-snapshot window
 * (accommodates bi-weekly / monthly historical backfill archive dates cleanly).
 */
export function computeOneYearChangePct(
  snapshots: SnapshotPoint[],
  options?: PriceHistoryFilterOptions
): number | null {
  const valid = filterPostReleaseSnapshots(snapshots, options);
  if (valid.length < 2) return null;
  const latest = valid[valid.length - 1];
  const p365 = findNearestSnapshotWithin(
    valid,
    shiftIsoDate(latest.snapshotDate, -365),
    28,
    14,
    latest.snapshotDate
  );
  return p365 ? pctChange(latest.marketCents, p365.marketCents) : null;
}

export interface CalendarYearPerformance {
  year: number;
  label: string;
  boxCount: number;
  avgReturnPct: number;
  medianReturnPct: number;
  startMedianCents: number;
  endMedianCents: number;
  topPerformerName: string | null;
  topPerformerSlug: string | null;
  topPerformerPct: number | null;
}

export interface ReleaseYearCohort {
  year: number;
  boxCount: number;
  medianPriceCents: number;
  avgPriceCents: number;
  avg1yPct: number | null;
  topBoxSlug: string;
  topBoxName: string;
  topBoxPriceCents: number;
}

function medianOf(sortedAsc: number[]): number {
  const n = sortedAsc.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 0
    ? Math.round((sortedAsc[mid - 1] + sortedAsc[mid]) / 2)
    : sortedAsc[mid];
}

function medianFloatOf(sortedAsc: number[]): number {
  const n = sortedAsc.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  const raw = n % 2 === 0 ? (sortedAsc[mid - 1] + sortedAsc[mid]) / 2 : sortedAsc[mid];
  return Math.round(raw * 10) / 10;
}

/**
 * Computes same-basket Collector Box calendar-year performance (e.g. 2024, 2025, 2026 YTD)
 * using only English Collector Booster Boxes with post-release snapshots near both start and end of each year.
 */
export function computeCalendarYearPerformance(
  boxes: Array<{
    id: string;
    slug: string;
    setName: string;
    releaseDate?: string | null;
    snapshots: SnapshotPoint[];
  }>,
  currentYear = new Date().getUTCFullYear()
): CalendarYearPerformance[] {
  const yearsSet = new Set<number>();
  let maxDateInDataset = '';
  for (const box of boxes) {
    const hasReleaseDate =
      typeof box.releaseDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(box.releaseDate);
    for (const s of box.snapshots) {
      if (s.marketCents <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(s.snapshotDate)) continue;
      if (hasReleaseDate && s.snapshotDate < box.releaseDate!) continue;
      if (s.snapshotDate > maxDateInDataset) maxDateInDataset = s.snapshotDate;
      const y = Number(s.snapshotDate.slice(0, 4));
      if (y >= 2020 && y <= currentYear) yearsSet.add(y);
    }
  }
  if (!maxDateInDataset) return [];

  const currentYearMinEndDate = shiftIsoDate(maxDateInDataset, -30);
  const years = Array.from(yearsSet).sort((a, b) => b - a);
  const results: CalendarYearPerformance[] = [];

  for (const year of years) {
    const yearPrefix = `${year}-`;
    const maxStartDate = `${year}-02-15`;
    const minEndDate = `${year}-11-15`;
    const returns: Array<{
      pct: number;
      startCents: number;
      endCents: number;
      slug: string;
      setName: string;
    }> = [];

    for (const box of boxes) {
      const hasReleaseDate =
        typeof box.releaseDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(box.releaseDate);
      const inYear = box.snapshots
        .filter(
          (s) =>
            s.snapshotDate.startsWith(yearPrefix) &&
            s.marketCents > 0 &&
            (!hasReleaseDate || s.snapshotDate >= box.releaseDate!)
        )
        .sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate));
      if (inYear.length < 2) continue;

      const first = inYear[0];
      const last = inYear[inYear.length - 1];
      if (first.snapshotDate > maxStartDate) continue;
      const hasValidEnd =
        last.snapshotDate >= minEndDate ||
        (year === currentYear && last.snapshotDate >= currentYearMinEndDate);
      if (!hasValidEnd) continue;

      // Require at least 60 days of span inside the year so partial-month late releases don't skew the index
      const spanDays =
        (Date.parse(`${last.snapshotDate}T00:00:00Z`) -
          Date.parse(`${first.snapshotDate}T00:00:00Z`)) /
        86_400_000;
      if (spanDays < 60) continue;

      const pct = pctChange(last.marketCents, first.marketCents);
      if (pct === null) continue;
      returns.push({
        pct,
        startCents: first.marketCents,
        endCents: last.marketCents,
        slug: box.slug,
        setName: box.setName,
      });
    }

    if (returns.length === 0) continue;

    const pctsSorted = returns.map((r) => r.pct).sort((a, b) => a - b);
    const avgReturnPct =
      Math.round((returns.reduce((s, r) => s + r.pct, 0) / returns.length) * 10) / 10;
    const medianReturnPct = medianFloatOf(pctsSorted);
    const startMedianCents = medianOf(returns.map((r) => r.startCents).sort((a, b) => a - b));
    const endMedianCents = medianOf(returns.map((r) => r.endCents).sort((a, b) => a - b));
    const top = returns.reduce((best, cur) => (cur.pct > best.pct ? cur : best));

    results.push({
      year,
      label: year === currentYear ? `${year} YTD` : String(year),
      boxCount: returns.length,
      avgReturnPct,
      medianReturnPct,
      startMedianCents,
      endMedianCents,
      topPerformerName: top.setName,
      topPerformerSlug: top.slug,
      topPerformerPct: top.pct,
    });
  }

  return results;
}

/**
 * Groups released English Collector Booster Boxes by release year (2019..present).
 */
export function computeReleaseYearCohorts(
  boxes: Array<{
    slug: string;
    setName: string;
    releaseDate: string | null;
    primaryPriceCents: number | null;
    change1yPct: number | null;
  }>,
  todayIso = new Date().toISOString().slice(0, 10)
): ReleaseYearCohort[] {
  const currentYear = Number(todayIso.slice(0, 4));
  const byYear = new Map<
    number,
    Array<{ slug: string; setName: string; priceCents: number; change1yPct: number | null }>
  >();

  for (const b of boxes) {
    if (!b.releaseDate || b.releaseDate > todayIso || !b.primaryPriceCents) continue;
    const year = Number(b.releaseDate.slice(0, 4));
    if (!Number.isInteger(year) || year < 2019) continue;
    const arr = byYear.get(year) ?? [];
    arr.push({
      slug: b.slug,
      setName: b.setName,
      priceCents: b.primaryPriceCents,
      change1yPct: b.change1yPct,
    });
    byYear.set(year, arr);
  }

  return Array.from(byYear.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, items]) => {
      const pricesSorted = items.map((i) => i.priceCents).sort((a, b) => a - b);
      const avgPriceCents = Math.round(
        items.reduce((s, i) => s + i.priceCents, 0) / items.length
      );
      const with1y = items.filter((i) => i.change1yPct !== null);
      const avg1yPct =
        year >= currentYear
          ? null
          : with1y.length > 0
            ? Math.round(
                (with1y.reduce((s, i) => s + (i.change1yPct ?? 0), 0) / with1y.length) * 10
              ) / 10
            : null;
      const top = items.reduce((best, cur) =>
        cur.priceCents > best.priceCents ? cur : best
      );
      return {
        year,
        boxCount: items.length,
        medianPriceCents: medianOf(pricesSorted),
        avgPriceCents,
        avg1yPct,
        topBoxSlug: top.slug,
        topBoxName: top.setName,
        topBoxPriceCents: top.priceCents,
      };
    });
}

export type PrintStatus = 'pre_release' | 'recent' | 'out_of_print';

export function getPrintStatus(
  releaseDate: string | null,
  todayIso = new Date().toISOString().slice(0, 10)
): PrintStatus {
  if (!releaseDate || !/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) {
    return 'out_of_print';
  }
  if (releaseDate > todayIso) {
    return 'pre_release';
  }
  const ageDays =
    (Date.parse(`${todayIso}T00:00:00Z`) - Date.parse(`${releaseDate}T00:00:00Z`)) / 86_400_000;
  return ageDays < 180 ? 'recent' : 'out_of_print';
}

export function computeAthDrawdownPct(
  currentCents: number | null,
  athCents: number | null
): number | null {
  if (!currentCents || !athCents || currentCents <= 0 || athCents <= 0) return null;
  if (currentCents >= athCents) return 0;
  const pct = Math.round(((currentCents - athCents) / athCents) * 1000) / 10;
  return pct === 0 ? 0 : pct;
}

export function computeMsrpMultiple(
  currentCents: number | null,
  msrpCents: number | null
): number | null {
  if (!currentCents || !msrpCents || currentCents <= 0 || msrpCents <= 0) return null;
  return Math.round((currentCents / msrpCents) * 10) / 10;
}

export interface CollectorBoxIndexPoint {
  date: string;
  allIdx: number | null;
  ubIdx: number | null;
  inUniverseIdx: number | null;
  serializedIdx: number | null;
  boosterIdx: number | null;
  allMedianCents: number | null;
  ubMedianCents: number | null;
  inUniverseMedianCents: number | null;
  serializedMedianCents: number | null;
  boosterMedianCents: number | null;
}

/**
 * Computes chain-linked equal-weighted Base-100 % Return Index AND Median price (cents)
 * across post-release English Collector Boxes (all, ub, inUniverse, serialized) AND
 * flagship English Booster Boxes (play_box | set_box | draft_box).
 */
export function computeCollectorBoxIndexSeries(
  boxes: Array<{
    id: string;
    productType?: SealedProductType;
    releaseDate: string | null;
    isUniversesBeyond: boolean;
    hasSerializedCards: boolean;
    snapshots: SnapshotPoint[];
  }>
): CollectorBoxIndexPoint[] {
  if (boxes.length === 0) return [];

  const prepared = boxes.map((box) => {
    const byDate = new Map<string, number>();
    for (const s of box.snapshots) {
      if (s.marketCents <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(s.snapshotDate)) continue;
      if (box.releaseDate && s.snapshotDate < box.releaseDate) continue;
      byDate.set(s.snapshotDate, s.marketCents);
    }
    return {
      id: box.id,
      productType: box.productType ?? 'collector_box',
      isUniversesBeyond: box.isUniversesBeyond,
      hasSerializedCards: box.hasSerializedCards,
      byDate,
    };
  });

  const allDatesSet = new Set<string>();
  for (const b of prepared) {
    for (const d of b.byDate.keys()) {
      allDatesSet.add(d);
    }
  }
  const dates = Array.from(allDatesSet).sort((a, b) => a.localeCompare(b));
  if (dates.length === 0) return [];

  const collectorPrepared = prepared.filter((b) => b.productType === 'collector_box');
  const boosterPrepared = prepared.filter((b) => isBoosterBoxType(b.productType));

  type CohortKey = 'all' | 'ub' | 'inUniverse' | 'serialized' | 'booster';
  const cohorts: Record<CohortKey, typeof prepared> = {
    all: collectorPrepared,
    ub: collectorPrepared.filter((b) => b.isUniversesBeyond),
    inUniverse: collectorPrepared.filter((b) => !b.isUniversesBeyond),
    serialized: collectorPrepared.filter((b) => b.hasSerializedCards),
    booster: boosterPrepared,
  };

  const lastPrice = new Map<string, number>();
  const lastSeenDate = new Map<string, string>();
  const MAX_INDEX_CARRY_DAYS = 45;
  const cohortIdx: Record<CohortKey, number | null> = {
    all: null,
    ub: null,
    inUniverse: null,
    serialized: null,
    booster: null,
  };
  const prevCohortDate: Record<CohortKey, string | null> = {
    all: null,
    ub: null,
    inUniverse: null,
    serialized: null,
    booster: null,
  };

  const results: CollectorBoxIndexPoint[] = [];

  for (const date of dates) {
    const minFreshIso = shiftIsoDate(date, -MAX_INDEX_CARRY_DAYS);
    // Capture previous carried-forward prices & freshness dates before applying updates for `date`
    const prevPrices = new Map(lastPrice);
    const prevSeenDates = new Map(lastSeenDate);
    for (const b of prepared) {
      const price = b.byDate.get(date);
      if (price !== undefined) {
        lastPrice.set(b.id, price);
        lastSeenDate.set(b.id, date);
      }
    }

    const computeCohortStep = (
      key: CohortKey
    ): { idx: number | null; medianCents: number | null } => {
      const members = cohorts[key];
      const lastActiveCohortIso = prevCohortDate[key];
      const minPrevFreshIso = lastActiveCohortIso
        ? shiftIsoDate(lastActiveCohortIso, -MAX_INDEX_CARRY_DAYS)
        : minFreshIso;
      const activePrices: number[] = [];
      let sumStepReturn = 0;
      let stepCount = 0;

      for (const m of members) {
        const curr = lastPrice.get(m.id);
        const currSeen = lastSeenDate.get(m.id);
        if (curr === undefined || !currSeen || currSeen < minFreshIso) continue;
        activePrices.push(curr);
        const prev = prevPrices.get(m.id);
        const prevSeen = prevSeenDates.get(m.id);
        if (prev !== undefined && prev > 0 && prevSeen && prevSeen >= minPrevFreshIso) {
          sumStepReturn += (curr - prev) / prev;
          stepCount++;
        }
      }

      if (activePrices.length === 0) {
        return { idx: null, medianCents: null };
      }

      prevCohortDate[key] = date;
      activePrices.sort((a, b) => a - b);
      const medianCents = medianOf(activePrices);

      if (cohortIdx[key] === null) {
        cohortIdx[key] = 100;
      } else if (stepCount > 0) {
        const avgReturn = sumStepReturn / stepCount;
        cohortIdx[key] = cohortIdx[key]! * (1 + avgReturn);
      }

      return {
        idx: Math.round(cohortIdx[key]! * 10) / 10,
        medianCents,
      };
    };

    const allStep = computeCohortStep('all');
    const ubStep = computeCohortStep('ub');
    const inUniverseStep = computeCohortStep('inUniverse');
    const serializedStep = computeCohortStep('serialized');
    const boosterStep = computeCohortStep('booster');

    results.push({
      date,
      allIdx: allStep.idx,
      ubIdx: ubStep.idx,
      inUniverseIdx: inUniverseStep.idx,
      serializedIdx: serializedStep.idx,
      boosterIdx: boosterStep.idx,
      allMedianCents: allStep.medianCents,
      ubMedianCents: ubStep.medianCents,
      inUniverseMedianCents: inUniverseStep.medianCents,
      serializedMedianCents: serializedStep.medianCents,
      boosterMedianCents: boosterStep.medianCents,
    });
  }

  return results;
}

export interface VenueSpreadInfo {
  /** Signed cents (`tcgCents - ebayCents`): negative = TCG cheaper than eBay; positive = eBay cheaper than TCG */
  spreadCents: number;
  /** Signed % relative to eBay Sold (`(tcgCents - ebayCents) / ebayCents * 100`) */
  spreadPct: number;
  absCents: number;
  absPct: number;
  /** True buyer discount % off the higher-priced venue (`absCents / Math.max(tcg, ebay) * 100`, always < 100%) */
  discountPct: number;
  cheaperVenue: 'tcg' | 'ebay' | 'parity';
  isActionable: boolean;
}

/**
 * Single source of truth for TCGplayer-vs-eBay venue spread across `/boxes` Directory
 * (`Venue Spread ≥5%` filter, `SpreadSubBadge`, `Spread` sort), `/boxes/deals`, and `/boxes/[slug]`.
 */
export function computeVenueSpread(input: {
  tcgMarketCents: number | null | undefined;
  ebayMarketCents: number | null | undefined;
  salesVolume?: number | null;
  productType?: SealedProductType;
}): VenueSpreadInfo | null {
  const { tcgMarketCents, ebayMarketCents, salesVolume, productType } = input;
  if (!tcgMarketCents || !ebayMarketCents || tcgMarketCents <= 0 || ebayMarketCents <= 0) {
    return null;
  }
  const spreadCents = tcgMarketCents - ebayMarketCents;
  const spreadPct = Math.round((spreadCents / ebayMarketCents) * 1000) / 10;
  const absCents = Math.abs(spreadCents);
  const absPct = Math.abs(spreadPct);
  const maxVenueCents = Math.max(tcgMarketCents, ebayMarketCents);
  const minVenueCents = Math.min(tcgMarketCents, ebayMarketCents);
  const discountPct = Math.round((absCents / maxVenueCents) * 1000) / 10;
  const cheaperVenue: 'tcg' | 'ebay' | 'parity' =
    spreadCents < 0 ? 'tcg' : spreadCents > 0 ? 'ebay' : 'parity';

  const isSinglePackLike = productType === 'collector_pack' || productType === 'omega_box';
  const minAbsCents = isSinglePackLike ? 300 : 1000;
  const hasCredibleVolume = salesVolume === undefined || salesVolume === null || salesVolume >= 2;
  // Hard cross-SKU mismatch ceiling: >2.15× disparity between TCG and eBay indicates a catalog
  // product-level mismatch (e.g. Collector Pack vs Play Pack), never a genuine venue spread.
  const withinPlausibleSameSkuRatio = maxVenueCents / minVenueCents <= 2.15;
  const notSparseOutlier =
    ((salesVolume !== undefined && salesVolume !== null && salesVolume >= 3) || absPct <= 65) &&
    withinPlausibleSameSkuRatio;

  const isActionable =
    absCents >= minAbsCents && discountPct >= 4.5 && absPct >= 5 && hasCredibleVolume && notSparseOutlier;

  return {
    spreadCents,
    spreadPct,
    absCents,
    absPct,
    discountPct,
    cheaperVenue,
    isActionable,
  };
}

export interface CollectorMathSummary {
  pricePerPackCents: number | null;
  tcgVsEbaySpreadCents: number | null;
  tcgVsEbaySpreadPct: number | null;
  boxVsPackSavingsPct: number | null;
  caseVsBoxSpreadPct: number | null;
  boxesPerCase: number | null;
  collectorToBoosterRatio: number | null;
  pairedBoxLabel: string | null;
  pairedBoxPriceCents: number | null;
  pairedBoxSlug: string | null;
}

export function computeCollectorMath(input: {
  primaryPriceCents: number | null;
  tcgMarketCents: number | null;
  ebayMarketCents: number | null;
  packsPerUnit: number;
  siblingPackPriceCents?: number | null;
  siblingBoxPriceCents?: number | null;
  siblingBoxPacksPerUnit?: number | null;
  pairedBoosterBox?: {
    priceCents: number | null;
    label: string;
    slug: string;
  } | null;
  pairedCollectorBox?: {
    priceCents: number | null;
    slug: string;
  } | null;
  productType: SealedProductType;
}): CollectorMathSummary {
  const pricePerPackCents =
    input.primaryPriceCents && input.packsPerUnit > 0
      ? Math.round(input.primaryPriceCents / input.packsPerUnit)
      : null;

  const spread = computeVenueSpread({
    tcgMarketCents: input.tcgMarketCents,
    ebayMarketCents: input.ebayMarketCents,
    productType: input.productType,
  });
  const plausibleSpread =
    spread &&
    input.tcgMarketCents &&
    input.ebayMarketCents &&
    Math.max(input.tcgMarketCents, input.ebayMarketCents) /
      Math.min(input.tcgMarketCents, input.ebayMarketCents) <=
      2.15
      ? spread
      : null;
  const tcgVsEbaySpreadCents = plausibleSpread ? plausibleSpread.spreadCents : null;
  const tcgVsEbaySpreadPct = plausibleSpread ? plausibleSpread.spreadPct : null;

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

  let boxesPerCase: number | null = null;
  let caseVsBoxSpreadPct: number | null = null;
  if (input.productType === 'collector_case') {
    const unitBoxPacks =
      input.siblingBoxPacksPerUnit && input.siblingBoxPacksPerUnit > 0
        ? input.siblingBoxPacksPerUnit
        : 12;
    boxesPerCase = Math.max(1, Math.round(input.packsPerUnit / unitBoxPacks));
    if (
      input.primaryPriceCents &&
      input.siblingBoxPriceCents &&
      input.siblingBoxPriceCents > 0
    ) {
      const totalBoxesCost = input.siblingBoxPriceCents * boxesPerCase;
      caseVsBoxSpreadPct =
        Math.round(((input.primaryPriceCents - totalBoxesCost) / totalBoxesCost) * 1000) / 10;
    }
  }

  let collectorToBoosterRatio: number | null = null;
  let pairedBoxLabel: string | null = null;
  let pairedBoxPriceCents: number | null = null;
  let pairedBoxSlug: string | null = null;

  if (
    input.productType === 'collector_box' &&
    input.primaryPriceCents &&
    input.pairedBoosterBox?.priceCents &&
    input.pairedBoosterBox.priceCents > 0
  ) {
    collectorToBoosterRatio =
      Math.round((input.primaryPriceCents / input.pairedBoosterBox.priceCents) * 10) / 10;
    pairedBoxLabel = input.pairedBoosterBox.label;
    pairedBoxPriceCents = input.pairedBoosterBox.priceCents;
    pairedBoxSlug = input.pairedBoosterBox.slug;
  } else if (
    isBoosterBoxType(input.productType) &&
    input.primaryPriceCents &&
    input.primaryPriceCents > 0 &&
    input.pairedCollectorBox?.priceCents &&
    input.pairedCollectorBox.priceCents > 0
  ) {
    collectorToBoosterRatio =
      Math.round((input.pairedCollectorBox.priceCents / input.primaryPriceCents) * 10) / 10;
    pairedBoxLabel = 'Collector Box';
    pairedBoxPriceCents = input.pairedCollectorBox.priceCents;
    pairedBoxSlug = input.pairedCollectorBox.slug;
  }

  return {
    pricePerPackCents,
    tcgVsEbaySpreadCents,
    tcgVsEbaySpreadPct,
    boxVsPackSavingsPct,
    caseVsBoxSpreadPct,
    boxesPerCase,
    collectorToBoosterRatio,
    pairedBoxLabel,
    pairedBoxPriceCents,
    pairedBoxSlug,
  };
}

export const NET_SELLER_PAYOUT_MULTIPLIER = 0.87;

/**
 * Estimates net seller take-home in cents after standard ~13% TCGplayer/eBay marketplace fees.
 */
export function computeNetSellerCents(cents: number | null | undefined): number | null {
  if (cents === null || cents === undefined || !Number.isFinite(cents) || cents <= 0) {
    return null;
  }
  return Math.round(cents * NET_SELLER_PAYOUT_MULTIPLIER);
}

export type LiquidityTier = 'high' | 'moderate' | 'thin';

export interface LiquidityInfo {
  tier: LiquidityTier;
  label: string;
  detail: string;
}

export function computeLiquidityInfo(input: {
  salesVolume: number | null;
  tcgLowCents: number | null;
  tcgMarketCents: number | null;
}): LiquidityInfo {
  const { salesVolume, tcgLowCents, tcgMarketCents } = input;
  const lowGapRatio =
    tcgLowCents && tcgMarketCents && tcgMarketCents > 0
      ? Math.abs(tcgMarketCents - tcgLowCents) / tcgMarketCents
      : null;

  // High liquidity strictly requires verified realized sales volume (>= 15) and non-extreme ask gap.
  // Zero-sale / unverified-volume SKUs (especially single-ask cases where Market fell back to Low)
  // are never awarded Active Liquidity.
  if (salesVolume !== null && salesVolume >= 15 && (lowGapRatio === null || lowGapRatio <= 0.25)) {
    return {
      tier: 'high',
      label: 'Active Liquidity',
      detail: `${salesVolume} recent tracked sales · tight market depth`,
    };
  }

  const hasDistinctTightAskFloor =
    salesVolume === null &&
    tcgLowCents !== null &&
    tcgMarketCents !== null &&
    tcgLowCents !== tcgMarketCents &&
    lowGapRatio !== null &&
    lowGapRatio <= 0.12;

  if ((salesVolume !== null && salesVolume >= 4) || hasDistinctTightAskFloor) {
    return {
      tier: 'moderate',
      label: 'Moderate Volume',
      detail:
        salesVolume !== null
          ? `${salesVolume} recent tracked sales`
          : 'Tight TCG Low-to-Market spread · unverified eBay volume',
    };
  }

  return {
    tier: 'thin',
    label: 'Thin Market',
    detail:
      salesVolume !== null
        ? `${salesVolume} recent tracked sales · verify live asks before overpaying`
        : 'Wide or sparse listing depth · check recent comps',
  };
}

/**
 * Matches both WotC/Scryfall "Serialized" and TCGplayer "(Serial Numbered)" card titles.
 */
export function isSerializedCardName(name: string): boolean {
  return /\b(serialized|serial\s*numbered)\b/i.test(name);
}

export interface TopHitsSummary {
  hitCount: number;
  top5SumCents: number;
  topNonSerializedHitCents: number | null;
  top5ToBoxRatioPct: number | null;
}

export function computeTopHitsSummary(
  topHits: Array<{ name?: string; marketCents: number; isSerialized?: boolean }>,
  boxPriceCents: number | null
): TopHitsSummary | null {
  const valid = topHits
    .filter((h) => Number.isFinite(h.marketCents) && h.marketCents > 0)
    .slice(0, 5);
  if (valid.length === 0) return null;

  const top5SumCents = valid.reduce((sum, h) => sum + Math.round(h.marketCents), 0);
  const nonSerialized = valid.filter(
    (h) => !h.isSerialized && !(h.name && isSerializedCardName(h.name))
  );
  const topNonSerializedHitCents =
    nonSerialized.length > 0
      ? Math.max(...nonSerialized.map((h) => Math.round(h.marketCents)))
      : null;
  const top5ToBoxRatioPct =
    boxPriceCents && boxPriceCents > 0
      ? Math.round((top5SumCents / boxPriceCents) * 1000) / 10
      : null;

  return {
    hitCount: valid.length,
    top5SumCents,
    topNonSerializedHitCents,
    top5ToBoxRatioPct,
  };
}

/**
 * Downsamples sorted snapshot history to a compact array of cent values (default max 14 points
 * across the trailing 90 days, falling back to full history if sparse) for inline SVG sparklines.
 */
export function downsampleSparkline(
  snapshots: SnapshotPoint[],
  maxPoints = 14,
  windowDays = 90,
  options?: PriceHistoryFilterOptions
): number[] {
  const valid = filterPostReleaseSnapshots(snapshots, options);

  if (valid.length < 2 || maxPoints < 2) {
    return valid.map((v) => v.marketCents);
  }

  const latestIso = valid[valid.length - 1].snapshotDate;
  const cutoffIso = shiftIsoDate(latestIso, -windowDays);
  const windowed = valid.filter((s) => s.snapshotDate >= cutoffIso);
  const source = windowed.length >= 3 ? windowed : valid;

  if (source.length <= maxPoints) {
    return source.map((s) => s.marketCents);
  }

  const sampled: number[] = [];
  const lastIdx = source.length - 1;
  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.round((i * lastIdx) / (maxPoints - 1));
    sampled.push(source[idx].marketCents);
  }
  return sampled;
}

const SET_QUERY_ALIASES: Record<string, string[]> = {
  ff: ['fin', 'final fantasy'],
  ff7: ['fin', 'final fantasy'],
  finalfantasy: ['fin', 'final fantasy'],
  chocobo: ['fin', 'final fantasy'],
  lotr: ['ltr', 'lord of the rings'],
  ltr: ['ltr', 'lord of the rings'],
  ring: ['ltr', 'lord of the rings'],
  holiday: ['special edition', 'holiday'],
  se: ['special edition'],
  mh3: ['mh3', 'modern horizons 3'],
  mh2: ['mh2', 'modern horizons 2'],
  blb: ['blb', 'bloomburrow'],
  dsk: ['dsk', 'duskmourn'],
  woe: ['woe', 'wilds of eldraine'],
  eld: ['eld', 'throne of eldraine'],
  lci: ['lci', 'lost caverns of ixalan'],
  cmm: ['cmm', 'commander masters'],
  '2x2': ['2x2', 'double masters 2022'],
  '2xm': ['2xm', 'double masters'],
  rvr: ['rvr', 'ravnica remastered'],
  dmr: ['dmr', 'dominaria remastered'],
  inr: ['inr', 'innistrad remastered'],
  pip: ['pip', 'fallout'],
  who: ['who', 'doctor who'],
  acr: ['acr', 'assassins creed'],
  tdm: ['tdm', 'tarkir dragonstorm'],
  fdn: ['fdn', 'foundations'],
  dft: ['dft', 'aetherdrift'],
  mkm: ['mkm', 'murders at karlov manor'],
  otj: ['otj', 'outlaws of thunder junction'],
  neo: ['neo', 'kamigawa neon dynasty'],
  one: ['one', 'phyrexia all will be one'],
  mom: ['mom', 'march of the machine'],
  bro: ['bro', 'brothers war'],
  eoe: ['eoe', 'edge of eternities'],
  tla: ['tla', 'avatar'],
  atla: ['tla', 'avatar'],
  avatar: ['tla', 'avatar'],
  tmnt: ['tmt', 'teenage mutant ninja turtles'],
  tmt: ['tmt', 'teenage mutant ninja turtles'],
  turtles: ['tmt', 'teenage mutant ninja turtles'],
  spiderman: ['spm', 'spider man'],
  spm: ['spm', 'spider man'],
  trek: ['trk', 'star trek'],
  trk: ['trk', 'star trek'],
  hobbit: ['hob', 'the hobbit'],
  hob: ['hob', 'the hobbit'],
  dnd: ['afr', 'clb', 'forgotten realms', 'baldurs gate'],
  bg3: ['clb', 'baldurs gate'],
  jp: ['japanese'],
  jpn: ['japanese'],
  cbb: ['collector box', 'collector booster box'],
  pbb: ['play box', 'play booster box'],
  sbb: ['set box', 'set booster box'],
  dbb: ['draft box', 'draft booster box'],
};

const PRE_COLLECTOR_ERA_QUERY_HINTS = new Set([
  'khans',
  'ktk',
  'tarkir 2014',
  'war of the spark',
  'war',
  'modern horizons 1',
  'mh1',
  'ravnica allegiance',
  'rna',
  'guilds of ravnica',
  'grn',
  'kaladesh',
  'kld',
  'amonkhet',
  'akh',
  'ixalan 2017',
  'xln',
  'shadows over innistrad',
  'soi',
  'isd',
  'uma',
  'ultimate masters',
  'mma',
  'mm2',
  'mm3',
  'modern masters',
  'ema',
  'eternal masters',
  'ima',
  'iconic masters',
  'a25',
  'masters 25',
  'dom',
  'm20',
  'urza',
  'mirage',
  'tempest',
  'alpha',
  'beta',
  'revised',
]);

export function resolveSetQueryAlias(rawCode: string): string | null {
  const key = rawCode
    .trim()
    .toLowerCase()
    .replace(/d\s*&\s*d/g, 'dnd')
    .replace(/[^a-z0-9]/g, '');
  if (!key) return null;
  const aliases = SET_QUERY_ALIASES[key];
  if (!aliases) return null;
  const candidate = aliases.find((a) => /^[a-z0-9]{3,4}$/.test(a));
  return candidate ?? null;
}

export function getOutOfScopeSearchHint(rawQuery: string): string | null {
  const cleaned = rawQuery
    .trim()
    .toLowerCase()
    .replace(/d\s*&\s*d/g, 'dnd')
    .replace(/['’\-&.:/]+/g, ' ')
    .replace(/\s+/g, ' ');
  if (!cleaned) return null;

  if (
    /\b(precon|precons|commander deck|commander decks|edh|prerelease|starter kit|40k|wh40k|warhammer)\b/.test(
      cleaned
    )
  ) {
    return 'Scope note: /boxes tracks booster displays, Collector-pack Gift Bundles, Cases, and Collector Packs — Commander precons and prerelease kits are excluded to keep metrics clean.';
  }
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (
    PRE_COLLECTOR_ERA_QUERY_HINTS.has(cleaned) ||
    tokens.some((t) => PRE_COLLECTOR_ERA_QUERY_HINTS.has(t)) ||
    Array.from(PRE_COLLECTOR_ERA_QUERY_HINTS).some((k) => k.length >= 4 && cleaned.includes(k))
  ) {
    return 'Era scope: /boxes tracks Collector-era MTG sealed products from Throne of Eldraine (Oct 2019) to present.';
  }
  return null;
}

function normalizeQueryText(input: string): string {
  return input
    .toLowerCase()
    .replace(/d\s*&\s*d/g, 'dnd')
    .replace(/['’]/g, '')
    .replace(/[\-&.:/()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesBoxQuery(
  product: {
    name: string;
    setName: string;
    setCode: string;
    productType?: SealedProductType;
    language?: SealedLanguage;
    edition?: SealedEdition;
    isUniversesBeyond?: boolean;
    hasSerializedCards?: boolean;
    serializedNote?: string | null;
  },
  rawQuery: string
): boolean {
  const cleaned = normalizeQueryText(rawQuery);
  if (!cleaned) return true;

  const typeLabel = product.productType ? SEALED_PRODUCT_TYPE_LABELS[product.productType] : '';
  const langLabel = product.language ? SEALED_LANGUAGE_LABELS[product.language] : '';
  const editionLabel = product.edition === 'special_edition' ? 'holiday special edition' : '';
  const ubLabel = product.isUniversesBeyond ? 'ub universes beyond crossover' : '';
  const serializedLabel = product.hasSerializedCards ? 'serialized serial numbered' : '';
  // Strip 'display' from haystack word-prefix matching so typing 'play' never matches 'Collector Booster Display'
  const safeNameForSearch = product.name.replace(/\bdisplay\b/gi, 'box');
  const rawCombined = `${safeNameForSearch} ${product.setName} ${product.setCode} ${typeLabel} ${langLabel} ${editionLabel} ${ubLabel} ${serializedLabel} ${
    product.serializedNote ?? ''
  }`;
  const normalizedHaystack = normalizeQueryText(rawCombined);
  const haystackWords = normalizedHaystack.split(/\s+/).filter(Boolean);
  const compactHaystack = normalizedHaystack.replace(/\s+/g, '');

  const tokens = cleaned.split(/\s+/).filter(Boolean);

  return tokens.every((token) => {
    if (token.length <= 3) {
      if (haystackWords.some((w) => w === token || (token.length === 3 && w.startsWith(token)))) {
        return true;
      }
    } else if (
      haystackWords.some((w) => w.startsWith(token)) ||
      normalizedHaystack.includes(` ${token}`) ||
      normalizedHaystack.startsWith(token) ||
      compactHaystack.includes(token)
    ) {
      return true;
    }

    const aliases = SET_QUERY_ALIASES[token];
    if (aliases) {
      return aliases.some((alias) => {
        const normAlias = normalizeQueryText(alias);
        if (normAlias.length <= 3) {
          return haystackWords.includes(normAlias);
        }
        return (
          normalizedHaystack.includes(normAlias) ||
          compactHaystack.includes(normAlias.replace(/\s+/g, ''))
        );
      });
    }
    return false;
  });
}

/**
 * Ranks matching SKUs for QuickSearch so exact Scryfall set codes (`eld`, `one`, `mid`, `fin`)
 * and flagship English boxes (`collector_box`, `play_box`, `set_box`, `draft_box`) win `Enter`
 * instead of accidental substring matches (`Eldrazi`, `One Ring`, `Middle-earth`) or Cases/Packs.
 */
export function scoreBoxQueryMatch(
  product: {
    name: string;
    setName: string;
    setCode: string;
    productType?: SealedProductType;
    language?: SealedLanguage;
    edition?: SealedEdition;
    primaryPriceCents?: number | null;
  },
  rawQuery: string
): number {
  const cleaned = normalizeQueryText(rawQuery);
  if (!cleaned) return 0;

  const codeLower = product.setCode.toLowerCase();
  const normSet = normalizeQueryText(product.setName);
  const normName = normalizeQueryText(product.name);
  const tokens = cleaned.split(/\s+/).filter(Boolean);

  let score = 0;

  // 1. Exact or token-level Scryfall setCode match (prevents `eld` -> Eldrazi, `one` -> One Ring)
  if (codeLower === cleaned) {
    score += 1200;
  } else if (tokens.includes(codeLower)) {
    score += 900;
  } else {
    for (const token of tokens) {
      const aliases = SET_QUERY_ALIASES[token];
      if (aliases && aliases.includes(codeLower)) {
        score += 750;
        break;
      }
    }
  }

  // 2. Set name / product name prefix & word-boundary priority
  if (normSet === cleaned || normName === cleaned) {
    score += 500;
  } else if (normSet.startsWith(cleaned) || normName.startsWith(cleaned)) {
    score += 260;
  } else if (` ${normSet} `.includes(` ${cleaned} `)) {
    score += 180;
  }

  // 3. SKU hierarchy preference unless user explicitly typed pack/case/bundle/omega/jp
  const wantsCase = /\bcase\b/.test(cleaned);
  const wantsPack = /\b(pack|single)\b/.test(cleaned);
  const wantsBundle = /\bbundle\b/.test(cleaned);
  const wantsOmega = /\bomega\b/.test(cleaned);
  const wantsNonEn = /\b(jp|jpn|japanese|international)\b/.test(cleaned);

  if (product.productType) {
    if (!wantsCase && !wantsPack && !wantsBundle && !wantsOmega) {
      if (product.productType === 'collector_box') score += 140;
      else if (isBoosterBoxType(product.productType)) score += 115;
      else if (product.productType === 'gift_bundle') score += 75;
      else if (product.productType === 'collector_case') score += 35;
      else if (product.productType === 'omega_box') score += 20;
      else if (product.productType === 'collector_pack') score += 10;
    } else if (wantsCase && product.productType === 'collector_case') {
      score += 200;
    } else if (wantsPack && product.productType === 'collector_pack') {
      score += 200;
    } else if (wantsBundle && product.productType === 'gift_bundle') {
      score += 200;
    } else if (wantsOmega && product.productType === 'omega_box') {
      score += 200;
    }
  }

  if (product.language === 'en' && !wantsNonEn) {
    score += 40;
  }
  if (product.edition === 'standard' && !/\b(holiday|special edition|se)\b/.test(cleaned)) {
    score += 15;
  }
  if (product.primaryPriceCents && product.primaryPriceCents > 0) {
    score += 5;
  }

  return score;
}

export const SEALED_PRODUCT_TYPE_LABELS: Record<SealedProductType, string> = {
  collector_box: 'Collector Box',
  play_box: 'Play Box',
  set_box: 'Set Box',
  draft_box: 'Draft Box',
  gift_bundle: 'Gift Bundle',
  collector_pack: 'Single Pack',
  collector_case: 'Sealed Case',
  omega_box: 'Omega Box',
};

export const SEALED_LANGUAGE_LABELS: Record<SealedLanguage, string> = {
  en: 'English',
  ja: 'Japanese',
  other: 'International',
};

/**
 * Formats a concise, non-duplicate label for sibling SKU tabs by disambiguating
 * packaging variants (Minimal Packaging, Hanger, Sleeved, Omega, Master Case),
 * flavor-named bundles (Chocobo, Finish Line, Nightmare, Compleat), Special Edition, and language.
 */
export function formatSiblingVariantLabel(product: {
  name: string;
  productType: SealedProductType;
  language: SealedLanguage;
  edition: SealedEdition;
}): string {
  let base = SEALED_PRODUCT_TYPE_LABELS[product.productType];
  if (product.productType === 'gift_bundle') {
    if (/\bchocobo bundle\b/i.test(product.name)) base = 'Chocobo Bundle';
    else if (/\bfinish line bundle\b/i.test(product.name)) base = 'Finish Line Bundle';
    else if (/\bnightmare bundle\b/i.test(product.name)) base = 'Nightmare Bundle';
    else if (/\bcompleat bundle\b/i.test(product.name)) base = 'Compleat Bundle';
    else if (/\bcommander'?s bundle\b/i.test(product.name)) base = "Commander's Bundle";
    else if (/\bcodex bundle\b/i.test(product.name)) base = 'Codex Bundle';
    else if (/\barcanum bundle\b/i.test(product.name)) base = 'Arcanum Bundle';
    else if (/\bbeam me up bundle\b/i.test(product.name)) base = 'Beam Me Up Bundle';
  } else if (product.productType === 'collector_case' && /\bmaster case\b/i.test(product.name)) {
    base = 'Master Case';
  }

  const qualifiers: string[] = [];

  if (product.edition === 'special_edition') {
    qualifiers.push('Special Edition');
  }
  if (/\bretail edition\b/i.test(product.name)) {
    qualifiers.push('Retail Edition');
  } else if (/\bconvention edition\s*[-–]?\s*2021\b/i.test(product.name)) {
    qualifiers.push('Convention 2021');
  } else if (/\bconvention edition\s*[-–]?\s*2019\b/i.test(product.name)) {
    qualifiers.push('Convention 2019');
  } else if (/\bconvention edition\b/i.test(product.name)) {
    qualifiers.push('Convention');
  }
  if (/\bminimal packaging\b/i.test(product.name)) {
    qualifiers.push('Minimal Packaging');
  }
  if (/\bhanger\b/i.test(product.name)) {
    qualifiers.push('Hanger');
  }
  if (/\bsleeved\b/i.test(product.name)) {
    qualifiers.push('Sleeved');
  }
  if (product.productType !== 'omega_box' && /\bomega\b/i.test(product.name)) {
    qualifiers.push('Omega');
  }
  if (product.language === 'ja') {
    qualifiers.push('Japanese');
  } else if (product.language === 'other') {
    const langMatch = product.name.match(
      /\b(French|German|Italian|Spanish|Korean|Chinese|Portuguese|Russian)\b/i
    );
    qualifiers.push(
      langMatch
        ? langMatch[1].charAt(0).toUpperCase() + langMatch[1].slice(1).toLowerCase()
        : 'International'
    );
  }

  return qualifiers.length > 0 ? `${base} (${qualifiers.join(', ')})` : base;
}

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
 * Keeps `?u=` first for backward compatibility and appends `&subId1=` when provided.
 */
export function buildTcgplayerAffiliateProductUrl(
  tcgplayerProductId: number,
  options?: { subId1?: string }
): string {
  const target = `https://www.tcgplayer.com/product/${tcgplayerProductId}`;
  const cleanSubId = options?.subId1
    ?.trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 48);
  const subSuffix = cleanSubId ? `&subId1=${encodeURIComponent(cleanSubId)}` : '';
  return `https://partner.tcgplayer.com/WyLbG3?u=${encodeURIComponent(target)}${subSuffix}`;
}

/**
 * Builds an Impact/TCGplayer affiliate search URL for Magic products/singles when no direct
 * `tcgplayerProductId` is available.
 */
export function buildTcgplayerAffiliateSearchUrl(
  query: string,
  options?: { subId1?: string }
): string {
  const targetUrl = new URL('https://www.tcgplayer.com/search/magic/product');
  targetUrl.searchParams.set('productLineName', 'magic');
  targetUrl.searchParams.set('q', query.trim());
  const cleanSubId = options?.subId1
    ?.trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 48);
  const subSuffix = cleanSubId ? `&subId1=${encodeURIComponent(cleanSubId)}` : '';
  return `https://partner.tcgplayer.com/WyLbG3?u=${encodeURIComponent(targetUrl.toString())}${subSuffix}`;
}

export const DEFAULT_AMAZON_ASSOCIATE_TAG =
  process.env.NEXT_PUBLIC_AMAZON_ASSOCIATE_TAG?.trim() || 'meleeitonme0a-20';

/**
 * Builds an Amazon search link-out with Amazon Associates attribution
 * (no Amazon prices are ever stored or charted).
 */
export function buildAmazonSealedSearchUrl(productName: string): string {
  const tag = process.env.NEXT_PUBLIC_AMAZON_ASSOCIATE_TAG?.trim() || DEFAULT_AMAZON_ASSOCIATE_TAG;
  const url = new URL('https://www.amazon.com/s');
  url.searchParams.set('k', `Magic The Gathering ${productName}`);
  url.searchParams.set('tag', tag);
  return url.toString();
}

export interface SealedDealCandidate {
  slug: string;
  name: string;
  setCode: string;
  setName: string;
  productType: SealedProductType;
  language: SealedLanguage;
  edition: SealedEdition;
  packsPerUnit: number;
  releaseDate: string | null;
  msrpCents: number | null;
  isUniversesBeyond: boolean;
  hasSerializedCards: boolean;
  imageUrl: string | null;
  tcgplayerProductId: number | null;
  latestTcgMarketCents: number | null;
  latestTcgLowCents: number | null;
  latestEbayMarketCents: number | null;
  latestSalesVolume: number | null;
  change30dPct: number | null;
  change90dPct: number | null;
  allTimeHighCents: number | null;
  allTimeLowCents: number | null;
}

export interface MsrpDealSignal<T extends SealedDealCandidate = SealedDealCandidate> {
  product: T;
  buyCents: number;
  buyVenue: 'tcg_low' | 'tcg_market' | 'ebay';
  msrpCents: number;
  /** Signed % vs MSRP (`(buyCents - msrpCents) / msrpCents * 100`, negative = below MSRP) */
  vsMsrpPct: number;
  /** Positive cents saved vs launch MSRP (negative if slightly above MSRP) */
  savingsVsMsrpCents: number;
  pricePerPackCents: number | null;
}

export interface VenueArbitrageSignal<T extends SealedDealCandidate = SealedDealCandidate> {
  product: T;
  spread: VenueSpreadInfo;
  cheaperPriceCents: number;
  pricierPriceCents: number;
}

export interface TcgLowUndercutSignal<T extends SealedDealCandidate = SealedDealCandidate> {
  product: T;
  tcgLowCents: number;
  tcgMarketCents: number;
  savingsCents: number;
  discountPct: number;
}

export interface PostReleaseDipSignal<T extends SealedDealCandidate = SealedDealCandidate> {
  product: T;
  currentCents: number;
  change30dPct: number | null;
  change90dPct: number | null;
  athDrawdownPct: number | null;
}

export interface CaseBulkDealSignal<T extends SealedDealCandidate = SealedDealCandidate> {
  product: T;
  siblingBox: T;
  boxesPerCase: number;
  casePriceCents: number;
  impliedBoxCents: number;
  looseBoxCents: number;
  caseVsBoxSpreadPct: number;
  totalSavingsCents: number;
}

export interface SealedDealSignalsResult<T extends SealedDealCandidate = SealedDealCandidate> {
  underOrNearMsrp: Array<MsrpDealSignal<T>>;
  venueArbitrage: Array<VenueArbitrageSignal<T>>;
  tcgLowUndercuts: Array<TcgLowUndercutSignal<T>>;
  postReleaseDips: Array<PostReleaseDipSignal<T>>;
  caseBulkDiscounts: Array<CaseBulkDealSignal<T>>;
}

function isDisplayBoxOrBundleType(type: SealedProductType): boolean {
  return (
    type === 'collector_box' ||
    isBoosterBoxType(type) ||
    type === 'gift_bundle'
  );
}

/**
 * Ranks live sealed deals, cross-venue arbitrage spreads, TCG Low floor undercuts,
 * post-release momentum pullbacks, and sealed case bulk discounts across the catalog.
 */
export function computeSealedDealSignals<T extends SealedDealCandidate>(
  products: T[],
  todayIso = new Date().toISOString().slice(0, 10)
): SealedDealSignalsResult<T> {
  const underOrNearMsrp: Array<MsrpDealSignal<T>> = [];
  const venueArbitrage: Array<VenueArbitrageSignal<T>> = [];
  const tcgLowUndercuts: Array<TcgLowUndercutSignal<T>> = [];
  const postReleaseDips: Array<PostReleaseDipSignal<T>> = [];
  const caseBulkDiscounts: Array<CaseBulkDealSignal<T>> = [];

  const minPostReleaseDateForDips = shiftIsoDate(todayIso, -30);

  const collectorBoxBySetKey = new Map<string, T>();
  for (const p of products) {
    if (p.productType === 'collector_box') {
      const key = `${p.setCode.toUpperCase()}:${p.language}:${p.edition}`;
      if (!collectorBoxBySetKey.has(key)) {
        collectorBoxBySetKey.set(key, p);
      }
    }
  }

  for (const p of products) {
    const isReleased = !p.releaseDate || p.releaseDate <= todayIso;
    const primaryCents = p.latestTcgMarketCents ?? p.latestEbayMarketCents;

    // 1. Cross-venue TCGplayer vs eBay Sold arbitrage (released SKUs only, aligned with Directory `Spread ≥5%`)
    const spread = isReleased
      ? computeVenueSpread({
          tcgMarketCents: p.latestTcgMarketCents,
          ebayMarketCents: p.latestEbayMarketCents,
          salesVolume: p.latestSalesVolume,
          productType: p.productType,
        })
      : null;
    if (spread && spread.isActionable && p.latestTcgMarketCents && p.latestEbayMarketCents) {
      venueArbitrage.push({
        product: p,
        spread,
        cheaperPriceCents: Math.min(p.latestTcgMarketCents, p.latestEbayMarketCents),
        pricierPriceCents: Math.max(p.latestTcgMarketCents, p.latestEbayMarketCents),
      });
    }

    // 2. Below / Near Launch MSRP (released English boxes & Gift Bundles within +5% of MSRP)
    if (
      isReleased &&
      p.language === 'en' &&
      isDisplayBoxOrBundleType(p.productType) &&
      p.msrpCents &&
      p.msrpCents > 0
    ) {
      const candidates: Array<{ cents: number; venue: 'tcg_low' | 'tcg_market' | 'ebay' }> = [];
      // Live TCGplayer buyable floor is `latestTcgLowCents`; only fall back to `latestTcgMarketCents`
      // when `latestTcgLowCents` is absent (never pick trailing Market below active Low ask!).
      if (p.latestTcgLowCents && p.latestTcgLowCents > 0) {
        candidates.push({ cents: p.latestTcgLowCents, venue: 'tcg_low' });
      } else if (p.latestTcgMarketCents && p.latestTcgMarketCents > 0) {
        candidates.push({ cents: p.latestTcgMarketCents, venue: 'tcg_market' });
      }
      const tcgRef = p.latestTcgLowCents ?? p.latestTcgMarketCents;
      if (
        p.latestEbayMarketCents &&
        p.latestEbayMarketCents > 0 &&
        (p.latestSalesVolume === null || p.latestSalesVolume >= 3) &&
        (!tcgRef || p.latestEbayMarketCents >= Math.round(tcgRef * 0.55))
      ) {
        candidates.push({ cents: p.latestEbayMarketCents, venue: 'ebay' });
      }
      if (candidates.length > 0) {
        candidates.sort((a, b) => a.cents - b.cents);
        const best = candidates[0];
        // Guard against mis-indexed single-pack anomalies (<35% of box MSRP)
        if (
          best.cents >= Math.round(p.msrpCents * 0.35) &&
          best.cents <= Math.round(p.msrpCents * 1.05)
        ) {
          const vsMsrpPct =
            Math.round(((best.cents - p.msrpCents) / p.msrpCents) * 1000) / 10;
          underOrNearMsrp.push({
            product: p,
            buyCents: best.cents,
            buyVenue: best.venue,
            msrpCents: p.msrpCents,
            vsMsrpPct,
            savingsVsMsrpCents: p.msrpCents - best.cents,
            pricePerPackCents:
              p.packsPerUnit > 0 ? Math.round(best.cents / p.packsPerUnit) : null,
          });
        }
      }
    }

    // 3. TCGplayer Low Floor Undercuts (live lowest ask >=7% and >=$10 below TCG Market)
    if (
      isReleased &&
      isDisplayBoxOrBundleType(p.productType) &&
      p.latestTcgLowCents &&
      p.latestTcgMarketCents &&
      p.latestTcgMarketCents > p.latestTcgLowCents &&
      (p.latestSalesVolume === null || p.latestSalesVolume >= 3)
    ) {
      const savingsCents = p.latestTcgMarketCents - p.latestTcgLowCents;
      const discountPct =
        Math.round((savingsCents / p.latestTcgMarketCents) * 1000) / 10;
      if (savingsCents >= 1000 && discountPct >= 7 && discountPct <= 45) {
        tcgLowUndercuts.push({
          product: p,
          tcgLowCents: p.latestTcgLowCents,
          tcgMarketCents: p.latestTcgMarketCents,
          savingsCents,
          discountPct,
        });
      }
    }

    // 4. Post-Release Pullbacks & ATH Drawdowns (age >= 30 days)
    const isMaturePostRelease =
      !p.releaseDate ||
      (/^\d{4}-\d{2}-\d{2}$/.test(p.releaseDate) && p.releaseDate <= minPostReleaseDateForDips);
    if (
      isMaturePostRelease &&
      p.language === 'en' &&
      isDisplayBoxOrBundleType(p.productType) &&
      primaryCents &&
      primaryCents > 0
    ) {
      const athDrawdownPct = computeAthDrawdownPct(primaryCents, p.allTimeHighCents);
      const has30dDip = p.change30dPct !== null && p.change30dPct <= -4;
      const has90dDip = p.change90dPct !== null && p.change90dPct <= -6;
      const hasAthDip = athDrawdownPct !== null && athDrawdownPct <= -18;
      if (has30dDip || has90dDip || hasAthDip) {
        postReleaseDips.push({
          product: p,
          currentCents: primaryCents,
          change30dPct: p.change30dPct,
          change90dPct: p.change90dPct,
          athDrawdownPct,
        });
      }
    }

    // 5. Sealed Case Bulk Discounts (released Collector Case cheaper per box than loose Collector Boxes at live Low/Mkt)
    if (isReleased && p.productType === 'collector_case' && !/\bhanger\b/i.test(p.name)) {
      const siblingBox = collectorBoxBySetKey.get(
        `${p.setCode.toUpperCase()}:${p.language}:${p.edition}`
      );
      const casePriceCents =
        p.latestTcgLowCents ?? p.latestTcgMarketCents ?? p.latestEbayMarketCents;
      const looseBoxCents = siblingBox
        ? (siblingBox.latestTcgLowCents ??
          siblingBox.latestTcgMarketCents ??
          siblingBox.latestEbayMarketCents)
        : null;
      if (siblingBox && casePriceCents && looseBoxCents && looseBoxCents > 0) {
        const unitPacks = siblingBox.packsPerUnit > 0 ? siblingBox.packsPerUnit : 12;
        const boxesPerCase = Math.max(1, Math.round(p.packsPerUnit / unitPacks));
        const totalLooseCents = looseBoxCents * boxesPerCase;
        const caseVsBoxSpreadPct =
          Math.round(((casePriceCents - totalLooseCents) / totalLooseCents) * 1000) / 10;
        if (caseVsBoxSpreadPct <= -2 && caseVsBoxSpreadPct >= -55) {
          caseBulkDiscounts.push({
            product: p,
            siblingBox,
            boxesPerCase,
            casePriceCents,
            impliedBoxCents: Math.round(casePriceCents / boxesPerCase),
            looseBoxCents,
            caseVsBoxSpreadPct,
            totalSavingsCents: totalLooseCents - casePriceCents,
          });
        }
      }
    }
  }

  underOrNearMsrp.sort((a, b) => a.vsMsrpPct - b.vsMsrpPct);
  venueArbitrage.sort(
    (a, b) => b.spread.discountPct - a.spread.discountPct || b.spread.absCents - a.spread.absCents
  );
  tcgLowUndercuts.sort((a, b) => b.discountPct - a.discountPct || b.savingsCents - a.savingsCents);
  postReleaseDips.sort((a, b) => {
    const aScore = a.change30dPct ?? a.change90dPct ?? a.athDrawdownPct ?? 0;
    const bScore = b.change30dPct ?? b.change90dPct ?? b.athDrawdownPct ?? 0;
    return aScore - bScore;
  });
  caseBulkDiscounts.sort((a, b) => a.caseVsBoxSpreadPct - b.caseVsBoxSpreadPct);

  return {
    underOrNearMsrp,
    venueArbitrage,
    tcgLowUndercuts,
    postReleaseDips,
    caseBulkDiscounts,
  };
}

/**
 * Formats a single box's live market telemetry as a clean Reddit / Discord Markdown table
 * with a canonical backlink so community shares drive organic referral & SEO authority.
 */
export function formatBoxRedditCitation(input: {
  name: string;
  setCode: string;
  tcgMarketCents: number | null;
  tcgLowCents: number | null;
  ebayMarketCents: number | null;
  pricePerPackCents: number | null;
  change30dPct: number | null;
  change90dPct: number | null;
  canonicalUrl: string;
}): string {
  const fmtPct = (v: number | null) =>
    v === null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
  const esc = (s: string) => s.replace(/\|/g, '\\|');
  return [
    `**${esc(input.name)} (${input.setCode.toUpperCase()})** — Live Sealed Telemetry (USD)`,
    '',
    '| Metric (USD) | Value |',
    '| :--- | ---: |',
    `| TCGplayer Market | ${formatCentsUsd(input.tcgMarketCents)} |`,
    `| TCGplayer Low Floor | ${formatCentsUsd(input.tcgLowCents)} |`,
    `| eBay Recent Sold | ${formatCentsUsd(input.ebayMarketCents)} |`,
    `| Implied $/Pack | ${formatCentsUsd(input.pricePerPackCents)} |`,
    `| 30D / 90D Trend | ${fmtPct(input.change30dPct)} / ${fmtPct(input.change90dPct)} |`,
    '',
    `Source & price chart: ${input.canonicalUrl}`,
  ].join('\n');
}

/**
 * Formats a concise Reddit / Discord Markdown table of top live sealed box deals & spreads.
 */
export function formatDealsDigestMarkdown(input: {
  msrpDeals: Array<MsrpDealSignal>;
  arbitrage: Array<VenueArbitrageSignal>;
  canonicalUrl: string;
  dateIso?: string;
}): string {
  const dateStr = input.dateIso ?? new Date().toISOString().slice(0, 10);
  const esc = (s: string) => s.replace(/\|/g, '\\|');
  const lines: string[] = [
    `**MTG Sealed Box Deals & Venue Spreads (${dateStr} · USD)**`,
    '',
  ];

  if (input.msrpDeals.length > 0) {
    lines.push('**Below / Near Launch MSRP (USD)**', '');
    lines.push('| Box | Best Live Price | Venue | MSRP | vs MSRP | $/Pack |');
    lines.push('| :--- | ---: | :--- | ---: | ---: | ---: |');
    for (const d of input.msrpDeals.slice(0, 6)) {
      const sign = d.vsMsrpPct > 0 ? '+' : '';
      const vLabel =
        d.buyVenue === 'tcg_low' ? 'TCG Low' : d.buyVenue === 'tcg_market' ? 'TCG Mkt' : 'eBay Avg';
      lines.push(
        `| ${esc(d.product.name)} | ${formatCentsUsd(d.buyCents)} | ${vLabel} | ${formatCentsUsd(d.msrpCents)} | ${sign}${d.vsMsrpPct.toFixed(1)}% | ${formatCentsUsd(d.pricePerPackCents)} |`
      );
    }
    lines.push('');
  }

  if (input.arbitrage.length > 0) {
    lines.push('**Cross-Venue Spreads (TCGplayer vs eBay Sold · USD)**', '');
    lines.push('| Product | TCG Market | eBay Sold | Cheaper Venue | Savings |');
    lines.push('| :--- | ---: | ---: | :--- | ---: |');
    for (const a of input.arbitrage.slice(0, 6)) {
      const venueLabel = a.spread.cheaperVenue === 'tcg' ? 'TCGplayer' : 'eBay';
      lines.push(
        `| ${esc(a.product.name)} | ${formatCentsUsd(a.product.latestTcgMarketCents)} | ${formatCentsUsd(a.product.latestEbayMarketCents)} | ${venueLabel} | -${a.spread.discountPct.toFixed(1)}% (${formatCentsUsd(a.spread.absCents)}) |`
      );
    }
    lines.push('');
  }

  lines.push(`Live radar & historical charts: ${input.canonicalUrl}`);
  return lines.join('\n');
}
