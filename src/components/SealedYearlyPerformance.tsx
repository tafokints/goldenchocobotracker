import Link from 'next/link';
import {
  formatCentsUsd,
  type CalendarYearPerformance,
  type ReleaseYearCohort,
} from '@/lib/sealed-pricing';

interface SealedYearlyPerformanceProps {
  calendarYears: CalendarYearPerformance[];
  releaseCohorts: ReleaseYearCohort[];
}

function PctBadge({ pct }: { pct: number | null }) {
  if (pct === null || !Number.isFinite(pct)) {
    return <span className="text-chocobo-light/40">—</span>;
  }
  const positive = pct > 0;
  const negative = pct < 0;
  const cls = positive
    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
    : negative
      ? 'bg-rose-500/15 text-rose-300 border-rose-400/30'
      : 'bg-white/5 text-chocobo-light/70 border-white/15';
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-xs font-semibold tabular-nums ${cls}`}
    >
      {positive ? '+' : ''}
      {pct.toFixed(1)}%
    </span>
  );
}

export default function SealedYearlyPerformance({
  calendarYears,
  releaseCohorts,
}: SealedYearlyPerformanceProps) {
  if (calendarYears.length === 0 && releaseCohorts.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Year-to-Year Collector Box Performance"
      className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/75 p-4 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-chocobo-gold/15 pb-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-chocobo-gold">
            Annual &amp; Vintage Benchmarks
          </p>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-chocobo-light">
            Year-to-Year Collector Box Performance
          </h2>
        </div>
        <p className="text-xs text-chocobo-light/55">
          Same-basket English Collector Booster Boxes (TCGplayer Market)
        </p>
      </div>

      {/* Calendar-Year Index Cards (2024 / 2025 / 2026 YTD) */}
      {calendarYears.length > 0 && (
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-chocobo-light/60">
            Calendar-Year Index Returns
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {calendarYears.map((cy) => (
              <div
                key={cy.year}
                className="rounded-lg border border-chocobo-gold/20 bg-chocobo-dark/75 p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-lg font-bold text-chocobo-gold">
                    {cy.label}
                  </span>
                  <PctBadge pct={cy.medianReturnPct} />
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <div className="text-[10px] uppercase text-chocobo-light/45">
                      Median / Avg YoY
                    </div>
                    <div className="font-medium text-chocobo-light tabular-nums">
                      {cy.medianReturnPct > 0 ? '+' : ''}
                      {cy.medianReturnPct.toFixed(1)}% / {cy.avgReturnPct > 0 ? '+' : ''}
                      {cy.avgReturnPct.toFixed(1)}%
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] uppercase text-chocobo-light/45">
                      Basket ({cy.boxCount} boxes)
                    </div>
                    <div className="font-medium text-chocobo-light/85 tabular-nums">
                      {formatCentsUsd(cy.startMedianCents)} → {formatCentsUsd(cy.endMedianCents)}
                    </div>
                  </div>
                </div>
                {cy.topPerformerName && cy.topPerformerSlug && (
                  <div className="border-t border-chocobo-gold/10 pt-2 text-[11px] text-chocobo-light/60 flex items-center justify-between gap-2">
                    <span className="truncate">
                      Top:{' '}
                      <Link
                        href={`/boxes/${cy.topPerformerSlug}`}
                        className="text-chocobo-gold hover:underline font-medium"
                      >
                        {cy.topPerformerName}
                      </Link>
                    </span>
                    <span
                      className={`shrink-0 font-semibold tabular-nums ${
                        (cy.topPerformerPct ?? 0) < 0 ? 'text-rose-300' : 'text-emerald-300'
                      }`}
                    >
                      {(cy.topPerformerPct ?? 0) >= 0 ? '+' : ''}
                      {cy.topPerformerPct?.toFixed(0)}%
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Release-Year Vintage Cohort Table (2019 -> Present) */}
      {releaseCohorts.length > 0 && (
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-chocobo-light/60">
            Performance by Release Year (Vintage Cohorts)
          </h3>
          <div className="overflow-x-auto rounded-lg border border-chocobo-gold/15 bg-chocobo-dark/60">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-chocobo-gold/15 text-[10px] sm:text-[11px] uppercase tracking-wider text-chocobo-light/55">
                  <th className="py-2.5 pl-3 pr-2">Vintage</th>
                  <th className="px-2 py-2.5 text-right">Boxes</th>
                  <th className="px-2 py-2.5 text-right">Median Price</th>
                  <th className="px-2 py-2.5 text-right hidden sm:table-cell">Avg Price</th>
                  <th className="px-2 py-2.5 text-right">Avg 1Y (YoY)</th>
                  <th className="py-2.5 pl-2 pr-3 text-right">Top Box</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-chocobo-gold/10">
                {releaseCohorts.map((c) => (
                  <tr key={c.year} className="hover:bg-chocobo-gold/[0.04] transition-colors">
                    <td className="py-2.5 pl-3 pr-2 font-display font-bold text-chocobo-gold tabular-nums">
                      {c.year}
                    </td>
                    <td className="px-2 py-2.5 text-right text-chocobo-light/75 tabular-nums">
                      {c.boxCount}
                    </td>
                    <td className="px-2 py-2.5 text-right font-semibold text-chocobo-light tabular-nums">
                      {formatCentsUsd(c.medianPriceCents)}
                    </td>
                    <td className="px-2 py-2.5 text-right text-chocobo-light/70 tabular-nums hidden sm:table-cell">
                      {formatCentsUsd(c.avgPriceCents)}
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      <PctBadge pct={c.avg1yPct} />
                    </td>
                    <td className="py-2.5 pl-2 pr-3 text-right">
                      <Link
                        href={`/boxes/${c.topBoxSlug}`}
                        className="inline-flex items-center gap-1.5 text-chocobo-light hover:text-chocobo-gold transition-colors max-w-[160px] sm:max-w-[240px]"
                      >
                        <span className="truncate">{c.topBoxName}</span>
                        <span className="shrink-0 text-chocobo-gold font-semibold tabular-nums">
                          {formatCentsUsd(c.topBoxPriceCents)}
                        </span>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
