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
import ShareMarketCiteButton from '@/components/ShareMarketCiteButton';
import TrackedAffiliateLink from '@/components/TrackedAffiliateLink';
import {
  buildTcgplayerAffiliateProductUrl,
  buildTcgplayerAffiliateSearchUrl,
  computeAthDrawdownPct,
  computeMsrpMultiple,
  formatCentsUsd,
  formatSiblingVariantLabel,
  getPrintStatus,
  isBoosterBoxType,
  matchesBoxQuery,
  SEALED_PRODUCT_TYPE_LABELS,
  type PrintStatus,
} from '@/lib/sealed-pricing';
import type { SealedChartPoint, SealedProductRecord } from '@/lib/sealed-store';

type TimeRange = '90D' | '1Y' | 'ALL';
type ChartMode = 'return' | 'price' | 'per_pack';

const RANGE_DAYS: Record<Exclude<TimeRange, 'ALL'>, number> = {
  '90D': 90,
  '1Y': 365,
};

const LINE_COLORS = ['#ff5a1f', '#3b82f6', '#10b981', '#a855f7'] as const;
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
  disclosureText?: string;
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
  disclosureText,
}: BoxComparatorProps) {
  const router = useRouter();
  const [range, setRange] = useState<TimeRange>('1Y');
  const [mode, setMode] = useState<ChartMode>('return');
  const [copied, setCopied] = useState(false);
  const [pickerValue, setPickerValue] = useState('');
  const [pickerFilter, setPickerFilter] = useState('');

  const selectedSlugs = useMemo(
    () => initialProducts.map((p) => p.slug),
    [initialProducts]
  );

  const availableToAdd = useMemo(() => {
    const selectedSet = new Set(selectedSlugs);
    return allEnBoxes.filter(
      (b) =>
        !selectedSet.has(b.slug) &&
        (!pickerFilter.trim() || matchesBoxQuery(b, pickerFilter))
    );
  }, [allEnBoxes, selectedSlugs, pickerFilter]);

  const navigateWithSlugs = (nextSlugs: string[]) => {
    const unique = Array.from(new Set(nextSlugs)).slice(0, MAX_BOXES);
    if (unique.length === 0) {
      router.replace('/boxes/compare?boxes=none', { scroll: false });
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

  const { chartData, spansMultipleYears, commonBaselineIso } = useMemo(() => {
    if (initialProducts.length === 0) {
      return { chartData: [], spansMultipleYears: false, commonBaselineIso: null };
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
      return { chartData: [], spansMultipleYears: false, commonBaselineIso: null };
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
          const firstMs = Date.parse(`${commonDates[0]}T00:00:00Z`);
          const lastMs = Date.parse(`${commonDates[commonDates.length - 1]}T00:00:00Z`);
          const spanDays = (lastMs - firstMs) / 86_400_000;
          if (spanDays >= 21 || range === 'ALL') {
            windowDates = commonDates;
          } else {
            // Selected timeframe has <21d overlap; check if full archive has a wider common window
            const earliestAcrossAll = initialProducts
              .map((p) => allDates.find((d) => priceMaps.get(p.slug)?.has(d)))
              .filter((d): d is string => Boolean(d))
              .sort((a, b) => a.localeCompare(b));
            const earliestCommon = earliestAcrossAll[earliestAcrossAll.length - 1];
            const widerCommon = earliestCommon ? allDates.filter((d) => d >= earliestCommon) : [];
            windowDates = widerCommon.length > commonDates.length ? widerCommon : commonDates;
          }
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
        } else if (mode === 'per_pack') {
          row[p.slug] =
            p.packsPerUnit > 0 ? Math.round((cents / p.packsPerUnit) * 100) / 10000 : null;
        } else {
          row[p.slug] = Math.round(cents) / 100;
        }
      }
      return row;
    });

    const multiYear =
      windowDates.length >= 2 &&
      windowDates[0].slice(0, 4) !== windowDates[windowDates.length - 1].slice(0, 4);

    return {
      chartData: rows,
      spansMultipleYears: multiYear,
      commonBaselineIso: windowDates[0] ?? null,
    };
  }, [initialProducts, initialSeriesBySlug, range, mode]);

  const productNameBySlug = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of initialProducts) {
      map.set(p.slug, `${p.setName} · ${formatSiblingVariantLabel(p)}`);
    }
    return map;
  }, [initialProducts]);

  const shareUrl = useMemo(() => {
    const base = (
      process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://serializedtracker.com'
    ).replace(/\/+$/, '');
    const qs = selectedSlugs.length > 0 ? `?boxes=${encodeURIComponent(selectedSlugs.join(','))}` : '';
    return `${base}/boxes/compare${qs}`;
  }, [selectedSlugs]);

  const comparisonMarkdown = useMemo(() => {
    const esc = (s: string) => s.replace(/\|/g, '\\|');
    const fmtPct = (v: number | null) =>
      v === null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
    const lines = [
      '**MTG Sealed Box Comparison (USD)**',
      '',
      '| SKU | TCG Market | eBay Sold | $/Pack | 90D / 1Y |',
      '| :--- | ---: | ---: | ---: | ---: |',
    ];
    for (const p of initialProducts) {
      const primary = p.latestTcgMarketCents ?? p.latestEbayMarketCents;
      const perPack = primary && p.packsPerUnit > 0 ? Math.round(primary / p.packsPerUnit) : null;
      lines.push(
        `| ${esc(p.name)} (${p.setCode}) | ${formatCentsUsd(p.latestTcgMarketCents)} | ${formatCentsUsd(p.latestEbayMarketCents)} | ${formatCentsUsd(perPack)} | ${fmtPct(p.change90dPct)} / ${fmtPct(p.change1yPct ?? null)} |`
      );
    }
    lines.push('', `Interactive chart & comps: ${shareUrl}`);
    return lines.join('\n');
  }, [initialProducts, shareUrl]);

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Selector & Share Bar */}
      <section className="neon-bento rounded-2xl p-4 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {initialProducts.map((p, idx) => {
              const color = LINE_COLORS[idx % LINE_COLORS.length];
              const shortLabel = productNameBySlug.get(p.slug) ?? p.setName;
              return (
                <span
                  key={p.slug}
                  className="neon-recessed inline-flex items-center gap-2 rounded-full pl-3 pr-2 py-1 text-xs font-medium text-white"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: color, boxShadow: `0 0 8px ${color}` }}
                  />
                  <span className="max-w-[200px] sm:max-w-[260px] truncate">{shortLabel}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveBox(p.slug)}
                    aria-label={`Remove ${p.name} from comparison`}
                    className="ml-0.5 rounded-full px-1.5 py-0.5 text-chocobo-muted hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              );
            })}
            {initialProducts.length === 0 && (
              <span className="text-xs text-chocobo-muted">
                Select up to {MAX_BOXES} sealed SKUs below to compare side by side.
              </span>
            )}
          </div>

          {initialProducts.length > 0 ? (
            <ShareMarketCiteButton
              markdownText={comparisonMarkdown}
              shareUrl={shareUrl}
              placement="box-comparator"
              label="Copy Reddit / Discord Table"
              compact
            />
          ) : (
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.04] px-3.5 py-1.5 text-xs font-semibold text-white hover:border-chocobo-gold/50 hover:text-chocobo-gold transition-colors shrink-0 cursor-pointer"
            >
              {copied ? '✓ Share Link Copied' : 'Copy Share Link'}
            </button>
          )}
        </div>

        {selectedSlugs.length < MAX_BOXES && allEnBoxes.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <label htmlFor="add-compare-box" className="font-mono text-xs text-chocobo-muted shrink-0">
              Add SKU ({selectedSlugs.length}/{MAX_BOXES}):
            </label>
            <input
              type="search"
              value={pickerFilter}
              onChange={(e) => setPickerFilter(e.target.value)}
              placeholder="Filter options (e.g. FF, Play, Case)…"
              aria-label="Filter comparison SKU list"
              className="neon-recessed sm:w-52 rounded-xl px-3 py-2 text-base sm:text-xs text-white placeholder:text-chocobo-muted/60 focus:border-chocobo-gold focus:outline-none"
            />
            <select
              id="add-compare-box"
              value={pickerValue}
              onChange={(e) => handleAddBox(e.target.value)}
              className="neon-recessed flex-1 sm:max-w-md rounded-xl px-3 py-2 text-base sm:text-sm text-white focus:border-chocobo-gold focus:outline-none"
            >
              <option value="">
                Choose a sealed box, bundle, pack, or case ({availableToAdd.length})…
              </option>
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
      <section className="neon-bento rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-white">
              Historical Price Comparison
            </h2>
            <p className="text-xs text-chocobo-muted">
              {mode === 'return'
                ? `Normalized % return from the common overlapping start date${commonBaselineIso ? ` (Common baseline: ${commonBaselineIso})` : ''}.`
                : mode === 'per_pack'
                  ? 'Implied USD price per booster pack across boxes and packs.'
                  : 'Daily TCGplayer Market (or eBay Sold fallback) unit price in USD.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="neon-recessed inline-flex rounded-full p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setMode('return')}
                className={`rounded-full px-3 py-1 font-medium transition-all cursor-pointer ${
                  mode === 'return'
                    ? 'neon-pill-cobalt'
                    : 'text-chocobo-muted hover:text-white'
                }`}
              >
                % Return
              </button>
              <button
                type="button"
                onClick={() => setMode('price')}
                className={`rounded-full px-3 py-1 font-medium transition-all cursor-pointer ${
                  mode === 'price'
                    ? 'neon-pill-cobalt'
                    : 'text-chocobo-muted hover:text-white'
                }`}
              >
                Raw $
              </button>
              <button
                type="button"
                onClick={() => setMode('per_pack')}
                className={`rounded-full px-3 py-1 font-medium transition-all cursor-pointer ${
                  mode === 'per_pack'
                    ? 'neon-pill-cobalt'
                    : 'text-chocobo-muted hover:text-white'
                }`}
              >
                $/Pack
              </button>
            </div>

            <div className="neon-recessed inline-flex rounded-full p-0.5 font-mono text-xs">
              {(['90D', '1Y', 'ALL'] as TimeRange[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setRange(tf)}
                  className={`rounded-full px-2.5 py-1 font-medium transition-all cursor-pointer ${
                    range === tf
                      ? 'neon-pill-ember'
                      : 'text-chocobo-muted hover:text-white'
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
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis
                  dataKey="ts"
                  type="number"
                  scale="time"
                  domain={['dataMin', 'dataMax']}
                  tickFormatter={(val: number) => formatTickTs(val, spansMultipleYears)}
                  stroke="rgba(255,255,255,0.18)"
                  tick={{ fontSize: 11, fill: '#8a929e' }}
                  minTickGap={28}
                />
                <YAxis
                  stroke="rgba(255,255,255,0.18)"
                  tick={{ fontSize: 11, fill: '#8a929e' }}
                  tickFormatter={(val: number) =>
                    mode === 'return'
                      ? `${val > 0 ? '+' : ''}${Math.round(val)}%`
                      : val >= 1000
                        ? `$${(val / 1000).toFixed(1)}k`
                        : mode === 'per_pack' && val > 0 && val < 25 && !Number.isInteger(val)
                          ? `$${val.toFixed(1)}`
                          : `$${Math.round(val)}`
                  }
                  domain={['auto', 'auto']}
                  width={58}
                />
                {mode === 'return' && (
                  <ReferenceLine
                    y={0}
                    stroke="rgba(255,255,255,0.16)"
                    strokeDasharray="4 4"
                  />
                )}
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#090b0e',
                    border: '1px solid rgba(255,255,255,0.12)',
                    borderRadius: '0.75rem',
                    color: '#f4f5f8',
                    fontSize: '12px',
                    boxShadow: '0 14px 32px rgba(0,0,0,0.75)',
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
                    if (mode === 'per_pack') {
                      return [`${formatCentsUsd(Math.round(num * 100))}/pk`, displayName];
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
          <div className="neon-recessed rounded-xl p-8 text-center text-sm text-chocobo-muted">
            Select at least one box with historical price snapshots to render the chart.
          </div>
        )}
      </section>

      {/* Side-by-Side Comparison Table + FTC Affiliate Disclosure */}
      {initialProducts.length > 0 && (
        <div className="space-y-2.5">
          {disclosureText ? (
            <aside
              aria-label="Affiliate disclosure"
              className="neon-recessed rounded-xl px-3.5 py-2 text-[11px] leading-relaxed text-chocobo-muted"
            >
              {disclosureText}
            </aside>
          ) : null}
          <section className="neon-bento overflow-x-auto rounded-2xl">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/[0.07]">
                  <th className="sticky left-0 z-10 bg-[#0E1015] py-3.5 pl-4 pr-3 font-mono text-[10px] uppercase tracking-wider text-chocobo-muted w-44">
                    Metric (USD)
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
                            style={{ backgroundColor: color, boxShadow: `0 0 8px ${color}` }}
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-white group-hover:text-chocobo-gold transition-colors leading-snug">
                              {p.name}
                            </div>
                            <div className="mt-0.5 text-xs font-mono text-chocobo-gold/85">
                              {p.setCode} · {SEALED_PRODUCT_TYPE_LABELS[p.productType]}
                            </div>
                          </div>
                        </Link>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-xs sm:text-sm">
                <tr>
                  <td className="sticky left-0 z-10 bg-[#0E1015] py-3 pl-4 pr-3 font-medium text-chocobo-muted">
                    TCGplayer Market
                  </td>
                  {initialProducts.map((p) => (
                    <td
                      key={p.slug}
                      className="px-4 py-3 text-base font-bold text-white tabular-nums"
                    >
                      <div>{formatCentsUsd(p.latestTcgMarketCents)}</div>
                      {p.latestTcgLowCents ? (
                        <div className="mt-0.5 font-mono text-[11px] font-normal text-sky-300">
                          Low {formatCentsUsd(p.latestTcgLowCents)}
                        </div>
                      ) : null}
                    </td>
                  ))}
                </tr>

                <tr>
                  <td className="sticky left-0 z-10 bg-[#0E1015] py-3 pl-4 pr-3 font-medium text-chocobo-muted">
                    eBay Sold Comps
                  </td>
                  {initialProducts.map((p) => (
                    <td key={p.slug} className="px-4 py-3 font-semibold text-emerald-300 tabular-nums">
                      {formatCentsUsd(p.latestEbayMarketCents)}
                    </td>
                  ))}
                </tr>

                <tr>
                  <td className="sticky left-0 z-10 bg-[#0E1015] py-3 pl-4 pr-3 font-medium text-chocobo-muted">
                    Per-Pack
                  </td>
                  {initialProducts.map((p) => {
                    const primary = p.latestTcgMarketCents ?? p.latestEbayMarketCents;
                    const perPack =
                      primary && p.packsPerUnit > 0 ? Math.round(primary / p.packsPerUnit) : null;
                    return (
                      <td key={p.slug} className="px-4 py-3 text-white/90 tabular-nums">
                        {formatCentsUsd(perPack)}
                        <span className="ml-1 text-xs text-chocobo-muted">
                          ({p.packsPerUnit}p)
                        </span>
                      </td>
                    );
                  })}
                </tr>

                <tr>
                  <td className="sticky left-0 z-10 bg-[#0E1015] py-3 pl-4 pr-3 font-medium text-chocobo-muted">
                    90D / 1Y %
                  </td>
                  {initialProducts.map((p) => (
                    <td key={p.slug} className="px-4 py-3 tabular-nums">
                      <div className="flex items-center gap-2">
                        <DeltaText pct={p.change90dPct} />
                        <span className="text-white/25">/</span>
                        <DeltaText pct={p.change1yPct ?? null} />
                      </div>
                    </td>
                  ))}
                </tr>

                <tr>
                  <td className="sticky left-0 z-10 bg-[#0E1015] py-3 pl-4 pr-3 font-medium text-chocobo-muted">
                    ATH &amp; % off ATH
                  </td>
                  {initialProducts.map((p) => {
                    const primary = p.latestTcgMarketCents ?? p.latestEbayMarketCents;
                    const drawdown = computeAthDrawdownPct(primary, p.allTimeHighCents);
                    return (
                      <td key={p.slug} className="px-4 py-3 tabular-nums">
                        <div className="font-semibold text-white">
                          {formatCentsUsd(p.allTimeHighCents)}
                        </div>
                        <div className="text-xs text-chocobo-muted">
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
                  <td className="sticky left-0 z-10 bg-[#0E1015] py-3 pl-4 pr-3 font-medium text-chocobo-muted">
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
                            <span className="ml-1.5 text-xs text-chocobo-muted">
                              ({formatCentsUsd(p.msrpCents)})
                            </span>
                          </div>
                        ) : (
                          <span className="text-white/30">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>

                <tr>
                  <td className="sticky left-0 z-10 bg-[#0E1015] py-3 pl-4 pr-3 font-medium text-chocobo-muted">
                    Release Date
                  </td>
                  {initialProducts.map((p) => (
                    <td key={p.slug} className="px-4 py-3 text-white/85 tabular-nums">
                      {p.releaseDate ?? '—'}
                    </td>
                  ))}
                </tr>

                <tr>
                  <td className="sticky left-0 z-10 bg-[#0E1015] py-3 pl-4 pr-3 font-medium text-chocobo-muted">
                    Print Status
                  </td>
                  {initialProducts.map((p) => (
                    <td key={p.slug} className="px-4 py-3">
                      {printStatusBadge(getPrintStatus(p.releaseDate))}
                    </td>
                  ))}
                </tr>

                <tr>
                  <td className="sticky left-0 z-10 bg-[#0E1015] py-3 pl-4 pr-3 font-medium text-chocobo-muted">
                    Attributes
                  </td>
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
                          <span className="text-xs text-chocobo-muted">In-Universe Standard</span>
                        )}
                      </div>
                    </td>
                  ))}
                </tr>

                <tr>
                  <td className="sticky left-0 z-10 bg-[#0E1015] py-3 pl-4 pr-3 font-medium text-chocobo-muted">
                    Buy Now (Paid)
                  </td>
                  {initialProducts.map((p) => {
                    const tcgUrl = p.tcgplayerProductId
                      ? buildTcgplayerAffiliateProductUrl(p.tcgplayerProductId, {
                          subId1: 'compare',
                        })
                      : buildTcgplayerAffiliateSearchUrl(p.name, { subId1: 'compare' });
                    const ebaySuffix =
                      p.productType === 'collector_box' || isBoosterBoxType(p.productType)
                        ? ' -empty -case -pack'
                        : p.productType === 'gift_bundle'
                          ? ' -empty -case'
                          : '';
                    const ebayUrl = buildEbayAffiliateSearchUrl(`MTG ${p.name}${ebaySuffix}`, {
                      customId: `cmp-${p.slug.slice(0, 56)}`,
                    });
                    return (
                      <td key={p.slug} className="px-4 py-3">
                        <div className="flex flex-wrap gap-2">
                          <TrackedAffiliateLink
                            href={tcgUrl}
                            merchant="tcgplayer"
                            placement="compare"
                            slug={p.slug}
                            setCode={p.setCode}
                            productType={p.productType}
                            priceCents={p.latestTcgLowCents ?? p.latestTcgMarketCents}
                            className="inline-flex items-center rounded-full neon-pill-ember px-3 py-1 text-xs font-semibold transition-opacity hover:opacity-95"
                          >
                            TCGplayer ↗
                          </TrackedAffiliateLink>
                          <TrackedAffiliateLink
                            href={ebayUrl}
                            merchant="ebay"
                            placement="compare"
                            slug={p.slug}
                            setCode={p.setCode}
                            productType={p.productType}
                            priceCents={p.latestEbayMarketCents}
                            className="inline-flex items-center rounded-full border border-emerald-400/35 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                          >
                            eBay ↗
                          </TrackedAffiliateLink>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </section>
        </div>
      )}
    </div>
  );
}
