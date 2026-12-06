'use client';

import { useCallback, useSyncExternalStore } from 'react';
import {
  computeNetSellerCents,
  normalizeMatchKey,
  parseCsvLine,
  parsePriceToCents,
  SEALED_PRODUCT_TYPE_LABELS,
} from './sealed-pricing';
import type { SealedProductRecord } from './sealed-store';

export const MY_BOXES_STORAGE_KEY = 'gct:my-boxes:v1';
const MAX_BAG_ITEMS = 200;

export interface MyBoxEntry {
  slug: string;
  qty: number;
  /** Optional acquisition price per unit in USD cents */
  costCents: number | null;
  /** Optional target buy-below alert threshold in USD cents (local browser alert) */
  targetBuyCents?: number | null;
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

    const rawTarget = rec.targetBuyCents;
    const targetBuyCents =
      typeof rawTarget === 'number' && Number.isFinite(rawTarget) && rawTarget > 0
        ? Math.min(100_000_000, Math.round(rawTarget))
        : null;

    const addedAt =
      typeof rec.addedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rec.addedAt)
        ? rec.addedAt.slice(0, 10)
        : new Date().toISOString().slice(0, 10);

    seen.add(slug);
    clean.push({ slug, qty, costCents, targetBuyCents, addedAt });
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
  patch: { qty?: number; costCents?: number | null; targetBuyCents?: number | null }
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
        targetBuyCents:
          patch.targetBuyCents !== undefined &&
          patch.targetBuyCents !== null &&
          patch.targetBuyCents > 0
            ? Math.round(patch.targetBuyCents)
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
    ...(patch.targetBuyCents !== undefined
      ? {
          targetBuyCents:
            patch.targetBuyCents !== null && patch.targetBuyCents > 0
              ? Math.round(patch.targetBuyCents)
              : null,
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
    const existing = bySlug.get(item.slug);
    if (existing) {
      bySlug.set(item.slug, {
        ...existing,
        qty: item.qty,
        costCents: item.costCents ?? existing.costCents,
        targetBuyCents: item.targetBuyCents ?? existing.targetBuyCents ?? null,
      });
    } else {
      bySlug.set(item.slug, item);
    }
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

export const MAX_SHARE_BAG_ITEMS = 50;

/**
 * Compact URL parameter codec: `slug:qty:costCents[:targetBuyCents],slug2:qty`
 */
export function encodeBagParam(
  entries: MyBoxEntry[],
  options?: { includeCost?: boolean }
): string {
  const includeCost = options?.includeCost ?? true;
  return entries
    .slice(0, MAX_SHARE_BAG_ITEMS)
    .map((e) => {
      const base = `${e.slug}:${e.qty}`;
      const costPart = includeCost && e.costCents && e.costCents > 0 ? String(e.costCents) : '';
      const targetPart =
        includeCost && e.targetBuyCents && e.targetBuyCents > 0 ? String(e.targetBuyCents) : '';
      if (targetPart) {
        return `${base}:${costPart}:${targetPart}`;
      }
      return costPart ? `${base}:${costPart}` : base;
    })
    .join(',');
}

export function decodeBagParam(raw: string | null | undefined): MyBoxEntry[] {
  if (!raw || typeof raw !== 'string') return [];
  const today = new Date().toISOString().slice(0, 10);
  const parts = raw.split(',').slice(0, MAX_SHARE_BAG_ITEMS);
  const parsed: unknown[] = [];

  for (const part of parts) {
    const [slug, qtyStr, costStr, targetStr] = part.trim().split(':');
    if (!slug) continue;
    const qty = qtyStr !== undefined && qtyStr !== '' ? Number(qtyStr) : 1;
    const cost = costStr !== undefined && costStr !== '' ? Number(costStr) : null;
    const target = targetStr !== undefined && targetStr !== '' ? Number(targetStr) : null;
    parsed.push({
      slug,
      qty: Number.isFinite(qty) ? qty : 1,
      costCents: cost !== null && Number.isFinite(cost) && cost > 0 ? Math.round(cost) : null,
      targetBuyCents:
        target !== null && Number.isFinite(target) && target > 0 ? Math.round(target) : null,
      addedAt: today,
    });
  }

  return sanitizeEntries(parsed);
}

export interface TriggeredTargetBuyAlert {
  slug: string;
  targetBuyCents: number;
  bestLiveCents: number;
  venue: 'tcg_low' | 'tcg_market' | 'ebay';
  savingsBelowTargetCents: number;
}

export function evaluateTargetBuyAlerts(
  entries: MyBoxEntry[],
  productBySlug: Map<
    string,
    Pick<
      SealedProductRecord,
      'latestTcgLowCents' | 'latestTcgMarketCents' | 'latestEbayMarketCents'
    > & { latestSalesVolume?: number | null }
  >
): TriggeredTargetBuyAlert[] {
  const hits: TriggeredTargetBuyAlert[] = [];
  for (const entry of entries) {
    if (!entry.targetBuyCents || entry.targetBuyCents <= 0) continue;
    const prod = productBySlug.get(entry.slug);
    if (!prod) continue;

    const candidates: Array<{ cents: number; venue: 'tcg_low' | 'tcg_market' | 'ebay' }> = [];
    // Active TCGplayer buyable floor is `latestTcgLowCents`; only fall back to `latestTcgMarketCents`
    // when `latestTcgLowCents` is absent so stale Market < Low never fires a false buy alert.
    if (prod.latestTcgLowCents && prod.latestTcgLowCents > 0) {
      candidates.push({ cents: prod.latestTcgLowCents, venue: 'tcg_low' });
    } else if (prod.latestTcgMarketCents && prod.latestTcgMarketCents > 0) {
      candidates.push({ cents: prod.latestTcgMarketCents, venue: 'tcg_market' });
    }
    const tcgAnchor = prod.latestTcgLowCents ?? prod.latestTcgMarketCents;
    if (
      prod.latestEbayMarketCents &&
      prod.latestEbayMarketCents > 0 &&
      prod.latestSalesVolume !== undefined &&
      prod.latestSalesVolume !== null &&
      prod.latestSalesVolume >= 3 &&
      (!tcgAnchor || prod.latestEbayMarketCents >= Math.round(tcgAnchor * 0.55))
    ) {
      candidates.push({ cents: prod.latestEbayMarketCents, venue: 'ebay' });
    }
    if (candidates.length === 0) continue;

    candidates.sort((a, b) => a.cents - b.cents);
    const best = candidates[0];
    if (best.cents <= entry.targetBuyCents) {
      hits.push({
        slug: entry.slug,
        targetBuyCents: entry.targetBuyCents,
        bestLiveCents: best.cents,
        venue: best.venue,
        savingsBelowTargetCents: entry.targetBuyCents - best.cents,
      });
    }
  }
  return hits;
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
  productBySlug: Map<
    string,
    Pick<SealedProductRecord, 'latestTcgMarketCents' | 'latestEbayMarketCents'>
  >,
  valuationMode: 'gross' | 'net' = 'gross'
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
      const rowNet = unitNet * qty;
      totalMarketCents += rowMarket;
      totalNetSellerCents += rowNet;

      if (entry.costCents && entry.costCents > 0) {
        costBasisCoveredMarketCents += valuationMode === 'net' ? rowNet : rowMarket;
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

/**
 * Parses a My Boxes CSV backup OR a Collectr-style sealed CSV export and maps rows
 * back to known `SealedProductRecord` slugs.
 */
export function parseMyBoxesCsv(
  csvText: string,
  products: Array<Pick<SealedProductRecord, 'slug' | 'name' | 'setName' | 'setCode'>>
): MyBoxEntry[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const header = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const findCol = (patterns: RegExp[]): number =>
    header.findIndex((col) => patterns.some((rx) => rx.test(col)));

  const slugCol = findCol([/^slug$/]);
  const nameCol = findCol([/^product( name)?$/, /^item( name)?$/, /^name$/]);
  const setCol = findCol([/^set( name)?$/]);
  const qtyCol = findCol([/^qty$/, /^quantity$/, /^total quantity$/]);
  const costCol = findCol([
    /^paid/,
    /^average cost/,
    /^unit cost/,
    /^cost basis/,
    /^purchase price/,
  ]);
  const targetCol = findCol([/^target alert/, /^alert/, /^target buy/]);

  if (slugCol === -1 && nameCol === -1) return [];

  const bySlug = new Map(products.map((p) => [p.slug, p.slug]));
  const byNormName = new Map<string, string>();
  for (const p of products) {
    byNormName.set(normalizeMatchKey(p.name), p.slug);
    byNormName.set(normalizeMatchKey(`${p.setName} ${p.name}`), p.slug);
  }

  const today = new Date().toISOString().slice(0, 10);
  const imported: MyBoxEntry[] = [];

  for (let i = 1; i < lines.length; i++) {
    const vals = parseCsvLine(lines[i]);
    const rawSlug = slugCol >= 0 ? (vals[slugCol] ?? '').trim().toLowerCase() : '';
    const rawName = nameCol >= 0 ? (vals[nameCol] ?? '').trim() : '';
    const rawSet = setCol >= 0 ? (vals[setCol] ?? '').trim() : '';

    let matchedSlug = rawSlug && bySlug.has(rawSlug) ? rawSlug : undefined;
    if (!matchedSlug && rawName) {
      matchedSlug =
        byNormName.get(normalizeMatchKey(rawName)) ??
        (rawSet ? byNormName.get(normalizeMatchKey(`${rawSet} ${rawName}`)) : undefined);
    }
    if (!matchedSlug) continue;

    const rawQty = qtyCol >= 0 ? Number((vals[qtyCol] ?? '').trim()) : 1;
    const qty = Number.isFinite(rawQty) && rawQty >= 0 ? Math.min(999, Math.round(rawQty)) : 1;
    const costCents = costCol >= 0 ? parsePriceToCents(vals[costCol]) : null;
    const targetBuyCents = targetCol >= 0 ? parsePriceToCents(vals[targetCol]) : null;

    const prevIdx = imported.findIndex((x) => x.slug === matchedSlug);
    if (prevIdx >= 0) {
      // Aggregate duplicate multi-lot rows (e.g. Collectr exports with separate purchase lots)
      const prev = imported[prevIdx];
      const combinedQty = Math.min(999, prev.qty + qty);
      let combinedCost = prev.costCents ?? costCents;
      if (prev.costCents && costCents && prev.qty > 0 && qty > 0 && combinedQty > 0) {
        combinedCost = Math.round((prev.costCents * prev.qty + costCents * qty) / combinedQty);
      }
      imported[prevIdx] = {
        ...prev,
        qty: combinedQty,
        costCents: combinedCost,
        targetBuyCents: targetBuyCents ?? prev.targetBuyCents ?? null,
      };
    } else {
      imported.push({
        slug: matchedSlug,
        qty,
        costCents,
        targetBuyCents,
        addedAt: today,
      });
    }
  }

  return sanitizeEntries(imported);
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
    'TCGplayer Low (USD)',
    'Slug',
    'Target Alert (USD)',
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
      escapeCsvCell(centsToPlainDollars(prod?.latestTcgLowCents)),
      escapeCsvCell(entry.slug),
      escapeCsvCell(centsToPlainDollars(entry.targetBuyCents)),
    ].join(',');
  });

  return [header, ...rows].join('\n');
}
