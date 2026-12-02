'use client';

import { useId, useMemo } from 'react';
import Link from 'next/link';
import { formatCentsUsd } from '@/lib/sealed-pricing';
import type { SealedProductRecord } from '@/lib/sealed-store';

interface MoverRef {
  product: SealedProductRecord;
  pct: number;
}

interface BoxesTelemetryBentoProps {
  totalSkus: number;
  enCollectorCount: number;
  enBoosterCount: number;
  ubBoxCount: number;
  serializedBoxCount: number;
  benchmarkLabel: string;
  avgBoxCents: number | null;
  medianBoxCents: number | null;
  pricedValues: number[];
  deltaValues: number[];
  moverWindow: string;
  topGainer: MoverRef | null;
  topDip: MoverRef | null;
}

const SPECTRUM_BINS = 22;

function getSpectrumBarColor(ratio: number): string {
  if (ratio < 0.34) return '#3b82f6'; // Electric Cobalt (entry / Play tier)
  if (ratio < 0.62) return '#f59e0b'; // Warm Amber (mid Collector tier)
  if (ratio < 0.84) return '#ff5a1f'; // Signal Ember (high Collector tier)
  return '#fb7185'; // Grail tail
}

export default function BoxesTelemetryBento({
  totalSkus,
  enCollectorCount,
  enBoosterCount,
  ubBoxCount,
  serializedBoxCount,
  benchmarkLabel,
  avgBoxCents,
  medianBoxCents,
  pricedValues,
  deltaValues,
  moverWindow,
  topGainer,
  topDip,
}: BoxesTelemetryBentoProps) {
  const curveGradId = useId();

  // 1. Log-scaled 22-bar Price Spectrum Histogram (inspired by @adhidesign "52k" spectrum card)
  const spectrumBars = useMemo(() => {
    if (pricedValues.length < 2) {
      return Array.from({ length: SPECTRUM_BINS }, (_, i) => ({
        idx: i,
        heightPct: 24 + Math.round(Math.sin((i / SPECTRUM_BINS) * Math.PI) * 55),
        color: getSpectrumBarColor(i / (SPECTRUM_BINS - 1)),
      }));
    }

    const sortedPrices = [...pricedValues].sort((a, b) => a - b);
    const minLog = Math.log(Math.max(100, sortedPrices[0]));
    const maxLog = Math.log(Math.max(sortedPrices[0] + 100, sortedPrices[sortedPrices.length - 1]));
    const span = Math.max(0.001, maxLog - minLog);
    const counts = new Array<number>(SPECTRUM_BINS).fill(0);

    for (const cents of sortedPrices) {
      const norm = (Math.log(Math.max(100, cents)) - minLog) / span;
      const bucket = Math.min(SPECTRUM_BINS - 1, Math.max(0, Math.floor(norm * SPECTRUM_BINS)));
      counts[bucket]++;
    }

    const maxCount = Math.max(1, ...counts);
    return counts.map((c, idx) => ({
      idx,
      heightPct: c === 0 ? 12 : Math.max(20, Math.round((c / maxCount) * 100)),
      color: getSpectrumBarColor(idx / (SPECTRUM_BINS - 1)),
    }));
  }, [pricedValues]);

  // 2. Smooth Momentum Distribution Curve + Breadth % (inspired by @adhidesign "96%" emerald curve card)
  const breadth = useMemo(() => {
    const BINS = 15;
    if (deltaValues.length === 0) {
      return {
        positivePct: null as number | null,
        upCount: 0,
        totalCount: 0,
        pathD: 'M 0,44 Q 60,42 95,12 Q 130,42 190,44',
        areaD: 'M 0,48 L 0,44 Q 60,42 95,12 Q 130,42 190,44 L 190,48 Z',
        peakLeftPct: 50,
        peakTopPct: 25,
      };
    }

    const upCount = deltaValues.filter((v) => v >= 0).length;
    const positivePct = Math.round((upCount / deltaValues.length) * 100);

    // Adapt clamping domain to timeframe so 1Y gainers don't pile into the rightmost bin
    const minD = moverWindow === '1Y' ? -50 : moverWindow === '90D' ? -40 : -35;
    const maxD = moverWindow === '1Y' ? 160 : moverWindow === '90D' ? 95 : 65;
    const rawBins = new Array<number>(BINS).fill(0);
    for (const d of deltaValues) {
      const clamped = Math.min(maxD, Math.max(minD, d));
      const idx = Math.min(BINS - 1, Math.max(0, Math.floor(((clamped - minD) / (maxD - minD)) * BINS)));
      rawBins[idx]++;
    }

    // Light 3-tap Gaussian smoothing so curve reads like a continuous density spline
    const smoothed = rawBins.map((_, i) => {
      const prev = rawBins[Math.max(0, i - 1)];
      const curr = rawBins[i];
      const next = rawBins[Math.min(BINS - 1, i + 1)];
      return prev * 0.25 + curr * 0.5 + next * 0.25;
    });

    const maxVal = Math.max(0.5, ...smoothed);
    const W = 190;
    const H = 48;
    const padTop = 7;
    const usableH = H - padTop - 3;

    let peakIdx = 0;
    for (let i = 1; i < smoothed.length; i++) {
      if (smoothed[i] > smoothed[peakIdx]) peakIdx = i;
    }

    const pts = smoothed.map((val, i) => {
      const x = Number(((i / (BINS - 1)) * W).toFixed(1));
      const y = Number((padTop + usableH * (1 - val / maxVal)).toFixed(1));
      return { x, y };
    });

    let pathD = `M ${pts[0].x},${pts[0].y}`;
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const cur = pts[i];
      const midX = Number(((prev.x + cur.x) / 2).toFixed(1));
      pathD += ` C ${midX},${prev.y} ${midX},${cur.y} ${cur.x},${cur.y}`;
    }

    const areaD = `${pathD} L ${W},${H} L 0,${H} Z`;
    return {
      positivePct,
      upCount,
      totalCount: deltaValues.length,
      pathD,
      areaD,
      peakLeftPct: Number(((pts[peakIdx].x / W) * 100).toFixed(1)),
      peakTopPct: Number(((pts[peakIdx].y / H) * 100).toFixed(1)),
    };
  }, [deltaValues, moverWindow]);

  // 3. Exact Quadratic Bézier position along `M 8,36 Q 90,-8 172,36` for UB share
  const ubShare =
    enCollectorCount > 0 ? Math.min(0.88, Math.max(0.18, ubBoxCount / enCollectorCount)) : 0.45;
  const arcX = Number((8 + ubShare * 164).toFixed(1));
  const arcY = Number((36 - 88 * ubShare * (1 - ubShare)).toFixed(1));

  const breadthPositive = (breadth.positivePct ?? 50) >= 50;
  const curveColor = breadthPositive ? '#10b981' : '#ff5a1f';

  return (
    <section
      aria-label="Market Telemetry Bento"
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3"
    >
      {/* Module 1: Price Spectrum Histogram (3 cols) */}
      <div className="neon-bento rounded-2xl p-4 flex flex-col justify-between lg:col-span-3 min-h-[136px]">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-2xl sm:text-[26px] font-bold tracking-tight text-white tabular-nums leading-none">
              {formatCentsUsd(medianBoxCents)}
            </div>
            <div className="mt-1.5 font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
              Median · {benchmarkLabel.replace('Avg. ', '')}
            </div>
          </div>
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-chocobo-muted tabular-nums">
            Avg {formatCentsUsd(avgBoxCents)}
          </span>
        </div>

        <div className="mt-4 flex items-end justify-between gap-[3px] h-10 pt-1" aria-hidden="true">
          {spectrumBars.map((bar) => (
            <span
              key={bar.idx}
              style={{
                height: `${bar.heightPct}%`,
                backgroundColor: bar.color,
              }}
              className="flex-1 rounded-full opacity-85 transition-all"
            />
          ))}
        </div>
      </div>

      {/* Module 2: Positive Momentum Breadth Curve (3 cols) */}
      <div className="neon-bento rounded-2xl p-4 flex flex-col justify-between lg:col-span-3 min-h-[136px]">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div
              className={`text-2xl sm:text-[26px] font-bold tracking-tight tabular-nums leading-none ${
                breadthPositive ? 'text-emerald-400' : 'text-chocobo-gold'
              }`}
            >
              {breadth.positivePct !== null ? `${breadth.positivePct}%` : '—'}
            </div>
            <div
              title="Share of released boxes flat or positive over this window"
              className="mt-1.5 font-mono text-[10px] uppercase tracking-wider text-chocobo-muted"
            >
              {moverWindow} Breadth (≥0%)
            </div>
          </div>
          {breadth.totalCount > 0 ? (
            <span
              className={`rounded-full border px-2 py-0.5 font-mono text-[10px] tabular-nums ${
                breadthPositive
                  ? 'border-emerald-400/20 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-400/25 bg-amber-500/10 text-amber-200'
              }`}
            >
              {breadth.upCount}/{breadth.totalCount} up
            </span>
          ) : null}
        </div>

        <div className="relative mt-2 h-12 w-full" aria-hidden="true">
          <svg viewBox="0 0 190 48" preserveAspectRatio="none" className="h-full w-full overflow-visible">
            <defs>
              <linearGradient id={curveGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={curveColor} stopOpacity="0.34" />
                <stop offset="100%" stopColor={curveColor} stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={breadth.areaD} fill={`url(#${curveGradId})`} />
            <path
              d={breadth.pathD}
              fill="none"
              stroke={curveColor}
              strokeWidth="1.75"
              vectorEffect="non-scaling-stroke"
              strokeLinecap="round"
            />
          </svg>
          <span
            style={{
              left: `${breadth.peakLeftPct}%`,
              top: `${breadth.peakTopPct}%`,
              backgroundColor: curveColor,
              boxShadow: `0 0 8px ${curveColor}`,
            }}
            className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full"
          />
        </div>
      </div>

      {/* Module 3: Dot-Matrix Floating Mover Capsules (3.5 / 3 cols -> 3 cols) */}
      <div className="neon-bento neon-dot-grid rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 lg:col-span-3 min-h-[136px]">
        <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-chocobo-muted">
          <span>{moverWindow} Outlier Signals</span>
          <span className="text-white/40">TCG · EBAY</span>
        </div>

        <div className="space-y-2">
          {topGainer ? (
            <Link
              href={`/boxes/${topGainer.product.slug}`}
              className="group flex items-center justify-between gap-2 rounded-full border border-white/10 bg-[#07080A]/90 hover:border-emerald-400/45 px-3 py-1.5 shadow-md transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="h-2 w-2 rounded-full bg-emerald-400 shrink-0"
                  style={{ boxShadow: '0 0 8px rgba(52,211,153,0.85)' }}
                />
                <span className="truncate text-xs font-medium text-white group-hover:text-emerald-300 transition-colors">
                  {topGainer.product.setName}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0 font-mono text-[11px] tabular-nums">
                <span className="text-emerald-300 font-semibold">
                  +{topGainer.pct.toFixed(1)}%
                </span>
                <span className="text-white/45">
                  {formatCentsUsd(
                    topGainer.product.latestTcgMarketCents ??
                      topGainer.product.latestEbayMarketCents
                  )}
                </span>
              </div>
            </Link>
          ) : (
            <div className="rounded-full border border-white/[0.06] bg-[#07080A]/80 px-3 py-1.5 text-xs text-chocobo-muted">
              Syncing gainer signal…
            </div>
          )}

          {topDip ? (
            <Link
              href={`/boxes/${topDip.product.slug}`}
              className="group flex items-center justify-between gap-2 rounded-full border border-white/10 bg-[#07080A]/90 hover:border-chocobo-gold/50 px-3 py-1.5 shadow-md transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="h-2 w-2 rounded-full bg-chocobo-gold shrink-0"
                  style={{ boxShadow: '0 0 8px rgba(255,90,31,0.85)' }}
                />
                <span className="truncate text-xs font-medium text-white group-hover:text-chocobo-gold transition-colors">
                  {topDip.product.setName}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0 font-mono text-[11px] tabular-nums">
                <span
                  className={`font-semibold ${
                    topDip.pct < 0 ? 'text-rose-300' : 'text-emerald-300'
                  }`}
                >
                  {topDip.pct > 0 ? '+' : ''}
                  {topDip.pct.toFixed(1)}%
                </span>
                <span className="text-white/45">
                  {formatCentsUsd(
                    topDip.product.latestTcgMarketCents ?? topDip.product.latestEbayMarketCents
                  )}
                </span>
              </div>
            </Link>
          ) : null}
        </div>
      </div>

      {/* Module 4: Warm Dusk Horizon / Catalog Split Card (3 cols) */}
      <div className="neon-dusk-card rounded-2xl p-4 flex flex-col justify-between lg:col-span-3 min-h-[136px] relative overflow-hidden">
        <div className="flex items-start justify-between gap-2 relative z-10">
          <div>
            <div className="text-2xl sm:text-[26px] font-bold tracking-tight text-white tabular-nums leading-none">
              {totalSkus}
            </div>
            <div className="mt-1.5 font-mono text-[10px] uppercase tracking-wider text-amber-200/70">
              {enBoosterCount > 0
                ? `${enCollectorCount} Coll · ${enBoosterCount} Boost`
                : `${enCollectorCount} EN Collector Boxes`}
            </div>
          </div>
          <span className="rounded-full border border-amber-300/25 bg-black/35 px-2 py-0.5 font-mono text-[10px] font-medium text-amber-200/90">
            LIVE
          </span>
        </div>

        <div className="mt-2 relative z-10">
          <svg viewBox="0 0 180 38" className="h-9 w-full overflow-visible" aria-hidden="true">
            <path
              d="M 8,36 Q 90,-8 172,36"
              fill="none"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1.25"
              strokeDasharray="3 3"
            />
            <circle
              cx={arcX}
              cy={arcY}
              r="4"
              fill="#ffffff"
              style={{ filter: 'drop-shadow(0 0 10px rgba(255,140,80,0.95))' }}
            />
          </svg>
          <div className="flex items-center justify-between font-mono text-[10px] text-amber-100/65 tabular-nums">
            <span title="Universes Beyond crossover Collector Boxes">UB {ubBoxCount}</span>
            <span title="Collector Boxes containing serialized 1/N cards">
              SERIAL {serializedBoxCount}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
