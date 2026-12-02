'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import BoxSparkline from '@/components/BoxSparkline';
import {
  clearMyBoxes,
  computeMyBoxesTotals,
  encodeBagParam,
  formatMyBoxesCsv,
  importMyBoxesEntries,
  MAX_SHARE_BAG_ITEMS,
  parseMyBoxesCsv,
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
  SEALED_LANGUAGE_LABELS,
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

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [addSearch, setAddSearch] = useState('');
  const [pnlMode, setPnlMode] = useState<'gross' | 'net'>('gross');
  const [includeCostInShare, setIncludeCostInShare] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [draftDollarsBySlug, setDraftDollarsBySlug] = useState<Record<string, string>>({});
  const [draftQtyBySlug, setDraftQtyBySlug] = useState<Record<string, string>>({});

  const productBySlug = useMemo(
    () => new Map(products.map((p) => [p.slug, p])),
    [products]
  );
  const activeSlugSet = useMemo(
    () => new Set(activeEntries.map((e) => e.slug)),
    [activeEntries]
  );

  const totals = useMemo(
    () => computeMyBoxesTotals(activeEntries, productBySlug, pnlMode),
    [activeEntries, productBySlug, pnlMode]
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
    const encoded = encodeBagParam(activeEntries, { includeCost: includeCostInShare });
    const shareUrl = `${window.location.origin}/boxes?view=my-boxes&bag=${encodeURIComponent(encoded)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2200);
    } catch {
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

  const handleCsvFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseMyBoxesCsv(text, products);
      if (parsed.length === 0) {
        setImportNotice('No matching MTG sealed SKUs found in that CSV.');
      } else {
        importMyBoxesEntries(parsed, true);
        setImportNotice(`Imported ${parsed.length} ${parsed.length === 1 ? 'SKU' : 'SKUs'} into My Boxes.`);
      }
      setTimeout(() => setImportNotice(null), 3500);
    } catch {
      setImportNotice('Could not read CSV file.');
      setTimeout(() => setImportNotice(null), 3500);
    }
  };

  const handleImportShared = () => {
    if (!sharedBagEntries) return;
    importMyBoxesEntries(sharedBagEntries, true);
    onDismissSharedBag?.();
  };

  const commitQtyDraft = (slug: string, rawVal: string, fallbackQty: number) => {
    const trimmed = rawVal.trim();
    const parsed = trimmed === '' ? fallbackQty : Number(trimmed);
    const cleanQty = Number.isFinite(parsed) ? Math.max(0, Math.min(999, Math.round(parsed))) : fallbackQty;
    upsertMyBoxEntry(slug, { qty: cleanQty });
    setDraftQtyBySlug((prev) => {
      const next = { ...prev };
      delete next[slug];
      return next;
    });
  };

  const commitCostDraft = (slug: string, rawVal: string) => {
    const cents = parsePriceToCents(rawVal);
    upsertMyBoxEntry(slug, { costCents: cents });
    setDraftDollarsBySlug((prev) => {
      const next = { ...prev };
      delete next[slug];
      return next;
    });
  };

  const positiveGain = (totals.unrealizedGainCents ?? 0) > 0;
  const negativeGain = (totals.unrealizedGainCents ?? 0) < 0;

  return (
    <div className="space-y-4 sm:space-y-5">
      {isViewingShared ? (
        <div className="neon-bento rounded-2xl border border-sky-400/40 bg-sky-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs sm:text-sm text-sky-100">
            <span className="font-semibold text-sky-200">Viewing Shared Box Bag</span> ·{' '}
            {activeEntries.length} {activeEntries.length === 1 ? 'SKU' : 'SKUs'} loaded from link
            (your saved browser watchlist was not overwritten).
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleImportShared}
              className="rounded-full neon-pill-ember px-3.5 py-2 text-xs font-semibold transition-opacity hover:opacity-95 cursor-pointer"
            >
              Import to My Boxes
            </button>
            {onDismissSharedBag ? (
              <button
                type="button"
                onClick={onDismissSharedBag}
                className="rounded-full border border-white/20 bg-black/40 px-3.5 py-2 text-xs font-medium text-white hover:border-white/35 transition-colors cursor-pointer"
              >
                Exit Shared View
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Valuation Mode Toggle + Summary KPIs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-mono text-[11px] uppercase tracking-wider text-chocobo-muted">
          Portfolio Telemetry (USD · Local Browser Storage)
        </div>
        <div className="neon-recessed inline-flex rounded-full p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setPnlMode('gross')}
            className={`rounded-full px-3 py-1 font-medium transition-all cursor-pointer ${
              pnlMode === 'gross' ? 'neon-pill-cobalt' : 'text-chocobo-muted hover:text-white'
            }`}
          >
            Gross Market P&amp;L
          </button>
          <button
            type="button"
            onClick={() => setPnlMode('net')}
            className={`rounded-full px-3 py-1 font-medium transition-all cursor-pointer ${
              pnlMode === 'net' ? 'neon-pill-ember' : 'text-chocobo-muted hover:text-white'
            }`}
          >
            Seller Net (-13%) P&amp;L
          </button>
        </div>
      </div>

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="neon-bento rounded-2xl p-3.5 sm:p-4">
          <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
            Starred SKUs / Units
          </div>
          <div className="mt-1 text-xl sm:text-2xl font-bold text-white tabular-nums">
            {totals.starredCount}{' '}
            <span className="text-sm font-normal text-chocobo-muted">
              ({totals.totalUnits} {totals.totalUnits === 1 ? 'unit' : 'units'})
            </span>
          </div>
          <div className="mt-0.5 text-[11px] text-chocobo-muted">
            Stored locally · zero login required
          </div>
        </div>

        <div className="neon-bento rounded-2xl p-3.5 sm:p-4">
          <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
            Total Market Value (USD)
          </div>
          <div className="mt-1 text-xl sm:text-2xl font-bold text-white tabular-nums">
            {formatCentsUsd(totals.totalMarketCents)}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-chocobo-gold tabular-nums">
            Est. Net (-13%): {formatCentsUsd(totals.totalNetSellerCents)}
          </div>
        </div>

        <div className="neon-bento rounded-2xl p-3.5 sm:p-4">
          <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
            Tracked Cost Basis (USD)
          </div>
          <div className="mt-1 text-xl sm:text-2xl font-bold text-white tabular-nums">
            {totals.pricedWithCostCount > 0 ? formatCentsUsd(totals.totalCostBasisCents) : '—'}
          </div>
          <div className="mt-0.5 text-[11px] text-chocobo-muted tabular-nums">
            {totals.pricedWithCostCount > 0
              ? `Covered value: ${formatCentsUsd(totals.costBasisCoveredMarketCents)} (${totals.pricedWithCostCount} ${
                  totals.pricedWithCostCount === 1 ? 'SKU' : 'SKUs'
                })`
              : 'Optional: enter Paid / Unit below'}
          </div>
        </div>

        <div className="neon-bento rounded-2xl p-3.5 sm:p-4">
          <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
            {pnlMode === 'net' ? 'Net (-13%) Unrealized P&L' : 'Gross Unrealized P&L'}
          </div>
          {totals.unrealizedGainCents !== null ? (
            <>
              <div
                className={`mt-1 text-xl sm:text-2xl font-bold tabular-nums ${
                  positiveGain
                    ? 'text-emerald-300'
                    : negativeGain
                      ? 'text-rose-300'
                      : 'text-white'
                }`}
              >
                {positiveGain ? '+' : ''}
                {formatCentsUsd(totals.unrealizedGainCents)}
              </div>
              <div
                className={`mt-0.5 font-mono text-[11px] font-medium tabular-nums ${
                  positiveGain
                    ? 'text-emerald-300/85'
                    : negativeGain
                      ? 'text-rose-300/85'
                      : 'text-chocobo-muted'
                }`}
              >
                {totals.unrealizedGainPct !== null
                  ? `${positiveGain ? '+' : ''}${totals.unrealizedGainPct.toFixed(1)}% vs cost basis`
                  : 'At break-even'}
              </div>
            </>
          ) : (
            <>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-white/35">—</div>
              <div className="mt-0.5 text-[11px] text-chocobo-muted">
                Enter Paid / Unit to track P&amp;L
              </div>
            </>
          )}
        </div>
      </section>

      {/* Quick Add, Import/Export & Share Bar */}
      <section className="neon-bento rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          {!isViewingShared ? (
            <div className="relative flex-1">
              <input
                type="search"
                value={addSearch}
                onChange={(e) => setAddSearch(e.target.value)}
                placeholder="Quick-add a box to My Boxes (e.g. FF, LOTR, MH3, Foundations)…"
                aria-label="Quick-add box to My Boxes"
                className="neon-recessed w-full rounded-xl px-3.5 py-2 text-base sm:text-sm text-white placeholder:text-chocobo-muted/65 focus:border-chocobo-gold focus:outline-none"
              />
              {quickAddMatches.length > 0 ? (
                <div className="mt-1.5 rounded-xl border border-white/[0.12] bg-[#090B0E] divide-y divide-white/[0.06] shadow-xl">
                  {quickAddMatches.map((m) => (
                    <button
                      key={m.slug}
                      type="button"
                      onClick={() => {
                        upsertMyBoxEntry(m.slug, { qty: 1 });
                        setAddSearch('');
                      }}
                      className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs sm:text-sm hover:bg-white/[0.05] transition-colors cursor-pointer"
                    >
                      <span className="truncate text-white">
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
            <div className="text-xs text-chocobo-muted">
              Import this shared bag to edit quantities or cost basis locally.
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <label className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.03] px-2.5 py-1.5 text-[11px] text-chocobo-muted cursor-pointer">
              <input
                type="checkbox"
                checked={includeCostInShare}
                onChange={(e) => setIncludeCostInShare(e.target.checked)}
                className="accent-[#ff5a1f]"
              />
              <span>Include Paid $</span>
            </label>

            <button
              type="button"
              onClick={handleCopyShareLink}
              disabled={activeEntries.length === 0}
              className="rounded-full neon-pill-ember px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition-opacity cursor-pointer"
            >
              {copiedShare ? '✓ Share Link Copied' : 'Share Bag Link'}
            </button>

            {!isViewingShared ? (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleCsvFileSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-full border border-white/[0.12] bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-white hover:border-white/25 transition-colors cursor-pointer"
                >
                  Import CSV
                </button>
              </>
            ) : null}

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={activeEntries.length === 0}
              className="rounded-full border border-white/[0.12] bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-white hover:border-white/25 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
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
                  className="rounded-full border border-rose-400/50 bg-rose-500/15 px-3.5 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 transition-colors cursor-pointer"
                >
                  Confirm Clear?
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="rounded-full border border-white/[0.1] bg-white/[0.02] px-3 py-1.5 text-xs text-chocobo-muted hover:text-rose-300 transition-colors cursor-pointer"
                >
                  Clear
                </button>
              )
            ) : null}
          </div>
        </div>

        {activeEntries.length > MAX_SHARE_BAG_ITEMS ? (
          <div className="text-[11px] text-amber-200/90">
            Note: URL share links include the first {MAX_SHARE_BAG_ITEMS} SKUs to keep links compact — use Export CSV for full {activeEntries.length}-SKU backups.
          </div>
        ) : null}
        {importNotice ? (
          <div className="text-xs font-medium text-emerald-300">{importNotice}</div>
        ) : null}
      </section>

      {activeEntries.length === 0 ? (
        <section className="neon-bento rounded-2xl p-8 text-center space-y-3">
          <div className="text-lg font-bold text-white">Your Box Watchlist Is Empty</div>
          <p className="mx-auto max-w-md text-xs sm:text-sm text-chocobo-muted">
            Click <span className="text-chocobo-gold font-semibold">☆</span> next to any box in the
            Directory—or use Quick-Add or CSV Import above—to track USD market prices, net -13%
            seller value, and cost-basis P&amp;L locally without an account.
          </p>
          {onBrowseDirectory ? (
            <button
              type="button"
              onClick={onBrowseDirectory}
              className="inline-flex items-center rounded-full neon-pill-ember px-4 py-2 text-xs font-semibold transition-opacity hover:opacity-95 cursor-pointer"
            >
              Browse Box Directory →
            </button>
          ) : null}
        </section>
      ) : (
        <>
          {/* Desktop Table */}
          <section className="neon-bento hidden md:block overflow-x-auto rounded-2xl">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/[0.07] font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                  <th className="py-3 pl-4 pr-3">Box / SKU</th>
                  <th className="px-2.5 py-3 text-right">Qty</th>
                  <th className="px-2.5 py-3 text-right">Paid / Unit (USD)</th>
                  <th className="px-3 py-3 text-right">Market / Low (USD)</th>
                  <th className="px-3 py-3 text-right">Position Total</th>
                  <th className="px-3 py-3 text-right">Net (-13%)</th>
                  <th className="px-3 py-3 text-right">
                    {pnlMode === 'net' ? 'Net P&L' : 'Gross P&L'}
                  </th>
                  <th className="px-3 py-3 text-right">90D</th>
                  {!isViewingShared ? <th className="py-3 pl-2 pr-4 w-10 text-right" /> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {activeEntries.map((entry) => {
                  const prod = productBySlug.get(entry.slug);
                  const unitMarket = prod
                    ? (prod.latestTcgMarketCents ?? prod.latestEbayMarketCents ?? null)
                    : null;
                  const posMarket = unitMarket !== null ? unitMarket * entry.qty : null;
                  const unitNet = computeNetSellerCents(unitMarket);
                  const posNet = unitNet !== null ? unitNet * entry.qty : null;
                  const posValue = pnlMode === 'net' ? posNet : posMarket;
                  const posCost =
                    entry.costCents && entry.qty > 0 ? entry.costCents * entry.qty : null;
                  const gainCents =
                    posValue !== null && posCost !== null ? posValue - posCost : null;
                  const gainPct =
                    gainCents !== null && posCost && posCost > 0
                      ? Math.round((gainCents / posCost) * 1000) / 10
                      : null;

                  const qtyStr =
                    draftQtyBySlug[entry.slug] !== undefined
                      ? draftQtyBySlug[entry.slug]
                      : String(entry.qty);
                  const draftStr =
                    draftDollarsBySlug[entry.slug] !== undefined
                      ? draftDollarsBySlug[entry.slug]
                      : entry.costCents
                        ? (entry.costCents / 100).toFixed(entry.costCents % 100 === 0 ? 0 : 2)
                        : '';

                  return (
                    <tr key={entry.slug} className="hover:bg-white/[0.03] transition-colors">
                      <td className="py-3 pl-4 pr-3">
                        <Link
                          href={`/boxes/${entry.slug}`}
                          className="font-medium text-white hover:text-chocobo-gold transition-colors block max-w-xs truncate"
                        >
                          {prod?.name ?? entry.slug}
                        </Link>
                        {prod ? (
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-chocobo-muted">
                            <span className="font-mono text-chocobo-gold/90">{prod.setCode}</span>
                            <span>·</span>
                            <span>{SEALED_PRODUCT_TYPE_LABELS[prod.productType]}</span>
                            {prod.language !== 'en' ? (
                              <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/85">
                                {SEALED_LANGUAGE_LABELS[prod.language]}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </td>

                      <td className="px-2.5 py-3 text-right">
                        {isViewingShared ? (
                          <span className="tabular-nums text-white">{entry.qty}</span>
                        ) : (
                          <input
                            type="text"
                            inputMode="numeric"
                            value={qtyStr}
                            aria-label={`Quantity for ${prod?.name ?? entry.slug}`}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setDraftQtyBySlug((prev) => ({ ...prev, [entry.slug]: raw }));
                              if (/^\d+$/.test(raw)) {
                                upsertMyBoxEntry(entry.slug, { qty: Number(raw) });
                              }
                            }}
                            onBlur={(e) => commitQtyDraft(entry.slug, e.target.value, entry.qty)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                            }}
                            className="neon-recessed w-16 rounded-lg px-2 py-1.5 text-right text-sm text-white tabular-nums focus:border-chocobo-gold focus:outline-none"
                          />
                        )}
                      </td>

                      <td className="px-2.5 py-3 text-right">
                        {isViewingShared ? (
                          <span className="tabular-nums text-white/80">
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
                            onBlur={(e) => commitCostDraft(entry.slug, e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                            }}
                            className="neon-recessed w-24 rounded-lg px-2 py-1.5 text-right text-sm text-white placeholder:text-chocobo-muted/50 tabular-nums focus:border-chocobo-gold focus:outline-none"
                          />
                        )}
                      </td>

                      <td className="px-3 py-3 text-right tabular-nums">
                        <div className="font-semibold text-white">{formatCentsUsd(unitMarket)}</div>
                        {prod?.latestTcgLowCents ? (
                          <div className="mt-0.5 font-mono text-[10px] text-sky-300/85">
                            Low {formatCentsUsd(prod.latestTcgLowCents)}
                          </div>
                        ) : null}
                      </td>

                      <td className="px-3 py-3 text-right text-white tabular-nums">
                        {formatCentsUsd(posMarket)}
                      </td>

                      <td className="px-3 py-3 text-right text-chocobo-gold/90 tabular-nums">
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
                                  : 'text-chocobo-muted'
                            }`}
                          >
                            <div>
                              {gainCents > 0 ? '+' : ''}
                              {formatCentsUsd(gainCents)}
                            </div>
                            {gainPct !== null ? (
                              <div className="font-mono text-[10px] opacity-85">
                                {gainPct > 0 ? '+' : ''}
                                {gainPct.toFixed(1)}%
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-white/30">—</span>
                        )}
                      </td>

                      <td className="px-3 py-3 text-right">
                        <BoxSparkline points={prod?.sparklineCents} width={64} height={20} />
                      </td>

                      {!isViewingShared ? (
                        <td className="py-3 pl-2 pr-4 text-right">
                          <button
                            type="button"
                            onClick={() => removeMyBoxEntry(entry.slug)}
                            aria-label={`Remove ${prod?.name ?? entry.slug} from My Boxes`}
                            className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg text-chocobo-muted hover:bg-white/5 hover:text-rose-300 transition-colors cursor-pointer"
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

          {/* Mobile Holding Cards (375px–390px thumb-friendly, 16px text-base inputs prevent iOS Safari zoom) */}
          <section className="md:hidden space-y-3">
            {activeEntries.map((entry) => {
              const prod = productBySlug.get(entry.slug);
              const unitMarket = prod
                ? (prod.latestTcgMarketCents ?? prod.latestEbayMarketCents ?? null)
                : null;
              const posMarket = unitMarket !== null ? unitMarket * entry.qty : null;
              const unitNet = computeNetSellerCents(unitMarket);
              const posNet = unitNet !== null ? unitNet * entry.qty : null;
              const posValue = pnlMode === 'net' ? posNet : posMarket;
              const posCost =
                entry.costCents && entry.qty > 0 ? entry.costCents * entry.qty : null;
              const gainCents =
                posValue !== null && posCost !== null ? posValue - posCost : null;
              const gainPct =
                gainCents !== null && posCost && posCost > 0
                  ? Math.round((gainCents / posCost) * 1000) / 10
                  : null;

              const qtyStr =
                draftQtyBySlug[entry.slug] !== undefined
                  ? draftQtyBySlug[entry.slug]
                  : String(entry.qty);
              const draftStr =
                draftDollarsBySlug[entry.slug] !== undefined
                  ? draftDollarsBySlug[entry.slug]
                  : entry.costCents
                    ? (entry.costCents / 100).toFixed(entry.costCents % 100 === 0 ? 0 : 2)
                    : '';

              return (
                <div key={entry.slug} className="neon-bento rounded-2xl p-3.5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={`/boxes/${entry.slug}`}
                        className="text-sm font-semibold text-white hover:text-chocobo-gold transition-colors block leading-snug"
                      >
                        {prod?.name ?? entry.slug}
                      </Link>
                      {prod ? (
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-chocobo-muted">
                          <span className="font-mono text-chocobo-gold/90">{prod.setCode}</span>
                          <span>·</span>
                          <span>{SEALED_PRODUCT_TYPE_LABELS[prod.productType]}</span>
                          {prod.language !== 'en' ? (
                            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/85">
                              {SEALED_LANGUAGE_LABELS[prod.language]}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                    {!isViewingShared ? (
                      <button
                        type="button"
                        onClick={() => removeMyBoxEntry(entry.slug)}
                        aria-label={`Remove ${prod?.name ?? entry.slug} from My Boxes`}
                        className="inline-flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.03] text-sm text-chocobo-muted hover:text-rose-300"
                      >
                        ×
                      </button>
                    ) : null}
                  </div>

                  {!isViewingShared ? (
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="block">
                        <span className="block font-mono text-[10px] uppercase text-chocobo-muted mb-1">
                          Qty (0 = Watchlist)
                        </span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={qtyStr}
                          aria-label={`Quantity for ${prod?.name ?? entry.slug} (mobile)`}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setDraftQtyBySlug((prev) => ({ ...prev, [entry.slug]: raw }));
                            if (/^\d+$/.test(raw)) {
                              upsertMyBoxEntry(entry.slug, { qty: Number(raw) });
                            }
                          }}
                          onBlur={(e) => commitQtyDraft(entry.slug, e.target.value, entry.qty)}
                          className="neon-recessed w-full rounded-xl px-3 py-2 text-base text-white tabular-nums focus:border-chocobo-gold focus:outline-none"
                        />
                      </label>
                      <label className="block">
                        <span className="block font-mono text-[10px] uppercase text-chocobo-muted mb-1">
                          Paid / Unit (USD)
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="$—"
                          value={draftStr}
                          aria-label={`Paid price per unit in USD for ${prod?.name ?? entry.slug} (mobile)`}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraftDollarsBySlug((prev) => ({ ...prev, [entry.slug]: val }));
                          }}
                          onBlur={(e) => commitCostDraft(entry.slug, e.target.value)}
                          className="neon-recessed w-full rounded-xl px-3 py-2 text-base text-white placeholder:text-chocobo-muted/50 tabular-nums focus:border-chocobo-gold focus:outline-none"
                        />
                      </label>
                    </div>
                  ) : null}

                  <div className="grid grid-cols-3 gap-2 border-t border-white/[0.07] pt-2.5 text-xs">
                    <div>
                      <div className="font-mono text-[10px] uppercase text-chocobo-muted">
                        Unit / Low
                      </div>
                      <div className="font-semibold text-white tabular-nums">
                        {formatCentsUsd(unitMarket)}
                      </div>
                      {prod?.latestTcgLowCents ? (
                        <div className="font-mono text-[10px] text-sky-300/85 tabular-nums">
                          Low {formatCentsUsd(prod.latestTcgLowCents)}
                        </div>
                      ) : null}
                    </div>
                    <div>
                      <div className="font-mono text-[10px] uppercase text-chocobo-muted">
                        Total / Net
                      </div>
                      <div className="font-semibold text-white tabular-nums">
                        {formatCentsUsd(posMarket)}
                      </div>
                      <div className="font-mono text-[10px] text-chocobo-gold tabular-nums">
                        Net {formatCentsUsd(posNet)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-[10px] uppercase text-chocobo-muted">
                        {pnlMode === 'net' ? 'Net P&L' : 'Gross P&L'}
                      </div>
                      {gainCents !== null ? (
                        <div
                          className={`font-semibold tabular-nums ${
                            gainCents > 0
                              ? 'text-emerald-300'
                              : gainCents < 0
                                ? 'text-rose-300'
                                : 'text-chocobo-muted'
                          }`}
                        >
                          <div>
                            {gainCents > 0 ? '+' : ''}
                            {formatCentsUsd(gainCents)}
                          </div>
                          {gainPct !== null ? (
                            <div className="font-mono text-[10px]">
                              {gainPct > 0 ? '+' : ''}
                              {gainPct.toFixed(1)}%
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-white/30">—</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </section>
        </>
      )}
    </div>
  );
}
