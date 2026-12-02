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
type CohortKey = 'all' | 'ub' | 'inUniverse' | 'serialized' | 'booster';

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
    'allIdx' | 'ubIdx' | 'inUniverseIdx' | 'serializedIdx' | 'boosterIdx'
  >;
  medianField: keyof Pick<
    CollectorBoxIndexPoint,
    | 'allMedianCents'
    | 'ubMedianCents'
    | 'inUniverseMedianCents'
    | 'serializedMedianCents'
    | 'boosterMedianCents'
  >;
}

const COHORTS: CohortConfig[] = [
  {
    key: 'all',
    label: 'All Collector Boxes',
    color: '#ff5a1f',
    idxField: 'allIdx',
    medianField: 'allMedianCents',
  },
  {
    key: 'ub',
    label: 'Universes Beyond',
    color: '#f59e0b',
    idxField: 'ubIdx',
    medianField: 'ubMedianCents',
  },
  {
    key: 'inUniverse',
    label: 'In-Universe',
    color: '#3b82f6',
    idxField: 'inUniverseIdx',
    medianField: 'inUniverseMedianCents',
  },
  {
    key: 'serialized',
    label: 'Serialized Sets',
    color: '#a855f7',
    idxField: 'serializedIdx',
    medianField: 'serializedMedianCents',
  },
  {
    key: 'booster',
    label: 'Booster Boxes (Play/Set/Draft)',
    color: '#10b981',
    idxField: 'boosterIdx',
    medianField: 'boosterMedianCents',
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
    booster: true,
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
      booster: false,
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
      booster: null,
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
      booster: null,
    };
    for (const c of COHORTS) {
      if (mode === 'median') {
        let firstMed: number | null = null;
        let lastMed: number | null = null;
        for (const pt of filteredPoints) {
          const val = pt[c.medianField];
          if (val !== null && val > 0) {
            if (firstMed === null) firstMed = val;
            lastMed = val;
          }
        }
        if (firstMed !== null && lastMed !== null && firstMed > 0) {
          returns[c.key] = Math.round(((lastMed - firstMed) / firstMed) * 1000) / 10;
        }
      } else {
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
      className="neon-bento rounded-2xl p-4 sm:p-6 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-white/[0.07] pb-3.5">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-widest text-chocobo-gold">
            Sealed Market Benchmark
          </p>
          <h2 className="text-xl sm:text-2xl font-bold text-white">
            MTG Sealed Box Market Index
          </h2>
          <p className="mt-0.5 text-xs text-chocobo-muted">
            {mode === 'index'
              ? 'Chain-linked equal-weighted return index (rebased to 100 at range start) across English Collector & Booster Boxes.'
              : 'Median TCGplayer Market box price ($) across post-release English Collector & Booster Boxes by cohort.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Mode Toggle */}
          <div className="neon-recessed inline-flex rounded-full p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMode('index')}
              className={`rounded-full px-3 py-1 font-medium transition-all cursor-pointer ${
                mode === 'index'
                  ? 'neon-pill-cobalt'
                  : 'text-chocobo-muted hover:text-white'
              }`}
            >
              Base-100 Index
            </button>
            <button
              type="button"
              onClick={() => setMode('median')}
              className={`rounded-full px-3 py-1 font-medium transition-all cursor-pointer ${
                mode === 'median'
                  ? 'neon-pill-cobalt'
                  : 'text-chocobo-muted hover:text-white'
              }`}
            >
              Median Price $
            </button>
          </div>

          {/* Timeframe Toggle */}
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
                  ? 'border-white/[0.18] bg-white/[0.04] text-white'
                  : 'border-white/[0.08] bg-white/[0.02] text-chocobo-muted/75'
              }`}
            >
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{
                  backgroundColor: isOn ? c.color : 'rgba(255,255,255,0.2)',
                  boxShadow: isOn ? `0 0 8px ${c.color}` : undefined,
                }}
              />
              <span>{c.label}</span>
              {ret !== null && (
                <span
                  className={`font-mono tabular-nums text-[11px] font-semibold ${
                    !isOn
                      ? 'text-white/30'
                      : ret > 0
                        ? 'text-emerald-300'
                        : ret < 0
                           ? 'text-rose-300'
                          : 'text-chocobo-muted'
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
