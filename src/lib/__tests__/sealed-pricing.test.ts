import { describe, expect, it } from 'vitest';
import { isValidTrackerSlug } from '@/lib/routing';
import {
  buildAmazonSealedSearchUrl,
  buildPriceChartingCandidateKeys,
  buildTcgplayerAffiliateProductUrl,
  buildTcgplayerAffiliateSearchUrl,
  classifySealedProduct,
  computeAthDrawdownPct,
  computeCalendarYearPerformance,
  computeCollectorBoxIndexSeries,
  computeCollectorMath,
  computeLiquidityInfo,
  computeMsrpMultiple,
  computeNetSellerCents,
  computeOneYearChangePct,
  computePriceMetrics,
  computeReleaseYearCohorts,
  computeSealedDealSignals,
  computeTopHitsSummary,
  computeVenueSpread,
  downsampleSparkline,
  formatBoxRedditCitation,
  formatDealsDigestMarkdown,
  formatSiblingVariantLabel,
  getOutOfScopeSearchHint,
  getPrintStatus,
  isBoosterBoxType,
  isPlausiblePriceChartingComp,
  isSerializedCardName,
  matchesBoxQuery,
  normalizeMatchKey,
  parseCsvLine,
  parsePriceChartingRow,
  parsePriceToCents,
  resolveSetQueryAlias,
  scoreBoxQueryMatch,
  slugifySealedProduct,
  type SealedDealCandidate,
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
    expect(
      classifySealedProduct({ name: 'Final Fantasy Play Booster Pack', category: 'booster_pack' })
    ).toBeNull();
    expect(
      classifySealedProduct({ name: 'Final Fantasy Bundle', category: 'bundle' })
    ).toBeNull();
    expect(
      classifySealedProduct({ name: 'Final Fantasy Play Booster Box Case', category: 'booster_case' })
    ).toBeNull();
    expect(
      classifySealedProduct({
        name: 'War of the Spark Booster Box',
        category: 'booster_box',
        subtype: 'draft',
        releaseDate: '2019-05-03',
      })
    ).toBeNull();
    expect(
      classifySealedProduct({
        name: 'Final Fantasy Play Booster Box (Japanese)',
        category: 'booster_box',
        subtype: 'play',
        releaseDate: '2025-06-13',
      })
    ).toBeNull();

    // Included 2019+ English Play, Set, Draft Booster Boxes & Gift Bundles
    expect(
      classifySealedProduct({
        name: 'Final Fantasy Play Booster Box',
        category: 'booster_box',
        subtype: 'play',
        packCountHint: 36,
        releaseDate: '2025-06-13',
      })
    ).toEqual({
      productType: 'play_box',
      language: 'en',
      edition: 'standard',
      packsPerUnit: 36,
    });

    expect(
      classifySealedProduct({
        name: 'Commander Masters Set Booster Box',
        category: 'booster_box',
        subtype: 'set',
        packCountHint: 24,
        releaseDate: '2023-08-04',
      })
    ).toEqual({
      productType: 'set_box',
      language: 'en',
      edition: 'standard',
      packsPerUnit: 24,
    });

    expect(
      classifySealedProduct({
        name: 'Throne of Eldraine Booster Box',
        category: 'booster_box',
        subtype: 'default',
        releaseDate: '2019-10-04',
      })
    ).toEqual({
      productType: 'draft_box',
      language: 'en',
      edition: 'standard',
      packsPerUnit: 36,
    });

    expect(
      classifySealedProduct({
        name: 'Final Fantasy Gift Bundle',
        category: 'bundle',
        subtype: 'gift_bundle',
        packCountHint: 10,
        releaseDate: '2025-06-27',
      })
    ).toEqual({
      productType: 'gift_bundle',
      language: 'en',
      edition: 'standard',
      packsPerUnit: 10,
    });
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
    const amazonUrl = buildAmazonSealedSearchUrl('Final Fantasy Collector Booster Box');
    expect(amazonUrl).toContain('https://www.amazon.com/s?k=');
    expect(amazonUrl).toContain('tag=meleeitonme0a-20');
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

  it('enforces tightened calendar-year start/end bounds and current-year YTD window', () => {
    const cal = computeCalendarYearPerformance(
      [
        {
          id: 'valid-full',
          slug: 'valid-full',
          setName: 'Valid Full',
          snapshots: [
            { snapshotDate: '2024-02-15', marketCents: 20000 },
            { snapshotDate: '2024-11-15', marketCents: 25000 },
            { snapshotDate: '2025-01-10', marketCents: 25000 },
            { snapshotDate: '2025-12-20', marketCents: 30000 },
            { snapshotDate: '2026-01-05', marketCents: 30000 },
            { snapshotDate: '2026-06-15', marketCents: 36000 },
          ],
        },
        {
          id: 'late-start-2024',
          slug: 'late-start-2024',
          setName: 'Late Start',
          snapshots: [
            // Starts after Feb 15 -> must be excluded from 2024
            { snapshotDate: '2024-03-01', marketCents: 10000 },
            { snapshotDate: '2024-12-20', marketCents: 90000 },
          ],
        },
        {
          id: 'early-end-2025',
          slug: 'early-end-2025',
          setName: 'Early End',
          snapshots: [
            // Ends before Nov 15 in a completed year -> must be excluded from 2025
            { snapshotDate: '2025-01-10', marketCents: 10000 },
            { snapshotDate: '2025-10-15', marketCents: 90000 },
          ],
        },
        {
          id: 'stale-ytd-2026',
          slug: 'stale-ytd-2026',
          setName: 'Stale YTD',
          snapshots: [
            // Last snapshot is >30d before maxDateInDataset (2026-06-15) -> must be excluded from 2026 YTD
            { snapshotDate: '2026-01-05', marketCents: 20000 },
            { snapshotDate: '2026-04-30', marketCents: 50000 },
          ],
        },
      ],
      2026
    );

    expect(cal).toHaveLength(3);
    expect(cal[0]).toMatchObject({
      year: 2026,
      label: '2026 YTD',
      boxCount: 1,
      avgReturnPct: 20,
      topPerformerSlug: 'valid-full',
    });
    expect(cal[1]).toMatchObject({
      year: 2025,
      boxCount: 1,
      avgReturnPct: 20,
      topPerformerSlug: 'valid-full',
    });
    expect(cal[2]).toMatchObject({
      year: 2024,
      boxCount: 1,
      avgReturnPct: 25,
      topPerformerSlug: 'valid-full',
    });
  });

  it('returns avg1yPct: null for current-year release cohorts to avoid presale noise', () => {
    const cohorts = computeReleaseYearCohorts(
      [
        {
          slug: 'set-2026',
          setName: 'Set 2026',
          releaseDate: '2026-02-14',
          primaryPriceCents: 32000,
          change1yPct: -26.5,
        },
        {
          slug: 'set-2025',
          setName: 'Set 2025',
          releaseDate: '2025-06-13',
          primaryPriceCents: 95000,
          change1yPct: 42.3,
        },
      ],
      '2026-07-01'
    );

    expect(cohorts).toHaveLength(2);
    expect(cohorts[0]).toMatchObject({ year: 2026, avg1yPct: null });
    expect(cohorts[1]).toMatchObject({ year: 2025, avg1yPct: 42.3 });
  });

  it('classifies print status, ATH drawdown %, and MSRP multiple accurately', () => {
    expect(getPrintStatus('2026-12-15', '2026-12-01')).toBe('pre_release');
    expect(getPrintStatus('2026-09-01', '2026-12-01')).toBe('recent');
    expect(getPrintStatus('2026-06-04', '2026-12-01')).toBe('out_of_print'); // 180d
    expect(getPrintStatus('2025-06-13', '2026-12-01')).toBe('out_of_print');
    expect(getPrintStatus(null, '2026-12-01')).toBe('out_of_print');

    expect(computeAthDrawdownPct(85400, 100000)).toBe(-14.6);
    expect(computeAthDrawdownPct(100000, 100000)).toBe(0);
    expect(computeAthDrawdownPct(110000, 100000)).toBe(0);
    expect(computeAthDrawdownPct(null, 100000)).toBeNull();
    expect(computeAthDrawdownPct(50000, 0)).toBeNull();

    expect(computeMsrpMultiple(126000, 30000)).toBe(4.2);
    expect(computeMsrpMultiple(45588, 45588)).toBe(1);
    expect(computeMsrpMultiple(null, 30000)).toBeNull();
    expect(computeMsrpMultiple(30000, null)).toBeNull();
  });

  it('computes chain-linked Base-100 Collector Box index series and cohort medians without launch jumps', () => {
    const series = computeCollectorBoxIndexSeries([
      {
        id: 'iu-1',
        releaseDate: '2024-01-01',
        isUniversesBeyond: false,
        hasSerializedCards: false,
        snapshots: [
          // Pre-release snapshot must be excluded
          { snapshotDate: '2023-12-15', marketCents: 50000 },
          { snapshotDate: '2024-01-01', marketCents: 20000 },
          { snapshotDate: '2024-06-01', marketCents: 24000 }, // +20%
          { snapshotDate: '2024-12-01', marketCents: 30000 }, // +25%
        ],
      },
      {
        id: 'ub-ser-1',
        releaseDate: '2024-06-01',
        isUniversesBeyond: true,
        hasSerializedCards: true,
        snapshots: [
          // Pre-release snapshot must be excluded
          { snapshotDate: '2024-05-01', marketCents: 99999 },
          // Launches at $600 on 2024-06-01 (must not cause an index jump on entry)
          { snapshotDate: '2024-06-01', marketCents: 60000 },
          { snapshotDate: '2024-12-01', marketCents: 72000 }, // +20%
        ],
      },
      {
        id: 'play-1',
        productType: 'play_box',
        releaseDate: '2024-06-01',
        isUniversesBeyond: true,
        hasSerializedCards: false,
        snapshots: [
          { snapshotDate: '2024-06-01', marketCents: 14000 },
          { snapshotDate: '2024-12-01', marketCents: 15400 }, // +10%
        ],
      },
    ]);

    expect(series).toHaveLength(3);
    expect(series[0]).toEqual({
      date: '2024-01-01',
      allIdx: 100,
      ubIdx: null,
      inUniverseIdx: 100,
      serializedIdx: null,
      boosterIdx: null,
      allMedianCents: 20000,
      ubMedianCents: null,
      inUniverseMedianCents: 20000,
      serializedMedianCents: null,
      boosterMedianCents: null,
    });
    expect(series[1]).toEqual({
      date: '2024-06-01',
      allIdx: 120,
      ubIdx: 100,
      inUniverseIdx: 120,
      serializedIdx: 100,
      boosterIdx: 100,
      allMedianCents: 42000, // median([24000, 60000])
      ubMedianCents: 60000,
      inUniverseMedianCents: 24000,
      serializedMedianCents: 60000,
      boosterMedianCents: 14000,
    });
    // Step 2024-06-01 -> 2024-12-01: iu-1 +25%, ub-ser-1 +20% -> avg +22.5% -> 120 * 1.225 = 147
    expect(series[2]).toEqual({
      date: '2024-12-01',
      allIdx: 147,
      ubIdx: 120,
      inUniverseIdx: 150,
      serializedIdx: 120,
      boosterIdx: 110,
      allMedianCents: 51000, // median([30000, 72000])
      ubMedianCents: 72000,
      inUniverseMedianCents: 30000,
      serializedMedianCents: 72000,
      boosterMedianCents: 15400,
    });
  });

  it('computes net seller payout, liquidity confidence, chase coverage, sparklines, and set aliases', () => {
    expect(isBoosterBoxType('play_box')).toBe(true);
    expect(isBoosterBoxType('set_box')).toBe(true);
    expect(isBoosterBoxType('draft_box')).toBe(true);
    expect(isBoosterBoxType('collector_box')).toBe(false);

    expect(computeNetSellerCents(100000)).toBe(87000);
    expect(computeNetSellerCents(null)).toBeNull();

    const ratioMath = computeCollectorMath({
      primaryPriceCents: 48000,
      tcgMarketCents: 48000,
      ebayMarketCents: 46000,
      packsPerUnit: 12,
      pairedBoosterBox: {
        priceCents: 15000,
        label: 'Play Box',
        slug: 'final-fantasy-play-booster-box',
      },
      productType: 'collector_box',
    });
    expect(ratioMath.collectorToBoosterRatio).toBe(3.2);
    expect(ratioMath.pairedBoxLabel).toBe('Play Box');
    expect(ratioMath.pairedBoxSlug).toBe('final-fantasy-play-booster-box');

    expect(
      computeLiquidityInfo({ salesVolume: 22, tcgLowCents: 45000, tcgMarketCents: 48000 }).tier
    ).toBe('high');
    expect(
      computeLiquidityInfo({ salesVolume: 6, tcgLowCents: 40000, tcgMarketCents: 48000 }).tier
    ).toBe('moderate');
    expect(
      computeLiquidityInfo({ salesVolume: 1, tcgLowCents: 35000, tcgMarketCents: 50000 }).tier
    ).toBe('thin');

    const hits = computeTopHitsSummary(
      [
        { marketCents: 150000, isSerialized: true },
        { marketCents: 30000, isSerialized: false },
        { marketCents: 20000, isSerialized: false },
      ],
      50000
    );
    expect(hits).toEqual({
      hitCount: 3,
      top5SumCents: 200000,
      topNonSerializedHitCents: 30000,
      top5ToBoxRatioPct: 400,
    });

    const spark = downsampleSparkline(
      Array.from({ length: 30 }, (_, idx) => ({
        snapshotDate: `2026-11-${String(idx + 1).padStart(2, '0')}`,
        marketCents: 10000 + idx * 100,
      })),
      10,
      90
    );
    expect(spark).toHaveLength(10);
    expect(spark[0]).toBe(10000);
    expect(spark[spark.length - 1]).toBe(12900);

    const ffBox = {
      name: 'Final Fantasy Collector Booster Box',
      setName: 'Final Fantasy',
      setCode: 'FIN',
      productType: 'collector_box' as const,
      language: 'en' as const,
      edition: 'standard' as const,
      serializedNote: 'Golden Chocobo /77',
    };
    expect(matchesBoxQuery(ffBox, 'ff collector')).toBe(true);
    expect(matchesBoxQuery(ffBox, 'chocobo')).toBe(true);
    expect(matchesBoxQuery(ffBox, 'cbb')).toBe(true);
    expect(matchesBoxQuery(ffBox, 'lotr')).toBe(false);
  });

  it('fixes non-12-pack sealed cases (CMM 4p×6=24, 2X2 4p×8=32), (Serial Numbered) hits, zero-sale liquidity, PriceCharting loose-price, presale stripping, and exact setCode search ranking', () => {
    // 1. 4-pack CMM case (24 packs = 6 boxes, NOT 2 boxes)
    const cmmCaseMath = computeCollectorMath({
      primaryPriceCents: 297500,
      tcgMarketCents: 297500,
      ebayMarketCents: null,
      packsPerUnit: 24,
      siblingBoxPriceCents: 56970,
      siblingBoxPacksPerUnit: 4,
      productType: 'collector_case',
    });
    expect(cmmCaseMath.boxesPerCase).toBe(6);
    expect(cmmCaseMath.caseVsBoxSpreadPct).toBe(-13);

    // 2. (Serial Numbered) detection + runtime computeTopHitsSummary protection
    expect(isSerializedCardName('Sheoldred (Serial Numbered)')).toBe(true);
    expect(isSerializedCardName('Vault Boy, Cap Collector (Serialized)')).toBe(true);
    expect(isSerializedCardName('The One Ring (Extended Art)')).toBe(false);

    const momHits = computeTopHitsSummary(
      [
        { name: 'Sheoldred (Serial Numbered)', marketCents: 316500, isSerialized: false },
        { name: 'Ragavan, Nimble Pilferer', marketCents: 3064, isSerialized: false },
      ],
      35000
    );
    expect(momHits?.topNonSerializedHitCents).toBe(3064);

    // 3. Zero-sale / single-ask cases must NOT receive Active Liquidity
    expect(
      computeLiquidityInfo({
        salesVolume: null,
        tcgLowCents: 2500000,
        tcgMarketCents: 2500000, // fallback Market === Low
      }).tier
    ).toBe('thin');
    expect(
      computeLiquidityInfo({
        salesVolume: null,
        tcgLowCents: 46000,
        tcgMarketCents: 48000,
      }).tier
    ).toBe('moderate');

    // 4. PriceCharting: non-Omega SKUs prefer active loose-price over stale new-price
    const header = parseCsvLine(
      'id,console-name,product-name,loose-price,cib-price,new-price,sales-volume,genre,tcg-id,release-date'
    );
    const headerIndex = new Map(header.map((h, i) => [h, i]));
    const packVals = parseCsvLine(
      '9991,Magic Bloomburrow,Collector Booster Pack,$124.50,,$12.59,18,Sealed Product,555111,2024-08-02'
    );
    expect(parsePriceChartingRow(headerIndex, packVals)?.marketCents).toBe(12450);

    // 5. Post-release presale stripping for ATH & deltas
    const postReleaseMetrics = computePriceMetrics(
      [
        { snapshotDate: '2026-10-20', marketCents: 93000 }, // pre-release presale spike
        { snapshotDate: '2026-11-13', marketCents: 56000 }, // launch day
        { snapshotDate: '2026-11-20', marketCents: 55400 },
      ],
      { releaseDate: '2026-11-13', todayIso: '2026-12-01' }
    );
    expect(postReleaseMetrics.allTimeHighCents).toBe(56000);

    // 6. Unified venue spread helper
    const spread = computeVenueSpread({
      tcgMarketCents: 52500,
      ebayMarketCents: 50000,
      salesVolume: 8,
      productType: 'collector_box',
    });
    expect(spread?.spreadPct).toBe(5);
    expect(spread?.isActionable).toBe(true);
    expect(spread?.cheaperVenue).toBe('ebay');

    // 7. QuickSearch exact setCode priority (`eld` beats `MH3` Eldrazi; `one` beats `LTR` One Ring)
    const eldBox = {
      name: 'Throne of Eldraine Collector Booster Box',
      setName: 'Throne of Eldraine',
      setCode: 'ELD',
      productType: 'collector_box' as const,
      language: 'en' as const,
    };
    const mh3Box = {
      name: 'Modern Horizons 3 Collector Booster Box',
      setName: 'Modern Horizons 3',
      setCode: 'MH3',
      productType: 'collector_box' as const,
      language: 'en' as const,
    };
    expect(scoreBoxQueryMatch(eldBox, 'eld')).toBeGreaterThan(scoreBoxQueryMatch(mh3Box, 'eld'));

    // 8. 30-pack Play Box default for 2025-02+ releases & flavor-named Gift Bundles
    expect(
      classifySealedProduct({
        name: 'Aetherdrift Play Booster Box',
        category: 'booster_box',
        subtype: 'play',
        releaseDate: '2025-02-14',
      })?.packsPerUnit
    ).toBe(30);
    expect(
      classifySealedProduct({
        name: 'Duskmourn: House of Horror Nightmare Bundle',
        category: 'bundle',
        subtype: 'premium',
        releaseDate: '2024-10-18',
      })?.productType
    ).toBe('gift_bundle');
    expect(getOutOfScopeSearchHint('khans of tarkir')).toContain('Oct 2019');
    expect(getOutOfScopeSearchHint('commander precon')).toContain('Commander precons');
  });

  it('supports subId1 placement attribution, deal radar ranking, and Reddit citation tables', () => {
    const withSubId = buildTcgplayerAffiliateProductUrl(618893, { subId1: 'deals-msrp' });
    expect(withSubId).toContain('https://partner.tcgplayer.com/WyLbG3?u=');
    expect(withSubId).toContain('&subId1=deals-msrp');

    const searchAff = buildTcgplayerAffiliateSearchUrl('Final Fantasy Play Booster Box', {
      subId1: 'set-fin',
    });
    expect(searchAff).toContain('https://partner.tcgplayer.com/WyLbG3?u=');
    expect(searchAff).toContain('&subId1=set-fin');

    const baseCandidate: SealedDealCandidate = {
      slug: 'aetherdrift-play-booster-box',
      name: 'Aetherdrift Play Booster Box',
      setCode: 'DFT',
      setName: 'Aetherdrift',
      productType: 'play_box',
      language: 'en',
      edition: 'standard',
      packsPerUnit: 30,
      releaseDate: '2025-02-14',
      msrpCents: 16470,
      isUniversesBeyond: false,
      hasSerializedCards: false,
      imageUrl: null,
      tcgplayerProductId: 590001,
      latestTcgMarketCents: 12000,
      latestTcgLowCents: 10500,
      latestEbayMarketCents: 13500,
      latestSalesVolume: 18,
      change30dPct: -8.5,
      change90dPct: -14.2,
      allTimeHighCents: 16000,
      allTimeLowCents: 10200,
    };

    const cbbBox: SealedDealCandidate = {
      ...baseCandidate,
      slug: 'dft-cbb',
      name: 'Aetherdrift Collector Booster Box',
      productType: 'collector_box',
      packsPerUnit: 12,
      msrpCents: 29988,
      latestTcgMarketCents: 25000,
      latestTcgLowCents: 24500,
      latestEbayMarketCents: 25200,
    };

    const cbbCase: SealedDealCandidate = {
      ...cbbBox,
      slug: 'dft-cbb-case',
      name: 'Aetherdrift Collector Booster Box Case',
      productType: 'collector_case',
      packsPerUnit: 72,
      msrpCents: null,
      latestTcgMarketCents: 138000, // $230/box vs $250 loose (-8%)
      latestTcgLowCents: 135000,
      latestEbayMarketCents: 140000,
    };

    const signals = computeSealedDealSignals([baseCandidate, cbbBox, cbbCase], '2026-12-01');
    expect(signals.underOrNearMsrp.length).toBeGreaterThanOrEqual(2);
    expect(signals.underOrNearMsrp[0].product.slug).toBe('aetherdrift-play-booster-box');
    expect(signals.underOrNearMsrp[0].vsMsrpPct).toBeLessThan(-30);
    expect(signals.tcgLowUndercuts).toHaveLength(1);
    expect(signals.venueArbitrage.length).toBeGreaterThanOrEqual(1);
    expect(signals.postReleaseDips.length).toBeGreaterThanOrEqual(1);
    expect(signals.caseBulkDiscounts).toHaveLength(1);
    expect(signals.caseBulkDiscounts[0].impliedBoxCents).toBe(22500);

    const cite = formatBoxRedditCitation({
      name: baseCandidate.name,
      setCode: baseCandidate.setCode,
      tcgMarketCents: baseCandidate.latestTcgMarketCents,
      tcgLowCents: baseCandidate.latestTcgLowCents,
      ebayMarketCents: baseCandidate.latestEbayMarketCents,
      pricePerPackCents: 400,
      change30dPct: -8.5,
      change90dPct: -14.2,
      canonicalUrl: 'https://serializedtracker.com/boxes/aetherdrift-play-booster-box',
    });
    expect(cite).toContain('| TCGplayer Market | $120 |');
    expect(cite).toContain('https://serializedtracker.com/boxes/aetherdrift-play-booster-box');

    const digest = formatDealsDigestMarkdown({
      msrpDeals: signals.underOrNearMsrp,
      arbitrage: signals.venueArbitrage,
      canonicalUrl: 'https://serializedtracker.com/boxes/deals',
      dateIso: '2026-12-01',
    });
    expect(digest).toContain('Below / Near Launch MSRP');
    expect(digest).toContain('https://serializedtracker.com/boxes/deals');
  });

  it('enforces Round 2 swarm audit invariants (discountPct <100%, 2.15x SKU mismatch guard, 1Y +14d window, 45d index expiry, and search boundaries)', () => {
    // 1. 2-card promo "Nightmare Bundle Booster" must never classify as a Gift Bundle
    expect(
      classifySealedProduct({
        name: 'Duskmourn: House of Horror Nightmare Bundle Booster',
        category: 'booster_pack',
        subtype: 'special',
        releaseDate: '2024-10-18',
      })
    ).toBeNull();

    // 2. Cross-SKU mismatch (>2.15x ratio, e.g. $122.29 box vs $12.59 pack) is never actionable, and discountPct < 100%
    const blbMismatch = computeVenueSpread({
      tcgMarketCents: 1259,
      ebayMarketCents: 12229,
      salesVolume: 14,
      productType: 'collector_pack',
    });
    expect(blbMismatch?.isActionable).toBe(false);
    expect(blbMismatch?.discountPct).toBeLessThan(100);

    const validSpread = computeVenueSpread({
      tcgMarketCents: 60000,
      ebayMarketCents: 45000,
      salesVolume: 10,
      productType: 'collector_box',
    });
    expect(validSpread?.isActionable).toBe(true);
    expect(validSpread?.discountPct).toBe(25); // $150 / $600 = 25% below pricier venue (not 33.3%)

    // 3. computeOneYearChangePct matches archive dates up to +14d after T-365d
    const oneYear = computeOneYearChangePct([
      { snapshotDate: '2025-12-08', marketCents: 20000 }, // +3d after T-365d (2025-12-05)
      { snapshotDate: '2026-12-05', marketCents: 25000 },
    ]);
    expect(oneYear).toBe(25);

    // 4. computeCollectorBoxIndexSeries expires constituents stale >45 days instead of carrying 453 days
    const indexPts = computeCollectorBoxIndexSeries([
      {
        id: 'active-box',
        releaseDate: '2024-01-01',
        isUniversesBeyond: false,
        hasSerializedCards: false,
        snapshots: [
          { snapshotDate: '2025-09-01', marketCents: 20000 },
          { snapshotDate: '2026-12-01', marketCents: 21000 },
          { snapshotDate: '2026-12-02', marketCents: 21000 },
        ],
      },
      {
        id: 'stale-gap-box',
        releaseDate: '2024-01-01',
        isUniversesBeyond: false,
        hasSerializedCards: false,
        snapshots: [
          { snapshotDate: '2025-09-01', marketCents: 10000 },
          // Missing on 2026-12-01 (456 days stale), reappears at $300 on 2026-12-02:
          // must NOT cause a single-day +100% index jump on 2026-12-02!
          { snapshotDate: '2026-12-02', marketCents: 30000 },
        ],
      },
    ]);
    const dec1 = indexPts.find((p) => p.date === '2026-12-01');
    const dec2 = indexPts.find((p) => p.date === '2026-12-02');
    expect(dec1?.allMedianCents).toBe(21000);
    expect(dec2?.allIdx).toBe(dec1?.allIdx);

    // 5. Search boundaries: `d&d` matches AFR, `ub` does NOT match Double Masters, `play` does NOT match Display
    expect(
      matchesBoxQuery(
        {
          name: 'Adventures in the Forgotten Realms Collector Booster Box',
          setName: 'Adventures in the Forgotten Realms',
          setCode: 'AFR',
        },
        'd&d'
      )
    ).toBe(true);
    expect(
      matchesBoxQuery(
        {
          name: 'Double Masters 2022 Collector Booster Display',
          setName: 'Double Masters 2022',
          setCode: '2X2',
          productType: 'collector_box',
          isUniversesBeyond: false,
        },
        'ub'
      )
    ).toBe(false);
    expect(
      matchesBoxQuery(
        {
          name: 'Kamigawa: Neon Dynasty Set Booster Display',
          setName: 'Kamigawa: Neon Dynasty',
          setCode: 'NEO',
          productType: 'set_box',
        },
        'play'
      )
    ).toBe(false);
    expect(resolveSetQueryAlias('ff')).toBe('fin');
    expect(resolveSetQueryAlias('lotr')).toBe('ltr');

    // 6. Pre-release SKUs excluded from venueArbitrage
    const preorderSku: SealedDealCandidate = {
      slug: 'future-cbb',
      name: 'Future Set Collector Booster Box',
      setCode: 'FUT',
      setName: 'Future Set',
      productType: 'collector_box',
      language: 'en',
      edition: 'standard',
      packsPerUnit: 12,
      releaseDate: '2027-04-09',
      msrpCents: 29988,
      isUniversesBeyond: false,
      hasSerializedCards: false,
      imageUrl: null,
      tcgplayerProductId: 999999,
      latestTcgMarketCents: 35000,
      latestTcgLowCents: 34000,
      latestEbayMarketCents: 29000,
      latestSalesVolume: 12,
      change30dPct: null,
      change90dPct: null,
      allTimeHighCents: null,
      allTimeLowCents: null,
    };
    expect(computeSealedDealSignals([preorderSku], '2026-12-05').venueArbitrage).toHaveLength(0);

    // 7. PriceCharting candidate matching & cross-SKU ratio guard
    expect(
      normalizeMatchKey('The Lord of the Rings: Tales of Middle-earth Collector Booster Box')
    ).toBe(
      normalizeMatchKey('Magic Lord of the Rings: Tales of Middle-Earth Collector Booster Box')
    );

    const ltrSeKeys = buildPriceChartingCandidateKeys({
      name: 'The Lord of the Rings: Tales of Middle-earth Special Edition Collector Booster Box',
      setName: 'The Lord of the Rings: Tales of Middle-earth',
      productType: 'collector_box',
      edition: 'special_edition',
    });
    expect(ltrSeKeys).toContain(
      normalizeMatchKey(
        'Magic Lord of the Rings: Tales of Middle-Earth Collector Booster Box [Special Edition]'
      )
    );

    const eldDraftKeys = buildPriceChartingCandidateKeys({
      name: 'Throne of Eldraine Draft Booster Box',
      setName: 'Throne of Eldraine',
      productType: 'draft_box',
      edition: 'standard',
    });
    expect(eldDraftKeys).toContain('throne of eldraine booster box');

    expect(
      isPlausiblePriceChartingComp({
        pcProductName: 'Booster Box',
        pcMarketCents: 24000,
        tcgMarketCents: 25500,
        productType: 'draft_box',
        edition: 'standard',
      })
    ).toBe(true);
    // Reject loose pack ($18) trying to bind to a $255 box
    expect(
      isPlausiblePriceChartingComp({
        pcProductName: 'Booster Box',
        pcMarketCents: 1800,
        tcgMarketCents: 25500,
        productType: 'draft_box',
        edition: 'standard',
      })
    ).toBe(false);
    // Reject Collector Booster Box trying to bind to a Draft Box
    expect(
      isPlausiblePriceChartingComp({
        pcProductName: 'Collector Booster Box',
        pcMarketCents: 26000,
        tcgMarketCents: 25500,
        productType: 'draft_box',
        edition: 'standard',
      })
    ).toBe(false);
  });
});
