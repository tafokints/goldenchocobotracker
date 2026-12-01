'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import BoxSparkline from '@/components/BoxSparkline';
import {
  clearMyBoxes,
  computeMyBoxesTotals,
  encodeBagParam,
  formatMyBoxesCsv,
  importMyBoxesEntries,
  removeMyBoxEntry,
  upsertMyBoxEntry,
  useMyBoxesEntries,
  type MyBoxEntry,
} from '@/lib/my-boxes-store';
import {
  computeNetSellerCents,
  formatCentsUsd,
  matchesBoxQuery,
  parsePriceToCents,
  SEALED_PRODUCT_TYPE_LABELS,
} from '@/lib/sealed-pricing';
import type { SealedProductRecord } from '@/lib/sealed-store';

interface MyBoxesPanelProps {
  products: SealedProductRecord[];
  sharedBagEntries?: MyBoxEntry[] | null;
  onDismissSharedBag?: () => void;
  onBrowseDirectory?: () => void;
}

const EMPTY_ENTRIES: MyBoxEntry[] = [];

export default function MyBoxesPanel({
  products,
  sharedBagEntries = null,
  onDismissSharedBag,
  onBrowseDirectory,
}: MyBoxesPanelProps) {
  const localEntries = useMyBoxesEntries();
  const isViewingShared = Boolean(sharedBagEntries && sharedBagEntries.length > 0);
  const activeEntries = isViewingShared ? (sharedBagEntries ?? EMPTY_ENTRIES) : localEntries;

  const [addSearch, setAddSearch] = useState('');
  const [copiedShare, setCopiedShare] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [draftDollarsBySlug, setDraftDollarsBySlug] = useState<Record<string, string>>({});

  const productBySlug = useMemo(
    () => new Map(products.map((p) => [p.slug, p])),
    [products]
  );
  const activeSlugSet = useMemo(
    () => new Set(activeEntries.map((e) => e.slug)),
    [activeEntries]
  );

  const totals = useMemo(
    () => computeMyBoxesTotals(activeEntries, productBySlug),
    [activeEntries, productBySlug]
  );

  const quickAddMatches = useMemo(() => {
    const q = addSearch.trim();
    if (!q) return [];
    return products
      .filter((p) => !activeSlugSet.has(p.slug) && matchesBoxQuery(p, q))
      .slice(0, 6);
  }, [products, activeSlugSet, addSearch]);

  const handleCopyShareLink = async () => {
    if (typeof window === 'undefined' || activeEntries.length === 0) return;
    const encoded = encodeBagParam(activeEntries);
    const shareUrl = `${window.location.origin}/boxes?view=my-boxes&bag=${encodeURIComponent(encoded)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2200);
    } catch {
      // Fallback: update URL bar so user can copy manually
      window.history.replaceState(null, '', `/boxes?view=my-boxes&bag=${encodeURIComponent(encoded)}`);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2200);
    }
  };

  const handleExportCsv = () => {
    if (typeof window === 'undefined' || activeEntries.length === 0) return;
    const csv = formatMyBoxesCsv(activeEntries, productBySlug);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const today = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `mtg-boxes-watchlist-${today}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleImportShared = () => {
    if (!sharedBagEntries) return;
    importMyBoxesEntries(sharedBagEntries, true);
    onDismissSharedBag?.();
  };

  const positiveGain = (totals.unrealizedGainCents ?? 0) > 0;
  const negativeGain = (totals.unrealizedGainCents ?? 0) < 0;

  return (
    <div className="space-y-4 sm:space-y-5">
      {isViewingShared ? (
        <div className="rounded-xl border border-sky-400/40 bg-sky-400/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs sm:text-sm text-sky-100">
            <span className="font-semibold text-sky-200">Viewing Shared Box Bag</span> ·{' '}
            {activeEntries.length} {activeEntries.length === 1 ? 'SKU' : 'SKUs'} loaded from link
            (your saved browser watchlist was not overwritten).
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleImportShared}
              className="rounded-lg bg-chocobo-gold px-3.5 py-2 text-xs font-bold text-chocobo-dark hover:bg-chocobo-gold/90 transition-colors cursor-pointer"
            >
              Import to My Boxes
            </button>
            {onDismissSharedBag ? (
              <button
                type="button"
                onClick={onDismissSharedBag}
                className="rounded-lg border border-white/20 bg-chocobo-dark/70 px-3 py-2 text-xs font-medium text-chocobo-light hover:border-chocobo-gold/40 transition-colors cursor-pointer"
              >
                Exit Shared View
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Summary KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/80 p-3.5 sm:p-4">
          <div className="text-[10px] sm:text-[11px] uppercase tracking-wider text-chocobo-light/55">
            Starred SKUs / Units
          </div>
          <div className="mt-1 font-display text-xl sm:text-2xl font-bold text-chocobo-gold tabular-nums">
            {totals.starredCount}{' '}
            <span className="text-sm font-sans font-normal text-chocobo-light/60">
              ({totals.totalUnits} {totals.totalUnits === 1 ? 'unit' : 'units'})
            </span>
          </div>
          <div className="mt-0.5 text-[11px] text-chocobo-light/50">
            Stored locally · zero login required
          </div>
        </div>

        <div className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/80 p-3.5 sm:p-4">
          <div className="text-[10px] sm:text-[11px] uppercase tracking-wider text-chocobo-light/55">
            Total Market Value
          </div>
          <div className="mt-1 font-display text-xl sm:text-2xl font-bold text-chocobo-gold tabular-nums">
            {formatCentsUsd(totals.totalMarketCents)}
          </div>
          <div className="mt-0.5 text-[11px] text-chocobo-light/55 tabular-nums">
            Est. Net (-13%): {formatCentsUsd(totals.totalNetSellerCents)}
          </div>
        </div>

        <div className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/80 p-3.5 sm:p-4">
          <div className="text-[10px] sm:text-[11px] uppercase tracking-wider text-chocobo-light/55">
            Tracked Cost Basis
          </div>
          <div className="mt-1 font-display text-xl sm:text-2xl font-bold text-chocobo-light tabular-nums">
            {totals.pricedWithCostCount > 0 ? formatCentsUsd(totals.totalCostBasisCents) : '—'}
          </div>
          <div className="mt-0.5 text-[11px] text-chocobo-light/50">
            {totals.pricedWithCostCount > 0
              ? `Across ${totals.pricedWithCostCount} ${
                  totals.pricedWithCostCount === 1 ? 'SKU' : 'SKUs'
                } with cost entered`
              : 'Optional: enter Paid / Unit below'}
          </div>
        </div>

        <div className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/80 p-3.5 sm:p-4">
          <div className="text-[10px] sm:text-[11px] uppercase tracking-wider text-chocobo-light/55">
            Unrealized P&amp;L
          </div>
          {totals.unrealizedGainCents !== null ? (
            <>
              <div
                className={`mt-1 font-display text-xl sm:text-2xl font-bold tabular-nums ${
                  positiveGain
                    ? 'text-emerald-300'
                    : negativeGain
                      ? 'text-rose-300'
                      : 'text-chocobo-light'
                }`}
              >
                {positiveGain ? '+' : ''}
                {formatCentsUsd(totals.unrealizedGainCents)}
              </div>
              <div
                className={`mt-0.5 text-[11px] font-medium tabular-nums ${
                  positiveGain
                    ? 'text-emerald-300/85'
                    : negativeGain
                      ? 'text-rose-300/85'
                      : 'text-chocobo-light/55'
                }`}
              >
                {totals.unrealizedGainPct !== null
                  ? `${positiveGain ? '+' : ''}${totals.unrealizedGainPct.toFixed(1)}% vs cost basis`
                  : 'At break-even'}
              </div>
            </>
          ) : (
            <>
              <div className="mt-1 font-display text-xl sm:text-2xl font-bold text-chocobo-light/40">
                —
              </div>
              <div className="mt-0.5 text-[11px] text-chocobo-light/50">
                Enter Paid / Unit to track P&amp;L
              </div>
            </>
          )}
        </div>
      </section>

      {/* Quick Add & Export Bar */}
      <section className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/75 p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          {!isViewingShared ? (
            <div className="relative flex-1">
              <input
                type="search"
                value={addSearch}
                onChange={(e) => setAddSearch(e.target.value)}
                placeholder="Quick-add a box to My Boxes (e.g. FF, LOTR, MH3, Foundations)…"
                aria-label="Quick-add box to My Boxes"
                className="w-full rounded-lg border border-chocobo-gold/25 bg-chocobo-dark/80 px-3.5 py-2 text-base sm:text-sm text-chocobo-light placeholder:text-chocobo-light/40 focus:border-chocobo-gold focus:outline-none"
              />
              {quickAddMatches.length > 0 ? (
                <div className="mt-1.5 rounded-lg border border-chocobo-gold/30 bg-chocobo-dark/95 divide-y divide-chocobo-gold/10 shadow-xl">
                  {quickAddMatches.map((m) => (
                    <button
                      key={m.slug}
                      type="button"
                      onClick={() => {
                        upsertMyBoxEntry(m.slug, { qty: 1 });
                        setAddSearch('');
                      }}
                      className="w-full flex items-center justify-between gap-3 px-3.5 py-2 text-left text-xs sm:text-sm hover:bg-chocobo-gold/10 transition-colors cursor-pointer"
                    >
                      <span className="truncate text-chocobo-light">
                        <span className="font-mono text-chocobo-gold mr-1.5">{m.setCode}</span>
                        {m.name}
                      </span>
                      <span className="shrink-0 font-semibold text-chocobo-gold tabular-nums">
                        + Add ({formatCentsUsd(m.latestTcgMarketCents ?? m.latestEbayMarketCents)})
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="text-xs text-chocobo-light/65">
              Import this shared bag to edit quantities or cost basis locally.
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyShareLink}
              disabled={activeEntries.length === 0}
              className="rounded-lg border border-chocobo-gold/35 bg-chocobo-gold/10 px-3 py-2 text-xs font-semibold text-chocobo-gold hover:bg-chocobo-gold/20 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {copiedShare ? '✓ Share Link Copied' : 'Share Bag Link'}
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={activeEntries.length === 0}
              className="rounded-lg border border-chocobo-gold/25 bg-chocobo-dark/80 px-3 py-2 text-xs font-medium text-chocobo-light hover:border-chocobo-gold/45 hover:text-chocobo-gold disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              Export CSV
            </button>

            {!isViewingShared && activeEntries.length > 0 ? (
              confirmClear ? (
                <button
                  type="button"
                  onClick={() => {
                    clearMyBoxes();
                    setConfirmClear(false);
                  }}
                  className="rounded-lg border border-rose-400/50 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 transition-colors cursor-pointer"
                >
                  Confirm Clear?
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="rounded-lg border border-white/15 bg-chocobo-dark/60 px-3 py-2 text-xs text-chocobo-light/65 hover:text-rose-300 transition-colors cursor-pointer"
                >
                  Clear
                </button>
              )
            ) : null}
          </div>
        </div>
      </section>

      {activeEntries.length === 0 ? (
        <section className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/70 p-8 text-center space-y-3">
          <div className="font-display text-lg font-bold text-chocobo-gold">
            Your Box Watchlist Is Empty
          </div>
          <p className="mx-auto max-w-md text-xs sm:text-sm text-chocobo-light/65">
            Click <span className="text-chocobo-gold font-semibold">☆</span> next to any box in the
            Directory—or use the search bar above—to track market prices, net `-13%` seller value,
            and cost-basis P&amp;L right in your browser without creating an account.
          </p>
          {onBrowseDirectory ? (
            <button
              type="button"
              onClick={onBrowseDirectory}
              className="inline-flex items-center rounded-lg bg-chocobo-gold px-4 py-2 text-xs font-bold text-chocobo-dark hover:bg-chocobo-gold/90 transition-colors cursor-pointer"
            >
              Browse Box Directory →
            </button>
          ) : null}
        </section>
      ) : (
        <section className="overflow-x-auto rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/75">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-chocobo-gold/15 text-[10px] sm:text-[11px] uppercase tracking-wider text-chocobo-light/55">
                <th className="py-3 pl-4 pr-3">Box / SKU</th>
                <th className="px-2.5 py-3 text-right">Qty</th>
                <th className="px-2.5 py-3 text-right">Paid / Unit</th>
                <th className="px-3 py-3 text-right">Market / Unit</th>
                <th className="px-3 py-3 text-right hidden md:table-cell">Position Total</th>
                <th className="px-3 py-3 text-right hidden lg:table-cell">Net (-13%)</th>
                <th className="px-3 py-3 text-right">P&amp;L</th>
                <th className="px-3 py-3 text-right hidden sm:table-cell">90D</th>
                {!isViewingShared ? <th className="py-3 pl-2 pr-4 w-10 text-right" /> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-chocobo-gold/10">
              {activeEntries.map((entry) => {
                const prod = productBySlug.get(entry.slug);
                const unitMarket = prod
                  ? (prod.latestTcgMarketCents ?? prod.latestEbayMarketCents ?? null)
                  : null;
                const posMarket = unitMarket !== null ? unitMarket * entry.qty : null;
                const unitNet = computeNetSellerCents(unitMarket);
                const posNet = unitNet !== null ? unitNet * entry.qty : null;
                const posCost =
                  entry.costCents && entry.qty > 0 ? entry.costCents * entry.qty : null;
                const gainCents =
                  posMarket !== null && posCost !== null ? posMarket - posCost : null;
                const gainPct =
                  gainCents !== null && posCost && posCost > 0
                    ? Math.round((gainCents / posCost) * 1000) / 10
                    : null;

                const draftStr =
                  draftDollarsBySlug[entry.slug] !== undefined
                    ? draftDollarsBySlug[entry.slug]
                    : entry.costCents
                      ? (entry.costCents / 100).toFixed(entry.costCents % 100 === 0 ? 0 : 2)
                      : '';

                return (
                  <tr key={entry.slug} className="hover:bg-chocobo-gold/[0.04] transition-colors">
                    <td className="py-3 pl-4 pr-3">
                      <Link
                        href={`/boxes/${entry.slug}`}
                        className="font-medium text-chocobo-light hover:text-chocobo-gold transition-colors block max-w-[220px] sm:max-w-xs truncate"
                      >
                        {prod?.name ?? entry.slug}
                      </Link>
                      {prod ? (
                        <div className="mt-0.5 text-[11px] text-chocobo-light/50">
                          <span className="font-mono text-chocobo-gold/80">{prod.setCode}</span> ·{' '}
                          {SEALED_PRODUCT_TYPE_LABELS[prod.productType]}
                        </div>
                      ) : null}
                    </td>

                    <td className="px-2.5 py-3 text-right">
                      {isViewingShared ? (
                        <span className="tabular-nums text-chocobo-light">{entry.qty}</span>
                      ) : (
                        <input
                          type="number"
                          min={0}
                          max={999}
                          value={entry.qty}
                          aria-label={`Quantity for ${prod?.name ?? entry.slug}`}
                          onChange={(e) => {
                            const n = Number(e.target.value);
                            upsertMyBoxEntry(entry.slug, { qty: Number.isFinite(n) ? n : 0 });
                          }}
                          className="w-14 rounded border border-chocobo-gold/25 bg-chocobo-dark/80 px-2 py-1 text-right text-xs text-chocobo-light tabular-nums focus:border-chocobo-gold focus:outline-none"
                        />
                      )}
                    </td>

                    <td className="px-2.5 py-3 text-right">
                      {isViewingShared ? (
                        <span className="tabular-nums text-chocobo-light/75">
                          {entry.costCents ? formatCentsUsd(entry.costCents) : '—'}
                        </span>
                      ) : (
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="$—"
                          value={draftStr}
                          aria-label={`Paid price per unit in USD for ${prod?.name ?? entry.slug}`}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraftDollarsBySlug((prev) => ({ ...prev, [entry.slug]: val }));
                          }}
                          onBlur={(e) => {
                            const cents = parsePriceToCents(e.target.value);
                            upsertMyBoxEntry(entry.slug, { costCents: cents });
                            setDraftDollarsBySlug((prev) => {
                              const next = { ...prev };
                              delete next[entry.slug];
                              return next;
                            });
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              (e.target as HTMLInputElement).blur();
                            }
                          }}
                          className="w-20 rounded border border-chocobo-gold/25 bg-chocobo-dark/80 px-2 py-1 text-right text-xs text-chocobo-light placeholder:text-chocobo-light/30 tabular-nums focus:border-chocobo-gold focus:outline-none"
                        />
                      )}
                    </td>

                    <td className="px-3 py-3 text-right font-semibold text-chocobo-gold tabular-nums">
                      {formatCentsUsd(unitMarket)}
                    </td>

                    <td className="px-3 py-3 text-right text-chocobo-light tabular-nums hidden md:table-cell">
                      {formatCentsUsd(posMarket)}
                    </td>

                    <td className="px-3 py-3 text-right text-chocobo-light/70 tabular-nums hidden lg:table-cell">
                      {formatCentsUsd(posNet)}
                    </td>

                    <td className="px-3 py-3 text-right tabular-nums">
                      {gainCents !== null ? (
                        <div
                          className={`font-semibold ${
                            gainCents > 0
                              ? 'text-emerald-300'
                              : gainCents < 0
                                ? 'text-rose-300'
                                : 'text-chocobo-light/70'
                          }`}
                        >
                          <div>
                            {gainCents > 0 ? '+' : ''}
                            {formatCentsUsd(gainCents)}
                          </div>
                          {gainPct !== null ? (
                            <div className="text-[10px] opacity-80">
                              {gainPct > 0 ? '+' : ''}
                              {gainPct.toFixed(1)}%
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-chocobo-light/35">—</span>
                      )}
                    </td>

                    <td className="px-3 py-3 text-right hidden sm:table-cell">
                      <BoxSparkline points={prod?.sparklineCents} width={64} height={20} />
                    </td>

                    {!isViewingShared ? (
                      <td className="py-3 pl-2 pr-4 text-right">
                        <button
                          type="button"
                          onClick={() => removeMyBoxEntry(entry.slug)}
                          aria-label={`Remove ${prod?.name ?? entry.slug} from My Boxes`}
                          className="rounded px-1.5 py-1 text-chocobo-light/40 hover:text-rose-300 transition-colors cursor-pointer"
                        >
                          ×
                        </button>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
