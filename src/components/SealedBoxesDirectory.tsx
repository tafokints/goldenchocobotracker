'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import BoxesTelemetryBento from '@/components/BoxesTelemetryBento';
import BoxSparkline from '@/components/BoxSparkline';
import TrackedAffiliateLink from '@/components/TrackedAffiliateLink';
import type { SealedLanguage, SealedProductType } from '@/db/schema';
import {
  buildEbayAffiliateSearchUrl,
  getAffiliateDisclosureShort,
} from '@/lib/affiliate';
import { toggleStarredBox, useMyBoxesEntries } from '@/lib/my-boxes-store';
import {
  buildTcgplayerAffiliateProductUrl,
  buildTcgplayerAffiliateSearchUrl,
  computeVenueSpread,
  formatCentsUsd,
  getOutOfScopeSearchHint,
  getPrintStatus,
  isBoosterBoxType,
  matchesBoxQuery,
  scoreBoxQueryMatch,
  SEALED_LANGUAGE_LABELS,
  SEALED_PRODUCT_TYPE_LABELS,
} from '@/lib/sealed-pricing';
import type { SealedProductRecord } from '@/lib/sealed-store';

export type DirectoryTypeFilter =
  | 'all'
  | 'collector_box'
  | 'booster'
  | 'gift_bundle'
  | 'collector_case'
  | 'collector_pack'
  | 'omega_box';

type LanguageFilter = 'all' | SealedLanguage;
type TagFilter = 'all' | 'starred' | 'ub' | 'serialized' | 'preorder' | 'oop' | 'spread';
type SortOption =
  | 'release_desc'
  | 'release_asc'
  | 'price_desc'
  | 'price_asc'
  | 'ebay_desc'
  | 'ebay_asc'
  | 'per_pack_asc'
  | 'per_pack_desc'
  | 'spread_desc'
  | 'change1y_desc'
  | 'change1y_asc'
  | 'change30d_desc'
  | 'change30d_asc'
  | 'change7d_desc'
  | 'change7d_asc';

const TYPE_PILLS: Array<[DirectoryTypeFilter, string]> = [
  ['collector_box', 'Collector Boxes'],
  ['booster', 'Booster Boxes'],
  ['gift_bundle', 'Gift Bundles'],
  ['collector_case', 'Sealed Cases'],
  ['collector_pack', 'Single Packs'],
  ['omega_box', 'Omega Boxes'],
  ['all', 'All SKUs'],
];

const VALID_TYPE_FILTERS = new Set<DirectoryTypeFilter>(TYPE_PILLS.map(([k]) => k));
const VALID_LANG_FILTERS = new Set<LanguageFilter>(['en', 'ja', 'other', 'all']);
const VALID_TAG_FILTERS = new Set<TagFilter>([
  'all',
  'starred',
  'ub',
  'serialized',
  'preorder',
  'oop',
  'spread',
]);
const VALID_SORTS = new Set<SortOption>([
  'release_desc',
  'release_asc',
  'price_desc',
  'price_asc',
  'ebay_desc',
  'ebay_asc',
  'per_pack_asc',
  'per_pack_desc',
  'spread_desc',
  'change1y_desc',
  'change1y_asc',
  'change30d_desc',
  'change30d_asc',
  'change7d_desc',
  'change7d_asc',
]);

const MAX_COMPARE = 4;

interface SealedBoxesDirectoryProps {
  products: SealedProductRecord[];
  onOpenMyBoxes?: () => void;
}

function matchesTypeFilter(productType: SealedProductType, filter: DirectoryTypeFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'booster') return isBoosterBoxType(productType);
  return productType === filter;
}

function hasActionableSpread(
  p: SealedProductRecord,
  todayIso = new Date().toISOString().slice(0, 10)
): boolean {
  if (p.releaseDate && p.releaseDate > todayIso) return false;
  const spread = computeVenueSpread({
    tcgMarketCents: p.latestTcgMarketCents,
    ebayMarketCents: p.latestEbayMarketCents,
    salesVolume: p.latestSalesVolume,
    productType: p.productType,
  });
  return Boolean(spread?.isActionable);
}

function compareNullableNum(
  a: number | null,
  b: number | null,
  direction: 'asc' | 'desc',
  fallbackNameA: string,
  fallbackNameB: string
): number {
  if (a === null && b === null) return fallbackNameA.localeCompare(fallbackNameB);
  if (a === null) return 1;
  if (b === null) return -1;
  return direction === 'asc' ? a - b : b - a;
}

function DeltaBadge({ pct }: { pct: number | null }) {
  if (pct === null || !Number.isFinite(pct)) {
    return <span className="text-chocobo-light/40">—</span>;
  }
  const positive = pct > 0;
  const negative = pct < 0;
  const cls = positive
    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
    : negative
      ? 'bg-rose-500/15 text-rose-300 border-rose-400/30'
      : 'bg-white/5 text-chocobo-light/70 border-white/15';
  const sign = positive ? '+' : '';
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-xs font-medium tabular-nums ${cls}`}
    >
      {sign}
      {pct.toFixed(1)}%
    </span>
  );
}

function SpreadSubBadge({ product }: { product: SealedProductRecord }) {
  const spread = computeVenueSpread({
    tcgMarketCents: product.latestTcgMarketCents,
    ebayMarketCents: product.latestEbayMarketCents,
    salesVolume: product.latestSalesVolume,
    productType: product.productType,
  });
  if (!spread || !spread.isActionable) return null;

  const tcgCheaper = spread.cheaperVenue === 'tcg';
  return (
    <div
      className={`mt-0.5 text-[10px] font-medium tabular-nums ${
        tcgCheaper ? 'text-emerald-300' : 'text-sky-300'
      }`}
      title={
        tcgCheaper
          ? `TCGplayer Market is ${formatCentsUsd(spread.absCents)} (${spread.discountPct.toFixed(1)}%) below eBay Sold`
          : `eBay Sold is ${formatCentsUsd(spread.absCents)} (${spread.discountPct.toFixed(1)}%) below TCGplayer Market`
      }
    >
      {tcgCheaper
        ? `TCG -${formatCentsUsd(spread.absCents)}`
        : `eBay -${formatCentsUsd(spread.absCents)}`}
    </div>
  );
}

export default function SealedBoxesDirectory({
  products,
  onOpenMyBoxes,
}: SealedBoxesDirectoryProps) {
  const [typeFilter, setTypeFilter] = useState<DirectoryTypeFilter>('collector_box');
  const [langFilter, setLangFilter] = useState<LanguageFilter>('en');
  const [tagFilter, setTagFilter] = useState<TagFilter>('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('price_desc');
  const [compareSlugs, setCompareSlugs] = useState<string[]>([]);
  const urlHydratedRef = useRef(false);

  const myBoxes = useMyBoxesEntries();
  const starredSet = useMemo(() => new Set(myBoxes.map((m) => m.slug)), [myBoxes]);

  // Hydrate initial filter/sort state from URL query params on mount & browser back/forward
  useEffect(() => {
    const applyFromLocation = () => {
      const params = new URLSearchParams(window.location.search);
      const t = params.get('type') as DirectoryTypeFilter | null;
      const l = params.get('lang') as LanguageFilter | null;
      const tag = params.get('tag') as TagFilter | null;
      const s = params.get('sort') as SortOption | null;
      const q = params.get('q');

      setTypeFilter(t && VALID_TYPE_FILTERS.has(t) ? t : 'collector_box');
      setLangFilter(l && VALID_LANG_FILTERS.has(l) ? l : 'en');
      const resolvedTag: TagFilter =
        tag && VALID_TAG_FILTERS.has(tag)
          ? tag
          : params.get('spread') === '1'
            ? 'spread'
            : 'all';
      setTagFilter(resolvedTag);
      setSortBy(s && VALID_SORTS.has(s) ? s : 'price_desc');
      setSearch(q ?? '');
      urlHydratedRef.current = true;
    };

    applyFromLocation();
    window.addEventListener('popstate', applyFromLocation);
    return () => window.removeEventListener('popstate', applyFromLocation);
  }, []);

  // Keep URL query params synced without triggering full RSC navigation reloads
  useEffect(() => {
    if (!urlHydratedRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);

    if (typeFilter === 'collector_box') params.delete('type');
    else params.set('type', typeFilter);

    if (langFilter === 'en') params.delete('lang');
    else params.set('lang', langFilter);

    if (tagFilter === 'all') params.delete('tag');
    else params.set('tag', tagFilter);
    params.delete('spread');

    if (sortBy === 'price_desc') params.delete('sort');
    else params.set('sort', sortBy);

    const cleanQ = search.trim();
    if (!cleanQ) params.delete('q');
    else params.set('q', cleanQ);

    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
    const currUrl = `${window.location.pathname}${window.location.search}`;
    if (nextUrl !== currUrl) {
      window.history.replaceState(null, '', nextUrl);
    }
  }, [typeFilter, langFilter, tagFilter, sortBy, search]);

  const toggleCompare = (slug: string) => {
    setCompareSlugs((prev) => {
      if (prev.includes(slug)) {
        return prev.filter((s) => s !== slug);
      }
      if (prev.length >= MAX_COMPARE) return prev;
      return [...prev, slug];
    });
  };

  // Top KPI strip adapts cleanly between Collector Boxes and Booster Boxes (excluding future pre-orders)
  const kpis = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const isReleased = (releaseDate: string | null) => !releaseDate || releaseDate <= todayIso;
    const hasPostReleaseAge = (releaseDate: string | null, minDays: number) => {
      if (!releaseDate || !/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) return true;
      if (releaseDate > todayIso) return false;
      const ageDays =
        (Date.parse(`${todayIso}T00:00:00Z`) - Date.parse(`${releaseDate}T00:00:00Z`)) / 86_400_000;
      return ageDays >= minDays;
    };

    const viewingBooster = typeFilter === 'booster';
    const benchmarkBoxes = products.filter((p) =>
      viewingBooster
        ? isBoosterBoxType(p.productType) && p.language === 'en' && isReleased(p.releaseDate)
        : p.productType === 'collector_box' && p.language === 'en' && isReleased(p.releaseDate)
    );
    const fallbackBoxes =
      benchmarkBoxes.length > 0
        ? benchmarkBoxes
        : products.filter(
            (p) =>
              p.productType === 'collector_box' &&
              p.language === 'en' &&
              isReleased(p.releaseDate)
          );
    const isBoosterBenchmark = viewingBooster && benchmarkBoxes.length > 0;

    const pricedValues = fallbackBoxes
      .map((p) => p.latestTcgMarketCents ?? p.latestEbayMarketCents)
      .filter((v): v is number => v !== null)
      .sort((a, b) => a - b);

    const avgBoxCents =
      pricedValues.length > 0
        ? Math.round(pricedValues.reduce((acc, v) => acc + v, 0) / pricedValues.length)
        : null;

    const medianBoxCents =
      pricedValues.length > 0
        ? pricedValues.length % 2 === 1
          ? pricedValues[Math.floor(pricedValues.length / 2)]
          : Math.round(
              (pricedValues[pricedValues.length / 2 - 1] +
                pricedValues[pricedValues.length / 2]) /
                2
            )
        : null;

    const pickMovers = (
      windowLabel: '30D' | '90D' | '1Y',
      minAgeDays: number,
      getter: (p: SealedProductRecord) => number | null | undefined
    ) => {
      const candidates = fallbackBoxes
        .filter((p) => hasPostReleaseAge(p.releaseDate, minAgeDays))
        .map((p) => ({ product: p, pct: getter(p) ?? null }))
        .filter((item): item is { product: SealedProductRecord; pct: number } => item.pct !== null);
      if (candidates.length === 0) return null;
      const topGainer = candidates.reduce((best, cur) => (cur.pct > best.pct ? cur : best));
      const topDip = candidates.reduce((worst, cur) => (cur.pct < worst.pct ? cur : worst));
      return { windowLabel, topGainer, topDip };
    };

    const movers =
      pickMovers('30D', 30, (p) => p.change30dPct) ??
      pickMovers('90D', 90, (p) => p.change90dPct) ??
      pickMovers('1Y', 365, (p) => p.change1yPct);

    const enCollectorBoxes = products.filter(
      (p) => p.productType === 'collector_box' && p.language === 'en'
    );
    const enCollectorCount = enCollectorBoxes.length;
    const enBoosterCount = products.filter(
      (p) => isBoosterBoxType(p.productType) && p.language === 'en'
    ).length;
    const ubBoxCount = enCollectorBoxes.filter((p) => p.isUniversesBeyond).length;
    const serializedBoxCount = enCollectorBoxes.filter((p) => p.hasSerializedCards).length;

    const activeWindowLabel = movers?.windowLabel ?? '30D';
    const minAgeForActive = activeWindowLabel === '30D' ? 30 : activeWindowLabel === '90D' ? 90 : 365;
    const deltaValues = fallbackBoxes
      .filter((p) => hasPostReleaseAge(p.releaseDate, minAgeForActive))
      .map((p) =>
        activeWindowLabel === '30D'
          ? p.change30dPct
          : activeWindowLabel === '1Y'
            ? (p.change1yPct ?? null)
            : p.change90dPct
      )
      .filter((v): v is number => v !== null && Number.isFinite(v));

    return {
      totalSkus: products.length,
      enCollectorCount,
      enBoosterCount,
      ubBoxCount,
      serializedBoxCount,
      pricedValues,
      deltaValues,
      benchmarkLabel: isBoosterBenchmark ? 'Avg. Booster Box' : 'Avg. Collector Box',
      avgBoxCents,
      medianBoxCents,
      moverWindow: activeWindowLabel,
      topGainer: movers?.topGainer ?? null,
      topDip: movers?.topDip ?? null,
    };
  }, [products, typeFilter]);

  const availableLanguages = useMemo(() => {
    const present = new Set<SealedLanguage>();
    for (const p of products) {
      present.add(p.language);
    }
    if (langFilter !== 'all') {
      present.add(langFilter);
    }
    const ordered = (Object.keys(SEALED_LANGUAGE_LABELS) as SealedLanguage[]).filter((lang) =>
      present.has(lang)
    );
    return ordered.length > 0 ? ordered : (['en'] as SealedLanguage[]);
  }, [products, langFilter]);

  const langScopedProducts = useMemo(() => {
    if (langFilter === 'all' || tagFilter === 'starred') return products;
    return products.filter((p) => p.language === langFilter);
  }, [products, langFilter, tagFilter]);

  const typeCounts = useMemo(() => {
    const counts: Record<DirectoryTypeFilter, number> = {
      all: langScopedProducts.length,
      collector_box: 0,
      booster: 0,
      gift_bundle: 0,
      collector_case: 0,
      collector_pack: 0,
      omega_box: 0,
    };
    for (const p of langScopedProducts) {
      if (isBoosterBoxType(p.productType)) {
        counts.booster++;
      } else {
        counts[p.productType]++;
      }
    }
    return counts;
  }, [langScopedProducts]);

  const visibleTypePills = useMemo(
    () => TYPE_PILLS.filter(([key]) => typeCounts[key] > 0 || key === typeFilter),
    [typeCounts, typeFilter]
  );

  const handleLangChange = (nextLang: LanguageFilter) => {
    setLangFilter(nextLang);
    if (typeFilter !== 'all') {
      const nextScoped =
        nextLang === 'all' ? products : products.filter((p) => p.language === nextLang);
      if (!nextScoped.some((p) => matchesTypeFilter(p.productType, typeFilter))) {
        setTypeFilter('all');
      }
    }
  };

  const toggleSort = (descOption: SortOption, ascOption: SortOption) => {
    setSortBy((current) => (current === descOption ? ascOption : descOption));
  };

  const hasNonDefaultFilters =
    typeFilter !== 'collector_box' ||
    langFilter !== 'en' ||
    tagFilter !== 'all' ||
    sortBy !== 'price_desc' ||
    search.trim() !== '';

  const resetFilters = () => {
    setTypeFilter('collector_box');
    setLangFilter('en');
    setTagFilter('all');
    setSearch('');
    setSortBy('price_desc');
  };

  const filtered = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const list = langScopedProducts.filter((p) => {
      if (tagFilter !== 'starred' && !matchesTypeFilter(p.productType, typeFilter)) return false;
      if (tagFilter === 'starred' && !starredSet.has(p.slug)) return false;
      if (tagFilter === 'ub' && !p.isUniversesBeyond) return false;
      if (tagFilter === 'serialized' && !p.hasSerializedCards) return false;
      if (tagFilter === 'preorder' && getPrintStatus(p.releaseDate, todayIso) !== 'pre_release') {
        return false;
      }
      if (tagFilter === 'oop' && getPrintStatus(p.releaseDate, todayIso) !== 'out_of_print') {
        return false;
      }
      if (tagFilter === 'spread' && !hasActionableSpread(p, todayIso)) return false;
      if (search && !matchesBoxQuery(p, search)) return false;
      return true;
    });

    const primaryPrice = (p: SealedProductRecord) =>
      p.latestTcgMarketCents ?? p.latestEbayMarketCents ?? null;
    const perPackPrice = (p: SealedProductRecord) => {
      const pr = primaryPrice(p);
      return pr && p.packsPerUnit > 0 ? Math.round(pr / p.packsPerUnit) : null;
    };
    const absSpreadPct = (p: SealedProductRecord) => {
      if (p.releaseDate && p.releaseDate > todayIso) return null;
      const sp = computeVenueSpread({
        tcgMarketCents: p.latestTcgMarketCents,
        ebayMarketCents: p.latestEbayMarketCents,
        salesVolume: p.latestSalesVolume,
        productType: p.productType,
      });
      return sp?.isActionable ? sp.discountPct : null;
    };
    const cleanQuery = search.trim();
    const queryTier = (p: SealedProductRecord) =>
      cleanQuery ? (scoreBoxQueryMatch(p, cleanQuery) >= 750 ? 1 : 0) : 0;
    const typeTieRank = (t: SealedProductType): number => {
      if (t === 'collector_box') return 0;
      if (isBoosterBoxType(t)) return 1;
      if (t === 'gift_bundle') return 2;
      if (t === 'collector_case') return 3;
      if (t === 'omega_box') return 4;
      return 5;
    };

    return [...list].sort((a, b) => {
      if (cleanQuery && sortBy === 'price_desc') {
        const tierDiff = queryTier(b) - queryTier(a);
        if (tierDiff !== 0) return tierDiff;
      }
      switch (sortBy) {
        case 'price_desc':
          return compareNullableNum(primaryPrice(a), primaryPrice(b), 'desc', a.name, b.name);
        case 'price_asc':
          return compareNullableNum(primaryPrice(a), primaryPrice(b), 'asc', a.name, b.name);
        case 'ebay_desc':
          return compareNullableNum(
            a.latestEbayMarketCents,
            b.latestEbayMarketCents,
            'desc',
            a.name,
            b.name
          );
        case 'ebay_asc':
          return compareNullableNum(
            a.latestEbayMarketCents,
            b.latestEbayMarketCents,
            'asc',
            a.name,
            b.name
          );
        case 'per_pack_desc':
          return compareNullableNum(perPackPrice(a), perPackPrice(b), 'desc', a.name, b.name);
        case 'per_pack_asc':
          return compareNullableNum(perPackPrice(a), perPackPrice(b), 'asc', a.name, b.name);
        case 'spread_desc':
          return compareNullableNum(absSpreadPct(a), absSpreadPct(b), 'desc', a.name, b.name);
        case 'change1y_desc':
          return compareNullableNum(
            a.change1yPct ?? null,
            b.change1yPct ?? null,
            'desc',
            a.name,
            b.name
          );
        case 'change1y_asc':
          return compareNullableNum(
            a.change1yPct ?? null,
            b.change1yPct ?? null,
            'asc',
            a.name,
            b.name
          );
        case 'change30d_desc':
          return compareNullableNum(a.change30dPct, b.change30dPct, 'desc', a.name, b.name);
        case 'change30d_asc':
          return compareNullableNum(a.change30dPct, b.change30dPct, 'asc', a.name, b.name);
        case 'change7d_desc':
          return compareNullableNum(a.change7dPct, b.change7dPct, 'desc', a.name, b.name);
        case 'change7d_asc':
          return compareNullableNum(a.change7dPct, b.change7dPct, 'asc', a.name, b.name);
        case 'release_asc': {
          const da = a.releaseDate;
          const db = b.releaseDate;
          if (!da && !db) return a.name.localeCompare(b.name);
          if (!da) return 1;
          if (!db) return -1;
          const cmp = da.localeCompare(db);
          if (cmp !== 0) return cmp;
          const tr = typeTieRank(a.productType) - typeTieRank(b.productType);
          return tr !== 0 ? tr : a.name.localeCompare(b.name);
        }
        case 'release_desc':
        default: {
          const da = a.releaseDate;
          const db = b.releaseDate;
          if (!da && !db) return a.name.localeCompare(b.name);
          if (!da) return 1;
          if (!db) return -1;
          const cmp = db.localeCompare(da);
          if (cmp !== 0) return cmp;
          const tr = typeTieRank(a.productType) - typeTieRank(b.productType);
          return tr !== 0 ? tr : a.name.localeCompare(b.name);
        }
      }
    });
  }, [langScopedProducts, typeFilter, tagFilter, search, sortBy, starredSet]);

  const crossScopeMatchCount = useMemo(() => {
    const q = search.trim();
    if (!q || filtered.length > 0) return 0;
    return products.filter((p) => matchesBoxQuery(p, q)).length;
  }, [products, search, filtered.length]);

  const outOfScopeHint = useMemo(
    () => (filtered.length === 0 && search.trim() ? getOutOfScopeSearchHint(search) : null),
    [filtered.length, search]
  );

  const mobileDeltaContext = useMemo(() => {
    if (sortBy === 'change7d_desc' || sortBy === 'change7d_asc') {
      return { label: '7D', getter: (p: SealedProductRecord) => p.change7dPct };
    }
    if (sortBy === 'change1y_desc' || sortBy === 'change1y_asc') {
      return { label: '1Y', getter: (p: SealedProductRecord) => p.change1yPct ?? null };
    }
    return {
      label: '30D',
      getter: (p: SealedProductRecord) => p.change30dPct ?? null,
    };
  }, [sortBy]);

  const renderSortHeader = (
    label: string,
    descOption: SortOption,
    ascOption: SortOption,
    thClassName: string
  ) => {
    const isDesc = sortBy === descOption;
    const isAsc = sortBy === ascOption;
    const active = isDesc || isAsc;
    return (
      <th
        className={thClassName}
        aria-sort={isDesc ? 'descending' : isAsc ? 'ascending' : 'none'}
      >
        <button
          type="button"
          onClick={() => toggleSort(descOption, ascOption)}
          className={`inline-flex items-center justify-end gap-1 uppercase tracking-wider transition-colors cursor-pointer ${
            active ? 'text-chocobo-gold' : 'text-chocobo-light/55 hover:text-chocobo-light'
          }`}
        >
          <span>{label}</span>
          <span aria-hidden="true" className="text-[10px]">
            {isDesc ? '↓' : isAsc ? '↑' : '↕'}
          </span>
        </button>
      </th>
    );
  };

  const hasPreorders = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    return products.some((p) => getPrintStatus(p.releaseDate, todayIso) === 'pre_release');
  }, [products]);

  const tagChips: Array<[TagFilter, string]> = [
    ['all', 'All'],
    ['starred', starredSet.size > 0 ? `★ Watchlist (${starredSet.size})` : '★ Watchlist'],
    ['ub', 'Universes Beyond'],
    ['serialized', 'Serialized'],
    ...(hasPreorders ? ([['preorder', 'Pre-Order']] as Array<[TagFilter, string]>) : []),
    ['oop', 'Out of Print'],
    ['spread', 'Venue Spread ≥5%'],
  ];

  const compareHref = `/boxes/compare?boxes=${encodeURIComponent(compareSlugs.join(','))}`;
  const disclosureShort = getAffiliateDisclosureShort(['TCGplayer', 'eBay']);

  const getRowBuyUrls = (p: SealedProductRecord) => {
    const suffix =
      p.productType === 'collector_box' || isBoosterBoxType(p.productType)
        ? ' -empty -case -pack'
        : p.productType === 'gift_bundle'
          ? ' -empty -case'
          : '';
    const tcgHref = p.tcgplayerProductId
      ? buildTcgplayerAffiliateProductUrl(p.tcgplayerProductId, { subId1: 'dir-row' })
      : buildTcgplayerAffiliateSearchUrl(p.name, { subId1: 'dir-row' });
    const ebayHref = buildEbayAffiliateSearchUrl(`MTG ${p.name}${suffix}`, {
      customId: `dir-${p.slug.slice(0, 54)}`,
    });
    return { tcgHref, ebayHref };
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Precision 4-Card Bento Telemetry Deck */}
      <BoxesTelemetryBento
        totalSkus={kpis.totalSkus}
        enCollectorCount={kpis.enCollectorCount}
        enBoosterCount={kpis.enBoosterCount}
        ubBoxCount={kpis.ubBoxCount}
        serializedBoxCount={kpis.serializedBoxCount}
        benchmarkLabel={kpis.benchmarkLabel}
        avgBoxCents={kpis.avgBoxCents}
        medianBoxCents={kpis.medianBoxCents}
        pricedValues={kpis.pricedValues}
        deltaValues={kpis.deltaValues}
        moverWindow={kpis.moverWindow}
        topGainer={kpis.topGainer}
        topDip={kpis.topDip}
      />

      {/* Filter & Search Bar */}
      <section className="neon-bento rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-2.5 sm:gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by set, code, or alias (e.g. FF, LOTR, MH3, Bloomburrow)…"
            aria-label="Filter sealed boxes"
            className="neon-recessed flex-1 rounded-xl px-3.5 py-2 text-base sm:text-sm text-white placeholder:text-chocobo-muted/65 focus:border-chocobo-gold focus:outline-none"
          />

          <div className="grid grid-cols-2 gap-2 md:flex md:items-center">
            <select
              value={langFilter}
              onChange={(e) => handleLangChange(e.target.value as LanguageFilter)}
              aria-label="Filter by language"
              className="neon-recessed w-full md:w-auto rounded-xl px-3 py-2 text-base sm:text-sm text-white focus:border-chocobo-gold focus:outline-none"
            >
              {availableLanguages.map((lang) => (
                <option key={lang} value={lang}>
                  {SEALED_LANGUAGE_LABELS[lang]}
                </option>
              ))}
              <option value="all">All Languages</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              aria-label="Sort boxes"
              className="neon-recessed w-full md:w-auto rounded-xl px-3 py-2 text-base sm:text-sm text-white focus:border-chocobo-gold focus:outline-none"
            >
              <option value="price_desc">Price ↓</option>
              <option value="price_asc">Price ↑</option>
              <option value="per_pack_asc">Per Pack ↑</option>
              <option value="per_pack_desc">Per Pack ↓</option>
              <option value="spread_desc">Spread % ↓</option>
              <option value="ebay_desc">eBay ↓</option>
              <option value="ebay_asc">eBay ↑</option>
              <option value="change1y_desc">1Y ↓</option>
              <option value="change1y_asc">1Y ↑</option>
              <option value="change30d_desc">30D ↓</option>
              <option value="change30d_asc">30D ↑</option>
              <option value="change7d_desc">7D ↓</option>
              <option value="change7d_asc">7D ↑</option>
              <option value="release_desc">Newest</option>
              <option value="release_asc">Oldest</option>
            </select>
          </div>
        </div>

        {/* Type Pills + Right-Edge Mobile Scroll Fade */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="relative min-w-0 flex-1">
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto flex-nowrap pb-0.5 pr-6 sm:pr-0">
              {visibleTypePills.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTypeFilter(key)}
                  className={`shrink-0 whitespace-nowrap min-h-[36px] rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                    typeFilter === key
                      ? 'border-transparent neon-pill-ember'
                      : 'border-white/[0.08] bg-white/[0.03] text-chocobo-muted hover:border-white/20 hover:text-white'
                  }`}
                >
                  {label}{' '}
                  <span className="font-mono text-[10px] opacity-80">({typeCounts[key]})</span>
                </button>
              ))}
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-chocobo-surface to-transparent sm:hidden"
            />
          </div>
          <div className="flex items-center gap-2.5 font-mono text-[11px] text-chocobo-muted tabular-nums shrink-0">
            <span>
              {filtered.length}/{typeCounts.all} SKUs
            </span>
            {hasNonDefaultFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="text-chocobo-gold hover:underline cursor-pointer"
              >
                Reset
              </button>
            ) : null}
          </div>
        </div>

        {/* Quick Tag Filter Chips */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
          <div className="flex flex-wrap items-center gap-1.5">
            {tagChips.map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTagFilter(key)}
                className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  tagFilter === key
                    ? 'border-chocobo-gold/60 bg-chocobo-gold/15 text-white'
                    : 'border-white/[0.07] bg-white/[0.02] text-chocobo-muted hover:border-white/20 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {starredSet.size > 0 && onOpenMyBoxes ? (
            <button
              type="button"
              onClick={onOpenMyBoxes}
              className="text-xs font-medium text-sky-300 hover:underline cursor-pointer"
            >
              Open My Boxes P&amp;L ({starredSet.size}) →
            </button>
          ) : null}
        </div>
      </section>

      {/* Proximate FTC Affiliate Disclosure for Directory Quick-Buy Links */}
      <aside
        aria-label="Affiliate disclosure"
        className="neon-recessed flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-[11px] text-chocobo-muted"
      >
        <span>{disclosureShort}</span>
        <div className="flex items-center gap-3 font-mono text-[11px] shrink-0">
          <Link href="/boxes/deals" className="text-chocobo-gold hover:underline">
            Deals &amp; Spreads →
          </Link>
          <Link href="/boxes/sets" className="text-white/80 hover:text-chocobo-gold">
            58 Set Hubs →
          </Link>
        </div>
      </aside>

      {/* Desktop Table */}
      <section className="neon-bento hidden md:block overflow-x-auto rounded-2xl">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-white/[0.07] font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
              <th
                className="py-3 pl-3 pr-1 w-16 text-center"
                title="Star to Watchlist or select up to 4 boxes to compare"
              >
                ★ / Cmp
              </th>
              <th className="py-3 pl-2 pr-3">Product / Set</th>
              {renderSortHeader('TCGplayer', 'price_desc', 'price_asc', 'px-3 py-3 text-right')}
              {renderSortHeader('eBay Sold', 'ebay_desc', 'ebay_asc', 'px-3 py-3 text-right')}
              {renderSortHeader('Per Pack', 'per_pack_desc', 'per_pack_asc', 'px-3 py-3 text-right')}
              {renderSortHeader('7D', 'change7d_desc', 'change7d_asc', 'px-2.5 py-3 text-right')}
              {renderSortHeader('30D', 'change30d_desc', 'change30d_asc', 'px-2.5 py-3 text-right')}
              {renderSortHeader('1Y', 'change1y_desc', 'change1y_asc', 'px-2.5 py-3 text-right')}
              <th className="px-3 py-3 text-right">90D Trend</th>
              {renderSortHeader('Release', 'release_desc', 'release_asc', 'py-3 pl-2.5 pr-4 text-right')}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {filtered.map((p) => {
              const primary = p.latestTcgMarketCents ?? p.latestEbayMarketCents;
              const perPack =
                primary && p.packsPerUnit > 0 ? Math.round(primary / p.packsPerUnit) : null;
              const isSelected = compareSlugs.includes(p.slug);
              const isStarred = starredSet.has(p.slug);
              const compareDisabled = !isSelected && compareSlugs.length >= MAX_COMPARE;

              return (
                <tr
                  key={p.id}
                  className={`transition-colors ${
                    isSelected ? 'bg-chocobo-gold/[0.08]' : 'hover:bg-chocobo-gold/[0.04]'
                  }`}
                >
                  <td className="py-3 pl-3 pr-1 text-center">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => toggleStarredBox(p.slug)}
                        aria-pressed={isStarred}
                        aria-label={
                          isStarred
                            ? `Remove ${p.name} from My Boxes watchlist`
                            : `Add ${p.name} to My Boxes watchlist`
                        }
                        title={isStarred ? 'In My Boxes watchlist' : 'Add to My Boxes watchlist'}
                        className={`inline-flex h-6 w-6 items-center justify-center rounded transition-colors cursor-pointer text-sm ${
                          isStarred
                            ? 'text-chocobo-gold'
                            : 'text-chocobo-light/30 hover:text-chocobo-gold/80'
                        }`}
                      >
                        {isStarred ? '★' : '☆'}
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleCompare(p.slug)}
                        disabled={compareDisabled}
                        aria-pressed={isSelected}
                        aria-label={
                          isSelected
                            ? `Remove ${p.name} from compare`
                            : `Add ${p.name} to compare`
                        }
                        className={`inline-flex h-5 w-5 items-center justify-center rounded border text-[11px] font-bold transition-colors ${
                          isSelected
                            ? 'border-chocobo-gold bg-chocobo-gold text-chocobo-dark cursor-pointer'
                            : compareDisabled
                              ? 'border-white/10 bg-white/5 text-white/20 cursor-not-allowed'
                              : 'border-chocobo-gold/35 bg-chocobo-dark/70 text-transparent hover:border-chocobo-gold cursor-pointer'
                        }`}
                      >
                        ✓
                      </button>
                    </div>
                  </td>

                  <td className="py-3 pl-2 pr-3">
                    <Link href={`/boxes/${p.slug}`} className="flex items-center gap-3 group">
                      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-chocobo-gold/20 bg-chocobo-dark/80 flex items-center justify-center">
                        {p.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={p.imageUrl}
                            alt={p.name}
                            loading="lazy"
                            className="h-full w-full object-contain p-0.5"
                          />
                        ) : (
                          <span className="text-[10px] font-mono text-chocobo-gold/60">
                            {p.setCode}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-medium text-chocobo-light group-hover:text-chocobo-gold transition-colors truncate max-w-sm lg:max-w-md">
                          {p.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-chocobo-light/55">
                          <span className="font-mono text-chocobo-gold/80">{p.setCode}</span>
                          <span>·</span>
                          <span>
                            {SEALED_PRODUCT_TYPE_LABELS[p.productType]} ({p.packsPerUnit}p)
                          </span>
                          {p.edition === 'special_edition' ? (
                            <span className="rounded border border-amber-400/35 bg-amber-400/10 px-1.5 py-0.5 text-[10px] text-amber-200">
                              Holiday SE
                            </span>
                          ) : null}
                          {getPrintStatus(p.releaseDate) === 'pre_release' ? (
                            <span className="rounded border border-sky-400/35 bg-sky-400/15 px-1.5 py-0.5 text-[10px] text-sky-200">
                              Pre-Release
                            </span>
                          ) : null}
                          {p.language !== 'en' ? (
                            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-chocobo-light/80">
                              {SEALED_LANGUAGE_LABELS[p.language]}
                            </span>
                          ) : null}
                          {p.isUniversesBeyond ? (
                            <span className="rounded border border-orange-400/30 bg-orange-400/10 px-1.5 py-0.5 text-[10px] text-orange-200">
                              UB
                            </span>
                          ) : null}
                          {p.hasSerializedCards ? (
                            <span className="rounded border border-purple-400/30 bg-purple-400/10 px-1.5 py-0.5 text-[10px] text-purple-200">
                              Serialized
                            </span>
                          ) : null}
                          {p.trackerSlug ? (
                            <span className="rounded border border-chocobo-gold/30 bg-chocobo-gold/10 px-1.5 py-0.5 text-[10px] text-chocobo-gold">
                              Tracker
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </Link>
                  </td>

                  <td className="px-3 py-3 text-right tabular-nums">
                    <div className="font-semibold text-white">
                      {formatCentsUsd(p.latestTcgMarketCents)}
                    </div>
                    <div className="mt-0.5 flex items-center justify-end gap-1.5">
                      {p.latestTcgLowCents ? (
                        <span
                          className={`text-[10px] ${
                            p.latestTcgMarketCents && p.latestTcgLowCents > p.latestTcgMarketCents
                              ? 'text-amber-300'
                              : 'text-sky-300/80'
                          }`}
                        >
                          {p.latestTcgMarketCents && p.latestTcgLowCents > p.latestTcgMarketCents
                            ? `Ask ${formatCentsUsd(p.latestTcgLowCents)}`
                            : `Low ${formatCentsUsd(p.latestTcgLowCents)}`}
                        </span>
                      ) : null}
                      <TrackedAffiliateLink
                        href={getRowBuyUrls(p).tcgHref}
                        merchant="tcgplayer"
                        placement="dir-row"
                        slug={p.slug}
                        setCode={p.setCode}
                        productType={p.productType}
                        priceCents={p.latestTcgLowCents ?? p.latestTcgMarketCents}
                        aria-label={`Buy ${p.name} on TCGplayer (paid link)`}
                        className="rounded border border-chocobo-gold/35 bg-chocobo-gold/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-chocobo-gold hover:bg-chocobo-gold/25 transition-colors"
                      >
                        TCG ↗
                      </TrackedAffiliateLink>
                    </div>
                  </td>

                  <td className="px-3 py-3 text-right tabular-nums">
                    <div className="text-emerald-300">{formatCentsUsd(p.latestEbayMarketCents)}</div>
                    <div className="mt-0.5 flex items-center justify-end gap-1.5">
                      <SpreadSubBadge product={p} />
                      <TrackedAffiliateLink
                        href={getRowBuyUrls(p).ebayHref}
                        merchant="ebay"
                        placement="dir-row"
                        slug={p.slug}
                        setCode={p.setCode}
                        productType={p.productType}
                        priceCents={p.latestEbayMarketCents}
                        aria-label={`Shop ${p.name} on eBay (paid link)`}
                        className="rounded border border-emerald-400/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                      >
                        eBay ↗
                      </TrackedAffiliateLink>
                    </div>
                  </td>

                  <td className="px-3 py-3 text-right text-chocobo-light/75 tabular-nums">
                    {formatCentsUsd(perPack)}
                  </td>

                  <td className="px-2.5 py-3 text-right">
                    <DeltaBadge pct={p.change7dPct} />
                  </td>
                  <td className="px-2.5 py-3 text-right">
                    <DeltaBadge pct={p.change30dPct} />
                  </td>
                  <td className="px-2.5 py-3 text-right">
                    <DeltaBadge pct={p.change1yPct ?? null} />
                  </td>

                  <td className="px-3 py-3 text-right">
                    <Link
                      href={`/boxes/${p.slug}`}
                      aria-label={`View price chart for ${p.name}`}
                      className="inline-flex items-center justify-end"
                    >
                      <BoxSparkline points={p.sparklineCents} />
                    </Link>
                  </td>

                  <td className="py-3 pl-2.5 pr-4 text-right text-xs text-chocobo-light/55 tabular-nums whitespace-nowrap">
                    {p.releaseDate ?? '—'}
                  </td>
                </tr>
              );
            })}

            {filtered.length === 0 ? (
              <tr>
                <td colSpan={10} className="py-10 px-4 text-center text-sm text-chocobo-light/65 space-y-2.5">
                  <div>
                    {tagFilter === 'starred'
                      ? 'No boxes in your watchlist yet — click ☆ on any row to star boxes.'
                      : 'No sealed products match your current filters.'}
                  </div>
                  {crossScopeMatchCount > 0 ? (
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          setTypeFilter('all');
                          setLangFilter('all');
                          setTagFilter('all');
                        }}
                        className="inline-flex items-center rounded-full neon-pill-ember px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
                      >
                        Show {crossScopeMatchCount} matching {crossScopeMatchCount === 1 ? 'SKU' : 'SKUs'} across all types &amp; languages →
                      </button>
                    </div>
                  ) : null}
                  {outOfScopeHint ? (
                    <div className="mx-auto max-w-xl rounded-lg border border-amber-400/25 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200/90">
                      {outOfScopeHint}
                    </div>
                  ) : null}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>

      {/* Mobile Cards */}
      <section className="md:hidden space-y-3">
        {filtered.map((p) => {
          const primary = p.latestTcgMarketCents ?? p.latestEbayMarketCents;
          const perPack =
            primary && p.packsPerUnit > 0 ? Math.round(primary / p.packsPerUnit) : null;
          const isSelected = compareSlugs.includes(p.slug);
          const isStarred = starredSet.has(p.slug);
          const compareDisabled = !isSelected && compareSlugs.length >= MAX_COMPARE;

          return (
            <div
              key={p.id}
              className={`neon-bento rounded-2xl p-3.5 transition-colors ${
                isSelected ? 'ring-1 ring-chocobo-gold/60 bg-chocobo-gold/[0.06]' : ''
              }`}
            >
              <div className="flex items-start gap-3">
                <Link
                  href={`/boxes/${p.slug}`}
                  className="neon-recessed h-14 w-14 shrink-0 overflow-hidden rounded-xl flex items-center justify-center"
                >
                  {p.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={p.imageUrl}
                      alt={p.name}
                      loading="lazy"
                      className="h-full w-full object-contain p-0.5"
                    />
                  ) : (
                    <span className="text-[10px] font-mono text-chocobo-gold/60">{p.setCode}</span>
                  )}
                </Link>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      href={`/boxes/${p.slug}`}
                      className="text-sm font-semibold text-white leading-snug hover:text-chocobo-gold transition-colors"
                    >
                      {p.name}
                    </Link>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleStarredBox(p.slug)}
                        aria-pressed={isStarred}
                        aria-label={
                          isStarred
                            ? `Remove ${p.name} from watchlist`
                            : `Add ${p.name} to watchlist`
                        }
                        className={`inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border px-2 py-1 text-xs transition-colors ${
                          isStarred
                            ? 'border-chocobo-gold/60 bg-chocobo-gold/20 text-chocobo-gold'
                            : 'border-white/[0.12] bg-white/[0.04] text-chocobo-light/70'
                        }`}
                      >
                        {isStarred ? '★' : '☆'}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleCompare(p.slug)}
                        disabled={compareDisabled}
                        aria-pressed={isSelected}
                        aria-label={
                          isSelected
                            ? `Remove ${p.name} from compare`
                            : `Add ${p.name} to compare`
                        }
                        className={`inline-flex min-h-[36px] items-center justify-center rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          isSelected
                            ? 'border-transparent neon-pill-ember'
                            : compareDisabled
                              ? 'border-white/10 bg-white/5 text-chocobo-light/30 cursor-not-allowed'
                              : 'border-white/[0.12] bg-white/[0.04] text-chocobo-light/80 hover:border-chocobo-gold'
                        }`}
                      >
                        {isSelected ? '✓ Cmp' : '+ Cmp'}
                      </button>
                    </div>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-chocobo-muted">
                    <span className="font-mono text-chocobo-gold/90">{p.setCode}</span>
                    <span>·</span>
                    <span>
                      {SEALED_PRODUCT_TYPE_LABELS[p.productType]} ({p.packsPerUnit}p)
                    </span>
                    {p.language !== 'en' ? (
                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/85">
                        {SEALED_LANGUAGE_LABELS[p.language]}
                      </span>
                    ) : null}
                    {p.edition === 'special_edition' ? (
                      <span className="rounded border border-amber-400/35 bg-amber-400/10 px-1.5 py-0.5 text-[10px] text-amber-200">
                        Holiday SE
                      </span>
                    ) : null}
                    {getPrintStatus(p.releaseDate) === 'pre_release' ? (
                      <span className="rounded border border-sky-400/35 bg-sky-400/15 px-1.5 py-0.5 text-[10px] text-sky-200">
                        Pre-Release
                      </span>
                    ) : null}
                    {p.isUniversesBeyond ? (
                      <span className="rounded border border-orange-400/30 bg-orange-400/10 px-1.5 py-0.5 text-[10px] text-orange-200">
                        UB
                      </span>
                    ) : null}
                    {p.hasSerializedCards ? (
                      <span className="rounded border border-purple-400/30 bg-purple-400/10 px-1.5 py-0.5 text-[10px] text-purple-200">
                        Serialized
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              <Link
                href={`/boxes/${p.slug}`}
                className="mt-3 grid grid-cols-3 gap-2 border-t border-white/[0.07] pt-2.5 text-xs items-center"
              >
                <div>
                  <div className="text-[10px] uppercase text-chocobo-muted">TCGplayer</div>
                  <div className="font-semibold text-white tabular-nums">
                    {formatCentsUsd(p.latestTcgMarketCents)}
                  </div>
                  {p.latestTcgLowCents ? (
                    <div
                      className={`text-[10px] tabular-nums ${
                        p.latestTcgMarketCents && p.latestTcgLowCents > p.latestTcgMarketCents
                          ? 'text-amber-300'
                          : 'text-sky-300/80'
                      }`}
                    >
                      {p.latestTcgMarketCents && p.latestTcgLowCents > p.latestTcgMarketCents
                        ? `Ask ${formatCentsUsd(p.latestTcgLowCents)}`
                        : `Low ${formatCentsUsd(p.latestTcgLowCents)}`}
                    </div>
                  ) : null}
                </div>
                <div>
                  <div className="text-[10px] uppercase text-chocobo-muted">eBay Sold</div>
                  <div className="font-medium text-emerald-300 tabular-nums">
                    {formatCentsUsd(p.latestEbayMarketCents)}
                  </div>
                  <SpreadSubBadge product={p} />
                </div>
                <div className="text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <BoxSparkline points={p.sparklineCents} width={52} height={18} />
                    <div className="text-right">
                      <DeltaBadge pct={mobileDeltaContext.getter(p)} />
                    </div>
                  </div>
                  <div className="mt-0.5 flex items-center justify-end gap-1.5 text-[10px] text-chocobo-muted tabular-nums">
                    <span>{mobileDeltaContext.label}</span>
                    {perPack ? <span>· {formatCentsUsd(perPack)}/pk</span> : null}
                  </div>
                </div>
              </Link>

              <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <TrackedAffiliateLink
                    href={getRowBuyUrls(p).tcgHref}
                    merchant="tcgplayer"
                    placement="dir-mobile"
                    slug={p.slug}
                    setCode={p.setCode}
                    productType={p.productType}
                    priceCents={p.latestTcgLowCents ?? p.latestTcgMarketCents}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-full neon-pill-ember px-2.5 py-1 font-semibold tabular-nums"
                  >
                    <span>
                      TCG {formatCentsUsd(p.latestTcgLowCents ?? p.latestTcgMarketCents)}
                    </span>
                    <span aria-hidden="true">↗</span>
                  </TrackedAffiliateLink>
                  <TrackedAffiliateLink
                    href={getRowBuyUrls(p).ebayHref}
                    merchant="ebay"
                    placement="dir-mobile"
                    slug={p.slug}
                    setCode={p.setCode}
                    productType={p.productType}
                    priceCents={p.latestEbayMarketCents}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-300"
                  >
                    <span>eBay</span>
                    <span aria-hidden="true">↗</span>
                  </TrackedAffiliateLink>
                </div>
                <Link
                  href={`/boxes/sets/${p.setCode.toLowerCase()}`}
                  className="font-mono text-[11px] text-chocobo-gold hover:underline"
                >
                  {p.setCode} Set →
                </Link>
              </div>
            </div>
          );
        })}

        {filtered.length === 0 ? (
          <div className="neon-bento rounded-2xl p-6 text-center text-sm text-chocobo-light/65 space-y-2.5">
            <div>
              {tagFilter === 'starred'
                ? 'No boxes in your watchlist yet — tap ☆ on any card to star boxes.'
                : 'No sealed products match your current filters.'}
            </div>
            {crossScopeMatchCount > 0 ? (
              <div>
                <button
                  type="button"
                  onClick={() => {
                    setTypeFilter('all');
                    setLangFilter('all');
                    setTagFilter('all');
                  }}
                  className="inline-flex items-center rounded-full neon-pill-ember px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  Show {crossScopeMatchCount} matching {crossScopeMatchCount === 1 ? 'SKU' : 'SKUs'} across all types →
                </button>
              </div>
            ) : null}
            {outOfScopeHint ? (
              <div className="rounded-lg border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200/90">
                {outOfScopeHint}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Floating Compare Action Bar */}
      {compareSlugs.length >= 1 ? (
        <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-40 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md">
          <div className="neon-bento flex items-center justify-between gap-3 rounded-2xl border border-white/[0.14] bg-[#07080A]/95 px-4 py-2.5 shadow-2xl backdrop-blur-md">
            <div className="flex items-center gap-2 text-xs text-white/90">
              <span className="font-mono font-semibold text-chocobo-gold tabular-nums">
                {compareSlugs.length}/{MAX_COMPARE}
              </span>
              <span>{compareSlugs.length === 1 ? 'box selected' : 'boxes selected'}</span>
              <button
                type="button"
                onClick={() => setCompareSlugs([])}
                className="text-chocobo-muted hover:text-white underline cursor-pointer"
              >
                Clear
              </button>
            </div>
            <Link
              href={compareHref}
              className="inline-flex items-center rounded-full neon-pill-ember px-3.5 py-1.5 text-xs font-semibold transition-opacity hover:opacity-95 shrink-0"
            >
              {compareSlugs.length === 1
                ? 'Open in Compare →'
                : `Compare (${compareSlugs.length}) Boxes →`}
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
