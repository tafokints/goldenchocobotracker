import Link from 'next/link';

export interface SiteFooterProps {
  brandTitle?: string;
  tagline?: string;
  trackerHref?: string;
  statsHref?: string;
  submitHref?: string;
  showTrackerLink?: boolean;
  showStatsLink?: boolean;
  showSubmitLink?: boolean;
  showExportLinks?: boolean;
  exportHref?: string;
  rssHref?: string;
  ipNotice?: string;
}

export default function SiteFooter({
  brandTitle = 'Serialized Tracker',
  tagline = 'Community-verified serialized card trackers across flagship collector runs.',
  trackerHref = '/',
  statsHref = '/golden-chocobo/stats',
  submitHref = '/golden-chocobo/submit',
  showTrackerLink = true,
  showStatsLink = true,
  showSubmitLink = true,
  showExportLinks = true,
  exportHref = '/api/export?format=csv',
  rssHref = '/feed.xml',
  ipNotice = 'Unofficial community fan tracker — not affiliated with, endorsed, or sponsored by Wizards of the Coast, Square Enix, or Middle-earth Enterprises. Magic: The Gathering, Final Fantasy, and The Lord of the Rings are trademarks of their respective owners.',
}: SiteFooterProps = {}) {
  const renderTrackerLink = showTrackerLink && trackerHref !== '/';

  return (
    <footer className="w-full border-t border-chocobo-gold/15 mt-10 sm:mt-12 bg-chocobo-recessed/80">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] space-y-4 text-xs text-chocobo-muted">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="text-center sm:text-left">
            <p className="font-display text-sm text-chocobo-gold font-semibold tracking-wide">
              {brandTitle}
            </p>
            <p className="mt-0.5 text-chocobo-muted">{tagline}</p>
          </div>

          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap items-center justify-center gap-x-4 sm:gap-x-5 gap-y-1.5 sm:gap-y-2"
          >
            {renderTrackerLink && (
              <Link
                href={trackerHref}
                className="py-1.5 px-1 sm:py-0.5 sm:px-0 hover:text-chocobo-gold transition-colors"
              >
                Tracker
              </Link>
            )}
            {showStatsLink && (
              <Link
                href={statsHref}
                className="py-1.5 px-1 sm:py-0.5 sm:px-0 hover:text-chocobo-gold transition-colors"
              >
                Stats
              </Link>
            )}
            <Link
              href="/"
              className="py-1.5 px-1 sm:py-0.5 sm:px-0 hover:text-chocobo-gold transition-colors"
            >
              All Trackers
            </Link>
            <Link
              href="/boxes"
              className="py-1.5 px-1 sm:py-0.5 sm:px-0 hover:text-chocobo-gold transition-colors"
            >
              Boxes
            </Link>
            <Link
              href="/boxes/sets"
              className="py-1.5 px-1 sm:py-0.5 sm:px-0 hover:text-chocobo-gold transition-colors"
            >
              Box Sets
            </Link>
            <Link
              href="/boxes/deals"
              className="py-1.5 px-1 sm:py-0.5 sm:px-0 hover:text-chocobo-gold transition-colors"
            >
              Box Deals
            </Link>
            <Link
              href="/partners"
              className="py-1.5 px-1 sm:py-0.5 sm:px-0 hover:text-chocobo-gold transition-colors"
            >
              Partners &amp; Sponsors
            </Link>
            {showSubmitLink && (
              <Link
                href={submitHref}
                className="py-1.5 px-1 sm:py-0.5 sm:px-0 hover:text-chocobo-gold transition-colors"
              >
                Submit Update
              </Link>
            )}
            <Link
              href="/methodology"
              className="py-1.5 px-1 sm:py-0.5 sm:px-0 hover:text-chocobo-gold transition-colors"
            >
              Methodology
            </Link>
            <Link
              href="/privacy"
              className="py-1.5 px-1 sm:py-0.5 sm:px-0 hover:text-chocobo-gold transition-colors"
            >
              Privacy
            </Link>
            {showExportLinks && (
              <>
                <a
                  href={rssHref}
                  className="py-1.5 px-1 sm:py-0.5 sm:px-0 hover:text-chocobo-gold transition-colors"
                >
                  RSS Feed
                </a>
                <a
                  href={exportHref}
                  className="py-1.5 px-1 sm:py-0.5 sm:px-0 hover:text-chocobo-gold transition-colors"
                >
                  CSV Export
                </a>
              </>
            )}
            <Link
              href="/admin"
              className="py-1.5 px-1 sm:py-0.5 sm:px-0 text-chocobo-muted hover:text-chocobo-gold transition-colors"
            >
              Admin
            </Link>
          </nav>
        </div>

        <p className="pt-3 border-t border-chocobo-gold/10 text-[11px] text-chocobo-muted/90 text-center sm:text-left leading-relaxed">
          {ipNotice}
        </p>
      </div>
    </footer>
  );
}
