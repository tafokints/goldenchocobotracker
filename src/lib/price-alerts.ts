import crypto from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import {
  sealedPriceAlerts,
  sealedProducts,
  type AppDb,
  type SealedAlertChannel,
  type SealedAlertRuleType,
} from '@/db';
import {
  buildEbayAffiliateSearchUrl,
  getAffiliateDisclosureShort,
} from '@/lib/affiliate';
import {
  buildTcgplayerAffiliateProductUrl,
  buildTcgplayerAffiliateSearchUrl,
  computeSealedDealSignals,
  formatCentsUsd,
  isBoosterBoxType,
  type SealedDealCandidate,
} from '@/lib/sealed-pricing';
import { getSiteUrl, SITE_BRAND_NAME } from '@/lib/site-config';

const ALLOWED_DISCORD_WEBHOOK_HOSTS = new Set(['discord.com', 'discordapp.com']);
const DISCORD_WEBHOOK_PATH_REGEX = /^\/api\/webhooks\/\d{15,22}\/[A-Za-z0-9_-]{24,140}$/;

/**
 * Strictly validates Discord incoming webhook URLs to prevent SSRF or open-redirect abuse.
 */
export function isValidDiscordWebhookUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (trimmed.length > 260) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (!ALLOWED_DISCORD_WEBHOOK_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    if (parsed.port || parsed.username || parsed.password) return false;
    if (parsed.search || parsed.hash) return false;
    return DISCORD_WEBHOOK_PATH_REGEX.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function normalizeDiscordWebhookUrl(rawUrl: string): string | null {
  if (!isValidDiscordWebhookUrl(rawUrl)) return null;
  const parsed = new URL(rawUrl.trim());
  return `https://discord.com${parsed.pathname}`;
}

export function generateUnsubscribeToken(): string {
  return crypto.randomBytes(24).toString('hex');
}

export interface EvaluablePriceAlert {
  id: string;
  channel: SealedAlertChannel;
  destination: string;
  ruleType: SealedAlertRuleType;
  productSlug: string | null;
  targetPriceCents: number | null;
  unsubscribeToken: string;
  lastNotifiedAt: Date | string | null;
  lastNotifiedPriceCents: number | null;
}

export interface TriggeredPriceAlertItem {
  alertId: string;
  channel: SealedAlertChannel;
  destination: string;
  ruleType: SealedAlertRuleType;
  unsubscribeToken: string;
  product?: SealedDealCandidate;
  bestLiveCents: number;
  targetPriceCents?: number | null;
  venue: 'tcg_low' | 'tcg_market' | 'ebay' | 'digest';
  headline: string;
  detailLine: string;
  tcgUrl?: string;
  ebayUrl?: string;
  pageUrl: string;
}

function buildAlertBuyLinks(p: SealedDealCandidate, channel: SealedAlertChannel) {
  const subTag = channel === 'discord_webhook' ? 'alert-discord' : 'alert-email';
  const suffix =
    p.productType === 'collector_box' || isBoosterBoxType(p.productType)
      ? ' -empty -case -pack'
      : p.productType === 'gift_bundle'
        ? ' -empty -case'
        : '';
  const tcgUrl = p.tcgplayerProductId
    ? buildTcgplayerAffiliateProductUrl(p.tcgplayerProductId, { subId1: subTag })
    : buildTcgplayerAffiliateSearchUrl(p.name, { subId1: subTag });
  const ebayUrl = buildEbayAffiliateSearchUrl(`MTG ${p.name}${suffix}`, {
    customId: `${subTag}-${p.slug.slice(0, 46)}`,
  });
  return { tcgUrl, ebayUrl };
}

/**
 * Pure alert evaluator used by `boxes:sync` and unit tests.
 * Enforces live TCG Low ask floors, >=3-sale eBay floors, 24h cooldowns, and 3% deeper-drop overrides.
 */
export function evaluateTriggeredPriceAlerts(
  alerts: EvaluablePriceAlert[],
  products: SealedDealCandidate[],
  options?: { nowMs?: number; siteUrl?: string }
): TriggeredPriceAlertItem[] {
  const nowMs = options?.nowMs ?? Date.now();
  const siteUrl = (options?.siteUrl ?? getSiteUrl()).replace(/\/+$/, '');
  const todayIso = new Date(nowMs).toISOString().slice(0, 10);

  const bySlug = new Map<string, SealedDealCandidate>();
  for (const p of products) {
    bySlug.set(p.slug, p);
  }

  let cachedDeals: ReturnType<typeof computeSealedDealSignals> | null = null;
  const getDeals = () => {
    if (!cachedDeals) {
      cachedDeals = computeSealedDealSignals(products, todayIso);
    }
    return cachedDeals;
  };

  const triggered: TriggeredPriceAlertItem[] = [];

  for (const alert of alerts) {
    const lastMs = alert.lastNotifiedAt ? new Date(alert.lastNotifiedAt).getTime() : null;
    const elapsedMs = lastMs && Number.isFinite(lastMs) ? nowMs - lastMs : Infinity;

    if (alert.ruleType === 'sku_target') {
      if (!alert.productSlug || !alert.targetPriceCents || alert.targetPriceCents <= 0) continue;
      const prod = bySlug.get(alert.productSlug);
      if (!prod) continue;

      const candidates: Array<{ cents: number; venue: 'tcg_low' | 'tcg_market' | 'ebay' }> = [];
      if (prod.latestTcgLowCents && prod.latestTcgLowCents > 0) {
        candidates.push({ cents: prod.latestTcgLowCents, venue: 'tcg_low' });
      } else if (prod.latestTcgMarketCents && prod.latestTcgMarketCents > 0) {
        candidates.push({ cents: prod.latestTcgMarketCents, venue: 'tcg_market' });
      }

      const tcgAnchor = prod.latestTcgLowCents ?? prod.latestTcgMarketCents;
      if (
        prod.latestEbayMarketCents &&
        prod.latestEbayMarketCents > 0 &&
        prod.latestSalesVolume !== null &&
        prod.latestSalesVolume >= 3 &&
        (!tcgAnchor || prod.latestEbayMarketCents >= Math.round(tcgAnchor * 0.55))
      ) {
        candidates.push({ cents: prod.latestEbayMarketCents, venue: 'ebay' });
      }
      if (candidates.length === 0) continue;

      candidates.sort((a, b) => a.cents - b.cents);
      const best = candidates[0];
      if (best.cents > alert.targetPriceCents) continue;

      // Anti-spam cooldown: within 24h only re-notify if live price dropped >=3% further;
      // within 72h skip repeating an identical unchanged cent price.
      if (elapsedMs < 24 * 3_600_000) {
        if (
          alert.lastNotifiedPriceCents === null ||
          best.cents > Math.round(alert.lastNotifiedPriceCents * 0.97)
        ) {
          continue;
        }
      } else if (elapsedMs < 72 * 3_600_000 && alert.lastNotifiedPriceCents === best.cents) {
        continue;
      }

      const venueLabel =
        best.venue === 'tcg_low'
          ? 'TCGplayer Low'
          : best.venue === 'tcg_market'
            ? 'TCGplayer Market'
            : 'eBay Sold Avg';
      const { tcgUrl, ebayUrl } = buildAlertBuyLinks(prod, alert.channel);

      triggered.push({
        alertId: alert.id,
        channel: alert.channel,
        destination: alert.destination,
        ruleType: 'sku_target',
        unsubscribeToken: alert.unsubscribeToken,
        product: prod,
        bestLiveCents: best.cents,
        targetPriceCents: alert.targetPriceCents,
        venue: best.venue,
        headline: `${prod.name} (${prod.setCode}) hit ${formatCentsUsd(best.cents)}`,
        detailLine: `${venueLabel} ${formatCentsUsd(best.cents)} <= your ${formatCentsUsd(alert.targetPriceCents)} target`,
        tcgUrl,
        ebayUrl,
        pageUrl: `${siteUrl}/boxes/${prod.slug}`,
      });
    } else if (alert.ruleType === 'deals_digest') {
      // Max 1 digest per 22 hours
      if (elapsedMs < 22 * 3_600_000) continue;

      const deals = getDeals();
      const topMsrp = deals.underOrNearMsrp.filter((d) => d.vsMsrpPct <= -8).slice(0, 3);
      const topArb = deals.venueArbitrage.filter((a) => a.spread.discountPct >= 10).slice(0, 3);
      if (topMsrp.length === 0 && topArb.length === 0) continue;

      const leadMsrp = topMsrp[0];
      const leadArb = topArb[0];
      const leadProduct = leadMsrp?.product ?? leadArb?.product;
      const leadPriceCents = leadMsrp?.buyCents ?? leadArb?.cheaperPriceCents ?? 0;
      if (!leadProduct || leadPriceCents <= 0) continue;

      // Avoid repeating identical digest lead within 48h
      if (elapsedMs < 48 * 3_600_000 && alert.lastNotifiedPriceCents === leadPriceCents) {
        continue;
      }

      const bullets: string[] = [];
      for (const m of topMsrp) {
        bullets.push(
          `${m.product.name}: ${formatCentsUsd(m.buyCents)} (${m.vsMsrpPct.toFixed(1)}% vs ${formatCentsUsd(m.msrpCents)} MSRP)`
        );
      }
      for (const a of topArb) {
        const v = a.spread.cheaperVenue === 'tcg' ? 'TCGplayer' : 'eBay';
        bullets.push(
          `${a.product.name}: ${formatCentsUsd(a.cheaperPriceCents)} on ${v} (-${a.spread.discountPct.toFixed(1)}% spread)`
        );
      }

      const { tcgUrl, ebayUrl } = buildAlertBuyLinks(leadProduct, alert.channel);
      triggered.push({
        alertId: alert.id,
        channel: alert.channel,
        destination: alert.destination,
        ruleType: 'deals_digest',
        unsubscribeToken: alert.unsubscribeToken,
        product: leadProduct,
        bestLiveCents: leadPriceCents,
        venue: 'digest',
        headline: `MTG Sealed Deal Radar: ${topMsrp.length} Below-MSRP & ${topArb.length} Spread Signals`,
        detailLine: bullets.slice(0, 4).join(' • '),
        tcgUrl,
        ebayUrl,
        pageUrl: `${siteUrl}/boxes/deals`,
      });
    }
  }

  return triggered;
}

async function sendDiscordAlertGroup(
  webhookUrl: string,
  items: TriggeredPriceAlertItem[],
  siteUrl: string
): Promise<'sent' | 'not_found' | 'failed'> {
  const unsubUrl = `${siteUrl}/api/price-alerts/unsubscribe?token=${encodeURIComponent(items[0].unsubscribeToken)}&all=1`;
  const disclosure = getAffiliateDisclosureShort(['TCGplayer', 'eBay']);

  const fields = items.slice(0, 8).map((item) => {
    const links: string[] = [`[Chart & Telemetry](${item.pageUrl})`];
    if (item.tcgUrl) links.push(`[TCGplayer (Paid Link)](${item.tcgUrl})`);
    if (item.ebayUrl) links.push(`[eBay (Paid Link)](${item.ebayUrl})`);
    return {
      name: item.headline.slice(0, 250),
      value: `${item.detailLine}\n${links.join(' · ')}`.slice(0, 1000),
      inline: false,
    };
  });

  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: `${SITE_BRAND_NAME} · Sealed Alerts`,
        embeds: [
          {
            title:
              items.length === 1
                ? `🎯 ${items[0].headline}`
                : `🎯 ${items.length} MTG Sealed Price Alerts Hit`,
            url: items[0].pageUrl,
            color: 0xff5a1f,
            fields,
            footer: {
              text: `${disclosure} · Manage/Unsubscribe: ${unsubUrl}`.slice(0, 2000),
            },
            timestamp: new Date().toISOString(),
          },
        ],
      }),
    });
    if (res.status === 404) return 'not_found';
    return res.ok ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
}

export async function sendDiscordWelcomePing(
  webhookUrl: string,
  summaryLabel: string,
  unsubscribeToken: string
): Promise<boolean> {
  const siteUrl = getSiteUrl().replace(/\/+$/, '');
  const unsubUrl = `${siteUrl}/api/price-alerts/unsubscribe?token=${encodeURIComponent(unsubscribeToken)}&all=1`;
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: `${SITE_BRAND_NAME} · Sealed Alerts`,
        embeds: [
          {
            title: '✓ MTG Sealed Price Alert Connected',
            description: `Active rule: **${summaryLabel}**\nChecked automatically at **10:00 UTC** & **22:00 UTC** against live USD TCGplayer Low floors and verified eBay Sold comps.\n\n[Browse Live Deals](${siteUrl}/boxes/deals) · [Unsubscribe Anytime](${unsubUrl})`,
            color: 0x10b981,
          },
        ],
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function sendResendEmailGroup(
  toEmail: string,
  items: TriggeredPriceAlertItem[],
  siteUrl: string,
  apiKey: string
): Promise<boolean> {
  const fromEmail =
    process.env.ALERT_FROM_EMAIL?.trim() ||
    `${SITE_BRAND_NAME} Alerts <alerts@serializedtracker.com>`;
  const unsubUrl = `${siteUrl}/api/price-alerts/unsubscribe?token=${encodeURIComponent(items[0].unsubscribeToken)}&all=1`;
  const disclosure = getAffiliateDisclosureShort(['TCGplayer', 'eBay']);
  const subject =
    items.length === 1
      ? `Price Alert: ${items[0].headline}`
      : `${items.length} MTG Sealed Box Price Alerts Triggered`;

  const rowsHtml = items
    .map((item) => {
      const ctas: string[] = [
        `<a href="${escapeHtml(item.pageUrl)}" style="color:#ff7849;font-weight:600;text-decoration:none;">View Price Chart →</a>`,
      ];
      if (item.tcgUrl) {
        ctas.push(
          `<a href="${escapeHtml(item.tcgUrl)}" style="color:#ffffff;background:#ff5a1f;padding:6px 12px;border-radius:999px;font-weight:600;text-decoration:none;">Shop TCGplayer (Paid Link) ↗</a>`
        );
      }
      if (item.ebayUrl) {
        ctas.push(
          `<a href="${escapeHtml(item.ebayUrl)}" style="color:#6ee7b7;border:1px solid rgba(52,211,153,0.4);padding:5px 11px;border-radius:999px;font-weight:600;text-decoration:none;">Shop eBay (Paid Link) ↗</a>`
        );
      }
      return `<div style="padding:14px 16px;margin-bottom:12px;border-radius:12px;background:#101319;border:1px solid rgba(255,255,255,0.1);">
        <div style="font-size:15px;font-weight:700;color:#ffffff;margin-bottom:4px;">${escapeHtml(item.headline)}</div>
        <div style="font-size:13px;color:#9ba3b0;margin-bottom:12px;">${escapeHtml(item.detailLine)}</div>
        <div style="display:flex;flex-wrap:wrap;gap:10px;font-size:12px;">${ctas.join(' &nbsp; ')}</div>
      </div>`;
    })
    .join('');

  const html = `<div style="background:#07080a;color:#f4f5f8;font-family:system-ui,-apple-system,sans-serif;padding:24px;max-width:600px;margin:0 auto;border-radius:16px;">
    <div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#ff5a1f;font-weight:700;margin-bottom:8px;">${escapeHtml(SITE_BRAND_NAME)} · USD Sealed Telemetry</div>
    <h1 style="font-size:20px;color:#ffffff;margin:0 0 16px 0;">${escapeHtml(subject)}</h1>
    ${rowsHtml}
    <p style="font-size:11px;color:#8a929e;line-height:1.5;margin-top:18px;border-top:1px solid rgba(255,255,255,0.1);padding-top:12px;">
      ${escapeHtml(disclosure)}<br/>
      You requested this alert on ${escapeHtml(SITE_BRAND_NAME)}. <a href="${escapeHtml(unsubUrl)}" style="color:#ff7849;">Unsubscribe in 1 click</a>.
    </p>
  </div>`;

  const text = [
    subject,
    '',
    ...items.map(
      (i) =>
        `- ${i.headline}\n  ${i.detailLine}\n  Chart: ${i.pageUrl}${i.tcgUrl ? `\n  TCGplayer (Paid Link): ${i.tcgUrl}` : ''}${i.ebayUrl ? `\n  eBay (Paid Link): ${i.ebayUrl}` : ''}`
    ),
    '',
    disclosure,
    `Unsubscribe: ${unsubUrl}`,
  ].join('\n');

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        subject,
        html,
        text,
        headers: {
          'List-Unsubscribe': `<${unsubUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function dispatchPriceAlertNotifications(db: AppDb): Promise<{
  activeCount: number;
  triggeredCount: number;
  sentGroups: number;
  skippedNoEmailKey: number;
}> {
  const activeAlerts = await db
    .select()
    .from(sealedPriceAlerts)
    .where(eq(sealedPriceAlerts.isActive, true));

  if (activeAlerts.length === 0) {
    return { activeCount: 0, triggeredCount: 0, sentGroups: 0, skippedNoEmailKey: 0 };
  }

  const products = await db
    .select()
    .from(sealedProducts)
    .where(eq(sealedProducts.isActive, true));

  const siteUrl = getSiteUrl().replace(/\/+$/, '');
  const triggered = evaluateTriggeredPriceAlerts(activeAlerts, products, { siteUrl });
  if (triggered.length === 0) {
    return {
      activeCount: activeAlerts.length,
      triggeredCount: 0,
      sentGroups: 0,
      skippedNoEmailKey: 0,
    };
  }

  const groups = new Map<string, TriggeredPriceAlertItem[]>();
  for (const item of triggered) {
    const key = `${item.channel}:${item.destination}`;
    const arr = groups.get(key) ?? [];
    arr.push(item);
    groups.set(key, arr);
  }

  const resendApiKey = process.env.RESEND_API_KEY?.trim() || '';
  let sentGroups = 0;
  let skippedNoEmailKey = 0;
  const deadAlertIds: string[] = [];

  for (const [, groupItems] of groups) {
    const { channel, destination } = groupItems[0];
    let delivered = false;

    if (channel === 'discord_webhook') {
      const outcome = await sendDiscordAlertGroup(destination, groupItems, siteUrl);
      if (outcome === 'sent') {
        delivered = true;
      } else if (outcome === 'not_found') {
        deadAlertIds.push(...groupItems.map((g) => g.alertId));
      }
    } else if (channel === 'email') {
      if (!resendApiKey) {
        skippedNoEmailKey += groupItems.length;
        continue;
      }
      delivered = await sendResendEmailGroup(destination, groupItems, siteUrl, resendApiKey);
    }

    if (delivered) {
      sentGroups++;
      const now = new Date();
      for (const item of groupItems) {
        await db
          .update(sealedPriceAlerts)
          .set({
            lastNotifiedAt: now,
            lastNotifiedPriceCents: item.bestLiveCents,
            updatedAt: now,
          })
          .where(eq(sealedPriceAlerts.id, item.alertId));
      }
    }
  }

  if (deadAlertIds.length > 0) {
    await db
      .update(sealedPriceAlerts)
      .set({ isActive: false, updatedAt: new Date() })
      .where(inArray(sealedPriceAlerts.id, deadAlertIds));
  }

  if (skippedNoEmailKey > 0) {
    console.log(
      `Price alerts: ${skippedNoEmailKey} email alert(s) ready — add RESEND_API_KEY to dispatch emails.`
    );
  }

  return {
    activeCount: activeAlerts.length,
    triggeredCount: triggered.length,
    sentGroups,
    skippedNoEmailKey,
  };
}
