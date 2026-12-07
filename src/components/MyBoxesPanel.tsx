'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import BoxSparkline from '@/components/BoxSparkline';
import ConsignmentQuoteButton from '@/components/ConsignmentQuoteModal';
import PriceAlertSignupButton from '@/components/PriceAlertSignupModal';
import TrackedAffiliateLink from '@/components/TrackedAffiliateLink';
import {
  buildEbayAffiliateSearchUrl,
  getAffiliateDisclosureShort,
} from '@/lib/affiliate';
import {
  clearMyBoxes,
  computeMyBoxesTotals,
  encodeBagParam,
  evaluateTargetBuyAlerts,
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
  buildTcgplayerAffiliateProductUrl,
  buildTcgplayerAffiliateSearchUrl,
  computeNetSellerCents,
  formatCentsUsd,
  isBoosterBoxType,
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
  const [draftTargetBySlug, setDraftTargetBySlug] = useState<Record<string, string>>({});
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

  const triggeredAlerts = useMemo(
    () => evaluateTargetBuyAlerts(activeEntries, productBySlug),
    [activeEntries, productBySlug]
  );
  const triggeredBySlug = useMemo(
    () => new Map(triggeredAlerts.map((a) => [a.slug, a])),
    [triggeredAlerts]
  );
  const disclosureShort = getAffiliateDisclosureShort(['TCGplayer', 'eBay']);

  const getHoldingBuyUrls = (prod: SealedProductRecord | undefined, slug: string) => {
    const queryName = prod?.name ?? slug.replace(/-/g, ' ');
    const suffix =
      prod && (prod.productType === 'collector_box' || isBoosterBoxType(prod.productType))
        ? ' -empty -case -pack'
        : prod?.productType === 'gift_bundle'
          ? ' -empty -case'
          : '';
    const tcgHref = prod?.tcgplayerProductId
      ? buildTcgplayerAffiliateProductUrl(prod.tcgplayerProductId, { subId1: 'my-boxes' })
      : buildTcgplayerAffiliateSearchUrl(queryName, { subId1: 'my-boxes' });
    const ebayHref = buildEbayAffiliateSearchUrl(`MTG ${queryName}${suffix}`, {
      customId: `bag-${slug.slice(0, 54)}`,
    });
    return { tcgHref, ebayHref };
  };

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

  const commitTargetDraft = (slug: string, rawVal: string) => {
    const cents = parsePriceToCents(rawVal);
    upsertMyBoxEntry(slug, { targetBuyCents: cents });
    setDraftTargetBySlug((prev) => {
      const next = { ...prev };
      delete next[slug];
      return next;
    });
  };

  const positiveGain = (totals.unrealizedGainCents ?? 0) > 0;
  const negativeGain = (totals.unrealizedGainCents ?? 0) < 0;

  const batchAlertTargets = useMemo(
    () =>
      activeEntries
        .filter((e): e is MyBoxEntry & { targetBuyCents: number } => Boolean(e.targetBuyCents && e.targetBuyCents > 0))
        .map((e) => ({
          slug: e.slug,
          name: productBySlug.get(e.slug)?.name ?? e.slug,
          targetPriceCents: e.targetBuyCents,
        })),
    [activeEntries, productBySlug]
  );

  const portfolioNotesSummary = useMemo(() => {
    const owned = activeEntries.filter((e) => e.qty > 0);
    if (owned.length === 0) return '';
    const summaryLines = owned.slice(0, 12).map((e) => {
      const p = productBySlug.get(e.slug);
      return `${e.qty}x ${p?.name ?? e.slug}`;
    });
    if (owned.length > 12) summaryLines.push(`+${owned.length - 12} more SKUs`);
    return `Portfolio summary (${totals.totalUnits} units, est. ${formatCentsUsd(totals.totalMarketCents)} USD market):\n${summaryLines.join('\n')}`;
  }, [activeEntries, productBySlug, totals.totalMarketCents, totals.totalUnits]);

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

            <PriceAlertSignupButton
              mode={batchAlertTargets.length > 0 ? 'batch_targets' : 'deals_digest'}
              batchItems={batchAlertTargets}
              placement="my-boxes-bar"
              buttonLabel={
                batchAlertTargets.length > 0
                  ? `Push ${batchAlertTargets.length} ${batchAlertTargets.length === 1 ? 'Alert' : 'Alerts'}`
                  : 'Get Deal Alerts'
              }
              buttonClassName="rounded-full border border-emerald-400/40 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors cursor-pointer"
            />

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
          <aside
            aria-label="Affiliate disclosure"
            className="neon-recessed rounded-xl px-3.5 py-2 text-[11px] text-chocobo-muted"
          >
            {disclosureShort}
          </aside>

          {/* Live Target Price Alert Banner */}
          {triggeredAlerts.length > 0 ? (
            <section className="neon-bento rounded-2xl border border-emerald-400/45 bg-emerald-500/10 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-mono text-xs font-bold uppercase tracking-wider text-emerald-300">
                  Target Buy Alert Hit ({triggeredAlerts.length})
                </div>
                <span className="text-[11px] text-emerald-200/85">
                  Live Low / Market is at or below your target price
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {triggeredAlerts.map((hit) => {
                  const prod = productBySlug.get(hit.slug);
                  const { tcgHref, ebayHref } = getHoldingBuyUrls(prod, hit.slug);
                  const buyHref = hit.venue === 'ebay' ? ebayHref : tcgHref;
                  return (
                    <div
                      key={hit.slug}
                      className="neon-recessed flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">
                          {prod?.name ?? hit.slug}
                        </div>
                        <div className="font-mono text-[11px] text-emerald-300 tabular-nums">
                          Live {formatCentsUsd(hit.bestLiveCents)} ≤ Target{' '}
                          {formatCentsUsd(hit.targetBuyCents)}
                        </div>
                      </div>
                      <TrackedAffiliateLink
                        href={buyHref}
                        merchant={hit.venue === 'ebay' ? 'ebay' : 'tcgplayer'}
                        placement="my-boxes-alert"
                        slug={hit.slug}
                        setCode={prod?.setCode}
                        productType={prod?.productType}
                        priceCents={hit.bestLiveCents}
                        className="shrink-0 inline-flex min-h-[34px] items-center gap-1 rounded-full neon-pill-ember px-3 py-1 font-semibold tabular-nums"
                      >
                        <span>Buy {formatCentsUsd(hit.bestLiveCents)}</span>
                        <span aria-hidden="true">↗</span>
                      </TrackedAffiliateLink>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* Desktop Table */}
          <section className="neon-bento hidden md:block overflow-x-auto rounded-2xl">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/[0.07] font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                  <th className="py-3 pl-4 pr-3">Box / SKU</th>
                  <th className="px-2 py-3 text-right">Qty</th>
                  <th className="px-2 py-3 text-right">Paid / Unit</th>
                  <th className="px-2 py-3 text-right">Alert ≤ $</th>
                  <th className="px-3 py-3 text-right">Market / Low</th>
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
                  const targetStr =
                    draftTargetBySlug[entry.slug] !== undefined
                      ? draftTargetBySlug[entry.slug]
                      : entry.targetBuyCents
                        ? (entry.targetBuyCents / 100).toFixed(
                            entry.targetBuyCents % 100 === 0 ? 0 : 2
                          )
                        : '';
                  const hitAlert = triggeredBySlug.get(entry.slug);
                  const { tcgHref, ebayHref } = getHoldingBuyUrls(prod, entry.slug);

                  return (
                    <tr
                      key={entry.slug}
                      className={`transition-colors ${
                        hitAlert
                          ? 'bg-emerald-500/[0.07] hover:bg-emerald-500/[0.11]'
                          : 'hover:bg-white/[0.03]'
                      }`}
                    >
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

                      <td className="px-2 py-3 text-right">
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
                            className="neon-recessed w-20 rounded-lg px-2 py-1.5 text-right text-sm text-white placeholder:text-chocobo-muted/50 tabular-nums focus:border-chocobo-gold focus:outline-none"
                          />
                        )}
                      </td>

                      <td className="px-2 py-3 text-right">
                        {isViewingShared ? (
                          <span className="tabular-nums text-emerald-300/85">
                            {entry.targetBuyCents ? formatCentsUsd(entry.targetBuyCents) : '—'}
                          </span>
                        ) : (
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="Alert $"
                            value={targetStr}
                            aria-label={`Target buy alert price in USD for ${prod?.name ?? entry.slug}`}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDraftTargetBySlug((prev) => ({ ...prev, [entry.slug]: val }));
                            }}
                            onBlur={(e) => commitTargetDraft(entry.slug, e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                            }}
                            className={`neon-recessed w-20 rounded-lg px-2 py-1.5 text-right text-sm placeholder:text-chocobo-muted/50 tabular-nums focus:outline-none ${
                              hitAlert
                                ? 'border-emerald-400/60 text-emerald-300 font-semibold'
                                : 'text-white focus:border-chocobo-gold'
                            }`}
                          />
                        )}
                      </td>

                      <td className="px-3 py-3 text-right tabular-nums">
                        <div className="font-semibold text-white">{formatCentsUsd(unitMarket)}</div>
                        <div className="mt-0.5 flex items-center justify-end gap-1.5">
                          {prod?.latestTcgLowCents ? (
                            <span className="font-mono text-[10px] text-sky-300/85">
                              Low {formatCentsUsd(prod.latestTcgLowCents)}
                            </span>
                          ) : null}
                          <TrackedAffiliateLink
                            href={tcgHref}
                            merchant="tcgplayer"
                            placement="my-boxes"
                            slug={entry.slug}
                            setCode={prod?.setCode}
                            productType={prod?.productType}
                            priceCents={prod?.latestTcgLowCents ?? unitMarket}
                            className="rounded border border-chocobo-gold/35 bg-chocobo-gold/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-chocobo-gold hover:bg-chocobo-gold/25"
                          >
                            TCG ↗
                          </TrackedAffiliateLink>
                          <TrackedAffiliateLink
                            href={ebayHref}
                            merchant="ebay"
                            placement="my-boxes"
                            slug={entry.slug}
                            setCode={prod?.setCode}
                            productType={prod?.productType}
                            priceCents={prod?.latestEbayMarketCents}
                            className="rounded border border-emerald-400/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
                          >
                            eBay ↗
                          </TrackedAffiliateLink>
                        </div>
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
              const targetStr =
                draftTargetBySlug[entry.slug] !== undefined
                  ? draftTargetBySlug[entry.slug]
                  : entry.targetBuyCents
                    ? (entry.targetBuyCents / 100).toFixed(
                        entry.targetBuyCents % 100 === 0 ? 0 : 2
                      )
                    : '';
              const hitAlert = triggeredBySlug.get(entry.slug);
              const { tcgHref, ebayHref } = getHoldingBuyUrls(prod, entry.slug);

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
                    <div className="grid grid-cols-3 gap-2">
                      <label className="block">
                        <span className="block font-mono text-[10px] uppercase text-chocobo-muted mb-1">
                          Qty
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
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                          }}
                          className="neon-recessed w-full rounded-xl px-2.5 py-2 text-base text-white tabular-nums focus:border-chocobo-gold focus:outline-none"
                        />
                      </label>
                      <label className="block">
                        <span className="block font-mono text-[10px] uppercase text-chocobo-muted mb-1">
                          Paid $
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
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                          }}
                          className="neon-recessed w-full rounded-xl px-2.5 py-2 text-base text-white placeholder:text-chocobo-muted/50 tabular-nums focus:border-chocobo-gold focus:outline-none"
                        />
                      </label>
                      <label className="block">
                        <span className="block font-mono text-[10px] uppercase text-chocobo-muted mb-1">
                          Alert ≤ $
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="$—"
                          value={targetStr}
                          aria-label={`Target buy alert price in USD for ${prod?.name ?? entry.slug} (mobile)`}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraftTargetBySlug((prev) => ({ ...prev, [entry.slug]: val }));
                          }}
                          onBlur={(e) => commitTargetDraft(entry.slug, e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                          }}
                          className={`neon-recessed w-full rounded-xl px-2.5 py-2 text-base placeholder:text-chocobo-muted/50 tabular-nums focus:outline-none ${
                            hitAlert
                              ? 'border-emerald-400/60 text-emerald-300 font-semibold'
                              : 'text-white focus:border-chocobo-gold'
                          }`}
                        />
                      </label>
                    </div>
                  ) : (
                    <div className="neon-recessed grid grid-cols-3 gap-2 rounded-xl px-3 py-2 text-xs tabular-nums">
                      <div>
                        <div className="font-mono text-[10px] uppercase text-chocobo-muted">Qty</div>
                        <div className="font-semibold text-white">{entry.qty}</div>
                      </div>
                      <div>
                        <div className="font-mono text-[10px] uppercase text-chocobo-muted">
                          Paid / Unit
                        </div>
                        <div className="font-semibold text-white/85">
                          {entry.costCents ? formatCentsUsd(entry.costCents) : '—'}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-mono text-[10px] uppercase text-chocobo-muted">
                          Alert ≤ $
                        </div>
                        <div className="font-semibold text-emerald-300/90">
                          {entry.targetBuyCents ? formatCentsUsd(entry.targetBuyCents) : '—'}
                        </div>
                      </div>
                    </div>
                  )}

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

                  <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2 text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <TrackedAffiliateLink
                        href={tcgHref}
                        merchant="tcgplayer"
                        placement="my-boxes-mobile"
                        slug={entry.slug}
                        setCode={prod?.setCode}
                        productType={prod?.productType}
                        priceCents={prod?.latestTcgLowCents ?? unitMarket}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-full neon-pill-ember px-2.5 py-1 font-semibold tabular-nums"
                      >
                        <span>
                          TCG {formatCentsUsd(prod?.latestTcgLowCents ?? unitMarket)}
                        </span>
                        <span aria-hidden="true">↗</span>
                      </TrackedAffiliateLink>
                      <TrackedAffiliateLink
                        href={ebayHref}
                        merchant="ebay"
                        placement="my-boxes-mobile"
                        slug={entry.slug}
                        setCode={prod?.setCode}
                        productType={prod?.productType}
                        priceCents={prod?.latestEbayMarketCents}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-300"
                      >
                        <span>eBay</span>
                        <span aria-hidden="true">↗</span>
                      </TrackedAffiliateLink>
                    </div>
                    {hitAlert ? (
                      <span className="font-mono text-[10px] font-bold text-emerald-300">
                        Alert Hit!
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </section>

          {/* High-Ticket Sealed Collection / Case Buyout & Consignment Concierge */}
          <section className="neon-dusk-card rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-chocobo-gold">
                Private Sealed Closet &amp; Case Concierge · Optional
              </div>
              <p className="text-xs sm:text-sm text-white/90 leading-relaxed">
                Liquidating $1,500+ in factory-sealed Collector Boxes or Cases? Compare confidential
                cash buyout and low-fee consignment quotes against ~13% marketplace seller fees
                {totals.totalNetSellerCents > 0 ? (
                  <>
                    {' '}
                    (est.{' '}
                    <span className="font-mono font-semibold text-white">
                      {formatCentsUsd(totals.totalNetSellerCents)}
                    </span>{' '}
                    net on your {totals.totalUnits}-unit bag).
                  </>
                ) : (
                  ' — set Qty > 0 above to prefill your exact sealed position.'
                )}
              </p>
            </div>
            <div className="shrink-0">
              <ConsignmentQuoteButton
                trackerSlug="boxes"
                trackerName="MTG Sealed Box & Case Portfolio"
                defaultCondition="Factory Sealed Boxes (Clean Shrinkwrap)"
                defaultValueBand={
                  totals.totalMarketCents >= 15_000_000
                    ? '$150,000+'
                    : totals.totalMarketCents >= 5_000_000
                      ? '$50,000 – $150,000'
                      : totals.totalMarketCents >= 1_500_000
                        ? '$15,000 – $50,000'
                        : totals.totalMarketCents >= 500_000
                          ? '$5,000 – $15,000'
                          : totals.totalMarketCents > 0
                            ? 'Under $5,000'
                            : '$1,500 – $5,000'
                }
                defaultNotes={portfolioNotesSummary || undefined}
                buttonLabel="Request Sealed Buyout Quotes →"
                buttonClassName="inline-flex min-h-[40px] items-center justify-center rounded-full neon-pill-ember px-4 py-2 text-xs font-semibold hover:opacity-95 cursor-pointer"
              />
            </div>
          </section>
        </>
      )}
    </div>
  );
}
