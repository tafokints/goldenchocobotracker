import Link from 'next/link';
import SealedPriceChart from '@/components/SealedPriceChart';
import { formatCentsUsd } from '@/lib/sealed-pricing';
import type { TrackerSealedBoxSummary } from '@/lib/sealed-store';

interface TrackerSealedBoxSectionProps {
  summary: TrackerSealedBoxSummary;
}

export default function TrackerSealedBoxSection({ summary }: TrackerSealedBoxSectionProps) {
  const { product, chartPoints, math } = summary;
  const positive30 = (product.change30dPct ?? 0) > 0;
  const negative30 = (product.change30dPct ?? 0) < 0;

  return (
    <section
      aria-label="Sealed Collector Box Market"
      className="rounded-xl border border-chocobo-gold/25 bg-chocobo-surface/80 p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-chocobo-gold">
            Sealed Market Benchmark
          </p>
          <h2 className="mt-0.5 font-display text-xl font-bold text-chocobo-light">
            {product.name}
          </h2>
        </div>
        <Link
          href={`/boxes/${product.slug}`}
          className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg border border-chocobo-gold/35 bg-chocobo-gold/10 px-3.5 py-2 text-xs font-semibold text-chocobo-gold hover:bg-chocobo-gold/20 transition-colors"
        >
          Full Price History &amp; Variants →
        </Link>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-lg border border-chocobo-gold/20 bg-chocobo-dark/70 p-3">
          <div className="text-[10px] uppercase tracking-wider text-chocobo-light/55">
            TCGplayer Market
          </div>
          <div className="mt-1 font-display text-xl font-bold text-chocobo-gold tabular-nums">
            {formatCentsUsd(product.latestTcgMarketCents)}
          </div>
        </div>

        <div className="rounded-lg border border-orange-400/20 bg-chocobo-dark/70 p-3">
          <div className="text-[10px] uppercase tracking-wider text-chocobo-light/55">
            eBay Sold (PC)
          </div>
          <div className="mt-1 font-display text-xl font-bold text-orange-300 tabular-nums">
            {formatCentsUsd(product.latestEbayMarketCents)}
          </div>
        </div>

        <div className="rounded-lg border border-chocobo-gold/15 bg-chocobo-dark/70 p-3">
          <div className="text-[10px] uppercase tracking-wider text-chocobo-light/55">
            30D Change
          </div>
          <div
            className={`mt-1 font-display text-xl font-bold tabular-nums ${
              product.change30dPct === null
                ? 'text-chocobo-light/45'
                : positive30
                  ? 'text-emerald-300'
                  : negative30
                    ? 'text-rose-300'
                    : 'text-chocobo-light'
            }`}
          >
            {product.change30dPct === null
              ? '—'
              : `${positive30 ? '+' : ''}${product.change30dPct.toFixed(1)}%`}
          </div>
        </div>

        <div className="rounded-lg border border-chocobo-gold/15 bg-chocobo-dark/70 p-3">
          <div className="text-[10px] uppercase tracking-wider text-chocobo-light/55">
            Implied / Pack
          </div>
          <div className="mt-1 font-display text-xl font-bold text-chocobo-light tabular-nums">
            {formatCentsUsd(math.pricePerPackCents)}
          </div>
        </div>
      </div>

      <SealedPriceChart points={chartPoints} compact />
    </section>
  );
}
