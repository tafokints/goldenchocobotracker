'use client';

import { useMemo, useState } from 'react';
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
import { formatCentsUsd, type CollectorBoxIndexPoint } from '@/lib/sealed-pricing';

type TimeRange = '90D' | '1Y' | 'ALL';
type ChartMode = 'index' | 'median';
type CohortKey = 'all' | 'ub' | 'inUniverse' | 'serialized';

const RANGE_DAYS: Record<Exclude<TimeRange, 'ALL'>, number> = {
  '90D': 90,
  '1Y': 365,
};

interface CohortConfig {
  key: CohortKey;
  label: string;
  color: string;
  idxField: keyof Pick<
    CollectorBoxIndexPoint,
    'allIdx' | 'ubIdx' | 'inUniverseIdx' | 'serializedIdx'
  >;
  medianField: keyof Pick<
    CollectorBoxIndexPoint,
    'allMedianCents' | 'ubMedianCents' | 'inUniverseMedianCents' | 'serializedMedianCents'
  >;
}

const COHORTS: CohortConfig[] = [
  {
    key: 'all',
    label: 'All Collector Boxes',
    color: '#e0b341',
    idxField: 'allIdx',
    medianField: 'allMedianCents',
  },
  {
    key: 'ub',
    label: 'Universes Beyond',
    color: '#f97316',
    idxField: 'ubIdx',
    medianField: 'ubMedianCents',
  },
  {
    key: 'inUniverse',
    label: 'In-Universe',
    color: '#38bdf8',
    idxField: 'inUniverseIdx',
    medianField: 'inUniverseMedianCents',
  },
  {
    key: 'serialized',
    label: 'Serialized Sets',
    color: '#c084fc',
    idxField: 'serializedIdx',
    medianField: 'serializedMedianCents',
  },
];

interface CollectorBoxIndexChartProps {
  series: CollectorBoxIndexPoint[];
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

export default function CollectorBoxIndexChart({ series }: CollectorBoxIndexChartProps) {
  const [range, setRange] = useState<TimeRange>('1Y');
  const [mode, setMode] = useState<ChartMode>('index');
  const [visible, setVisible] = useState<Record<CohortKey, boolean>>({
    all: true,
    ub: true,
    inUniverse: true,
    serialized: true,
  });

  const filteredPoints = useMemo(() => {
    if (series.length === 0) return [];
    if (range === 'ALL') return series;
    const latestIso = series[series.length - 1].date;
    const cutoff = new Date(`${latestIso}T00:00:00.000Z`);
    cutoff.setUTCDate(cutoff.getUTCDate() - RANGE_DAYS[range]);
    const cutoffIso = cutoff.toISOString().slice(0, 10);
    const sliced = series.filter((pt) => pt.date >= cutoffIso);
    return sliced.length >= 2 ? sliced : series;
  }, [series, range]);

  const spansMultipleYears = useMemo(() => {
    if (filteredPoints.length < 2) return false;
    return (
      filteredPoints[0].date.slice(0, 4) !==
      filteredPoints[filteredPoints.length - 1].date.slice(0, 4)
    );
  }, [filteredPoints]);

  const availableCohorts = useMemo(() => {
    const avail: Record<CohortKey, boolean> = {
      all: false,
      ub: false,
      inUniverse: false,
      serialized: false,
    };
    for (const c of COHORTS) {
      avail[c.key] = filteredPoints.some(
        (pt) => pt[c.idxField] !== null || pt[c.medianField] !== null
      );
    }
    return avail;
  }, [filteredPoints]);

  const { chartData, periodReturns } = useMemo(() => {
    const baseIdx: Record<CohortKey, number | null> = {
      all: null,
      ub: null,
      inUniverse: null,
      serialized: null,
    };

    for (const c of COHORTS) {
      for (const pt of filteredPoints) {
        const val = pt[c.idxField];
        if (val !== null && val > 0) {
          baseIdx[c.key] = val;
          break;
        }
      }
    }

    const rows = filteredPoints.map((pt) => {
      const row: Record<string, number | string | null> = {
        date: pt.date,
        ts: Date.parse(`${pt.date}T00:00:00Z`),
      };

      for (const c of COHORTS) {
        const rawIdx = pt[c.idxField];
        const base = baseIdx[c.key];
        const rebased =
          rawIdx !== null && base !== null && base > 0
            ? Math.round((rawIdx / base) * 1000) / 10
            : null;
        const medianDollars =
          pt[c.medianField] !== null ? Math.round(pt[c.medianField] as number) / 100 : null;
        row[c.key] = mode === 'index' ? rebased : medianDollars;
      }

      return row;
    });

    const returns: Record<CohortKey, number | null> = {
      all: null,
      ub: null,
      inUniverse: null,
      serialized: null,
    };
    for (const c of COHORTS) {
      const base = baseIdx[c.key];
      if (!base || base <= 0) continue;
      for (let i = filteredPoints.length - 1; i >= 0; i--) {
        const val = filteredPoints[i][c.idxField];
        if (val !== null && val > 0) {
          returns[c.key] = Math.round(((val - base) / base) * 1000) / 10;
          break;
        }
      }
    }

    return { chartData: rows, periodReturns: returns };
  }, [filteredPoints, mode]);

  if (series.length === 0) {
    return null;
  }

  const toggleCohort = (key: CohortKey) => {
    setVisible((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <section
      aria-label="Collector Booster Box Market Index"
      className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/75 p-4 sm:p-6 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-chocobo-gold/15 pb-3.5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-chocobo-gold">
            Sealed Market Benchmark
          </p>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-chocobo-light">
            Collector Box Market Index
          </h2>
          <p className="mt-0.5 text-xs text-chocobo-light/60">
            {mode === 'index'
              ? 'Chain-linked equal-weighted return index (rebased to 100 at range start) across post-release English Collector Boxes.'
              : 'Median TCGplayer Market box price ($) across post-release English Collector Boxes by cohort.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Mode Toggle */}
          <div className="inline-flex rounded-lg border border-chocobo-gold/20 bg-chocobo-dark/80 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMode('index')}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                mode === 'index'
                  ? 'bg-chocobo-gold text-chocobo-dark'
                  : 'text-chocobo-light/70 hover:text-chocobo-gold'
              }`}
            >
              Base-100 Index
            </button>
            <button
              type="button"
              onClick={() => setMode('median')}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                mode === 'median'
                  ? 'bg-chocobo-gold text-chocobo-dark'
                  : 'text-chocobo-light/70 hover:text-chocobo-gold'
              }`}
            >
              Median Price $
            </button>
          </div>

          {/* Timeframe Toggle */}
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

      {/* Cohort Toggle Pills */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {COHORTS.filter((c) => availableCohorts[c.key]).map((c) => {
          const isOn = visible[c.key];
          const ret = periodReturns[c.key];
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => toggleCohort(c.key)}
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 font-medium transition-colors cursor-pointer ${
                isOn
                  ? 'border-white/25 bg-chocobo-dark/85 text-chocobo-light'
                  : 'border-white/10 bg-white/5 text-chocobo-light/40'
              }`}
            >
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: isOn ? c.color : 'rgba(245,235,214,0.25)' }}
              />
              <span>{c.label}</span>
              {ret !== null && (
                <span
                  className={`tabular-nums text-[11px] font-semibold ${
                    !isOn
                      ? 'text-chocobo-light/35'
                      : ret > 0
                        ? 'text-emerald-300'
                        : ret < 0
                          ? 'text-rose-300'
                          : 'text-chocobo-light/60'
                  }`}
                >
                  {ret > 0 ? '+' : ''}
                  {ret.toFixed(1)}%
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Chart */}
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
                mode === 'index'
                  ? `${Math.round(val)}`
                  : val >= 1000
                    ? `$${(val / 1000).toFixed(1)}k`
                    : `$${Math.round(val)}`
              }
              domain={['auto', 'auto']}
              width={56}
            />
            {mode === 'index' && (
              <ReferenceLine
                y={100}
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
                if (!Number.isFinite(num)) return ['—', String(name)];
                if (mode === 'index') {
                  const pct = num - 100;
                  const sign = pct > 0 ? '+' : '';
                  return [`${num.toFixed(1)} (${sign}${pct.toFixed(1)}%)`, String(name)];
                }
                return [formatCentsUsd(Math.round(num * 100)), String(name)];
              }}
            />

            {COHORTS.map((c) =>
              visible[c.key] && availableCohorts[c.key] ? (
                <Line
                  key={c.key}
                  type="monotone"
                  dataKey={c.key}
                  name={c.label}
                  stroke={c.color}
                  strokeWidth={c.key === 'all' ? 2.5 : 2}
                  dot={chartData.length <= 15}
                  activeDot={{ r: 5, fill: c.color }}
                  connectNulls
                  isAnimationActive={false}
                />
              ) : null
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
