import { formatGradingDisplay } from '@/lib/grading';
import { GOLDEN_CHOCOBO_ICONIC_NUMBERS, getIconicLabel } from '@/lib/iconic-numbers';
import type { ResolvedCard } from '@/lib/types';

export type ActivityEventType = 'pull' | 'sale' | 'grading' | 'sighting';

export interface ActivityEvent {
  id: string;
  cardId: number;
  paddedId: string;
  type: ActivityEventType;
  date: string;
  timestamp: number;
  title: string;
  summary: string;
  iconicLabel: string | null;
  seriesSlug?: string;
}

/**
 * Extracts a chronological feed of verified discovery, sighting, sale, and grading events across cards.
 * Used by both the homepage Latest Activity Strip and `/feed.xml` RSS feed.
 */
export function buildRecentActivity(
  cards: ResolvedCard[],
  options?: { limit?: number; iconicMap?: Record<number, string>; padWidth?: number }
): ActivityEvent[] {
  const limit = options?.limit ?? 8;
  const iconicMap = options?.iconicMap ?? GOLDEN_CHOCOBO_ICONIC_NUMBERS;
  const padWidth = options?.padWidth ?? 2;

  const events: ActivityEvent[] = [];

  for (const card of cards) {
    const paddedId = card.id.toString().padStart(padWidth, '0');
    const iconicLabel = getIconicLabel(card.id, iconicMap);
    const idPrefix = card.seriesSlug ? `${card.seriesSlug}-` : '';

    const seenSales = new Set<string>();
    const saleDates = new Set<string>();

    for (const entry of card.priceHistory || []) {
      const normalizedDate = entry.date.trim();
      const key = `${normalizedDate}-${entry.price}`;
      if (seenSales.has(key)) continue;
      seenSales.add(key);

      const ts = new Date(normalizedDate).getTime();
      if (!Number.isNaN(ts)) {
        saleDates.add(normalizedDate);
        events.push({
          id: `sale-${idPrefix}${card.id}-${normalizedDate}-${entry.price}`,
          cardId: card.id,
          paddedId,
          type: 'sale',
          date: normalizedDate,
          timestamp: ts,
          title: `#${paddedId} Sold — $${entry.price.toLocaleString()}`,
          summary: `Reported sale for #${paddedId} at $${entry.price.toLocaleString()}${
            entry.soldTo ? ` to ${entry.soldTo}` : ''
          }.`,
          iconicLabel,
          seriesSlug: card.seriesSlug,
        });
      }
    }

    if (
      typeof card.price === 'number' &&
      card.priceDate &&
      !seenSales.has(`${card.priceDate.trim()}-${card.price}`)
    ) {
      const normalizedDate = card.priceDate.trim();
      const ts = new Date(normalizedDate).getTime();
      if (!Number.isNaN(ts)) {
        saleDates.add(normalizedDate);
        events.push({
          id: `sale-${idPrefix}${card.id}-${normalizedDate}-${card.price}`,
          cardId: card.id,
          paddedId,
          type: 'sale',
          date: normalizedDate,
          timestamp: ts,
          title: `#${paddedId} Sold — $${card.price.toLocaleString()}`,
          summary: `Reported sale for #${paddedId} at $${card.price.toLocaleString()}.`,
          iconicLabel,
          seriesSlug: card.seriesSlug,
        });
      }
    }

    if (card.found && card.dateFound) {
      const normalizedFoundDate = card.dateFound.trim();
      const ts = new Date(normalizedFoundDate).getTime();
      if (!Number.isNaN(ts)) {
        if (card.discoveryKind === 'first_sighting') {
          events.push({
            id: `sighting-${idPrefix}${card.id}-${normalizedFoundDate}`,
            cardId: card.id,
            paddedId,
            type: 'sighting',
            date: normalizedFoundDate,
            timestamp: ts,
            title: `#${paddedId} Sighted${card.foundBy ? ` (${card.foundBy})` : ''}`,
            summary: `Serialized #${paddedId} sighted${card.foundBy ? ` via ${card.foundBy}` : ''}${
              card.region ? ` (${card.region})` : ''
            }.`,
            iconicLabel,
            seriesSlug: card.seriesSlug,
          });
        } else if (
          card.discoveryKind === 'completed_sale' &&
          saleDates.has(normalizedFoundDate)
        ) {
          // Avoid emitting a redundant PULL event on the exact same date as a completed_sale comp
        } else {
          events.push({
            id: `pull-${idPrefix}${card.id}-${normalizedFoundDate}`,
            cardId: card.id,
            paddedId,
            type: 'pull',
            date: normalizedFoundDate,
            timestamp: ts,
            title: `#${paddedId} Pulled${card.foundBy ? ` by ${card.foundBy}` : ''}`,
            summary: `Serialized #${paddedId} discovered${card.foundBy ? ` by ${card.foundBy}` : ''}${
              card.region ? ` (${card.region})` : ''
            }.`,
            iconicLabel,
            seriesSlug: card.seriesSlug,
          });
        }
      }
    }

    if (card.grading && card.grading.dateGraded) {
      const ts = new Date(card.grading.dateGraded).getTime();
      if (!Number.isNaN(ts)) {
        const gradeDisplay = formatGradingDisplay(card.grading);
        events.push({
          id: `grade-${idPrefix}${card.id}-${card.grading.dateGraded}`,
          cardId: card.id,
          paddedId,
          type: 'grading',
          date: card.grading.dateGraded,
          timestamp: ts,
          title: `#${paddedId} Graded ${gradeDisplay}`,
          summary: `#${paddedId} received ${gradeDisplay}${
            card.grading.certNumber ? ` (Cert #${card.grading.certNumber})` : ''
          }.`,
          iconicLabel,
          seriesSlug: card.seriesSlug,
        });
      }
    }
  }

  return events
    .sort((a, b) => b.timestamp - a.timestamp || b.cardId - a.cardId)
    .slice(0, limit);
}
