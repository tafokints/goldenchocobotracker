'use client';

import { formatCompactUsd } from '@/lib/format';
import {
  formatGradingDisplay,
  formatMatrixGradeShort,
  formatSubgradesCompact,
} from '@/lib/grading';
import { GOLDEN_CHOCOBO_ICONIC_NUMBERS, getIconicLabel } from '@/lib/iconic-numbers';
import type { ResolvedCard } from '@/lib/types';

interface CompactMatrixViewProps {
  cards: ResolvedCard[];
  allCards?: ResolvedCard[];
  matchedIds?: Set<number>;
  iconicMap?: Record<number, string>;
  padWidth?: number;
  onSelectCard: (card: ResolvedCard) => void;
}

export default function CompactMatrixView({
  cards,
  allCards,
  matchedIds,
  iconicMap = GOLDEN_CHOCOBO_ICONIC_NUMBERS,
  padWidth = 2,
  onSelectCard,
}: CompactMatrixViewProps) {
  const displayCards = allCards ?? cards;
  const isFiltering = Boolean(matchedIds && matchedIds.size < displayCards.length);

  return (
    <div className="space-y-2.5 sm:space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] sm:text-xs text-chocobo-muted bg-chocobo-surface border border-chocobo-gold/20 rounded-lg px-3 sm:px-4 py-2">
        <div className="flex flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5 text-chocobo-light">
            <span className="w-2.5 h-2.5 rounded-sm bg-chocobo-gold inline-block" /> Found
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-chocobo-recessed border border-chocobo-light/20 inline-block" />{' '}
            Unpulled
          </span>
          <span className="inline-flex items-center gap-1.5 text-chocobo-gold-bright">
            <span className="text-chocobo-gold-bright" aria-hidden="true">
              ★
            </span>{' '}
            Iconic / Grail
          </span>
          {isFiltering && matchedIds && (
            <span className="inline-flex items-center gap-1 text-chocobo-gold-bright font-medium tabular-nums">
              &middot; {matchedIds.size} highlighted
            </span>
          )}
        </div>
        <span className="hidden sm:inline">Click any tile for full details</span>
        <span className="sm:hidden">Tap any tile for details</span>
      </div>

      <div
        className={`grid gap-1.5 sm:gap-2 ${
          displayCards.length === 100
            ? 'grid-cols-5 sm:grid-cols-10'
            : 'grid-cols-5 sm:grid-cols-7 md:grid-cols-11'
        }`}
      >
        {displayCards.map((card) => {
          const padded = card.id.toString().padStart(padWidth, '0');
          const iconic = getIconicLabel(card.id, iconicMap);
          const hasPrice = typeof card.price === 'number';
          const shortGrade = card.grading ? formatMatrixGradeShort(card.grading) : '';
          const compactSubs = card.grading?.subgrades
            ? formatSubgradesCompact(card.grading.subgrades)
            : null;
          const isMatched = !matchedIds || matchedIds.has(card.id);
          const isDimmed = isFiltering && !isMatched;
          const isHighlighted = isFiltering && isMatched;

          return (
            <button
              key={card.id}
              type="button"
              onClick={() => onSelectCard(card)}
              title={`${card.name} — ${
                card.found ? `Found${card.foundBy ? ` by ${card.foundBy}` : ''}` : 'Unpulled'
              }${iconic ? ` · ${iconic}` : ''}${
                card.grading ? ` · ${formatGradingDisplay(card.grading)}` : ''
              }${compactSubs ? ` (${compactSubs})` : ''}${
                hasPrice ? ` · $${card.price!.toLocaleString()}` : ''
              }`}
              className={`relative aspect-square rounded-md border p-1 sm:p-1.5 flex flex-col items-center justify-center transition-all hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocobo-gold ${
                card.found
                  ? 'bg-chocobo-gold/20 border-chocobo-gold/75 text-chocobo-gold-bright hover:bg-chocobo-gold/25'
                  : iconic
                    ? 'bg-chocobo-surface/85 border-chocobo-gold/50 text-chocobo-light/90 hover:border-chocobo-gold'
                    : 'bg-chocobo-recessed/85 border-chocobo-light/15 text-chocobo-muted/80 hover:border-chocobo-gold/40 hover:text-chocobo-light'
              } ${
                isDimmed
                  ? 'opacity-25 hover:opacity-75'
                  : isHighlighted
                    ? 'ring-1 ring-chocobo-gold/80 shadow-sm'
                    : ''
              }`}
            >
              {iconic && (
                <span
                  aria-label={iconic}
                  className="absolute top-0.5 right-1 text-[10px] leading-none text-chocobo-gold-bright"
                >
                  ★
                </span>
              )}
              <span className="font-display text-xs sm:text-sm md:text-base font-bold tabular-nums leading-none">
                #{padded}
              </span>
              {shortGrade && (
                <span className="text-[9px] sm:text-[10px] text-sky-300 font-semibold leading-tight mt-0.5 max-w-full truncate">
                  {shortGrade}
                </span>
              )}
              {hasPrice && (
                <span
                  className={`text-[9px] sm:text-[10px] text-emerald-300 font-semibold tabular-nums leading-tight ${
                    shortGrade ? 'mt-0' : 'mt-0.5 sm:mt-1'
                  }`}
                >
                  {formatCompactUsd(card.price!)}
                </span>
              )}
              {!shortGrade && !hasPrice && (
                <span
                  className={`text-[10px] leading-tight mt-1 ${
                    card.found ? 'text-chocobo-light/90 font-medium' : 'text-chocobo-muted/80'
                  }`}
                >
                  {card.found ? 'Found' : '—'}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
