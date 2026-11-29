import { ImageResponse } from 'next/og';
import { NextRequest } from 'next/server';
import { formatGradingDisplay } from '@/lib/grading';
import {
  GOLDEN_CHOCOBO_ICONIC_NUMBERS,
  getIconicLabel,
  normalizeIconicMap,
} from '@/lib/iconic-numbers';
import { getHydratedTracker } from '@/lib/multi-tracker';
import { computeCardStats } from '@/lib/stats';
import {
  DEFAULT_CHOCOBO_THEME,
  parseHexColor,
  resolveTrackerPalette,
} from '@/lib/theme';
import { DEFAULT_TRACKER_SLUG, getCards } from '@/lib/tracker-store';
import { PULL_CHANNEL_LABELS, type ResolvedCard } from '@/lib/types';

export const runtime = 'nodejs';

function hexAlpha(hex: string, alpha: number, fallback: string): string {
  const rgb = parseHexColor(hex);
  if (!rgb) return fallback;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const view = searchParams.get('view') || 'home';
  const cardParam = searchParams.get('card');
  const trackerParam = searchParams.get('tracker')?.trim().toLowerCase();
  const seriesParam = searchParams.get('series')?.trim().toLowerCase();

  let cards: ResolvedCard[];
  let trackerName = 'Golden Chocobo Tracker';
  let brandHeader = 'GOLDEN CHOCOBO TRACKER';
  let setLabel = 'MTG × Final Fantasy Serialized Tracker';
  let iconicMap: Record<number, string> = GOLDEN_CHOCOBO_ICONIC_NUMBERS;
  let palette = resolveTrackerPalette(DEFAULT_CHOCOBO_THEME);
  let defaultSerialMax = 77;
  let matchedSeriesSerialMax: number | null = null;
  let selectedCard: ResolvedCard | undefined;

  const isCustomTracker = Boolean(trackerParam && trackerParam !== DEFAULT_TRACKER_SLUG);

  if (isCustomTracker && trackerParam) {
    const tracker = await getHydratedTracker(trackerParam);
    if (!tracker || !tracker.isPublished) {
      return new Response('Tracker not found', { status: 404 });
    }

    cards = tracker.series.flatMap((s) => s.cards);
    trackerName = tracker.name;
    brandHeader = (tracker.themeConfig.brandTitle || tracker.name).toUpperCase();
    setLabel = tracker.setName;
    iconicMap = normalizeIconicMap(tracker.seoConfig.iconicNumbers, {});
    palette = resolveTrackerPalette(tracker.themeConfig);
    defaultSerialMax = tracker.series.reduce(
      (max, s) => Math.max(max, s.serialMax),
      cards.length || 100
    );

    if (cardParam) {
      const id = parseInt(cardParam, 10);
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
    if (cardParam) {
      const id = parseInt(cardParam, 10);
      selectedCard = Number.isInteger(id) ? cards.find((c) => c.id === id) : undefined;
      matchedSeriesSerialMax = defaultSerialMax;
    }
  }

  const stats = computeCardStats(cards, { iconicMap });
  const overviewPadWidth = Math.max(2, defaultSerialMax.toString().length);
  const dividerBorder = `2px solid ${hexAlpha(palette.accentHex, 0.35, 'rgba(214, 167, 61, 0.35)')}`;
  const mutedColor = palette.mutedHex;

  if (cardParam && selectedCard) {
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
    const iconicHeading = iconic ? `★ ${iconic}` : null;
    const saleText =
      typeof selectedCard.price === 'number'
        ? `Sale: $${selectedCard.price.toLocaleString()}`
        : null;
    const gradeText = selectedCard.grading ? formatGradingDisplay(selectedCard.grading) : null;
    const foundFooterText = `${stats.foundCount}/${stats.totalCards} Found (${stats.foundPercentage.toFixed(1)}%)`;

    return new ImageResponse(
      (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '56px 64px',
            background: `linear-gradient(135deg, ${palette.recessedHex} 0%, ${palette.surfaceHex} 58%, ${palette.bgHex} 100%)`,
            color: palette.fgHex,
            fontFamily: 'Georgia, serif',
            border: `8px solid ${palette.accentHex}`,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div
                style={{
                  display: 'flex',
                  fontSize: 26,
                  color: palette.accentHex,
                  fontWeight: 700,
                  letterSpacing: 2,
                }}
              >
                {brandHeader}
              </div>
              {isCustomTracker && (
                <div style={{ display: 'flex', fontSize: 18, color: mutedColor }}>{setLabel}</div>
              )}
            </div>
            <div
              style={{
                display: 'flex',
                fontSize: 24,
                fontWeight: 700,
                padding: '8px 20px',
                borderRadius: 10,
                background: selectedCard.found
                  ? 'rgba(22, 101, 52, 0.85)'
                  : 'rgba(55, 65, 81, 0.8)',
                color: selectedCard.found ? '#86EFAC' : '#D1D5DB',
              }}
            >
              {selectedCard.found ? 'FOUND' : 'UNPULLED'}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                display: 'flex',
                fontSize: 82,
                fontWeight: 700,
                color: palette.accentHex,
                lineHeight: 1,
              }}
            >
              {serialHeading}
            </div>
            {iconicHeading && (
              <div
                style={{
                  display: 'flex',
                  fontSize: 30,
                  color: palette.accentBrightHex,
                  fontWeight: 700,
                }}
              >
                {iconicHeading}
              </div>
            )}
            <div style={{ display: 'flex', fontSize: 28, color: palette.fgHex, opacity: 0.94 }}>
              {discoveryLine}
            </div>
            {provenanceBits.length > 0 && (
              <div style={{ display: 'flex', fontSize: 22, color: mutedColor }}>
                {provenanceBits.join(' · ')}
              </div>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              borderTop: dividerBorder,
              paddingTop: 24,
              fontSize: 26,
            }}
          >
            <div style={{ display: 'flex', gap: 36 }}>
              {saleText && (
                <div style={{ display: 'flex', color: '#4ADE80', fontWeight: 700 }}>{saleText}</div>
              )}
              {gradeText && (
                <div style={{ display: 'flex', color: '#60A5FA', fontWeight: 700 }}>{gradeText}</div>
              )}
            </div>
            <div style={{ display: 'flex', color: palette.accentHex, fontWeight: 700 }}>
              {foundFooterText}
            </div>
          </div>
        </div>
      ),
      {
        width: 1200,
        height: 630,
        headers: {
          'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
        },
      }
    );
  }

  const latestPull = stats.recentDiscoveries[0];
  const headline = (view === 'stats' ? 'Market & Pull Statistics' : setLabel).toUpperCase();
  const foundProgressText = `${stats.foundCount} / ${stats.totalCards} Found`;
  const foundPercentText = `${stats.foundPercentage.toFixed(1)}%`;
  const medianSaleText =
    stats.medianPrice > 0 ? `$${Math.round(stats.medianPrice).toLocaleString()}` : 'N/A';
  const remainingText = `${stats.remainingCount} Cards`;
  const gradedPopText = `${stats.gradingStats.totalGraded} Graded`;
  const latestFindText = latestPull
    ? `#${latestPull.id.toString().padStart(overviewPadWidth, '0')}`
    : '—';

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '56px 64px',
          background: `linear-gradient(135deg, ${palette.recessedHex} 0%, ${palette.surfaceHex} 55%, ${palette.bgHex} 100%)`,
          color: palette.fgHex,
          fontFamily: 'Georgia, serif',
          border: `8px solid ${palette.accentHex}`,
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div
            style={{
              display: 'flex',
              fontSize: 22,
              color: palette.accentHex,
              letterSpacing: 2.5,
              fontWeight: 700,
            }}
          >
            {headline}
          </div>
          <div
            style={{
              display: 'flex',
              fontSize: 60,
              fontWeight: 700,
              color: palette.fgHex,
              lineHeight: 1.06,
            }}
          >
            {trackerName}
          </div>
        </div>

        {/* Live Progress Bar */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 34,
              fontWeight: 700,
            }}
          >
            <div style={{ display: 'flex', color: palette.accentHex }}>{foundProgressText}</div>
            <div style={{ display: 'flex', color: palette.accentBrightHex }}>{foundPercentText}</div>
          </div>
          <div
            style={{
              width: '100%',
              height: 28,
              background: hexAlpha(palette.fgHex, 0.14, 'rgba(255, 248, 240, 0.14)'),
              borderRadius: 14,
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

        {/* KPI Strip */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            borderTop: dividerBorder,
            paddingTop: 26,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: 19, color: mutedColor }}>MEDIAN SALE</div>
            <div style={{ display: 'flex', fontSize: 36, fontWeight: 700, color: '#4ADE80' }}>
              {medianSaleText}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: 19, color: mutedColor }}>
              REMAINING UNPULLED
            </div>
            <div
              style={{ display: 'flex', fontSize: 36, fontWeight: 700, color: palette.accentHex }}
            >
              {remainingText}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: 19, color: mutedColor }}>GRADED POP</div>
            <div style={{ display: 'flex', fontSize: 36, fontWeight: 700, color: '#60A5FA' }}>
              {gradedPopText}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: 19, color: mutedColor }}>LATEST FIND</div>
            <div style={{ display: 'flex', fontSize: 36, fontWeight: 700, color: palette.fgHex }}>
              {latestFindText}
            </div>
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
      },
    }
  );
}
