import { NextRequest, NextResponse } from 'next/server';
import { cardsToCsv, priceEventsToCsv } from '@/lib/csv';
import { GOLDEN_CHOCOBO_ICONIC_NUMBERS, normalizeIconicMap } from '@/lib/iconic-numbers';
import { getHydratedTracker } from '@/lib/multi-tracker';
import { getSiteUrl } from '@/lib/site-config';
import { DEFAULT_TRACKER_SLUG, getCards } from '@/lib/tracker-store';
import type { ResolvedCard } from '@/lib/types';

export async function GET(request: NextRequest) {
  try {
    const format = (request.nextUrl.searchParams.get('format') || 'csv').toLowerCase();
    const trackerParam = request.nextUrl.searchParams.get('tracker')?.trim().toLowerCase();

    let cards: ResolvedCard[];
    let iconicMap: Record<number, string> = GOLDEN_CHOCOBO_ICONIC_NUMBERS;
    let trackerSlug = DEFAULT_TRACKER_SLUG;
    let trackerName = 'Golden Chocobo Tracker';
    let padWidth = 2;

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
    } else {
      cards = await getCards();
      padWidth = Math.max(2, (cards.length || 77).toString().length);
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
