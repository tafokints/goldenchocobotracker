import { z } from 'zod';
import { safeHttpUrlSchema } from '@/lib/validation';

export interface HostRouteDecision {
  action: 'next' | 'rewrite' | 'redirect';
  destination?: string;
  status?: 301 | 308;
}

const BYPASS_PREFIXES = [
  '/_next',
  '/api',
  '/admin',
  '/boxes',
  '/partners',
  '/llms.txt',
  '/icons',
  '/images',
  '/privacy',
  '/methodology',
  '/robots.txt',
  '/sitemap.xml',
  '/manifest.json',
  '/browserconfig.xml',
  '/favicon.ico',
];

export const RESERVED_TRACKER_SLUGS = new Set([
  'admin',
  'api',
  'boxes',
  'browserconfig.xml',
  'card',
  'favicon.ico',
  'feed.xml',
  'hub',
  'icons',
  'images',
  'llms.txt',
  'manifest.json',
  'methodology',
  'partners',
  'privacy',
  'robots.txt',
  'sitemap.xml',
  'stats',
  'submit',
  't',
  'wp-admin',
  'wp-login',
]);

export const LEGACY_VERCEL_HOSTS = new Set([
  'goldenchocobotracker.vercel.app',
  'goldenchocobotracker.com',
]);

export function isValidTrackerSlug(slug: string | null | undefined): boolean {
  if (!slug) return false;
  const clean = slug.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(clean)) return false;
  return !RESERVED_TRACKER_SLUGS.has(clean);
}

export function normalizeHost(rawHost: string | null | undefined): string {
  if (!rawHost) return '';
  return rawHost
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, '')
    .replace(/^www\./, '');
}

export function parseHubDomains(raw?: string): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((d) => normalizeHost(d))
      .filter(Boolean)
  );
}

export function parseStaticDomainMap(raw?: string): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, string> = {};
    for (const [domain, slug] of Object.entries(parsed)) {
      if (typeof slug === 'string' && isValidTrackerSlug(slug)) {
        clean[normalizeHost(domain)] = slug;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function shouldBypassMiddleware(pathname: string): boolean {
  if (BYPASS_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`) || pathname.startsWith(prefix))) {
    return true;
  }
  // Skip direct static file requests with extensions (e.g., .png, .jpg, .svg, .ico, .xml, .txt)
  if (/\.[a-z0-9]{2,5}$/i.test(pathname)) {
    return true;
  }
  return false;
}

function padLegacyChocoboSerial(raw: string): string {
  if (/^[1-9]$/.test(raw)) {
    return `0${raw}`;
  }
  return raw;
}

/**
 * Resolves 1:1 path-mapped 301 consolidation redirects from legacy `goldenchocobotracker.vercel.app`
 * to the canonical `.com` domain, plus clean root-slug 301s (`/hub` -> `/`, `/t/*` -> `/*`,
 * legacy Chocobo `/stats`, `/submit`, `/card/:id` -> `/golden-chocobo/...`).
 *
 * Pre-cutover (`canonicalRedirectEnabled === false`), keeps `goldenchocobotracker.vercel.app`
 * transparently serving Golden Chocobo via internal rewrites so production sees zero disruption
 * until DNS/TLS cutover is verified and `CANONICAL_REDIRECT_ENABLED=true` is flipped.
 */
export function resolveCanonicalRequest(input: {
  host: string | null | undefined;
  pathname: string;
  search?: string;
  canonicalSiteUrl: string;
  canonicalRedirectEnabled: boolean;
  defaultTrackerSlug?: string;
}): HostRouteDecision | null {
  const {
    pathname,
    search = '',
    canonicalSiteUrl,
    canonicalRedirectEnabled,
    defaultTrackerSlug = 'golden-chocobo',
  } = input;
  const host = normalizeHost(input.host);
  const cleanSiteUrl = canonicalSiteUrl.replace(/\/+$/, '');
  let canonicalHost = '';
  try {
    canonicalHost = normalizeHost(new URL(cleanSiteUrl).hostname);
  } catch {
    canonicalHost = '';
  }

  // Never interfere with Next internals or API/health/auth routes
  if (pathname.startsWith('/_next') || pathname === '/api' || pathname.startsWith('/api/')) {
    return null;
  }

  const isLegacyHost = Boolean(host && LEGACY_VERCEL_HOSTS.has(host));

  // 1. Post-cutover 1:1 path-mapped 301 consolidation from legacy .vercel.app -> canonical .com
  if (
    canonicalRedirectEnabled &&
    isLegacyHost &&
    canonicalHost &&
    host !== canonicalHost
  ) {
    // Allow static icons/images/robots to still serve if fetched directly, while redirecting all pages & feeds
    if (
      pathname.startsWith('/icons/') ||
      pathname.startsWith('/images/') ||
      pathname === '/favicon.ico' ||
      pathname === '/robots.txt'
    ) {
      return null;
    }

    let mappedPath: string;
    if (pathname === '/') {
      mappedPath = `/${defaultTrackerSlug}`;
    } else if (pathname === '/hub' || pathname === '/hub/' || pathname === '/t' || pathname === '/t/') {
      mappedPath = '/';
    } else if (pathname.startsWith('/t/')) {
      mappedPath = pathname.slice(2) || '/';
    } else if (pathname === '/stats') {
      mappedPath = `/${defaultTrackerSlug}/stats`;
    } else if (pathname === '/submit') {
      mappedPath = `/${defaultTrackerSlug}/submit`;
    } else if (pathname.startsWith('/card/')) {
      const rest = pathname.slice('/card/'.length).replace(/\/+$/, '');
      mappedPath = rest
        ? `/${defaultTrackerSlug}/card/${padLegacyChocoboSerial(rest)}`
        : `/${defaultTrackerSlug}`;
    } else {
      mappedPath = pathname;
    }

    return {
      action: 'redirect',
      status: 301,
      destination: `${cleanSiteUrl}${mappedPath}${search}`,
    };
  }

  // 2. Pre-cutover legacy host preservation (zero downtime on goldenchocobotracker.vercel.app before flip)
  if (!canonicalRedirectEnabled && isLegacyHost) {
    if (pathname === '/') {
      return { action: 'rewrite', destination: `/${defaultTrackerSlug}` };
    }
    if (pathname === '/stats') {
      return { action: 'rewrite', destination: `/${defaultTrackerSlug}/stats` };
    }
    if (pathname === '/submit') {
      return { action: 'rewrite', destination: `/${defaultTrackerSlug}/submit` };
    }
    if (pathname.startsWith('/card/')) {
      const rest = pathname.slice('/card/'.length).replace(/\/+$/, '');
      if (/^[1-9]$/.test(rest)) {
        return { action: 'redirect', status: 301, destination: `/card/0${rest}${search}` };
      }
      return { action: 'rewrite', destination: `/${defaultTrackerSlug}/card/${rest}` };
    }
    if (pathname === '/hub' || pathname === '/hub/') {
      return { action: 'rewrite', destination: '/' };
    }
    if (pathname === '/t' || pathname === '/t/') {
      return { action: 'redirect', status: 301, destination: `/${search}` };
    }
    if (pathname.startsWith('/t/')) {
      const stripped = pathname.slice(2) || '/';
      return { action: 'redirect', status: 301, destination: `${stripped}${search}` };
    }
    return null;
  }

  // 3. Canonical host / localhost / preview: 1-hop 301s from legacy /hub, /t/*, and root Chocobo aliases
  if (pathname === '/hub' || pathname === '/hub/' || pathname === '/t' || pathname === '/t/') {
    return { action: 'redirect', status: 301, destination: `/${search}` };
  }
  if (pathname.startsWith('/t/')) {
    const stripped = pathname.slice(2) || '/';
    return { action: 'redirect', status: 301, destination: `${stripped}${search}` };
  }
  if (pathname === '/stats') {
    return { action: 'redirect', status: 301, destination: `/${defaultTrackerSlug}/stats${search}` };
  }
  if (pathname === '/submit') {
    return { action: 'redirect', status: 301, destination: `/${defaultTrackerSlug}/submit${search}` };
  }
  if (pathname.startsWith('/card/')) {
    const rest = pathname.slice('/card/'.length).replace(/\/+$/, '');
    const target = rest
      ? `/${defaultTrackerSlug}/card/${padLegacyChocoboSerial(rest)}`
      : `/${defaultTrackerSlug}`;
    return { action: 'redirect', status: 301, destination: `${target}${search}` };
  }

  return null;
}

/**
 * Pure hostname-to-route resolver used by Next.js Edge Middleware and unit tests.
 * - Hub domains (`NEXT_PUBLIC_HUB_DOMAINS`) serve native `/` directly.
 * - Custom single-tracker domains rewrite `/`, `/stats`, `/submit`, `/card/[id]` to `/[trackerSlug]...`.
 */
export function resolveHostRoute(input: {
  host: string | null | undefined;
  pathname: string;
  hubDomains: Set<string>;
  matchedTrackerSlug: string | null;
  defaultTrackerSlug?: string;
}): HostRouteDecision {
  const { pathname, hubDomains, matchedTrackerSlug } = input;
  const host = normalizeHost(input.host);

  if (!host || shouldBypassMiddleware(pathname)) {
    return { action: 'next' };
  }

  if (hubDomains.has(host)) {
    return { action: 'next' };
  }

  if (matchedTrackerSlug && isValidTrackerSlug(matchedTrackerSlug)) {
    // Avoid double-prefixing if pathname already starts with /<matchedTrackerSlug>
    if (
      pathname === `/${matchedTrackerSlug}` ||
      pathname.startsWith(`/${matchedTrackerSlug}/`)
    ) {
      return { action: 'next' };
    }
    const suffix = pathname === '/' ? '' : pathname;
    return {
      action: 'rewrite',
      destination: `/${matchedTrackerSlug}${suffix}`,
    };
  }

  return { action: 'next' };
}

const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a 6-digit hex code like #D6A73D');

export const seriesInputSchema = z
  .object({
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .min(2)
      .max(60)
      .regex(/^[a-z0-9-]+$/, 'Series slug may only contain lowercase letters, numbers, and hyphens'),
    name: z.string().trim().min(2).max(100),
    serialMin: z.coerce.number().int().min(1).max(100_000).default(1),
    serialMax: z.coerce.number().int().min(1).max(100_000),
    sortOrder: z.coerce.number().int().min(0).max(999).default(0),
  })
  .refine((s) => s.serialMax >= s.serialMin, {
    message: 'Serial max must be greater than or equal to serial min',
    path: ['serialMax'],
  });

export const affiliateLinkInputSchema = z.object({
  name: z.string().trim().min(2).max(100),
  merchant: z.enum(['Amazon', 'TCGplayer', 'eBay']),
  url: safeHttpUrlSchema,
});

export const sponsorConfigSchema = z.object({
  enabled: z.boolean().default(false),
  sponsorName: z.string().trim().min(2).max(80),
  tagline: z.string().trim().min(4).max(180),
  ctaLabel: z.string().trim().min(2).max(50),
  url: safeHttpUrlSchema,
  badgeLabel: z.string().trim().max(60).optional(),
});

export const communityLinkInputSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().min(2).max(160),
  url: safeHttpUrlSchema,
});

export const consignmentInquirySchema = z.object({
  trackerSlug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/),
  seriesSlug: z
    .string()
    .trim()
    .toLowerCase()
    .max(60)
    .regex(/^[a-z0-9-]*$/)
    .optional(),
  serialNumber: z.coerce.number().int().min(1).max(100_000).optional().nullable(),
  inquiryType: z
    .enum(['sell_consign', 'grading_concierge', 'insurance_dossier', 'sponsor_inquiry'])
    .default('sell_consign'),
  cardCondition: z.string().trim().min(2).max(80).default('Ungraded / Raw'),
  estimatedValueBand: z.string().trim().max(60).optional(),
  contactEmail: z.string().trim().email('Please provide a valid email address').max(160),
  contactHandle: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(1200).optional(),
  turnstileToken: z.string().trim().optional(),
  website: z.string().max(120).optional(), // Honeypot field
});

export const consignmentInquiryPatchSchema = z.object({
  status: z.enum(['new', 'contacted', 'referred', 'closed']).optional(),
  adminNote: z.string().trim().max(600).nullable().optional(),
});

export const createTrackerSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/, 'Tracker slug may only contain lowercase letters, numbers, and hyphens')
    .refine((s) => !RESERVED_TRACKER_SLUGS.has(s), 'This slug is reserved'),
  customDomain: z
    .string()
    .trim()
    .toLowerCase()
    .max(120)
    .optional()
    .transform((v) => (v ? normalizeHost(v) : undefined))
    .refine(
      (v) => !v || (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(v) && !/(ebay|amazon|tcgplayer)/i.test(v)),
      'Custom domain must be a valid hostname and must not contain merchant trademarks (ebay, amazon, tcgplayer)'
    ),
  name: z.string().trim().min(2).max(100),
  game: z.enum(['mtg', 'pokemon', 'one-piece', 'lorcana', 'sports', 'other']).default('mtg'),
  setName: z.string().trim().min(2).max(120),
  description: z.string().trim().min(10).max(400),
  themeConfig: z
    .object({
      accentHex: hexColorSchema.default('#D6A73D'),
      bgHex: hexColorSchema.default('#201A15'),
      fgHex: hexColorSchema.default('#FFF8F0'),
    })
    .default({ accentHex: '#D6A73D', bgHex: '#201A15', fgHex: '#FFF8F0' }),
  affiliateLinksEnabled: z.boolean().default(false),
  isPublished: z.boolean().default(true),
  affiliateConfig: z.array(affiliateLinkInputSchema).max(12).default([]),
  sponsorConfig: sponsorConfigSchema.nullable().optional(),
  communityLinks: z.array(communityLinkInputSchema).max(12).default([]),
  series: z.array(seriesInputSchema).min(1, 'At least one series is required').max(50),
});

export const updateTrackerSchema = createTrackerSchema.partial().omit({ slug: true, series: true }).extend({
  addSeries: z.array(seriesInputSchema).max(20).optional(),
});
