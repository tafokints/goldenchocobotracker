import type { ChocoboCard } from './types';

/**
 * Mandatory site-wide affiliate disclosure combining Amazon Associates' exact verbatim statement
 * with eBay Partner Network (EPN), TCGplayer (Impact), and FTC guidelines.
 */
export const AFFILIATE_DISCLOSURE_BANNER =
  'As an Amazon Associate I earn from qualifying purchases. We also participate in the eBay Partner Network and the TCGplayer Affiliate Program, and may earn commissions from qualifying purchases made through links on this site at no extra cost to you.';

export const AFFILIATE_DISCLOSURE_SHORT =
  'Disclosure: As an Amazon Associate I earn from qualifying purchases. Links below are paid affiliate links (Amazon, TCGplayer, eBay Partner Network) and we may earn a commission on qualifying purchases at no extra cost to you.';

export interface AffiliateProductLink {
  name: string;
  merchant: 'Amazon' | 'TCGplayer' | 'eBay';
  url: string;
}

export interface TrackerSponsorConfig {
  enabled: boolean;
  sponsorName: string;
  tagline: string;
  ctaLabel: string;
  url: string;
  badgeLabel?: string;
}

export interface CommunityResourceLink {
  name: string;
  description: string;
  url: string;
}

export const DEFAULT_EPN_CAMPAIGN_ID =
  process.env.NEXT_PUBLIC_EBAY_CAMPAIGN_ID?.trim() || '5339113954';

export interface EbayAffiliateUrlOptions {
  campid?: string;
  customId?: string;
  soldOnly?: boolean;
}

/**
 * Builds an FTC-disclosed eBay Partner Network (EPN) search URL using the configured campaign ID.
 * Recognizable by `isAffiliateUrl()` via `campid` / `mkevt` params.
 */
export function buildEbayAffiliateSearchUrl(
  query: string,
  options: EbayAffiliateUrlOptions = {}
): string {
  const cleanQuery = query.trim();
  const campid = (options.campid || DEFAULT_EPN_CAMPAIGN_ID).trim();
  const url = new URL('https://www.ebay.com/sch/i.html');
  url.searchParams.set('_nkw', cleanQuery);
  if (options.soldOnly) {
    url.searchParams.set('LH_Sold', '1');
    url.searchParams.set('LH_Complete', '1');
  }
  url.searchParams.set('mkcid', '1');
  url.searchParams.set('mkrid', '711-53200-19255-0');
  url.searchParams.set('siteid', '0');
  url.searchParams.set('campid', campid);
  if (options.customId?.trim()) {
    url.searchParams.set('customid', options.customId.trim().slice(0, 64));
  }
  url.searchParams.set('toolid', '10001');
  url.searchParams.set('mkevt', '1');
  return url.toString();
}

/**
 * Wraps an active eBay item listing URL with eBay Partner Network parameters.
 * Historical completed-sale proof links should NOT be wrapped so comp provenance remains organic.
 */
export function buildEbayAffiliateItemUrl(
  rawUrl: string,
  options: Omit<EbayAffiliateUrlOptions, 'soldOnly'> = {}
): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!/(^|\.)ebay\.(com|co\.uk|de|ca|com\.au|fr)$/i.test(parsed.hostname)) {
      return null;
    }
    const campid = (options.campid || DEFAULT_EPN_CAMPAIGN_ID).trim();
    parsed.searchParams.set('mkcid', '1');
    parsed.searchParams.set('mkrid', '711-53200-19255-0');
    parsed.searchParams.set('siteid', '0');
    parsed.searchParams.set('campid', campid);
    if (options.customId?.trim()) {
      parsed.searchParams.set('customid', options.customId.trim().slice(0, 64));
    }
    parsed.searchParams.set('toolid', '10001');
    parsed.searchParams.set('mkevt', '1');
    return parsed.toString();
  } catch {
    return null;
  }
}

export function findPrimaryAffiliateLink(
  links: AffiliateProductLink[],
  preferredMerchant?: AffiliateProductLink['merchant']
): AffiliateProductLink | null {
  if (!links || links.length === 0) return null;
  if (preferredMerchant) {
    const match = links.find((l) => l.merchant === preferredMerchant && isSafeHttpUrl(l.url));
    if (match) return match;
  }
  return links.find((l) => isSafeHttpUrl(l.url)) ?? null;
}

export const FEATURED_AFFILIATE_LINKS: AffiliateProductLink[] = [
  {
    name: "Final Fantasy Collector's Boxes",
    merchant: 'Amazon',
    url: 'https://amzn.to/4kAIv6n',
  },
  {
    name: 'Final Fantasy Boxes & Singles',
    merchant: 'TCGplayer',
    url: 'https://partner.tcgplayer.com/WyLbG3',
  },
  {
    name: 'MTG Final Fantasy Listings',
    merchant: 'eBay',
    url: 'https://ebay.us/MZ8psC',
  },
];

/**
 * Non-affiliate friend / community links kept visually separate from commercial affiliate links.
 */
export const COMMUNITY_RESOURCE_LINKS: CommunityResourceLink[] = [
  {
    name: 'Magic: The Gathering Deck Builder',
    description: 'Community tool built by a friend (non-affiliate link)',
    url: 'https://bit.ly/4kqjKd6',
  },
];

const MARKETPLACE_HOST_PATTERNS = [
  /(^|\.)ebay\.com$/i,
  /(^|\.)ebay\.us$/i,
  /(^|\.)ebay\.co\.uk$/i,
  /(^|\.)ebay\.de$/i,
  /(^|\.)ebay\.ca$/i,
  /(^|\.)ebay\.com\.au$/i,
  /(^|\.)ebay\.fr$/i,
  /(^|\.)ebay\.jp$/i,
  /(^|\.)amzn\.to$/i,
  /(^|\.)amazon\./i,
  /(^|\.)tcgplayer\.com$/i,
  /(^|\.)goldin\.co$/i,
  /(^|\.)fanaticscollect\.com$/i,
  /(^|\.)pwccmarketplace\.com$/i,
  /(^|\.)ha\.com$/i,
  /(^|\.)whatnot\.com$/i,
];

const MARKETPLACE_LABEL_RULES: ReadonlyArray<{ pattern: RegExp; label: string }> = [
  { pattern: /(^|\.)goldin\.co$/i, label: 'Goldin' },
  { pattern: /(^|\.)fanaticscollect\.com$/i, label: 'Fanatics Collect' },
  { pattern: /(^|\.)pwccmarketplace\.com$/i, label: 'Fanatics Collect' },
  { pattern: /(^|\.)ha\.com$/i, label: 'Heritage' },
  { pattern: /(^|\.)whatnot\.com$/i, label: 'Whatnot' },
  { pattern: /(^|\.)ebay\.(com|us|co\.uk|de|ca|com\.au|fr|jp)$/i, label: 'eBay' },
  { pattern: /(^|\.)tcgplayer\.com$/i, label: 'TCGplayer' },
  { pattern: /(^|\.)(amzn\.to|amazon\.)/i, label: 'Amazon' },
];

const AFFILIATE_HOST_PATTERNS = [
  /(^|\.)ebay\.us$/i,
  /(^|\.)amzn\.to$/i,
  /^partner\.tcgplayer\.com$/i,
];

const AFFILIATE_PARAM_KEYS = ['campid', 'mkevt', 'mkcid', 'tag'];

export function inferMarketplaceLabel(rawUrl?: string | null, fallback?: string): string {
  const defaultLabel = fallback?.trim() || 'Marketplace';
  if (!rawUrl) return defaultLabel;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return defaultLabel;
    }
    for (const rule of MARKETPLACE_LABEL_RULES) {
      if (rule.pattern.test(parsed.hostname)) {
        return rule.label;
      }
    }
    return defaultLabel;
  } catch {
    return defaultLabel;
  }
}

export function isAffiliateUrl(rawUrl?: string | null): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (AFFILIATE_HOST_PATTERNS.some((pattern) => pattern.test(parsed.hostname))) {
      return true;
    }
    return AFFILIATE_PARAM_KEYS.some((key) => parsed.searchParams.has(key));
  } catch {
    return false;
  }
}

export function isMarketplaceUrl(rawUrl?: string | null): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (MARKETPLACE_HOST_PATTERNS.some((pattern) => pattern.test(parsed.hostname))) {
      return true;
    }
    return isAffiliateUrl(rawUrl);
  } catch {
    return false;
  }
}

export function isSafeHttpUrl(rawUrl?: string | null): rawUrl is string {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export interface ResolvedCardLinks {
  pullSourceUrl: string | null;
  marketplaceUrl: string | null;
  marketplaceLabel: string;
  isMarketplaceAffiliate: boolean;
}

/**
 * Separates pull-proof links from commercial marketplace links, including backward-compatible
 * classification of legacy `card.link` records stored in Redis.
 */
export function resolveCardLinks(card: Pick<ChocoboCard, 'link' | 'sourceUrl' | 'marketplaceUrl' | 'marketplaceLabel'>): ResolvedCardLinks {
  const explicitSource = isSafeHttpUrl(card.sourceUrl) ? card.sourceUrl : null;
  const explicitMarketplace = isSafeHttpUrl(card.marketplaceUrl) ? card.marketplaceUrl : null;

  let pullSourceUrl = explicitSource;
  let marketplaceUrl = explicitMarketplace;

  if (isSafeHttpUrl(card.link)) {
    if (isMarketplaceUrl(card.link)) {
      if (!marketplaceUrl) {
        marketplaceUrl = card.link;
      }
    } else if (!pullSourceUrl) {
      pullSourceUrl = card.link;
    }
  }

  const marketplaceLabel =
    card.marketplaceLabel?.trim() ||
    (marketplaceUrl ? inferMarketplaceLabel(marketplaceUrl) : 'Marketplace');

  return {
    pullSourceUrl,
    marketplaceUrl,
    marketplaceLabel,
    isMarketplaceAffiliate: isAffiliateUrl(marketplaceUrl),
  };
}
