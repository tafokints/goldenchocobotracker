import { eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/auth';
import {
  auditLogs,
  getDb,
  hasDatabaseEnv,
  series,
  submissions,
  trackers,
  type SubmissionPayload,
} from '@/db';
import { notifyDiscordPublicMilestone } from '@/lib/discord';
import { formatGradingDisplay } from '@/lib/grading';
import { deleteQuarantinedImage, promoteQuarantinedImage } from '@/lib/r2';
import { getSiteUrl } from '@/lib/site-config';
import { reviewSubmissionSchema } from '@/lib/submission-validation';
import {
  applyCardPatch,
  DEFAULT_TRACKER_SLUG,
  readSeriesCardsFromPostgres,
  type UpsertSerialPatch,
} from '@/lib/tracker-store';

export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest, context: RouteContext) {
  const adminCheck = await requireAdmin();
  if (!adminCheck.ok) {
    return adminCheck.response;
  }

  if (!hasDatabaseEnv()) {
    return NextResponse.json({ error: 'Database is not configured.' }, { status: 503 });
  }

  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: 'Invalid submission ID.' }, { status: 400 });
  }
  const body = await request.json().catch(() => null);
  const parsed = reviewSubmissionSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid review payload', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const db = getDb();
  const [row] = await db
    .select({
      submission: submissions,
      trackerSlug: trackers.slug,
      trackerName: trackers.name,
      trackerThemeConfig: trackers.themeConfig,
      seriesRow: series,
    })
    .from(submissions)
    .innerJoin(trackers, eq(submissions.trackerId, trackers.id))
    .innerJoin(series, eq(submissions.seriesId, series.id))
    .where(eq(submissions.id, id))
    .limit(1);

  if (!row) {
    return NextResponse.json({ error: 'Submission not found' }, { status: 404 });
  }

  if (row.submission.status !== 'pending') {
    return NextResponse.json(
      { error: `Submission has already been ${row.submission.status}.` },
      { status: 409 }
    );
  }

  const actorId = adminCheck.session.user.githubId || adminCheck.session.user.githubLogin || 'admin';
  const actorLogin = adminCheck.session.user.githubLogin || adminCheck.session.user.name || 'admin';

  if (parsed.data.decision === 'reject') {
    if (row.submission.proofImageKey) {
      await deleteQuarantinedImage(row.submission.proofImageKey);
    }

    const [updated] = await db
      .update(submissions)
      .set({
        status: 'rejected',
        reviewedBy: actorLogin,
        reviewNote: parsed.data.reviewNote ?? null,
        reviewedAt: new Date(),
      })
      .where(eq(submissions.id, id))
      .returning();

    await db.insert(auditLogs).values({
      actorId,
      actorLogin,
      action: 'submission.reject',
      entityType: 'submission',
      entityId: id,
      beforeJson: row.submission,
      afterJson: updated,
    });

    return NextResponse.json({ success: true, submission: updated });
  }

  // Approve decision: merge submitted payload + any admin edits, honoring explicit `null` clears
  const overrides = parsed.data.overrides || {};
  const explicitClears = new Set<string>();
  const merged: SubmissionPayload = { ...row.submission.payloadJson };

  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) continue;
    if (value === null) {
      explicitClears.add(key);
      if (key === 'gradeAtSale') {
        merged.gradeAtSale = null;
      } else {
        delete (merged as Record<string, unknown>)[key];
      }
    } else {
      (merged as Record<string, unknown>)[key] = value;
    }
  }

  const padWidth = Math.max(2, row.seriesRow.serialMax.toString().length);

  let promotedImageUrl: string | undefined;
  if (row.submission.proofImageKey) {
    promotedImageUrl = await promoteQuarantinedImage(
      row.submission.proofImageKey,
      row.trackerSlug,
      row.submission.serialNumber,
      row.seriesRow.slug,
      padWidth
    );
  }

  const hasApprovedCert = Boolean(!explicitClears.has('certNumber') && merged.certNumber?.trim());
  const hasApprovedPhoto = Boolean(promotedImageUrl);
  const resolvedVerificationTier = explicitClears.has('verificationTier')
    ? null
    : merged.verificationTier !== undefined
      ? merged.verificationTier
      : hasApprovedCert
        ? 'slab_cert_verified'
        : hasApprovedPhoto
          ? 'photo_stamp_verified'
          : undefined;

  const patch: UpsertSerialPatch = {
    found: row.submission.submissionType === 'new_find' ? true : undefined,
    foundBy: merged.foundBy,
    dateFound: merged.dateFound,
    discoveryKind: explicitClears.has('discoveryKind') ? null : merged.discoveryKind,
    pullChannel: merged.pullChannel,
    region: merged.region,
    sourceUrl: merged.sourceUrl,
    marketplaceUrl: merged.marketplaceUrl,
    marketplaceLabel: merged.marketplaceLabel,
    imageUrl: promotedImageUrl,
    verificationTier: resolvedVerificationTier,
    notes: merged.notes,
  };

  if (merged.price !== undefined) {
    const saleDate =
      merged.saleDate || merged.dateFound || new Date().toISOString().split('T')[0];

    const resolvedGradeAtSale =
      merged.gradeAtSale !== undefined
        ? merged.gradeAtSale
        : merged.gradingService && merged.grade !== undefined
          ? {
              service: merged.gradingService,
              grade: merged.grade,
              gradeLabel: merged.gradeLabel || undefined,
            }
          : undefined;

    patch.addPriceHistoryEntry = {
      price: merged.price,
      date: saleDate,
      platform: merged.platform,
      gradeAtSale: resolvedGradeAtSale,
      soldBy: merged.soldBy,
      soldTo: merged.soldTo,
      sourceUrl: merged.marketplaceUrl || row.submission.proofUrl || undefined,
    };
  }

  if (merged.gradingService && merged.grade !== undefined) {
    patch.grading = {
      service: merged.gradingService,
      grade: merged.grade,
      gradeLabel: explicitClears.has('gradeLabel') ? null : merged.gradeLabel,
      certNumber: explicitClears.has('certNumber') ? null : merged.certNumber,
      dateGraded: explicitClears.has('dateGraded') ? null : merged.dateGraded,
      subgrades: explicitClears.has('subgrades') ? null : merged.subgrades,
    };
  }

  const updatedCard = await applyCardPatch(
    row.submission.serialNumber,
    patch,
    { id: actorId, login: actorLogin },
    {
      trackerSlug: row.trackerSlug,
      seriesId: row.submission.seriesId,
      action: 'submission.approve',
    }
  );

  const [updatedSubmission] = await db
    .update(submissions)
    .set({
      status: 'approved',
      reviewedBy: actorLogin,
      reviewNote: parsed.data.reviewNote ?? null,
      reviewedAt: new Date(),
    })
    .where(eq(submissions.id, id))
    .returning();

  await db.insert(auditLogs).values({
    actorId,
    actorLogin,
    action: 'submission.approve',
    entityType: 'submission',
    entityId: id,
    beforeJson: row.submission,
    afterJson: updatedSubmission,
  });

  if (process.env.DISCORD_PUBLIC_ANNOUNCEMENTS_WEBHOOK_URL) {
    const seriesCards = await readSeriesCardsFromPostgres(row.seriesRow);
    const serialMax = row.seriesRow.serialMax;
    const totalCards =
      seriesCards.length || Math.max(1, row.seriesRow.serialMax - row.seriesRow.serialMin + 1);
    const foundCount = seriesCards.filter((c) => c.found).length;
    const padded = row.submission.serialNumber.toString().padStart(padWidth, '0');
    const siteUrl = getSiteUrl();
    const cardUrl =
      row.trackerSlug === DEFAULT_TRACKER_SLUG
        ? `${siteUrl}/card/${padded}`
        : `${siteUrl}/t/${row.trackerSlug}/card/${padded}`;

    const formattedGrade =
      merged.gradingService && merged.grade !== undefined
        ? formatGradingDisplay({
            service: merged.gradingService,
            grade: merged.grade,
            gradeLabel: merged.gradeLabel,
          })
        : undefined;

    await notifyDiscordPublicMilestone({
      trackerSlug: row.trackerSlug,
      trackerName: row.trackerName,
      serialNumber: row.submission.serialNumber,
      serialMax,
      totalCards,
      padWidth,
      foundCount,
      cardUrl,
      submissionType: row.submission.submissionType,
      discoveryKind: explicitClears.has('discoveryKind') ? undefined : merged.discoveryKind,
      accentHex: row.trackerThemeConfig?.accentHex,
      foundBy: merged.foundBy,
      price: merged.price,
      gradeLabel: formattedGrade,
    });
  }

  return NextResponse.json({
    success: true,
    submission: updatedSubmission,
    card: updatedCard,
  });
}
