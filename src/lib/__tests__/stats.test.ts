import { describe, expect, it } from 'vitest';
import { buildRecentActivity } from '@/lib/activity';
import {
  COMMON_GRADE_LABELS,
  formatMatrixGradeShort,
  formatSubgrades,
  formatSubgradesCompact,
} from '@/lib/grading';
import { priceEventsToCsv } from '@/lib/csv';
import { getGradingCertUrl } from '@/lib/grading-certs';
import {
  buildAdaptivePriceRanges,
  buildPopulationReport,
  computeCardStats,
  computeMedian,
  getLatestSaleGradeDisplay,
} from '@/lib/stats';
import type { ResolvedCard } from '@/lib/types';

describe('computeMedian', () => {
  it('computes exact median for odd, even, and empty datasets', () => {
    expect(computeMedian([])).toBe(0);
    expect(computeMedian([100, 10, 50])).toBe(50);
    expect(computeMedian([10, 20, 40, 500])).toBe(30);
  });
});

describe('computeCardStats', () => {
  it('computes median vs mean, raw vs graded premium, cumulative curve, velocity, flips, and iconic watchlist', () => {
    const cards: ResolvedCard[] = [
      {
        id: 1,
        name: 'Golden Chocobo #01',
        found: true,
        foundBy: 'Alice',
        dateFound: '2025-06-20',
        pullChannel: 'lgs',
        region: 'US',
        price: 100000,
        priceDate: '2025-07-25',
        priceHistory: [
          { price: 50000, date: '2025-06-25' },
          { price: 100000, date: '2025-07-25' },
        ],
        grading: { service: 'PSA', grade: 10 },
        resolvedImage: '/images/chocobo-01.jpg',
      },
      {
        id: 2,
        name: 'Golden Chocobo #02',
        found: true,
        foundBy: 'Alice',
        dateFound: '2025-07-10',
        pullChannel: 'breaker',
        region: 'Japan',
        price: 50000,
        priceDate: '2025-07-12',
        priceHistory: [{ price: 50000, date: '2025-07-12' }],
        resolvedImage: null,
      },
      {
        id: 7,
        name: 'Golden Chocobo #07',
        found: false,
        priceHistory: [],
        resolvedImage: null,
      },
    ];

    const nowMs = new Date('2025-07-20').getTime();
    const stats = computeCardStats(cards, { nowMs });

    expect(stats.totalCards).toBe(3);
    expect(stats.foundCount).toBe(2);
    expect(stats.remainingCount).toBe(1);
    expect(stats.totalValue).toBe(150000);
    expect(stats.averagePrice).toBe(75000);
    expect(stats.medianPrice).toBe(75000);

    // Raw vs Graded across all realized sales: Graded ([$50k, $100k] -> median $75k) vs Raw ($50k) => +50%
    expect(stats.rawVsGraded.rawCount).toBe(1);
    expect(stats.rawVsGraded.rawMedian).toBe(50000);
    expect(stats.rawVsGraded.gradedCount).toBe(2);
    expect(stats.rawVsGraded.gradedMedian).toBe(75000);
    expect(stats.rawVsGraded.gradedPremiumPct).toBe(50);

    // Cumulative discovery curve
    expect(stats.findsByMonth).toEqual([
      { month: '2025-06', count: 1, cumulative: 1 },
      { month: '2025-07', count: 1, cumulative: 2 },
    ]);

    // Velocity: 20 days between 2025-06-20 and 2025-07-10; 10 days since 2025-07-10
    expect(stats.discoveryVelocity.avgDaysBetweenPulls).toBe(20);
    expect(stats.discoveryVelocity.daysSinceLastPull).toBe(10);

    // Resale flip: #01 went $50k -> $100k (+100%)
    expect(stats.resaleFlips).toHaveLength(1);
    expect(stats.resaleFlips[0].cardId).toBe(1);
    expect(stats.resaleFlips[0].changePct).toBe(100);

    // Pull channel & region distributions
    expect(stats.pullChannelDistribution).toHaveLength(2);
    expect(stats.regionDistribution).toHaveLength(2);

    // Iconic watchlist includes #01 (found) within totalCards=3
    expect(stats.iconicWatchlist.some((i) => i.cardId === 1 && i.found)).toBe(true);
  });

  it('deduplicates identical (price, date) entries per card so resaleFlips has no fake 0% flips', () => {
    const cards: ResolvedCard[] = [
      {
        id: 1,
        name: 'Golden Chocobo #01',
        found: true,
        foundBy: 'CollectorA',
        dateFound: '2025-06-20',
        price: 1400000,
        priceDate: '2026-11-15',
        // Duplicate identical (price, date) rows — must NOT become a fake 0% resale flip
        priceHistory: [
          { price: 1400000, date: '2026-11-15', soldBy: 'Collectr' },
          { price: 1400000, date: '2026-11-15' },
        ],
        grading: { service: 'PSA', grade: 10, gradeLabel: 'MBA Gold Diamond' },
        resolvedImage: null,
      },
      {
        id: 2,
        name: 'Golden Chocobo #02',
        found: true,
        foundBy: 'CollectorB',
        dateFound: '2025-07-01',
        price: 65000,
        priceDate: '2025-10-23',
        // Real multi-sale history containing a duplicate (70000, 2025-09-14) AND two distinct $70k sales on different dates
        priceHistory: [
          { price: 70000, date: '2025-08-24' },
          { price: 70000, date: '2025-09-14' },
          { price: 70000, date: '2025-09-14' },
          { price: 65000, date: '2025-10-23' },
        ],
        grading: { service: 'CGC', grade: 10, gradeLabel: 'Pristine 10' },
        resolvedImage: null,
      },
      {
        id: 3,
        name: 'Golden Chocobo #03',
        found: true,
        foundBy: 'CollectorC',
        dateFound: '2025-08-24',
        price: 70000,
        priceDate: '2025-08-24',
        // Same (price, date) as card #02, but on a different card — must be preserved in stats.priceHistory
        priceHistory: [{ price: 70000, date: '2025-08-24' }],
        resolvedImage: null,
      },
    ];

    const stats = computeCardStats(cards, {
      iconicMap: { 1: 'First Print', 2: 'Runner-Up' },
    });

    // Only card #02 is a genuine multi-sale flip; card #01's duplicate rows do NOT produce a 0% flip
    expect(stats.resaleFlips).toHaveLength(1);
    expect(stats.resaleFlips[0].cardId).toBe(2);
    expect(stats.resaleFlips[0].salesCount).toBe(3);
    expect(stats.resaleFlips[0].firstPrice).toBe(70000);
    expect(stats.resaleFlips[0].latestPrice).toBe(65000);

    // Price history timeline should have 1 (#01) + 3 (#02) + 1 (#03) = 5 deduplicated entries
    expect(stats.priceHistory).toHaveLength(5);
    expect(stats.priceHistory.filter((e) => e.cardId === 1)).toHaveLength(1);
    expect(stats.priceHistory.filter((e) => e.cardId === 2)).toHaveLength(3);
    expect(stats.priceHistory.filter((e) => e.cardId === 3)).toHaveLength(1);

    // Iconic watchlist surfaces prestige gradeLabel formatting
    expect(stats.iconicWatchlist.find((i) => i.cardId === 1)?.gradingLabel).toBe(
      'PSA 10 · MBA Gold Diamond'
    );
    expect(stats.iconicWatchlist.find((i) => i.cardId === 2)?.gradingLabel).toBe(
      'CGC Pristine 10'
    );
  });
});

describe('buildAdaptivePriceRanges & buildPopulationReport', () => {
  it('adapts price range buckets to mid-five-figure lots without breaking high-value lots', () => {
    const oneRingRanges = buildAdaptivePriceRanges([7354, 7500, 7800, 15000, 19149]);
    expect(oneRingRanges).toEqual([
      { range: 'Under $5k', count: 0 },
      { range: '$5k–$10k', count: 3 },
      { range: '$10k–$15k', count: 0 },
      { range: '$15k–$20k', count: 2 },
      { range: '$20k+', count: 0 },
    ]);

    const chocoboRanges = buildAdaptivePriceRanges([45000, 75000, 250000]);
    expect(chocoboRanges.map((r) => r.range)).toEqual([
      'Under $25k',
      '$25k–$50k',
      '$50k–$100k',
      '$100k–$200k',
      '$200k+',
    ]);
  });

  it('groups slabs by service and tier using 3-digit padding for /100 trackers', () => {
    const cards: ResolvedCard[] = [
      {
        id: 16,
        name: 'The One Ring #016',
        found: true,
        priceHistory: [],
        grading: { service: 'BGS', grade: 10 },
        resolvedImage: null,
      },
      {
        id: 56,
        name: 'The One Ring #056',
        found: true,
        priceHistory: [],
        grading: { service: 'BGS', grade: 9.5 },
        resolvedImage: null,
      },
      {
        id: 63,
        name: 'The One Ring #063',
        found: true,
        priceHistory: [],
        grading: { service: 'PSA', grade: 10, gradeLabel: 'Gem Mint 10' },
        resolvedImage: null,
      },
    ];

    const pop = buildPopulationReport(cards, 3);
    expect(pop.totalGraded).toBe(3);
    expect(pop.groups.map((g) => g.service)).toEqual(['PSA', 'BGS']);
    expect(pop.groups[0].tiers[0].cards[0].paddedId).toBe('063');
    expect(pop.groups[1].tiers.map((t) => t.grade)).toEqual([10, 9.5]);
    expect(pop.groups[1].tiers[0].cards[0].paddedId).toBe('016');
  });

  it('uses gradeAtSale to prevent retro-graded cards from corrupting raw vs graded medians', () => {
    const cards: ResolvedCard[] = [
      {
        id: 25,
        name: 'The One Ring #025',
        found: true,
        dateFound: '2024-03-30',
        discoveryKind: 'completed_sale',
        price: 7800,
        priceDate: '2024-03-30',
        // Sold RAW, even though the card was later slabbed PSA 10
        priceHistory: [
          {
            price: 7800,
            date: '2024-03-30',
            platform: 'eBay',
            gradeAtSale: null,
          },
        ],
        grading: { service: 'PSA', grade: 10, gradeLabel: 'Gem Mint 10' },
        seriesSlug: 'one-ring-poster-100',
        resolvedImage: null,
      },
      {
        id: 16,
        name: 'The One Ring #016',
        found: true,
        dateFound: '2024-10-01',
        discoveryKind: 'completed_sale',
        price: 19149,
        priceDate: '2024-10-01',
        priceHistory: [
          {
            price: 19149,
            date: '2024-10-01',
            platform: 'eBay',
            gradeAtSale: { service: 'BGS', grade: 10, gradeLabel: 'Pristine 10' },
          },
        ],
        grading: { service: 'BGS', grade: 10, gradeLabel: 'Pristine 10' },
        seriesSlug: 'one-ring-poster-100',
        resolvedImage: null,
      },
    ];

    const nowMs = new Date('2026-11-29').getTime();
    const stats = computeCardStats(cards, { nowMs });

    expect(stats.rawVsGraded.rawCount).toBe(1);
    expect(stats.rawVsGraded.rawMedian).toBe(7800);
    expect(stats.rawVsGraded.gradedCount).toBe(1);
    expect(stats.rawVsGraded.gradedMedian).toBe(19149);
    expect(stats.latestSaleDate).toBe('2024-10-01');
    expect(stats.daysSinceLastSale).toBe(789);
    expect(stats.priceHistory[0].isGraded).toBe(false);
    expect(stats.priceHistory[0].platform).toBe('eBay');
    expect(stats.priceHistory[0].seriesSlug).toBe('one-ring-poster-100');
    expect(stats.priceHistory[1].isGraded).toBe(true);
    expect(stats.priceHistory[1].gradeDisplay).toBe('BGS Pristine 10');
  });

  it('excludes first_sighting records from discoveryVelocity and findsByMonth while filling zero-count months', () => {
    const cards: ResolvedCard[] = [
      {
        id: 1,
        name: 'The One Ring #001',
        found: true,
        dateFound: '2023-11-10',
        discoveryKind: 'original_pull',
        priceHistory: [],
        resolvedImage: null,
      },
      {
        id: 16,
        name: 'The One Ring #016',
        found: true,
        dateFound: '2024-02-10',
        discoveryKind: 'completed_sale',
        priceHistory: [],
        resolvedImage: null,
      },
      {
        id: 63,
        name: 'The One Ring #063',
        found: true,
        dateFound: '2026-11-15',
        discoveryKind: 'first_sighting',
        priceHistory: [],
        resolvedImage: null,
      },
    ];

    const nowMs = new Date('2024-05-20').getTime();
    const stats = computeCardStats(cards, { nowMs });

    // Velocity and monthly pull chart both ignore #063 (first_sighting), using #001 -> #016 only
    expect(stats.discoveryVelocity.firstPullDate).toBe('2023-11-10');
    expect(stats.discoveryVelocity.latestPullDate).toBe('2024-02-10');
    expect(stats.discoveryVelocity.avgDaysBetweenPulls).toBe(92);
    expect(stats.discoveryVelocity.daysSinceLastPull).toBe(100);

    // findsByMonth fills zero-count months continuously from 2023-11 through 2024-02 without leaking 2026-11
    expect(stats.findsByMonth).toEqual([
      { month: '2023-11', count: 1, cumulative: 1 },
      { month: '2023-12', count: 0, cumulative: 1 },
      { month: '2024-01', count: 0, cumulative: 1 },
      { month: '2024-02', count: 1, cumulative: 2 },
    ]);

    // When ONLY first_sighting cards exist, findsByMonth falls back to allDatedCards
    const sightingOnlyStats = computeCardStats([cards[2]], { nowMs: new Date('2026-11-20').getTime() });
    expect(sightingOnlyStats.findsByMonth).toEqual([
      { month: '2026-11', count: 1, cumulative: 1 },
    ]);
  });

  it('uses getLatestSaleGradeDisplay to protect historical raw/crossed sales against later grading', () => {
    const rawThenGraded: ResolvedCard = {
      id: 25,
      name: 'The One Ring #025',
      found: true,
      price: 7800,
      priceDate: '2024-03-30',
      priceHistory: [{ price: 7800, date: '2024-03-30', gradeAtSale: null }],
      grading: { service: 'PSA', grade: 10, gradeLabel: 'Gem Mint 10' },
      resolvedImage: null,
    };
    expect(getLatestSaleGradeDisplay(rawThenGraded)).toBe('Raw (Ungraded)');

    const crossedAfterSale: ResolvedCard = {
      id: 56,
      name: 'The One Ring #056',
      found: true,
      price: 15000,
      priceDate: '2024-07-10',
      priceHistory: [
        { price: 7500, date: '2024-01-10', gradeAtSale: null },
        { price: 15000, date: '2024-07-10', gradeAtSale: { service: 'BGS', grade: 9.5, gradeLabel: 'Gem Mint 9.5' } },
      ],
      grading: { service: 'PSA', grade: 10, gradeLabel: 'Gem Mint 10' },
      resolvedImage: null,
    };
    expect(getLatestSaleGradeDisplay(crossedAfterSale)).toBe('BGS Gem Mint 9.5');

    const legacyChocobo: ResolvedCard = {
      id: 1,
      name: 'Golden Chocobo #01',
      found: true,
      price: 1400000,
      priceDate: '2026-11-15',
      priceHistory: [{ price: 1400000, date: '2026-11-15' }],
      grading: { service: 'PSA', grade: 10, gradeLabel: 'MBA Gold Diamond' },
      resolvedImage: null,
    };
    expect(getLatestSaleGradeDisplay(legacyChocobo)).toBe('PSA 10 · MBA Gold Diamond');

    const unpriced: ResolvedCard = {
      id: 99,
      name: 'The One Ring #099',
      found: true,
      priceHistory: [],
      grading: { service: 'PSA', grade: 10 },
      resolvedImage: null,
    };
    expect(getLatestSaleGradeDisplay(unpriced)).toBeNull();
  });

  it('excludes completed_sale and first_sighting resellers from topFinders when original pulls exist', () => {
    const cards: ResolvedCard[] = [
      {
        id: 1,
        name: 'The One Ring #001',
        found: true,
        foundBy: 'CardShopLGS',
        discoveryKind: 'original_pull',
        priceHistory: [],
        resolvedImage: null,
      },
      {
        id: 2,
        name: 'The One Ring #002',
        found: true,
        foundBy: 'PackPuller',
        discoveryKind: 'original_pull',
        priceHistory: [],
        resolvedImage: null,
      },
      {
        id: 16,
        name: 'The One Ring #016',
        found: true,
        foundBy: 'collectorcards91 (eBay)',
        discoveryKind: 'completed_sale',
        priceHistory: [],
        resolvedImage: null,
      },
      {
        id: 25,
        name: 'The One Ring #025',
        found: true,
        foundBy: 'collectorcards91 (eBay)',
        discoveryKind: 'completed_sale',
        priceHistory: [],
        resolvedImage: null,
      },
      {
        id: 63,
        name: 'The One Ring #063',
        found: true,
        foundBy: 'TCGBeastV (eBay)',
        discoveryKind: 'first_sighting',
        priceHistory: [],
        resolvedImage: null,
      },
    ];

    const stats = computeCardStats(cards);
    expect(stats.topFinders).toEqual([
      { finder: 'CardShopLGS', count: 1 },
      { finder: 'PackPuller', count: 1 },
    ]);

    // Falls back gracefully when no original/legacy pulls have foundBy
    const resellersOnlyStats = computeCardStats(cards.slice(2));
    expect(resellersOnlyStats.topFinders).toEqual([
      { finder: 'collectorcards91 (eBay)', count: 2 },
      { finder: 'TCGBeastV (eBay)', count: 1 },
    ]);
  });

  it('exports series_slug, cert_number, and subgrades in priceEventsToCsv without leaking later grading onto raw sales', () => {
    const cards: ResolvedCard[] = [
      {
        id: 25,
        name: 'The One Ring #025',
        seriesSlug: 'one-ring-poster',
        found: true,
        price: 7800,
        priceDate: '2024-03-30',
        priceHistory: [
          {
            price: 7800,
            date: '2024-03-30',
            platform: 'eBay',
            gradeAtSale: null,
          },
        ],
        grading: {
          service: 'PSA',
          grade: 10,
          certNumber: '86071731',
        },
        resolvedImage: null,
      },
      {
        id: 67,
        name: 'The One Ring #067',
        seriesSlug: 'one-ring-poster',
        found: true,
        price: 42000,
        priceDate: '2025-12-01',
        priceHistory: [
          {
            price: 42000,
            date: '2025-12-01',
            platform: 'Goldin',
            gradeAtSale: { service: 'BGS', grade: 10, gradeLabel: 'Black Label 10' },
          },
        ],
        grading: {
          service: 'BGS',
          grade: 10,
          gradeLabel: 'Black Label 10',
          certNumber: '=0017230914',
          subgrades: { centering: 10, corners: 10, edges: 10, surface: 10 },
        },
        resolvedImage: null,
      },
    ];

    const csv = priceEventsToCsv(cards, 3);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe(
      'serial,series_slug,date,price_usd,grade_at_sale,cert_number,subgrades,platform,source_url,sold_by,sold_to'
    );
    // Raw sale row has blank cert_number & subgrades despite later PSA 10 grading
    expect(lines[1]).toBe('#025,one-ring-poster,2024-03-30,7800,Raw,,,eBay,,,');
    // Graded sale row includes formula-escaped cert_number and compact subgrades
    expect(lines[2]).toBe(
      "#067,one-ring-poster,2025-12-01,42000,BGS Black Label 10,'=0017230914,10 / 10 / 10 / 10,Goldin,,,"
    );
  });

  it('normalizes PSA 10 blank-label and Gem Mint 10 into one tier, separates prestige tiers, and keeps price ranges outlier-safe', () => {
    const cards: ResolvedCard[] = [
      {
        id: 10,
        name: 'Card #010',
        found: true,
        priceHistory: [],
        grading: { service: 'PSA', grade: 10 },
        seriesSlug: 'series-a',
        resolvedImage: null,
      },
      {
        id: 63,
        name: 'Card #063',
        found: true,
        priceHistory: [],
        grading: { service: 'PSA', grade: 10, gradeLabel: 'Gem Mint 10' },
        seriesSlug: 'series-a',
        resolvedImage: null,
      },
      {
        id: 16,
        name: 'Card #016',
        found: true,
        priceHistory: [],
        grading: { service: 'BGS', grade: 10, gradeLabel: 'Pristine 10' },
        seriesSlug: 'series-a',
        resolvedImage: null,
      },
      {
        id: 67,
        name: 'Card #067',
        found: true,
        priceHistory: [],
        grading: { service: 'BGS', grade: 10, gradeLabel: 'Black Label 10' },
        seriesSlug: 'series-a',
        resolvedImage: null,
      },
    ];

    const pop = buildPopulationReport(cards, 3);
    const psaGroup = pop.groups.find((g) => g.service === 'PSA');
    expect(psaGroup?.tiers).toHaveLength(1);
    expect(psaGroup?.tiers[0].label).toBe('Gem Mint 10');
    expect(psaGroup?.tiers[0].cards).toEqual([
      { id: 10, paddedId: '010', seriesSlug: 'series-a' },
      { id: 63, paddedId: '063', seriesSlug: 'series-a' },
    ]);

    const stats = computeCardStats(cards);
    expect(stats.gradingStats.gradeDistribution).toEqual([
      { grade: 'BGS Black Label 10', count: 1 },
      { grade: 'BGS Pristine 10', count: 1 },
      { grade: 'PSA Gem Mint 10', count: 2 },
    ]);

    // Single $50k outlier should NOT collapse five $7k-$19k comps into one Under $25k bar
    const outlierSafe = buildAdaptivePriceRanges([7354, 7500, 7800, 15000, 19149, 50000]);
    expect(outlierSafe).toEqual([
      { range: 'Under $5k', count: 0 },
      { range: '$5k–$10k', count: 3 },
      { range: '$10k–$15k', count: 0 },
      { range: '$15k–$20k', count: 2 },
      { range: '$20k+', count: 1 },
    ]);
  });

  it('formats subgrades, compact matrix badges, SGC cert URLs, and sighting/sale activity cleanly', () => {
    expect(COMMON_GRADE_LABELS).toContain('Gem Mint 9.5');
    expect(formatSubgrades({ centering: 9.5, corners: 10, edges: 9, surface: 10 })).toBe(
      'C 9.5 · Co 10 · E 9 · S 10'
    );
    expect(formatSubgradesCompact({ centering: 10, corners: 10, edges: 10, surface: 10 })).toBe(
      '10 / 10 / 10 / 10'
    );
    expect(formatSubgrades(null)).toBeNull();

    expect(formatMatrixGradeShort({ service: 'BGS', grade: 10, gradeLabel: 'Black Label 10' })).toBe(
      'BGS BL 10'
    );
    expect(formatMatrixGradeShort({ service: 'BGS', grade: 10, gradeLabel: 'Pristine 10' })).toBe(
      'BGS P10'
    );
    expect(formatMatrixGradeShort({ service: 'CGC', grade: 10, gradeLabel: 'Pristine 10' })).toBe(
      'CGC P10'
    );
    expect(formatMatrixGradeShort({ service: 'BGS', grade: 9.5, gradeLabel: 'Gem Mint 9.5' })).toBe(
      'BGS 9.5'
    );
    expect(formatMatrixGradeShort({ service: 'PSA', grade: 10, gradeLabel: 'Gem Mint 10' })).toBe(
      'PSA 10'
    );

    expect(getGradingCertUrl('SGC', '1234567')).toBe('https://www.gosgc.com/cert-code-lookup');

    const activity = buildRecentActivity(
      [
        {
          id: 63,
          name: 'The One Ring #063',
          found: true,
          foundBy: 'TCGBeastV (eBay)',
          dateFound: '2026-11-23',
          discoveryKind: 'first_sighting',
          priceHistory: [],
          seriesSlug: 'one-ring-poster-100',
          resolvedImage: null,
        },
        {
          id: 16,
          name: 'The One Ring #016',
          found: true,
          foundBy: 'collectorcards91 (eBay)',
          dateFound: '2024-10-01',
          discoveryKind: 'completed_sale',
          price: 19149,
          priceDate: '2024-10-01',
          priceHistory: [{ price: 19149, date: '2024-10-01' }],
          seriesSlug: 'one-ring-poster-100',
          resolvedImage: null,
        },
      ],
      { limit: 10, padWidth: 3 }
    );

    expect(activity).toHaveLength(2);
    expect(activity[0].type).toBe('sighting');
    expect(activity[0].title).toBe('#063 Sighted (TCGBeastV (eBay))');
    expect(activity[0].seriesSlug).toBe('one-ring-poster-100');
    // #016 is completed_sale on same date as sale -> only emits 'sale', no redundant 'pull'
    expect(activity[1].type).toBe('sale');
    expect(activity[1].cardId).toBe(16);
  });
});
