'use client';

import { useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import type { TrackerSummary } from '@/lib/multi-tracker';
import { mixRgb, parseHexColor, resolveTrackerPalette, rgbToHex } from '@/lib/theme';

type HubSortMode = 'featured' | 'pct_found' | 'largest_run';

interface HubDirectoryProps {
  trackers: TrackerSummary[];
  defaultTrackerSlug: string;
}

const SORT_OPTIONS: ReadonlyArray<{ value: HubSortMode; label: string }> = [
  { value: 'featured', label: 'Featured' },
  { value: 'pct_found', label: '% Found' },
  { value: 'largest_run', label: 'Largest Run' },
];

export default function HubDirectory({ trackers, defaultTrackerSlug }: HubDirectoryProps) {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<HubSortMode>('featured');

  const filteredAndSorted = useMemo(() => {
    const cleanQuery = query.trim().toLowerCase();
    const filtered = cleanQuery
      ? trackers.filter((tracker) => {
          const haystack = [
            tracker.name,
            tracker.setName,
            tracker.game,
            tracker.motifLabel || '',
            tracker.description,
            tracker.slug,
          ]
            .join(' ')
            .toLowerCase();
          return haystack.includes(cleanQuery);
        })
      : trackers;

    if (sortBy === 'featured') {
      return filtered;
    }

    return [...filtered].sort((a, b) => {
      if (sortBy === 'pct_found') {
        const pctA = a.totalSerials > 0 ? a.foundCount / a.totalSerials : 0;
        const pctB = b.totalSerials > 0 ? b.foundCount / b.totalSerials : 0;
        if (pctB !== pctA) return pctB - pctA;
        return b.foundCount - a.foundCount;
      }

      if (b.totalSerials !== a.totalSerials) {
        return b.totalSerials - a.totalSerials;
      }
      return b.foundCount - a.foundCount;
    });
  }, [trackers, query, sortBy]);

  return (
    <div id="trackers" className="space-y-4 sm:space-y-5 scroll-mt-16">
      {/* Dark-Ledger Search + Sort Toolbar */}
      <div className="bg-chocobo-surface border border-chocobo-gold/25 rounded-lg p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 min-w-0">
          <label htmlFor="hub-tracker-search" className="sr-only">
            Search serialized trackers
          </label>
          <input
            id="hub-tracker-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search trackers by card, set, or game..."
            className={`w-full min-h-[38px] rounded-md bg-chocobo-recessed border border-chocobo-gold/25 focus:border-chocobo-gold text-base sm:text-sm text-chocobo-light placeholder:text-chocobo-muted/80 px-3 py-1.5 focus:outline-none transition-colors ${
              query ? 'pr-16' : 'pr-3'
            }`}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-medium text-chocobo-muted hover:text-chocobo-gold px-2 py-1 rounded"
            >
              Clear
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2.5 shrink-0">
          <span className="text-xs text-chocobo-muted tabular-nums">
            {filteredAndSorted.length} of {trackers.length}{' '}
            {trackers.length === 1 ? 'tracker' : 'trackers'}
          </span>
          <div
            className="inline-flex items-center rounded-md border border-chocobo-gold/30 bg-chocobo-recessed p-0.5 text-xs"
            role="group"
            aria-label="Sort trackers"
          >
            <span className="hidden md:inline px-2 text-[11px] text-chocobo-muted font-medium">
              Sort:
            </span>
            {SORT_OPTIONS.map((opt) => {
              const active = sortBy === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setSortBy(opt.value)}
                  aria-pressed={active}
                  className={`min-h-[36px] px-2.5 py-1 rounded font-medium transition-colors ${
                    active
                      ? 'bg-chocobo-gold text-chocobo-dark font-semibold'
                      : 'text-chocobo-muted hover:text-chocobo-light'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Tracker Cards Grid */}
      {filteredAndSorted.length === 0 ? (
        <div className="bg-chocobo-surface border border-chocobo-gold/20 rounded-lg p-8 text-center space-y-3">
          <p className="text-sm text-chocobo-muted">
            No published trackers match &ldquo;{query.trim()}&rdquo;.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSortBy('featured');
            }}
            className="inline-flex items-center justify-center min-h-[38px] px-4 py-1.5 rounded-md border border-chocobo-gold/50 text-xs font-semibold text-chocobo-gold hover:bg-chocobo-gold hover:text-chocobo-dark transition-colors"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <section
          className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5"
          aria-label="Published trackers"
        >
          {filteredAndSorted.map((tracker) => {
            const href = tracker.slug === defaultTrackerSlug ? '/' : `/t/${tracker.slug}`;
            const statsHref =
              tracker.slug === defaultTrackerSlug ? '/stats' : `/t/${tracker.slug}/stats`;
            const pct =
              tracker.totalSerials > 0 ? (tracker.foundCount / tracker.totalSerials) * 100 : 0;
            const bgRgb = parseHexColor(tracker.bgHex);
            const liftedSurfaceHex = bgRgb
              ? rgbToHex(mixRgb(bgRgb, { r: 255, g: 255, b: 255 }, 0.085))
              : undefined;
            const palette = resolveTrackerPalette({
              bgHex: tracker.bgHex,
              accentHex: tracker.accentHex,
              surfaceHex: liftedSurfaceHex,
            });

            return (
              <article
                key={tracker.id}
                className="rounded-lg p-4 sm:p-6 flex flex-col justify-between gap-4 border shadow-md shadow-black/25 transition-all hover:-translate-y-0.5"
                style={{
                  backgroundColor: palette.surfaceHex,
                  borderColor: `${palette.accentHex}45`,
                  borderTopWidth: '3px',
                  borderTopColor: palette.accentHex,
                }}
              >
                <div className="flex items-start gap-3.5">
                  {tracker.referenceImageUrl && (
                    <Link
                      href={href}
                      className="relative w-16 sm:w-20 aspect-[5/7] shrink-0 rounded overflow-hidden border"
                      style={{
                        backgroundColor: palette.recessedHex,
                        borderColor: `${palette.accentHex}66`,
                      }}
                      aria-label={`Open ${tracker.name}`}
                    >
                      <Image
                        src={tracker.referenceImageUrl}
                        alt={`${tracker.name} reference card`}
                        fill
                        sizes="80px"
                        className="object-contain p-0.5"
                      />
                    </Link>
                  )}

                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span
                        className="text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded border"
                        style={{
                          backgroundColor: palette.recessedHex,
                          borderColor: `${palette.accentHex}55`,
                          color: palette.accentBrightHex,
                        }}
                      >
                        {tracker.motifLabel || tracker.game}
                      </span>
                      <span
                        className="text-xs tabular-nums"
                        style={{ color: palette.mutedHex }}
                      >
                        {tracker.seriesCount} series &middot;{' '}
                        {tracker.totalSerials.toLocaleString()} serials
                      </span>
                    </div>
                    <h2
                      className="font-display text-lg sm:text-xl font-bold"
                      style={{ color: palette.accentBrightHex }}
                    >
                      <Link href={href} className="hover:underline">
                        {tracker.name}
                      </Link>
                    </h2>
                    <p className="text-xs" style={{ color: palette.mutedHex }}>
                      {tracker.setName}
                    </p>
                    <p
                      className="text-xs sm:text-sm leading-relaxed"
                      style={{ color: palette.fgHex, opacity: 0.9 }}
                    >
                      {tracker.description}
                    </p>
                  </div>
                </div>

                <div className="space-y-3.5">
                  <div>
                    <div className="flex items-baseline justify-between mb-1.5 gap-2">
                      <span
                        className="font-display text-sm font-bold tabular-nums"
                        style={{ color: palette.accentBrightHex }}
                      >
                        {tracker.foundCount} / {tracker.totalSerials} Found
                      </span>
                      <span
                        className="text-xs font-semibold tabular-nums"
                        style={{ color: palette.mutedHex }}
                      >
                        {pct.toFixed(1)}% &middot;{' '}
                        {Math.max(0, tracker.totalSerials - tracker.foundCount)} unpulled
                      </span>
                    </div>
                    <div
                      className="w-full rounded-full h-2.5 border overflow-hidden"
                      style={{
                        backgroundColor: palette.recessedHex,
                        borderColor: `${palette.accentHex}45`,
                      }}
                    >
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.max(pct, tracker.foundCount > 0 ? 2 : 0)}%`,
                          backgroundColor: palette.accentHex,
                        }}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2.5">
                    <Link
                      href={href}
                      className="flex-1 inline-flex items-center justify-center min-h-[40px] text-center font-semibold py-2 px-4 rounded-md text-sm transition-opacity hover:opacity-90"
                      style={{
                        backgroundColor: palette.accentHex,
                        color: palette.recessedHex,
                      }}
                    >
                      Open Tracker &rarr;
                    </Link>
                    <Link
                      href={statsHref}
                      className="inline-flex items-center justify-center min-h-[40px] border hover:bg-white/5 font-semibold py-2 px-4 rounded-md text-sm transition-colors"
                      style={{
                        borderColor: `${palette.accentHex}88`,
                        color: palette.accentBrightHex,
                      }}
                    >
                      Stats
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
