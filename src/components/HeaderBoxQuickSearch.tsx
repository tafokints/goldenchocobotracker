'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MagnifyingGlassIcon, XMarkIcon } from '@heroicons/react/24/outline';
import {
  formatCentsUsd,
  getOutOfScopeSearchHint,
  getPrintStatus,
  matchesBoxQuery,
  scoreBoxQueryMatch,
  SEALED_LANGUAGE_LABELS,
  SEALED_PRODUCT_TYPE_LABELS,
} from '@/lib/sealed-pricing';
import type { QuickSearchBoxItem } from '@/lib/sealed-store';
import { useDialogAccessibility } from '@/lib/useDialogAccessibility';

interface HeaderBoxQuickSearchProps {
  boxes: QuickSearchBoxItem[];
}

function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  return (el as HTMLElement).isContentEditable === true;
}

export default function HeaderBoxQuickSearch({ boxes }: HeaderBoxQuickSearchProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const closeDialog = useCallback(() => {
    setOpen(false);
  }, []);

  useDialogAccessibility({
    isOpen: open,
    containerRef: dialogRef,
    onClose: closeDialog,
    lockBodyScroll: true,
    restoreFocusRef: triggerRef,
  });

  // Global "/" and Cmd/Ctrl+K keyboard shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((prev) => !prev);
        return;
      }
      if (
        e.key === '/' &&
        !e.defaultPrevented &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !open &&
        !isEditableElement(document.activeElement) &&
        !document.querySelector('input[placeholder^="Search #"]')
      ) {
        e.preventDefault();
        setOpen(true);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      setActiveIndex(0);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    } else {
      setQuery('');
    }
  }, [open]);

  const matches = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      // Default top flagship English boxes sorted by price descending
      return [...boxes]
        .filter(
          (b) =>
            b.language === 'en' &&
            (b.productType === 'collector_box' ||
              b.productType === 'play_box' ||
              b.productType === 'set_box' ||
              b.productType === 'draft_box')
        )
        .sort((a, b) => (b.primaryPriceCents ?? 0) - (a.primaryPriceCents ?? 0))
        .slice(0, 8);
    }

    return boxes
      .filter((b) => matchesBoxQuery(b, trimmed))
      .sort((a, b) => {
        const scoreDiff = scoreBoxQueryMatch(b, trimmed) - scoreBoxQueryMatch(a, trimmed);
        if (scoreDiff !== 0) return scoreDiff;
        return (b.primaryPriceCents ?? 0) - (a.primaryPriceCents ?? 0);
      })
      .slice(0, 10);
  }, [boxes, query]);

  const outOfScopeHint = useMemo(
    () => (matches.length === 0 && query.trim() ? getOutOfScopeSearchHint(query) : null),
    [matches.length, query]
  );

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-quick-search-idx="${activeIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const navigateToSlug = (slug: string) => {
    setOpen(false);
    router.push(`/boxes/${slug}`);
  };

  const navigateToFullDirectory = () => {
    const q = query.trim();
    setOpen(false);
    const targetUrl = q ? `/boxes?type=all&q=${encodeURIComponent(q)}` : '/boxes';
    if (typeof window !== 'undefined' && window.location.pathname === '/boxes') {
      window.history.pushState(null, '', targetUrl);
      window.dispatchEvent(new PopStateEvent('popstate'));
      return;
    }
    router.push(targetUrl);
  };

  if (boxes.length === 0) {
    return null;
  }

  return (
    <>
      {/* Desktop Trigger Pill & Mobile Icon Button */}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Quick search MTG booster boxes (press /)"
        className="inline-flex items-center gap-2 rounded-lg border border-chocobo-gold/25 bg-chocobo-surface/80 hover:border-chocobo-gold/55 hover:bg-chocobo-surface px-2.5 py-1.5 min-h-[40px] text-xs text-chocobo-light/75 transition-colors cursor-pointer shrink-0"
      >
        <MagnifyingGlassIcon className="h-4 w-4 text-chocobo-gold shrink-0" aria-hidden="true" />
        <span className="hidden md:inline text-chocobo-light/65">Jump to box…</span>
        <kbd className="hidden md:inline-flex items-center justify-center rounded border border-chocobo-gold/30 bg-chocobo-dark px-1.5 py-0.5 font-mono text-[10px] text-chocobo-gold">
          /
        </kbd>
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center px-3 pt-6 sm:pt-20">
          <div
            aria-hidden="true"
            onClick={closeDialog}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          />

          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="Quick search booster boxes"
            tabIndex={-1}
            className="relative z-10 w-full max-w-xl overflow-hidden rounded-xl border border-chocobo-gold/40 bg-chocobo-surface shadow-2xl"
          >
            <div className="flex items-center gap-2.5 border-b border-chocobo-gold/15 px-3.5 py-3">
              <MagnifyingGlassIcon
                className="h-5 w-5 text-chocobo-gold shrink-0"
                aria-hidden="true"
              />
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveIndex((prev) =>
                      matches.length > 0 ? (prev + 1) % matches.length : 0
                    );
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveIndex((prev) =>
                      matches.length > 0 ? (prev - 1 + matches.length) % matches.length : 0
                    );
                  } else if (e.key === 'Enter' && matches[activeIndex]) {
                    e.preventDefault();
                    navigateToSlug(matches[activeIndex].slug);
                  }
                }}
                placeholder="Type set, code, or alias (FF, LOTR, MH3, Play Box, Eldraine)…"
                aria-label="Search MTG sealed boxes"
                className="flex-1 bg-transparent text-base sm:text-sm text-chocobo-light placeholder:text-chocobo-light/40 focus:outline-none"
              />
              <button
                type="button"
                onClick={closeDialog}
                aria-label="Close box search"
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded p-1.5 text-chocobo-light/50 hover:text-chocobo-gold transition-colors cursor-pointer"
              >
                <XMarkIcon className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div
              ref={listRef}
              className="max-h-[54vh] sm:max-h-80 overflow-y-auto divide-y divide-chocobo-gold/10"
            >
              {matches.map((item, idx) => {
                const isActive = idx === activeIndex;
                const pos = (item.change30dPct ?? 0) > 0;
                const neg = (item.change30dPct ?? 0) < 0;

                return (
                  <button
                    key={item.slug}
                    type="button"
                    data-quick-search-idx={idx}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => navigateToSlug(item.slug)}
                    className={`w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors cursor-pointer ${
                      isActive ? 'bg-chocobo-gold/15' : 'hover:bg-chocobo-gold/[0.06]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-medium text-chocobo-light truncate">
                        {item.name}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-chocobo-light/55">
                        <span className="font-mono text-chocobo-gold">{item.setCode}</span>
                        <span>·</span>
                        <span>{SEALED_PRODUCT_TYPE_LABELS[item.productType]}</span>
                        {item.edition === 'special_edition' ? (
                          <span className="rounded border border-amber-400/35 bg-amber-400/10 px-1.5 py-0.5 text-[10px] text-amber-200">
                            Holiday SE
                          </span>
                        ) : null}
                        {getPrintStatus(item.releaseDate) === 'pre_release' ? (
                          <span className="rounded border border-sky-400/35 bg-sky-400/15 px-1.5 py-0.5 text-[10px] text-sky-200">
                            Pre-Release
                          </span>
                        ) : null}
                        {item.language !== 'en' ? (
                          <>
                            <span>·</span>
                            <span>{SEALED_LANGUAGE_LABELS[item.language]}</span>
                          </>
                        ) : null}
                      </div>
                    </div>

                    <div className="shrink-0 text-right tabular-nums">
                      <div className="text-xs sm:text-sm font-semibold text-chocobo-gold">
                        {formatCentsUsd(item.primaryPriceCents)}
                      </div>
                      {item.change30dPct !== null ? (
                        <div
                          className={`text-[10px] font-medium ${
                            pos
                              ? 'text-emerald-300'
                              : neg
                                ? 'text-rose-300'
                                : 'text-chocobo-light/50'
                          }`}
                        >
                          30D {pos ? '+' : ''}
                          {item.change30dPct.toFixed(1)}%
                        </div>
                      ) : null}
                    </div>
                  </button>
                );
              })}

              {matches.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs sm:text-sm text-chocobo-light/55 space-y-2">
                  <div>
                    No boxes matched &ldquo;{query}&rdquo;. Try a set name or code like{' '}
                    <span className="font-mono text-chocobo-gold">FIN</span>,{' '}
                    <span className="font-mono text-chocobo-gold">LTR</span>, or{' '}
                    <span className="font-mono text-chocobo-gold">MH3</span>.
                  </div>
                  {outOfScopeHint ? (
                    <div className="mx-auto max-w-md rounded-lg border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200/90">
                      {outOfScopeHint}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-chocobo-gold/15 bg-chocobo-dark/80 px-4 py-2 text-[11px] text-chocobo-light/50">
              <span className="hidden sm:inline">↑↓ Navigate · Enter to open · Esc to close</span>
              <span className="sm:hidden">USD market prices</span>
              <div className="flex items-center gap-3 shrink-0">
                {matches[activeIndex] ? (
                  <button
                    type="button"
                    onClick={() => {
                      const codeSlug = matches[activeIndex].setCode.toLowerCase();
                      setOpen(false);
                      router.push(`/boxes/sets/${codeSlug}`);
                    }}
                    className="text-chocobo-light/80 hover:text-chocobo-gold hover:underline cursor-pointer font-mono"
                  >
                    {matches[activeIndex].setCode} Set Hub →
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={navigateToFullDirectory}
                  className="text-chocobo-gold hover:underline cursor-pointer"
                >
                  Full Directory →
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
