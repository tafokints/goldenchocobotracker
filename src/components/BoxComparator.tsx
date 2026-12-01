'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { buildEbayAffiliateSearchUrl } from '@/lib/affiliate';
import {
  buildTcgplayerAffiliateProductUrl,
  computeAthDrawdownPct,
  computeMsrpMultiple,
  formatCentsUsd,
  getPrintStatus,
  type PrintStatus,
} from '@/lib/sealed-pricing';
import type { SealedChartPoint, SealedProductRecord } from '@/lib/sealed-store';

type TimeRange = '90D' | '1Y' | 'ALL';
type ChartMode = 'return' | 'price';

const RANGE_DAYS: Record<Exclude<TimeRange, 'ALL'>, number> = {
  '90D': 90,
  '1Y': 365,
};

const LINE_COLORS = ['#e0b341', '#f97316', '#38bdf8', '#c084fc'] as const;
const MAX_BOXES = 4;

export interface BoxOption {
  slug: string;
  name: string;
  setName: string;
  setCode: string;
  latestTcgMarketCents: number | null;
}

interface BoxComparatorProps {
  initialProducts: SealedProductRecord[];
  initialSeriesBySlug: Record<string, SealedChartPoint[]>;
  allEnBoxes: BoxOption[];
}

function formatShortDate(iso: string, includeYear = false): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const monthNames = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  const m = Number(parts[1]) - 1;
  const d = Number(parts[2]);
  return includeYear
    ? `${monthNames[m] ?? parts[1]} ${d}, ${parts[0]}`
    : `${monthNames[m] ?? parts[1]} ${d}`;
}

function formatTickTs(ts: number, includeYear = false): string {
  if (!Number.isFinite(ts)) return '';
  const iso = new Date(ts).toISOString().slice(0, 10);
  return formatShortDate(iso, includeYear);
}

function printStatusBadge(status: PrintStatus) {
  switch (status) {
    case 'pre_release':
      return (
        <span className="inline-flex items-center rounded border border-sky-400/35 bg-sky-400/15 px-1.5 py-0.5 text-[11px] font-medium text-sky-200">
          Pre-Release
        </span>
      );
    case 'recent':
      return (
        <span className="inline-flex items-center rounded border border-emerald-400/35 bg-emerald-400/15 px-1.5 py-0.5 text-[11px] font-medium text-emerald-200">
          Recent Release
        </span>
      );
    case 'out_of_print':
      return (
        <span className="inline-flex items-center rounded border border-amber-400/35 bg-amber-400/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-200">
          Out of Print
        </span>
      );
  }
}

function DeltaText({ pct }: { pct: number | null | undefined }) {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return <span className="text-chocobo-light/40">—</span>;
  }
  const positive = pct > 0;
  const negative = pct < 0;
  const cls = positive
    ? 'text-emerald-300'
    : negative
      ? 'text-rose-300'
      : 'text-chocobo-light/70';
  return (
    <span className={`font-semibold tabular-nums ${cls}`}>
      {positive ? '+' : ''}
      {pct.toFixed(1)}%
    </span>
  );
}

export default function BoxComparator({
  initialProducts,
  initialSeriesBySlug,
  allEnBoxes,
}: BoxComparatorProps) {
  const router = useRouter();
  const [range, setRange] = useState<TimeRange>('1Y');
  const [mode, setMode] = useState<ChartMode>('return');
  const [copied, setCopied] = useState(false);
  const [pickerValue, setPickerValue] = useState('');

  const selectedSlugs = useMemo(
    () => initialProducts.map((p) => p.slug),
    [initialProducts]
  );

  const availableToAdd = useMemo(() => {
    const selectedSet = new Set(selectedSlugs);
    return allEnBoxes.filter((b) => !selectedSet.has(b.slug));
  }, [allEnBoxes, selectedSlugs]);

  const navigateWithSlugs = (nextSlugs: string[]) => {
    const unique = Array.from(new Set(nextSlugs)).slice(0, MAX_BOXES);
    if (unique.length === 0) {
      router.replace('/boxes/compare', { scroll: false });
      return;
    }
    router.replace(`/boxes/compare?boxes=${encodeURIComponent(unique.join(','))}`, {
      scroll: false,
    });
  };

  const handleAddBox = (slug: string) => {
    if (!slug || selectedSlugs.includes(slug) || selectedSlugs.length >= MAX_BOXES) return;
    setPickerValue('');
    navigateWithSlugs([...selectedSlugs, slug]);
  };

  const handleRemoveBox = (slug: string) => {
    navigateWithSlugs(selectedSlugs.filter((s) => s !== slug));
  };

  const handleCopyLink = async () => {
    try {
      const url = window.location.href;
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored if clipboard unavailable
    }
  };

  const { chartData, spansMultipleYears } = useMemo(() => {
    if (initialProducts.length === 0) {
      return { chartData: [], spansMultipleYears: false };
    }

    // Build per-slug date -> priceCents maps
    const priceMaps = new Map<string, Map<string, number>>();
    const allDatesSet = new Set<string>();

    for (const p of initialProducts) {
      const map = new Map<string, number>();
      const pts = initialSeriesBySlug[p.slug] ?? [];
      for (const pt of pts) {
        const cents = pt.tcgMarketCents ?? pt.ebayMarketCents;
        if (cents !== null && cents > 0) {
          map.set(pt.date, cents);
          allDatesSet.add(pt.date);
        }
      }
      priceMaps.set(p.slug, map);
    }

    const allDates = Array.from(allDatesSet).sort((a, b) => a.localeCompare(b));
    if (allDates.length === 0) {
      return { chartData: [], spansMultipleYears: false };
    }

    // Apply timeframe filter
    let windowDates = allDates;
    if (range !== 'ALL') {
      const latestIso = allDates[allDates.length - 1];
      const cutoff = new Date(`${latestIso}T00:00:00.000Z`);
      cutoff.setUTCDate(cutoff.getUTCDate() - RANGE_DAYS[range]);
      const cutoffIso = cutoff.toISOString().slice(0, 10);
      const sliced = allDates.filter((d) => d >= cutoffIso);
      if (sliced.length >= 2) {
        windowDates = sliced;
      }
    }

    // For % Return mode, align to the common start date across boxes with data in this window
    if (mode === 'return') {
      const firstDates: string[] = [];
      for (const p of initialProducts) {
        const map = priceMaps.get(p.slug);
        if (!map) continue;
        const first = windowDates.find((d) => map.has(d));
        if (first) firstDates.push(first);
      }
      if (firstDates.length > 1) {
        const commonStart = firstDates.sort((a, b) => a.localeCompare(b))[firstDates.length - 1];
        const commonDates = windowDates.filter((d) => d >= commonStart);
        if (commonDates.length >= 2) {
          windowDates = commonDates;
        }
      }
    }

    // Find baseline cents per box in windowDates for % Return mode
    const baseCents = new Map<string, number>();
    for (const p of initialProducts) {
      const map = priceMaps.get(p.slug);
      if (!map) continue;
      for (const d of windowDates) {
        const v = map.get(d);
        if (v !== undefined && v > 0) {
          baseCents.set(p.slug, v);
          break;
        }
      }
    }

    const rows = windowDates.map((date) => {
      const row: Record<string, string | number | null> = {
        date,
        ts: Date.parse(`${date}T00:00:00Z`),
      };
      for (const p of initialProducts) {
        const cents = priceMaps.get(p.slug)?.get(date) ?? null;
        if (cents === null) {
          row[p.slug] = null;
        } else if (mode === 'return') {
          const base = baseCents.get(p.slug);
          row[p.slug] =
            base && base > 0 ? Math.round(((cents - base) / base) * 1000) / 10 : null;
        } else {
          row[p.slug] = Math.round(cents) / 100;
        }
      }
      return row;
    });

    const multiYear =
      windowDates.length >= 2 &&
      windowDates[0].slice(0, 4) !== windowDates[windowDates.length - 1].slice(0, 4);

    return { chartData: rows, spansMultipleYears: multiYear };
  }, [initialProducts, initialSeriesBySlug, range, mode]);

  const productNameBySlug = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of initialProducts) {
      map.set(
        p.slug,
        p.edition === 'special_edition' ? `${p.setName} (Special Edition)` : p.setName
      );
    }
    return map;
  }, [initialProducts]);

  return (
    <div className="space-y-6">
      {/* Selector & Share Bar */}
      <section className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/75 p-4 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {initialProducts.map((p, idx) => {
              const color = LINE_COLORS[idx % LINE_COLORS.length];
              const shortLabel =
                p.edition === 'special_edition' ? `${p.setName} (SE)` : p.setName;
              return (
                <span
                  key={p.slug}
                  className="inline-flex items-center gap-2 rounded-full border border-chocobo-gold/30 bg-chocobo-dark/85 pl-3 pr-2 py-1 text-xs font-medium text-chocobo-light"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <span className="max-w-[180px] sm:max-w-[220px] truncate">{shortLabel}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveBox(p.slug)}
                    aria-label={`Remove ${p.name} from comparison`}
                    className="ml-0.5 rounded-full px-1 text-chocobo-light/55 hover:bg-white/10 hover:text-chocobo-light transition-colors cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              );
            })}
            {initialProducts.length === 0 && (
              <span className="text-xs text-chocobo-light/55">
                Select up to {MAX_BOXES} Collector Boxes to compare side by side.
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={handleCopyLink}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-chocobo-gold/35 bg-chocobo-gold/10 px-3 py-1.5 text-xs font-semibold text-chocobo-gold hover:bg-chocobo-gold/20 transition-colors shrink-0 cursor-pointer"
          >
            {copied ? '✓ Share Link Copied' : 'Copy Share Link'}
          </button>
        </div>

        {selectedSlugs.length < MAX_BOXES && availableToAdd.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <label htmlFor="add-compare-box" className="text-xs text-chocobo-light/65 shrink-0">
              Add box ({selectedSlugs.length}/{MAX_BOXES}):
            </label>
            <select
              id="add-compare-box"
              value={pickerValue}
              onChange={(e) => handleAddBox(e.target.value)}
              className="flex-1 sm:max-w-md rounded-lg border border-chocobo-gold/25 bg-chocobo-dark/80 px-3 py-2 text-base sm:text-sm text-chocobo-light focus:border-chocobo-gold focus:outline-none"
            >
              <option value="">Choose an English Collector Booster Box…</option>
              {availableToAdd.map((b) => (
                <option key={b.slug} value={b.slug}>
                  {b.name} ({b.setCode})
                  {b.latestTcgMarketCents ? ` — ${formatCentsUsd(b.latestTcgMarketCents)}` : ''}
                </option>
              ))}
            </select>
          </div>
        )}
      </section>

      {/* Multi-Box Comparison Chart */}
      <section className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/75 p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-chocobo-light">
              Historical Price Comparison
            </h2>
            <p className="text-xs text-chocobo-light/60">
              {mode === 'return'
                ? 'Normalized % return from the common start date in the selected window.'
                : 'Daily TCGplayer Market (or eBay fallback) box price in USD.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-chocobo-gold/20 bg-chocobo-dark/80 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setMode('return')}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                  mode === 'return'
                    ? 'bg-chocobo-gold text-chocobo-dark'
                    : 'text-chocobo-light/70 hover:text-chocobo-gold'
                }`}
              >
                % Return
              </button>
              <button
                type="button"
                onClick={() => setMode('price')}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                  mode === 'price'
                    ? 'bg-chocobo-gold text-chocobo-dark'
                    : 'text-chocobo-light/70 hover:text-chocobo-gold'
                }`}
              >
                Raw $ Price
              </button>
            </div>

            <div className="inline-flex rounded-lg border border-chocobo-gold/20 bg-chocobo-dark/80 p-0.5 text-xs">
              {(['90D', '1Y', 'ALL'] as TimeRange[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setRange(tf)}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                    range === tf
                      ? 'bg-chocobo-gold text-chocobo-dark'
                      : 'text-chocobo-light/70 hover:text-chocobo-gold'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>
        </div>

        {chartData.length > 0 ? (
          <div className="h-72 sm:h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 10, right: 14, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(212,175,55,0.12)" />
                <XAxis
                  dataKey="ts"
                  type="number"
                  scale="time"
                  domain={['dataMin', 'dataMax']}
                  tickFormatter={(val: number) => formatTickTs(val, spansMultipleYears)}
                  stroke="rgba(245,235,214,0.45)"
                  tick={{ fontSize: 11, fill: 'rgba(245,235,214,0.65)' }}
                  minTickGap={28}
                />
                <YAxis
                  stroke="rgba(245,235,214,0.45)"
                  tick={{ fontSize: 11, fill: 'rgba(245,235,214,0.65)' }}
                  tickFormatter={(val: number) =>
                    mode === 'return'
                      ? `${val > 0 ? '+' : ''}${Math.round(val)}%`
                      : val >= 1000
                        ? `$${(val / 1000).toFixed(1)}k`
                        : `$${Math.round(val)}`
                  }
                  domain={['auto', 'auto']}
                  width={58}
                />
                {mode === 'return' && (
                  <ReferenceLine
                    y={0}
                    stroke="rgba(245,235,214,0.25)"
                    strokeDasharray="4 4"
                  />
                )}
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#16130e',
                    border: '1px solid rgba(212,175,55,0.35)',
                    borderRadius: '0.5rem',
                    color: '#f5ebd6',
                    fontSize: '12px',
                  }}
                  labelFormatter={(label) => {
                    const num = typeof label === 'number' ? label : Number(label);
                    return Number.isFinite(num)
                      ? formatTickTs(num, true)
                      : formatShortDate(String(label));
                  }}
                  formatter={(value, name) => {
                    const num = typeof value === 'number' ? value : Number(value);
                    const displayName = productNameBySlug.get(String(name)) ?? String(name);
                    if (!Number.isFinite(num)) return ['—', displayName];
                    if (mode === 'return') {
                      const sign = num > 0 ? '+' : '';
                      return [`${sign}${num.toFixed(1)}%`, displayName];
                    }
                    return [formatCentsUsd(Math.round(num * 100)), displayName];
                  }}
                />
                {initialProducts.map((p, idx) => {
                  const color = LINE_COLORS[idx % LINE_COLORS.length];
                  return (
                    <Line
                      key={p.slug}
                      type="monotone"
                      dataKey={p.slug}
                      name={p.slug}
                      stroke={color}
                      strokeWidth={2.25}
                      dot={chartData.length <= 15}
                      activeDot={{ r: 5, fill: color }}
                      connectNulls
                      isAnimationActive={false}
                    />
                  );
                })}
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="rounded-lg border border-chocobo-gold/15 bg-chocobo-dark/60 p-8 text-center text-sm text-chocobo-light/60">
            Select at least one box with historical price snapshots to render the chart.
          </div>
        )}
      </section>

      {/* Side-by-Side Comparison Table */}
      {initialProducts.length > 0 && (
        <section className="overflow-x-auto rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/75">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-chocobo-gold/15">
                <th className="py-3.5 pl-4 pr-3 text-xs uppercase tracking-wider text-chocobo-light/55 w-44">
                  Metric
                </th>
                {initialProducts.map((p, idx) => {
                  const color = LINE_COLORS[idx % LINE_COLORS.length];
                  return (
                    <th key={p.slug} className="px-4 py-3.5 min-w-[200px] align-top">
                      <Link
                        href={`/boxes/${p.slug}`}
                        className="group flex items-start gap-2.5"
                      >
                        <span
                          className="mt-1.5 h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-chocobo-light group-hover:text-chocobo-gold transition-colors leading-snug">
                            {p.name}
                          </div>
                          <div className="mt-0.5 text-xs font-mono text-chocobo-gold/80">
                            {p.setCode}
                          </div>
                        </div>
                      </Link>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-chocobo-gold/10 text-xs sm:text-sm">
              <tr>
                <td className="py-3 pl-4 pr-3 font-medium text-chocobo-light/65">
                  TCGplayer Market
                </td>
                {initialProducts.map((p) => (
                  <td
                    key={p.slug}
                    className="px-4 py-3 font-display text-base font-bold text-chocobo-gold tabular-nums"
                  >
                    {formatCentsUsd(p.latestTcgMarketCents)}
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-3 pl-4 pr-3 font-medium text-chocobo-light/65">
                  eBay Sold (PC)
                </td>
                {initialProducts.map((p) => (
                  <td key={p.slug} className="px-4 py-3 font-semibold text-orange-300 tabular-nums">
                    {formatCentsUsd(p.latestEbayMarketCents)}
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-3 pl-4 pr-3 font-medium text-chocobo-light/65">Per-Pack</td>
                {initialProducts.map((p) => {
                  const primary = p.latestTcgMarketCents ?? p.latestEbayMarketCents;
                  const perPack =
                    primary && p.packsPerUnit > 0 ? Math.round(primary / p.packsPerUnit) : null;
                  return (
                    <td key={p.slug} className="px-4 py-3 text-chocobo-light/85 tabular-nums">
                      {formatCentsUsd(perPack)}
                      <span className="ml-1 text-xs text-chocobo-light/45">
                        ({p.packsPerUnit}p)
                      </span>
                    </td>
                  );
                })}
              </tr>

              <tr>
                <td className="py-3 pl-4 pr-3 font-medium text-chocobo-light/65">90D / 1Y %</td>
                {initialProducts.map((p) => (
                  <td key={p.slug} className="px-4 py-3 tabular-nums">
                    <div className="flex items-center gap-2">
                      <DeltaText pct={p.change90dPct} />
                      <span className="text-chocobo-light/30">/</span>
                      <DeltaText pct={p.change1yPct ?? null} />
                    </div>
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-3 pl-4 pr-3 font-medium text-chocobo-light/65">
                  ATH &amp; % off ATH
                </td>
                {initialProducts.map((p) => {
                  const primary = p.latestTcgMarketCents ?? p.latestEbayMarketCents;
                  const drawdown = computeAthDrawdownPct(primary, p.allTimeHighCents);
                  return (
                    <td key={p.slug} className="px-4 py-3 tabular-nums">
                      <div className="font-semibold text-chocobo-light">
                        {formatCentsUsd(p.allTimeHighCents)}
                      </div>
                      <div className="text-xs text-chocobo-light/55">
                        {drawdown === null
                          ? '—'
                          : drawdown === 0
                            ? 'At ATH'
                            : `${drawdown.toFixed(1)}% off ATH`}
                      </div>
                    </td>
                  );
                })}
              </tr>

              <tr>
                <td className="py-3 pl-4 pr-3 font-medium text-chocobo-light/65">
                  MSRP Multiple
                </td>
                {initialProducts.map((p) => {
                  const primary = p.latestTcgMarketCents ?? p.latestEbayMarketCents;
                  const mult = computeMsrpMultiple(primary, p.msrpCents);
                  return (
                    <td key={p.slug} className="px-4 py-3 tabular-nums">
                      {mult !== null ? (
                        <div>
                          <span className="font-semibold text-chocobo-gold">
                            {mult.toFixed(1)}× MSRP
                          </span>
                          <span className="ml-1.5 text-xs text-chocobo-light/50">
                            ({formatCentsUsd(p.msrpCents)})
                          </span>
                        </div>
                      ) : (
                        <span className="text-chocobo-light/40">—</span>
                      )}
                    </td>
                  );
                })}
              </tr>

              <tr>
                <td className="py-3 pl-4 pr-3 font-medium text-chocobo-light/65">Release Date</td>
                {initialProducts.map((p) => (
                  <td key={p.slug} className="px-4 py-3 text-chocobo-light/80 tabular-nums">
                    {p.releaseDate ?? '—'}
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-3 pl-4 pr-3 font-medium text-chocobo-light/65">Print Status</td>
                {initialProducts.map((p) => (
                  <td key={p.slug} className="px-4 py-3">
                    {printStatusBadge(getPrintStatus(p.releaseDate))}
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-3 pl-4 pr-3 font-medium text-chocobo-light/65">Attributes</td>
                {initialProducts.map((p) => (
                  <td key={p.slug} className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {p.isUniversesBeyond && (
                        <span className="inline-flex items-center rounded border border-orange-400/35 bg-orange-400/15 px-1.5 py-0.5 text-[11px] font-medium text-orange-200">
                          Universes Beyond
                        </span>
                      )}
                      {p.hasSerializedCards && (
                        <span className="inline-flex items-center rounded border border-purple-400/35 bg-purple-400/15 px-1.5 py-0.5 text-[11px] font-medium text-purple-200">
                          Serialized{p.serializedNote ? ` · ${p.serializedNote}` : ''}
                        </span>
                      )}
                      {!p.isUniversesBeyond && !p.hasSerializedCards && (
                        <span className="text-xs text-chocobo-light/45">In-Universe Standard</span>
                      )}
                    </div>
                  </td>
                ))}
              </tr>

              <tr>
                <td className="py-3 pl-4 pr-3 font-medium text-chocobo-light/65">Buy Now</td>
                {initialProducts.map((p) => {
                  const tcgUrl = p.tcgplayerProductId
                    ? buildTcgplayerAffiliateProductUrl(p.tcgplayerProductId)
                    : null;
                  const ebayUrl = buildEbayAffiliateSearchUrl(`MTG ${p.name}`, {
                    customId: `cmp-${p.slug.slice(0, 56)}`,
                  });
                  return (
                    <td key={p.slug} className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        {tcgUrl && (
                          <a
                            href={tcgUrl}
                            target="_blank"
                            rel="noopener noreferrer sponsored"
                            className="inline-flex items-center rounded-md border border-chocobo-gold/40 bg-chocobo-gold/15 px-2.5 py-1 text-xs font-semibold text-chocobo-gold hover:bg-chocobo-gold/25 transition-colors"
                          >
                            TCGplayer ↗
                          </a>
                        )}
                        <a
                          href={ebayUrl}
                          target="_blank"
                          rel="noopener noreferrer sponsored"
                          className="inline-flex items-center rounded-md border border-orange-400/35 bg-orange-400/10 px-2.5 py-1 text-xs font-semibold text-orange-200 hover:bg-orange-400/20 transition-colors"
                        >
                          eBay ↗
                        </a>
                      </div>
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
