import { and, eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { consignmentInquiries, getDb, hasDatabaseEnv, trackers } from '@/db';
import { notifyDiscordConsignmentInquiry } from '@/lib/discord';
import { checkConsignmentRateLimit, extractClientIp, hashClientIp } from '@/lib/rate-limit';
import { consignmentInquirySchema } from '@/lib/routing';
import { isTurnstileConfigured, verifyTurnstileToken } from '@/lib/turnstile';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  if (!hasDatabaseEnv()) {
    return NextResponse.json(
      { error: 'Concierge inquiries are temporarily unavailable.' },
      { status: 503 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = consignmentInquirySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'Please check the highlighted fields and try again.',
        details: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const data = parsed.data;

  // Honeypot anti-bot trap: return 202 quietly without persisting
  if (data.website && data.website.trim().length > 0) {
    return NextResponse.json({ success: true, id: 'accepted' }, { status: 202 });
  }

  const clientIp = extractClientIp(request.headers);
  const ipHash = hashClientIp(clientIp);

  // Enforce Turnstile whenever configured on the server
  if (isTurnstileConfigured()) {
    const captcha = await verifyTurnstileToken(data.turnstileToken, clientIp);
    if (!captcha.ok) {
      return NextResponse.json({ error: captcha.error || 'Verification failed.' }, { status: 400 });
    }
  }

  try {
    const rateLimit = await checkConsignmentRateLimit(ipHash);
    if (!rateLimit.allowed) {
      const retryAfterSec = Math.max(1, Math.ceil((rateLimit.resetAt - Date.now()) / 1000));
      return NextResponse.json(
        { error: rateLimit.reason || 'Too many requests. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(retryAfterSec) } }
      );
    }
  } catch (err) {
    console.warn('Consignment rate-limit check failed, continuing safely:', err);
  }

  const db = getDb();
  let resolvedTrackerId: string | null = null;
  let resolvedTrackerSlug = data.trackerSlug;
  let resolvedTrackerName = '';

  if (data.trackerSlug === 'boxes') {
    resolvedTrackerName = 'MTG Sealed Boxes & Cases';
  } else if (data.trackerSlug === 'partners') {
    resolvedTrackerName = 'Sponsorship & Brand Partnerships';
  } else {
    const [tracker] = await db
      .select({ id: trackers.id, name: trackers.name, slug: trackers.slug })
      .from(trackers)
      .where(and(eq(trackers.slug, data.trackerSlug), eq(trackers.isPublished, true)))
      .limit(1);

    if (!tracker) {
      return NextResponse.json({ error: 'Selected tracker was not found.' }, { status: 404 });
    }
    resolvedTrackerId = tracker.id;
    resolvedTrackerSlug = tracker.slug;
    resolvedTrackerName = tracker.name;
  }

  const [created] = await db
    .insert(consignmentInquiries)
    .values({
      trackerId: resolvedTrackerId,
      trackerSlug: resolvedTrackerSlug,
      seriesSlug: data.seriesSlug?.trim() || null,
      serialNumber: data.serialNumber ?? null,
      inquiryType: data.inquiryType,
      cardCondition: data.cardCondition,
      estimatedValueBand: data.estimatedValueBand?.trim() || null,
      contactEmail: data.contactEmail,
      contactHandle: data.contactHandle?.trim() || null,
      notes: data.notes?.trim() || null,
      status: 'new',
      submitterIpHash: ipHash,
    })
    .returning();

  // Fire-and-forget private admin webhook notification (never exposes email publicly)
  await notifyDiscordConsignmentInquiry({
    inquiryId: created.id,
    trackerName: resolvedTrackerName,
    trackerSlug: resolvedTrackerSlug,
    serialNumber: created.serialNumber,
    inquiryType: created.inquiryType,
    cardCondition: created.cardCondition,
    estimatedValueBand: created.estimatedValueBand,
    contactHandle: created.contactHandle,
    notes: created.notes,
  });

  return NextResponse.json(
    {
      success: true,
      id: created.id,
      message:
        'Inquiry received. We will review your request privately and follow up by email with vetted options.',
    },
    { status: 201 }
  );
}
