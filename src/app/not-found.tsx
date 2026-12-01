import Link from 'next/link';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';
import { SITE_BRAND_NAME } from '@/lib/site-config';

export default function NotFound() {
  return (
    <div className="min-h-screen flex flex-col bg-chocobo-dark text-chocobo-light">
      <SiteHeader brandName={SITE_BRAND_NAME} brandHref="/" />
      <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 py-12 sm:py-20 flex items-center justify-center">
        <section
          aria-labelledby="not-found-title"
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
              id="not-found-title"
              className="font-display text-2xl sm:text-3xl font-bold text-chocobo-light"
            >
              Serial Not In The Ledger
            </h1>
            <p className="text-sm text-chocobo-muted leading-relaxed">
              This page, tracker, or serial number doesn&rsquo;t exist. Browse all published
              serialized card trackers or jump straight into a live run below.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-center gap-2.5 pt-1">
            <Link
              href="/"
              className="inline-flex items-center justify-center min-h-[42px] px-4 py-2 rounded-md bg-chocobo-gold hover:bg-chocobo-gold-bright text-chocobo-dark text-sm font-semibold transition-colors"
            >
              All Trackers
            </Link>
            <Link
              href="/golden-chocobo"
              className="inline-flex items-center justify-center min-h-[42px] px-4 py-2 rounded-md border border-chocobo-gold/45 hover:border-chocobo-gold hover:bg-chocobo-gold/10 text-chocobo-gold text-sm font-semibold transition-colors"
            >
              Golden Chocobo (/77)
            </Link>
            <Link
              href="/the-one-ring-poster"
              className="inline-flex items-center justify-center min-h-[42px] px-4 py-2 rounded-md border border-chocobo-light/15 hover:border-chocobo-gold/50 text-chocobo-light text-sm font-medium transition-colors"
            >
              One Ring Poster (/100)
            </Link>
          </div>
        </section>
      </main>
      <SiteFooter
        brandTitle={SITE_BRAND_NAME}
        trackerHref="/"
        showTrackerLink={false}
        showStatsLink={false}
        showSubmitLink={false}
        showExportLinks={false}
      />
    </div>
  );
}
