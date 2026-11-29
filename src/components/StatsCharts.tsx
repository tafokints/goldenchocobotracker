'use client';

import { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCompactUsd } from '@/lib/format';
import type { ComputedStats } from '@/lib/stats';
import { mixRgb, parseHexColor, rgbToHex } from '@/lib/theme';

function rgbaFromHex(hex: string, alpha: number, fallback: string): string {
  const rgb = parseHexColor(hex);
  if (!rgb) return fallback;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

function formatGradeChartLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'Graded';
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return `Grade ${trimmed}`;
  }
  return trimmed;
}

function formatSaleAgeShort(ts: number, spanDays: number): string {
  if (!Number.isFinite(ts)) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  if (spanDays <= 75) {
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  }
  return d.toLocaleDateString('en-US', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  });
}

type PriceScaleMode = 'linear' | 'log';
type PriceHistoryPoint = ComputedStats['priceHistory'][number];

interface TrendChartPoint extends PriceHistoryPoint {
  plotTimestamp: number;
  rawPrice: number | null;
  gradedPrice: number | null;
}

interface TooltipEntry {
  name?: string | number;
  value?: number | string | ReadonlyArray<number | string>;
  color?: string;
  fill?: string;
  stroke?: string;
  payload?: unknown;
}

interface CustomTooltipProps {
  active?: boolean;
  label?: string | number;
  payload?: ReadonlyArray<TooltipEntry>;
}

function buildLogScaleConfig(prices: number[]): {
  domainMin: number;
  domainMax: number;
  ticks: number[];
} | null {
  const valid = prices.filter((p) => Number.isFinite(p) && p > 0);
  if (valid.length === 0) return null;

  const minPrice = Math.min(...valid);
  const maxPrice = Math.max(...valid);
  const minExp = Math.floor(Math.log10(minPrice)) - 1;
  const maxExp = Math.ceil(Math.log10(maxPrice)) + 1;

  const generateCandidates = (multipliers: number[]) => {
    const out: number[] = [];
    for (let exp = minExp; exp <= maxExp; exp++) {
      const base = Math.pow(10, exp);
      for (const mult of multipliers) {
        const val = base * mult;
        if (val > 0) out.push(val);
      }
    }
    return out;
  };

  const candidates = generateCandidates([1, 2, 5]);

  let minIdx = 0;
  for (let i = 0; i < candidates.length; i++) {
    if (candidates[i] <= minPrice) {
      minIdx = i;
    } else {
      break;
    }
  }

  let maxIdx = candidates.length - 1;
  for (let i = 0; i < candidates.length; i++) {
    if (candidates[i] >= maxPrice) {
      maxIdx = i;
      break;
    }
  }

  if (minIdx === maxIdx) {
    minIdx = Math.max(0, minIdx - 1);
    maxIdx = Math.min(candidates.length - 1, maxIdx + 1);
  }

  const domainMin = candidates[minIdx];
  const domainMax = candidates[maxIdx];
  let ticks = candidates.slice(minIdx, maxIdx + 1);

  if (ticks.length > 8) {
    const sparser = generateCandidates([1, 5]).filter((v) => v >= domainMin && v <= domainMax);
    ticks =
      sparser.length > 8
        ? generateCandidates([1]).filter((v) => v >= domainMin && v <= domainMax)
        : sparser;
    if (ticks[0] !== domainMin) ticks = [domainMin, ...ticks];
    if (ticks[ticks.length - 1] !== domainMax) ticks = [...ticks, domainMax];
  }

  return { domainMin, domainMax, ticks };
}

function PriceTrendTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const matchedEntry =
    payload.find((entry) => {
      const p = entry.payload as TrendChartPoint | undefined;
      return Boolean(p && typeof p.price === 'number');
    }) ?? payload[0];
  const point = matchedEntry?.payload as TrendChartPoint | undefined;
  if (!point || typeof point.price !== 'number') return null;

  const conditionLabel = point.isGraded ? point.gradeDisplay || 'Graded' : 'Raw';

  return (
    <div className="bg-chocobo-dark border border-chocobo-gold/50 rounded-md px-3 py-2 text-xs shadow-xl space-y-0.5">
      <p className="flex items-baseline gap-1.5 whitespace-nowrap">
        <span className="font-display font-bold text-chocobo-gold">{point.label}</span>
        <span className="text-chocobo-muted">&mdash;</span>
        <span className="font-semibold text-emerald-400 tabular-nums">
          ${point.price.toLocaleString()}
        </span>
      </p>
      <p className="flex items-center gap-1.5">
        <span
          className="inline-block w-2 h-2 rounded-full shrink-0"
          style={{ backgroundColor: point.isGraded ? '#38BDF8' : 'rgb(var(--theme-accent-rgb))' }}
          aria-hidden="true"
        />
        <span className={point.isGraded ? 'text-sky-300 font-medium' : 'text-chocobo-gold-bright font-medium'}>
          {conditionLabel}
        </span>
      </p>
      <p className="text-chocobo-muted tabular-nums">
        {point.date}
        {point.platform ? ` · ${point.platform}` : ''}
      </p>
    </div>
  );
}

function LedgerTooltip({
  active,
  payload,
  label,
  accentHex,
}: CustomTooltipProps & { accentHex: string }) {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="bg-chocobo-dark border border-chocobo-gold/50 rounded-md px-3 py-2 text-xs shadow-xl space-y-1">
      {label !== undefined && label !== '' && (
        <p className="font-semibold text-chocobo-light tabular-nums">{String(label)}</p>
      )}
      {payload.map((entry, idx) => {
        const numericVal =
          typeof entry.value === 'number' ? entry.value : Number(entry.value ?? 0);
        const swatch = entry.color || entry.stroke || entry.fill || accentHex;
        return (
          <div
            key={`${String(entry.name ?? idx)}-${idx}`}
            className="flex items-center justify-between gap-3"
          >
            <span className="flex items-center gap-1.5 text-chocobo-muted">
              <span
                className="inline-block w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: swatch }}
              />
              {String(entry.name ?? 'Value')}
            </span>
            <span className="font-semibold text-chocobo-gold tabular-nums">
              {Number.isFinite(numericVal)
                ? numericVal.toLocaleString()
                : String(entry.value ?? '')}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function GradePieTooltip({
  active,
  payload,
  totalGraded,
}: CustomTooltipProps & { totalGraded: number }) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0];
  const count = typeof item.value === 'number' ? item.value : Number(item.value ?? 0);
  const pct = totalGraded > 0 ? ((count / totalGraded) * 100).toFixed(1) : '0.0';
  const displayName = formatGradeChartLabel(String(item.name ?? ''));

  return (
    <div className="bg-chocobo-dark border border-chocobo-gold/50 rounded-md px-3 py-2 text-xs shadow-xl">
      <p className="font-semibold text-chocobo-light">{displayName}</p>
      <p className="text-chocobo-gold font-semibold tabular-nums mt-0.5">
        {count} {count === 1 ? 'card' : 'cards'}{' '}
        <span className="text-chocobo-muted font-normal">({pct}%)</span>
      </p>
    </div>
  );
}

interface StatsChartsProps {
  priceRanges: ComputedStats['priceRanges'];
  findsByMonth: ComputedStats['findsByMonth'];
  priceHistory: ComputedStats['priceHistory'];
  gradingStats: ComputedStats['gradingStats'];
  pullChannelDistribution?: ComputedStats['pullChannelDistribution'];
  regionDistribution?: ComputedStats['regionDistribution'];
  foundCount?: number;
  accentHex?: string;
  bgHex?: string;
  mutedHex?: string;
}

export default function StatsCharts({
  priceRanges,
  findsByMonth,
  priceHistory,
  gradingStats,
  pullChannelDistribution = [],
  regionDistribution = [],
  foundCount,
  accentHex = '#D6A73D',
  bgHex = '#1B1612',
  mutedHex = '#B5A694',
}: StatsChartsProps) {
  const [priceScale, setPriceScale] = useState<PriceScaleMode>('linear');

  const chartColors = useMemo(() => {
    const accentRgb = parseHexColor(accentHex);
    const brightHex = accentRgb
      ? rgbToHex(mixRgb(accentRgb, { r: 255, g: 255, b: 255 }, 0.24))
      : '#E8C468';

    return {
      accent: accentHex,
      accentBright: brightHex,
      graded: '#38BDF8',
      gradedBright: '#7DD3FC',
      bg: bgHex,
      gridStroke: rgbaFromHex(accentHex, 0.16, 'rgba(214, 167, 61, 0.16)'),
      axisStroke: rgbaFromHex(accentHex, 0.3, 'rgba(214, 167, 61, 0.3)'),
      axisTick: { fill: mutedHex, fontSize: 11 },
      cursorFill: rgbaFromHex(accentHex, 0.08, 'rgba(214, 167, 61, 0.08)'),
      cursorStroke: rgbaFromHex(accentHex, 0.45, 'rgba(214, 167, 61, 0.45)'),
      barTranslucent: rgbaFromHex(accentHex, 0.58, 'rgba(214, 167, 61, 0.58)'),
      gradePalette: [accentHex, '#38BDF8', brightHex, '#4ADE80', '#A78B56', '#C08457'],
    };
  }, [accentHex, bgHex, mutedHex]);

  const positivePriceHistory = useMemo(
    () => priceHistory.filter((entry) => entry.price > 0),
    [priceHistory]
  );

  const canUseLogScale = positivePriceHistory.length >= 2;
  const effectiveScale: PriceScaleMode =
    priceScale === 'log' && canUseLogScale ? 'log' : 'linear';

  const rawTrendPoints = useMemo(
    () => (effectiveScale === 'log' ? positivePriceHistory : priceHistory),
    [effectiveScale, positivePriceHistory, priceHistory]
  );

  const { trendChartData, rawSalesCount, gradedSalesCount, timeDomain, spanDays } = useMemo(() => {
    const sorted = [...rawTrendPoints].sort(
      (a, b) => a.timestamp - b.timestamp || a.cardId - b.cardId
    );
    const seenTs = new Map<number, number>();
    let rawCount = 0;
    let gradedCount = 0;

    const points: TrendChartPoint[] = sorted.map((entry) => {
      const countAtTs = seenTs.get(entry.timestamp) ?? 0;
      seenTs.set(entry.timestamp, countAtTs + 1);
      // Tiny sub-second offset ensures same-day transactions remain individually hoverable
      const plotTimestamp = entry.timestamp + countAtTs * 1000;
      if (entry.isGraded) {
        gradedCount += 1;
      } else {
        rawCount += 1;
      }
      return {
        ...entry,
        plotTimestamp,
        rawPrice: entry.isGraded ? null : entry.price,
        gradedPrice: entry.isGraded ? entry.price : null,
      };
    });

    if (points.length === 0) {
      return {
        trendChartData: points,
        rawSalesCount: 0,
        gradedSalesCount: 0,
        timeDomain: ['dataMin', 'dataMax'] as [number | 'dataMin', number | 'dataMax'],
        spanDays: 0,
      };
    }

    const minTs = points[0].plotTimestamp;
    const maxTs = points[points.length - 1].plotTimestamp;
    const computedSpanDays = Math.max(0, (maxTs - minTs) / 86_400_000);
    const padMs =
      minTs === maxTs
        ? 86_400_000 * 7
        : Math.max(86_400_000 * 3, Math.round((maxTs - minTs) * 0.05));

    return {
      trendChartData: points,
      rawSalesCount: rawCount,
      gradedSalesCount: gradedCount,
      timeDomain: [minTs - padMs, maxTs + padMs] as [number, number],
      spanDays: computedSpanDays,
    };
  }, [rawTrendPoints]);

  const logScaleConfig = useMemo(
    () =>
      effectiveScale === 'log'
        ? buildLogScaleConfig(positivePriceHistory.map((p) => p.price))
        : null,
    [effectiveScale, positivePriceHistory]
  );

  const totalFoundReference = useMemo(() => {
    const cumulativeFromMonths =
      findsByMonth.length > 0 ? findsByMonth[findsByMonth.length - 1].cumulative : 0;
    return Math.max(foundCount ?? 0, cumulativeFromMonths);
  }, [foundCount, findsByMonth]);

  const pullOriginLabeledCount = useMemo(
    () => pullChannelDistribution.reduce((sum, item) => sum + item.count, 0),
    [pullChannelDistribution]
  );

  const regionLabeledCount = useMemo(
    () => regionDistribution.reduce((sum, item) => sum + item.count, 0),
    [regionDistribution]
  );

  const discoverySummary = useMemo(() => {
    if (findsByMonth.length === 0) return 'No pull discoveries recorded yet.';
    const latest = findsByMonth[findsByMonth.length - 1];
    return `Cumulative discovery chart across ${findsByMonth.length} months reaching ${latest.cumulative} total pulls as of ${latest.month}.`;
  }, [findsByMonth]);

  const priceTrendSummary = useMemo(() => {
    if (trendChartData.length === 0) return 'No reported sales recorded yet.';
    const prices = trendChartData.map((d) => d.price);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    return `Reported sale price trend (${effectiveScale} scale) across ${trendChartData.length} sales (${rawSalesCount} raw, ${gradedSalesCount} graded) ranging from ${formatCompactUsd(min)} to ${formatCompactUsd(max)}.`;
  }, [trendChartData, effectiveScale, rawSalesCount, gradedSalesCount]);

  const gradeSummary = useMemo(() => {
    if (gradingStats.totalGraded === 0) return 'No graded cards recorded yet.';
    const breakdown = gradingStats.gradeDistribution
      .map((g) => `${formatGradeChartLabel(g.grade)}: ${g.count}`)
      .join(', ');
    return `Grade distribution across ${gradingStats.totalGraded} slabs: ${breakdown}.`;
  }, [gradingStats]);

  const pullOriginHeight = Math.max(170, Math.min(260, pullChannelDistribution.length * 52 + 72));

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Cumulative Discovery Curve + Monthly Pulls */}
      {findsByMonth.length > 0 && (
        <div className="bg-chocobo-surface p-3.5 sm:p-6 rounded-lg border border-chocobo-gold/25">
          <div className="flex flex-wrap justify-between items-baseline gap-2 mb-3 sm:mb-4">
            <h2 className="font-display text-base sm:text-xl font-bold text-chocobo-gold">
              Cumulative Discovery Curve &amp; Monthly Pulls
            </h2>
            <div className="flex flex-wrap items-center gap-3 text-[11px] sm:text-xs text-chocobo-muted">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block w-2.5 h-2.5 rounded-sm"
                  style={{ backgroundColor: chartColors.barTranslucent }}
                  aria-hidden="true"
                />
                Monthly Pulls
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block w-3 h-0.5 rounded-full bg-[#4ADE80]"
                  aria-hidden="true"
                />
                Cumulative Found
              </span>
            </div>
          </div>
          <div role="img" aria-label={discoverySummary}>
            <ResponsiveContainer width="100%" height={280}>
              <ComposedChart data={findsByMonth} margin={{ top: 6, right: 4, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartColors.gridStroke} />
                <XAxis
                  dataKey="month"
                  stroke={chartColors.axisStroke}
                  tick={chartColors.axisTick}
                  minTickGap={24}
                />
                <YAxis
                  yAxisId="left"
                  allowDecimals={false}
                  stroke={chartColors.axisStroke}
                  tick={chartColors.axisTick}
                  width={38}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  allowDecimals={false}
                  stroke="rgba(74, 222, 128, 0.35)"
                  tick={{ fill: '#86EFAC', fontSize: 11 }}
                  width={34}
                />
                <Tooltip
                  cursor={{ fill: chartColors.cursorFill }}
                  content={(props) => <LedgerTooltip {...props} accentHex={chartColors.accent} />}
                />
                <Bar
                  yAxisId="left"
                  dataKey="count"
                  name="Monthly Pulls"
                  fill={chartColors.barTranslucent}
                  maxBarSize={36}
                  radius={[3, 3, 0, 0]}
                />
                <Area
                  yAxisId="right"
                  type="monotone"
                  dataKey="cumulative"
                  name="Cumulative Found"
                  stroke="#4ADE80"
                  fill="rgba(74, 222, 128, 0.14)"
                  strokeWidth={2.25}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Price Range Distribution */}
      <div className="bg-chocobo-surface p-3.5 sm:p-6 rounded-lg border border-chocobo-gold/25">
        <h2 className="font-display text-base sm:text-xl font-bold text-chocobo-gold mb-3 sm:mb-4">
          Sale Price Distribution
        </h2>
        <div
          role="img"
          aria-label={`Sale price distribution buckets: ${priceRanges
            .map((r) => `${r.range}: ${r.count}`)
            .join(', ')}.`}
        >
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={priceRanges} margin={{ top: 6, right: 8, left: -14, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={chartColors.gridStroke} />
              <XAxis
                dataKey="range"
                stroke={chartColors.axisStroke}
                tick={chartColors.axisTick}
                interval="preserveStartEnd"
              />
              <YAxis
                allowDecimals={false}
                stroke={chartColors.axisStroke}
                tick={chartColors.axisTick}
                width={38}
              />
              <Tooltip
                cursor={{ fill: chartColors.cursorFill }}
                content={(props) => <LedgerTooltip {...props} accentHex={chartColors.accent} />}
              />
              <Bar
                dataKey="count"
                name="Cards"
                fill={chartColors.accent}
                maxBarSize={44}
                radius={[3, 3, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Reported Sale Price History (Separate Raw vs. Graded Time-Scaled Series) */}
      {trendChartData.length > 1 && (
        <div className="bg-chocobo-surface p-3.5 sm:p-6 rounded-lg border border-chocobo-gold/25">
          <div className="flex flex-wrap items-start justify-between gap-2.5 sm:gap-3 mb-3 sm:mb-4">
            <div className="min-w-0 space-y-1">
              <h2 className="font-display text-base sm:text-xl font-bold text-chocobo-gold">
                Reported Sale Price Trend
              </h2>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] sm:text-xs text-chocobo-muted">
                {rawSalesCount > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: chartColors.accent }}
                      aria-hidden="true"
                    />
                    <span className="text-chocobo-light">Raw (Ungraded)</span>
                    <span className="tabular-nums">(n={rawSalesCount})</span>
                  </span>
                )}
                {gradedSalesCount > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: chartColors.graded }}
                      aria-hidden="true"
                    />
                    <span className="text-sky-300">Graded Slabs</span>
                    <span className="tabular-nums">(n={gradedSalesCount})</span>
                  </span>
                )}
                <span className="hidden sm:inline text-chocobo-muted/80">
                  &middot; Time-scaled axis; raw and graded series plotted separately
                </span>
              </div>
            </div>
            {canUseLogScale && (
              <div
                className="inline-flex rounded-md border border-chocobo-gold/35 overflow-hidden text-xs font-medium bg-chocobo-recessed shrink-0"
                role="group"
                aria-label="Sale price Y-axis scale"
              >
                <button
                  type="button"
                  onClick={() => setPriceScale('linear')}
                  aria-pressed={effectiveScale === 'linear'}
                  className={`min-h-[36px] sm:min-h-0 px-3.5 sm:px-3 py-1.5 sm:py-1 transition-colors ${
                    effectiveScale === 'linear'
                      ? 'bg-chocobo-gold text-chocobo-dark font-semibold'
                      : 'text-chocobo-muted hover:text-chocobo-light'
                  }`}
                >
                  Linear
                </button>
                <button
                  type="button"
                  onClick={() => setPriceScale('log')}
                  aria-pressed={effectiveScale === 'log'}
                  className={`min-h-[36px] sm:min-h-0 px-3.5 sm:px-3 py-1.5 sm:py-1 transition-colors ${
                    effectiveScale === 'log'
                      ? 'bg-chocobo-gold text-chocobo-dark font-semibold'
                      : 'text-chocobo-muted hover:text-chocobo-light'
                  }`}
                >
                  Log
                </button>
              </div>
            )}
          </div>
          <div role="img" aria-label={priceTrendSummary}>
            <ResponsiveContainer width="100%" height={280}>
              <LineChart
                key={effectiveScale}
                data={trendChartData}
                margin={{ top: 8, right: 18, left: 0, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={chartColors.gridStroke} />
                <XAxis
                  dataKey="plotTimestamp"
                  type="number"
                  domain={timeDomain}
                  tickFormatter={(value: number) => formatSaleAgeShort(value, spanDays)}
                  stroke={chartColors.axisStroke}
                  tick={chartColors.axisTick}
                  minTickGap={30}
                />
                <YAxis
                  stroke={chartColors.axisStroke}
                  tick={chartColors.axisTick}
                  scale={effectiveScale === 'log' ? 'log' : 'auto'}
                  domain={
                    effectiveScale === 'log' && logScaleConfig
                      ? [logScaleConfig.domainMin, logScaleConfig.domainMax]
                      : [0, 'auto']
                  }
                  ticks={effectiveScale === 'log' && logScaleConfig ? logScaleConfig.ticks : undefined}
                  tickFormatter={(value: number) => formatCompactUsd(value)}
                  width={54}
                />
                <Tooltip
                  cursor={{ stroke: chartColors.cursorStroke, strokeDasharray: '3 3' }}
                  content={(props) => <PriceTrendTooltip {...props} />}
                />
                {rawSalesCount > 0 && (
                  <Line
                    type="monotone"
                    dataKey="rawPrice"
                    name="Raw (Ungraded)"
                    stroke={chartColors.accent}
                    strokeWidth={2.25}
                    connectNulls
                    dot={{
                      fill: chartColors.accent,
                      stroke: chartColors.bg,
                      strokeWidth: 1.5,
                      r: 4.5,
                    }}
                    activeDot={{
                      fill: chartColors.accentBright,
                      stroke: chartColors.bg,
                      strokeWidth: 2,
                      r: 6.5,
                    }}
                  />
                )}
                {gradedSalesCount > 0 && (
                  <Line
                    type="monotone"
                    dataKey="gradedPrice"
                    name="Graded Slabs"
                    stroke={chartColors.graded}
                    strokeWidth={2.25}
                    connectNulls
                    dot={{
                      fill: chartColors.graded,
                      stroke: chartColors.bg,
                      strokeWidth: 1.5,
                      r: 4.5,
                    }}
                    activeDot={{
                      fill: chartColors.gradedBright,
                      stroke: chartColors.bg,
                      strokeWidth: 2,
                      r: 6.5,
                    }}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Grading Statistics */}
      {gradingStats.totalGraded > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6">
          <div className="bg-chocobo-surface p-3.5 sm:p-6 rounded-lg border border-chocobo-gold/25 flex flex-col">
            <h2 className="font-display text-base sm:text-xl font-bold text-chocobo-gold mb-3 sm:mb-4">
              Grade Distribution
            </h2>
            <div role="img" aria-label={gradeSummary}>
              <ResponsiveContainer width="100%" height={210}>
                <PieChart>
                  <Pie
                    data={gradingStats.gradeDistribution}
                    cx="50%"
                    cy="50%"
                    innerRadius={44}
                    outerRadius={80}
                    paddingAngle={2}
                    stroke={chartColors.bg}
                    strokeWidth={2}
                    fill={chartColors.accent}
                    dataKey="count"
                    nameKey="grade"
                  >
                    {gradingStats.gradeDistribution.map((entry, index) => (
                      <Cell
                        key={entry.grade}
                        fill={chartColors.gradePalette[index % chartColors.gradePalette.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    content={(props) => (
                      <GradePieTooltip {...props} totalGraded={gradingStats.totalGraded} />
                    )}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            {/* Zero-clipping color-swatched ledger legend */}
            <div className="mt-3 pt-3 border-t border-chocobo-gold/15 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {gradingStats.gradeDistribution.map((entry, index) => {
                const pct =
                  gradingStats.totalGraded > 0
                    ? Math.round((entry.count / gradingStats.totalGraded) * 100)
                    : 0;
                const displayGrade = formatGradeChartLabel(entry.grade);
                return (
                  <div
                    key={entry.grade}
                    className="flex items-center justify-between gap-2 bg-chocobo-recessed/70 border border-chocobo-gold/15 rounded px-2.5 py-1.5 tabular-nums"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{
                          backgroundColor:
                            chartColors.gradePalette[index % chartColors.gradePalette.length],
                        }}
                        aria-hidden="true"
                      />
                      <span className="font-semibold text-chocobo-light truncate">
                        {displayGrade}
                      </span>
                    </span>
                    <span className="text-chocobo-muted shrink-0">
                      <strong className="text-chocobo-gold">{entry.count}</strong> ({pct}%)
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-chocobo-surface p-3.5 sm:p-6 rounded-lg border border-chocobo-gold/25">
            <h2 className="font-display text-base sm:text-xl font-bold text-chocobo-gold mb-3 sm:mb-4">
              Grading Services
            </h2>
            <ResponsiveContainer width="100%" height={270}>
              <BarChart
                data={gradingStats.serviceDistribution}
                margin={{ top: 6, right: 8, left: -14, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={chartColors.gridStroke} />
                <XAxis
                  dataKey="service"
                  stroke={chartColors.axisStroke}
                  tick={chartColors.axisTick}
                />
                <YAxis
                  allowDecimals={false}
                  stroke={chartColors.axisStroke}
                  tick={chartColors.axisTick}
                  width={38}
                />
                <Tooltip
                  cursor={{ fill: chartColors.cursorFill }}
                  content={(props) => <LedgerTooltip {...props} accentHex={chartColors.accent} />}
                />
                <Bar
                  dataKey="count"
                  name="Graded Cards"
                  fill={chartColors.accent}
                  maxBarSize={36}
                  radius={[3, 3, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Optional Provenance Charts (shown automatically once Pull Channel / Region data is populated) */}
      {(pullChannelDistribution.length > 0 || regionDistribution.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6">
          {pullChannelDistribution.length > 0 && (
            <div className="bg-chocobo-surface p-3.5 sm:p-6 rounded-lg border border-chocobo-gold/25">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3 sm:mb-4">
                <h2 className="font-display text-base sm:text-xl font-bold text-chocobo-gold">
                  Pull Origin Breakdown
                </h2>
                <span className="text-[11px] sm:text-xs text-chocobo-muted tabular-nums">
                  {totalFoundReference >= pullOriginLabeledCount && totalFoundReference > 0
                    ? `${pullOriginLabeledCount} of ${totalFoundReference} labeled`
                    : `${pullOriginLabeledCount} labeled`}
                </span>
              </div>
              <ResponsiveContainer width="100%" height={pullOriginHeight}>
                <BarChart
                  data={pullChannelDistribution}
                  layout="vertical"
                  margin={{ top: 6, right: 16, left: 4, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={chartColors.gridStroke} />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    stroke={chartColors.axisStroke}
                    tick={chartColors.axisTick}
                  />
                  <YAxis
                    type="category"
                    dataKey="channel"
                    width={150}
                    stroke={chartColors.axisStroke}
                    tick={chartColors.axisTick}
                  />
                  <Tooltip
                    cursor={{ fill: chartColors.cursorFill }}
                    content={(props) => <LedgerTooltip {...props} accentHex={chartColors.accent} />}
                  />
                  <Bar
                    dataKey="count"
                    name="Pulls"
                    fill={chartColors.accent}
                    maxBarSize={36}
                    radius={[0, 3, 3, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {regionDistribution.length > 0 && (
            <div className="bg-chocobo-surface p-3.5 sm:p-6 rounded-lg border border-chocobo-gold/25">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3 sm:mb-4">
                <h2 className="font-display text-base sm:text-xl font-bold text-chocobo-gold">
                  Pulls by Region
                </h2>
                <span className="text-[11px] sm:text-xs text-chocobo-muted tabular-nums">
                  {totalFoundReference >= regionLabeledCount && totalFoundReference > 0
                    ? `${regionLabeledCount} of ${totalFoundReference} labeled`
                    : `${regionLabeledCount} labeled`}
                </span>
              </div>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart
                  data={regionDistribution}
                  margin={{ top: 6, right: 8, left: -14, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={chartColors.gridStroke} />
                  <XAxis
                    dataKey="region"
                    stroke={chartColors.axisStroke}
                    tick={chartColors.axisTick}
                  />
                  <YAxis
                    allowDecimals={false}
                    stroke={chartColors.axisStroke}
                    tick={chartColors.axisTick}
                    width={38}
                  />
                  <Tooltip
                    cursor={{ fill: chartColors.cursorFill }}
                    content={(props) => <LedgerTooltip {...props} accentHex={chartColors.accent} />}
                  />
                  <Bar
                    dataKey="count"
                    name="Pulls"
                    fill={chartColors.accentBright}
                    maxBarSize={36}
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
