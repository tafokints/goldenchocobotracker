import { NextRequest, NextResponse } from 'next/server';
import { buildRecentActivity } from '@/lib/activity';
import { normalizeIconicMap } from '@/lib/iconic-numbers';
import { getHydratedTracker } from '@/lib/multi-tracker';
import { buildRssXml } from '@/lib/rss';
import { getSiteUrl } from '@/lib/site-config';
import { DEFAULT_TRACKER_SLUG, getCards } from '@/lib/tracker-store';

export async function GET(request: NextRequest) {
  try {
    const trackerParam = request.nextUrl.searchParams.get('tracker')?.trim().toLowerCase();
    const siteUrl = getSiteUrl();

    if (trackerParam && trackerParam !== DEFAULT_TRACKER_SLUG) {
      const tracker = await getHydratedTracker(trackerParam);
      if (!tracker || !tracker.isPublished) {
        return new NextResponse('Tracker not found', { status: 404 });
      }

      const allCards = tracker.series.flatMap((s) => s.cards);
      const maxSerial = tracker.series.reduce((max, s) => Math.max(max, s.serialMax), 77);
      const padWidth = Math.max(2, maxSerial.toString().length);
      const iconicMap = normalizeIconicMap(tracker.seoConfig.iconicNumbers, {});
      const events = buildRecentActivity(allCards, { limit: 25, iconicMap, padWidth });

      const xml = buildRssXml({
        siteUrl,
        channelLink: `${siteUrl}/t/${tracker.slug}`,
        feedUrl: `${siteUrl}/feed.xml?tracker=${encodeURIComponent(tracker.slug)}`,
        cardPathPrefix: `/t/${tracker.slug}/card`,
        includeSeriesQuery: tracker.series.length > 1,
        guidPrefix: tracker.slug,
        title: `${tracker.name} — Live Pulls, Sales & Grades`,
        description: `Verified discoveries, sightings, realized sales, and grading milestones for ${tracker.name} (${tracker.setName}).`,
        events,
      });

      return new NextResponse(xml, {
        status: 200,
        headers: {
          'Content-Type': 'application/rss+xml; charset=utf-8',
          'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
        },
      });
    }

    const cards = await getCards();
    const events = buildRecentActivity(cards, { limit: 25 });
    const xml = buildRssXml({
      siteUrl,
      title: 'Golden Chocobo Tracker — Live Pulls, Sales & Grades',
      description:
        'Verified discoveries, reported sales, and grading milestones for all 77 serialized Golden Chocobo cards from MTG × Final Fantasy.',
      events,
    });

    return new NextResponse(xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/rss+xml; charset=utf-8',
        'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
      },
    });
  } catch (error) {
    console.error('Error generating RSS feed:', error);
    return new NextResponse('Error generating feed', { status: 500 });
  }
}
