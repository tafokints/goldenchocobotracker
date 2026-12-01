'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isValidTrackerSlug } from '@/lib/routing';

export default function TrackerNotFound() {
  const pathname = usePathname() || '';
  const match = pathname.match(/^\/([a-z0-9-]+)(?:\/|$)/i);
  const candidate = match ? match[1].toLowerCase() : null;
  const trackerSlug = candidate && isValidTrackerSlug(candidate) ? candidate : null;
  const trackerHomeHref = trackerSlug ? `/${trackerSlug}` : '/';
  const trackerStatsHref = trackerSlug ? `/${trackerSlug}/stats` : '/';

  return (
    <main className="w-full max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 py-12 sm:py-20 flex items-center justify-center">
      <section
        aria-labelledby="tracker-not-found-title"
        className="w-full max-w-lg bg-chocobo-surface border border-chocobo-gold/35 rounded-lg p-6 sm:p-8 text-center space-y-5"
      >
        <div className="mx-auto w-24 h-32 rounded-md border border-chocobo-gold/25 bg-chocobo-recessed flex flex-col items-center justify-center select-none">
          <span className="font-display text-3xl font-bold text-chocobo-gold/80 tabular-nums">
            #???
          </span>
          <span className="text-[10px] uppercase tracking-widest text-chocobo-muted mt-1">
            Not Listed
          </span>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs uppercase tracking-widest font-semibold text-chocobo-gold">
            404 &middot; Entry Not Found
          </p>
          <h1
            id="tracker-not-found-title"
            className="font-display text-2xl sm:text-3xl font-bold text-chocobo-light"
          >
            Serial Not In This Ledger
          </h1>
          <p className="text-sm text-chocobo-muted leading-relaxed">
            This serial number or tracker route doesn&rsquo;t exist in this ledger. Check the serial
            range on the tracker overview or browse all published trackers in the hub.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-center gap-2.5 pt-1">
          <Link
            href={trackerHomeHref}
            className="inline-flex items-center justify-center min-h-[42px] px-4 py-2 rounded-md bg-chocobo-gold hover:bg-chocobo-gold-bright text-chocobo-dark text-sm font-semibold transition-colors"
          >
            Back to Tracker
          </Link>
          {trackerSlug && (
            <Link
              href={trackerStatsHref}
              className="inline-flex items-center justify-center min-h-[42px] px-4 py-2 rounded-md border border-chocobo-gold/45 hover:border-chocobo-gold hover:bg-chocobo-gold/10 text-chocobo-gold text-sm font-semibold transition-colors"
            >
              Tracker Stats
            </Link>
          )}
          <Link
            href="/"
            className="inline-flex items-center justify-center min-h-[42px] px-4 py-2 rounded-md border border-chocobo-light/15 hover:border-chocobo-gold/50 text-chocobo-light text-sm font-medium transition-colors"
          >
            All Trackers Hub
          </Link>
        </div>
      </section>
    </main>
  );
}
