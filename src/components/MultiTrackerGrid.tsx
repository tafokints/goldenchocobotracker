'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { resolveCardLinks } from '@/lib/affiliate';
import { formatCompactUsd } from '@/lib/format';
import { formatGradingDisplay, formatMatrixGradeShort, formatSubgradesCompact } from '@/lib/grading';
import { getIconicLabel, isIconicNumber } from '@/lib/iconic-numbers';
import type { SeriesWithCards } from '@/lib/multi-tracker';
import {
  PULL_CHANNEL_LABELS,
  VERIFICATION_TIER_LABELS,
  type ResolvedCard,
} from '@/lib/types';
import CardPhoto from './CardPhoto';
import CompactMatrixView from './CompactMatrixView';
import FilterControls from './FilterControls';

const CardLightbox = dynamic(() => import('./CardLightbox'), { ssr: false });
const CardDetails = dynamic(() => import('./CardDetails'), { ssr: false });

const PAGE_SIZE = 48;

type QuickFilter = 'all' | 'found' | 'graded' | 'priced' | 'iconic' | 'unpulled-iconic';
type ViewMode = 'gallery' | 'matrix' | 'grid';

const VALID_STATUS_FILTERS = new Set(['all', 'found', 'not-found']);
const VALID_SORT_ORDERS = new Set([
  'id-asc',
  'id-desc',
  'price-desc',
  'price-asc',
  'date-desc',
  'date-asc',
]);
const VALID_QUICK_FILTERS = new Set<QuickFilter>([
  'all',
  'found',
  'graded',
  'priced',
  'iconic',
  'unpulled-iconic',
]);
const VALID_VIEW_MODES = new Set<ViewMode>(['gallery', 'matrix', 'grid']);

function isSeriesSparse(series: SeriesWithCards | undefined): boolean {
  if (!series || series.cards.length === 0) return false;
  return series.foundCount > 0 && series.foundCount / series.cards.length < 0.25;
}

function getDefaultViewMode(series: SeriesWithCards | undefined): ViewMode {
  return isSeriesSparse(series) ? 'gallery' : 'grid';
}

function parseDateTimestamp(dateStr?: string): number | null {
  if (!dateStr) return null;
  const ts = new Date(dateStr).getTime();
  return Number.isNaN(ts) ? null : ts;
}

function matchesCardSearch(
  card: ResolvedCard,
  rawQuery: string,
  padWidth: number,
  iconicMap: Record<number, string>
): boolean {
  if (!rawQuery) return true;

  const isExplicitSerialQuery = /^(?:#\d+(?:\/\d+)?|\d+\/\d+)$/.test(rawQuery);
  const normalizedSerialQuery = rawQuery
    .replace(/^#+/, '')
    .replace(/\/\d+$/, '')
    .trim();
  const isShortNumericQuery = /^\d{1,3}$/.test(normalizedSerialQuery);
  const numericSerial = /^\d+$/.test(normalizedSerialQuery)
    ? Number.parseInt(normalizedSerialQuery, 10)
    : null;

  const paddedId = card.id.toString().padStart(padWidth, '0');
  if (isExplicitSerialQuery) {
    return (
      paddedId === normalizedSerialQuery ||
      (numericSerial !== null && card.id === numericSerial)
    );
  }

  if (
    normalizedSerialQuery.length > 0 &&
    (paddedId.includes(normalizedSerialQuery) ||
      card.id.toString().includes(normalizedSerialQuery) ||
      (numericSerial !== null && card.id === numericSerial))
  ) {
    return true;
  }

  const iconicLabel = getIconicLabel(card.id, iconicMap)?.toLowerCase();
  if (iconicLabel?.includes(rawQuery)) return true;
  if (card.foundBy?.toLowerCase().includes(rawQuery)) return true;
  if (card.region?.toLowerCase().includes(rawQuery)) return true;
  if (!isShortNumericQuery && card.notes?.toLowerCase().includes(rawQuery)) return true;

  if (card.pullChannel) {
    if (
      card.pullChannel.toLowerCase().includes(rawQuery) ||
      PULL_CHANNEL_LABELS[card.pullChannel].toLowerCase().includes(rawQuery)
    ) {
      return true;
    }
  }

  if (card.grading) {
    const cert = card.grading.certNumber?.toLowerCase();
    if (
      cert &&
      !rawQuery.startsWith('#') &&
      normalizedSerialQuery.length >= 4 &&
      (cert.includes(rawQuery) || cert.includes(normalizedSerialQuery))
    ) {
      return true;
    }
    const normalizedGradeQuery = rawQuery.replace(/\bbeckett\b/g, 'bgs');
    const compactGradeQuery = normalizedGradeQuery.replace(/\s+/g, '');
    const serviceGrade = `${card.grading.service} ${card.grading.grade}`.toLowerCase();
    const matrixShort = formatMatrixGradeShort(card.grading).toLowerCase();
    const displayGrade = formatGradingDisplay(card.grading).toLowerCase();
    const serviceLower = card.grading.service.toLowerCase();

    if (
      serviceGrade.includes(normalizedGradeQuery) ||
      serviceGrade.replace(/\s+/g, '').includes(compactGradeQuery) ||
      matrixShort.includes(normalizedGradeQuery) ||
      matrixShort.replace(/\s+/g, '').includes(compactGradeQuery) ||
      serviceLower.includes(normalizedGradeQuery) ||
      (card.grading.gradeLabel?.toLowerCase().includes(normalizedGradeQuery) ?? false) ||
      displayGrade.includes(normalizedGradeQuery) ||
      displayGrade.replace(/\s+/g, '').includes(compactGradeQuery)
    ) {
      return true;
    }
  }

  return false;
}

interface MultiTrackerGridProps {
  trackerSlug: string;
  seriesList: SeriesWithCards[];
  iconicMap?: Record<number, string>;
  hasCensusSlabs?: boolean;
}

export default function MultiTrackerGrid({
  trackerSlug,
  seriesList,
  iconicMap = {},
  hasCensusSlabs = false,
}: MultiTrackerGridProps) {
  const [activeSeriesSlug, setActiveSeriesSlug] = useState(seriesList[0]?.slug || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortOrder, setSortOrder] = useState('id-asc');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [viewMode, setViewMode] = useState<ViewMode>(() => getDefaultViewMode(seriesList[0]));
  const [hasReadUrl, setHasReadUrl] = useState(false);
  const [page, setPage] = useState(1);

  const [jumpInput, setJumpInput] = useState('');
  const [jumpError, setJumpError] = useState<string | null>(null);
  const [copiedFilterLink, setCopiedFilterLink] = useState(false);

  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [selectedCardForDetails, setSelectedCardForDetails] = useState<ResolvedCard | null>(null);

  const activeSeries =
    seriesList.find((s) => s.slug === activeSeriesSlug) || seriesList[0];

  const hasMultipleSeries = seriesList.length > 1;
  const hasIconicNumbers = Object.keys(iconicMap).length > 0;
  const isSparse = isSeriesSparse(activeSeries);
  const defaultViewForActive = getDefaultViewMode(activeSeries);
  const supportsWallView = Boolean(activeSeries && activeSeries.cards.length <= 150);
  const effectiveViewMode: ViewMode =
    viewMode === 'matrix' && !supportsWallView ? 'grid' : viewMode;
  const padWidth = activeSeries ? Math.max(2, activeSeries.serialMax.toString().length) : 2;
  const seriesQuerySuffix =
    hasMultipleSeries && activeSeries
      ? `?series=${encodeURIComponent(activeSeries.slug)}`
      : '';

  // Read initial filter, series, & view state from URL query params safely after hydration + handle Back/Forward
  useEffect(() => {
    const applyParamsFromUrl = () => {
      const params = new URLSearchParams(window.location.search);

      const urlSeries = params.get('series');
      const matchedSeries =
        (urlSeries && seriesList.find((s) => s.slug === urlSeries)) || seriesList[0];
      if (matchedSeries) {
        setActiveSeriesSlug(matchedSeries.slug);
      }

      setSearchQuery(params.get('q') ?? '');

      const status = params.get('status');
      setStatusFilter(status && VALID_STATUS_FILTERS.has(status) ? status : 'all');

      const sort = params.get('sort');
      setSortOrder(sort && VALID_SORT_ORDERS.has(sort) ? sort : 'id-asc');

      const quick = params.get('quick');
      setQuickFilter(
        quick && VALID_QUICK_FILTERS.has(quick as QuickFilter) ? (quick as QuickFilter) : 'all'
      );

      const view = params.get('view');
      setViewMode(
        view && VALID_VIEW_MODES.has(view as ViewMode)
          ? (view as ViewMode)
          : getDefaultViewMode(matchedSeries)
      );
      setPage(1);
    };

    applyParamsFromUrl();
    setHasReadUrl(true);

    window.addEventListener('popstate', applyParamsFromUrl);
    return () => window.removeEventListener('popstate', applyParamsFromUrl);
  }, [seriesList]);

  // Sync URL query params via replaceState without triggering navigation or wiping unrelated params
  useEffect(() => {
    if (!hasReadUrl || !activeSeries) return;

    const params = new URLSearchParams(window.location.search);
    const trimmedQuery = searchQuery.trim();

    if (trimmedQuery) {
      params.set('q', trimmedQuery);
    } else {
      params.delete('q');
    }

    if (statusFilter !== 'all') {
      params.set('status', statusFilter);
    } else {
      params.delete('status');
    }

    if (sortOrder !== 'id-asc') {
      params.set('sort', sortOrder);
    } else {
      params.delete('sort');
    }

    if (quickFilter !== 'all') {
      params.set('quick', quickFilter);
    } else {
      params.delete('quick');
    }

    const activeDefaultView = getDefaultViewMode(activeSeries);
    if (viewMode !== activeDefaultView) {
      params.set('view', viewMode);
    } else {
      params.delete('view');
    }

    if (hasMultipleSeries && activeSeries.slug !== seriesList[0]?.slug) {
      params.set('series', activeSeries.slug);
    } else {
      params.delete('series');
    }

    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;

    if (nextUrl !== currentUrl) {
      window.history.replaceState(window.history.state, '', nextUrl);
    }
  }, [
    hasReadUrl,
    activeSeries,
    hasMultipleSeries,
    seriesList,
    searchQuery,
    statusFilter,
    sortOrder,
    quickFilter,
    viewMode,
  ]);

  const quickFilterCounts = useMemo(() => {
    const cards = activeSeries?.cards ?? [];
    let found = 0;
    let graded = 0;
    let priced = 0;
    let iconic = 0;
    let unpulledIconic = 0;

    for (const card of cards) {
      if (card.found) found++;
      if (card.grading) graded++;
      if (typeof card.price === 'number') priced++;
      if (hasIconicNumbers && isIconicNumber(card.id, iconicMap)) {
        iconic++;
        if (!card.found) unpulledIconic++;
      }
    }

    return {
      all: cards.length,
      found,
      graded,
      priced,
      iconic,
      'unpulled-iconic': unpulledIconic,
    };
  }, [activeSeries?.cards, hasIconicNumbers, iconicMap]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    statusFilter !== 'all' ||
    sortOrder !== 'id-asc' ||
    quickFilter !== 'all';

  const hasNarrowingFilters =
    searchQuery.trim().length > 0 || statusFilter !== 'all' || quickFilter !== 'all';

  const resetFilters = useCallback(() => {
    setSearchQuery('');
    setStatusFilter('all');
    setSortOrder('id-asc');
    setQuickFilter('all');
    setPage(1);
  }, []);

  const filteredAndSortedCards = useMemo(() => {
    if (!activeSeries) return [];
    const rawQuery = searchQuery.trim().toLowerCase();

    return [...activeSeries.cards]
      .filter((card) => {
        const matchesSearch = matchesCardSearch(card, rawQuery, padWidth, iconicMap);

        const matchesStatus =
          statusFilter === 'all' ||
          (statusFilter === 'found' && card.found) ||
          (statusFilter === 'not-found' && !card.found);

        const matchesQuick =
          quickFilter === 'all' ||
          (quickFilter === 'found' && card.found) ||
          (quickFilter === 'graded' && Boolean(card.grading)) ||
          (quickFilter === 'priced' && typeof card.price === 'number') ||
          (quickFilter === 'iconic' && isIconicNumber(card.id, iconicMap)) ||
          (quickFilter === 'unpulled-iconic' &&
            isIconicNumber(card.id, iconicMap) &&
            !card.found);

        return matchesSearch && matchesStatus && matchesQuick;
      })
      .sort((a, b) => {
        switch (sortOrder) {
          case 'id-desc':
            return b.id - a.id;
          case 'price-asc': {
            const pa = a.price ?? Infinity;
            const pb = b.price ?? Infinity;
            return pa !== pb ? pa - pb : a.id - b.id;
          }
          case 'price-desc': {
            const pa = a.price ?? -Infinity;
            const pb = b.price ?? -Infinity;
            return pa !== pb ? pb - pa : a.id - b.id;
          }
          case 'date-asc': {
            const ta = parseDateTimestamp(a.dateFound) ?? Infinity;
            const tb = parseDateTimestamp(b.dateFound) ?? Infinity;
            return ta !== tb ? ta - tb : a.id - b.id;
          }
          case 'date-desc': {
            const ta = parseDateTimestamp(a.dateFound) ?? -Infinity;
            const tb = parseDateTimestamp(b.dateFound) ?? -Infinity;
            return ta !== tb ? tb - ta : a.id - b.id;
          }
          case 'id-asc':
          default:
            return a.id - b.id;
        }
      });
  }, [activeSeries, iconicMap, padWidth, searchQuery, statusFilter, sortOrder, quickFilter]);

  const matchedIds = useMemo(
    () => new Set(filteredAndSortedCards.map((card) => card.id)),
    [filteredAndSortedCards]
  );

  // In Found Gallery mode, showcase verified cards upfront unless the user specifically filtered for
  // unpulled/iconic grails or searched an explicit serial (e.g., #003, 3/100) or unpulled match.
  const galleryDisplayCards = useMemo(() => {
    const trimmedSearch = searchQuery.trim();
    const isExplicitSearch = /^(?:#\d+(?:\/\d+)?|\d+\/\d+)$/.test(trimmedSearch);
    const foundFiltered = filteredAndSortedCards.filter((card) => card.found);
    if (
      statusFilter === 'not-found' ||
      quickFilter === 'iconic' ||
      quickFilter === 'unpulled-iconic' ||
      isExplicitSearch ||
      (trimmedSearch.length > 0 && foundFiltered.length === 0)
    ) {
      return filteredAndSortedCards;
    }
    return foundFiltered;
  }, [filteredAndSortedCards, quickFilter, searchQuery, statusFilter]);

  const isGalleryShowingUnpulled =
    effectiveViewMode === 'gallery' &&
    (statusFilter === 'not-found' ||
      quickFilter === 'iconic' ||
      quickFilter === 'unpulled-iconic' ||
      /^(?:#\d+(?:\/\d+)?|\d+\/\d+)$/.test(searchQuery.trim()) ||
      (searchQuery.trim().length > 0 &&
        filteredAndSortedCards.length > 0 &&
        !filteredAndSortedCards.some((card) => card.found)));

  const activeGridSource =
    effectiveViewMode === 'gallery' ? galleryDisplayCards : filteredAndSortedCards;

  const usePagination = effectiveViewMode === 'grid' && activeGridSource.length > 100;
  const totalPages = usePagination ? Math.ceil(activeGridSource.length / PAGE_SIZE) : 1;
  const safePage = Math.min(page, totalPages);

  const visibleCards = useMemo(() => {
    if (!usePagination) return activeGridSource;
    const start = (safePage - 1) * PAGE_SIZE;
    return activeGridSource.slice(start, start + PAGE_SIZE);
  }, [activeGridSource, safePage, usePagination]);

  // Stepper list for Quick View Prev/Next navigation
  const stepperCards = useMemo(() => {
    if (!activeSeries) return [];
    if (!selectedCardForDetails) return activeGridSource;
    if (effectiveViewMode === 'gallery') {
      if (galleryDisplayCards.some((c) => c.id === selectedCardForDetails.id)) {
        return galleryDisplayCards;
      }
      return activeSeries.cards;
    }
    if (filteredAndSortedCards.some((c) => c.id === selectedCardForDetails.id)) {
      return filteredAndSortedCards;
    }
    return activeSeries.cards;
  }, [
    activeGridSource,
    activeSeries,
    effectiveViewMode,
    filteredAndSortedCards,
    galleryDisplayCards,
    selectedCardForDetails,
  ]);

  const selectedCardIndex = useMemo(() => {
    if (!selectedCardForDetails) return -1;
    return stepperCards.findIndex((card) => card.id === selectedCardForDetails.id);
  }, [stepperCards, selectedCardForDetails]);

  const handlePrevCard = useCallback(() => {
    if (selectedCardIndex > 0) {
      setSelectedCardForDetails(stepperCards[selectedCardIndex - 1]);
    }
  }, [stepperCards, selectedCardIndex]);

  const handleNextCard = useCallback(() => {
    if (selectedCardIndex >= 0 && selectedCardIndex < stepperCards.length - 1) {
      setSelectedCardForDetails(stepperCards[selectedCardIndex + 1]);
    }
  }, [stepperCards, selectedCardIndex]);

  // Include ALL found cards with photos in lightbox slides (prioritizing visible order first)
  const { lightboxSlides, cardIdToSlideIndex } = useMemo(() => {
    const slides: Array<{ src: string; alt: string }> = [];
    const indexMap = new Map<number, number>();
    const seriesTitle = activeSeries?.name || 'Card';

    const appendCard = (card: ResolvedCard) => {
      if (card.resolvedImage && !indexMap.has(card.id)) {
        indexMap.set(card.id, slides.length);
        slides.push({
          src: card.resolvedImage,
          alt: `${seriesTitle} #${card.id.toString().padStart(padWidth, '0')}`,
        });
      }
    };

    for (const card of visibleCards) {
      appendCard(card);
    }
    for (const card of activeSeries?.cards ?? []) {
      appendCard(card);
    }

    return { lightboxSlides: slides, cardIdToSlideIndex: indexMap };
  }, [activeSeries?.cards, activeSeries?.name, padWidth, visibleCards]);

  const imagePriorityRank = useMemo(() => {
    const rankMap = new Map<number, number>();
    let rank = 0;
    for (const card of visibleCards) {
      if (card.resolvedImage) {
        rankMap.set(card.id, rank++);
      }
    }
    return rankMap;
  }, [visibleCards]);

  const handleQuickJump = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!activeSeries) return;

      const cleaned = jumpInput.trim().replace(/^#+/, '').replace(/\/\d+$/, '');
      if (!/^\d+$/.test(cleaned)) {
        setJumpError(`Enter ${activeSeries.serialMin}–${activeSeries.serialMax}`);
        return;
      }

      const targetNum = Number.parseInt(cleaned, 10);
      const targetCard = activeSeries.cards.find((c) => c.id === targetNum);
      if (!targetCard) {
        setJumpError(`Range ${activeSeries.serialMin}–${activeSeries.serialMax}`);
        return;
      }

      setJumpError(null);
      setJumpInput('');
      setSelectedCardForDetails(targetCard);
    },
    [activeSeries, jumpInput]
  );

  const handleCopyFilterLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedFilterLink(true);
      setTimeout(() => setCopiedFilterLink(false), 2000);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  }, []);

  if (!activeSeries) {
    return null;
  }

  const quickFilterOptions: Array<[QuickFilter, string]> = hasIconicNumbers
    ? [
        ['all', 'All'],
        ['found', 'Found'],
        ['graded', 'Graded'],
        ['priced', 'Has Sale'],
        ['iconic', '★ Grails'],
        ['unpulled-iconic', '★ Unpulled Grails'],
      ]
    : [
        ['all', 'All'],
        ['found', 'Found'],
        ['graded', 'Graded'],
        ['priced', 'Has Sale'],
      ];

  const cardHrefPrefix = `/t/${trackerSlug}/card`;
  const submitHrefPrefix = hasMultipleSeries
    ? `/t/${trackerSlug}/submit?series=${encodeURIComponent(activeSeries.slug)}&card=`
    : `/t/${trackerSlug}/submit?card=`;

  const selectedSlideIndex = selectedCardForDetails
    ? cardIdToSlideIndex.get(selectedCardForDetails.id)
    : undefined;

  const renderCardTile = (card: ResolvedCard) => {
    const paddedId = card.id.toString().padStart(padWidth, '0');
    const iconicLabel = getIconicLabel(card.id, iconicMap);
    const cardPageHref = `${cardHrefPrefix}/${paddedId}${seriesQuerySuffix}`;
    const slideIndex = cardIdToSlideIndex.get(card.id);
    const imgRank = imagePriorityRank.get(card.id) ?? 99;
    const { pullSourceUrl, marketplaceUrl, marketplaceLabel, isMarketplaceAffiliate } =
      resolveCardLinks(card);
    const subgradesCompact = card.grading?.subgrades
      ? formatSubgradesCompact(card.grading.subgrades)
      : null;
    const attributionPrefix =
      card.discoveryKind === 'first_sighting' || card.discoveryKind === 'completed_sale'
        ? 'Via:'
        : 'By:';

    return (
      <article
        key={`${activeSeries.slug}-${card.id}`}
        className={`rounded-lg p-2.5 sm:p-3.5 flex flex-col h-full transition-all ${
          card.found
            ? 'bg-chocobo-surface border border-chocobo-gold/45 hover:border-chocobo-gold hover:-translate-y-0.5'
            : 'bg-chocobo-recessed/75 border border-chocobo-light/10 hover:border-chocobo-gold/30'
        }`}
      >
        {card.resolvedImage && slideIndex !== undefined ? (
          <button
            type="button"
            className="group relative aspect-[3/4] w-full mb-2 sm:mb-3 bg-black/35 rounded-md overflow-hidden cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocobo-gold"
            onClick={() => {
              setLightboxIndex(slideIndex);
              setLightboxOpen(true);
            }}
            aria-label={`View larger image of ${activeSeries.name} #${paddedId}`}
          >
            <div className="w-full h-full transition-transform duration-300 group-hover:scale-[1.03]">
              <CardPhoto
                src={card.resolvedImage}
                alt={`${activeSeries.name} #${paddedId}`}
                quality={75}
                priority={imgRank < 2}
                loading={imgRank < 4 ? 'eager' : 'lazy'}
                sizes="(max-width: 640px) 46vw, (max-width: 768px) 44vw, (max-width: 1024px) 28vw, 220px"
                fallbackSerial={paddedId}
              />
            </div>
          </button>
        ) : (
          <div
            className={`aspect-[3/4] w-full mb-2 sm:mb-3 rounded-md border flex flex-col items-center justify-center p-2.5 sm:p-4 text-center select-none ${
              card.found
                ? 'border-chocobo-gold/25 bg-chocobo-recessed/80'
                : 'border-chocobo-light/10 bg-chocobo-dark/80'
            }`}
            aria-hidden="true"
          >
            <span
              className={`font-display text-2xl sm:text-3xl font-bold tabular-nums ${
                card.found ? 'text-chocobo-gold/80' : 'text-chocobo-muted/45'
              }`}
            >
              #{paddedId}
            </span>
            <span className="text-[10px] sm:text-[11px] uppercase tracking-widest text-chocobo-muted/65 mt-1 sm:mt-1.5">
              {card.found ? 'Photo Pending' : 'Unpulled'}
            </span>
            <span className="text-[10px] sm:text-[11px] text-chocobo-muted/45 mt-0.5 tabular-nums">
              of {activeSeries.serialMax}
            </span>
          </div>
        )}

        {/* Card Header Row — Quiet Unpulled Numbers, Highlighted Found Numbers */}
        <div className="flex items-center justify-between gap-1.5 sm:gap-2">
          <h3
            className={`font-display text-base sm:text-lg font-bold tabular-nums ${
              card.found ? 'text-chocobo-gold' : 'text-chocobo-muted'
            }`}
          >
            <Link
              href={cardPageHref}
              className={
                card.found
                  ? 'hover:text-chocobo-gold-bright transition-colors'
                  : 'text-chocobo-muted hover:text-chocobo-gold transition-colors'
              }
            >
              #{paddedId}
            </Link>
          </h3>
          <span
            className={`inline-block rounded px-1.5 sm:px-2 py-0.5 text-[10px] sm:text-[11px] font-semibold ${
              card.found
                ? 'bg-emerald-950/90 text-emerald-300 border border-emerald-500/30'
                : 'bg-white/5 text-chocobo-muted border border-white/10'
            }`}
          >
            {card.found ? 'Found' : 'Unpulled'}
          </span>
        </div>

        {(iconicLabel || card.verificationTier === 'masked_op_confirmed') && (
          <div className="mt-1 flex flex-wrap gap-1">
            {iconicLabel && (
              <span className="inline-block rounded px-1.5 py-0.5 text-[10px] font-medium bg-chocobo-gold/15 border border-chocobo-gold/45 text-chocobo-gold-bright max-w-full truncate">
                ★ {iconicLabel}
              </span>
            )}
            {card.verificationTier === 'masked_op_confirmed' && (
              <span className="inline-block rounded px-1.5 py-0.5 text-[10px] font-medium bg-chocobo-gold/15 border border-chocobo-gold/45 text-chocobo-gold-bright max-w-full truncate">
                {VERIFICATION_TIER_LABELS[card.verificationTier]}
              </span>
            )}
          </div>
        )}

        {/* Card Metadata */}
        <div className="flex-1 flex flex-col mt-2 sm:mt-2.5 text-[11px] sm:text-xs">
          <div className="space-y-1 sm:space-y-1.5 pb-2.5 sm:pb-3">
            {typeof card.price === 'number' && (
              <div className="flex items-baseline justify-between gap-1.5">
                <span className="text-sm font-semibold text-emerald-400 tabular-nums">
                  {formatCompactUsd(card.price)}
                  <span className="hidden sm:inline text-xs font-normal text-chocobo-muted ml-1">
                    (${card.price.toLocaleString()})
                  </span>
                </span>
              </div>
            )}

            {card.grading && (
              <div className="space-y-0.5">
                <p className="text-sky-300 font-medium leading-snug">
                  {formatGradingDisplay(card.grading)}
                  {card.grading.dateGraded && (
                    <span className="hidden sm:inline text-chocobo-muted font-normal ml-1.5 tabular-nums">
                      &middot; {card.grading.dateGraded}
                    </span>
                  )}
                </p>
                {subgradesCompact && (
                  <p className="text-[10px] sm:text-[11px] text-sky-200/80 tabular-nums leading-tight">
                    Subs: {subgradesCompact}
                  </p>
                )}
              </div>
            )}

            {card.found && (
              <div className="text-chocobo-light/90 space-y-0.5 pt-0.5">
                {card.foundBy && (
                  <p className="truncate">
                    <span className="text-chocobo-muted">{attributionPrefix}</span> {card.foundBy}
                  </p>
                )}
                {card.dateFound && (
                  <p className="text-chocobo-muted tabular-nums truncate">
                    {card.dateFound}
                    {card.region ? ` · ${card.region}` : ''}
                  </p>
                )}
                {(pullSourceUrl || marketplaceUrl) && (
                  <div className="flex flex-wrap gap-x-2.5 sm:gap-x-3 gap-y-1 pt-0.5 sm:pt-1">
                    {pullSourceUrl && (
                      <a
                        href={pullSourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-chocobo-gold hover:underline py-0.5"
                      >
                        Source
                      </a>
                    )}
                    {marketplaceUrl && (
                      <a
                        href={marketplaceUrl}
                        target="_blank"
                        rel={
                          isMarketplaceAffiliate
                            ? 'sponsored noopener noreferrer'
                            : 'noopener noreferrer'
                        }
                        className="text-chocobo-gold hover:underline py-0.5"
                      >
                        {marketplaceLabel}
                        {isMarketplaceAffiliate ? ' (Paid Link)' : ''}
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Pinned Card Footer — Always Aligned on Baseline with Comfortable Tap Targets */}
          <div className="mt-auto pt-2 sm:pt-2.5 border-t border-chocobo-gold/15 flex items-center justify-between gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setSelectedCardForDetails(card)}
              className={`inline-flex items-center min-h-[36px] sm:min-h-0 text-[11px] sm:text-xs font-semibold transition-colors py-1 sm:py-0.5 -my-1 sm:my-0 ${
                card.found
                  ? 'text-chocobo-gold hover:text-chocobo-gold-bright'
                  : 'text-chocobo-muted hover:text-chocobo-gold'
              }`}
            >
              Quick View
            </button>
            <Link
              href={cardPageHref}
              className="inline-flex items-center min-h-[36px] sm:min-h-0 text-[11px] sm:text-xs text-chocobo-muted hover:text-chocobo-light transition-colors py-1 sm:py-0.5 -my-1 sm:my-0"
              aria-label={`Open full page for ${activeSeries.name} #${paddedId}`}
            >
              Details &rarr;
            </Link>
          </div>
        </div>
      </article>
    );
  };

  return (
    <>
      {hasMultipleSeries && (
        <div
          role="tablist"
          aria-label="Card Series"
          className="w-full flex flex-wrap items-center gap-2"
        >
          {seriesList.map((s) => {
            const isSelected = s.slug === activeSeries.slug;
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  setActiveSeriesSlug(s.slug);
                  setViewMode(getDefaultViewMode(s));
                  setPage(1);
                }}
                className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-colors border ${
                  isSelected
                    ? 'bg-chocobo-gold text-chocobo-dark border-chocobo-gold font-semibold'
                    : 'bg-chocobo-surface text-chocobo-muted border-chocobo-gold/25 hover:border-chocobo-gold/60 hover:text-chocobo-light'
                }`}
              >
                {s.name}{' '}
                <span className="opacity-85 tabular-nums">
                  ({s.foundCount}/{s.totalCount})
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Unified Dark Toolbar */}
      <div className="w-full bg-chocobo-surface border border-chocobo-gold/25 rounded-lg p-2.5 sm:p-3 space-y-2.5 sm:space-y-3">
        <FilterControls
          embedded
          serialMin={activeSeries.serialMin}
          serialMax={activeSeries.serialMax}
          searchQuery={searchQuery}
          setSearchQuery={(v) => {
            setSearchQuery(v);
            setPage(1);
          }}
          statusFilter={statusFilter}
          setStatusFilter={(v) => {
            setStatusFilter(v);
            setPage(1);
          }}
          sortOrder={sortOrder}
          setSortOrder={(v) => {
            setSortOrder(v);
            setPage(1);
          }}
        />

        <div className="pt-2 sm:pt-2.5 border-t border-chocobo-gold/15">
          {/* Quick Filter Pills with Mobile Right-Edge Fade Mask */}
          <div className="relative">
            <div
              className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto no-scrollbar -mx-0.5 pl-0.5 pr-7 sm:pr-0.5"
              role="group"
              aria-label="Quick filters"
            >
              {quickFilterOptions.map(([key, label]) => {
                const isSelected = quickFilter === key;
                const count = quickFilterCounts[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setQuickFilter(key);
                      if (key === 'found' && statusFilter === 'not-found') {
                        setStatusFilter('all');
                      } else if (key === 'unpulled-iconic' && statusFilter === 'found') {
                        setStatusFilter('all');
                      }
                      setPage(1);
                    }}
                    aria-pressed={isSelected}
                    className={`shrink-0 whitespace-nowrap min-h-[38px] sm:min-h-0 px-3 sm:px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-medium border transition-colors ${
                      isSelected
                        ? 'bg-chocobo-gold text-chocobo-dark border-chocobo-gold font-semibold'
                        : 'bg-chocobo-recessed/70 text-chocobo-muted border-chocobo-gold/20 hover:border-chocobo-gold/50 hover:text-chocobo-light'
                    }`}
                  >
                    {label}{' '}
                    <span
                      className={`tabular-nums ml-0.5 ${
                        isSelected ? 'text-chocobo-dark/80' : 'text-chocobo-muted/75'
                      }`}
                    >
                      ({count})
                    </span>
                  </button>
                );
              })}

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="shrink-0 whitespace-nowrap min-h-[38px] sm:min-h-0 px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-medium text-chocobo-gold hover:text-chocobo-gold-bright underline underline-offset-2 transition-colors"
                >
                  Reset
                </button>
              )}
            </div>
            <div
              aria-hidden="true"
              className="sm:hidden pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-chocobo-surface to-transparent"
            />
          </div>
        </div>
      </div>

      {/* Sticky Quick-Jump #, Match Count, Copy Filter Link, and View Mode Toggle */}
      <div className="sticky top-0 z-20 w-full bg-chocobo-surface/95 backdrop-blur-sm border border-chocobo-gold/30 rounded-lg px-2 py-1.5 sm:px-3 sm:py-2 shadow-md shadow-black/25 flex flex-wrap items-center justify-between gap-1.5 sm:gap-3">
        <div className="flex items-center gap-1.5 sm:gap-2.5 flex-wrap">
          {/* Compact Numeric # Quick-Jump */}
          <form
            noValidate
            onSubmit={handleQuickJump}
            className="inline-flex items-center rounded-md border border-chocobo-gold/30 bg-chocobo-recessed focus-within:border-chocobo-gold focus-within:ring-1 focus-within:ring-chocobo-gold overflow-hidden"
          >
            <label
              htmlFor={`quick-jump-${activeSeries.slug}`}
              className="pl-2 pr-0.5 text-xs font-semibold text-chocobo-gold select-none"
            >
              #
            </label>
            <input
              id={`quick-jump-${activeSeries.slug}`}
              type="text"
              inputMode="numeric"
              enterKeyHint="go"
              value={jumpInput}
              onChange={(e) => {
                setJumpInput(e.target.value);
                if (jumpError) setJumpError(null);
              }}
              placeholder={activeSeries.serialMax.toString().padStart(padWidth, '0')}
              aria-label={`Jump directly to serial number (${activeSeries.serialMin} to ${activeSeries.serialMax})`}
              className="w-12 sm:w-16 min-h-[34px] sm:min-h-0 py-0.5 sm:py-1 bg-transparent text-base sm:text-xs text-chocobo-light placeholder:text-chocobo-muted/55 tabular-nums focus:outline-none"
            />
            <button
              type="submit"
              className="min-h-[34px] sm:min-h-0 px-2 sm:px-2.5 py-0.5 sm:py-1 text-xs font-semibold bg-chocobo-gold/15 text-chocobo-gold-bright hover:bg-chocobo-gold hover:text-chocobo-dark border-l border-chocobo-gold/25 transition-colors"
            >
              Jump
            </button>
          </form>

          {jumpError ? (
            <span role="alert" className="text-[11px] text-chocobo-gold-bright tabular-nums">
              {jumpError}
            </span>
          ) : (
            <span
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className="hidden sm:inline text-xs text-chocobo-muted tabular-nums"
            >
              {effectiveViewMode === 'gallery' && !isGalleryShowingUnpulled
                ? `${galleryDisplayCards.length.toLocaleString()} verified of ${activeSeries.cards.length.toLocaleString()}`
                : `${filteredAndSortedCards.length.toLocaleString()} of ${activeSeries.cards.length.toLocaleString()}`}
              <span className="sr-only"> cards shown</span>
            </span>
          )}

          {(hasActiveFilters || effectiveViewMode === 'matrix') && (
            <button
              type="button"
              onClick={handleCopyFilterLink}
              className="inline-flex items-center min-h-[32px] sm:min-h-0 px-2 py-1 rounded border border-chocobo-gold/30 bg-chocobo-recessed text-[11px] font-medium text-chocobo-muted hover:text-chocobo-gold hover:border-chocobo-gold/60 transition-colors whitespace-nowrap"
            >
              {copiedFilterLink ? (
                'Copied!'
              ) : (
                <>
                  <span className="sm:hidden">Copy Link</span>
                  <span className="hidden sm:inline">Copy Filter Link</span>
                </>
              )}
            </button>
          )}
        </div>

        {(supportsWallView || isSparse || defaultViewForActive === 'gallery') && (
          <div
            className="inline-flex rounded-md border border-chocobo-gold/30 overflow-hidden text-xs font-medium bg-chocobo-recessed ml-auto"
            role="group"
            aria-label="View mode"
          >
            {(isSparse || viewMode === 'gallery') && (
              <button
                type="button"
                onClick={() => {
                  setViewMode('gallery');
                  setPage(1);
                }}
                aria-pressed={effectiveViewMode === 'gallery'}
                className={`min-h-[38px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 sm:py-1 transition-colors whitespace-nowrap ${
                  effectiveViewMode === 'gallery'
                    ? 'bg-chocobo-gold text-chocobo-dark font-semibold'
                    : 'text-chocobo-muted hover:text-chocobo-light'
                }`}
              >
                Found Gallery
              </button>
            )}
            {supportsWallView && (
              <button
                type="button"
                onClick={() => {
                  setViewMode('matrix');
                  setPage(1);
                }}
                aria-pressed={effectiveViewMode === 'matrix'}
                className={`min-h-[38px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 sm:py-1 transition-colors whitespace-nowrap ${
                  effectiveViewMode === 'matrix'
                    ? 'bg-chocobo-gold text-chocobo-dark font-semibold'
                    : 'text-chocobo-muted hover:text-chocobo-light'
                }`}
              >
                {activeSeries.serialMin}&ndash;{activeSeries.serialMax} Wall
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setViewMode('grid');
                setPage(1);
              }}
              aria-pressed={effectiveViewMode === 'grid'}
              className={`min-h-[38px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 sm:py-1 transition-colors whitespace-nowrap ${
                effectiveViewMode === 'grid'
                  ? 'bg-chocobo-gold text-chocobo-dark font-semibold'
                  : 'text-chocobo-muted hover:text-chocobo-light'
              }`}
            >
              {isSparse ? `All ${activeSeries.cards.length}` : 'Grid'}
            </button>
          </div>
        )}
      </div>

      {usePagination && (
        <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs text-chocobo-muted">
          <span className="tabular-nums">
            Showing {(safePage - 1) * PAGE_SIZE + 1}&ndash;
            {Math.min(safePage * PAGE_SIZE, activeGridSource.length)} of{' '}
            {activeGridSource.length.toLocaleString()} serials
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-[36px] sm:min-h-0 px-3 py-1 rounded border border-chocobo-gold/45 text-chocobo-gold disabled:opacity-40 hover:border-chocobo-gold hover:bg-chocobo-gold/10 transition-colors"
            >
              &larr; Prev
            </button>
            <span className="tabular-nums text-chocobo-light">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="min-h-[36px] sm:min-h-0 px-3 py-1 rounded border border-chocobo-gold/45 text-chocobo-gold disabled:opacity-40 hover:border-chocobo-gold hover:bg-chocobo-gold/10 transition-colors"
            >
              Next &rarr;
            </button>
          </div>
        </div>
      )}

      <section className="w-full space-y-5 sm:space-y-6" aria-label={`${activeSeries.name} Serialized Cards`}>
        <h2 className="sr-only">{activeSeries.name} Serialized Cards</h2>

        {effectiveViewMode === 'matrix' ? (
          filteredAndSortedCards.length === 0 ? (
            <div className="text-center py-12 bg-chocobo-surface border border-chocobo-gold/20 rounded-lg space-y-3">
              <p className="text-chocobo-muted text-sm">No cards match your current filters.</p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded-md border border-chocobo-gold/60 text-xs font-semibold text-chocobo-gold hover:bg-chocobo-gold hover:text-chocobo-dark transition-colors"
                >
                  Reset all filters
                </button>
              )}
            </div>
          ) : (
            <CompactMatrixView
              cards={filteredAndSortedCards}
              allCards={activeSeries.cards}
              matchedIds={hasNarrowingFilters ? matchedIds : undefined}
              iconicMap={iconicMap}
              padWidth={padWidth}
              onSelectCard={(card) => setSelectedCardForDetails(card)}
            />
          )
        ) : effectiveViewMode === 'gallery' ? (
          <>
            {/* Upfront Museum Grid of Verified Discoveries */}
            <div className="space-y-2.5 sm:space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base sm:text-lg font-bold text-chocobo-gold tabular-nums">
                  {isGalleryShowingUnpulled
                    ? `Matching Serials (${visibleCards.length})`
                    : `Verified Discoveries (${visibleCards.length} / ${activeSeries.cards.length})`}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('grid');
                    setPage(1);
                  }}
                  className="text-xs font-medium text-chocobo-muted hover:text-chocobo-gold transition-colors"
                >
                  Browse all {activeSeries.cards.length} slots &rarr;
                </button>
              </div>

              {visibleCards.length === 0 ? (
                <div className="text-center py-10 bg-chocobo-surface border border-chocobo-gold/20 rounded-lg space-y-3">
                  <p className="text-chocobo-muted text-sm">
                    No verified cards match your current filters.
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="inline-flex items-center min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded-md border border-chocobo-gold/60 text-xs font-semibold text-chocobo-gold hover:bg-chocobo-gold hover:text-chocobo-dark transition-colors"
                    >
                      Reset all filters
                    </button>
                  )}
                </div>
              ) : (
                <div
                  className={`grid gap-2.5 sm:gap-4 ${
                    visibleCards.length <= 9 && visibleCards.length % 3 === 0
                      ? 'grid-cols-2 md:grid-cols-3'
                      : 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4'
                  }`}
                >
                  {visibleCards.map(renderCardTile)}
                </div>
              )}
            </div>

            {/* Compact Inline 1–N Spatial Census Wall Directly Below Found Gallery */}
            {supportsWallView && (
              <div className="space-y-2.5 sm:space-y-3 pt-2 border-t border-chocobo-gold/15">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-display text-base sm:text-lg font-bold text-chocobo-gold tabular-nums">
                    {activeSeries.serialMin}&ndash;{activeSeries.serialMax} Spatial Census Wall
                  </h2>
                  <p className="text-xs text-chocobo-muted tabular-nums">
                    {activeSeries.foundCount} verified &middot;{' '}
                    {Math.max(0, activeSeries.cards.length - activeSeries.foundCount)}{' '}
                    {hasCensusSlabs ? 'untracked' : 'unpulled'}
                  </p>
                </div>
                <CompactMatrixView
                  cards={filteredAndSortedCards}
                  allCards={activeSeries.cards}
                  matchedIds={hasNarrowingFilters ? matchedIds : undefined}
                  iconicMap={iconicMap}
                  padWidth={padWidth}
                  onSelectCard={(card) => setSelectedCardForDetails(card)}
                />
              </div>
            )}
          </>
        ) : visibleCards.length === 0 ? (
          <div className="text-center py-12 bg-chocobo-surface border border-chocobo-gold/20 rounded-lg space-y-3">
            <p className="text-chocobo-muted text-sm">No cards match your current filters.</p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded-md border border-chocobo-gold/60 text-xs font-semibold text-chocobo-gold hover:bg-chocobo-gold hover:text-chocobo-dark transition-colors"
              >
                Reset all filters
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4">
            {visibleCards.map(renderCardTile)}
          </div>
        )}
      </section>

      {usePagination && totalPages > 1 && (
        <div className="w-full pt-2 flex items-center justify-center gap-3 text-xs sm:text-sm">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => {
              setPage((p) => Math.max(1, p - 1));
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded border border-chocobo-gold/45 text-chocobo-gold disabled:opacity-40 hover:border-chocobo-gold hover:bg-chocobo-gold/10 transition-colors"
          >
            &larr; Previous Page
          </button>
          <span className="text-chocobo-muted tabular-nums">
            Page {safePage} of {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => {
              setPage((p) => Math.min(totalPages, p + 1));
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded border border-chocobo-gold/45 text-chocobo-gold disabled:opacity-40 hover:border-chocobo-gold hover:bg-chocobo-gold/10 transition-colors"
          >
            Next Page &rarr;
          </button>
        </div>
      )}

      {lightboxOpen && lightboxSlides.length > 0 && (
        <CardLightbox
          open={lightboxOpen}
          onClose={() => setLightboxOpen(false)}
          slides={lightboxSlides}
          index={lightboxIndex}
        />
      )}

      {selectedCardForDetails && (
        <CardDetails
          card={selectedCardForDetails}
          isOpen={Boolean(selectedCardForDetails)}
          onClose={() => setSelectedCardForDetails(null)}
          onPrev={selectedCardIndex > 0 ? handlePrevCard : undefined}
          onNext={
            selectedCardIndex >= 0 && selectedCardIndex < stepperCards.length - 1
              ? handleNextCard
              : undefined
          }
          positionLabel={
            selectedCardIndex >= 0
              ? `${selectedCardIndex + 1} / ${stepperCards.length}`
              : undefined
          }
          seriesName={activeSeries.name}
          padWidth={padWidth}
          cardHrefPrefix={cardHrefPrefix}
          submitHrefPrefix={submitHrefPrefix}
          seriesQuerySuffix={seriesQuerySuffix}
          iconicMap={iconicMap}
          onOpenLightbox={
            selectedSlideIndex !== undefined
              ? () => {
                  setLightboxIndex(selectedSlideIndex);
                  setLightboxOpen(true);
                }
              : undefined
          }
        />
      )}
    </>
  );
}
