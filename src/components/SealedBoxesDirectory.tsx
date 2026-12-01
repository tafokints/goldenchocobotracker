'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { SealedLanguage, SealedProductType } from '@/db/schema';
import {
  formatCentsUsd,
  SEALED_LANGUAGE_LABELS,
  SEALED_PRODUCT_TYPE_LABELS,
} from '@/lib/sealed-pricing';
import type { SealedProductRecord } from '@/lib/sealed-store';

type TypeFilter = 'all' | SealedProductType;
type LanguageFilter = 'all' | SealedLanguage;
type SortOption = 'release_desc' | 'price_desc' | 'price_asc' | 'change30d_desc' | 'change7d_desc';

interface SealedBoxesDirectoryProps {
  products: SealedProductRecord[];
}

function DeltaBadge({ pct }: { pct: number | null }) {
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
  const sign = positive ? '+' : '';
  return (
    <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-xs font-medium tabular-nums ${cls}`}>
      {sign}
      {pct.toFixed(1)}%
    </span>
  );
}

export default function SealedBoxesDirectory({ products }: SealedBoxesDirectoryProps) {
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('collector_box');
  const [langFilter, setLangFilter] = useState<LanguageFilter>('en');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('price_desc');

  // Top KPI strip computed on English Collector Booster Boxes
  const kpis = useMemo(() => {
    const enBoxes = products.filter(
      (p) => p.productType === 'collector_box' && p.language === 'en'
    );
    const priced = enBoxes.filter((p) => (p.latestTcgMarketCents ?? p.latestEbayMarketCents) !== null);
    const avgBoxCents =
      priced.length > 0
        ? Math.round(
            priced.reduce(
              (acc, p) => acc + (p.latestTcgMarketCents ?? p.latestEbayMarketCents ?? 0),
              0
            ) / priced.length
          )
        : null;

    const with30d = enBoxes.filter((p) => p.change30dPct !== null);
    const topGainer =
      with30d.length > 0
        ? with30d.reduce((best, cur) =>
            (cur.change30dPct ?? -Infinity) > (best.change30dPct ?? -Infinity) ? cur : best
          )
        : null;
    const topDip =
      with30d.length > 0
        ? with30d.reduce((worst, cur) =>
            (cur.change30dPct ?? Infinity) < (worst.change30dPct ?? Infinity) ? cur : worst
          )
        : null;

    return {
      totalSkus: products.length,
      enBoxCount: enBoxes.length,
      avgBoxCents,
      topGainer,
      topDip,
    };
  }, [products]);

  const typeCounts = useMemo(() => {
    const counts: Record<TypeFilter, number> = {
      all: products.length,
      collector_box: 0,
      collector_pack: 0,
      collector_case: 0,
      omega_box: 0,
    };
    for (const p of products) {
      counts[p.productType]++;
    }
    return counts;
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = products.filter((p) => {
      if (typeFilter !== 'all' && p.productType !== typeFilter) return false;
      if (langFilter !== 'all' && p.language !== langFilter) return false;
      if (q) {
        const hay = `${p.name} ${p.setName} ${p.setCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const primaryPrice = (p: SealedProductRecord) =>
      p.latestTcgMarketCents ?? p.latestEbayMarketCents ?? -1;

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'price_desc':
          return primaryPrice(b) - primaryPrice(a);
        case 'price_asc': {
          const pa = primaryPrice(a);
          const pb = primaryPrice(b);
          if (pa < 0 && pb < 0) return a.name.localeCompare(b.name);
          if (pa < 0) return 1;
          if (pb < 0) return -1;
          return pa - pb;
        }
        case 'change30d_desc':
          return (b.change30dPct ?? -9999) - (a.change30dPct ?? -9999);
        case 'change7d_desc':
          return (b.change7dPct ?? -9999) - (a.change7dPct ?? -9999);
        case 'release_desc':
        default:
          return (b.releaseDate ?? '0000-00-00').localeCompare(a.releaseDate ?? '0000-00-00');
      }
    });
  }, [products, typeFilter, langFilter, search, sortBy]);

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/80 p-4">
          <div className="text-[11px] uppercase tracking-wider text-chocobo-light/55">
            Tracked Collector SKUs
          </div>
          <div className="mt-1 font-serif text-2xl font-bold text-chocobo-gold tabular-nums">
            {kpis.totalSkus}
          </div>
          <div className="mt-0.5 text-xs text-chocobo-light/55">
            {kpis.enBoxCount} English Collector Boxes
          </div>
        </div>

        <div className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/80 p-4">
          <div className="text-[11px] uppercase tracking-wider text-chocobo-light/55">
            Avg. Collector Box
          </div>
          <div className="mt-1 font-serif text-2xl font-bold text-chocobo-light tabular-nums">
            {formatCentsUsd(kpis.avgBoxCents)}
          </div>
          <div className="mt-0.5 text-xs text-chocobo-light/55">
            English 12-pack &amp; Special Edition
          </div>
        </div>

        <div className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/80 p-4">
          <div className="text-[11px] uppercase tracking-wider text-chocobo-light/55">
            Top 30D Gainer
          </div>
          {kpis.topGainer ? (
            <>
              <Link
                href={`/boxes/${kpis.topGainer.slug}`}
                className="mt-1 block truncate text-sm font-semibold text-chocobo-gold hover:underline"
              >
                {kpis.topGainer.setName}
              </Link>
              <div className="mt-1 flex items-center gap-2">
                <DeltaBadge pct={kpis.topGainer.change30dPct} />
                <span className="text-xs text-chocobo-light/65 tabular-nums">
                  {formatCentsUsd(
                    kpis.topGainer.latestTcgMarketCents ?? kpis.topGainer.latestEbayMarketCents
                  )}
                </span>
              </div>
            </>
          ) : (
            <div className="mt-1 text-sm text-chocobo-light/50">Building history…</div>
          )}
        </div>

        <div className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/80 p-4">
          <div className="text-[11px] uppercase tracking-wider text-chocobo-light/55">
            Biggest 30D Dip
          </div>
          {kpis.topDip ? (
            <>
              <Link
                href={`/boxes/${kpis.topDip.slug}`}
                className="mt-1 block truncate text-sm font-semibold text-chocobo-light hover:text-chocobo-gold hover:underline"
              >
                {kpis.topDip.setName}
              </Link>
              <div className="mt-1 flex items-center gap-2">
                <DeltaBadge pct={kpis.topDip.change30dPct} />
                <span className="text-xs text-chocobo-light/65 tabular-nums">
                  {formatCentsUsd(
                    kpis.topDip.latestTcgMarketCents ?? kpis.topDip.latestEbayMarketCents
                  )}
                </span>
              </div>
            </>
          ) : (
            <div className="mt-1 text-sm text-chocobo-light/50">Building history…</div>
          )}
        </div>
      </section>

      {/* Filter & Search Bar */}
      <section className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/75 p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search set or product (e.g. Final Fantasy, Lord of the Rings, Eldraine)..."
            aria-label="Search collector booster boxes"
            className="flex-1 rounded-lg border border-chocobo-gold/25 bg-chocobo-dark/80 px-3.5 py-2 text-sm text-chocobo-light placeholder:text-chocobo-light/40 focus:border-chocobo-gold focus:outline-none"
          />

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={langFilter}
              onChange={(e) => setLangFilter(e.target.value as LanguageFilter)}
              aria-label="Filter by language"
              className="rounded-lg border border-chocobo-gold/25 bg-chocobo-dark/80 px-3 py-2 text-sm text-chocobo-light focus:border-chocobo-gold focus:outline-none"
            >
              <option value="en">English</option>
              <option value="ja">Japanese</option>
              <option value="all">All Languages</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              aria-label="Sort boxes"
              className="rounded-lg border border-chocobo-gold/25 bg-chocobo-dark/80 px-3 py-2 text-sm text-chocobo-light focus:border-chocobo-gold focus:outline-none"
            >
              <option value="price_desc">Price: High → Low</option>
              <option value="price_asc">Price: Low → High</option>
              <option value="change30d_desc">30D Change: Highest</option>
              <option value="change7d_desc">7D Change: Highest</option>
              <option value="release_desc">Release Date: Newest</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['collector_box', 'Collector Boxes'],
                ['collector_pack', 'Single Packs'],
                ['collector_case', 'Sealed Cases'],
                ['omega_box', 'Omega Boxes'],
                ['all', 'All SKUs'],
              ] as Array<[TypeFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTypeFilter(key)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  typeFilter === key
                    ? 'border-chocobo-gold bg-chocobo-gold text-chocobo-dark'
                    : 'border-chocobo-gold/20 bg-chocobo-dark/60 text-chocobo-light/75 hover:border-chocobo-gold/45 hover:text-chocobo-gold'
                }`}
              >
                {label}{' '}
                <span className="opacity-75">({typeCounts[key]})</span>
              </button>
            ))}
          </div>
          <div className="text-xs text-chocobo-light/55 tabular-nums">
            Showing {filtered.length} of {products.length} SKUs
          </div>
        </div>
      </section>

      {/* Desktop Table */}
      <section className="hidden md:block overflow-x-auto rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/70">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-chocobo-gold/15 text-[11px] uppercase tracking-wider text-chocobo-light/55">
              <th className="py-3 pl-4 pr-3">Product / Set</th>
              <th className="px-3 py-3 text-right">TCGplayer Market</th>
              <th className="px-3 py-3 text-right">eBay Sold (PC)</th>
              <th className="px-3 py-3 text-right">Per Pack</th>
              <th className="px-3 py-3 text-right">7D</th>
              <th className="px-3 py-3 text-right">30D</th>
              <th className="py-3 pl-3 pr-4 text-right">Release</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-chocobo-gold/10">
            {filtered.map((p) => {
              const primary = p.latestTcgMarketCents ?? p.latestEbayMarketCents;
              const perPack = primary && p.packsPerUnit > 0 ? Math.round(primary / p.packsPerUnit) : null;
              return (
                <tr
                  key={p.id}
                  className="hover:bg-chocobo-gold/[0.04] transition-colors"
                >
                  <td className="py-3 pl-4 pr-3">
                    <Link
                      href={`/boxes/${p.slug}`}
                      className="flex items-center gap-3 group"
                    >
                      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-chocobo-gold/20 bg-chocobo-dark/80 flex items-center justify-center">
                        {p.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={p.imageUrl}
                            alt={p.name}
                            loading="lazy"
                            className="h-full w-full object-contain p-0.5"
                          />
                        ) : (
                          <span className="text-[10px] font-mono text-chocobo-gold/60">
                            {p.setCode}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-medium text-chocobo-light group-hover:text-chocobo-gold transition-colors truncate max-w-md">
                          {p.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-chocobo-light/55">
                          <span className="font-mono text-chocobo-gold/80">{p.setCode}</span>
                          <span>·</span>
                          <span>{SEALED_PRODUCT_TYPE_LABELS[p.productType]}</span>
                          {p.language !== 'en' && (
                            <span className="rounded bg-white/10 px-1.5 py-0.2 text-[10px] text-chocobo-light/80">
                              {SEALED_LANGUAGE_LABELS[p.language]}
                            </span>
                          )}
                          {p.trackerSlug && (
                            <span className="rounded border border-chocobo-gold/30 bg-chocobo-gold/10 px-1.5 py-0.2 text-[10px] text-chocobo-gold">
                              Serialized Tracker
                            </span>
                          )}
                        </div>
                      </div>
                    </Link>
                  </td>
                  <td className="px-3 py-3 text-right font-semibold text-chocobo-gold tabular-nums">
                    {formatCentsUsd(p.latestTcgMarketCents)}
                  </td>
                  <td className="px-3 py-3 text-right text-orange-300 tabular-nums">
                    {formatCentsUsd(p.latestEbayMarketCents)}
                  </td>
                  <td className="px-3 py-3 text-right text-chocobo-light/75 tabular-nums">
                    {formatCentsUsd(perPack)}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <DeltaBadge pct={p.change7dPct} />
                  </td>
                  <td className="px-3 py-3 text-right">
                    <DeltaBadge pct={p.change30dPct} />
                  </td>
                  <td className="py-3 pl-3 pr-4 text-right text-xs text-chocobo-light/55 tabular-nums whitespace-nowrap">
                    {p.releaseDate ?? '—'}
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={7} className="py-10 text-center text-sm text-chocobo-light/55">
                  No Collector sealed products match your filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      {/* Mobile Cards */}
      <section className="md:hidden space-y-3">
        {filtered.map((p) => {
          const primary = p.latestTcgMarketCents ?? p.latestEbayMarketCents;
          const perPack = primary && p.packsPerUnit > 0 ? Math.round(primary / p.packsPerUnit) : null;
          return (
            <Link
              key={p.id}
              href={`/boxes/${p.slug}`}
              className="block rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/80 p-3.5 hover:border-chocobo-gold/45 transition-colors"
            >
              <div className="flex items-start gap-3">
                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-chocobo-gold/20 bg-chocobo-dark/80 flex items-center justify-center">
                  {p.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={p.imageUrl}
                      alt={p.name}
                      loading="lazy"
                      className="h-full w-full object-contain p-0.5"
                    />
                  ) : (
                    <span className="text-[10px] font-mono text-chocobo-gold/60">{p.setCode}</span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-chocobo-light leading-snug">
                    {p.name}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-chocobo-light/55">
                    <span className="font-mono text-chocobo-gold/80">{p.setCode}</span>
                    <span>·</span>
                    <span>{SEALED_PRODUCT_TYPE_LABELS[p.productType]}</span>
                    {p.releaseDate && (
                      <>
                        <span>·</span>
                        <span>{p.releaseDate.slice(0, 7)}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-chocobo-gold/10 pt-2.5 text-xs">
                <div>
                  <div className="text-[10px] uppercase text-chocobo-light/50">TCGplayer</div>
                  <div className="font-semibold text-chocobo-gold tabular-nums">
                    {formatCentsUsd(p.latestTcgMarketCents)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-chocobo-light/50">eBay Sold</div>
                  <div className="font-medium text-orange-300 tabular-nums">
                    {formatCentsUsd(p.latestEbayMarketCents)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] uppercase text-chocobo-light/50">30D / Pack</div>
                  <div className="flex items-center justify-end gap-1.5">
                    <DeltaBadge pct={p.change30dPct} />
                    {perPack && (
                      <span className="text-[11px] text-chocobo-light/60 tabular-nums">
                        {formatCentsUsd(perPack)}/p
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </Link>
          );
        })}
      </section>
    </div>
  );
}
