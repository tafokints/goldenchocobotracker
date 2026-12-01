'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { computeNetSellerCents, SEALED_PRODUCT_TYPE_LABELS } from './sealed-pricing';
import type { SealedProductRecord } from './sealed-store';

export const MY_BOXES_STORAGE_KEY = 'gct:my-boxes:v1';
const MAX_BAG_ITEMS = 200;

export interface MyBoxEntry {
  slug: string;
  qty: number;
  /** Optional acquisition price per unit in USD cents */
  costCents: number | null;
  addedAt: string;
}

let cachedRaw: string | null | undefined = undefined;
let cachedEntries: MyBoxEntry[] = [];
const EMPTY_ENTRIES: MyBoxEntry[] = [];
const listeners = new Set<() => void>();

function sanitizeEntries(raw: unknown): MyBoxEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const clean: MyBoxEntry[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const slug = typeof rec.slug === 'string' ? rec.slug.trim().toLowerCase() : '';
    if (!slug || !/^[a-z0-9-]{2,140}$/.test(slug) || seen.has(slug)) continue;

    const rawQty = typeof rec.qty === 'number' ? rec.qty : Number(rec.qty);
    const qty = Number.isFinite(rawQty) && rawQty >= 0 ? Math.min(999, Math.round(rawQty)) : 1;

    const rawCost = rec.costCents;
    const costCents =
      typeof rawCost === 'number' && Number.isFinite(rawCost) && rawCost > 0
        ? Math.min(100_000_000, Math.round(rawCost))
        : null;

    const addedAt =
      typeof rec.addedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rec.addedAt)
        ? rec.addedAt.slice(0, 10)
        : new Date().toISOString().slice(0, 10);

    seen.add(slug);
    clean.push({ slug, qty, costCents, addedAt });
    if (clean.length >= MAX_BAG_ITEMS) break;
  }

  return clean;
}

export function readMyBoxesSnapshot(): MyBoxEntry[] {
  if (typeof window === 'undefined') return EMPTY_ENTRIES;
  try {
    const raw = window.localStorage.getItem(MY_BOXES_STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedEntries;
    }
    cachedRaw = raw;
    if (!raw) {
      cachedEntries = EMPTY_ENTRIES;
      return cachedEntries;
    }
    const parsed = JSON.parse(raw) as { items?: unknown } | unknown[];
    const items = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && 'items' in parsed
        ? (parsed as { items?: unknown }).items
        : [];
    cachedEntries = sanitizeEntries(items);
    return cachedEntries;
  } catch {
    cachedEntries = EMPTY_ENTRIES;
    return cachedEntries;
  }
}

function writeMyBoxesEntries(next: MyBoxEntry[]): void {
  if (typeof window === 'undefined') return;
  const clean = sanitizeEntries(next);
  try {
    const payload = JSON.stringify({ v: 1, items: clean });
    cachedRaw = payload;
    cachedEntries = clean;
    window.localStorage.setItem(MY_BOXES_STORAGE_KEY, payload);
  } catch {
    cachedEntries = clean;
  }
  for (const listener of listeners) {
    listener();
  }
}

function subscribeMyBoxes(callback: () => void): () => void {
  listeners.add(callback);
  const onStorage = (e: StorageEvent) => {
    if (e.key === MY_BOXES_STORAGE_KEY || e.key === null) {
      cachedRaw = undefined;
      callback();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    listeners.delete(callback);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

function getServerSnapshot(): MyBoxEntry[] {
  return EMPTY_ENTRIES;
}

export function toggleStarredBox(slug: string): boolean {
  const current = readMyBoxesSnapshot();
  const exists = current.some((item) => item.slug === slug);
  if (exists) {
    writeMyBoxesEntries(current.filter((item) => item.slug !== slug));
    return false;
  }
  writeMyBoxesEntries([
    ...current,
    {
      slug,
      qty: 1,
      costCents: null,
      addedAt: new Date().toISOString().slice(0, 10),
    },
  ]);
  return true;
}

export function upsertMyBoxEntry(
  slug: string,
  patch: { qty?: number; costCents?: number | null }
): void {
  const current = readMyBoxesSnapshot();
  const idx = current.findIndex((item) => item.slug === slug);
  if (idx === -1) {
    writeMyBoxesEntries([
      ...current,
      {
        slug,
        qty: patch.qty !== undefined ? Math.max(0, Math.min(999, Math.round(patch.qty))) : 1,
        costCents:
          patch.costCents !== undefined && patch.costCents !== null && patch.costCents > 0
            ? Math.round(patch.costCents)
            : null,
        addedAt: new Date().toISOString().slice(0, 10),
      },
    ]);
    return;
  }

  const next = [...current];
  const existing = next[idx];
  next[idx] = {
    ...existing,
    ...(patch.qty !== undefined
      ? { qty: Math.max(0, Math.min(999, Math.round(patch.qty))) }
      : {}),
    ...(patch.costCents !== undefined
      ? {
          costCents:
            patch.costCents !== null && patch.costCents > 0 ? Math.round(patch.costCents) : null,
        }
      : {}),
  };
  writeMyBoxesEntries(next);
}

export function removeMyBoxEntry(slug: string): void {
  const current = readMyBoxesSnapshot();
  writeMyBoxesEntries(current.filter((item) => item.slug !== slug));
}

export function importMyBoxesEntries(incoming: MyBoxEntry[], merge = true): void {
  if (!merge) {
    writeMyBoxesEntries(incoming);
    return;
  }
  const bySlug = new Map<string, MyBoxEntry>();
  for (const item of readMyBoxesSnapshot()) {
    bySlug.set(item.slug, item);
  }
  for (const item of incoming) {
    bySlug.set(item.slug, item);
  }
  writeMyBoxesEntries(Array.from(bySlug.values()));
}

export function clearMyBoxes(): void {
  writeMyBoxesEntries([]);
}

export function useMyBoxesEntries(): MyBoxEntry[] {
  return useSyncExternalStore(subscribeMyBoxes, readMyBoxesSnapshot, getServerSnapshot);
}

export function useIsBoxStarred(slug: string): boolean {
  const getStarred = useCallback(
    () => readMyBoxesSnapshot().some((item) => item.slug === slug),
    [slug]
  );
  const getServerStarred = useCallback(() => false, []);
  return useSyncExternalStore(subscribeMyBoxes, getStarred, getServerStarred);
}

/**
 * Compact URL parameter codec: `slug:qty:costCents,slug2:qty`
 */
export function encodeBagParam(entries: MyBoxEntry[]): string {
  return entries
    .slice(0, 50)
    .map((e) => {
      const base = `${e.slug}:${e.qty}`;
      return e.costCents && e.costCents > 0 ? `${base}:${e.costCents}` : base;
    })
    .join(',');
}

export function decodeBagParam(raw: string | null | undefined): MyBoxEntry[] {
  if (!raw || typeof raw !== 'string') return [];
  const today = new Date().toISOString().slice(0, 10);
  const parts = raw.split(',').slice(0, 50);
  const parsed: unknown[] = [];

  for (const part of parts) {
    const [slug, qtyStr, costStr] = part.trim().split(':');
    if (!slug) continue;
    const qty = qtyStr !== undefined && qtyStr !== '' ? Number(qtyStr) : 1;
    const cost = costStr !== undefined && costStr !== '' ? Number(costStr) : null;
    parsed.push({
      slug,
      qty: Number.isFinite(qty) ? qty : 1,
      costCents: cost !== null && Number.isFinite(cost) && cost > 0 ? Math.round(cost) : null,
      addedAt: today,
    });
  }

  return sanitizeEntries(parsed);
}

export interface MyBoxesTotals {
  starredCount: number;
  totalUnits: number;
  totalMarketCents: number;
  totalNetSellerCents: number;
  costBasisCoveredMarketCents: number;
  totalCostBasisCents: number;
  unrealizedGainCents: number | null;
  unrealizedGainPct: number | null;
  pricedWithCostCount: number;
}

export function computeMyBoxesTotals(
  entries: MyBoxEntry[],
  productBySlug: Map<string, Pick<SealedProductRecord, 'latestTcgMarketCents' | 'latestEbayMarketCents'>>
): MyBoxesTotals {
  let totalUnits = 0;
  let totalMarketCents = 0;
  let totalNetSellerCents = 0;
  let costBasisCoveredMarketCents = 0;
  let totalCostBasisCents = 0;
  let pricedWithCostCount = 0;

  for (const entry of entries) {
    const prod = productBySlug.get(entry.slug);
    const unitMarket = prod
      ? (prod.latestTcgMarketCents ?? prod.latestEbayMarketCents ?? null)
      : null;
    const qty = Math.max(0, entry.qty);
    totalUnits += qty;

    if (unitMarket && qty > 0) {
      const rowMarket = unitMarket * qty;
      const unitNet = computeNetSellerCents(unitMarket) ?? 0;
      totalMarketCents += rowMarket;
      totalNetSellerCents += unitNet * qty;

      if (entry.costCents && entry.costCents > 0) {
        costBasisCoveredMarketCents += rowMarket;
        totalCostBasisCents += entry.costCents * qty;
        pricedWithCostCount++;
      }
    }
  }

  const unrealizedGainCents =
    pricedWithCostCount > 0 ? costBasisCoveredMarketCents - totalCostBasisCents : null;
  const unrealizedGainPct =
    unrealizedGainCents !== null && totalCostBasisCents > 0
      ? Math.round((unrealizedGainCents / totalCostBasisCents) * 1000) / 10
      : null;

  return {
    starredCount: entries.length,
    totalUnits,
    totalMarketCents,
    totalNetSellerCents,
    costBasisCoveredMarketCents,
    totalCostBasisCents,
    unrealizedGainCents,
    unrealizedGainPct,
    pricedWithCostCount,
  };
}

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function centsToPlainDollars(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return '';
  return (cents / 100).toFixed(2);
}

export function formatMyBoxesCsv(
  entries: MyBoxEntry[],
  productBySlug: Map<string, SealedProductRecord>
): string {
  const header = [
    'Product',
    'Set',
    'Set Code',
    'Type',
    'Qty',
    'Paid Each (USD)',
    'TCGplayer Market (USD)',
    'eBay Sold (USD)',
    'Total Market (USD)',
    'Est Net Payout -13% (USD)',
    'Unrealized Gain/Loss (USD)',
    'Unrealized Gain/Loss (%)',
  ].join(',');

  const rows = entries.map((entry) => {
    const prod = productBySlug.get(entry.slug);
    const unitMarket = prod
      ? (prod.latestTcgMarketCents ?? prod.latestEbayMarketCents ?? null)
      : null;
    const rowMarket = unitMarket !== null ? unitMarket * entry.qty : null;
    const unitNet = computeNetSellerCents(unitMarket);
    const rowNet = unitNet !== null ? unitNet * entry.qty : null;
    const rowCost =
      entry.costCents && entry.qty > 0 ? entry.costCents * entry.qty : null;
    const gainCents =
      rowMarket !== null && rowCost !== null ? rowMarket - rowCost : null;
    const gainPct =
      gainCents !== null && rowCost && rowCost > 0
        ? ((gainCents / rowCost) * 100).toFixed(1)
        : '';

    return [
      escapeCsvCell(prod?.name ?? entry.slug),
      escapeCsvCell(prod?.setName ?? ''),
      escapeCsvCell(prod?.setCode ?? ''),
      escapeCsvCell(prod ? SEALED_PRODUCT_TYPE_LABELS[prod.productType] : ''),
      escapeCsvCell(entry.qty),
      escapeCsvCell(centsToPlainDollars(entry.costCents)),
      escapeCsvCell(centsToPlainDollars(prod?.latestTcgMarketCents)),
      escapeCsvCell(centsToPlainDollars(prod?.latestEbayMarketCents)),
      escapeCsvCell(centsToPlainDollars(rowMarket)),
      escapeCsvCell(centsToPlainDollars(rowNet)),
      escapeCsvCell(centsToPlainDollars(gainCents)),
      escapeCsvCell(gainPct),
    ].join(',');
  });

  return [header, ...rows].join('\n');
}
