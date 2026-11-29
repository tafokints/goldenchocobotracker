import { NextRequest, NextResponse } from 'next/server';
import {
  normalizeHost,
  parseHubDomains,
  parseStaticDomainMap,
  resolveHostRoute,
  shouldBypassMiddleware,
} from '@/lib/routing';

const PRIMARY_DEFAULT_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  'goldenchocobotracker.vercel.app',
  'goldenchocobotracker.com',
]);

function withRouteHeaders(request: NextRequest, extra: Record<string, string>): Headers {
  const requestHeaders = new Headers(request.headers);
  // Strip any client-supplied internal routing headers before setting authoritative values
  requestHeaders.delete('x-tracker-route');
  requestHeaders.delete('x-tracker-custom-domain');
  requestHeaders.delete('x-hub-route');
  requestHeaders.delete('x-hub-custom-domain');

  for (const [key, value] of Object.entries(extra)) {
    requestHeaders.set(key, value);
  }
  return requestHeaders;
}

function rewriteWithHeaders(request: NextRequest, destination: string): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = destination;

  const extra: Record<string, string> = {};
  if (destination === '/t' || destination.startsWith('/t/')) {
    extra['x-tracker-route'] = '1';
    extra['x-tracker-custom-domain'] = '1';
  } else if (destination === '/hub' || destination.startsWith('/hub/')) {
    extra['x-hub-route'] = '1';
    extra['x-hub-custom-domain'] = '1';
  }

  return NextResponse.rewrite(url, {
    request: { headers: withRouteHeaders(request, extra) },
  });
}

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
    if (typeof data.result === 'string' && /^[a-z0-9-]+$/.test(data.result)) {
      return data.result;
    }
    return null;
  } catch {
    return null;
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Tag direct /t/* and /hub routes before bypass check so RootLayout & DefaultSiteChrome
  // know the authoritative route shell on SSR with zero flash or double chrome.
  if (pathname === '/t' || pathname.startsWith('/t/')) {
    return NextResponse.next({
      request: { headers: withRouteHeaders(request, { 'x-tracker-route': '1' }) },
    });
  }

  if (pathname === '/hub' || pathname.startsWith('/hub/')) {
    return NextResponse.next({
      request: { headers: withRouteHeaders(request, { 'x-hub-route': '1' }) },
    });
  }

  if (shouldBypassMiddleware(pathname)) {
    return NextResponse.next({
      request: { headers: withRouteHeaders(request, {}) },
    });
  }

  const rawHost = request.headers.get('x-forwarded-host') || request.headers.get('host');
  const host = normalizeHost(rawHost);

  if (!host) {
    return NextResponse.next({
      request: { headers: withRouteHeaders(request, {}) },
    });
  }

  const hubDomains = parseHubDomains(process.env.NEXT_PUBLIC_HUB_DOMAINS);

  // Fast path: default Golden Chocobo hosts and local dev never incur a Redis lookup
  if (!hubDomains.has(host) && (PRIMARY_DEFAULT_HOSTS.has(host) || host.endsWith('.vercel.app'))) {
    const staticMap = parseStaticDomainMap(process.env.CUSTOM_DOMAIN_MAP);
    const matched = staticMap[host] ?? null;
    const decision = resolveHostRoute({ host, pathname, hubDomains, matchedTrackerSlug: matched });
    if (decision.action === 'rewrite' && decision.destination) {
      return rewriteWithHeaders(request, decision.destination);
    }
    return NextResponse.next({
      request: { headers: withRouteHeaders(request, {}) },
    });
  }

  let matchedTrackerSlug: string | null = null;
  if (!hubDomains.has(host)) {
    const staticMap = parseStaticDomainMap(process.env.CUSTOM_DOMAIN_MAP);
    matchedTrackerSlug = staticMap[host] ?? (await lookupCustomDomainInRedis(host));
  }

  const decision = resolveHostRoute({
    host,
    pathname,
    hubDomains,
    matchedTrackerSlug,
  });

  if (decision.action === 'rewrite' && decision.destination) {
    return rewriteWithHeaders(request, decision.destination);
  }

  return NextResponse.next({
    request: { headers: withRouteHeaders(request, {}) },
  });
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
