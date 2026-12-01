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
  if (
    /\b(gift bundle|gift edition bundle|finish line bundle|chocobo bundle)\b/i.test(name) &&
    !/\b(case|empty|sample|wrapper)\b/i.test(name)
  ) {
    if (language !== 'en' || isPreCollectorEra) return null;
    return {
      productType: 'gift_bundle',
      language: 'en',
      edition,
      packsPerUnit: hint ?? 9,
    };
  }

  // 2. Collector Ecosystem (Boxes, Cases, Packs, Omega across EN/JP/Intl)
  const isCollectorSubtype = sub === 'collector';
  const hasCollectorInName = /\bcollector\b/i.test(name);
  if (isCollectorSubtype || hasCollectorInName) {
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

  if (sub === 'play' || /\bplay booster/i.test(name)) {
    return {
      productType: 'play_box',
      language: 'en',
      edition,
      packsPerUnit: hint ?? 36,
    };
  }

  if (sub === 'set' || /\bset booster/i.test(name)) {
    return {
      productType: 'set_box',
      language: 'en',
      edition,
      packsPerUnit: hint ?? 30,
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
      packsPerUnit: hint ?? 36,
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

/**
 * Computes 1-year (365d) YoY % change using a ±21-day staleness window
 * (accommodates bi-weekly historical backfill cadence).
 */
export function computeOneYearChangePct(snapshots: SnapshotPoint[]): number | null {
  const valid = snapshots
    .filter((s) => s.marketCents > 0 && /^\d{4}-\d{2}-\d{2}$/.test(s.snapshotDate))
    .sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate));
  if (valid.length < 2) return null;
  const latest = valid[valid.length - 1];
  const p365 = findSnapshotOnOrBefore(valid, shiftIsoDate(latest.snapshotDate, -365), 21);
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
 * using only English Collector Booster Boxes with snapshots near both start and end of each year.
 */
export function computeCalendarYearPerformance(
  boxes: Array<{
    id: string;
    slug: string;
    setName: string;
    snapshots: SnapshotPoint[];
  }>,
  currentYear = new Date().getUTCFullYear()
): CalendarYearPerformance[] {
  const yearsSet = new Set<number>();
  let maxDateInDataset = '';
  for (const box of boxes) {
    for (const s of box.snapshots) {
      if (s.marketCents <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(s.snapshotDate)) continue;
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
      const inYear = box.snapshots
        .filter((s) => s.snapshotDate.startsWith(yearPrefix) && s.marketCents > 0)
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
  const cohortIdx: Record<CohortKey, number | null> = {
    all: null,
    ub: null,
    inUniverse: null,
    serialized: null,
    booster: null,
  };

  const results: CollectorBoxIndexPoint[] = [];

  for (const date of dates) {
    // Capture previous carried-forward prices before applying updates for this date
    const prevPrices = new Map(lastPrice);
    for (const b of prepared) {
      const price = b.byDate.get(date);
      if (price !== undefined) {
        lastPrice.set(b.id, price);
      }
    }

    const computeCohortStep = (
      key: CohortKey
    ): { idx: number | null; medianCents: number | null } => {
      const members = cohorts[key];
      const activePrices: number[] = [];
      let sumStepReturn = 0;
      let stepCount = 0;

      for (const m of members) {
        const curr = lastPrice.get(m.id);
        if (curr === undefined) continue;
        activePrices.push(curr);
        const prev = prevPrices.get(m.id);
        if (prev !== undefined && prev > 0) {
          sumStepReturn += (curr - prev) / prev;
          stepCount++;
        }
      }

      if (activePrices.length === 0) {
        return { idx: null, medianCents: null };
      }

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

export interface CollectorMathSummary {
  pricePerPackCents: number | null;
  tcgVsEbaySpreadCents: number | null;
  tcgVsEbaySpreadPct: number | null;
  boxVsPackSavingsPct: number | null;
  caseVsBoxSpreadPct: number | null;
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

  if (
    (salesVolume !== null && salesVolume >= 15) ||
    (salesVolume === null && lowGapRatio !== null && lowGapRatio <= 0.08)
  ) {
    return {
      tier: 'high',
      label: 'Active Liquidity',
      detail:
        salesVolume !== null
          ? `${salesVolume} recent tracked sales · tight market depth`
          : 'Tight TCG Low-to-Market spread (≤8%)',
    };
  }

  if (
    (salesVolume !== null && salesVolume >= 4) ||
    (salesVolume === null && lowGapRatio !== null && lowGapRatio <= 0.18)
  ) {
    return {
      tier: 'moderate',
      label: 'Moderate Volume',
      detail:
        salesVolume !== null
          ? `${salesVolume} recent tracked sales`
          : 'Moderate TCG Low-to-Market spread',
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

export interface TopHitsSummary {
  hitCount: number;
  top5SumCents: number;
  topNonSerializedHitCents: number | null;
  top5ToBoxRatioPct: number | null;
}

export function computeTopHitsSummary(
  topHits: Array<{ marketCents: number; isSerialized?: boolean }>,
  boxPriceCents: number | null
): TopHitsSummary | null {
  const valid = topHits
    .filter((h) => Number.isFinite(h.marketCents) && h.marketCents > 0)
    .slice(0, 5);
  if (valid.length === 0) return null;

  const top5SumCents = valid.reduce((sum, h) => sum + Math.round(h.marketCents), 0);
  const nonSerialized = valid.filter((h) => !h.isSerialized);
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
  windowDays = 90
): number[] {
  const valid = snapshots
    .filter((s) => s.marketCents > 0 && /^\d{4}-\d{2}-\d{2}$/.test(s.snapshotDate))
    .sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate));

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
  finalfantasy: ['fin', 'final fantasy'],
  chocobo: ['fin', 'final fantasy'],
  lotr: ['ltr', 'lord of the rings'],
  ltr: ['ltr', 'lord of the rings'],
  ring: ['ltr', 'lord of the rings'],
  '40k': ['40k', 'warhammer'],
  wh40k: ['40k', 'warhammer'],
  warhammer: ['40k', 'warhammer'],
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
};

export function matchesBoxQuery(
  product: {
    name: string;
    setName: string;
    setCode: string;
    serializedNote?: string | null;
  },
  rawQuery: string
): boolean {
  const cleaned = rawQuery.trim().toLowerCase();
  if (!cleaned) return true;

  const haystack = `${product.name} ${product.setName} ${product.setCode} ${
    product.serializedNote ?? ''
  }`
    .toLowerCase()
    .replace(/['’]/g, '');

  const tokens = cleaned
    .replace(/['’]/g, '')
    .split(/\s+/)
    .filter(Boolean);

  return tokens.every((token) => {
    if (haystack.includes(token)) return true;
    const aliases = SET_QUERY_ALIASES[token];
    if (aliases) {
      return aliases.some((alias) => haystack.includes(alias));
    }
    return false;
  });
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
 * packaging variants (Minimal Packaging, Hanger, Sleeved, Omega), Special Edition, and language.
 */
export function formatSiblingVariantLabel(product: {
  name: string;
  productType: SealedProductType;
  language: SealedLanguage;
  edition: SealedEdition;
}): string {
  const base = SEALED_PRODUCT_TYPE_LABELS[product.productType];
  const qualifiers: string[] = [];

  if (product.edition === 'special_edition') {
    qualifiers.push('Special Edition');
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
    qualifiers.push('International');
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
 */
export function buildTcgplayerAffiliateProductUrl(tcgplayerProductId: number): string {
  const target = `https://www.tcgplayer.com/product/${tcgplayerProductId}`;
  return `https://partner.tcgplayer.com/WyLbG3?u=${encodeURIComponent(target)}`;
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
