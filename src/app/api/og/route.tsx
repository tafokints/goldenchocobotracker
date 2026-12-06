import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { ImageResponse } from 'next/og';
import { NextRequest, NextResponse } from 'next/server';
import { formatGradingDisplay, formatSubgradesCompact } from '@/lib/grading';
import {
  GOLDEN_CHOCOBO_ICONIC_NUMBERS,
  getIconicLabel,
  normalizeIconicMap,
} from '@/lib/iconic-numbers';
import {
  getHydratedTracker,
  listPublishedTrackers,
  type SeriesWithCards,
} from '@/lib/multi-tracker';
import { computeCardStats } from '@/lib/stats';
import {
  DEFAULT_CHOCOBO_THEME,
  parseHexColor,
  resolveTrackerPalette,
} from '@/lib/theme';
import {
  formatCentsUsd,
  getPrintStatus,
  SEALED_LANGUAGE_LABELS,
  SEALED_PRODUCT_TYPE_LABELS,
} from '@/lib/sealed-pricing';
import {
  getHubBoxMoversSummary,
  getSealedProductBySlug,
  getSealedSetByCode,
} from '@/lib/sealed-store';
import { DEFAULT_TRACKER_SLUG, getCards } from '@/lib/tracker-store';
import { PULL_CHANNEL_LABELS, type ResolvedCard } from '@/lib/types';

export const runtime = 'nodejs';

const OG_CACHE_HEADERS = {
  'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
};

function hexAlpha(hex: string, alpha: number, fallback: string): string {
  const rgb = parseHexColor(hex);
  if (!rgb) return fallback;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

function loadLocalImageDataUri(imgPath?: string | null): string | null {
  if (!imgPath || typeof imgPath !== 'string') return null;
  const trimmed = imgPath.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'https:' ? trimmed : null;
    } catch {
      return null;
    }
  }

  if (!trimmed.startsWith('/images/')) return null;
  if (trimmed.includes('..') || trimmed.includes('\\') || trimmed.includes('\0')) {
    return null;
  }

  try {
    const imagesRoot = path.resolve(process.cwd(), 'public', 'images');
    const fullPath = path.resolve(process.cwd(), 'public', trimmed.slice(1));
    if (!fullPath.startsWith(`${imagesRoot}${path.sep}`)) {
      return null;
    }
    if (!fs.existsSync(fullPath)) {
      return null;
    }
    const stat = fs.statSync(fullPath);
    if (!stat.isFile()) {
      return null;
    }

    const ext = path.extname(fullPath).toLowerCase();
    const mime =
      ext === '.png'
        ? 'image/png'
        : ext === '.webp'
          ? 'image/webp'
          : ext === '.jpg' || ext === '.jpeg'
            ? 'image/jpeg'
            : null;
    if (!mime) return null;

    const buffer = fs.readFileSync(fullPath);
    return `data:${mime};base64,${buffer.toString('base64')}`;
  } catch {
    return null;
  }
}

function renderStarIcon(fill: string) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill={fill}>
      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
    </svg>
  );
}

function renderLteIcon(fill: string) {
  return (
    <svg width="18" height="22" viewBox="0 0 18 22" fill="none">
      <path
        d="M15 3.5L3 9.5L15 15.5M3 19H15"
        stroke={fill}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function computeSupplyEstimate(primarySeries?: SeriesWithCards | null): {
  unattributedSlabs: number;
  maxEstSealed: number | null;
  totalAuditedPop: number;
} {
  const registryCensus = primarySeries?.registryCensus;
  if (!primarySeries || !registryCensus || registryCensus.entries.length === 0) {
    return { unattributedSlabs: 0, maxEstSealed: null, totalAuditedPop: 0 };
  }

  const auditedServices = new Set(
    registryCensus.entries.map((entry) => entry.service.trim().toUpperCase())
  );
  const totalAuditedPop = registryCensus.entries.reduce(
    (sum, entry) => sum + Math.max(0, entry.totalGraded),
    0
  );
  const trackedInAuditedServices = primarySeries.cards.filter(
    (card) =>
      card.found &&
      card.grading &&
      auditedServices.has(card.grading.service.trim().toUpperCase())
  ).length;
  const unattributedSlabs = Math.max(0, totalAuditedPop - trackedInAuditedServices);
  if (unattributedSlabs <= 0) {
    return { unattributedSlabs: 0, maxEstSealed: null, totalAuditedPop };
  }

  const maxEstSealed = Math.max(
    0,
    primarySeries.totalCount - primarySeries.foundCount - unattributedSlabs
  );
  return { unattributedSlabs, maxEstSealed, totalAuditedPop };
}

async function fetchRemoteOgImageSafe(url?: string | null): Promise<string | null> {
  if (!url || !url.startsWith('https://')) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2400);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const isWebp = ct.includes('image/webp') || /\.webp(\?|$)/i.test(url);
    if (
      !ct.includes('image/png') &&
      !ct.includes('image/jpeg') &&
      !ct.includes('image/jpg') &&
      !isWebp
    ) {
      return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > 2_500_000) return null;
    if (isWebp) {
      const pngBuf = await sharp(buf)
        .resize({ width: 320, height: 320, fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer();
      return `data:image/png;base64,${pngBuf.toString('base64')}`;
    }
    const mime = ct.includes('image/png') ? 'image/png' : 'image/jpeg';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const view = searchParams.get('view') || 'home';
  const cardParam = searchParams.get('card');
  const trackerParam = searchParams.get('tracker')?.trim().toLowerCase();
  const seriesParam = searchParams.get('series')?.trim().toLowerCase();

  // AGY Neon Sealed Boxes Index / Deals OG Image (?view=boxes[&mode=deals])
  if (view === 'boxes') {
    const mode = searchParams.get('mode');
    const summary = await getHubBoxMoversSummary();
    const totalSkus = summary?.totalSkus ?? 293;
    const medianCbb = formatCentsUsd(summary?.medianCollectorCents ?? null);
    const medianBooster = formatCentsUsd(summary?.medianBoosterCents ?? null);
    const topGainer = summary?.topGainer;
    const gainerLabel = topGainer
      ? `${topGainer.pctChange > 0 ? '+' : ''}${topGainer.pctChange.toFixed(1)}%`
      : 'Daily';

    const headline =
      mode === 'deals'
        ? 'MTG Sealed Box Deals & Arbitrage Radar'
        : 'MTG Booster Box Prices & Market Index';
    const subline =
      mode === 'deals'
        ? 'Below-MSRP Displays · TCGplayer Low Steals · Cross-Venue 5%+ Spreads · Case Discounts'
        : 'Collector Boxes · Play / Set / Draft Displays · Gift Bundles · Cases · Historical Charts';

    return new ImageResponse(
      (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '46px 54px',
            background: 'linear-gradient(140deg, #07080A 0%, #101319 55%, #1D120E 100%)',
            color: '#F3F5F8',
            fontFamily: 'sans-serif',
            border: '6px solid #FF5A1F',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                fontSize: 18,
                color: '#FF5A1F',
                fontWeight: 700,
                letterSpacing: 2.5,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  width: 12,
                  height: 12,
                  borderRadius: 999,
                  background: '#FF5A1F',
                }}
              />
              <div style={{ display: 'flex' }}>
                SERIALIZED TRACKER · DUAL-SOURCE SEALED TELEMETRY
              </div>
            </div>
            <div
              style={{
                display: 'flex',
                fontSize: 50,
                fontWeight: 800,
                lineHeight: 1.08,
                color: '#FFFFFF',
              }}
            >
              {headline}
            </div>
            <div style={{ display: 'flex', fontSize: 21, color: '#9BA3B0' }}>{subline}</div>
          </div>

          <div style={{ display: 'flex', gap: 18, width: '100%' }}>
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                padding: '22px 24px',
                borderRadius: 16,
                background: '#0D0F14',
                border: '1px solid rgba(255,255,255,0.12)',
              }}
            >
              <div style={{ display: 'flex', fontSize: 14, color: '#8E95A2', letterSpacing: 1.5 }}>
                TRACKED SKUS
              </div>
              <div style={{ display: 'flex', fontSize: 40, fontWeight: 800, color: '#FFFFFF' }}>
                {String(totalSkus)}
              </div>
              <div style={{ display: 'flex', fontSize: 15, color: '#FF7849' }}>
                2019-Present Catalog
              </div>
            </div>

            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                padding: '22px 24px',
                borderRadius: 16,
                background: '#0D0F14',
                border: '1px solid rgba(255,255,255,0.12)',
              }}
            >
              <div style={{ display: 'flex', fontSize: 14, color: '#8E95A2', letterSpacing: 1.5 }}>
                MEDIAN COLLECTOR BOX
              </div>
              <div style={{ display: 'flex', fontSize: 40, fontWeight: 800, color: '#FFFFFF' }}>
                {medianCbb}
              </div>
              <div style={{ display: 'flex', fontSize: 15, color: '#38BDF8' }}>
                TCG Market + Low Floor
              </div>
            </div>

            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                padding: '22px 24px',
                borderRadius: 16,
                background: '#0D0F14',
                border: '1px solid rgba(255,255,255,0.12)',
              }}
            >
              <div style={{ display: 'flex', fontSize: 14, color: '#8E95A2', letterSpacing: 1.5 }}>
                MEDIAN BOOSTER BOX
              </div>
              <div style={{ display: 'flex', fontSize: 40, fontWeight: 800, color: '#FFFFFF' }}>
                {medianBooster}
              </div>
              <div style={{ display: 'flex', fontSize: 15, color: '#34D399' }}>
                Play · Set · Draft
              </div>
            </div>

            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                padding: '22px 24px',
                borderRadius: 16,
                background: '#0D0F14',
                border: '1px solid rgba(255,90,31,0.35)',
              }}
            >
              <div style={{ display: 'flex', fontSize: 14, color: '#8E95A2', letterSpacing: 1.5 }}>
                TOP {summary?.moverWindow ?? '30D'} MOVER
              </div>
              <div style={{ display: 'flex', fontSize: 40, fontWeight: 800, color: '#34D399' }}>
                {gainerLabel}
              </div>
              <div style={{ display: 'flex', fontSize: 15, color: '#D1D5DB' }}>
                {topGainer ? topGainer.setCode : 'TCG + eBay Sync'}
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              borderTop: '1px solid rgba(255,255,255,0.12)',
              paddingTop: 18,
              fontSize: 18,
            }}
          >
            <div style={{ display: 'flex', color: '#FF7849', fontWeight: 700 }}>
              TCGplayer Market · TCG Low Floors · eBay Sold Spreads
            </div>
            <div style={{ display: 'flex', color: '#8E95A2' }}>
              Zero-Login Watchlist P&amp;L · Daily USD Sync
            </div>
          </div>
        </div>
      ),
      { width: 1200, height: 630, headers: OG_CACHE_HEADERS }
    );
  }

  // Single Sealed Box OG Card (?view=box&slug=...)
  if (view === 'box') {
    const slug = searchParams.get('slug')?.trim().toLowerCase() || '';
    const detail = slug ? await getSealedProductBySlug(slug) : null;
    if (!detail) {
      return NextResponse.json({ error: 'Box not found' }, { status: 404 });
    }
    const { product, math } = detail;
    const isPreRelease = getPrintStatus(product.releaseDate) === 'pre_release';
    const boxImgUri = await fetchRemoteOgImageSafe(product.imageUrl);
    const primaryCents = product.latestTcgMarketCents ?? product.latestEbayMarketCents;
    const c30 = product.change30dPct;
    const c90 = product.change90dPct;
    const trendValue =
      c30 !== null
        ? `${c30 > 0 ? '+' : ''}${c30.toFixed(1)}% (30D)`
        : c90 !== null
          ? `${c90 > 0 ? '+' : ''}${c90.toFixed(1)}% (90D)`
          : 'Tracked Daily';
    const trendPositive = (c30 ?? c90 ?? 0) >= 0;

    const low = product.allTimeLowCents;
    const high = product.allTimeHighCents;
    const rangePct =
      primaryCents && low && high && high > low
        ? Math.min(100, Math.max(4, Math.round(((primaryCents - low) / (high - low)) * 100)))
        : null;

    return new ImageResponse(
      (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '42px 50px',
            background: 'linear-gradient(140deg, #07080A 0%, #0F1218 60%, #1E120D 100%)',
            color: '#F3F5F8',
            fontFamily: 'sans-serif',
            border: '6px solid #FF5A1F',
          }}
        >
          {/* Top Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 24 }}>
            <div style={{ display: 'flex', gap: 24, alignItems: 'center', flex: 1 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 132,
                  height: 132,
                  borderRadius: 18,
                  background: '#0B0D12',
                  border: '1px solid rgba(255,255,255,0.14)',
                  padding: 10,
                  flexShrink: 0,
                }}
              >
                {boxImgUri ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={boxImgUri}
                    alt=""
                    width={112}
                    height={112}
                    style={{ width: 112, height: 112, objectFit: 'contain' }}
                  />
                ) : (
                  <div
                    style={{
                      display: 'flex',
                      fontSize: 32,
                      fontWeight: 800,
                      color: '#FF5A1F',
                    }}
                  >
                    {product.setCode}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 16 }}>
                  <div
                    style={{
                      display: 'flex',
                      padding: '4px 12px',
                      borderRadius: 8,
                      background: 'rgba(255,90,31,0.18)',
                      border: '1px solid rgba(255,90,31,0.5)',
                      color: '#FF7849',
                      fontWeight: 700,
                    }}
                  >
                    {product.setCode}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      padding: '4px 12px',
                      borderRadius: 8,
                      background: 'rgba(255,255,255,0.06)',
                      color: '#D1D5DB',
                      fontWeight: 600,
                    }}
                  >
                    {`${SEALED_PRODUCT_TYPE_LABELS[product.productType]} · ${product.packsPerUnit} Packs · ${SEALED_LANGUAGE_LABELS[product.language]}`}
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    fontSize: product.name.length > 44 ? 36 : 42,
                    fontWeight: 800,
                    lineHeight: 1.12,
                    color: '#FFFFFF',
                  }}
                >
                  {product.name}
                </div>
              </div>
            </div>
          </div>

          {/* 4-Metric Telemetry Strip */}
          <div style={{ display: 'flex', gap: 16, width: '100%' }}>
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                padding: '20px 22px',
                borderRadius: 16,
                background: '#0C0E13',
                border: '1px solid rgba(255,90,31,0.4)',
              }}
            >
              <div style={{ display: 'flex', fontSize: 13, color: '#8E95A2', letterSpacing: 1.4 }}>
                TCGPLAYER MARKET
              </div>
              <div style={{ display: 'flex', fontSize: 38, fontWeight: 800, color: '#FFFFFF' }}>
                {formatCentsUsd(product.latestTcgMarketCents ?? primaryCents)}
              </div>
              <div style={{ display: 'flex', fontSize: 15, color: '#38BDF8' }}>
                {product.latestTcgLowCents
                  ? `TCG Low ${formatCentsUsd(product.latestTcgLowCents)}`
                  : 'Verified USD Market'}
              </div>
            </div>

            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                padding: '20px 22px',
                borderRadius: 16,
                background: '#0C0E13',
                border: '1px solid rgba(255,255,255,0.12)',
              }}
            >
              <div style={{ display: 'flex', fontSize: 13, color: '#8E95A2', letterSpacing: 1.4 }}>
                EBAY SOLD COMPS
              </div>
              <div style={{ display: 'flex', fontSize: 38, fontWeight: 800, color: '#34D399' }}>
                {formatCentsUsd(product.latestEbayMarketCents)}
              </div>
              <div style={{ display: 'flex', fontSize: 15, color: '#9BA3B0' }}>
                {product.latestSalesVolume !== null
                  ? `Vol ${product.latestSalesVolume} recent sales`
                  : 'PriceCharting benchmark'}
              </div>
            </div>

            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                padding: '20px 22px',
                borderRadius: 16,
                background: '#0C0E13',
                border: '1px solid rgba(255,255,255,0.12)',
              }}
            >
              <div style={{ display: 'flex', fontSize: 13, color: '#8E95A2', letterSpacing: 1.4 }}>
                IMPLIED / PACK
              </div>
              <div style={{ display: 'flex', fontSize: 38, fontWeight: 800, color: '#FFFFFF' }}>
                {formatCentsUsd(math.pricePerPackCents)}
              </div>
              <div style={{ display: 'flex', fontSize: 15, color: '#FF7849' }}>
                {math.collectorToBoosterRatio !== null && math.pairedBoxLabel
                  ? `${math.collectorToBoosterRatio}× ${math.pairedBoxLabel}`
                  : `${product.packsPerUnit} packs / unit`}
              </div>
            </div>

            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                padding: '20px 22px',
                borderRadius: 16,
                background: '#0C0E13',
                border: '1px solid rgba(255,255,255,0.12)',
              }}
            >
              <div style={{ display: 'flex', fontSize: 13, color: '#8E95A2', letterSpacing: 1.4 }}>
                MOMENTUM
              </div>
              <div
                style={{
                  display: 'flex',
                  fontSize: 32,
                  fontWeight: 800,
                  color: trendPositive ? '#34D399' : '#FB7185',
                }}
              >
                {trendValue}
              </div>
              <div style={{ display: 'flex', fontSize: 15, color: '#9BA3B0' }}>
                {product.msrpCents
                  ? `Launch MSRP ${formatCentsUsd(product.msrpCents)}`
                  : isPreRelease
                    ? 'Presale history'
                    : 'Post-release history'}
              </div>
            </div>
          </div>

          {/* Range Bar + Brand Footer */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {rangePct !== null ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 16 }}>
                <div style={{ display: 'flex', color: '#9BA3B0' }}>
                  {`${isPreRelease ? 'Presale Low' : 'Post-Release Low'} ${formatCentsUsd(low)}`}
                </div>
                <div
                  style={{
                    flex: 1,
                    display: 'flex',
                    height: 10,
                    borderRadius: 999,
                    background: 'rgba(255,255,255,0.08)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      width: `${rangePct}%`,
                      height: '100%',
                      background: 'linear-gradient(90deg, #3B82F6 0%, #FF5A1F 100%)',
                    }}
                  />
                </div>
                <div style={{ display: 'flex', color: '#FFFFFF', fontWeight: 700 }}>
                  {`High ${formatCentsUsd(high)}`}
                </div>
              </div>
            ) : null}

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                borderTop: '1px solid rgba(255,255,255,0.12)',
                paddingTop: 14,
                fontSize: 17,
              }}
            >
              <div style={{ display: 'flex', color: '#FF5A1F', fontWeight: 800, letterSpacing: 1.5 }}>
                SERIALIZED TRACKER · /BOXES
              </div>
              <div style={{ display: 'flex', color: '#9BA3B0' }}>
                Daily TCGplayer Market · TCG Low · eBay Sold Spreads
              </div>
            </div>
          </div>
        </div>
      ),
      { width: 1200, height: 630, headers: OG_CACHE_HEADERS }
    );
  }

  // Expansion Set Sealed Hub OG Card (?view=set&code=...)
  if (view === 'set') {
    const code = searchParams.get('code')?.trim() || '';
    const detail = code ? await getSealedSetByCode(code) : null;
    if (!detail) {
      return NextResponse.json({ error: 'Set not found' }, { status: 404 });
    }
    const collectorPrice = detail.collectorBox
      ? (detail.collectorBox.latestTcgMarketCents ?? detail.collectorBox.latestEbayMarketCents)
      : null;
    const boosterPrice = detail.boosterBox
      ? (detail.boosterBox.latestTcgMarketCents ?? detail.boosterBox.latestEbayMarketCents)
      : null;
    const boosterLabel = detail.boosterBox
      ? SEALED_PRODUCT_TYPE_LABELS[detail.boosterBox.productType]
      : 'Booster Box';
    const setImgUri = await fetchRemoteOgImageSafe(detail.heroImageUrl);

    return new ImageResponse(
      (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '46px 54px',
            background: 'linear-gradient(140deg, #07080A 0%, #101319 58%, #1E120D 100%)',
            color: '#F3F5F8',
            fontFamily: 'sans-serif',
            border: '6px solid #FF5A1F',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 120,
                height: 120,
                borderRadius: 18,
                background: '#0B0D12',
                border: '1px solid rgba(255,255,255,0.14)',
                padding: 10,
                flexShrink: 0,
              }}
            >
              {setImgUri ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={setImgUri}
                  alt=""
                  width={100}
                  height={100}
                  style={{ width: 100, height: 100, objectFit: 'contain' }}
                />
              ) : (
                <div style={{ display: 'flex', fontSize: 30, fontWeight: 800, color: '#FF5A1F' }}>
                  {detail.setCode}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  fontSize: 18,
                  color: '#FF7849',
                  fontWeight: 700,
                  letterSpacing: 2,
                }}
              >
                <div style={{ display: 'flex' }}>
                  {`MTG SET SEALED MATRIX · ${detail.setCode} · ${detail.skuCount} TRACKED SKUS`}
                </div>
              </div>
              <div style={{ display: 'flex', fontSize: 46, fontWeight: 800, color: '#FFFFFF' }}>
                {`${detail.setName} Booster Box Prices`}
              </div>
              <div style={{ display: 'flex', fontSize: 20, color: '#9BA3B0' }}>
                {detail.collectorBox
                  ? 'Collector Box vs. Play/Set/Draft Display · Gift Bundles · Cases · Top Chase Singles'
                  : 'Sealed Booster Display Matrix · TCGplayer Low Floors · eBay Sold · Chase Singles'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 18, width: '100%' }}>
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                padding: '22px 24px',
                borderRadius: 16,
                background: '#0C0E13',
                border: '1px solid rgba(255,90,31,0.4)',
              }}
            >
              <div style={{ display: 'flex', fontSize: 14, color: '#8E95A2', letterSpacing: 1.4 }}>
                COLLECTOR BOOSTER BOX
              </div>
              <div style={{ display: 'flex', fontSize: 40, fontWeight: 800, color: '#FFFFFF' }}>
                {formatCentsUsd(collectorPrice)}
              </div>
              <div style={{ display: 'flex', fontSize: 15, color: '#38BDF8' }}>
                {detail.collectorBox?.latestTcgLowCents
                  ? `TCG Low ${formatCentsUsd(detail.collectorBox.latestTcgLowCents)}`
                  : 'USD Market'}
              </div>
            </div>

            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                padding: '22px 24px',
                borderRadius: 16,
                background: '#0C0E13',
                border: '1px solid rgba(255,255,255,0.12)',
              }}
            >
              <div style={{ display: 'flex', fontSize: 14, color: '#8E95A2', letterSpacing: 1.4 }}>
                {boosterLabel.toUpperCase()}
              </div>
              <div style={{ display: 'flex', fontSize: 40, fontWeight: 800, color: '#34D399' }}>
                {formatCentsUsd(boosterPrice)}
              </div>
              <div style={{ display: 'flex', fontSize: 15, color: '#9BA3B0' }}>
                {detail.boosterBox?.latestTcgLowCents
                  ? `TCG Low ${formatCentsUsd(detail.boosterBox.latestTcgLowCents)}`
                  : 'Standard Display'}
              </div>
            </div>

            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                padding: '22px 24px',
                borderRadius: 16,
                background: '#0C0E13',
                border: '1px solid rgba(255,255,255,0.12)',
              }}
            >
              <div style={{ display: 'flex', fontSize: 14, color: '#8E95A2', letterSpacing: 1.4 }}>
                COLLECTOR / BOOSTER RATIO
              </div>
              <div style={{ display: 'flex', fontSize: 40, fontWeight: 800, color: '#FF7849' }}>
                {detail.collectorToBoosterRatio !== null
                  ? `${detail.collectorToBoosterRatio.toFixed(1)}×`
                  : '—'}
              </div>
              <div style={{ display: 'flex', fontSize: 15, color: '#D1D5DB' }}>
                {detail.hasSerializedCards ? 'Serialized Chase Set' : 'Full Set Telemetry'}
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              borderTop: '1px solid rgba(255,255,255,0.12)',
              paddingTop: 16,
              fontSize: 17,
            }}
          >
            <div style={{ display: 'flex', color: '#FF5A1F', fontWeight: 800 }}>
              {`SERIALIZED TRACKER · /BOXES/SETS/${detail.setCode}`}
            </div>
            <div style={{ display: 'flex', color: '#9BA3B0' }}>
              TCGplayer Market · TCG Low · eBay Sold · Chase Singles
            </div>
          </div>
        </div>
      ),
      { width: 1200, height: 630, headers: OG_CACHE_HEADERS }
    );
  }

  // Multi-Tracker Neutral Hub OG Image (?view=hub)
  if (view === 'hub' && cardParam === null) {
    const publishedTrackers = await listPublishedTrackers();
    const featured = publishedTrackers.slice(0, 2);
    const totalSerialsTracked = publishedTrackers.reduce((sum, t) => sum + t.totalSerials, 0);
    const totalVerified = publishedTrackers.reduce((sum, t) => sum + t.foundCount, 0);
    const summaryText = `${publishedTrackers.length} Published Trackers · ${totalVerified.toLocaleString()} / ${totalSerialsTracked.toLocaleString()} Verified Serials`;

    return new ImageResponse(
      (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '46px 54px',
            background: 'linear-gradient(135deg, #0D0C10 0%, #18161E 56%, #111014 100%)',
            color: '#F5EFE6',
            fontFamily: 'Georgia, serif',
            border: '8px solid #D6A73D',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  fontSize: 20,
                  color: '#D6A73D',
                  fontWeight: 700,
                  letterSpacing: 3,
                }}
              >
                <svg width="24" height="24" viewBox="0 0 64 64" fill="none">
                  <circle cx="32" cy="32" r="24" stroke="#D6A73D" strokeWidth="4" />
                  <path
                    d="M27 20L24 44M40 20L37 44M19 27H45M18 37H44"
                    stroke="#E8C468"
                    strokeWidth="4"
                    strokeLinecap="round"
                  />
                </svg>
                <div style={{ display: 'flex' }}>SERIALIZED TRACKER</div>
              </div>
              <div style={{ display: 'flex', fontSize: 48, fontWeight: 700, lineHeight: 1.08 }}>
                Multi-Set Serialized Card Trackers
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 24, width: '100%' }}>
            {featured.map((item) => {
              const itemPalette = resolveTrackerPalette({
                bgHex: item.bgHex,
                accentHex: item.accentHex,
              });
              const pct = item.totalSerials > 0 ? (item.foundCount / item.totalSerials) * 100 : 0;
              const imgPath =
                item.referenceImageUrl ||
                (item.slug === DEFAULT_TRACKER_SLUG ? '/images/chocobo-01.jpg' : null);
              const thumbUri = loadLocalImageDataUri(imgPath);
              const countLine = `${item.foundCount} / ${item.totalSerials} Found (${pct.toFixed(1)}%)`;

              return (
                <div
                  key={item.id}
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 20,
                    padding: '22px 24px',
                    borderRadius: 16,
                    background: itemPalette.surfaceHex,
                    border: `2px solid ${hexAlpha(itemPalette.accentHex, 0.5, 'rgba(214, 167, 61, 0.5)')}`,
                    borderTop: `5px solid ${itemPalette.accentHex}`,
                  }}
                >
                  {thumbUri && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 112,
                        height: 156,
                        borderRadius: 10,
                        background: itemPalette.recessedHex,
                        border: `1px solid ${hexAlpha(itemPalette.accentHex, 0.45, 'rgba(214, 167, 61, 0.45)')}`,
                        padding: 4,
                        flexShrink: 0,
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={thumbUri}
                        alt=""
                        width={104}
                        height={148}
                        style={{ width: 104, height: 148, objectFit: 'contain' }}
                      />
                    </div>
                  )}
                  <div
                    style={{
                      flex: 1,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        fontSize: 15,
                        color: itemPalette.accentBrightHex,
                        letterSpacing: 1.5,
                        fontWeight: 700,
                      }}
                    >
                      {(item.motifLabel || item.game).toUpperCase()}
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        fontSize: 28,
                        fontWeight: 700,
                        color: itemPalette.fgHex,
                        lineHeight: 1.15,
                      }}
                    >
                      {item.name}
                    </div>
                    <div style={{ display: 'flex', fontSize: 17, color: itemPalette.mutedHex }}>
                      {item.setName}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
                      <div
                        style={{
                          display: 'flex',
                          fontSize: 20,
                          fontWeight: 700,
                          color: itemPalette.accentBrightHex,
                        }}
                      >
                        {countLine}
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          width: '100%',
                          height: 12,
                          borderRadius: 6,
                          background: itemPalette.recessedHex,
                          border: `1px solid ${hexAlpha(itemPalette.accentHex, 0.45, 'rgba(214, 167, 61, 0.45)')}`,
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            width: `${Math.min(100, Math.max(item.foundCount > 0 ? 4 : 0, pct))}%`,
                            height: '100%',
                            background: itemPalette.accentHex,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              borderTop: '2px solid rgba(214, 167, 61, 0.3)',
              paddingTop: 18,
              fontSize: 20,
            }}
          >
            <div style={{ display: 'flex', color: '#E8C468', fontWeight: 700 }}>{summaryText}</div>
            <div style={{ display: 'flex', color: '#B5A694' }}>
              Verified Pulls · Grading Censuses · Realized Sales
            </div>
          </div>
        </div>
      ),
      {
        width: 1200,
        height: 630,
        headers: OG_CACHE_HEADERS,
      }
    );
  }

  let cards: ResolvedCard[];
  let trackerName = 'Golden Chocobo Tracker';
  let brandHeader = 'GOLDEN CHOCOBO TRACKER';
  let setLabel = 'MTG × Final Fantasy Serialized Tracker';
  let iconicMap: Record<number, string> = GOLDEN_CHOCOBO_ICONIC_NUMBERS;
  let palette = resolveTrackerPalette(DEFAULT_CHOCOBO_THEME);
  let defaultSerialMax = 77;
  let matchedSeriesSerialMax: number | null = null;
  let selectedCard: ResolvedCard | undefined;
  let referenceImagePath: string | null = '/images/chocobo-01.jpg';
  let primarySeries: SeriesWithCards | null = null;

  const isCustomTracker = Boolean(trackerParam && trackerParam !== DEFAULT_TRACKER_SLUG);

  if (isCustomTracker && trackerParam) {
    const tracker = await getHydratedTracker(trackerParam);
    if (!tracker || !tracker.isPublished) {
      return NextResponse.json({ error: 'Tracker not found' }, { status: 404 });
    }

    cards = tracker.series.flatMap((s) => s.cards);
    primarySeries = tracker.series[0] ?? null;
    trackerName = tracker.name;
    brandHeader = (tracker.themeConfig.brandTitle || tracker.name).toUpperCase();
    setLabel = tracker.setName;
    iconicMap = normalizeIconicMap(tracker.seoConfig.iconicNumbers, {});
    palette = resolveTrackerPalette(tracker.themeConfig);
    referenceImagePath = tracker.themeConfig.referenceImageUrl ?? null;
    defaultSerialMax = tracker.series.reduce(
      (max, s) => Math.max(max, s.serialMax),
      cards.length || 100
    );

    if (cardParam !== null) {
      const cleanCardParam = cardParam.trim();
      const id = /^\d+$/.test(cleanCardParam) ? Number.parseInt(cleanCardParam, 10) : NaN;
      if (Number.isInteger(id)) {
        const targetSeries =
          (seriesParam ? tracker.series.find((s) => s.slug === seriesParam) : undefined) ??
          tracker.series.find((s) => s.cards.some((c) => c.id === id)) ??
          tracker.series[0];
        if (targetSeries) {
          selectedCard = targetSeries.cards.find((c) => c.id === id);
          matchedSeriesSerialMax = targetSeries.serialMax;
        }
      }
    }
  } else {
    cards = await getCards();
    defaultSerialMax = cards.length || 77;
    if (cardParam !== null) {
      const cleanCardParam = cardParam.trim();
      const id = /^\d+$/.test(cleanCardParam) ? Number.parseInt(cleanCardParam, 10) : NaN;
      selectedCard = Number.isInteger(id) ? cards.find((c) => c.id === id) : undefined;
      matchedSeriesSerialMax = defaultSerialMax;
    }
  }

  // Strictly return HTTP 404 when ?card= is supplied but invalid or out of bounds
  if (cardParam !== null && !selectedCard) {
    return NextResponse.json({ error: 'Card not found' }, { status: 404 });
  }

  const stats = computeCardStats(cards, { iconicMap });
  const overviewPadWidth = Math.max(2, defaultSerialMax.toString().length);
  const dividerBorder = `2px solid ${hexAlpha(palette.accentHex, 0.35, 'rgba(214, 167, 61, 0.35)')}`;
  const mutedColor = palette.mutedHex;

  if (cardParam !== null && selectedCard) {
    const serialMax = matchedSeriesSerialMax ?? defaultSerialMax;
    const padWidth = Math.max(2, serialMax.toString().length);
    const padded = selectedCard.id.toString().padStart(padWidth, '0');
    const iconic = getIconicLabel(selectedCard.id, iconicMap);
    const provenanceBits: string[] = [];
    if (selectedCard.pullChannel) {
      provenanceBits.push(PULL_CHANNEL_LABELS[selectedCard.pullChannel]);
    }
    if (selectedCard.region) {
      provenanceBits.push(selectedCard.region);
    }

    const isSighting = selectedCard.found && selectedCard.discoveryKind === 'first_sighting';
    const statusLabel = !selectedCard.found ? 'UNPULLED' : isSighting ? 'SIGHTED' : 'FOUND';
    const statusBg = !selectedCard.found
      ? 'rgba(55, 65, 81, 0.82)'
      : isSighting
        ? 'rgba(146, 64, 14, 0.85)'
        : 'rgba(22, 101, 52, 0.85)';
    const statusColor = !selectedCard.found ? '#D1D5DB' : isSighting ? '#FDE68A' : '#86EFAC';

    const discoveryLine = selectedCard.found
      ? `${
          selectedCard.discoveryKind === 'first_sighting'
            ? 'Sighted'
            : selectedCard.discoveryKind === 'completed_sale'
              ? 'Recorded sale'
              : 'Pulled'
        }${selectedCard.foundBy ? ` · ${selectedCard.foundBy}` : ''}${
          selectedCard.dateFound ? ` (${selectedCard.dateFound})` : ''
        }`
      : isCustomTracker
        ? `This serialized ${setLabel} copy has not been reported yet.`
        : 'This serialized MTG × Final Fantasy copy has not been reported yet.';

    const serialHeading = `#${padded} / ${serialMax}`;
    const saleText =
      typeof selectedCard.price === 'number'
        ? `Sale: $${selectedCard.price.toLocaleString()}`
        : null;
    const gradeText = selectedCard.grading ? formatGradingDisplay(selectedCard.grading) : null;
    const isBlackLabel = Boolean(
      selectedCard.grading?.gradeLabel?.toLowerCase().includes('black label')
    );
    const subgradesCompact = formatSubgradesCompact(selectedCard.grading?.subgrades);
    const subgradesText = subgradesCompact ? `Subs: ${subgradesCompact}` : null;
    const certText = selectedCard.grading?.certNumber
      ? `Cert #${selectedCard.grading.certNumber}`
      : null;
    const foundFooterText = `${stats.foundCount}/${stats.totalCards} Found (${stats.foundPercentage.toFixed(1)}%)`;

    const cardImageUri =
      loadLocalImageDataUri(selectedCard.resolvedImage) ??
      loadLocalImageDataUri(referenceImagePath);

    return new ImageResponse(
      (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'stretch',
            gap: 36,
            padding: '44px 52px',
            background: `linear-gradient(135deg, ${palette.recessedHex} 0%, ${palette.surfaceHex} 58%, ${palette.bgHex} 100%)`,
            color: palette.fgHex,
            fontFamily: 'Georgia, serif',
            border: `8px solid ${palette.accentHex}`,
          }}
        >
          {/* Left Ledger Column */}
          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div
                  style={{
                    display: 'flex',
                    fontSize: 22,
                    color: palette.accentHex,
                    fontWeight: 700,
                    letterSpacing: 2,
                  }}
                >
                  {brandHeader}
                </div>
                {isCustomTracker && (
                  <div style={{ display: 'flex', fontSize: 16, color: mutedColor }}>{setLabel}</div>
                )}
              </div>
              <div
                style={{
                  display: 'flex',
                  fontSize: 20,
                  fontWeight: 700,
                  padding: '7px 16px',
                  borderRadius: 10,
                  background: statusBg,
                  color: statusColor,
                  flexShrink: 0,
                }}
              >
                {statusLabel}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div
                style={{
                  display: 'flex',
                  fontSize: 74,
                  fontWeight: 700,
                  color: palette.accentHex,
                  lineHeight: 1,
                }}
              >
                {serialHeading}
              </div>

              {iconic && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 26,
                    color: palette.accentBrightHex,
                    fontWeight: 700,
                  }}
                >
                  {renderStarIcon(palette.accentBrightHex)}
                  <div style={{ display: 'flex' }}>{iconic}</div>
                </div>
              )}

              <div style={{ display: 'flex', fontSize: 24, color: palette.fgHex, opacity: 0.94 }}>
                {discoveryLine}
              </div>

              {provenanceBits.length > 0 && (
                <div style={{ display: 'flex', fontSize: 19, color: mutedColor }}>
                  {provenanceBits.join(' · ')}
                </div>
              )}

              {(gradeText || subgradesText || certText) && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    marginTop: 4,
                    padding: '12px 16px',
                    borderRadius: 12,
                    background: hexAlpha(palette.recessedHex, 0.78, 'rgba(17, 16, 20, 0.78)'),
                    border: `1px solid ${
                      isBlackLabel
                        ? palette.accentHex
                        : hexAlpha(palette.accentHex, 0.35, 'rgba(214, 167, 61, 0.35)')
                    }`,
                  }}
                >
                  {gradeText && (
                    <div
                      style={{
                        display: 'flex',
                        fontSize: 24,
                        fontWeight: 700,
                        color: isBlackLabel ? palette.accentBrightHex : '#60A5FA',
                      }}
                    >
                      {gradeText}
                    </div>
                  )}
                  {(subgradesText || certText) && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 18,
                        fontSize: 18,
                      }}
                    >
                      {subgradesText && (
                        <div
                          style={{
                            display: 'flex',
                            color: isBlackLabel ? palette.accentBrightHex : '#BAE6FD',
                            fontWeight: 700,
                          }}
                        >
                          {subgradesText}
                        </div>
                      )}
                      {certText && (
                        <div style={{ display: 'flex', color: mutedColor }}>{certText}</div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                borderTop: dividerBorder,
                paddingTop: 18,
                fontSize: 22,
              }}
            >
              <div style={{ display: 'flex', color: '#4ADE80', fontWeight: 700 }}>
                {saleText || (selectedCard.found ? 'Verified Ledger Entry' : 'Awaiting Discovery')}
              </div>
              <div style={{ display: 'flex', color: palette.accentHex, fontWeight: 700 }}>
                {foundFooterText}
              </div>
            </div>
          </div>

          {/* Right Beveled Plinth Artwork / Slab Frame */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 352,
              height: '100%',
              flexShrink: 0,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 348,
                height: 478,
                padding: 14,
                borderRadius: 16,
                background: hexAlpha(palette.recessedHex, 0.92, '#111014'),
                border: `2px solid ${hexAlpha(palette.accentHex, 0.6, 'rgba(214, 167, 61, 0.6)')}`,
                boxShadow: '0 18px 42px rgba(0, 0, 0, 0.55)',
              }}
            >
              {cardImageUri ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={cardImageUri}
                  alt=""
                  width={320}
                  height={450}
                  style={{
                    width: 320,
                    height: 450,
                    objectFit: 'contain',
                    borderRadius: 8,
                  }}
                />
              ) : (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 10,
                    width: 320,
                    height: 450,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      fontSize: 56,
                      fontWeight: 700,
                      color: palette.accentHex,
                    }}
                  >
                    {`#${padded}`}
                  </div>
                  <div style={{ display: 'flex', fontSize: 18, color: mutedColor }}>
                    {`Serialized / ${serialMax}`}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ),
      {
        width: 1200,
        height: 630,
        headers: OG_CACHE_HEADERS,
      }
    );
  }

  const latestPull = stats.recentDiscoveries[0];
  const headline = (view === 'stats' ? 'Market & Pull Statistics' : setLabel).toUpperCase();
  const foundProgressText = `${stats.foundCount} / ${stats.totalCards} Found`;
  const foundPercentText = `${stats.foundPercentage.toFixed(1)}%`;
  const medianSaleText =
    stats.medianPrice > 0 ? `$${Math.round(stats.medianPrice).toLocaleString()}` : 'N/A';

  const { unattributedSlabs, maxEstSealed, totalAuditedPop } =
    computeSupplyEstimate(primarySeries);
  const hasSupplyCensus = unattributedSlabs > 0 && maxEstSealed !== null;
  const remainingPrimaryText = hasSupplyCensus
    ? `${maxEstSealed} Est. Sealed`
    : `${stats.remainingCount} Cards`;
  const remainingSubText = hasSupplyCensus ? `${stats.remainingCount} Untracked` : null;

  const gradedPopLabel = hasSupplyCensus ? 'TRACKED SLABS' : 'GRADED POP';
  const gradedPopText = hasSupplyCensus
    ? `${stats.gradingStats.totalGraded} Tracked`
    : `${stats.gradingStats.totalGraded} Graded`;
  const gradedPopSubText =
    hasSupplyCensus && totalAuditedPop > 0 ? `Registry: ${totalAuditedPop}+ PSA/CGC` : null;
  const latestFindText = latestPull
    ? `#${latestPull.id.toString().padStart(overviewPadWidth, '0')}`
    : '—';
  const homeArtworkUri = loadLocalImageDataUri(referenceImagePath);
  const kpiBoxBg = hexAlpha(palette.recessedHex, 0.72, 'rgba(17, 16, 20, 0.72)');
  const kpiBoxBorder = `1px solid ${hexAlpha(palette.accentHex, 0.3, 'rgba(214, 167, 61, 0.3)')}`;

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'stretch',
          gap: 36,
          padding: '44px 52px',
          background: `linear-gradient(135deg, ${palette.recessedHex} 0%, ${palette.surfaceHex} 55%, ${palette.bgHex} 100%)`,
          color: palette.fgHex,
          fontFamily: 'Georgia, serif',
          border: `8px solid ${palette.accentHex}`,
        }}
      >
        {/* Left Stats & Progress Column */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div
              style={{
                display: 'flex',
                fontSize: 19,
                color: palette.accentHex,
                letterSpacing: 2.2,
                fontWeight: 700,
              }}
            >
              {headline}
            </div>
            <div
              style={{
                display: 'flex',
                fontSize: 48,
                fontWeight: 700,
                color: palette.fgHex,
                lineHeight: 1.08,
              }}
            >
              {trackerName}
            </div>
          </div>

          {/* Live Progress Bar */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: 30,
                fontWeight: 700,
              }}
            >
              <div style={{ display: 'flex', color: palette.accentHex }}>{foundProgressText}</div>
              <div style={{ display: 'flex', color: palette.accentBrightHex }}>
                {foundPercentText}
              </div>
            </div>
            <div
              style={{
                width: '100%',
                height: 24,
                background: hexAlpha(palette.fgHex, 0.14, 'rgba(255, 248, 240, 0.14)'),
                borderRadius: 12,
                border: `2px solid ${palette.accentHex}`,
                display: 'flex',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  width: `${Math.min(100, Math.max(stats.foundCount > 0 ? 3 : 0, stats.foundPercentage))}%`,
                  height: '100%',
                  background: palette.accentHex,
                }}
              />
            </div>
          </div>

          {/* 2x2 KPI Grid */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              borderTop: dividerBorder,
              paddingTop: 20,
            }}
          >
            <div style={{ display: 'flex', gap: 14 }}>
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  padding: '12px 16px',
                  borderRadius: 12,
                  background: kpiBoxBg,
                  border: kpiBoxBorder,
                }}
              >
                <div style={{ display: 'flex', fontSize: 15, color: mutedColor }}>MEDIAN SALE</div>
                <div style={{ display: 'flex', fontSize: 30, fontWeight: 700, color: '#4ADE80' }}>
                  {medianSaleText}
                </div>
              </div>
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 3,
                  padding: '12px 16px',
                  borderRadius: 12,
                  background: kpiBoxBg,
                  border: kpiBoxBorder,
                }}
              >
                <div style={{ display: 'flex', fontSize: 15, color: mutedColor }}>
                  {hasSupplyCensus ? 'EST. REMAINING' : 'REMAINING UNPULLED'}
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: hasSupplyCensus ? 26 : 30,
                    fontWeight: 700,
                    color: palette.accentHex,
                  }}
                >
                  {hasSupplyCensus && renderLteIcon(palette.accentHex)}
                  <div style={{ display: 'flex' }}>{remainingPrimaryText}</div>
                </div>
                {remainingSubText && (
                  <div style={{ display: 'flex', fontSize: 14, color: mutedColor }}>
                    {remainingSubText}
                  </div>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 14 }}>
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  padding: '12px 16px',
                  borderRadius: 12,
                  background: kpiBoxBg,
                  border: kpiBoxBorder,
                }}
              >
                <div style={{ display: 'flex', fontSize: 15, color: mutedColor }}>
                  {gradedPopLabel}
                </div>
                <div style={{ display: 'flex', fontSize: 30, fontWeight: 700, color: '#60A5FA' }}>
                  {gradedPopText}
                </div>
                {gradedPopSubText && (
                  <div style={{ display: 'flex', fontSize: 14, color: mutedColor }}>
                    {gradedPopSubText}
                  </div>
                )}
              </div>
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  padding: '12px 16px',
                  borderRadius: 12,
                  background: kpiBoxBg,
                  border: kpiBoxBorder,
                }}
              >
                <div style={{ display: 'flex', fontSize: 15, color: mutedColor }}>LATEST FIND</div>
                <div
                  style={{ display: 'flex', fontSize: 30, fontWeight: 700, color: palette.fgHex }}
                >
                  {latestFindText}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Reference Artwork Plinth */}
        {homeArtworkUri && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 352,
              height: '100%',
              flexShrink: 0,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 348,
                height: 478,
                padding: 14,
                borderRadius: 16,
                background: hexAlpha(palette.recessedHex, 0.92, '#111014'),
                border: `2px solid ${hexAlpha(palette.accentHex, 0.6, 'rgba(214, 167, 61, 0.6)')}`,
                boxShadow: '0 18px 42px rgba(0, 0, 0, 0.55)',
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={homeArtworkUri}
                alt=""
                width={320}
                height={450}
                style={{
                  width: 320,
                  height: 450,
                  objectFit: 'contain',
                  borderRadius: 8,
                }}
              />
            </div>
          </div>
        )}
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: OG_CACHE_HEADERS,
    }
  );
}
