import { NextRequest, NextResponse } from 'next/server';
import {
  isValidTrackerSlug,
  LEGACY_VERCEL_HOSTS,
  normalizeHost,
  parseHubDomains,
  parseStaticDomainMap,
  resolveCanonicalRequest,
  resolveHostRoute,
  shouldBypassMiddleware,
} from '@/lib/routing';
import { getSiteUrl, isCanonicalRedirectEnabled } from '@/lib/site-config';

const PRIMARY_LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

async function lookupCustomDomainInRedis(host: string): Promise<string | null> {
  const baseUrl = (
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.KV_REST_API_URL ||
    ''
  ).replace(/\/+$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  if (!baseUrl || !token) return null;

  try {
    const key = encodeURIComponent(`tracker:domain:${host}`);
    const res = await fetch(`${baseUrl}/get/${key}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { result?: unknown };
    if (typeof data.result === 'string' && isValidTrackerSlug(data.result)) {
      return data.result;
    }
    return null;
  } catch {
    return null;
  }
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const rawHost = request.headers.get('x-forwarded-host') || request.headers.get('host');
  const host = normalizeHost(rawHost);

  const canonicalSiteUrl = getSiteUrl();
  const canonicalRedirectEnabled = isCanonicalRedirectEnabled();

  // 1. Canonical domain consolidation (legacy .vercel.app 1:1 301s or pre-cutover rewrites)
  //    plus root-slug 301s (/hub -> /, /t/* -> /*, legacy /stats, /submit, /card/:id -> /golden-chocobo/*)
  const migrationDecision = resolveCanonicalRequest({
    host,
    pathname,
    search,
    canonicalSiteUrl,
    canonicalRedirectEnabled,
  });

  if (migrationDecision) {
    if (migrationDecision.action === 'redirect' && migrationDecision.destination) {
      const targetUrl = /^https?:\/\//i.test(migrationDecision.destination)
        ? migrationDecision.destination
        : new URL(migrationDecision.destination, request.url);
      return NextResponse.redirect(targetUrl, migrationDecision.status ?? 301);
    }
    if (migrationDecision.action === 'rewrite' && migrationDecision.destination) {
      const url = request.nextUrl.clone();
      url.pathname = migrationDecision.destination;
      return NextResponse.rewrite(url);
    }
  }

  if (!host || shouldBypassMiddleware(pathname)) {
    return NextResponse.next();
  }

  const hubDomains = parseHubDomains(process.env.NEXT_PUBLIC_HUB_DOMAINS);
  let canonicalHost = '';
  try {
    canonicalHost = normalizeHost(new URL(canonicalSiteUrl).hostname);
  } catch {
    canonicalHost = '';
  }

  // Fast path: canonical hub host, localhost, legacy vercel host, or preview deployments never hit Redis
  if (
    hubDomains.has(host) ||
    host === canonicalHost ||
    PRIMARY_LOCAL_HOSTS.has(host) ||
    LEGACY_VERCEL_HOSTS.has(host) ||
    host.endsWith('.vercel.app')
  ) {
    const staticMap = parseStaticDomainMap(process.env.CUSTOM_DOMAIN_MAP);
    const matched = staticMap[host] ?? null;
    const decision = resolveHostRoute({ host, pathname, hubDomains, matchedTrackerSlug: matched });
    if (decision.action === 'rewrite' && decision.destination) {
      const url = request.nextUrl.clone();
      url.pathname = decision.destination;
      return NextResponse.rewrite(url);
    }
    return NextResponse.next();
  }

  // Custom single-tracker domain resolution (static map or Redis cache)
  const staticMap = parseStaticDomainMap(process.env.CUSTOM_DOMAIN_MAP);
  const matchedTrackerSlug = staticMap[host] ?? (await lookupCustomDomainInRedis(host));
  const decision = resolveHostRoute({
    host,
    pathname,
    hubDomains,
    matchedTrackerSlug,
  });

  if (decision.action === 'rewrite' && decision.destination) {
    const url = request.nextUrl.clone();
    url.pathname = decision.destination;
    return NextResponse.rewrite(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
