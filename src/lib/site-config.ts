const DEFAULT_SITE_URL = 'https://goldenchocobotracker.vercel.app';

export const SITE_BRAND_NAME = 'Serialized Tracker';

/**
 * Returns the canonical public base URL without a trailing slash.
 * Set `NEXT_PUBLIC_SITE_URL=https://serializedtracker.com` in Vercel during custom-domain cutover.
 */
export function getSiteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  return DEFAULT_SITE_URL;
}

export function getCanonicalHost(): string {
  try {
    return new URL(getSiteUrl()).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return 'goldenchocobotracker.vercel.app';
  }
}

export function isCanonicalRedirectEnabled(): boolean {
  return process.env.CANONICAL_REDIRECT_ENABLED?.trim().toLowerCase() === 'true';
}
