'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import BoxesTelemetryBento from '@/components/BoxesTelemetryBento';
import BoxSparkline from '@/components/BoxSparkline';
import type { SealedLanguage, SealedProductType } from '@/db/schema';
import { toggleStarredBox, useMyBoxesEntries } from '@/lib/my-boxes-store';
import {
  formatCentsUsd,
  getPrintStatus,
  isBoosterBoxType,
  matchesBoxQuery,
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
type TagFilter = 'all' | 'starred' | 'ub' | 'serialized' | 'oop' | 'spread';
type SortOption =
  | 'release_desc'
  | 'release_asc'
  | 'price_desc'
  | 'price_asc'
  | 'ebay_desc'
  | 'ebay_asc'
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

function hasActionableSpread(p: SealedProductRecord): boolean {
  if (!p.latestTcgMarketCents || !p.latestEbayMarketCents || p.latestEbayMarketCents <= 0) {
    return false;
  }
  const diffCents = Math.abs(p.latestTcgMarketCents - p.latestEbayMarketCents);
  const diffPct = (diffCents / p.latestEbayMarketCents) * 100;
  return diffCents >= 1000 && diffPct >= 5;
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

function SpreadSubBadge({
  tcgCents,
  ebayCents,
}: {
  tcgCents: number | null;
  ebayCents: number | null;
}) {
  if (!tcgCents || !ebayCents || ebayCents <= 0) return null;
  const diffCents = ebayCents - tcgCents;
  const absCents = Math.abs(diffCents);
  const pct = (absCents / tcgCents) * 100;
  if (absCents < 1000 || pct < 5) return null;

  const ebayCheaper = diffCents < 0;
  return (
    <div
      className={`mt-0.5 text-[10px] font-medium tabular-nums ${
        ebayCheaper ? 'text-emerald-300' : 'text-amber-300/85'
      }`}
      title={
        ebayCheaper
          ? `eBay Sold is ${formatCentsUsd(absCents)} below TCGplayer Market`
          : `TCGplayer Market is ${formatCentsUsd(absCents)} below eBay Sold`
      }
    >
      {ebayCheaper ? `-${formatCentsUsd(absCents)} vs TCG` : `+${formatCentsUsd(absCents)} vs TCG`}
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

      if (t && VALID_TYPE_FILTERS.has(t)) setTypeFilter(t);
      if (l && VALID_LANG_FILTERS.has(l)) setLangFilter(l);
      if (tag && VALID_TAG_FILTERS.has(tag)) setTagFilter(tag);
      if (s && VALID_SORTS.has(s)) setSortBy(s);
      if (q !== null) setSearch(q);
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

  // Top KPI strip adapts cleanly between Collector Boxes and Booster Boxes
  const kpis = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const viewingBooster = typeFilter === 'booster';
    const benchmarkBoxes = products.filter((p) =>
      viewingBooster
        ? isBoosterBoxType(p.productType) && p.language === 'en'
        : p.productType === 'collector_box' && p.language === 'en'
    );
    const fallbackBoxes =
      benchmarkBoxes.length > 0
        ? benchmarkBoxes
        : products.filter((p) => p.productType === 'collector_box' && p.language === 'en');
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

    const releasedBoxes = fallbackBoxes.filter((p) => !p.releaseDate || p.releaseDate <= todayIso);

    const pickMovers = (
      windowLabel: '30D' | '1Y' | '90D',
      getter: (p: SealedProductRecord) => number | null | undefined
    ) => {
      const candidates = releasedBoxes
        .map((p) => ({ product: p, pct: getter(p) ?? null }))
        .filter((item): item is { product: SealedProductRecord; pct: number } => item.pct !== null);
      if (candidates.length === 0) return null;
      const topGainer = candidates.reduce((best, cur) => (cur.pct > best.pct ? cur : best));
      const topDip = candidates.reduce((worst, cur) => (cur.pct < worst.pct ? cur : worst));
      return { windowLabel, topGainer, topDip };
    };

    const movers =
      pickMovers('30D', (p) => p.change30dPct) ??
      pickMovers('1Y', (p) => p.change1yPct) ??
      pickMovers('90D', (p) => p.change90dPct);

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
    const deltaValues = releasedBoxes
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
    const ordered = (Object.keys(SEALED_LANGUAGE_LABELS) as SealedLanguage[]).filter((lang) =>
      present.has(lang)
    );
    return ordered.length > 0 ? ordered : (['en'] as SealedLanguage[]);
  }, [products]);

  const langScopedProducts = useMemo(
    () => (langFilter === 'all' ? products : products.filter((p) => p.language === langFilter)),
    [products, langFilter]
  );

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
      if (!matchesTypeFilter(p.productType, typeFilter)) return false;
      if (tagFilter === 'starred' && !starredSet.has(p.slug)) return false;
      if (tagFilter === 'ub' && !p.isUniversesBeyond) return false;
      if (tagFilter === 'serialized' && !p.hasSerializedCards) return false;
      if (tagFilter === 'oop' && getPrintStatus(p.releaseDate, todayIso) !== 'out_of_print') {
        return false;
      }
      if (tagFilter === 'spread' && !hasActionableSpread(p)) return false;
      if (search && !matchesBoxQuery(p, search)) return false;
      return true;
    });

    const primaryPrice = (p: SealedProductRecord) =>
      p.latestTcgMarketCents ?? p.latestEbayMarketCents ?? null;

    return [...list].sort((a, b) => {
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
          return da.localeCompare(db);
        }
        case 'release_desc':
        default: {
          const da = a.releaseDate;
          const db = b.releaseDate;
          if (!da && !db) return a.name.localeCompare(b.name);
          if (!da) return 1;
          if (!db) return -1;
          return db.localeCompare(da);
        }
      }
    });
  }, [langScopedProducts, typeFilter, tagFilter, search, sortBy, starredSet]);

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

  const tagChips: Array<[TagFilter, string]> = [
    ['all', 'All'],
    ['starred', starredSet.size > 0 ? `★ Watchlist (${starredSet.size})` : '★ Watchlist'],
    ['ub', 'Universes Beyond'],
    ['serialized', 'Serialized'],
    ['oop', 'Out of Print'],
    ['spread', 'Venue Spread ≥5%'],
  ];

  const compareHref = `/boxes/compare?boxes=${encodeURIComponent(compareSlugs.join(','))}`;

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
            <div className="flex items-center gap-1.5 overflow-x-auto flex-nowrap pb-0.5 pr-6 sm:pr-0">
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
              <th className="px-3 py-3 text-right">Per Pack</th>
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
                          <span>{SEALED_PRODUCT_TYPE_LABELS[p.productType]}</span>
                          {p.language !== 'en' ? (
                            <span className="rounded bg-white/10 px-1.5 py-0.2 text-[10px] text-chocobo-light/80">
                              {SEALED_LANGUAGE_LABELS[p.language]}
                            </span>
                          ) : null}
                          {p.isUniversesBeyond ? (
                            <span className="rounded border border-orange-400/30 bg-orange-400/10 px-1.5 py-0.2 text-[10px] text-orange-200">
                              UB
                            </span>
                          ) : null}
                          {p.hasSerializedCards ? (
                            <span className="rounded border border-purple-400/30 bg-purple-400/10 px-1.5 py-0.2 text-[10px] text-purple-200">
                              Serialized
                            </span>
                          ) : null}
                          {p.trackerSlug ? (
                            <span className="rounded border border-chocobo-gold/30 bg-chocobo-gold/10 px-1.5 py-0.2 text-[10px] text-chocobo-gold">
                              Tracker
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </Link>
                  </td>

                  <td className="px-3 py-3 text-right tabular-nums">
                    <div className="font-semibold text-chocobo-gold">
                      {formatCentsUsd(p.latestTcgMarketCents)}
                    </div>
                    {p.latestTcgLowCents ? (
                      <div className="mt-0.5 text-[10px] text-chocobo-light/50">
                        Low {formatCentsUsd(p.latestTcgLowCents)}
                      </div>
                    ) : null}
                  </td>

                  <td className="px-3 py-3 text-right tabular-nums">
                    <div className="text-orange-300">{formatCentsUsd(p.latestEbayMarketCents)}</div>
                    <SpreadSubBadge
                      tcgCents={p.latestTcgMarketCents}
                      ebayCents={p.latestEbayMarketCents}
                    />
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
                <td colSpan={10} className="py-10 text-center text-sm text-chocobo-light/55">
                  {tagFilter === 'starred'
                    ? 'No boxes in your watchlist yet — click ☆ on any row to star boxes.'
                    : 'No sealed products match your current filters.'}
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
              className={`rounded-xl border p-3.5 transition-colors ${
                isSelected
                  ? 'border-chocobo-gold/60 bg-chocobo-gold/[0.06]'
                  : 'border-chocobo-gold/20 bg-chocobo-surface/80 hover:border-chocobo-gold/45'
              }`}
            >
              <div className="flex items-start gap-3">
                <Link
                  href={`/boxes/${p.slug}`}
                  className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-chocobo-gold/20 bg-chocobo-dark/80 flex items-center justify-center"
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
                      className="text-sm font-semibold text-chocobo-light leading-snug hover:text-chocobo-gold transition-colors"
                    >
                      {p.name}
                    </Link>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleStarredBox(p.slug)}
                        aria-pressed={isStarred}
                        aria-label={
                          isStarred
                            ? `Remove ${p.name} from watchlist`
                            : `Add ${p.name} to watchlist`
                        }
                        className={`rounded-md border px-2 py-1 text-xs transition-colors ${
                          isStarred
                            ? 'border-chocobo-gold/60 bg-chocobo-gold/20 text-chocobo-gold'
                            : 'border-chocobo-gold/25 bg-chocobo-dark/70 text-chocobo-light/55'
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
                        className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                          isSelected
                            ? 'border-chocobo-gold bg-chocobo-gold text-chocobo-dark'
                            : compareDisabled
                              ? 'border-white/10 bg-white/5 text-chocobo-light/30 cursor-not-allowed'
                              : 'border-chocobo-gold/30 bg-chocobo-dark/70 text-chocobo-light/75 hover:border-chocobo-gold'
                        }`}
                      >
                        {isSelected ? '✓ Cmp' : '+ Cmp'}
                      </button>
                    </div>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-chocobo-light/55">
                    <span className="font-mono text-chocobo-gold/80">{p.setCode}</span>
                    <span>·</span>
                    <span>{SEALED_PRODUCT_TYPE_LABELS[p.productType]}</span>
                    {p.releaseDate ? (
                      <>
                        <span>·</span>
                        <span>{p.releaseDate.slice(0, 7)}</span>
                      </>
                    ) : null}
                    {p.isUniversesBeyond ? (
                      <span className="rounded border border-orange-400/30 bg-orange-400/10 px-1.5 py-0.2 text-[10px] text-orange-200">
                        UB
                      </span>
                    ) : null}
                    {p.hasSerializedCards ? (
                      <span className="rounded border border-purple-400/30 bg-purple-400/10 px-1.5 py-0.2 text-[10px] text-purple-200">
                        Serialized
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              <Link
                href={`/boxes/${p.slug}`}
                className="mt-3 grid grid-cols-3 gap-2 border-t border-chocobo-gold/10 pt-2.5 text-xs items-center"
              >
                <div>
                  <div className="text-[10px] uppercase text-chocobo-light/50">TCGplayer</div>
                  <div className="font-semibold text-chocobo-gold tabular-nums">
                    {formatCentsUsd(p.latestTcgMarketCents)}
                  </div>
                  {p.latestTcgLowCents ? (
                    <div className="text-[10px] text-chocobo-light/45 tabular-nums">
                      Low {formatCentsUsd(p.latestTcgLowCents)}
                    </div>
                  ) : null}
                </div>
                <div>
                  <div className="text-[10px] uppercase text-chocobo-light/50">eBay Sold</div>
                  <div className="font-medium text-orange-300 tabular-nums">
                    {formatCentsUsd(p.latestEbayMarketCents)}
                  </div>
                  <SpreadSubBadge
                    tcgCents={p.latestTcgMarketCents}
                    ebayCents={p.latestEbayMarketCents}
                  />
                </div>
                <div className="text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <BoxSparkline points={p.sparklineCents} width={52} height={18} />
                    <DeltaBadge pct={p.change30dPct ?? p.change1yPct ?? null} />
                  </div>
                  {perPack ? (
                    <div className="mt-0.5 text-[11px] text-chocobo-light/60 tabular-nums">
                      {formatCentsUsd(perPack)}/pk
                    </div>
                  ) : null}
                </div>
              </Link>
            </div>
          );
        })}

        {filtered.length === 0 ? (
          <div className="rounded-xl border border-chocobo-gold/15 bg-chocobo-surface/70 p-6 text-center text-sm text-chocobo-light/55">
            {tagFilter === 'starred'
              ? 'No boxes in your watchlist yet — tap ☆ on any card to star boxes.'
              : 'No sealed products match your current filters.'}
          </div>
        ) : null}
      </section>

      {/* Floating Compare Action Bar */}
      {compareSlugs.length >= 2 ? (
        <div className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-chocobo-gold/50 bg-chocobo-dark/95 px-4 py-2.5 shadow-2xl backdrop-blur">
            <div className="flex items-center gap-2 text-xs text-chocobo-light">
              <span className="font-semibold text-chocobo-gold tabular-nums">
                {compareSlugs.length}/{MAX_COMPARE}
              </span>
              <span>boxes selected</span>
              <button
                type="button"
                onClick={() => setCompareSlugs([])}
                className="text-chocobo-light/55 hover:text-chocobo-light underline cursor-pointer"
              >
                Clear
              </button>
            </div>
            <Link
              href={compareHref}
              className="inline-flex items-center rounded-lg bg-chocobo-gold px-3.5 py-1.5 text-xs font-bold text-chocobo-dark hover:bg-chocobo-gold/90 transition-colors shrink-0"
            >
              Compare ({compareSlugs.length}) Boxes →
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
