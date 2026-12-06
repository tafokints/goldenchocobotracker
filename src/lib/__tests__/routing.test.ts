import { NextRequest, NextResponse } from 'next/server';
import { describe, expect, it, vi } from 'vitest';

const { mockRequireAdmin } = vi.hoisted(() => ({
  mockRequireAdmin: vi.fn(),
}));

vi.mock('@/auth', () => ({
  requireAdmin: mockRequireAdmin,
}));

import { GET as listAdminTrackers, POST as createAdminTracker } from '@/app/api/admin/trackers/route';
import { PATCH as updateAdminTracker } from '@/app/api/admin/trackers/[id]/route';
import {
  consignmentInquirySchema,
  createTrackerSchema,
  isValidTrackerSlug,
  normalizeHost,
  parseHubDomains,
  resolveCanonicalRequest,
  resolveHostRoute,
  sponsorConfigSchema,
} from '@/lib/routing';

describe('multi-tracker middleware routing & canonical migration', () => {
  const hubDomains = parseHubDomains('serializedtracker.com, www.myhub.gg');

  it('normalizes hosts by stripping ports, casing, and www prefix', () => {
    expect(normalizeHost('WWW.SerializedTracker.com:443')).toBe('serializedtracker.com');
    expect(normalizeHost('localhost:3000')).toBe('localhost');
  });

  it('validates root tracker slugs and blocks reserved platform/static names', () => {
    expect(isValidTrackerSlug('golden-chocobo')).toBe(true);
    expect(isValidTrackerSlug('the-one-ring-poster')).toBe(true);
    for (const bad of ['admin', 'api', 'hub', 't', 'stats', 'card', 'robots.txt', 'wp-admin', 'bad.php', '']) {
      expect(isValidTrackerSlug(bad)).toBe(false);
    }
  });

  it('keeps hub domain root native at / and clean root slugs intact', () => {
    expect(
      resolveHostRoute({
        host: 'www.serializedtracker.com',
        pathname: '/',
        hubDomains,
        matchedTrackerSlug: null,
      })
    ).toEqual({ action: 'next' });

    expect(
      resolveHostRoute({
        host: 'serializedtracker.com',
        pathname: '/lotr-sol-rings',
        hubDomains,
        matchedTrackerSlug: null,
      })
    ).toEqual({ action: 'next' });
  });

  it('rewrites custom single-tracker domains transparently to /[slug]...', () => {
    expect(
      resolveHostRoute({
        host: 'solringtracker.com',
        pathname: '/',
        hubDomains,
        matchedTrackerSlug: 'lotr-sol-rings',
      })
    ).toEqual({ action: 'rewrite', destination: '/lotr-sol-rings' });

    expect(
      resolveHostRoute({
        host: 'solringtracker.com',
        pathname: '/stats',
        hubDomains,
        matchedTrackerSlug: 'lotr-sol-rings',
      })
    ).toEqual({ action: 'rewrite', destination: '/lotr-sol-rings/stats' });

    expect(
      resolveHostRoute({
        host: 'solringtracker.com',
        pathname: '/card/042',
        hubDomains,
        matchedTrackerSlug: 'lotr-sol-rings',
      })
    ).toEqual({ action: 'rewrite', destination: '/lotr-sol-rings/card/042' });
  });

  it('emits 1:1 path-mapped 301s from legacy .vercel.app when CANONICAL_REDIRECT_ENABLED=true', () => {
    const base = {
      host: 'goldenchocobotracker.vercel.app',
      canonicalSiteUrl: 'https://serializedtracker.com',
      canonicalRedirectEnabled: true,
    };

    expect(resolveCanonicalRequest({ ...base, pathname: '/' })).toEqual({
      action: 'redirect',
      status: 301,
      destination: 'https://serializedtracker.com/golden-chocobo',
    });
    expect(resolveCanonicalRequest({ ...base, pathname: '/stats' })).toEqual({
      action: 'redirect',
      status: 301,
      destination: 'https://serializedtracker.com/golden-chocobo/stats',
    });
    expect(resolveCanonicalRequest({ ...base, pathname: '/card/7' })).toEqual({
      action: 'redirect',
      status: 301,
      destination: 'https://serializedtracker.com/golden-chocobo/card/07',
    });
    expect(resolveCanonicalRequest({ ...base, pathname: '/card/71' })).toEqual({
      action: 'redirect',
      status: 301,
      destination: 'https://serializedtracker.com/golden-chocobo/card/71',
    });
    expect(
      resolveCanonicalRequest({ ...base, pathname: '/submit', search: '?card=07&type=price_sale' })
    ).toEqual({
      action: 'redirect',
      status: 301,
      destination: 'https://serializedtracker.com/golden-chocobo/submit?card=07&type=price_sale',
    });
    expect(resolveCanonicalRequest({ ...base, pathname: '/hub' })).toEqual({
      action: 'redirect',
      status: 301,
      destination: 'https://serializedtracker.com/',
    });
    expect(resolveCanonicalRequest({ ...base, pathname: '/t/the-one-ring-poster/card/067' })).toEqual({
      action: 'redirect',
      status: 301,
      destination: 'https://serializedtracker.com/the-one-ring-poster/card/067',
    });
    expect(resolveCanonicalRequest({ ...base, pathname: '/api/health' })).toBeNull();
  });

  it('preserves Golden Chocobo on legacy .vercel.app before cutover flag is enabled', () => {
    const base = {
      host: 'goldenchocobotracker.vercel.app',
      canonicalSiteUrl: 'https://serializedtracker.com',
      canonicalRedirectEnabled: false,
    };

    expect(resolveCanonicalRequest({ ...base, pathname: '/' })).toEqual({
      action: 'rewrite',
      destination: '/golden-chocobo',
    });
    expect(resolveCanonicalRequest({ ...base, pathname: '/stats' })).toEqual({
      action: 'rewrite',
      destination: '/golden-chocobo/stats',
    });
    expect(resolveCanonicalRequest({ ...base, pathname: '/card/07' })).toEqual({
      action: 'rewrite',
      destination: '/golden-chocobo/card/07',
    });
    expect(resolveCanonicalRequest({ ...base, pathname: '/hub' })).toEqual({
      action: 'rewrite',
      destination: '/',
    });
  });

  it('redirects legacy /hub, /t/*, and Chocobo root aliases in 1 hop on canonical domain', () => {
    const base = {
      host: 'serializedtracker.com',
      canonicalSiteUrl: 'https://serializedtracker.com',
      canonicalRedirectEnabled: true,
    };

    expect(resolveCanonicalRequest({ ...base, pathname: '/hub' })).toEqual({
      action: 'redirect',
      status: 301,
      destination: '/',
    });
    expect(resolveCanonicalRequest({ ...base, pathname: '/t/the-one-ring-poster' })).toEqual({
      action: 'redirect',
      status: 301,
      destination: '/the-one-ring-poster',
    });
    expect(resolveCanonicalRequest({ ...base, pathname: '/card/7' })).toEqual({
      action: 'redirect',
      status: 301,
      destination: '/golden-chocobo/card/07',
    });
    expect(resolveCanonicalRequest({ ...base, pathname: '/stats' })).toEqual({
      action: 'redirect',
      status: 301,
      destination: '/golden-chocobo/stats',
    });
    expect(resolveCanonicalRequest({ ...base, pathname: '/' })).toBeNull();
    expect(resolveCanonicalRequest({ ...base, pathname: '/golden-chocobo' })).toBeNull();
  });

  it('bypasses internal, admin, API, and static asset paths', () => {
    for (const path of [
      '/admin',
      '/admin/queue',
      '/api/cards',
      '/boxes/deals',
      '/boxes/sets/fin',
      '/partners',
      '/llms.txt',
      '/images/chocobo-01.jpg',
      '/sitemap.xml',
    ]) {
      expect(
        resolveHostRoute({
          host: 'solringtracker.com',
          pathname: path,
          hubDomains,
          matchedTrackerSlug: 'lotr-sol-rings',
        })
      ).toEqual({ action: 'next' });
    }
  });
});

describe('createTrackerSchema validation & affiliate trademark rules', () => {
  it('accepts a multi-series tracker (e.g., LOTR Sol Rings)', () => {
    const res = createTrackerSchema.safeParse({
      slug: 'lotr-sol-rings',
      customDomain: 'solringtracker.com',
      name: 'LOTR Serialized Sol Rings',
      game: 'mtg',
      setName: 'Tales of Middle-earth',
      description: 'Track serialized Elven, Dwarven, and Human Sol Ring pulls and reported sales.',
      series: [
        { slug: 'elven', name: 'Elven Sol Ring', serialMin: 1, serialMax: 300, sortOrder: 0 },
        { slug: 'dwarven', name: 'Dwarven Sol Ring', serialMin: 1, serialMax: 700, sortOrder: 1 },
        { slug: 'human', name: 'Human Sol Ring', serialMin: 1, serialMax: 900, sortOrder: 2 },
      ],
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.affiliateLinksEnabled).toBe(false);
    }
  });

  it('rejects merchant trademarks in custom domains and reserved slugs', () => {
    const ebayDomain = createTrackerSchema.safeParse({
      slug: 'my-tracker',
      customDomain: 'ebay-chocobo-tracker.com',
      name: 'Bad Domain Tracker',
      setName: 'Test Set',
      description: 'Description long enough to pass validation.',
      series: [{ slug: 's1', name: 'Series 1', serialMin: 1, serialMax: 100 }],
    });
    expect(ebayDomain.success).toBe(false);

    const reservedSlug = createTrackerSchema.safeParse({
      slug: 'admin',
      name: 'Reserved Slug',
      setName: 'Test Set',
      description: 'Description long enough to pass validation.',
      series: [{ slug: 's1', name: 'Series 1', serialMin: 1, serialMax: 100 }],
    });
    expect(reservedSlug.success).toBe(false);
  });
});

describe('admin tracker endpoints enforce auth', () => {
  it('returns 401/403 when unauthorized', async () => {
    mockRequireAdmin.mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    });
    expect((await listAdminTrackers()).status).toBe(401);

    mockRequireAdmin.mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }),
    });
    const postReq = new NextRequest('http://localhost:3000/api/admin/trackers', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    expect((await createAdminTracker(postReq)).status).toBe(403);

    mockRequireAdmin.mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }),
    });
    const patchReq = new NextRequest('http://localhost:3000/api/admin/trackers/t-1', {
      method: 'PATCH',
      body: JSON.stringify({ isPublished: true }),
    });
    expect((await updateAdminTracker(patchReq, { params: Promise.resolve({ id: 't-1' }) })).status).toBe(403);
  });
});

describe('sponsor & consignment inquiry schema validation', () => {
  it('validates sponsorConfig and rejects unsafe URLs', () => {
    expect(
      sponsorConfigSchema.safeParse({
        enabled: true,
        sponsorName: 'Goldin Auctions',
        tagline: '0% seller fees on serialized MTG cards',
        ctaLabel: 'Consign Now',
        url: 'https://goldin.co',
      }).success
    ).toBe(true);

    expect(
      sponsorConfigSchema.safeParse({
        enabled: true,
        sponsorName: 'Bad Sponsor',
        tagline: 'Unsafe protocol',
        ctaLabel: 'Click',
        url: 'javascript:alert(1)',
      }).success
    ).toBe(false);
  });

  it('validates private consignment inquiries', () => {
    expect(
      consignmentInquirySchema.safeParse({
        trackerSlug: 'the-one-ring-poster',
        serialNumber: 67,
        inquiryType: 'sell_consign',
        cardCondition: 'BGS Black Label 10',
        estimatedValueBand: '$50,000+',
        contactEmail: 'collector@example.com',
        contactHandle: '@ringowner',
      }).success
    ).toBe(true);

    expect(
      consignmentInquirySchema.safeParse({
        trackerSlug: 'partners',
        inquiryType: 'sponsor_inquiry',
        cardCondition: 'Sealed Boxes Directory & Deals Sponsor Slot',
        estimatedValueBand: '$500 – $1,500 / mo',
        contactEmail: 'marketing@lgs-example.com',
      }).success
    ).toBe(true);

    expect(
      consignmentInquirySchema.safeParse({
        trackerSlug: 'the-one-ring-poster',
        contactEmail: 'not-an-email',
      }).success
    ).toBe(false);
  });
});
