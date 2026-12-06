'use client';

import { useEffect, useMemo, useState } from 'react';
import CollectorBoxIndexChart from '@/components/CollectorBoxIndexChart';
import MyBoxesPanel from '@/components/MyBoxesPanel';
import SealedBoxesDirectory from '@/components/SealedBoxesDirectory';
import SealedYearlyPerformance from '@/components/SealedYearlyPerformance';
import {
  decodeBagParam,
  evaluateTargetBuyAlerts,
  useMyBoxesEntries,
  type MyBoxEntry,
} from '@/lib/my-boxes-store';
import type {
  CalendarYearPerformance,
  CollectorBoxIndexPoint,
  ReleaseYearCohort,
} from '@/lib/sealed-pricing';
import type { SealedProductRecord } from '@/lib/sealed-store';

export type BoxesViewTab = 'directory' | 'index' | 'my-boxes';

interface BoxesWorkspaceProps {
  products: SealedProductRecord[];
  calendarYears: CalendarYearPerformance[];
  releaseCohorts: ReleaseYearCohort[];
  indexSeries: CollectorBoxIndexPoint[];
}

export default function BoxesWorkspace({
  products,
  calendarYears,
  releaseCohorts,
  indexSeries,
}: BoxesWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<BoxesViewTab>('directory');
  const [sharedBag, setSharedBag] = useState<MyBoxEntry[] | null>(null);
  const myBoxes = useMyBoxesEntries();
  const productBySlug = useMemo(() => new Map(products.map((p) => [p.slug, p])), [products]);
  const triggeredAlerts = useMemo(
    () => evaluateTargetBuyAlerts(myBoxes, productBySlug),
    [myBoxes, productBySlug]
  );

  useEffect(() => {
    const syncFromUrl = () => {
      const params = new URLSearchParams(window.location.search);
      const view = params.get('view');
      const bagParam = params.get('bag');

      if (bagParam) {
        const decoded = decodeBagParam(bagParam);
        if (decoded.length > 0) {
          setSharedBag(decoded);
          setActiveTab('my-boxes');
          return;
        }
      } else {
        setSharedBag(null);
      }

      if (view === 'index' || view === 'my-boxes' || view === 'directory') {
        setActiveTab(view);
      } else {
        setActiveTab('directory');
      }
    };

    syncFromUrl();
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, []);

  const latestSyncIso = (() => {
    let best = '';
    for (const p of products) {
      if (p.lastSyncedAt && p.lastSyncedAt.slice(0, 10) > best) {
        best = p.lastSyncedAt.slice(0, 10);
      }
    }
    return best || null;
  })();

  const switchTab = (tab: BoxesViewTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (tab === 'directory') {
        params.delete('view');
      } else {
        params.set('view', tab);
      }
      if (tab !== 'my-boxes') {
        params.delete('bag');
        setSharedBag(null);
      }
      const qs = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    }
  };

  const dismissSharedBag = () => {
    setSharedBag(null);
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      params.delete('bag');
      const qs = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Machined Recessed Segmented Control (@adhidesign tactile pill track) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Box tracker views"
          className="neon-recessed inline-flex flex-wrap items-center gap-1 rounded-full p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'directory'}
            onClick={() => switchTab('directory')}
            className={`min-h-[36px] rounded-full px-4 py-1.5 text-xs sm:text-[13px] font-semibold transition-all cursor-pointer ${
              activeTab === 'directory'
                ? 'neon-pill-ember'
                : 'text-chocobo-muted hover:text-white'
            }`}
          >
            Directory
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'index'}
            onClick={() => switchTab('index')}
            className={`min-h-[36px] rounded-full px-4 py-1.5 text-xs sm:text-[13px] font-semibold transition-all cursor-pointer ${
              activeTab === 'index'
                ? 'neon-pill-ember'
                : 'text-chocobo-muted hover:text-white'
            }`}
          >
            Market Index &amp; Vintages
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'my-boxes'}
            onClick={() => switchTab('my-boxes')}
            className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs sm:text-[13px] font-semibold transition-all cursor-pointer ${
              activeTab === 'my-boxes'
                ? 'neon-pill-cobalt'
                : 'text-chocobo-muted hover:text-white'
            }`}
          >
            <span>★ My Boxes</span>
            {myBoxes.length > 0 ? (
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                  activeTab === 'my-boxes'
                    ? 'bg-black/25 text-white'
                    : 'bg-white/10 text-white/90'
                }`}
              >
                {myBoxes.length}
              </span>
            ) : null}
            {triggeredAlerts.length > 0 ? (
              <span
                title={`${triggeredAlerts.length} target buy price ${triggeredAlerts.length === 1 ? 'alert' : 'alerts'} triggered`}
                className="rounded-full border border-emerald-300/60 bg-emerald-500/25 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-200 tabular-nums"
              >
                {triggeredAlerts.length} Hit
              </span>
            ) : null}
          </button>
        </div>

        <div className="hidden sm:flex items-center gap-2 font-mono text-[11px] text-chocobo-muted tabular-nums">
          <span className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-white/80">
            USD
          </span>
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          <span>
            {latestSyncIso ? `Snapshots as of ${latestSyncIso}` : 'TCGCSV + PriceCharting Sync'}
          </span>
        </div>
      </div>

      {activeTab === 'directory' ? (
        <SealedBoxesDirectory
          products={products}
          onOpenMyBoxes={() => switchTab('my-boxes')}
        />
      ) : null}

      {activeTab === 'index' ? (
        <div className="space-y-5 sm:space-y-6">
          <CollectorBoxIndexChart series={indexSeries} />
          <SealedYearlyPerformance
            calendarYears={calendarYears}
            releaseCohorts={releaseCohorts}
          />
        </div>
      ) : null}

      {activeTab === 'my-boxes' ? (
        <MyBoxesPanel
          products={products}
          sharedBagEntries={sharedBag}
          onDismissSharedBag={dismissSharedBag}
          onBrowseDirectory={() => switchTab('directory')}
        />
      ) : null}
    </div>
  );
}
