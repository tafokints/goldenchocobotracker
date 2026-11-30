import { resolveCardLinks } from '@/lib/affiliate';
import { formatGradingDisplay, formatSubgradesCompact } from '@/lib/grading';
import { GOLDEN_CHOCOBO_ICONIC_NUMBERS, getIconicLabel } from '@/lib/iconic-numbers';
import { dedupeCardPriceHistory } from '@/lib/stats';
import {
  DISCOVERY_KIND_LABELS,
  PULL_CHANNEL_LABELS,
  VERIFICATION_TIER_LABELS,
  type ResolvedCard,
} from '@/lib/types';

/**
 * Escapes a CSV cell per RFC 4180 and neutralizes Excel/Sheets formula injection
 * (cells starting with =, +, -, @, tab, or carriage return).
 */
export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  let str = String(value);

  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }

  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }

  return str;
}

export function cardsToCsv(
  cards: ResolvedCard[],
  iconicMap: Record<number, string> = GOLDEN_CHOCOBO_ICONIC_NUMBERS
): string {
  const headers = [
    'serial_number',
    'name',
    'iconic_tag',
    'status',
    'found_by',
    'date_found',
    'pull_channel',
    'region',
    'latest_sale_usd',
    'latest_sale_date',
    'recorded_sales_count',
    'grading_service',
    'grade',
    'grade_label',
    'cert_number',
    'date_graded',
    'pull_source_url',
    'marketplace_url',
    'verification_tier',
    'discovery_kind',
    'subgrades',
    'notes',
  ];

  const rows = cards.map((card) => {
    const { pullSourceUrl, marketplaceUrl } = resolveCardLinks(card);
    return [
      card.id,
      card.name,
      getIconicLabel(card.id, iconicMap) || '',
      card.found ? 'Found' : 'Not Found',
      card.foundBy || '',
      card.dateFound || '',
      card.pullChannel ? PULL_CHANNEL_LABELS[card.pullChannel] : '',
      card.region || '',
      typeof card.price === 'number' ? card.price : '',
      card.priceDate || '',
      card.priceHistory?.length || 0,
      card.grading?.service || '',
      card.grading?.grade ?? '',
      card.grading?.gradeLabel || '',
      card.grading?.certNumber || '',
      card.grading?.dateGraded || '',
      pullSourceUrl || '',
      marketplaceUrl || '',
      card.verificationTier ? VERIFICATION_TIER_LABELS[card.verificationTier] : '',
      card.discoveryKind ? DISCOVERY_KIND_LABELS[card.discoveryKind] : '',
      formatSubgradesCompact(card.grading?.subgrades) || '',
      card.notes || '',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [headers.join(','), ...rows].join('\r\n');
}

export function priceEventsToCsv(cards: ResolvedCard[], padWidth?: number): string {
  const effectivePadWidth = padWidth ?? Math.max(2, (cards.length || 77).toString().length);
  const headers = [
    'serial',
    'series_slug',
    'date',
    'price_usd',
    'grade_at_sale',
    'cert_number',
    'subgrades',
    'platform',
    'source_url',
    'sold_by',
    'sold_to',
  ];

  interface EventRow {
    serialNum: number;
    serialLabel: string;
    seriesSlug: string;
    date: string;
    timestamp: number;
    priceUsd: number;
    gradeAtSale: string;
    certNumber: string;
    subgrades: string;
    platform: string;
    sourceUrl: string;
    soldBy: string;
    soldTo: string;
  }

  const events: EventRow[] = [];

  for (const card of cards) {
    if (!card.found) continue;
    const serialLabel = `#${card.id.toString().padStart(effectivePadWidth, '0')}`;
    const seriesSlug = card.seriesSlug || '';
    const deduped = dedupeCardPriceHistory(card.priceHistory);
    const seenKeys = new Set<string>();

    for (const entry of deduped) {
      const dateStr = entry.date.trim();
      seenKeys.add(`${Math.round(entry.price * 100)}|${dateStr}`);
      const effectiveGrade =
        entry.gradeAtSale !== undefined ? entry.gradeAtSale : (card.grading ?? null);
      const matchesCurrentSlab = Boolean(
        effectiveGrade &&
          card.grading &&
          (entry.gradeAtSale === undefined ||
            (entry.gradeAtSale !== null &&
              entry.gradeAtSale.service.trim().toUpperCase() ===
                card.grading.service.trim().toUpperCase() &&
              entry.gradeAtSale.grade === card.grading.grade))
      );
      const ts = new Date(dateStr).getTime();

      events.push({
        serialNum: card.id,
        serialLabel,
        seriesSlug,
        date: dateStr,
        timestamp: Number.isNaN(ts) ? 0 : ts,
        priceUsd: entry.price,
        gradeAtSale: effectiveGrade ? formatGradingDisplay(effectiveGrade) : 'Raw',
        certNumber: matchesCurrentSlab ? card.grading?.certNumber || '' : '',
        subgrades: matchesCurrentSlab ? formatSubgradesCompact(card.grading?.subgrades) || '' : '',
        platform: entry.platform || '',
        sourceUrl: entry.sourceUrl || '',
        soldBy: entry.soldBy || '',
        soldTo: entry.soldTo || '',
      });
    }

    if (typeof card.price === 'number' && card.priceDate) {
      const dateStr = card.priceDate.trim();
      const key = `${Math.round(card.price * 100)}|${dateStr}`;
      if (!seenKeys.has(key)) {
        const ts = new Date(dateStr).getTime();
        const { marketplaceUrl } = resolveCardLinks(card);
        events.push({
          serialNum: card.id,
          serialLabel,
          seriesSlug,
          date: dateStr,
          timestamp: Number.isNaN(ts) ? 0 : ts,
          priceUsd: card.price,
          gradeAtSale: card.grading ? formatGradingDisplay(card.grading) : 'Raw',
          certNumber: card.grading?.certNumber || '',
          subgrades: formatSubgradesCompact(card.grading?.subgrades) || '',
          platform: card.marketplaceLabel || '',
          sourceUrl: marketplaceUrl || '',
          soldBy: '',
          soldTo: '',
        });
      }
    }
  }

  events.sort((a, b) => a.timestamp - b.timestamp || a.serialNum - b.serialNum);

  const rows = events.map((ev) =>
    [
      ev.serialLabel,
      ev.seriesSlug,
      ev.date,
      ev.priceUsd,
      ev.gradeAtSale,
      ev.certNumber,
      ev.subgrades,
      ev.platform,
      ev.sourceUrl,
      ev.soldBy,
      ev.soldTo,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\r\n');
}
