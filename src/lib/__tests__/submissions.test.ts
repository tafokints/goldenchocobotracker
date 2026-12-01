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
      verificationTier: 'community_claim',
    };
    const draft = createModerationDraftFromPayload(original);
    draft.foundBy = '';
    draft.gradeLabel = '';
    draft.platform = 'Goldin';
    draft.verificationTier = 'masked_op_confirmed';
    draft.soldRaw = true;
    const overrides = buildModerationOverridesPayload(draft, original);
    expect(overrides.foundBy).toBeNull();
    expect(overrides.gradeLabel).toBeNull();
    expect(overrides.platform).toBe('Goldin');
    expect(overrides.verificationTier).toBe('masked_op_confirmed');
    expect(overrides.gradeAtSale).toBeNull();
    expect(overrides.region).toBeUndefined();
    expect(overrides.certNumber).toBeUndefined();

    // Clearing verificationTier sends explicit null
    draft.verificationTier = '';
    expect(buildModerationOverridesPayload(draft, original).verificationTier).toBeNull();
    expect(
      reviewSubmissionSchema.safeParse({
        decision: 'approve',
        overrides: { verificationTier: 'slab_cert_verified' },
      }).success
    ).toBe(true);
    expect(
      reviewSubmissionSchema.safeParse({
        decision: 'approve',
        overrides: { verificationTier: 'invalid_tier' },
      }).success
    ).toBe(false);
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

  it('auto-classifies Goldin and Fanatics Collect URLs into marketplaceUrl + crisp marketplaceLabel', async () => {
    const cases = [
      {
        url: 'https://goldin.co/item/the-one-ring-poster-016',
        expectedLabel: 'Goldin',
        serial: 16,
      },
      {
        url: 'https://www.fanaticscollect.com/weekly/987654',
        expectedLabel: 'Fanatics Collect',
        serial: 22,
      },
    ];

    for (const testCase of cases) {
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
          serialNumber: testCase.serial,
          submissionType: 'new_find',
          discoveryKind: 'completed_sale',
          proofUrl: testCase.url,
          price: 15000,
          priceDate: '2026-04-01',
        }),
      });

      const res = await publicSubmitRoute(req);
      expect(res.status).toBe(201);
      expect(insertedValues).toHaveLength(1);

      const payload = insertedValues[0].payloadJson as Record<string, unknown>;
      expect(payload.marketplaceUrl).toBe(testCase.url);
      expect(payload.marketplaceLabel).toBe(testCase.expectedLabel);
      expect(payload.platform).toBe(testCase.expectedLabel);
      expect(payload.sourceUrl).toBeUndefined();
    }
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
      id: '11111111-1111-4111-8111-111111111163',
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

    const req = new NextRequest(
      'http://localhost:3000/api/admin/submissions/11111111-1111-4111-8111-111111111163',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision: 'approve',
          overrides: {
            foundBy: null,
            gradeLabel: null,
          },
        }),
      }
    );

    const res = await adminReviewSubmission(req, {
      params: Promise.resolve({ id: '11111111-1111-4111-8111-111111111163' }),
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
      id: '11111111-1111-4111-8111-111111111159',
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

    const req = new NextRequest(
      'http://localhost:3000/api/admin/submissions/11111111-1111-4111-8111-111111111159',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'approve' }),
      }
    );

    const res = await adminReviewSubmission(req, {
      params: Promise.resolve({ id: '11111111-1111-4111-8111-111111111159' }),
    });
    expect(res.status).toBe(200);
    const [, patchArg] = mockApplyCardPatch.mock.calls[0];
    expect(patchArg.addPriceHistoryEntry).toMatchObject({
      price: 7200,
      date: '2026-02-20',
      platform: 'Goldin',
      gradeAtSale: null,
    });
    expect(patchArg.verificationTier).toBeUndefined();
  });

  it('auto-defaults verificationTier (cert -> slab_cert_verified, photo -> photo_stamp_verified), honors explicit overrides, and forwards accentHex + discoveryKind to Discord', async () => {
    process.env.DISCORD_PUBLIC_ANNOUNCEMENTS_WEBHOOK_URL = 'https://discord.com/api/webhooks/test';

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

    const runApproval = async (opts: {
      id: string;
      payloadJson: Record<string, unknown>;
      proofImageKey: string | null;
      overrides?: Record<string, unknown>;
    }) => {
      mockRequireAdmin.mockResolvedValueOnce({
        ok: true,
        session: { user: { githubId: 'gh-1', githubLogin: 'mod-dan', name: 'Dan' } },
      });

      const subRow = {
        id: opts.id,
        trackerId: 'tracker-one-ring-uuid',
        seriesId: 'series-one-ring-uuid',
        serialNumber: 63,
        submissionType: 'new_find' as const,
        payloadJson: opts.payloadJson,
        proofUrl: 'https://www.ebay.com/itm/123456',
        proofImageKey: opts.proofImageKey,
        submitterHandle: 'collector',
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
                      submission: subRow,
                      trackerSlug: 'the-one-ring-poster',
                      trackerName: 'The One Ring Poster Tracker',
                      trackerThemeConfig: { accentHex: '#E07A2F', bgHex: '#131015', fgHex: '#F7EFE6' },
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
              returning: async () => [{ ...subRow, status: 'approved' }],
            }),
          }),
        }),
        insert: () => ({
          values: async () => undefined,
        }),
      });

      if (opts.proofImageKey) {
        mockPromoteQuarantinedImage.mockResolvedValueOnce(
          'https://cdn.example.com/public/trackers/the-one-ring-poster/serial-063.webp'
        );
      }

      mockApplyCardPatch.mockResolvedValueOnce({
        id: 63,
        name: 'The One Ring (Poster) #063',
        found: true,
        priceHistory: [],
        resolvedImage: null,
      });

      mockReadSeriesCardsFromPostgres.mockResolvedValueOnce(
        Array.from({ length: 100 }, (_, i) => ({
          id: i + 1,
          name: `The One Ring (Poster) #${String(i + 1).padStart(3, '0')}`,
          found: i < 10,
          priceHistory: [],
          resolvedImage: null,
        }))
      );

      const req = new NextRequest(`http://localhost:3000/api/admin/submissions/${opts.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'approve', overrides: opts.overrides }),
      });

      const res = await adminReviewSubmission(req, { params: Promise.resolve({ id: opts.id }) });
      expect(res.status).toBe(200);
    };

    // 1. Cert present, no tier set -> auto-defaults to slab_cert_verified & forwards accentHex + first_sighting
    await runApproval({
      id: '22222222-2222-4222-8222-222222222201',
      payloadJson: {
        discoveryKind: 'first_sighting',
        gradingService: 'PSA',
        grade: 10,
        certNumber: '86071731',
      },
      proofImageKey: null,
    });
    expect(mockApplyCardPatch.mock.calls[0][1].verificationTier).toBe('slab_cert_verified');
    expect(mockNotifyDiscordPublicMilestone.mock.calls[0][0]).toMatchObject({
      accentHex: '#E07A2F',
      discoveryKind: 'first_sighting',
    });

    // 2. Photo present without cert -> auto-defaults to photo_stamp_verified
    await runApproval({
      id: '22222222-2222-4222-8222-222222222202',
      payloadJson: {
        discoveryKind: 'original_pull',
        foundBy: 'LocalLGS',
        dateFound: '2026-03-10',
      },
      proofImageKey: 'quarantine/submissions/sub-photo-auto.webp',
    });
    expect(mockApplyCardPatch.mock.calls[1][1].verificationTier).toBe('photo_stamp_verified');

    // 3. Explicit moderator override takes precedence over auto-default
    await runApproval({
      id: '22222222-2222-4222-8222-222222222203',
      payloadJson: {
        discoveryKind: 'original_pull',
        foundBy: 'RedditOP',
        dateFound: '2026-03-11',
      },
      proofImageKey: 'quarantine/submissions/sub-explicit-override.webp',
      overrides: {
        verificationTier: 'masked_op_confirmed',
      },
    });
    expect(mockApplyCardPatch.mock.calls[2][1].verificationTier).toBe('masked_op_confirmed');

    // 4. Rejects malformed non-UUID IDs cleanly with 400 before hitting Postgres
    mockRequireAdmin.mockResolvedValueOnce({
      ok: true,
      session: { user: { githubId: 'admin-1', githubLogin: 'tafokints', isAdmin: true } },
    });
    const badIdReq = new NextRequest('http://localhost:3000/api/admin/submissions/not-a-uuid', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    });
    const badIdRes = await adminReviewSubmission(badIdReq, {
      params: Promise.resolve({ id: 'not-a-uuid' }),
    });
    expect(badIdRes.status).toBe(400);
  });
});

describe('notifyDiscordPublicMilestone tracker-colored embeds', () => {
  it('converts tracker accentHex to embed color and labels first_sighting / completed_sale accurately', async () => {
    const actualDiscord = await vi.importActual<typeof import('@/lib/discord')>('@/lib/discord');
    process.env.DISCORD_PUBLIC_ANNOUNCEMENTS_WEBHOOK_URL = 'https://discord.com/api/webhooks/test';

    const capturedBodies: Array<{ embeds: Array<{ title: string; color: number; description: string }> }> = [];
    const mockFetch = vi.fn(async (_url: string, init?: RequestInit) => {
      capturedBodies.push(JSON.parse(String(init?.body)));
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', mockFetch);

    try {
      const okSighting = await actualDiscord.notifyDiscordPublicMilestone({
        trackerSlug: 'the-one-ring-poster',
        trackerName: 'The One Ring Poster Tracker',
        serialNumber: 63,
        serialMax: 100,
        totalCards: 100,
        padWidth: 3,
        foundCount: 9,
        submissionType: 'new_find',
        discoveryKind: 'first_sighting',
        accentHex: '#E07A2F',
        foundBy: 'TCGBeastV (eBay)',
        gradeLabel: 'PSA Gem Mint 10',
      });
      expect(okSighting).toBe(true);
      expect(capturedBodies[0].embeds[0].color).toBe(0xe07a2f);
      expect(capturedBodies[0].embeds[0].title).toContain('New Sighting: #063/100');
      expect(capturedBodies[0].embeds[0].title).not.toContain('New Pull');
      expect(capturedBodies[0].embeds[0].description).toContain('Sighted via **TCGBeastV (eBay)**');

      const okSale = await actualDiscord.notifyDiscordPublicMilestone({
        trackerSlug: 'the-one-ring-poster',
        trackerName: 'The One Ring Poster Tracker',
        serialNumber: 16,
        serialMax: 100,
        totalCards: 100,
        padWidth: 3,
        foundCount: 10,
        submissionType: 'new_find',
        discoveryKind: 'completed_sale',
        accentHex: 'invalid-hex',
        price: 19149,
      });
      expect(okSale).toBe(true);
      expect(capturedBodies[1].embeds[0].color).toBe(0xd6a73d);
      expect(capturedBodies[1].embeds[0].title).toContain('Reported Sale: #016/100');
      expect(capturedBodies[1].embeds[0].title).not.toContain('New Pull');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('GET /api/tracker-card read-only card context endpoint', () => {
  it('validates params and returns zero-PII card state with discoveryKind, subgrades, pending flag, and Cache-Control: no-store', async () => {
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
              discoveryKind: 'original_pull',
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
      discoveryKind: 'original_pull',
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
      subgrades: { centering: 10, corners: 10, edges: 10, surface: 10 },
      hasPhoto: true,
      hasPendingSubmission: true,
    });
    expect(json).not.toHaveProperty('submitterIpHash');
    expect(json).not.toHaveProperty('submitterHandle');
  });
});
