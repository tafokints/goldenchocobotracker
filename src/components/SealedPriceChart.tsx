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
import { formatCentsUsd } from '@/lib/sealed-pricing';
import type { SealedChartPoint, SerializedChartMilestone } from '@/lib/sealed-store';

type TimeRange = '30D' | '90D' | '6M' | '1Y' | 'ALL';

const RANGE_DAYS: Record<Exclude<TimeRange, 'ALL'>, number> = {
  '30D': 30,
  '90D': 90,
  '6M': 180,
  '1Y': 365,
};

interface SealedPriceChartProps {
  points: SealedChartPoint[];
  milestones?: SerializedChartMilestone[];
  compact?: boolean;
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

export default function SealedPriceChart({
  points,
  milestones = [],
  compact = false,
}: SealedPriceChartProps) {
  const [range, setRange] = useState<TimeRange>(compact ? '90D' : 'ALL');
  const [showTcg, setShowTcg] = useState(true);
  const [showEbay, setShowEbay] = useState(true);

  const hasTcg = useMemo(() => points.some((p) => p.tcgMarketCents !== null), [points]);
  const hasEbay = useMemo(() => points.some((p) => p.ebayMarketCents !== null), [points]);

  const filteredPoints = useMemo(() => {
    if (points.length === 0) return [];
    if (range === 'ALL') return points;
    const latestIso = points[points.length - 1].date;
    const cutoff = new Date(`${latestIso}T00:00:00.000Z`);
    cutoff.setUTCDate(cutoff.getUTCDate() - RANGE_DAYS[range]);
    const cutoffIso = cutoff.toISOString().slice(0, 10);
    const sliced = points.filter((p) => p.date >= cutoffIso);
    return sliced.length >= 2 ? sliced : points;
  }, [points, range]);

  const spansMultipleYears = useMemo(() => {
    if (filteredPoints.length < 2) return false;
    return (
      filteredPoints[0].date.slice(0, 4) !==
      filteredPoints[filteredPoints.length - 1].date.slice(0, 4)
    );
  }, [filteredPoints]);

  const visibleMilestones = useMemo(() => {
    if (filteredPoints.length === 0 || milestones.length === 0) return [];
    const minDate = filteredPoints[0].date;
    const maxDate = filteredPoints[filteredPoints.length - 1].date;
    return milestones.filter((m) => m.date >= minDate && m.date <= maxDate);
  }, [filteredPoints, milestones]);

  const chartData = useMemo(
    () =>
      filteredPoints.map((pt) => ({
        date: pt.date,
        ts: Date.parse(`${pt.date}T00:00:00Z`),
        tcgDollars: pt.tcgMarketCents !== null ? Math.round(pt.tcgMarketCents) / 100 : null,
        ebayDollars: pt.ebayMarketCents !== null ? Math.round(pt.ebayMarketCents) / 100 : null,
        tcgLowDollars: pt.tcgLowCents !== null ? Math.round(pt.tcgLowCents) / 100 : null,
      })),
    [filteredPoints]
  );

  const tcgPointCount = useMemo(
    () => chartData.reduce((count, pt) => count + (pt.tcgDollars !== null ? 1 : 0), 0),
    [chartData]
  );
  const ebayPointCount = useMemo(
    () => chartData.reduce((count, pt) => count + (pt.ebayDollars !== null ? 1 : 0), 0),
    [chartData]
  );

  if (chartData.length === 0) {
    return (
      <div className="rounded-lg border border-chocobo-gold/15 bg-chocobo-dark/60 p-8 text-center text-sm text-chocobo-light/60">
        Historical price snapshots will populate after the first daily sync.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {hasTcg && (
            <button
              type="button"
              onClick={() => setShowTcg((v) => !v)}
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 font-medium transition-colors ${
                showTcg
                  ? 'border-chocobo-gold/50 bg-chocobo-gold/15 text-chocobo-gold'
                  : 'border-white/10 bg-white/5 text-chocobo-light/45'
              }`}
            >
              <span className="h-2 w-2 rounded-full bg-chocobo-gold" />
              TCGplayer Market
            </button>
          )}
          {hasEbay && (
            <button
              type="button"
              onClick={() => setShowEbay((v) => !v)}
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 font-medium transition-colors ${
                showEbay
                  ? 'border-orange-400/50 bg-orange-400/15 text-orange-300'
                  : 'border-white/10 bg-white/5 text-chocobo-light/45'
              }`}
            >
              <span className="h-2 w-2 rounded-full bg-orange-400" />
              eBay Sold (PriceCharting)
            </button>
          )}
        </div>

        <div className="inline-flex rounded-lg border border-chocobo-gold/20 bg-chocobo-dark/80 p-0.5 text-xs">
          {(['30D', '90D', '6M', '1Y', 'ALL'] as TimeRange[]).map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => setRange(tf)}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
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

      <div className={compact ? 'h-56 w-full' : 'h-72 sm:h-80 w-full'}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 10, right: 12, left: 4, bottom: 4 }}>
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
                val >= 1000 ? `$${(val / 1000).toFixed(1)}k` : `$${Math.round(val)}`
              }
              domain={['auto', 'auto']}
              width={56}
            />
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
                return [formatCentsUsd(Math.round(num * 100)), String(name)];
              }}
            />

            {visibleMilestones.map((m) => (
              <ReferenceLine
                key={`${m.date}-${m.label}`}
                x={Date.parse(`${m.date}T00:00:00Z`)}
                stroke="rgba(245,158,11,0.55)"
                strokeDasharray="4 4"
              />
            ))}

            {showTcg && hasTcg && (
              <Line
                type="monotone"
                dataKey="tcgDollars"
                name="TCGplayer Market"
                stroke="#e0b341"
                strokeWidth={2.25}
                dot={tcgPointCount <= 15}
                activeDot={{ r: 5, fill: '#e0b341' }}
                connectNulls
                isAnimationActive={false}
              />
            )}

            {showEbay && hasEbay && (
              <Line
                type="monotone"
                dataKey="ebayDollars"
                name="eBay Sold (PriceCharting)"
                stroke="#f97316"
                strokeWidth={2.25}
                dot={ebayPointCount <= 15}
                activeDot={{ r: 5, fill: '#f97316' }}
                connectNulls
                isAnimationActive={false}
              />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>

      {visibleMilestones.length > 0 && !compact && (
        <div className="flex flex-wrap gap-2 pt-1 text-xs text-chocobo-light/70">
          <span className="font-semibold text-amber-300">Serialized Milestones:</span>
          {visibleMilestones.map((m) => (
            <span
              key={`${m.date}-${m.detail}`}
              className="rounded border border-amber-400/25 bg-amber-400/10 px-2 py-0.5 text-amber-200"
            >
              {formatShortDate(m.date)} · {m.detail}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
