import { describe, expect, it } from 'vitest';
import {
  evaluateTriggeredPriceAlerts,
  generateUnsubscribeToken,
  isValidDiscordWebhookUrl,
  normalizeDiscordWebhookUrl,
  type EvaluablePriceAlert,
} from '@/lib/price-alerts';
import type { SealedDealCandidate } from '@/lib/sealed-pricing';

function makeCandidate(overrides: Partial<SealedDealCandidate> = {}): SealedDealCandidate {
  return {
    slug: 'final-fantasy-collector-booster-box',
    name: 'Final Fantasy Collector Booster Box',
    setCode: 'FIN',
    setName: 'Final Fantasy',
    productType: 'collector_box',
    language: 'en',
    edition: 'standard',
    packsPerUnit: 12,
    releaseDate: '2025-06-13',
    msrpCents: 45588,
    isUniversesBeyond: true,
    hasSerializedCards: true,
    imageUrl: null,
    tcgplayerProductId: 618893,
    latestTcgMarketCents: 49500,
    latestTcgLowCents: 46000,
    latestEbayMarketCents: 48500,
    latestSalesVolume: 18,
    change30dPct: -4.5,
    change90dPct: 12.0,
    allTimeHighCents: 62000,
    allTimeLowCents: 43000,
    ...overrides,
  };
}

describe('price-alerts', () => {
  it('strictly validates Discord webhook URLs and blocks SSRF / query strings / non-Discord hosts', () => {
    const valid =
      'https://discord.com/api/webhooks/1234567890123456789/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd';
    expect(isValidDiscordWebhookUrl(valid)).toBe(true);
    expect(
      normalizeDiscordWebhookUrl(
        'https://discordapp.com/api/webhooks/1234567890123456789/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd'
      )
    ).toBe(valid);

    expect(isValidDiscordWebhookUrl('http://discord.com/api/webhooks/1234567890123456789/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789')).toBe(false);
    expect(isValidDiscordWebhookUrl('https://evil.example.com/api/webhooks/1234567890123456789/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789')).toBe(false);
    expect(isValidDiscordWebhookUrl('https://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isValidDiscordWebhookUrl(`${valid}?wait=true`)).toBe(false);
    expect(generateUnsubscribeToken()).toMatch(/^[a-f0-9]{48}$/);
  });

  it('evaluates SKU target alerts with live ask floor safety, 24h cooldown, and 3% deeper-drop override', () => {
    const nowMs = Date.parse('2026-12-06T22:00:00Z');
    const fin = makeCandidate({ latestTcgLowCents: 46000, latestTcgMarketCents: 49500 });

    const freshAlert: EvaluablePriceAlert = {
      id: 'a1',
      channel: 'email',
      destination: 'buyer@example.com',
      ruleType: 'sku_target',
      productSlug: fin.slug,
      targetPriceCents: 47000,
      unsubscribeToken: 'abcdef0123456789abcdef0123456789',
      lastNotifiedAt: null,
      lastNotifiedPriceCents: null,
    };

    const hits = evaluateTriggeredPriceAlerts([freshAlert], [fin], {
      nowMs,
      siteUrl: 'https://serializedtracker.com',
    });
    expect(hits).toHaveLength(1);
    expect(hits[0].bestLiveCents).toBe(46000);
    expect(hits[0].venue).toBe('tcg_low');
    expect(hits[0].tcgUrl).toContain('subId1=alert-email');

    // Within 24h at the same price ($460): suppressed by anti-spam cooldown
    const recentSamePrice: EvaluablePriceAlert = {
      ...freshAlert,
      lastNotifiedAt: '2026-12-06T10:00:00Z',
      lastNotifiedPriceCents: 46000,
    };
    expect(evaluateTriggeredPriceAlerts([recentSamePrice], [fin], { nowMs })).toHaveLength(0);

    // Within 24h but dropped >=3% further ($460 -> $440): allowed through!
    const finDeeperDrop = makeCandidate({ latestTcgLowCents: 44000 });
    expect(
      evaluateTriggeredPriceAlerts([recentSamePrice], [finDeeperDrop], { nowMs })
    ).toHaveLength(1);

    // Stale trailing TCG Market ($2,100) below live TCG Low ask ($2,800) must NOT trigger $2,400 alert
    const illiquidCase = makeCandidate({
      slug: 'cmm-case',
      productType: 'collector_case',
      latestTcgMarketCents: 210000,
      latestTcgLowCents: 280000,
      latestEbayMarketCents: null,
      latestSalesVolume: null,
    });
    expect(
      evaluateTriggeredPriceAlerts(
        [
          {
            ...freshAlert,
            id: 'a2',
            productSlug: 'cmm-case',
            targetPriceCents: 240000,
          },
        ],
        [illiquidCase],
        { nowMs }
      )
    ).toHaveLength(0);
  });

  it('evaluates deals_digest subscriptions when >=8% below-MSRP or >=10% arbitrage deals exist', () => {
    const nowMs = Date.parse('2026-12-06T22:00:00Z');
    const dftPlay = makeCandidate({
      slug: 'aetherdrift-play-booster-box',
      name: 'Aetherdrift Play Booster Box',
      setCode: 'DFT',
      setName: 'Aetherdrift',
      productType: 'play_box',
      packsPerUnit: 30,
      msrpCents: 16470,
      latestTcgLowCents: 11200, // -32% vs MSRP
      latestTcgMarketCents: 12000,
      latestEbayMarketCents: 13800,
      latestSalesVolume: 22,
    });

    const digestAlert: EvaluablePriceAlert = {
      id: 'd1',
      channel: 'discord_webhook',
      destination:
        'https://discord.com/api/webhooks/1234567890123456789/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd',
      ruleType: 'deals_digest',
      productSlug: null,
      targetPriceCents: null,
      unsubscribeToken: 'abcdef0123456789abcdef0123456789',
      lastNotifiedAt: null,
      lastNotifiedPriceCents: null,
    };

    const hits = evaluateTriggeredPriceAlerts([digestAlert], [dftPlay], { nowMs });
    expect(hits).toHaveLength(1);
    expect(hits[0].venue).toBe('digest');
    expect(hits[0].tcgUrl).toContain('subId1=alert-discord');
  });
});
