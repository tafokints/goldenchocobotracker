import { NextResponse } from 'next/server';
import { listPublishedTrackers } from '@/lib/multi-tracker';
import { computeSealedDealSignals, formatCentsUsd } from '@/lib/sealed-pricing';
import {
  getHubBoxMoversSummary,
  listSealedProducts,
  listSealedSetsSummary,
} from '@/lib/sealed-store';
import { getSiteUrl, SITE_BRAND_NAME } from '@/lib/site-config';

export const revalidate = 3600;

export async function GET() {
  const siteUrl = getSiteUrl();
  const [boxPulse, products, sets, trackers] = await Promise.all([
    getHubBoxMoversSummary().catch(() => null),
    listSealedProducts().catch(() => []),
    listSealedSetsSummary().catch(() => []),
    listPublishedTrackers().catch(() => []),
  ]);

  const signals = computeSealedDealSignals(products);

  const lines: string[] = [
    `# ${SITE_BRAND_NAME}`,
    '',
    `> Dual-source Magic: The Gathering sealed booster box market index, live below-MSRP & cross-venue arbitrage radar, 58 Collector-era expansion set hubs, and community-verified serialized card registries.`,
    '',
    '## Primary Canonical Destinations',
    `- [MTG Booster Box Price Directory & Market Index](${siteUrl}/boxes): Daily USD TCGplayer Market, TCG Low buy floors, PriceCharting eBay Sold comps, per-pack math, and Base-100 cohort indices across ${boxPulse?.totalSkus ?? 294} sealed SKUs (Oct 2019 – present).`,
    `- [Live MTG Booster Box Deals & Arbitrage Radar](${siteUrl}/boxes/deals): Algorithmic daily scan of boxes below launch MSRP, TCG Low floor steals, >=5% TCG-vs-eBay spreads, post-release pullbacks, and sealed case bulk discounts.`,
    `- [MTG Sealed Box Prices by Set](${siteUrl}/boxes/sets): Side-by-side Collector Box vs. Play/Set/Draft Box matrices across ${sets.length || 58} expansions.`,
    `- [Side-by-Side Box Comparator](${siteUrl}/boxes/compare): Normalized % return, USD price, and $/pack comparison up to 4 sealed SKUs.`,
    `- [Verification & Pricing Methodology](${siteUrl}/methodology): Evidence tiers, PSA/BGS/CGC census methodology, and dual-source sealed pricing rules.`,
    `- [Partnerships & Media Kit](${siteUrl}/partners): Editorial-safe sponsorships and private consignment/buyout introductions.`,
    '',
  ];

  if (boxPulse) {
    lines.push(
      '## Live Sealed Market Snapshot (USD)',
      `- Tracked Sealed SKUs: ${boxPulse.totalSkus} (${boxPulse.collectorBoxCount} English Collector Boxes, ${boxPulse.boosterBoxCount} English Play/Set/Draft Boxes)`,
      `- Median English Collector Booster Box: ${formatCentsUsd(boxPulse.medianCollectorCents)}`,
      `- Median English Play/Set/Draft Booster Box: ${formatCentsUsd(boxPulse.medianBoosterCents)}`,
      ...(boxPulse.topGainer
        ? [
            `- Top ${boxPulse.moverWindow} Mover: ${boxPulse.topGainer.name} (+${boxPulse.topGainer.pctChange.toFixed(1)}%, ${formatCentsUsd(boxPulse.topGainer.primaryPriceCents)}) — ${siteUrl}/boxes/${boxPulse.topGainer.slug}`,
          ]
        : []),
      `- Active Below/Near-MSRP Deals: ${signals.underOrNearMsrp.length} (${siteUrl}/boxes/deals#msrp)`,
      `- Active Cross-Venue Spreads (>=5%): ${signals.venueArbitrage.length} (${siteUrl}/boxes/deals#arbitrage)`,
      ''
    );
  }

  if (sets.length > 0) {
    lines.push('## Flagship Expansion Set Sealed Hubs');
    for (const s of sets.slice(0, 20)) {
      const cbb = s.collectorBox
        ? formatCentsUsd(
            s.collectorBox.latestTcgMarketCents ?? s.collectorBox.latestEbayMarketCents
          )
        : '—';
      const bb = s.boosterBox
        ? formatCentsUsd(s.boosterBox.latestTcgMarketCents ?? s.boosterBox.latestEbayMarketCents)
        : '—';
      lines.push(
        `- [${s.setName} (${s.setCode})](${siteUrl}/boxes/sets/${s.setSlug}): Collector Box ${cbb} · Booster Box ${bb} · ${s.skuCount} SKUs`
      );
    }
    lines.push('');
  }

  if (trackers.length > 0) {
    lines.push('## Verified Serialized Card Trackers');
    for (const t of trackers) {
      lines.push(
        `- [${t.name}](${siteUrl}/${t.slug}): ${t.foundCount}/${t.totalSerials} verified serials (${t.setName}) · Stats: ${siteUrl}/${t.slug}/stats`
      );
    }
    lines.push('');
  }

  return new NextResponse(lines.join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
}
