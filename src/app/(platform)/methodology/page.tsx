import type { Metadata } from 'next';
import Link from 'next/link';
import { getSiteUrl, SITE_BRAND_NAME } from '@/lib/site-config';
import { VERIFICATION_TIER_LABELS } from '@/lib/types';

const METHODOLOGY_TITLE = `Verification & Grading Methodology | ${SITE_BRAND_NAME}`;
const METHODOLOGY_DESCRIPTION =
  'How Serialized Tracker verifies pulls across Golden Chocobo (/77), The One Ring Poster (/100), and future sets using tiered provenance, grade-at-sale comps, and official registry pop-gap audits.';

export const metadata: Metadata = {
  title: {
    absolute: METHODOLOGY_TITLE,
  },
  description: METHODOLOGY_DESCRIPTION,
  alternates: {
    canonical: '/methodology',
  },
  openGraph: {
    type: 'website',
    title: METHODOLOGY_TITLE,
    description: METHODOLOGY_DESCRIPTION,
    url: `${getSiteUrl()}/methodology`,
    siteName: SITE_BRAND_NAME,
    images: [
      {
        url: '/api/og?view=hub',
        width: 1200,
        height: 630,
        alt: METHODOLOGY_TITLE,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: METHODOLOGY_TITLE,
    description: METHODOLOGY_DESCRIPTION,
    images: ['/api/og?view=hub'],
  },
};

export default function MethodologyPage() {
  return (
    <main className="w-full max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-8 pb-10">
      <article className="max-w-3xl mx-auto bg-chocobo-surface border border-chocobo-gold/25 rounded-lg p-5 sm:p-8 space-y-6">
        <header className="border-b border-chocobo-gold/20 pb-4 space-y-1.5">
          <p className="text-xs uppercase tracking-widest font-semibold text-chocobo-gold">
            Platform Data Standards
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-chocobo-gold">
            Verification &amp; Grading Methodology
          </h1>
          <p className="text-xs sm:text-sm text-chocobo-muted">
            How every serialized pull, realized sale, and slab certification enters our public
            ledgers across{' '}
            <Link href="/golden-chocobo" className="text-chocobo-gold hover:underline">
              Golden Chocobo (/77)
            </Link>
            ,{' '}
            <Link href="/the-one-ring-poster" className="text-chocobo-gold hover:underline">
              The One Ring Poster (/100)
            </Link>
            , and all future serialized sets in the{' '}
            <Link href="/" className="text-chocobo-gold hover:underline">
              Trackers Hub
            </Link>
            .
          </p>
        </header>

        <section className="space-y-3 text-sm text-chocobo-light/90 leading-relaxed">
          <h2 className="font-display text-lg font-bold text-chocobo-gold">
            1. Pull Verification &amp; Verification Tiers
          </h2>
          <p>
            A serialized copy in any published ledger is marked{' '}
            <strong className="text-emerald-300">Found</strong> only after human moderation of
            primary-source evidence. Unconfirmed rumors and cropped second-hand screenshots remain{' '}
            <strong className="text-chocobo-light">Unpulled</strong> until verifiable proof is
            reviewed. Every verified entry carries an explicit provenance tier:
          </p>
          <ul className="space-y-2.5 pl-1">
            <li className="bg-chocobo-recessed border border-chocobo-gold/20 rounded-md p-3">
              <span className="inline-block text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-950/80 border border-emerald-500/35 text-emerald-300 mb-1">
                {VERIFICATION_TIER_LABELS.photo_stamp_verified}
              </span>
              <p className="text-xs sm:text-sm text-chocobo-light/90">
                Primary-source photograph clearly showing the unobstructed foil serial stamp (for
                example, <span className="tabular-nums">001/100</span> or{' '}
                <span className="tabular-nums">#07/77</span>) from a pull thread, break video, LGS
                post, or completed auction lot.
              </p>
            </li>
            <li className="bg-chocobo-recessed border border-sky-400/25 rounded-md p-3">
              <span className="inline-block text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-sky-950/80 border border-sky-400/35 text-sky-300 mb-1">
                {VERIFICATION_TIER_LABELS.slab_cert_verified}
              </span>
              <p className="text-xs sm:text-sm text-chocobo-light/90">
                Encapsulated slab photographed with a visible serial stamp and matching grading
                certification number verified against PSA, BGS, CGC, TAG, or SGC lookup registries
                (including structured subgrades where issued).
              </p>
            </li>
            <li className="bg-chocobo-recessed border border-chocobo-gold/25 rounded-md p-3">
              <span className="inline-block text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-chocobo-gold/15 border border-chocobo-gold/45 text-chocobo-gold-bright mb-1">
                {VERIFICATION_TIER_LABELS.masked_op_confirmed}
              </span>
              <p className="text-xs sm:text-sm text-chocobo-light/90">
                Original puller shared an authentic pull photo with the serial digits covered to
                deter counterfeit listings, then explicitly confirmed the exact serial number in the
                linked primary thread (such as a direct Reddit comment).
              </p>
            </li>
            <li className="bg-chocobo-recessed border border-chocobo-light/15 rounded-md p-3">
              <span className="inline-block text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-chocobo-surface border border-chocobo-light/25 text-chocobo-muted mb-1">
                {VERIFICATION_TIER_LABELS.community_claim}
              </span>
              <p className="text-xs sm:text-sm text-chocobo-light/90">
                Credible collector or store report logged pending a primary unobstructed serial
                photo or official grading certification number, upgraded as soon as direct visual
                or registry proof is submitted.
              </p>
            </li>
          </ul>
          <p className="text-xs sm:text-sm text-chocobo-muted">
            We also separate <strong className="text-chocobo-light">Original Pulls</strong> from{' '}
            <strong className="text-chocobo-light">First Sightings</strong> (such as an active
            marketplace slab surfaced years after release) and{' '}
            <strong className="text-chocobo-light">Completed Sales</strong> so late sightings never
            distort historical pull-pace metrics.
          </p>
        </section>

        <section className="space-y-2 text-sm text-chocobo-light/90 leading-relaxed">
          <h2 className="font-display text-lg font-bold text-chocobo-gold">
            2. Realized Sales, Grade-at-Sale Protection &amp; Comp Freshness
          </h2>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>
              <strong className="text-chocobo-light">Completed Realized Prices Only:</strong> We log
              verified public auction results (including buyer&rsquo;s premium where standard, such
              as Goldin, Heritage, and eBay completed sales) and credible documented private
              transactions. Unsold asking prices and active listings are strictly excluded from
              realized market comps.
            </li>
            <li>
              <strong className="text-chocobo-light">Grade-at-Sale Separation:</strong> Each sale
              event records whether the card sold raw or graded at the time of transaction. Raw
              sales and graded slab sales are plotted on separate time-scaled trend lines and never
              retroactively mixed if a raw copy is graded later.
            </li>
            <li>
              <strong className="text-chocobo-light">Outlier Resistance &amp; Freshness:</strong>{' '}
              Because trophy sales skew arithmetic averages upward, every tracker&rsquo;s statistics
              page highlights <strong className="text-chocobo-light">Median Sale Price</strong>,
              provides a <strong className="text-chocobo-light">Logarithmic scale</strong> toggle,
              flags low sample sizes (<span className="tabular-nums">n &lt; 5</span>), and displays
              a stale-comp notice whenever the latest verified sale is more than 180 days old.
            </li>
            <li>
              <strong className="text-chocobo-light">Duplicate Guardrails:</strong> Identical{' '}
              <code className="text-chocobo-gold text-xs">(card, price, date)</code> sale entries
              are automatically prevented on write and deduplicated in analytics so multi-sale flip
              calculations never produce artificial 0% resales.
            </li>
          </ul>
        </section>

        <section className="space-y-2 text-sm text-chocobo-light/90 leading-relaxed">
          <h2 className="font-display text-lg font-bold text-chocobo-gold">
            3. Official Registry Pop-Gap Census &amp; Excluded Lookalikes
          </h2>
          <p>
            Graded slabs from <strong className="text-chocobo-light">PSA</strong>,{' '}
            <strong className="text-chocobo-light">BGS</strong>,{' '}
            <strong className="text-chocobo-light">CGC</strong>,{' '}
            <strong className="text-chocobo-light">TAG</strong>, and{' '}
            <strong className="text-chocobo-light">SGC</strong> record numeric grade, prestige
            designations (such as{' '}
            <span className="text-sky-300 font-medium">BGS Black Label 10</span>,{' '}
            <span className="text-sky-300 font-medium">BGS Pristine 10</span>,{' '}
            <span className="text-sky-300 font-medium">CGC Pristine 10</span>,{' '}
            <span className="text-sky-300 font-medium">BGS Gem Mint 9.5</span>, or{' '}
            <span className="text-sky-300 font-medium">PSA 10 &middot; MBA Gold Diamond</span>), and
            official certification lookup links.
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>
              <strong className="text-chocobo-light">Registry Pop-Gap Bounty Auditing:</strong>{' '}
              Where PSA or CGC publishes a dedicated serialized population report (for example, The
              One Ring Poster <span className="tabular-nums">/100</span>), we compare official
              registry pop counts against our serial-attributed ledger to surface how many real
              slabs remain unattributed (&ldquo;open bounties&rdquo;) so owners can submit their
              cert and serial number.
            </li>
            <li>
              <strong className="text-chocobo-light">Excluded Lookalikes:</strong> Automated price
              aggregators frequently misfile non-serialized reprints, foil promos, or different art
              treatments under serialized listings. We manually inspect card stamps and slab labels
              and explicitly exclude non-serialized lookalikes and unsold asking listings, noting
              excluded classes on the census audit table.
            </li>
          </ul>
        </section>

        <section className="space-y-2 text-sm text-chocobo-light/90 leading-relaxed">
          <h2 className="font-display text-lg font-bold text-chocobo-gold">
            4. Open Data, Per-Tracker Exports &amp; Corrections
          </h2>
          <p>
            Spot a new pull, auction result, re-grade, unattributed slab cert, or typo? Submit proof
            through any tracker&rsquo;s Community Submission Form (available from the{' '}
            <Link href="/" className="text-chocobo-gold hover:underline font-medium">
              Trackers Hub
            </Link>{' '}
            or directly on{' '}
            <Link
              href="/golden-chocobo/submit"
              className="text-chocobo-gold hover:underline font-medium"
            >
              Golden Chocobo
            </Link>{' '}
            and{' '}
            <Link
              href="/the-one-ring-poster/submit"
              className="text-chocobo-gold hover:underline font-medium"
            >
              The One Ring Poster
            </Link>
            ). Researchers and collectors can export any published tracker&rsquo;s live dataset in
            format (
            <a href="/api/export?format=csv" download className="text-chocobo-gold hover:underline">
              CSV
            </a>
            ,{' '}
            <a
              href="/api/export?format=events-csv"
              download
              className="text-chocobo-gold hover:underline"
            >
              Sales Events CSV
            </a>
            , or{' '}
            <a href="/api/export?format=json" download className="text-chocobo-gold hover:underline">
              JSON
            </a>
            ; append <code className="text-chocobo-gold text-xs">&amp;tracker=&lt;slug&gt;</code>{' '}
            for any tracker), or subscribe via{' '}
            <a href="/feed.xml" className="text-chocobo-gold hover:underline">
              RSS 2.0
            </a>
            .
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold text-chocobo-gold">
            5. Sealed Booster Box Pricing, Indices &amp; Collector-Era Scope
          </h2>
          <p className="text-sm text-chocobo-light/90 leading-relaxed">
            Our{' '}
            <Link href="/boxes" className="text-chocobo-gold hover:underline font-medium">
              MTG Sealed Box Tracker (/boxes)
            </Link>{' '}
            covers Collector-era Magic: The Gathering releases from{' '}
            <strong>Throne of Eldraine (October 2019) to present</strong> across Collector Boxes,
            English Play/Set/Draft Booster Boxes, Collector-pack Gift Bundles, Cases, and Collector
            Packs. All prices are reported in <strong>USD</strong> (pre-tax) from daily TCGplayer
            Market &amp; TCG Low snapshots (via TCGCSV) alongside realized eBay sold comps and
            volume (via PriceCharting). Pre-release presale prices are excluded from post-launch
            ATH/ATL, movers, and our chain-linked equal-weighted Base-100 Market Index (with 45-day
            constituent staleness expiry), while trailing 7D/30D/90D/1Y deltas use bounded snapshot
            matching windows rather than interpolating across unrecorded months.
          </p>
        </section>

        <footer className="pt-4 border-t border-chocobo-gold/15 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/" className="text-chocobo-gold hover:underline font-medium py-1">
              &larr; All Trackers Hub
            </Link>
            <Link href="/boxes" className="text-chocobo-muted hover:text-chocobo-gold py-1">
              Sealed Box Tracker
            </Link>
            <Link
              href="/golden-chocobo/stats"
              className="text-chocobo-muted hover:text-chocobo-gold py-1"
            >
              Golden Chocobo Stats
            </Link>
            <Link
              href="/the-one-ring-poster/stats"
              className="text-chocobo-muted hover:text-chocobo-gold py-1"
            >
              One Ring /100 Stats
            </Link>
          </div>
          <Link href="/privacy" className="text-chocobo-light hover:text-chocobo-gold py-1">
            Privacy &amp; Disclosures &rarr;
          </Link>
        </footer>
      </article>
    </main>
  );
}
