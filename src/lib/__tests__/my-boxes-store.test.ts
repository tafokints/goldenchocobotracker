import { describe, expect, it } from 'vitest';
import {
  computeMyBoxesTotals,
  decodeBagParam,
  encodeBagParam,
  evaluateTargetBuyAlerts,
  formatMyBoxesCsv,
  parseMyBoxesCsv,
  type MyBoxEntry,
} from '@/lib/my-boxes-store';
import type { SealedProductRecord } from '@/lib/sealed-store';

function makeMockProduct(overrides: Partial<SealedProductRecord>): SealedProductRecord {
  return {
    id: 'prod-1',
    slug: 'final-fantasy-collector-booster-box',
    setCode: 'FIN',
    setName: 'Final Fantasy',
    name: 'Final Fantasy Collector Booster Box',
    productType: 'collector_box',
    language: 'en',
    edition: 'standard',
    packsPerUnit: 12,
    releaseDate: '2025-06-13',
    msrpCents: 45588,
    isUniversesBeyond: true,
    hasSerializedCards: true,
    serializedNote: 'Golden Chocobo /77',
    topHitsJson: [],
    imageUrl: null,
    trackerId: null,
    trackerSlug: null,
    trackerName: null,
    tcgplayerProductId: 618893,
    tcgplayerGroupId: 23800,
    pricechartingId: null,
    latestTcgMarketCents: 50000,
    latestTcgLowCents: 47500,
    latestEbayMarketCents: 48000,
    latestSalesVolume: 25,
    change7dPct: 2.5,
    change30dPct: 8.4,
    change90dPct: 15.0,
    allTimeHighCents: 55000,
    allTimeLowCents: 42000,
    lastSyncedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('my-boxes-store', () => {
  it('round-trips ?bag= URL params and drops malformed slugs', () => {
    const entries: MyBoxEntry[] = [
      {
        slug: 'final-fantasy-collector-booster-box',
        qty: 2,
        costCents: 40000,
        addedAt: '2026-12-01',
      },
      {
        slug: 'bloomburrow-play-booster-box',
        qty: 1,
        costCents: null,
        addedAt: '2026-12-01',
      },
    ];

    const encoded = encodeBagParam(entries);
    expect(encoded).toBe(
      'final-fantasy-collector-booster-box:2:40000,bloomburrow-play-booster-box:1'
    );

    const decoded = decodeBagParam(`${encoded},INVALID_SLUG!!:5:100`);
    expect(decoded).toHaveLength(2);
    expect(decoded[0]).toMatchObject({
      slug: 'final-fantasy-collector-booster-box',
      qty: 2,
      costCents: 40000,
    });
    expect(decoded[1]).toMatchObject({
      slug: 'bloomburrow-play-booster-box',
      qty: 1,
      costCents: null,
    });
  });

  it('computes market totals, -13% net payout, and P&L across mixed cost-basis rows', () => {
    const p1 = makeMockProduct({
      slug: 'final-fantasy-collector-booster-box',
      latestTcgMarketCents: 50000,
    });
    const p2 = makeMockProduct({
      id: 'prod-2',
      slug: 'bloomburrow-play-booster-box',
      productType: 'play_box',
      latestTcgMarketCents: 15000,
    });
    const bySlug = new Map<string, SealedProductRecord>([
      [p1.slug, p1],
      [p2.slug, p2],
    ]);

    const entries: MyBoxEntry[] = [
      // 2 × $500 = $1,000 market; cost 2 × $400 = $800 -> +$200 (+25%)
      {
        slug: 'final-fantasy-collector-booster-box',
        qty: 2,
        costCents: 40000,
        addedAt: '2026-12-01',
      },
      // 1 × $150 = $150 market; no cost basis entered -> excluded from unrealizedGainCents
      {
        slug: 'bloomburrow-play-booster-box',
        qty: 1,
        costCents: null,
        addedAt: '2026-12-01',
      },
    ];

    const totals = computeMyBoxesTotals(entries, bySlug);
    expect(totals).toEqual({
      starredCount: 2,
      totalUnits: 3,
      totalMarketCents: 115000, // $1,150.00
      totalNetSellerCents: 100050, // 87% of $1,150 = $1,000.50
      costBasisCoveredMarketCents: 100000,
      totalCostBasisCents: 80000,
      unrealizedGainCents: 20000, // +$200.00
      unrealizedGainPct: 25,
      pricedWithCostCount: 1,
    });
  });

  it('exports RFC-4180 compliant CSV with escaped commas and quotes', () => {
    const prod = makeMockProduct({
      slug: 'ltr-box',
      name: 'The Lord of the Rings, "Special" Collector Box',
      setName: 'Tales of Middle-earth',
      setCode: 'LTR',
      latestTcgMarketCents: 60000,
      latestEbayMarketCents: 58000,
    });

    const csv = formatMyBoxesCsv(
      [{ slug: 'ltr-box', qty: 1, costCents: 50000, addedAt: '2026-12-01' }],
      new Map([[prod.slug, prod]])
    );

    const lines = csv.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('Product,Set,Set Code,Type,Qty');
    expect(lines[1]).toContain('"The Lord of the Rings, ""Special"" Collector Box"');
    expect(lines[1]).toContain('600.00,580.00,600.00,522.00,100.00,20.0');

    // Privacy option omits costCents in share URLs
    expect(
      encodeBagParam([{ slug: 'ltr-box', qty: 2, costCents: 50000, addedAt: '2026-12-01' }], {
        includeCost: false,
      })
    ).toBe('ltr-box:2');

    // Net (-13%) P&L mode reflects after-fee payout ($522 - $500 = +$22 / +4.4%)
    const netTotals = computeMyBoxesTotals(
      [{ slug: 'ltr-box', qty: 1, costCents: 50000, addedAt: '2026-12-01' }],
      new Map([[prod.slug, prod]]),
      'net'
    );
    expect(netTotals.unrealizedGainCents).toBe(2200);
    expect(netTotals.unrealizedGainPct).toBe(4.4);

    // CSV import supports both exported backups and Collectr-style CSV headers
    const reimported = parseMyBoxesCsv(csv, [prod]);
    expect(reimported).toHaveLength(1);
    expect(reimported[0]).toMatchObject({ slug: 'ltr-box', qty: 1, costCents: 50000 });
  });

  it('evaluates target buy alerts and round-trips optional targetBuyCents in ?bag= URLs', () => {
    const fin = makeMockProduct({
      slug: 'final-fantasy-collector-booster-box',
      latestTcgMarketCents: 50000,
      latestTcgLowCents: 46500,
      latestEbayMarketCents: 48500,
    });
    const entries: MyBoxEntry[] = [
      {
        slug: fin.slug,
        qty: 1,
        costCents: null,
        targetBuyCents: 47000, // live TCG Low $465 <= $470 -> triggered!
        addedAt: '2026-12-01',
      },
    ];

    const encoded = encodeBagParam(entries);
    expect(encoded).toBe('final-fantasy-collector-booster-box:1::47000');
    const decoded = decodeBagParam(encoded);
    expect(decoded[0]).toMatchObject({
      slug: fin.slug,
      qty: 1,
      costCents: null,
      targetBuyCents: 47000,
    });

    const hits = evaluateTargetBuyAlerts(entries, new Map([[fin.slug, fin]]));
    expect(hits).toHaveLength(1);
    expect(hits[0]).toEqual({
      slug: fin.slug,
      targetBuyCents: 47000,
      bestLiveCents: 46500,
      venue: 'tcg_low',
      savingsBelowTargetCents: 500,
    });

    // Privacy mode (`includeCost: false`) also strips targetBuyCents from shared ?bag= URLs
    expect(encodeBagParam(entries, { includeCost: false })).toBe(
      'final-fantasy-collector-booster-box:1'
    );

    // Trailing TCG Market below active TCG Low ask must NOT trigger a phantom buy alert
    const illiquidCase = makeMockProduct({
      slug: 'cmm-case',
      productType: 'collector_case',
      latestTcgMarketCents: 210000, // stale historical print
      latestTcgLowCents: 280000, // lowest live ask is $2,800
      latestEbayMarketCents: null,
    });
    expect(
      evaluateTargetBuyAlerts(
        [{ slug: 'cmm-case', qty: 1, costCents: null, targetBuyCents: 240000, addedAt: '2026-12-01' }],
        new Map([['cmm-case', illiquidCase]])
      )
    ).toHaveLength(0);

    // CSV round-trips Target Alert (USD) and aggregates duplicate multi-lot rows
    const csvWithTarget = formatMyBoxesCsv(
      [{ slug: fin.slug, qty: 2, costCents: 40000, targetBuyCents: 47000, addedAt: '2026-12-01' }],
      new Map([[fin.slug, fin]])
    );
    expect(parseMyBoxesCsv(csvWithTarget, [fin])[0]).toMatchObject({
      slug: fin.slug,
      qty: 2,
      costCents: 40000,
      targetBuyCents: 47000,
    });

    const multiLotCsv = [
      'Product Name,Quantity,Average Cost Paid',
      'Final Fantasy Collector Booster Box,2,400.00',
      'Final Fantasy Collector Booster Box,3,500.00',
    ].join('\n');
    expect(parseMyBoxesCsv(multiLotCsv, [fin])[0]).toMatchObject({
      slug: fin.slug,
      qty: 5,
      costCents: 46000, // weighted avg: (2*400 + 3*500) / 5 = $460.00
    });
  });
});
