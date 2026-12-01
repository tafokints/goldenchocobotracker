import { describe, expect, it } from 'vitest';
import { isValidTrackerSlug } from '@/lib/routing';
import {
  buildAmazonSealedSearchUrl,
  buildTcgplayerAffiliateProductUrl,
  classifySealedProduct,
  computeCalendarYearPerformance,
  computeCollectorMath,
  computeOneYearChangePct,
  computePriceMetrics,
  computeReleaseYearCohorts,
  formatSiblingVariantLabel,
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
      { snapshotDate: '2026-08-25', marketCents: 50000 },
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

  it('enforces max-staleness bounds on 7d/30d/90d deltas across archive gaps', () => {
    // 44-day gap before latest (2026-11-30 -> 2026-10-17) must return null for 7D and 30D
    // while still matching a valid 90D point within -90d..-104d (2026-08-28 is -94d).
    const gapped = computePriceMetrics([
      { snapshotDate: '2026-08-28', marketCents: 80000 },
      { snapshotDate: '2026-10-17', marketCents: 90000 },
      { snapshotDate: '2026-11-30', marketCents: 100000 },
    ]);

    expect(gapped).toEqual({
      latestCents: 100000,
      change7dPct: null,
      change30dPct: null,
      change90dPct: 25,
      allTimeHighCents: 100000,
      allTimeLowCents: 80000,
    });

    // Exact boundary check: -11d (allowed), -12d (stale) for 7D; -37d (allowed), -38d (stale) for 30D; -104d (allowed), -105d (stale) for 90D
    const atBoundary = computePriceMetrics([
      { snapshotDate: '2026-08-18', marketCents: 50000 }, // -104d from 2026-11-30
      { snapshotDate: '2026-10-24', marketCents: 80000 }, // -37d from 2026-11-30
      { snapshotDate: '2026-11-19', marketCents: 90000 }, // -11d from 2026-11-30
      { snapshotDate: '2026-11-30', marketCents: 100000 },
    ]);
    expect(atBoundary.change7dPct).toBe(11.1);
    expect(atBoundary.change30dPct).toBe(25);
    expect(atBoundary.change90dPct).toBe(100);

    const pastBoundary = computePriceMetrics([
      { snapshotDate: '2026-08-17', marketCents: 50000 }, // -105d
      { snapshotDate: '2026-10-23', marketCents: 80000 }, // -38d
      { snapshotDate: '2026-11-18', marketCents: 90000 }, // -12d
      { snapshotDate: '2026-11-30', marketCents: 100000 },
    ]);
    expect(pastBoundary.change7dPct).toBeNull();
    expect(pastBoundary.change30dPct).toBeNull();
    expect(pastBoundary.change90dPct).toBeNull();
  });

  it('disambiguates sibling variant labels across packaging, edition, and language', () => {
    const labels = [
      formatSiblingVariantLabel({
        name: 'Final Fantasy Collector Booster Pack',
        productType: 'collector_pack',
        language: 'en',
        edition: 'standard',
      }),
      formatSiblingVariantLabel({
        name: 'Final Fantasy Collector Booster Pack (Minimal Packaging)',
        productType: 'collector_pack',
        language: 'en',
        edition: 'standard',
      }),
      formatSiblingVariantLabel({
        name: 'Final Fantasy Collector Booster Hanger Pack',
        productType: 'collector_pack',
        language: 'en',
        edition: 'standard',
      }),
      formatSiblingVariantLabel({
        name: 'Final Fantasy Sleeved Collector Booster Pack',
        productType: 'collector_pack',
        language: 'en',
        edition: 'standard',
      }),
      formatSiblingVariantLabel({
        name: 'Final Fantasy Collector Boosters Omega Box',
        productType: 'omega_box',
        language: 'en',
        edition: 'standard',
      }),
      formatSiblingVariantLabel({
        name: 'Lord of the Rings Special Edition Collector Booster Box',
        productType: 'collector_box',
        language: 'en',
        edition: 'special_edition',
      }),
      formatSiblingVariantLabel({
        name: 'Final Fantasy Collector Booster Box (Japanese)',
        productType: 'collector_box',
        language: 'ja',
        edition: 'standard',
      }),
    ];

    expect(labels).toEqual([
      'Single Pack',
      'Single Pack (Minimal Packaging)',
      'Single Pack (Hanger)',
      'Single Pack (Sleeved)',
      'Omega Box',
      'Collector Box (Special Edition)',
      'Collector Box (Japanese)',
    ]);
    expect(new Set(labels).size).toBe(labels.length);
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

  it('computes 1Y YoY change, calendar-year index performance, and release-year cohorts', () => {
    const yoy = computeOneYearChangePct([
      { snapshotDate: '2025-11-25', marketCents: 100000 },
      { snapshotDate: '2026-12-01', marketCents: 150000 },
    ]);
    expect(yoy).toBe(50);

    const cal = computeCalendarYearPerformance(
      [
        {
          id: '1',
          slug: 'box-a',
          setName: 'Set A',
          snapshots: [
            { snapshotDate: '2024-02-08', marketCents: 20000 },
            { snapshotDate: '2024-12-20', marketCents: 30000 },
            { snapshotDate: '2025-01-10', marketCents: 30000 },
            { snapshotDate: '2025-12-15', marketCents: 45000 },
          ],
        },
      ],
      2026
    );
    expect(cal).toHaveLength(2);
    expect(cal[0]).toMatchObject({ year: 2025, avgReturnPct: 50, medianReturnPct: 50 });
    expect(cal[1]).toMatchObject({ year: 2024, avgReturnPct: 50, medianReturnPct: 50 });

    const cohorts = computeReleaseYearCohorts(
      [
        {
          slug: 'ltr-se',
          setName: 'LTR',
          releaseDate: '2023-11-03',
          primaryPriceCents: 655500,
          change1yPct: 80,
        },
        {
          slug: 'future-set',
          setName: 'Future',
          releaseDate: '2027-03-01',
          primaryPriceCents: 40000,
          change1yPct: null,
        },
      ],
      '2026-12-01'
    );
    expect(cohorts).toHaveLength(1);
    expect(cohorts[0]).toMatchObject({
      year: 2023,
      boxCount: 1,
      medianPriceCents: 655500,
      avg1yPct: 80,
    });
  });
});
