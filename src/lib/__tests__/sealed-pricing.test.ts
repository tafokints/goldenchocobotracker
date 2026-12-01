import { describe, expect, it } from 'vitest';
import { isValidTrackerSlug } from '@/lib/routing';
import {
  buildAmazonSealedSearchUrl,
  buildTcgplayerAffiliateProductUrl,
  classifySealedProduct,
  computeCollectorMath,
  computePriceMetrics,
  parseCsvLine,
  parsePriceChartingRow,
  parsePriceToCents,
  slugifySealedProduct,
} from '@/lib/sealed-pricing';

describe('sealed-pricing', () => {
  it('reserves /boxes so it never collides with tracker slugs', () => {
    expect(isValidTrackerSlug('boxes')).toBe(false);
    expect(isValidTrackerSlug('golden-chocobo')).toBe(true);
  });

  it('classifies Collector Boxes, Packs, Cases, Omega, Japanese, and Special Editions', () => {
    expect(
      classifySealedProduct({
        name: 'Final Fantasy Collector Booster Box',
        category: 'booster_box',
        subtype: 'collector',
        packCountHint: 12,
      })
    ).toEqual({
      productType: 'collector_box',
      language: 'en',
      edition: 'standard',
      packsPerUnit: 12,
    });

    expect(
      classifySealedProduct({
        name: 'The Lord of the Rings: Tales of Middle-earth Special Edition Collector Booster Box',
        category: 'booster_box',
        subtype: 'collector',
        packCountHint: 12,
      })
    ).toEqual({
      productType: 'collector_box',
      language: 'en',
      edition: 'special_edition',
      packsPerUnit: 12,
    });

    expect(
      classifySealedProduct({
        name: 'Final Fantasy Collector Booster Box (Japanese)',
        category: 'booster_box',
        subtype: 'collector',
      })
    ).toEqual({
      productType: 'collector_box',
      language: 'ja',
      edition: 'standard',
      packsPerUnit: 12,
    });

    expect(
      classifySealedProduct({
        name: 'Bloomburrow Collector Boosters Omega Box',
        subtype: 'collector',
      })
    ).toEqual({
      productType: 'omega_box',
      language: 'en',
      edition: 'standard',
      packsPerUnit: 1,
    });

    expect(
      classifySealedProduct({
        name: 'Final Fantasy Collector Booster Box Case',
        category: 'booster_case',
        subtype: 'collector',
        packCountHint: 72,
      })
    ).toEqual({
      productType: 'collector_case',
      language: 'en',
      edition: 'standard',
      packsPerUnit: 72,
    });

    // Excluded non-collector or sample products
    expect(
      classifySealedProduct({ name: 'Commander Collector Booster Sample Pack' })
    ).toBeNull();
    expect(classifySealedProduct({ name: 'Final Fantasy Play Booster Box' })).toBeNull();
  });

  it('parses RFC-4180 CSV lines and PriceCharting sealed rows accurately', () => {
    const header = parseCsvLine(
      'id,console-name,product-name,loose-price,cib-price,new-price,sales-volume,genre,tcg-id,release-date'
    );
    const headerIndex = new Map(header.map((h, i) => [h, i]));

    const boxVals = parseCsvLine(
      '10659631,"Magic Bloomburrow",Collector Booster Box,"$1,375.00",,,110,Sealed Product,541238,2024-08-02'
    );
    const boxRow = parsePriceChartingRow(headerIndex, boxVals);
    expect(boxRow).toEqual({
      id: '10659631',
      consoleName: 'Magic Bloomburrow',
      productName: 'Collector Booster Box',
      marketCents: 137500,
      salesVolume: 110,
      tcgId: 541238,
      genre: 'Sealed Product',
      releaseDate: '2024-08-02',
    });

    // When new-price is populated (Omega Box), prefer new-price over loose-price
    const omegaVals = parseCsvLine(
      '9143508,Magic Bloomburrow,Collector Boosters Omega Box,$17.49,,$170.00,10,Sealed Product,,'
    );
    const omegaRow = parsePriceChartingRow(headerIndex, omegaVals);
    expect(omegaRow?.marketCents).toBe(17000);
    expect(parsePriceToCents('$406.60')).toBe(40660);
    expect(parsePriceToCents('')).toBeNull();
  });

  it('computes 7d/30d/90d deltas and ATH/ATL cleanly', () => {
    const metrics = computePriceMetrics([
      { snapshotDate: '2026-08-01', marketCents: 50000 },
      { snapshotDate: '2026-10-30', marketCents: 80000 },
      { snapshotDate: '2026-11-23', marketCents: 90000 },
      { snapshotDate: '2026-11-30', marketCents: 100000 },
    ]);

    expect(metrics).toEqual({
      latestCents: 100000,
      change7dPct: 11.1,
      change30dPct: 25,
      change90dPct: 100,
      allTimeHighCents: 100000,
      allTimeLowCents: 50000,
    });
  });

  it('computes per-pack cost, box-vs-pack savings, and TCG-vs-eBay spread', () => {
    const math = computeCollectorMath({
      primaryPriceCents: 120000, // $1,200 box = $100/pack
      tcgMarketCents: 120000,
      ebayMarketCents: 115000,
      packsPerUnit: 12,
      siblingPackPriceCents: 11500, // $115 loose pack
      productType: 'collector_box',
    });

    expect(math.pricePerPackCents).toBe(10000);
    expect(math.tcgVsEbaySpreadCents).toBe(5000);
    expect(math.tcgVsEbaySpreadPct).toBe(4.3);
    expect(math.boxVsPackSavingsPct).toBe(13);
  });

  it('generates clean slugs and compliant affiliate URLs', () => {
    expect(slugifySealedProduct("Magic: Assassin's Creed Collector Booster Box")).toBe(
      'magic-assassins-creed-collector-booster-box'
    );
    expect(buildTcgplayerAffiliateProductUrl(618893)).toContain(
      'https://partner.tcgplayer.com/WyLbG3?u='
    );
    expect(buildAmazonSealedSearchUrl('Final Fantasy Collector Booster Box')).toContain(
      'https://www.amazon.com/s?k='
    );
  });
});
