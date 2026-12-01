import { describe, expect, it } from 'vitest';
import {
  AFFILIATE_DISCLOSURE_BANNER,
  AFFILIATE_DISCLOSURE_SHORT,
  buildEbayAffiliateItemUrl,
  buildEbayAffiliateSearchUrl,
  COMMUNITY_RESOURCE_LINKS,
  FEATURED_AFFILIATE_LINKS,
  findPrimaryAffiliateLink,
  getAffiliateDisclosureBanner,
  getAffiliateDisclosureShort,
  inferMarketplaceLabel,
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

  it('recognizes Goldin, Fanatics Collect/PWCC, Heritage, Whatnot, and international eBay as non-affiliate marketplaces', () => {
    const cases: Array<{ url: string; label: string }> = [
      { url: 'https://goldin.co/item/the-one-ring-poster-016', label: 'Goldin' },
      { url: 'https://www.fanaticscollect.com/weekly/123456', label: 'Fanatics Collect' },
      { url: 'https://www.pwccmarketplace.com/items/4123456', label: 'Fanatics Collect' },
      { url: 'https://comics.ha.com/itm/trading-cards/the-one-ring/a/12345', label: 'Heritage' },
      { url: 'https://www.ha.com/itm/999', label: 'Heritage' },
      { url: 'https://www.whatnot.com/listing/abc123', label: 'Whatnot' },
      { url: 'https://www.ebay.co.uk/itm/1234567890', label: 'eBay' },
      { url: 'https://www.ebay.de/itm/1234567890', label: 'eBay' },
      { url: 'https://www.ebay.ca/itm/1234567890', label: 'eBay' },
      { url: 'https://www.ebay.com.au/itm/1234567890', label: 'eBay' },
      { url: 'https://www.ebay.fr/itm/1234567890', label: 'eBay' },
      { url: 'https://www.ebay.jp/itm/1234567890', label: 'eBay' },
    ];

    for (const { url, label } of cases) {
      expect(isMarketplaceUrl(url)).toBe(true);
      expect(isAffiliateUrl(url)).toBe(false);
      expect(inferMarketplaceLabel(url)).toBe(label);

      const resolved = resolveCardLinks({ link: url });
      expect(resolved.pullSourceUrl).toBeNull();
      expect(resolved.marketplaceUrl).toBe(url);
      expect(resolved.marketplaceLabel).toBe(label);
      expect(resolved.isMarketplaceAffiliate).toBe(false);
    }

    // International eBay with EPN tracking params still registers as affiliate
    const trackedUk = 'https://www.ebay.co.uk/itm/1234567890?campid=5339113954';
    expect(isMarketplaceUrl(trackedUk)).toBe(true);
    expect(isAffiliateUrl(trackedUk)).toBe(true);
    expect(inferMarketplaceLabel(trackedUk)).toBe('eBay');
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

  it('builds FTC-identifiable eBay Partner Network (EPN) search & item URLs', () => {
    const searchUrl = buildEbayAffiliateSearchUrl('MTG The One Ring Poster /100', {
      campid: '5339113954',
      customId: 'one-ring-hero',
      soldOnly: true,
    });
    expect(searchUrl).toContain('campid=5339113954');
    expect(searchUrl).toContain('mkevt=1');
    expect(searchUrl).toContain('customid=one-ring-hero');
    expect(searchUrl).toContain('LH_Sold=1');
    expect(isAffiliateUrl(searchUrl)).toBe(true);
    expect(isMarketplaceUrl(searchUrl)).toBe(true);

    const wrappedItem = buildEbayAffiliateItemUrl('https://www.ebay.com/itm/186699476309', {
      campid: '5339113954',
    });
    expect(wrappedItem).toContain('campid=5339113954');
    expect(isAffiliateUrl(wrappedItem)).toBe(true);
    expect(buildEbayAffiliateItemUrl('https://goldin.co/item/123')).toBeNull();
    expect(buildEbayAffiliateItemUrl('javascript:alert(1)')).toBeNull();

    const primary = findPrimaryAffiliateLink(
      [
        { name: 'Box', merchant: 'Amazon', url: 'https://amzn.to/4kAIv6n' },
        { name: 'Active', merchant: 'eBay', url: searchUrl },
      ],
      'eBay'
    );
    expect(primary?.merchant).toBe('eBay');
    expect(primary?.url).toBe(searchUrl);

    // Merchant-accurate disclosures omit Amazon boilerplate on eBay-only trackers
    const ebayOnlyBanner = getAffiliateDisclosureBanner(['eBay']);
    expect(ebayOnlyBanner).toContain('eBay Partner Network');
    expect(ebayOnlyBanner).not.toContain('Amazon Associate');

    const ebayOnlyShort = getAffiliateDisclosureShort(['eBay']);
    expect(ebayOnlyShort).toContain('eBay Partner Network');
    expect(ebayOnlyShort).not.toContain('Amazon');

    // Regional EPN mapping for UK eBay
    const ukWrapped = buildEbayAffiliateItemUrl('https://www.ebay.co.uk/itm/123456', {
      campid: '5339113954',
    });
    expect(ukWrapped).toContain('mkrid=710-53481-19255-0');
    expect(ukWrapped).toContain('siteid=3');

    // EU/JP/high-end venue recognition
    expect(inferMarketplaceLabel('https://www.cardmarket.com/en/Magic/Cards/123')).toBe('Cardmarket');
    expect(inferMarketplaceLabel('https://alt.xyz/item/abc')).toBe('Alt');
    expect(inferMarketplaceLabel('https://www.myslabs.com/slab/view/123')).toBe('MySlabs');
  });
});
