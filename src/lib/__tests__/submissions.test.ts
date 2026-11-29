import { NextRequest, NextResponse } from 'next/server';
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockRequireAdmin,
  mockHasDatabaseEnv,
  mockGetDb,
  mockCheckSubmissionRateLimit,
  mockVerifyTurnstileToken,
  mockGetTrackerContextBySlug,
  mockApplyCardPatch,
  mockReadSeriesCardsFromPostgres,
  mockGetCardsFresh,
  mockPromoteQuarantinedImage,
  mockUploadQuarantinedImage,
  mockHasR2Env,
  mockNotifyDiscordNewSubmission,
  mockNotifyDiscordPublicMilestone,
  mockGetHydratedTracker,
} = vi.hoisted(() => ({
  mockRequireAdmin: vi.fn(),
  mockHasDatabaseEnv: vi.fn(),
  mockGetDb: vi.fn(),
  mockCheckSubmissionRateLimit: vi.fn(),
  mockVerifyTurnstileToken: vi.fn(),
  mockGetTrackerContextBySlug: vi.fn(),
  mockApplyCardPatch: vi.fn(),
  mockReadSeriesCardsFromPostgres: vi.fn(),
  mockGetCardsFresh: vi.fn(),
  mockPromoteQuarantinedImage: vi.fn(),
  mockUploadQuarantinedImage: vi.fn(),
  mockHasR2Env: vi.fn(),
  mockNotifyDiscordNewSubmission: vi.fn(),
  mockNotifyDiscordPublicMilestone: vi.fn(),
  mockGetHydratedTracker: vi.fn(),
}));

vi.mock('@/auth', () => ({
  requireAdmin: mockRequireAdmin,
}));

vi.mock('@/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/db')>();
  return {
    ...actual,
    hasDatabaseEnv: mockHasDatabaseEnv,
    getDb: mockGetDb,
  };
});

vi.mock('@/lib/rate-limit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/rate-limit')>();
  return {
    ...actual,
    checkSubmissionRateLimit: mockCheckSubmissionRateLimit,
  };
});

vi.mock('@/lib/turnstile', () => ({
  verifyTurnstileToken: mockVerifyTurnstileToken,
}));

vi.mock('@/lib/tracker-store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/tracker-store')>();
  return {
    ...actual,
    getTrackerContextBySlug: mockGetTrackerContextBySlug,
    applyCardPatch: mockApplyCardPatch,
    readSeriesCardsFromPostgres: mockReadSeriesCardsFromPostgres,
    getCardsFresh: mockGetCardsFresh,
  };
});

vi.mock('@/lib/r2', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/r2')>();
  return {
    ...actual,
    hasR2Env: mockHasR2Env,
    promoteQuarantinedImage: mockPromoteQuarantinedImage,
    uploadQuarantinedImage: mockUploadQuarantinedImage,
  };
});

vi.mock('@/lib/discord', () => ({
  notifyDiscordNewSubmission: mockNotifyDiscordNewSubmission,
  notifyDiscordPublicMilestone: mockNotifyDiscordPublicMilestone,
}));

vi.mock('@/lib/multi-tracker', () => ({
  getHydratedTracker: mockGetHydratedTracker,
}));

import { GET as adminListSubmissions } from '@/app/api/admin/submissions/route';
import { POST as adminReviewSubmission } from '@/app/api/admin/submissions/[id]/route';
import { POST as publicSubmitRoute } from '@/app/api/submissions/route';
import { GET as getTrackerCardRoute } from '@/app/api/tracker-card/route';
import { MAX_UPLOAD_BYTES, sanitizeUploadedImage } from '@/lib/r2';
import { extractClientIp, hashClientIp } from '@/lib/rate-limit';
import {
  buildModerationOverridesPayload,
  createModerationDraftFromPayload,
  isBotSubmission,
  MAX_SUBMISSION_UPLOAD_BYTES,
  publicSubmissionSchema,
  reviewSubmissionSchema,
} from '@/lib/submission-validation';

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.DISCORD_PUBLIC_ANNOUNCEMENTS_WEBHOOK_URL;
  mockHasDatabaseEnv.mockReturnValue(true);
  mockHasR2Env.mockReturnValue(true);
  mockVerifyTurnstileToken.mockResolvedValue({ ok: true });
  mockCheckSubmissionRateLimit.mockResolvedValue({
    allowed: true,
    remaining: 4,
    resetAt: Date.now() + 3600_000,
  });
  mockNotifyDiscordNewSubmission.mockResolvedValue(true);
  mockNotifyDiscordPublicMilestone.mockResolvedValue(true);
});

describe('community submission validation & anti-bot checks', () => {
  it('requires proof URL, photo, or valid cert and blocks XSS URLs', () => {
    const noProof = publicSubmissionSchema.safeParse({
      serialNumber: 4,
      submissionType: 'new_find',
      foundBy: 'Collector',
      dateFound: '2025-07-01',
    });
    expect(noProof.success).toBe(false);

    const xssProof = publicSubmissionSchema.safeParse({
      serialNumber: 4,
      submissionType: 'new_find',
      foundBy: 'Collector',
      dateFound: '2025-07-01',
      proofUrl: 'javascript:alert(1)',
    });
    expect(xssProof.success).toBe(false);

    const validFind = publicSubmissionSchema.safeParse({
      serialNumber: 4,
      submissionType: 'new_find',
      foundBy: 'Collector',
      dateFound: '2025-07-01',
      proofUrl: 'https://www.reddit.com/r/mtg/comments/abc123',
    });
    expect(validFind.success).toBe(true);
  });

  it('supports bundled Smart Sighting (new_find + sale + BGS subgrades + cert) with optional finder/date', () => {
    const bundled = publicSubmissionSchema.safeParse({
      trackerSlug: 'one-ring-poster',
      seriesSlug: 'one-ring-poster',
      serialNumber: 63,
      submissionType: 'new_find',
      discoveryKind: 'completed_sale',
      price: 12500,
      priceDate: '2026-02-14',
      platform: 'eBay',
      marketplaceUrl: 'https://www.ebay.com/itm/1234567890',
      gradingService: 'BGS',
      grade: 9.5,
      gradeLabel: 'Gem Mint 9.5',
      certNumber: '0016789012',
      subgrades: { centering: 9.5, corners: 10, edges: 9, surface: 10 },
    });

    expect(bundled.success).toBe(true);
    if (bundled.success) {
      expect(bundled.data.foundBy).toBeUndefined();
      expect(bundled.data.dateFound).toBe('2026-02-14');
      expect(bundled.data.saleDate).toBe('2026-02-14');
      expect(bundled.data.subgrades).toEqual({
        centering: 9.5,
        corners: 10,
        edges: 9,
        surface: 10,
      });
    }

    const anonymousSighting = publicSubmissionSchema.safeParse({
      serialNumber: 42,
      submissionType: 'new_find',
      discoveryKind: 'first_sighting',
      proofUrl: 'https://www.ebay.com/itm/999999',
    });
    expect(anonymousSighting.success).toBe(true);
    if (anonymousSighting.success) {
      expect(anonymousSighting.data.dateFound).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }

    // Invalid subgrades (non-0.5 step or out of 1..10 range) fail cleanly
    const badStep = publicSubmissionSchema.safeParse({
      serialNumber: 63,
      submissionType: 'grading_update',
      gradingService: 'BGS',
      grade: 9.5,
      certNumber: '0016789012',
      subgrades: { centering: 9.3, corners: 10 },
    });
    expect(badStep.success).toBe(false);

    const outOfRange = publicSubmissionSchema.safeParse({
      serialNumber: 63,
      submissionType: 'grading_update',
      gradingService: 'BGS',
      grade: 10,
      certNumber: '0016789012',
      subgrades: { surface: 11 },
    });
    expect(outOfRange.success).toBe(false);
  });

  it('accepts valid PSA/BGS/CGC/TAG/SGC cert numbers as sufficient proof without URL or photo', () => {
    for (const service of ['PSA', 'BGS', 'CGC', 'TAG', 'SGC']) {
      const result = publicSubmissionSchema.safeParse({
        serialNumber: 16,
        submissionType: 'grading_update',
        gradingService: service,
        grade: 10,
        certNumber: '104829104',
      });
      expect(result.success).toBe(true);
    }

    const certOnlySighting = publicSubmissionSchema.safeParse({
      serialNumber: 16,
      submissionType: 'new_find',
      discoveryKind: 'first_sighting',
      gradingService: 'PSA',
      grade: 10,
      certNumber: '104829104',
    });
    expect(certOnlySighting.success).toBe(true);

    // Unknown grading service or malformed cert cannot count as proof
    const badServiceCert = publicSubmissionSchema.safeParse({
      serialNumber: 16,
      submissionType: 'grading_update',
      gradingService: 'BOB_GRADES',
      grade: 10,
      certNumber: '104829104',
    });
    expect(badServiceCert.success).toBe(false);

    const tooShortCert = publicSubmissionSchema.safeParse({
      serialNumber: 16,
      submissionType: 'grading_update',
      gradingService: 'PSA',
      grade: 10,
      certNumber: '12',
    });
    expect(tooShortCert.success).toBe(false);
  });

  it('enforces type-specific required fields for sales, grading, photos, and corrections', () => {
    expect(
      publicSubmissionSchema.safeParse({
        serialNumber: 1,
        submissionType: 'price_sale',
        proofUrl: 'https://www.ebay.com/itm/123',
      }).success
    ).toBe(false);

    expect(
      publicSubmissionSchema.safeParse({
        serialNumber: 1,
        submissionType: 'price_sale',
        price: 75000,
        saleDate: '2026-01-10',
        proofUrl: 'https://www.ebay.com/itm/123',
      }).success
    ).toBe(true);

    expect(
      publicSubmissionSchema.safeParse({
        serialNumber: 1,
        submissionType: 'grading_update',
        gradingService: 'PSA',
        grade: 10,
        certNumber: '99887766',
        proofUrl: 'https://www.psacard.com/cert/99887766',
      }).success
    ).toBe(true);

    expect(
      publicSubmissionSchema.safeParse({
        serialNumber: 1,
        submissionType: 'photo_upload',
        proofUrl: 'https://example.com',
        hasPhotoUpload: false,
      }).success
    ).toBe(false);

    expect(
      publicSubmissionSchema.safeParse({
        serialNumber: 1,
        submissionType: 'photo_upload',
        hasPhotoUpload: true,
      }).success
    ).toBe(true);

    expect(
      publicSubmissionSchema.safeParse({
        serialNumber: 1,
        submissionType: 'correction',
        proofUrl: 'https://example.com/post',
        notes: 'Ownership transferred at MagicCon',
      }).success
    ).toBe(true);
  });

  it('detects honeypot fills and sub-2-second bot submissions', () => {
    const now = 1_700_000_010_000;
    expect(isBotSubmission({ honeypot: 'http://spam.example', nowMs: now }).blocked).toBe(true);
    expect(isBotSubmission({ formStartedAt: now - 500, nowMs: now }).blocked).toBe(true);
    expect(isBotSubmission({ honeypot: '', formStartedAt: now - 5000, nowMs: now }).blocked).toBe(
      false
    );
  });

  it('hashes client IPs irreversibly and parses x-forwarded-for', () => {
    const headers = new Headers({ 'x-forwarded-for': '203.0.113.42, 10.0.0.1' });
    const ip = extractClientIp(headers);
    expect(ip).toBe('203.0.113.42');

    const hash = hashClientIp(ip);
    expect(hash).toHaveLength(64);
    expect(hash).not.toContain('203.0.113.42');
  });

  it('validates admin review payloads including explicit null clears and buildOverridesPayload', () => {
    expect(reviewSubmissionSchema.safeParse({ decision: 'approve' }).success).toBe(true);
    expect(
      reviewSubmissionSchema.safeParse({ decision: 'reject', reviewNote: 'Unverified screenshot' })
        .success
    ).toBe(true);
    expect(reviewSubmissionSchema.safeParse({ decision: 'delete' }).success).toBe(false);

    const parsedNullClear = reviewSubmissionSchema.safeParse({
      decision: 'approve',
      overrides: {
        foundBy: null,
        region: null,
        gradeLabel: null,
        certNumber: null,
        subgrades: null,
      },
    });
    expect(parsedNullClear.success).toBe(true);
    if (parsedNullClear.success) {
      expect(parsedNullClear.data.overrides?.gradeLabel).toBeNull();
      expect(parsedNullClear.data.overrides?.foundBy).toBeNull();
      expect(parsedNullClear.data.overrides?.subgrades).toBeNull();
    }

    const original = {
      foundBy: 'BadName',
      region: 'US',
      gradeLabel: 'Wrong Label',
      certNumber: '123456',
      platform: 'eBay',
    };
    const draft = createModerationDraftFromPayload(original);
    draft.foundBy = '';
    draft.gradeLabel = '';
    draft.platform = 'Goldin';
    const overrides = buildModerationOverridesPayload(draft, original);
    expect(overrides.foundBy).toBeNull();
    expect(overrides.gradeLabel).toBeNull();
    expect(overrides.platform).toBe('Goldin');
    expect(overrides.region).toBeUndefined();
    expect(overrides.certNumber).toBeUndefined();
  });
});

describe('POST /api/submissions validation order & smart URL classification', () => {
  it('runs schema validation and duplicate 409 check BEFORE calling checkSubmissionRateLimit', async () => {
    const invalidReq = new NextRequest('http://localhost:3000/api/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        serialNumber: 63,
        submissionType: 'new_find',
        // missing foundBy, dateFound, and proof
      }),
    });

    const invalidRes = await publicSubmitRoute(invalidReq);
    expect(invalidRes.status).toBe(400);
    expect(mockCheckSubmissionRateLimit).not.toHaveBeenCalled();

    // Duplicate 409 check also runs BEFORE rate limiting
    mockGetTrackerContextBySlug.mockResolvedValueOnce({
      tracker: { id: 'tr-1', slug: 'one-ring-poster', name: 'The One Ring Poster Tracker' },
      seriesList: [
        {
          id: 'ser-1',
          slug: 'one-ring-poster',
          name: 'The One Ring (Poster)',
          serialMin: 1,
          serialMax: 100,
        },
      ],
    });
    mockGetDb.mockReturnValueOnce({
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [{ id: 'existing-pending-id' }],
          }),
        }),
      }),
    });

    const dupReq = new NextRequest('http://localhost:3000/api/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trackerSlug: 'one-ring-poster',
        seriesSlug: 'one-ring-poster',
        serialNumber: 63,
        submissionType: 'new_find',
        discoveryKind: 'first_sighting',
        proofUrl: 'https://www.ebay.com/itm/1234567890',
      }),
    });

    const dupRes = await publicSubmitRoute(dupReq);
    expect(dupRes.status).toBe(409);
    expect(mockCheckSubmissionRateLimit).not.toHaveBeenCalled();
  });

  it('classifies marketplace proofUrl into marketplaceUrl + marketplaceLabel and persists bundled payload', async () => {
    mockGetTrackerContextBySlug.mockResolvedValueOnce({
      tracker: { id: 'tr-1', slug: 'one-ring-poster', name: 'The One Ring Poster Tracker' },
      seriesList: [
        {
          id: 'ser-1',
          slug: 'one-ring-poster',
          name: 'The One Ring (Poster)',
          serialMin: 1,
          serialMax: 100,
        },
      ],
    });

    const insertedValues: Array<Record<string, unknown>> = [];
    mockGetDb.mockReturnValueOnce({
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [],
          }),
        }),
      }),
      insert: () => ({
        values: async (val: Record<string, unknown>) => {
          insertedValues.push(val);
        },
      }),
    });

    const req = new NextRequest('http://localhost:3000/api/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trackerSlug: 'one-ring-poster',
        seriesSlug: 'one-ring-poster',
        serialNumber: 63,
        submissionType: 'new_find',
        discoveryKind: 'completed_sale',
        proofUrl: 'https://www.ebay.com/itm/406051967653',
        price: 18500,
        priceDate: '2026-03-01',
        gradingService: 'BGS',
        grade: 9.5,
        gradeLabel: 'Gem Mint 9.5',
        certNumber: '0016555555',
        subgrades: { centering: 9.5, corners: 10, edges: 9, surface: 10 },
      }),
    });

    const res = await publicSubmitRoute(req);
    expect(res.status).toBe(201);
    expect(mockCheckSubmissionRateLimit).toHaveBeenCalledTimes(1);
    expect(insertedValues).toHaveLength(1);

    const payload = insertedValues[0].payloadJson as Record<string, unknown>;
    expect(payload.marketplaceUrl).toBe('https://www.ebay.com/itm/406051967653');
    expect(payload.marketplaceLabel).toBe('eBay');
    expect(payload.sourceUrl).toBeUndefined();
    expect(payload.platform).toBe('eBay');
    expect(payload.discoveryKind).toBe('completed_sale');
    expect(payload.price).toBe(18500);
    expect(payload.saleDate).toBe('2026-03-01');
    expect(payload.subgrades).toEqual({ centering: 9.5, corners: 10, edges: 9, surface: 10 });
  });
});

describe('Cloudflare R2 image sanitization & EXIF stripping', () => {
  it('converts valid JPEG with EXIF into EXIF-free WebP', async () => {
    const jpegWithExif = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 214, g: 167, b: 61 } },
    })
      .jpeg()
      .withExif({ IFD0: { Make: 'SecretCamera', Model: 'GPS-Tracker' } })
      .toBuffer();

    const beforeMeta = await sharp(jpegWithExif).metadata();
    expect(beforeMeta.exif).toBeDefined();

    const result = await sanitizeUploadedImage(jpegWithExif);
    expect(result.contentType).toBe('image/webp');

    const afterMeta = await sharp(result.buffer).metadata();
    expect(afterMeta.format).toBe('webp');
    expect(afterMeta.exif).toBeUndefined();
  });

  it('rejects disguised HTML/SVG payloads and oversized buffers under 4.2 MB limit', async () => {
    expect(MAX_UPLOAD_BYTES).toBeLessThanOrEqual(4_200_000);
    expect(MAX_SUBMISSION_UPLOAD_BYTES).toBeLessThanOrEqual(4_200_000);

    const fakeSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    await expect(sanitizeUploadedImage(fakeSvg)).rejects.toThrow();

    const fakeText = Buffer.from('not an image at all');
    await expect(sanitizeUploadedImage(fakeText)).rejects.toThrow();

    const hugeBuffer = Buffer.alloc(MAX_UPLOAD_BYTES + 1);
    await expect(sanitizeUploadedImage(hugeBuffer)).rejects.toThrow(/4\.2 MB/i);
  });
});

describe('admin moderation endpoints enforce auth & multi-tracker approval', () => {
  it('rejects unauthenticated GET /api/admin/submissions with 401', async () => {
    mockRequireAdmin.mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({ error: 'Authentication required' }, { status: 401 }),
    });

    const req = new NextRequest('http://localhost:3000/api/admin/submissions');
    const res = await adminListSubmissions(req);
    expect(res.status).toBe(401);
  });

  it('rejects non-admin POST /api/admin/submissions/[id] with 403', async () => {
    mockRequireAdmin.mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }),
    });

    const req = new NextRequest('http://localhost:3000/api/admin/submissions/sub-123', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    });
    const res = await adminReviewSubmission(req, { params: Promise.resolve({ id: 'sub-123' }) });
    expect(res.status).toBe(403);
  });

  it('approves multi-tracker bundled submission forwarding platform/subgrades/null clears and broadcasting real One Ring /100 milestone', async () => {
    process.env.DISCORD_PUBLIC_ANNOUNCEMENTS_WEBHOOK_URL = 'https://discord.com/api/webhooks/test';

    mockRequireAdmin.mockResolvedValueOnce({
      ok: true,
      session: { user: { githubId: 'gh-1', githubLogin: 'mod-dan', name: 'Dan' } },
    });

    const oneRingSeriesRow = {
      id: 'series-one-ring-uuid',
      trackerId: 'tracker-one-ring-uuid',
      slug: 'one-ring-poster',
      name: 'The One Ring (Poster)',
      serialMin: 1,
      serialMax: 100,
      imagePlaceholderUrl: null,
      registryCensus: null,
      sortOrder: 0,
      createdAt: new Date(),
    };

    const pendingSubmissionRow = {
      id: 'sub-ring-063',
      trackerId: 'tracker-one-ring-uuid',
      seriesId: 'series-one-ring-uuid',
      serialNumber: 63,
      submissionType: 'new_find' as const,
      payloadJson: {
        foundBy: 'WrongFinder',
        discoveryKind: 'completed_sale' as const,
        dateFound: '2026-03-01',
        price: 18500,
        saleDate: '2026-03-01',
        platform: 'eBay',
        marketplaceUrl: 'https://www.ebay.com/itm/406051967653',
        marketplaceLabel: 'eBay',
        gradingService: 'BGS',
        grade: 9.5,
        gradeLabel: 'Bad Label',
        certNumber: '0016555555',
        subgrades: { centering: 9.5, corners: 10, edges: 9, surface: 10 },
      },
      proofUrl: 'https://www.ebay.com/itm/406051967653',
      proofImageKey: 'quarantine/submissions/sub-ring-063.webp',
      submitterHandle: 'ringhunter',
      submitterIpHash: 'hash',
      status: 'pending' as const,
      reviewedBy: null,
      reviewNote: null,
      createdAt: new Date(),
      reviewedAt: null,
    };

    mockGetDb.mockReturnValueOnce({
      select: () => ({
        from: () => ({
          innerJoin: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [
                  {
                    submission: pendingSubmissionRow,
                    trackerSlug: 'one-ring-poster',
                    trackerName: 'The One Ring Poster Tracker',
                    seriesRow: oneRingSeriesRow,
                  },
                ],
              }),
            }),
          }),
        }),
      }),
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => [{ ...pendingSubmissionRow, status: 'approved' }],
          }),
        }),
      }),
      insert: () => ({
        values: async () => undefined,
      }),
    });

    mockPromoteQuarantinedImage.mockResolvedValueOnce(
      'https://cdn.example.com/public/trackers/one-ring-poster/one-ring-poster/serial-063-123.webp'
    );
    mockApplyCardPatch.mockResolvedValueOnce({
      id: 63,
      name: 'The One Ring (Poster) #063',
      found: true,
      priceHistory: [],
      resolvedImage: null,
    });

    // Simulate 10 verified cards out of 100 in One Ring series
    mockReadSeriesCardsFromPostgres.mockResolvedValueOnce(
      Array.from({ length: 100 }, (_, i) => ({
        id: i + 1,
        name: `The One Ring (Poster) #${String(i + 1).padStart(3, '0')}`,
        found: i < 10,
        priceHistory: [],
        resolvedImage: null,
      }))
    );

    const req = new NextRequest('http://localhost:3000/api/admin/submissions/sub-ring-063', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        decision: 'approve',
        overrides: {
          foundBy: null,
          gradeLabel: null,
        },
      }),
    });

    const res = await adminReviewSubmission(req, {
      params: Promise.resolve({ id: 'sub-ring-063' }),
    });
    expect(res.status).toBe(200);

    // 1. Namespaced R2 promotion with 3-digit padWidth
    expect(mockPromoteQuarantinedImage).toHaveBeenCalledWith(
      'quarantine/submissions/sub-ring-063.webp',
      'one-ring-poster',
      63,
      'one-ring-poster',
      3
    );

    // 2. Atomic bundled applyCardPatch with platform, gradeAtSale, subgrades, and explicit null clears
    expect(mockApplyCardPatch).toHaveBeenCalledTimes(1);
    const [serialArg, patchArg, , optsArg] = mockApplyCardPatch.mock.calls[0];
    expect(serialArg).toBe(63);
    expect(optsArg).toEqual({
      trackerSlug: 'one-ring-poster',
      seriesId: 'series-one-ring-uuid',
      action: 'submission.approve',
    });
    expect(patchArg.found).toBe(true);
    expect(patchArg.foundBy).toBeUndefined(); // cleared via null override
    expect(patchArg.discoveryKind).toBe('completed_sale');
    expect(patchArg.addPriceHistoryEntry).toMatchObject({
      price: 18500,
      date: '2026-03-01',
      platform: 'eBay',
      gradeAtSale: { service: 'BGS', grade: 9.5, gradeLabel: undefined },
    });
    expect(patchArg.grading).toEqual({
      service: 'BGS',
      grade: 9.5,
      gradeLabel: null,
      certNumber: '0016555555',
      dateGraded: undefined,
      subgrades: { centering: 9.5, corners: 10, edges: 9, surface: 10 },
    });

    // 3. Queried ACTUAL series instead of hardcoded Golden Chocobo getCardsFresh()
    expect(mockGetCardsFresh).not.toHaveBeenCalled();
    expect(mockReadSeriesCardsFromPostgres).toHaveBeenCalledWith(oneRingSeriesRow);

    // 4. Broadcasted One Ring /100 milestone with 3-digit padded /t/one-ring-poster/card/063 URL
    expect(mockNotifyDiscordPublicMilestone).toHaveBeenCalledWith(
      expect.objectContaining({
        trackerSlug: 'one-ring-poster',
        trackerName: 'The One Ring Poster Tracker',
        serialNumber: 63,
        serialMax: 100,
        totalCards: 100,
        padWidth: 3,
        foundCount: 10,
        gradeLabel: 'BGS 9.5',
      })
    );
    const milestoneArg = mockNotifyDiscordPublicMilestone.mock.calls[0][0];
    expect(milestoneArg.cardUrl).toMatch(/\/t\/one-ring-poster\/card\/063$/);
  });

  it('forwards platform and explicit raw gradeAtSale on standalone price_sale approval', async () => {
    mockRequireAdmin.mockResolvedValueOnce({
      ok: true,
      session: { user: { githubId: 'gh-1', githubLogin: 'mod-dan', name: 'Dan' } },
    });

    const seriesRow = {
      id: 'series-one-ring-uuid',
      trackerId: 'tracker-one-ring-uuid',
      slug: 'one-ring-poster',
      name: 'The One Ring (Poster)',
      serialMin: 1,
      serialMax: 100,
      imagePlaceholderUrl: null,
      registryCensus: null,
      sortOrder: 0,
      createdAt: new Date(),
    };

    const saleSubmissionRow = {
      id: 'sub-sale-059',
      trackerId: 'tracker-one-ring-uuid',
      seriesId: 'series-one-ring-uuid',
      serialNumber: 59,
      submissionType: 'price_sale' as const,
      payloadJson: {
        price: 7200,
        saleDate: '2026-02-20',
        platform: 'Goldin',
        gradeAtSale: null,
      },
      proofUrl: 'https://goldin.co/item/12345',
      proofImageKey: null,
      submitterHandle: null,
      submitterIpHash: 'hash',
      status: 'pending' as const,
      reviewedBy: null,
      reviewNote: null,
      createdAt: new Date(),
      reviewedAt: null,
    };

    mockGetDb.mockReturnValueOnce({
      select: () => ({
        from: () => ({
          innerJoin: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [
                  {
                    submission: saleSubmissionRow,
                    trackerSlug: 'one-ring-poster',
                    trackerName: 'The One Ring Poster Tracker',
                    seriesRow,
                  },
                ],
              }),
            }),
          }),
        }),
      }),
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => [{ ...saleSubmissionRow, status: 'approved' }],
          }),
        }),
      }),
      insert: () => ({
        values: async () => undefined,
      }),
    });

    mockApplyCardPatch.mockResolvedValueOnce({
      id: 59,
      name: 'The One Ring (Poster) #059',
      found: true,
      price: 7200,
      priceHistory: [],
      resolvedImage: null,
    });

    const req = new NextRequest('http://localhost:3000/api/admin/submissions/sub-sale-059', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    });

    const res = await adminReviewSubmission(req, {
      params: Promise.resolve({ id: 'sub-sale-059' }),
    });
    expect(res.status).toBe(200);
    const [, patchArg] = mockApplyCardPatch.mock.calls[0];
    expect(patchArg.addPriceHistoryEntry).toMatchObject({
      price: 7200,
      date: '2026-02-20',
      platform: 'Goldin',
      gradeAtSale: null,
    });
  });
});

describe('GET /api/tracker-card read-only card context endpoint', () => {
  it('validates params and returns zero-PII card state with pending flag and Cache-Control: no-store', async () => {
    const badReq = new NextRequest(
      'http://localhost:3000/api/tracker-card?tracker=one-ring-poster&serial=abc'
    );
    const badRes = await getTrackerCardRoute(badReq);
    expect(badRes.status).toBe(400);
    expect(badRes.headers.get('cache-control')).toBe('no-store');

    mockGetHydratedTracker.mockResolvedValueOnce({
      id: '11111111-1111-1111-1111-111111111111',
      slug: 'one-ring-poster',
      name: 'The One Ring Poster Tracker',
      isPublished: true,
      series: [
        {
          id: '22222222-2222-2222-2222-222222222222',
          slug: 'one-ring-poster',
          name: 'The One Ring (Poster)',
          serialMin: 1,
          serialMax: 100,
          totalCount: 100,
          foundCount: 9,
          cards: [
            {
              id: 67,
              name: 'The One Ring (Poster) #067',
              found: true,
              foundBy: 'Collector67',
              dateFound: '2025-11-10',
              price: 42000,
              priceDate: '2025-12-01',
              priceHistory: [],
              grading: {
                service: 'BGS',
                grade: 10,
                gradeLabel: 'Black Label 10',
                subgrades: { centering: 10, corners: 10, edges: 10, surface: 10 },
              },
              resolvedImage: '/images/one-ring-poster/one-ring-067.jpg',
            },
          ],
        },
      ],
    });

    mockGetDb.mockReturnValueOnce({
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [{ id: 'pending-sub-id' }],
          }),
        }),
      }),
    });

    const okReq = new NextRequest(
      'http://localhost:3000/api/tracker-card?tracker=one-ring-poster&series=one-ring-poster&serial=67'
    );
    const okRes = await getTrackerCardRoute(okReq);
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('cache-control')).toBe('no-store');

    const json = await okRes.json();
    expect(json).toEqual({
      found: true,
      name: 'The One Ring (Poster) #067',
      paddedId: '067',
      foundBy: 'Collector67',
      dateFound: '2025-11-10',
      price: 42000,
      priceDate: '2025-12-01',
      grading: {
        service: 'BGS',
        grade: 10,
        gradeLabel: 'Black Label 10',
        certNumber: null,
        dateGraded: null,
        subgrades: { centering: 10, corners: 10, edges: 10, surface: 10 },
      },
      hasPhoto: true,
      hasPendingSubmission: true,
    });
    expect(json).not.toHaveProperty('submitterIpHash');
    expect(json).not.toHaveProperty('submitterHandle');
  });
});
