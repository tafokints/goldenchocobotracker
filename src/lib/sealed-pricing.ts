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
  for (const box of boxes) {
    for (const s of box.snapshots) {
      const y = Number(s.snapshotDate.slice(0, 4));
      if (y >= 2020 && y <= currentYear) yearsSet.add(y);
    }
  }
  const years = Array.from(yearsSet).sort((a, b) => b - a);
  const results: CalendarYearPerformance[] = [];

  for (const year of years) {
    const yearPrefix = `${year}-`;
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
        with1y.length > 0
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
