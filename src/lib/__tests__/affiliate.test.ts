import { describe, expect, it } from 'vitest';
import {
  AFFILIATE_DISCLOSURE_BANNER,
  AFFILIATE_DISCLOSURE_SHORT,
  COMMUNITY_RESOURCE_LINKS,
  FEATURED_AFFILIATE_LINKS,
  isAffiliateUrl,
  isMarketplaceUrl,
  resolveCardLinks,
} from '@/lib/affiliate';

describe('affiliate compliance helpers', () => {
  it('contains mandatory verbatim Amazon Associates disclosure alongside EPN and TCGplayer', () => {
    const requiredAmazonStatement = 'As an Amazon Associate I earn from qualifying purchases.';
    expect(AFFILIATE_DISCLOSURE_BANNER).toContain(requiredAmazonStatement);
    expect(AFFILIATE_DISCLOSURE_BANNER).toContain('eBay Partner Network');
    expect(AFFILIATE_DISCLOSURE_BANNER).toContain('TCGplayer');
    expect(AFFILIATE_DISCLOSURE_SHORT).toContain(requiredAmazonStatement);
  });

  it('separates friend community links from commercial affiliate links', () => {
    expect(FEATURED_AFFILIATE_LINKS.every((l) => l.url !== 'https://bit.ly/4kqjKd6')).toBe(true);
    expect(COMMUNITY_RESOURCE_LINKS.some((l) => l.url === 'https://bit.ly/4kqjKd6')).toBe(true);
  });

  it('classifies legacy eBay EPN card links as affiliate marketplace links', () => {
    const resolved = resolveCardLinks({
      link: 'https://www.ebay.com/itm/406051967653?campid=5339113954&mkevt=1',
    });
    expect(resolved.pullSourceUrl).toBeNull();
    expect(resolved.marketplaceUrl).toContain('ebay.com');
    expect(resolved.marketplaceLabel).toBe('eBay');
    expect(resolved.isMarketplaceAffiliate).toBe(true);
  });

  it('does not falsely tag plain eBay or TCGplayer marketplace URLs as paid affiliate links', () => {
    const plainEbay = 'https://www.ebay.com/itm/186699476309';
    expect(isAffiliateUrl(plainEbay)).toBe(false);
    expect(isMarketplaceUrl(plainEbay)).toBe(true);

    const resolvedLegacy = resolveCardLinks({ link: plainEbay });
    expect(resolvedLegacy.pullSourceUrl).toBeNull();
    expect(resolvedLegacy.marketplaceUrl).toBe(plainEbay);
    expect(resolvedLegacy.marketplaceLabel).toBe('eBay');
    expect(resolvedLegacy.isMarketplaceAffiliate).toBe(false);

    const resolvedExplicit = resolveCardLinks({
      marketplaceUrl: plainEbay,
      marketplaceLabel: 'eBay',
    });
    expect(resolvedExplicit.marketplaceUrl).toBe(plainEbay);
    expect(resolvedExplicit.isMarketplaceAffiliate).toBe(false);

    expect(isAffiliateUrl('https://www.tcgplayer.com/product/529123')).toBe(false);
    expect(isMarketplaceUrl('https://www.tcgplayer.com/product/529123')).toBe(true);
    expect(isAffiliateUrl('https://www.amazon.com/dp/B000000001')).toBe(false);
    expect(isMarketplaceUrl('https://www.amazon.com/dp/B000000001')).toBe(true);
  });

  it('recognizes true affiliate redirect hosts and tracked query parameters', () => {
    expect(isAffiliateUrl('https://ebay.us/MZ8psC')).toBe(true);
    expect(isAffiliateUrl('https://amzn.to/4kAIv6n')).toBe(true);
    expect(isAffiliateUrl('https://partner.tcgplayer.com/WyLbG3')).toBe(true);
    expect(isAffiliateUrl('https://www.amazon.com/dp/B000000001?tag=chocobo-20')).toBe(true);
    expect(isAffiliateUrl('https://www.ebay.com/itm/186699476309?campid=5339113954')).toBe(true);
  });

  it('classifies Instagram pull links as non-affiliate pull sources', () => {
    const resolved = resolveCardLinks({
      link: 'https://www.instagram.com/p/DLJPL2WviUe/',
    });
    expect(resolved.pullSourceUrl).toBe('https://www.instagram.com/p/DLJPL2WviUe/');
    expect(resolved.marketplaceUrl).toBeNull();
    expect(resolved.isMarketplaceAffiliate).toBe(false);
  });

  it('strips unsafe javascript: links defensively', () => {
    expect(isAffiliateUrl('javascript:alert(1)')).toBe(false);
    const resolved = resolveCardLinks({
      link: 'javascript:alert(1)',
      sourceUrl: 'javascript:alert(2)',
      marketplaceUrl: 'javascript:alert(3)',
    });
    expect(resolved.pullSourceUrl).toBeNull();
    expect(resolved.marketplaceUrl).toBeNull();
  });
});
