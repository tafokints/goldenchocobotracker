import { and, eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb, hasDatabaseEnv, submissions } from '@/db';
import { getHydratedTracker } from '@/lib/multi-tracker';
import { DEFAULT_TRACKER_SLUG, getCards } from '@/lib/tracker-store';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const querySchema = z.object({
  tracker: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9-]+$/)
    .default(DEFAULT_TRACKER_SLUG),
  series: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9-]+$/)
    .optional(),
  serial: z.coerce.number().int().min(1).max(100_000),
});

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const rawTracker = searchParams.get('tracker')?.trim() || DEFAULT_TRACKER_SLUG;
  const rawSeries = searchParams.get('series')?.trim() || undefined;
  const rawSerial = searchParams.get('serial');

  const parsed = querySchema.safeParse({
    tracker: rawTracker,
    series: rawSeries,
    serial: rawSerial,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid tracker, series, or serial query parameter.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { tracker: trackerSlug, series: seriesSlug, serial } = parsed.data;

  const hydrated = await getHydratedTracker(trackerSlug);

  if (!hydrated || !hydrated.isPublished || hydrated.series.length === 0) {
    if (trackerSlug === DEFAULT_TRACKER_SLUG) {
      const fallbackCards = await getCards();
      const card = fallbackCards.find((c) => c.id === serial);
      if (!card) {
        return NextResponse.json(
          { error: 'Serial number out of range.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      const padWidth = Math.max(2, (fallbackCards.length || 77).toString().length);
      return NextResponse.json(
        {
          found: card.found,
          name: card.name,
          paddedId: serial.toString().padStart(padWidth, '0'),
          foundBy: card.foundBy ?? null,
          dateFound: card.dateFound ?? null,
          discoveryKind: card.discoveryKind ?? null,
          price: card.price ?? null,
          priceDate: card.priceDate ?? null,
          grading: card.grading
            ? {
                service: card.grading.service,
                grade: card.grading.grade,
                gradeLabel: card.grading.gradeLabel ?? null,
                certNumber: card.grading.certNumber ?? null,
                dateGraded: card.grading.dateGraded ?? null,
                subgrades: card.grading.subgrades ?? null,
              }
            : null,
          subgrades: card.grading?.subgrades ?? null,
          hasPhoto: Boolean(card.resolvedImage || card.image),
          hasPendingSubmission: false,
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { error: 'Tracker not found.' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const targetSeries = seriesSlug
    ? hydrated.series.find((s) => s.slug === seriesSlug)
    : hydrated.series[0];

  if (!targetSeries) {
    return NextResponse.json(
      { error: 'Series not found.' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  if (serial < targetSeries.serialMin || serial > targetSeries.serialMax) {
    return NextResponse.json(
      {
        error: `Serial number must be between ${targetSeries.serialMin} and ${targetSeries.serialMax}.`,
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const card = targetSeries.cards.find((c) => c.id === serial);
  const padWidth = Math.max(2, targetSeries.serialMax.toString().length);
  const paddedId = serial.toString().padStart(padWidth, '0');

  let hasPendingSubmission = false;
  if (hasDatabaseEnv() && UUID_RE.test(hydrated.id) && UUID_RE.test(targetSeries.id)) {
    try {
      const db = getDb();
      const [pending] = await db
        .select({ id: submissions.id })
        .from(submissions)
        .where(
          and(
            eq(submissions.trackerId, hydrated.id),
            eq(submissions.seriesId, targetSeries.id),
            eq(submissions.serialNumber, serial),
            eq(submissions.status, 'pending')
          )
        )
        .limit(1);
      hasPendingSubmission = Boolean(pending);
    } catch {
      hasPendingSubmission = false;
    }
  }

  return NextResponse.json(
    {
      found: card?.found ?? false,
      name: card?.name ?? `${targetSeries.name} #${paddedId}`,
      paddedId,
      foundBy: card?.foundBy ?? null,
      dateFound: card?.dateFound ?? null,
      discoveryKind: card?.discoveryKind ?? null,
      price: card?.price ?? null,
      priceDate: card?.priceDate ?? null,
      grading: card?.grading
        ? {
            service: card.grading.service,
            grade: card.grading.grade,
            gradeLabel: card.grading.gradeLabel ?? null,
            certNumber: card.grading.certNumber ?? null,
            dateGraded: card.grading.dateGraded ?? null,
            subgrades: card.grading.subgrades ?? null,
          }
        : null,
      subgrades: card?.grading?.subgrades ?? null,
      hasPhoto: Boolean(card?.resolvedImage || card?.image),
      hasPendingSubmission,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
