'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import PriceAlertSignupButton from '@/components/PriceAlertSignupModal';
import TrackedAffiliateLink from '@/components/TrackedAffiliateLink';
import { toggleStarredBox, useIsBoxStarred } from '@/lib/my-boxes-store';
import {
  computeLiquidityInfo,
  computeNetSellerCents,
  formatCentsUsd,
  getPrintStatus,
  isBoosterBoxType,
  type CollectorMathSummary,
} from '@/lib/sealed-pricing';
import type { SealedProductRecord } from '@/lib/sealed-store';

const PRICE_MODE_STORAGE_KEY = 'gct:box-price-mode:v1';

interface BoxHeroPriceSuiteProps {
  product: SealedProductRecord;
  math: CollectorMathSummary;
  athDrawdownPct: number | null;
  msrpMultiple: number | null;
  tcgUrl: string | null;
  ebayUrl: string;
  amazonUrl: string;
}

function DeltaPill({ label, pct }: { label: string; pct: number | null }) {
  const positive = (pct ?? 0) > 0;
  const negative = (pct ?? 0) < 0;
  const color =
    pct === null
      ? 'text-white/30'
      : positive
        ? 'text-emerald-300'
        : negative
          ? 'text-rose-300'
          : 'text-chocobo-muted';

  return (
    <div className="neon-recessed rounded-xl px-3 py-2">
      <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
        {label}
      </div>
      <div className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${color}`}>
        {pct === null ? '—' : `${positive ? '+' : ''}${pct.toFixed(1)}%`}
      </div>
    </div>
  );
}

export default function BoxHeroPriceSuite({
  product,
  math,
  athDrawdownPct,
  msrpMultiple,
  tcgUrl,
  ebayUrl,
  amazonUrl,
}: BoxHeroPriceSuiteProps) {
  const [priceMode, setPriceMode] = useState<'buyer' | 'seller_net' | 'lgs_trade'>('buyer');
  const isStarred = useIsBoxStarred(product.slug);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(PRICE_MODE_STORAGE_KEY);
      if (saved === 'seller_net' || saved === 'buyer' || saved === 'lgs_trade') {
        setPriceMode(saved);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const updatePriceMode = (next: 'buyer' | 'seller_net' | 'lgs_trade') => {
    setPriceMode(next);
    try {
      window.localStorage.setItem(PRICE_MODE_STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors
    }
  };

  const isSellerNet = priceMode === 'seller_net';
  const isLgsTrade = priceMode === 'lgs_trade';
  const isPreRelease = getPrintStatus(product.releaseDate) === 'pre_release';
  const applyMode = (cents: number | null | undefined) => {
    if (cents === null || cents === undefined || !Number.isFinite(cents) || cents <= 0) return null;
    if (isSellerNet) return computeNetSellerCents(cents);
    if (isLgsTrade) return Math.round(cents * 0.8);
    return cents;
  };

  const hasEbayMarket = product.latestEbayMarketCents !== null;
  const hasTcgVsEbaySpread =
    hasEbayMarket &&
    math.tcgVsEbaySpreadPct !== null &&
    math.tcgVsEbaySpreadCents !== null;

  const primaryGrossCents = product.latestTcgMarketCents ?? product.latestEbayMarketCents;
  const displayTcgCents = applyMode(product.latestTcgMarketCents);
  const displayTcgLowCents = applyMode(product.latestTcgLowCents);
  const displayEbayCents = applyMode(product.latestEbayMarketCents);
  const displayPerPackCents = applyMode(math.pricePerPackCents);
  const displayPairedBoxCents = applyMode(math.pairedBoxPriceCents);
  const tcgBuyAnchorCents = product.latestTcgLowCents ?? product.latestTcgMarketCents;
  const isLowAboveMarket =
    product.latestTcgLowCents !== null &&
    product.latestTcgMarketCents !== null &&
    product.latestTcgLowCents > product.latestTcgMarketCents;
  const boxesPerCase =
    math.boxesPerCase ?? Math.max(1, Math.round(product.packsPerUnit / 12));
  const compareHref = math.pairedBoxSlug
    ? `/boxes/compare?boxes=${encodeURIComponent(`${product.slug},${math.pairedBoxSlug}`)}`
    : `/boxes/compare?boxes=${encodeURIComponent(product.slug)}`;

  // Compute ATL -> ATH horizontal fader thumb position (0..100%)
  const rangeFaderPct = (() => {
    const low = product.allTimeLowCents;
    const high = product.allTimeHighCents;
    if (!primaryGrossCents || !low || !high || high <= low) return null;
    const clamped = Math.min(high, Math.max(low, primaryGrossCents));
    return Math.round(((clamped - low) / (high - low)) * 100);
  })();

  const liquidity = computeLiquidityInfo({
    salesVolume: product.latestSalesVolume,
    tcgLowCents: product.latestTcgLowCents,
    tcgMarketCents: product.latestTcgMarketCents,
  });

  const liquidityDotCls =
    liquidity.tier === 'high'
      ? 'bg-emerald-400'
      : liquidity.tier === 'moderate'
        ? 'bg-sky-400'
        : 'bg-amber-400';

  const liquidityBadgeCls =
    liquidity.tier === 'high'
      ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
      : liquidity.tier === 'moderate'
        ? 'border-sky-400/30 bg-sky-500/10 text-sky-200'
        : 'border-amber-400/30 bg-amber-500/10 text-amber-200';

  const spreadPct = math.tcgVsEbaySpreadPct ?? 0;
  const rawSpreadCents = math.tcgVsEbaySpreadCents ?? 0;
  const maxVenueForDiscount =
    product.latestTcgMarketCents && product.latestEbayMarketCents
      ? Math.max(product.latestTcgMarketCents, product.latestEbayMarketCents)
      : 0;
  const buyerDiscountPct =
    maxVenueForDiscount > 0
      ? Math.round((Math.abs(rawSpreadCents) / maxVenueForDiscount) * 1000) / 10
      : Math.abs(spreadPct);
  const spreadCents =
    isSellerNet && rawSpreadCents !== 0
      ? Math.round(rawSpreadCents * 0.87)
      : isLgsTrade && rawSpreadCents !== 0
        ? Math.round(rawSpreadCents * 0.8)
        : rawSpreadCents;
  const spreadColor =
    spreadPct > 0
      ? 'text-sky-300'
      : spreadPct < 0
        ? 'text-emerald-300'
        : 'text-chocobo-muted';
  const spreadPrimaryText =
    spreadPct > 0
      ? `eBay -${buyerDiscountPct.toFixed(1)}%`
      : spreadPct < 0
        ? `TCG -${buyerDiscountPct.toFixed(1)}%`
        : 'Parity (0.0%)';
  const spreadSubText =
    Math.abs(spreadCents) >= 100
      ? spreadCents > 0
        ? `eBay ${formatCentsUsd(Math.abs(spreadCents))} lower`
        : `TCG ${formatCentsUsd(Math.abs(spreadCents))} lower`
      : null;

  const caseSpreadPct = math.caseVsBoxSpreadPct;
  const caseSpreadColor =
    caseSpreadPct === null
      ? 'text-chocobo-muted'
      : caseSpreadPct < 0
        ? 'text-emerald-300'
        : caseSpreadPct > 0
          ? 'text-amber-300'
          : 'text-chocobo-muted';

  return (
    <div className="col-span-2 md:col-span-1 md:col-start-2 min-w-0 space-y-3.5">
      {/* Dual-State Luminous Switch (@adhidesign "Agent" ember vs "You" cobalt toggle) + Liquidity Capsule */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          role="group"
          aria-label="Price perspective"
          className="neon-recessed inline-flex items-center gap-1 rounded-full p-1 text-xs"
        >
          <button
            type="button"
            aria-pressed={priceMode === 'buyer'}
            onClick={() => updatePriceMode('buyer')}
            className={`rounded-full px-3 py-1 font-semibold transition-all cursor-pointer ${
              priceMode === 'buyer'
                ? 'neon-pill-cobalt'
                : 'text-chocobo-muted hover:text-white'
            }`}
          >
            Buyer Market
          </button>
          <button
            type="button"
            aria-pressed={isSellerNet}
            onClick={() => updatePriceMode('seller_net')}
            className={`rounded-full px-3 py-1 font-semibold transition-all cursor-pointer ${
              isSellerNet
                ? 'neon-pill-ember'
                : 'text-chocobo-muted hover:text-white'
            }`}
          >
            Seller Net (-13%)
          </button>
          <button
            type="button"
            aria-pressed={isLgsTrade}
            onClick={() => updatePriceMode('lgs_trade')}
            className={`rounded-full px-3 py-1 font-semibold transition-all cursor-pointer ${
              isLgsTrade
                ? 'neon-pill-ember'
                : 'text-chocobo-muted hover:text-white'
            }`}
          >
            80% Trade
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            title={liquidity.detail}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] font-medium ${liquidityBadgeCls}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${liquidityDotCls}`} />
            {liquidity.label}
          </span>

          <button
            type="button"
            onClick={() => toggleStarredBox(product.slug)}
            aria-pressed={isStarred}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-all cursor-pointer ${
              isStarred
                ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                : 'border-white/[0.12] bg-white/[0.04] text-white/85 hover:border-white/25 hover:text-white'
            }`}
          >
            <span>{isStarred ? '★ In My Boxes' : '☆ Watch Box'}</span>
          </button>
        </div>
      </div>

      {/* Precision Telemetry Price Grid */}
      <div
        className={`grid gap-3 ${
          hasEbayMarket ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3'
        }`}
      >
        <div className="neon-recessed rounded-xl p-3.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
            {isSellerNet
              ? 'TCG Net (-13%)'
              : isLgsTrade
                ? 'TCG 80% Trade'
                : 'TCGplayer Market'}
          </div>
          <div className="mt-1 text-xl sm:text-2xl font-bold tracking-tight text-white tabular-nums">
            {formatCentsUsd(displayTcgCents)}
          </div>
          {displayTcgLowCents ? (
            <div
              title={
                isLowAboveMarket
                  ? 'Lowest active TCGplayer ask exceeds historical Market price (tight supply)'
                  : 'Lowest active TCGplayer listing price (USD)'
              }
              className={`mt-1 font-mono text-[11px] tabular-nums ${
                isLowAboveMarket ? 'text-amber-300' : 'text-sky-300'
              }`}
            >
              {isSellerNet
                ? 'Low Net'
                : isLowAboveMarket
                  ? 'Live Ask > Mkt'
                  : 'TCG Low'}{' '}
              {formatCentsUsd(displayTcgLowCents)}
            </div>
          ) : null}
        </div>

        {hasEbayMarket ? (
          <div className="neon-recessed rounded-xl p-3.5">
            <div
              title="Realized eBay sold comps tracked via PriceCharting (USD)"
              className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted"
            >
              {isSellerNet
                ? 'eBay Net (-13%)'
                : isLgsTrade
                  ? 'eBay 80% Trade'
                  : 'eBay Sold Comps'}
            </div>
            <div className="mt-1 text-xl sm:text-2xl font-bold tracking-tight text-emerald-300 tabular-nums">
              {formatCentsUsd(displayEbayCents)}
            </div>
            <div className="mt-1 font-mono text-[11px] text-chocobo-muted tabular-nums">
              {product.latestSalesVolume !== null
                ? `Vol ${product.latestSalesVolume} sales`
                : 'PriceCharting comps'}
            </div>
          </div>
        ) : null}

        <div className="neon-recessed rounded-xl p-3.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
            {isSellerNet ? 'Net / Pack' : isLgsTrade ? 'Trade / Pack' : 'Implied / Pack'}
          </div>
          <div className="mt-1 text-xl sm:text-2xl font-bold tracking-tight text-white tabular-nums">
            {formatCentsUsd(displayPerPackCents)}
          </div>
          <div
            className={`mt-1 font-mono text-[11px] tabular-nums ${
              product.productType === 'collector_case' && caseSpreadPct !== null
                ? caseSpreadColor
                : 'text-chocobo-muted'
            }`}
          >
            {product.productType === 'collector_case' && caseSpreadPct !== null
              ? `${caseSpreadPct > 0 ? '+' : ''}${caseSpreadPct.toFixed(1)}% vs ${boxesPerCase} boxes`
              : math.boxVsPackSavingsPct !== null
                ? math.boxVsPackSavingsPct === 0
                  ? 'At loose pack parity'
                  : `${
                      math.boxVsPackSavingsPct > 0
                        ? `${math.boxVsPackSavingsPct}% below`
                        : `${Math.abs(math.boxVsPackSavingsPct)}% above`
                    } pack`
                : `${product.packsPerUnit} pk / unit`}
          </div>
          {math.collectorToBoosterRatio !== null &&
          math.pairedBoxLabel &&
          math.pairedBoxSlug ? (
            <Link
              href={`/boxes/${math.pairedBoxSlug}`}
              className="mt-1 block truncate font-mono text-[11px] font-medium text-chocobo-gold hover:underline tabular-nums"
            >
              {isBoosterBoxType(product.productType)
                ? `Coll ${math.collectorToBoosterRatio}× (${formatCentsUsd(displayPairedBoxCents)}) →`
                : `${math.collectorToBoosterRatio}× ${math.pairedBoxLabel} (${formatCentsUsd(displayPairedBoxCents)}) →`}
            </Link>
          ) : null}
        </div>

        {/* Tactile ATL -> ATH Fader Card (@adhidesign machined slider track) */}
        <div
          className={`neon-recessed rounded-xl p-3.5 flex flex-col justify-between ${
            hasEbayMarket ? 'col-span-2 sm:col-span-1' : 'col-span-2 sm:col-span-1'
          }`}
        >
          <div className="flex items-center justify-between gap-1 font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
            <span>{isPreRelease ? 'Presale Range' : 'Range Position'}</span>
            {msrpMultiple !== null ? (
              <span
                className="text-chocobo-gold font-semibold tabular-nums"
                title={`Launch MSRP ${formatCentsUsd(product.msrpCents)}`}
              >
                {msrpMultiple.toFixed(1)}× MSRP
              </span>
            ) : null}
          </div>

          {rangeFaderPct !== null ? (
            <div className="my-2.5" aria-hidden="true">
              <div className="relative h-2 w-full rounded-full bg-white/[0.06] border border-white/[0.06]">
                <div
                  style={{
                    width: `${rangeFaderPct}%`,
                    background: 'linear-gradient(90deg, #3b82f6 0%, #ff5a1f 100%)',
                  }}
                  className="h-full rounded-full"
                />
                <span
                  style={{
                    left: `calc(${rangeFaderPct}% - 5px)`,
                    boxShadow: '0 0 10px rgba(255,90,31,0.9)',
                  }}
                  className="absolute -top-1 h-3.5 w-2.5 rounded-sm bg-white border border-chocobo-gold"
                />
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
            <span className="text-chocobo-muted">L {formatCentsUsd(product.allTimeLowCents)}</span>
            {athDrawdownPct !== null ? (
              <span
                className={
                  athDrawdownPct === 0
                    ? 'text-emerald-300 font-semibold'
                    : 'text-rose-300/90'
                }
              >
                {athDrawdownPct === 0 ? 'ATH' : `${athDrawdownPct.toFixed(0)}%`}
              </span>
            ) : null}
            <span className="text-white font-medium">
              H {formatCentsUsd(product.allTimeHighCents)}
            </span>
          </div>
        </div>
      </div>

      {/* Delta Strip */}
      <div
        className={`grid gap-2 ${
          hasTcgVsEbaySpread ? 'grid-cols-2 sm:grid-cols-5' : 'grid-cols-2 sm:grid-cols-4'
        }`}
      >
        <DeltaPill label="7D" pct={product.change7dPct} />
        <DeltaPill label="30D" pct={product.change30dPct} />
        <DeltaPill label="90D" pct={product.change90dPct} />
        <DeltaPill label="1Y (YoY)" pct={product.change1yPct ?? null} />
        {hasTcgVsEbaySpread ? (
          <div className="neon-recessed rounded-xl px-3 py-2 col-span-2 sm:col-span-1">
            <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
              Spread
            </div>
            <div className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${spreadColor}`}>
              {spreadPrimaryText}
            </div>
            {spreadSubText ? (
              <div className="font-mono text-[10px] text-chocobo-muted tabular-nums">
                {spreadSubText}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Compact Above-the-Fold Buy Now Quick-Link Bar + Proximate FTC Disclosure */}
      <div className="space-y-1.5 pt-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted mr-1">
            Buy (Paid):
          </span>
          {tcgUrl ? (
            <TrackedAffiliateLink
              href={tcgUrl}
              merchant="tcgplayer"
              placement="box-hero"
              slug={product.slug}
              setCode={product.setCode}
              productType={product.productType}
              priceCents={tcgBuyAnchorCents}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full neon-pill-ember px-3.5 py-1.5 text-xs font-semibold transition-opacity hover:opacity-95 tabular-nums"
            >
              <span>TCGplayer</span>
              {tcgBuyAnchorCents !== null ? (
                <span className="font-mono text-[11px] opacity-95">
                  {product.latestTcgLowCents !== null
                    ? `from ${formatCentsUsd(tcgBuyAnchorCents)}`
                    : formatCentsUsd(tcgBuyAnchorCents)}
                </span>
              ) : null}
              <span aria-hidden="true">→</span>
            </TrackedAffiliateLink>
          ) : null}
          <TrackedAffiliateLink
            href={ebayUrl}
            merchant="ebay"
            placement="box-hero"
            slug={product.slug}
            setCode={product.setCode}
            productType={product.productType}
            priceCents={product.latestEbayMarketCents}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors tabular-nums"
          >
            <span>eBay</span>
            {product.latestEbayMarketCents !== null ? (
              <span className="font-mono text-[11px] text-emerald-200">
                Sold avg {formatCentsUsd(product.latestEbayMarketCents)}
              </span>
            ) : null}
            <span aria-hidden="true">→</span>
          </TrackedAffiliateLink>
          <TrackedAffiliateLink
            href={amazonUrl}
            merchant="amazon"
            placement="box-hero"
            slug={product.slug}
            setCode={product.setCode}
            productType={product.productType}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.04] px-3.5 py-1.5 text-xs font-semibold text-white/90 hover:border-white/25 transition-colors"
          >
            <span>Amazon</span>
            <span aria-hidden="true">→</span>
          </TrackedAffiliateLink>
          <Link
            href={compareHref}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.04] px-3.5 py-1.5 text-xs font-semibold text-white/90 hover:border-chocobo-gold/50 hover:text-chocobo-gold transition-colors"
          >
            <span>Compare</span>
            <span aria-hidden="true">→</span>
          </Link>
          <PriceAlertSignupButton
            mode="sku_target"
            productSlug={product.slug}
            productName={product.name}
            currentPriceCents={tcgBuyAnchorCents ?? primaryGrossCents}
            placement="box-hero"
            buttonLabel="Set Price Alert"
          />
          {isStarred ? (
            <Link
              href="/boxes?view=my-boxes"
              className="inline-flex min-h-[38px] items-center gap-1 rounded-full border border-sky-400/35 bg-sky-500/10 px-3.5 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/20 transition-colors"
            >
              <span>My Boxes</span>
              <span aria-hidden="true">→</span>
            </Link>
          ) : null}
        </div>
        <p className="text-[11px] text-chocobo-muted">
          USD market estimates. As an Amazon Associate I earn from qualifying purchases; paid
          affiliate links (TCGplayer, eBay Partner Network, Amazon) may earn a commission at no
          extra cost.
        </p>
      </div>
    </div>
  );
}
