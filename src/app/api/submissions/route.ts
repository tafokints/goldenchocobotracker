import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { getDb, hasDatabaseEnv, submissions, type SubmissionPayload } from '@/db';
import { isMarketplaceUrl } from '@/lib/affiliate';
import { notifyDiscordNewSubmission } from '@/lib/discord';
import { hasR2Env, MAX_UPLOAD_BYTES, uploadQuarantinedImage } from '@/lib/r2';
import { checkSubmissionRateLimit, extractClientIp, hashClientIp } from '@/lib/rate-limit';
import {
  isBotSubmission,
  MAX_SUBMISSION_UPLOAD_BYTES,
  publicSubmissionSchema,
} from '@/lib/submission-validation';
import { DEFAULT_TRACKER_SLUG, getTrackerContextBySlug } from '@/lib/tracker-store';
import { verifyTurnstileToken } from '@/lib/turnstile';

export const dynamic = 'force-dynamic';

const SERVER_UPLOAD_LIMIT = Math.min(MAX_UPLOAD_BYTES, MAX_SUBMISSION_UPLOAD_BYTES);

function deriveMarketplaceLabel(url: string, fallbackPlatform?: string): string {
  const lower = url.toLowerCase();
  if (lower.includes('ebay.com') || lower.includes('ebay.us')) return 'eBay';
  if (lower.includes('tcgplayer.com')) return 'TCGplayer';
  if (lower.includes('amazon.') || lower.includes('amzn.to')) return 'Amazon';
  if (fallbackPlatform?.trim()) return fallbackPlatform.trim();
  return 'Marketplace';
}

async function parseIncomingRequest(request: NextRequest): Promise<{
  fields: Record<string, unknown>;
  photoFile: File | null;
}> {
  const contentType = request.headers.get('content-type') || '';

  if (contentType.includes('multipart/form-data')) {
    const formData = await request.formData();
    const fields: Record<string, unknown> = {};
    let photoFile: File | null = null;

    for (const [key, value] of formData.entries()) {
      if (key === 'photo' && value instanceof File && value.size > 0) {
        photoFile = value;
      } else if (typeof value === 'string') {
        fields[key] = value;
      }
    }

    // Support flat FormData subgrade inputs alongside JSON-encoded `subgrades`
    if (fields.subgrades === undefined) {
      const subgrades: Record<string, unknown> = {};
      if (fields.subgradeCentering) subgrades.centering = fields.subgradeCentering;
      if (fields.subgradeCorners) subgrades.corners = fields.subgradeCorners;
      if (fields.subgradeEdges) subgrades.edges = fields.subgradeEdges;
      if (fields.subgradeSurface) subgrades.surface = fields.subgradeSurface;
      if (Object.keys(subgrades).length > 0) {
        fields.subgrades = subgrades;
      }
    }

    fields.hasPhotoUpload = Boolean(photoFile);
    return { fields, photoFile };
  }

  const json = (await request.json()) as Record<string, unknown>;
  return { fields: { ...json, hasPhotoUpload: false }, photoFile: null };
}

export async function POST(request: NextRequest) {
  if (!hasDatabaseEnv()) {
    return NextResponse.json(
      { error: 'Community submissions are being configured and will open shortly.' },
      { status: 503 }
    );
  }

  let parsedBody: { fields: Record<string, unknown>; photoFile: File | null };
  try {
    parsedBody = await parseIncomingRequest(request);
  } catch {
    return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
  }

  const { fields, photoFile } = parsedBody;

  // 1. Lightweight anti-bot checks BEFORE touching rate-limit quota
  const botCheck = isBotSubmission({
    honeypot: typeof fields.honeypot === 'string' ? fields.honeypot : undefined,
    formStartedAt:
      fields.formStartedAt !== undefined && fields.formStartedAt !== ''
        ? Number(fields.formStartedAt)
        : undefined,
  });

  if (botCheck.blocked) {
    return NextResponse.json(
      { error: 'Submission rejected by automated spam check. Please wait a moment and try again.' },
      { status: 400 }
    );
  }

  // 2. Enforce strict < 4.2 MB photo ceiling BEFORE rate limiting
  if (photoFile && photoFile.size > SERVER_UPLOAD_LIMIT) {
    return NextResponse.json(
      {
        error:
          'Photo exceeds maximum allowed size of 4.2 MB. Please compress or resize the image and try again.',
      },
      { status: 413 }
    );
  }

  // 3. Validate full payload schema BEFORE burning a collector's hourly rate-limit quota
  const validated = publicSubmissionSchema.safeParse(fields);
  if (!validated.success) {
    return NextResponse.json(
      {
        error: 'Please check the highlighted fields and try again.',
        details: validated.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const data = validated.data;
  const trackerSlug = data.trackerSlug || DEFAULT_TRACKER_SLUG;
  const ctx = await getTrackerContextBySlug(trackerSlug);

  if (!ctx || ctx.seriesList.length === 0) {
    return NextResponse.json({ error: 'Tracker not found.' }, { status: 404 });
  }

  const targetSeries = data.seriesSlug
    ? ctx.seriesList.find((s) => s.slug === data.seriesSlug)
    : ctx.seriesList[0];

  if (!targetSeries) {
    return NextResponse.json({ error: 'Series not found for this tracker.' }, { status: 404 });
  }

  if (data.serialNumber < targetSeries.serialMin || data.serialNumber > targetSeries.serialMax) {
    return NextResponse.json(
      {
        error: `Serial number must be between ${targetSeries.serialMin} and ${targetSeries.serialMax}.`,
      },
      { status: 400 }
    );
  }

  const db = getDb();

  // 4. Deduplicate pending submissions BEFORE rate limiting so 409 checks don't waste quota
  const [duplicate] = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(
      and(
        eq(submissions.seriesId, targetSeries.id),
        eq(submissions.serialNumber, data.serialNumber),
        eq(submissions.submissionType, data.submissionType),
        eq(submissions.status, 'pending')
      )
    )
    .limit(1);

  if (duplicate) {
    return NextResponse.json(
      {
        error:
          'A similar update for this card is already in the moderation queue. Thank you for checking!',
      },
      { status: 409 }
    );
  }

  if (photoFile && !hasR2Env()) {
    return NextResponse.json(
      {
        error:
          'Photo uploads are not enabled yet on this server. Please submit a proof link instead.',
      },
      { status: 503 }
    );
  }

  // 5. Turnstile verification & rate limiting strictly gate R2 upload and DB insert
  const clientIp = extractClientIp(request.headers);
  const ipHash = hashClientIp(clientIp);

  const turnstileResult = await verifyTurnstileToken(
    typeof fields.turnstileToken === 'string' ? fields.turnstileToken : undefined,
    clientIp
  );

  if (!turnstileResult.ok) {
    return NextResponse.json(
      { error: turnstileResult.error || 'Bot verification failed.' },
      { status: 400 }
    );
  }

  const rateLimit = await checkSubmissionRateLimit(ipHash);
  if (!rateLimit.allowed) {
    const retryAfterSec = Math.max(1, Math.ceil((rateLimit.resetAt - Date.now()) / 1000));
    return NextResponse.json(
      { error: rateLimit.reason || 'Too many submissions. Please try again later.' },
      {
        status: 429,
        headers: { 'Retry-After': String(retryAfterSec) },
      }
    );
  }

  const submissionId = crypto.randomUUID();
  let proofImageKey: string | null = null;

  if (photoFile) {
    try {
      const arrayBuf = await photoFile.arrayBuffer();
      proofImageKey = await uploadQuarantinedImage(Buffer.from(arrayBuf), submissionId);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid photo upload.';
      return NextResponse.json({ error: message }, { status: 400 });
    }
  }

  // 6. Smart URL Classification: route marketplace URLs into `marketplaceUrl` + `marketplaceLabel`
  let resolvedSourceUrl = data.sourceUrl;
  let resolvedMarketplaceUrl = data.marketplaceUrl;
  let resolvedMarketplaceLabel = data.marketplaceLabel;

  if (resolvedSourceUrl && isMarketplaceUrl(resolvedSourceUrl)) {
    if (!resolvedMarketplaceUrl) {
      resolvedMarketplaceUrl = resolvedSourceUrl;
    }
    resolvedSourceUrl = undefined;
  }

  if (data.proofUrl) {
    if (isMarketplaceUrl(data.proofUrl)) {
      if (!resolvedMarketplaceUrl) {
        resolvedMarketplaceUrl = data.proofUrl;
      }
    } else if (
      !resolvedSourceUrl &&
      (data.submissionType === 'new_find' || data.submissionType === 'correction')
    ) {
      resolvedSourceUrl = data.proofUrl;
    }
  }

  if (resolvedMarketplaceUrl && !resolvedMarketplaceLabel) {
    resolvedMarketplaceLabel = deriveMarketplaceLabel(resolvedMarketplaceUrl, data.platform);
  }

  const resolvedPlatform =
    data.platform ??
    (data.price !== undefined &&
    resolvedMarketplaceLabel &&
    resolvedMarketplaceLabel !== 'Marketplace'
      ? resolvedMarketplaceLabel
      : undefined);

  const storedProofUrl = data.proofUrl ?? data.sourceUrl ?? data.marketplaceUrl ?? null;

  const payloadJson: SubmissionPayload = {
    foundBy: data.foundBy,
    dateFound: data.dateFound,
    discoveryKind: data.discoveryKind,
    pullChannel: data.pullChannel,
    region: data.region,
    sourceUrl: resolvedSourceUrl,
    marketplaceUrl: resolvedMarketplaceUrl,
    marketplaceLabel: resolvedMarketplaceLabel,
    price: data.price,
    saleDate: data.saleDate,
    platform: resolvedPlatform,
    soldBy: data.soldBy,
    soldTo: data.soldTo,
    gradeAtSale: data.gradeAtSale,
    gradingService: data.gradingService,
    grade: data.grade,
    gradeLabel: data.gradeLabel,
    certNumber: data.certNumber,
    dateGraded: data.dateGraded,
    subgrades: data.subgrades,
    notes: data.notes,
  };

  await db.insert(submissions).values({
    id: submissionId,
    trackerId: ctx.tracker.id,
    seriesId: targetSeries.id,
    serialNumber: data.serialNumber,
    submissionType: data.submissionType,
    payloadJson,
    proofUrl: storedProofUrl,
    proofImageKey,
    submitterHandle: data.submitterHandle ?? null,
    submitterIpHash: ipHash,
    status: 'pending',
  });

  await notifyDiscordNewSubmission({
    submissionId,
    trackerName: ctx.tracker.name,
    seriesName: targetSeries.name,
    serialNumber: data.serialNumber,
    serialMax: targetSeries.serialMax,
    submissionType: data.submissionType,
    payload: payloadJson,
    proofUrl: storedProofUrl,
    hasPhotoUpload: Boolean(proofImageKey),
    submitterHandle: data.submitterHandle ?? null,
  });

  return NextResponse.json(
    {
      success: true,
      submissionId,
      message:
        'Thank you! Your submission is in our moderation queue and typically goes live within 24 hours.',
    },
    { status: 201 }
  );
}
