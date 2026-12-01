import { NextRequest, NextResponse } from 'next/server';
import { cardsToCsv, priceEventsToCsv } from '@/lib/csv';
import { GOLDEN_CHOCOBO_ICONIC_NUMBERS, normalizeIconicMap } from '@/lib/iconic-numbers';
import { getHydratedTracker } from '@/lib/multi-tracker';
import { getSiteUrl } from '@/lib/site-config';
import { DEFAULT_SERIES_SLUG, DEFAULT_TRACKER_SLUG, getCards } from '@/lib/tracker-store';
import type { RegistryCensusSnapshot, ResolvedCard } from '@/lib/types';

interface ExportSeriesMetadata {
  slug: string;
  name: string;
  serialMin: number;
  serialMax: number;
  totalCount: number;
  foundCount: number;
  registryCensus: RegistryCensusSnapshot | null;
}

export async function GET(request: NextRequest) {
  try {
    const format = (request.nextUrl.searchParams.get('format') || 'csv').toLowerCase();
    const trackerParam = request.nextUrl.searchParams.get('tracker')?.trim().toLowerCase();

    let cards: ResolvedCard[];
    let iconicMap: Record<number, string> = GOLDEN_CHOCOBO_ICONIC_NUMBERS;
    let trackerSlug = DEFAULT_TRACKER_SLUG;
    let trackerName = 'Golden Chocobo Tracker';
    let padWidth = 2;
    let seriesMetadata: ExportSeriesMetadata[] = [];

    if (trackerParam && trackerParam !== DEFAULT_TRACKER_SLUG) {
      const tracker = await getHydratedTracker(trackerParam);
      if (!tracker || !tracker.isPublished) {
        return NextResponse.json({ error: 'Tracker not found' }, { status: 404 });
      }
      cards = tracker.series.flatMap((s) => s.cards);
      iconicMap = normalizeIconicMap(tracker.seoConfig.iconicNumbers, {});
      trackerSlug = tracker.slug;
      trackerName = tracker.name;
      const maxSerial = tracker.series.reduce((max, s) => Math.max(max, s.serialMax), 77);
      padWidth = Math.max(2, maxSerial.toString().length);
      seriesMetadata = tracker.series.map((s) => ({
        slug: s.slug,
        name: s.name,
        serialMin: s.serialMin,
        serialMax: s.serialMax,
        totalCount: s.totalCount,
        foundCount: s.foundCount,
        registryCensus: s.registryCensus ?? null,
      }));
    } else {
      const defaultTracker = await getHydratedTracker(DEFAULT_TRACKER_SLUG);
      if (defaultTracker && defaultTracker.series.length > 0) {
        cards = defaultTracker.series.flatMap((s) => s.cards);
        iconicMap = normalizeIconicMap(
          defaultTracker.seoConfig.iconicNumbers,
          GOLDEN_CHOCOBO_ICONIC_NUMBERS
        );
        trackerName = defaultTracker.name;
        const maxSerial = defaultTracker.series.reduce((max, s) => Math.max(max, s.serialMax), 77);
        padWidth = Math.max(2, maxSerial.toString().length);
        seriesMetadata = defaultTracker.series.map((s) => ({
          slug: s.slug,
          name: s.name,
          serialMin: s.serialMin,
          serialMax: s.serialMax,
          totalCount: s.totalCount,
          foundCount: s.foundCount,
          registryCensus: s.registryCensus ?? null,
        }));
      } else {
        cards = await getCards();
        padWidth = Math.max(2, (cards.length || 77).toString().length);
        seriesMetadata = [
          {
            slug: DEFAULT_SERIES_SLUG,
            name: 'Golden Chocobo',
            serialMin: 1,
            serialMax: cards.length || 77,
            totalCount: cards.length,
            foundCount: cards.filter((c) => c.found).length,
            registryCensus: null,
          },
        ];
      }
    }

    const safeFileSlug = trackerSlug.replace(/[^a-z0-9-]/g, '');
    const dateStamp = new Date().toISOString().slice(0, 10);

    if (format === 'json') {
      const sourceUrl =
        trackerSlug === DEFAULT_TRACKER_SLUG
          ? getSiteUrl()
          : `${getSiteUrl()}/t/${trackerSlug}`;

      return NextResponse.json(
        {
          source: sourceUrl,
          tracker: trackerSlug,
          trackerName,
          exportedAt: new Date().toISOString(),
          totalCards: cards.length,
          foundCount: cards.filter((c) => c.found).length,
          series: seriesMetadata,
          cards: cards.map((card) => ({
            id: card.id,
            seriesSlug: card.seriesSlug ?? null,
            name: card.name,
            found: card.found,
            foundBy: card.foundBy ?? null,
            dateFound: card.dateFound ?? null,
            pullChannel: card.pullChannel ?? null,
            region: card.region ?? null,
            verificationTier: card.verificationTier ?? null,
            discoveryKind: card.discoveryKind ?? null,
            sourceUrl: card.sourceUrl ?? null,
            marketplaceUrl: card.marketplaceUrl ?? null,
            price: card.price ?? null,
            priceDate: card.priceDate ?? null,
            priceHistory: card.priceHistory,
            grading: card.grading ?? null,
            notes: card.notes ?? null,
          })),
        },
        {
          headers: {
            'Content-Disposition': `attachment; filename="${trackerSlug}-export.json"`,
            'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
          },
        }
      );
    }

    if (format === 'events-csv') {
      const csv = priceEventsToCsv(cards, padWidth);
      return new NextResponse(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${safeFileSlug}-sales-${dateStamp}.csv"`,
          'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
        },
      });
    }

    const csv = cardsToCsv(cards, iconicMap);

    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${safeFileSlug}-${dateStamp}.csv"`,
        'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
      },
    });
  } catch (error) {
    console.error('Error exporting cards:', error);
    return NextResponse.json({ error: 'Export failed' }, { status: 500 });
  }
}
