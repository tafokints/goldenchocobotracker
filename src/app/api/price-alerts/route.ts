import { and, eq, inArray, isNull } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb, hasDatabaseEnv, sealedPriceAlerts, sealedProducts } from '@/db';
import {
  generateUnsubscribeToken,
  normalizeDiscordWebhookUrl,
  sendDiscordWelcomePing,
} from '@/lib/price-alerts';
import { checkPriceAlertRateLimit, extractClientIp, hashClientIp } from '@/lib/rate-limit';
import { formatCentsUsd } from '@/lib/sealed-pricing';
import { isTurnstileConfigured, verifyTurnstileToken } from '@/lib/turnstile';

export const dynamic = 'force-dynamic';

const alertItemSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[a-z0-9-]+$/),
  targetPriceCents: z.number().int().min(100).max(50_000_000),
});

const subscribeSchema = z.object({
  channel: z.enum(['email', 'discord_webhook']),
  destination: z.string().trim().min(5).max(260),
  ruleType: z.enum(['sku_target', 'deals_digest']).default('sku_target'),
  productSlug: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[a-z0-9-]+$/)
    .optional(),
  targetPriceCents: z.number().int().min(100).max(50_000_000).optional(),
  items: z.array(alertItemSchema).max(25).optional(),
  turnstileToken: z.string().optional(),
  website: z.string().optional(),
});

export async function POST(request: NextRequest) {
  if (!hasDatabaseEnv()) {
    return NextResponse.json(
      { error: 'Price alerts are temporarily unavailable.' },
      { status: 503 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = subscribeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'Please check your alert details and try again.',
        details: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const data = parsed.data;

  // Honeypot anti-bot trap
  if (data.website && data.website.trim().length > 0) {
    return NextResponse.json({ ok: true, count: 1 }, { status: 202 });
  }

  let normalizedDestination = '';
  if (data.channel === 'email') {
    const emailParse = z.string().email().max(180).safeParse(data.destination.toLowerCase());
    if (!emailParse.success) {
      return NextResponse.json(
        { error: 'Please enter a valid email address.' },
        { status: 400 }
      );
    }
    normalizedDestination = emailParse.data;
  } else {
    const cleanWebhook = normalizeDiscordWebhookUrl(data.destination);
    if (!cleanWebhook) {
      return NextResponse.json(
        {
          error:
            'Please paste a valid Discord channel webhook URL (https://discord.com/api/webhooks/...).',
        },
        { status: 400 }
      );
    }
    normalizedDestination = cleanWebhook;
  }

  const clientIp = extractClientIp(request.headers);
  const ipHash = hashClientIp(clientIp);

  if (isTurnstileConfigured()) {
    const captcha = await verifyTurnstileToken(data.turnstileToken, clientIp);
    if (!captcha.ok) {
      return NextResponse.json(
        { error: captcha.error || 'Verification check failed.' },
        { status: 400 }
      );
    }
  }

  try {
    const rateLimit = await checkPriceAlertRateLimit(ipHash);
    if (!rateLimit.allowed) {
      const retryAfterSec = Math.max(1, Math.ceil((rateLimit.resetAt - Date.now()) / 1000));
      return NextResponse.json(
        { error: rateLimit.reason || 'Too many alert requests. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(retryAfterSec) } }
      );
    }
  } catch {
    // Allow gracefully if Redis rate-limit check is unreachable
  }

  const db = getDb();
  let savedCount = 0;
  let firstToken = '';
  let summaryLabel = '';

  if (data.ruleType === 'deals_digest') {
    const [existing] = await db
      .select()
      .from(sealedPriceAlerts)
      .where(
        and(
          eq(sealedPriceAlerts.channel, data.channel),
          eq(sealedPriceAlerts.destination, normalizedDestination),
          eq(sealedPriceAlerts.ruleType, 'deals_digest'),
          isNull(sealedPriceAlerts.productSlug)
        )
      )
      .limit(1);

    const token = existing?.unsubscribeToken || generateUnsubscribeToken();
    firstToken = token;
    summaryLabel = 'Below-MSRP & Cross-Venue Arbitrage Digest';

    if (existing) {
      await db
        .update(sealedPriceAlerts)
        .set({ isActive: true, updatedAt: new Date() })
        .where(eq(sealedPriceAlerts.id, existing.id));
    } else {
      await db.insert(sealedPriceAlerts).values({
        channel: data.channel,
        destination: normalizedDestination,
        ruleType: 'deals_digest',
        productSlug: null,
        targetPriceCents: null,
        unsubscribeToken: token,
        isActive: true,
        submitterIpHash: ipHash,
      });
    }
    savedCount = 1;
  } else {
    const requestedItems: Array<{ slug: string; targetPriceCents: number }> =
      data.items && data.items.length > 0
        ? data.items
        : data.productSlug && data.targetPriceCents
          ? [{ slug: data.productSlug, targetPriceCents: data.targetPriceCents }]
          : [];

    if (requestedItems.length === 0) {
      return NextResponse.json(
        { error: 'Select at least one box and target USD price.' },
        { status: 400 }
      );
    }

    const slugs = Array.from(new Set(requestedItems.map((i) => i.slug)));
    const validProducts = await db
      .select({ slug: sealedProducts.slug, name: sealedProducts.name })
      .from(sealedProducts)
      .where(and(eq(sealedProducts.isActive, true), inArray(sealedProducts.slug, slugs)));
    const validNameBySlug = new Map(validProducts.map((p) => [p.slug, p.name]));

    const filteredItems = requestedItems.filter((i) => validNameBySlug.has(i.slug));
    if (filteredItems.length === 0) {
      return NextResponse.json(
        { error: 'Selected sealed product was not found.' },
        { status: 404 }
      );
    }

    for (const item of filteredItems) {
      const [existing] = await db
        .select()
        .from(sealedPriceAlerts)
        .where(
          and(
            eq(sealedPriceAlerts.channel, data.channel),
            eq(sealedPriceAlerts.destination, normalizedDestination),
            eq(sealedPriceAlerts.ruleType, 'sku_target'),
            eq(sealedPriceAlerts.productSlug, item.slug)
          )
        )
        .limit(1);

      const token = existing?.unsubscribeToken || generateUnsubscribeToken();
      if (!firstToken) firstToken = token;

      if (existing) {
        await db
          .update(sealedPriceAlerts)
          .set({
            targetPriceCents: item.targetPriceCents,
            isActive: true,
            lastNotifiedPriceCents: null,
            updatedAt: new Date(),
          })
          .where(eq(sealedPriceAlerts.id, existing.id));
      } else {
        await db.insert(sealedPriceAlerts).values({
          channel: data.channel,
          destination: normalizedDestination,
          ruleType: 'sku_target',
          productSlug: item.slug,
          targetPriceCents: item.targetPriceCents,
          unsubscribeToken: token,
          isActive: true,
          submitterIpHash: ipHash,
        });
      }
      savedCount++;
    }

    summaryLabel =
      filteredItems.length === 1
        ? `${validNameBySlug.get(filteredItems[0].slug)} <= ${formatCentsUsd(filteredItems[0].targetPriceCents)}`
        : `${filteredItems.length} My Boxes target price alerts`;
  }

  if (data.channel === 'discord_webhook' && firstToken) {
    await sendDiscordWelcomePing(normalizedDestination, summaryLabel, firstToken);
  }

  return NextResponse.json(
    {
      ok: true,
      count: savedCount,
      message:
        data.channel === 'discord_webhook'
          ? `Connected! ${savedCount === 1 ? 'Your alert is' : `${savedCount} alerts are`} active and a test confirmation was sent to Discord.`
          : `Saved! ${savedCount === 1 ? 'Your price alert is' : `${savedCount} price alerts are`} active — we'll email you when live floors hit your target (1-click unsubscribe anytime).`,
    },
    { status: 201 }
  );
}
