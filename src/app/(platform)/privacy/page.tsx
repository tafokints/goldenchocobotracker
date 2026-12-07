import type { Metadata } from 'next';
import Link from 'next/link';
import { AFFILIATE_DISCLOSURE_BANNER } from '@/lib/affiliate';
import { getSiteUrl, SITE_BRAND_NAME } from '@/lib/site-config';

const PRIVACY_TITLE = `Privacy, Cookies & Disclosures | ${SITE_BRAND_NAME}`;
const PRIVACY_DESCRIPTION =
  'How Serialized Tracker handles analytics, community submissions, EXIF stripping, per-tracker affiliate disclosures, photo removal requests, and infrastructure sub-processors.';

export const metadata: Metadata = {
  title: {
    absolute: PRIVACY_TITLE,
  },
  description: PRIVACY_DESCRIPTION,
  alternates: {
    canonical: '/privacy',
  },
  openGraph: {
    type: 'website',
    title: PRIVACY_TITLE,
    description: PRIVACY_DESCRIPTION,
    url: `${getSiteUrl()}/privacy`,
    siteName: SITE_BRAND_NAME,
    images: [
      {
        url: '/api/og?view=hub',
        width: 1200,
        height: 630,
        alt: PRIVACY_TITLE,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: PRIVACY_TITLE,
    description: PRIVACY_DESCRIPTION,
    images: ['/api/og?view=hub'],
  },
};

export default function PrivacyPage() {
  return (
    <main className="w-full max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-8 pb-10">
      <article className="max-w-3xl mx-auto bg-chocobo-surface border border-chocobo-gold/25 rounded-lg p-5 sm:p-8 space-y-6">
        <header className="border-b border-chocobo-gold/20 pb-4 space-y-1.5">
          <p className="text-xs uppercase tracking-widest font-semibold text-chocobo-gold">
            Trust &amp; Transparency
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-chocobo-gold">
            Privacy, Cookies &amp; Disclosures
          </h1>
          <p className="text-xs sm:text-sm text-chocobo-muted">
            Plain-English summary of how our serialized card ledgers operate across all published
            trackers in the{' '}
            <Link href="/" className="text-chocobo-gold hover:underline">
              Trackers Hub
            </Link>{' '}
            and protect contributor privacy.{' '}
            <span className="text-chocobo-muted/80">Last updated: November 2026.</span>
          </p>
        </header>

        <section className="space-y-2.5 text-sm text-chocobo-light/90 leading-relaxed">
          <h2 className="font-display text-lg font-bold text-chocobo-gold">
            1. Affiliate Program, Sponsor &amp; Referral Disclosures
          </h2>
          <div className="bg-chocobo-recessed border border-chocobo-gold/35 rounded-md p-3.5 text-xs sm:text-sm text-chocobo-light">
            <strong className="text-chocobo-gold">Disclosure:</strong> {AFFILIATE_DISCLOSURE_BANNER}
          </div>
          <p>
            Affiliate commerce buttons are <strong className="text-chocobo-light">enabled per tracker</strong>.
            On trackers where affiliate links are active, dedicated shop and active-listing partner
            links (eBay Partner Network <code className="text-chocobo-gold text-xs">ebay.us</code> /{' '}
            <code className="text-chocobo-gold text-xs">campid</code>, Amazon Associates{' '}
            <code className="text-chocobo-gold text-xs">amzn.to</code>, and tracked TCGplayer
            partner URLs) are explicitly labeled{' '}
            <strong className="text-chocobo-light">(Paid Link)</strong> and carry{' '}
            <code className="text-chocobo-gold text-xs">rel=&quot;sponsored&quot;</code>, and each
            tracker&rsquo;s disclosure reflects its active merchants. Optional per-tracker sponsor
            placements are clearly badged{' '}
            <strong className="text-chocobo-light">Sponsor &middot; No editorial control</strong>,
            and optional owner-initiated consignment quote introductions may earn a standard partner
            referral fee only if an owner elects to transact with an introduced house (at no added
            cost to the owner).
          </p>
          <p>
            Trackers with affiliate links disabled hide commercial affiliate disclosure banners
            entirely. Across <strong className="text-chocobo-light">all</strong> trackers, organic
            historical proof URLs&mdash;including completed{' '}
            <code className="text-chocobo-gold text-xs">ebay.com/itm/...</code> auction comp
            archives, Goldin/Fanatics/Heritage result pages, Reddit pull threads, Scryfall
            references, and grading company population reports&mdash;remain{' '}
            <strong className="text-chocobo-light">non-affiliate references</strong> and are never
            tagged as <strong className="text-chocobo-light">(Paid Link)</strong>.
          </p>
        </section>

        <section className="space-y-2 text-sm text-chocobo-light/90 leading-relaxed">
          <h2 className="font-display text-lg font-bold text-chocobo-gold">
            2. Analytics, Local Watchlists &amp; Performance Telemetry
          </h2>
          <p>
            We use privacy-focused <strong className="text-chocobo-light">Vercel Web Analytics</strong>{' '}
            and <strong className="text-chocobo-light">Vercel Speed Insights</strong> to measure
            aggregate page traffic, anonymous outbound partner click counts, and Core Web Vitals
            (LCP, CLS, INP). Our zero-login{' '}
            <Link href="/boxes?view=my-boxes" className="text-chocobo-gold hover:underline">
              My Boxes
            </Link>{' '}
            portfolio saves starred SKUs, quantities, cost basis, and target alerts strictly in your
            browser&rsquo;s <code className="text-chocobo-gold text-xs">localStorage</code> and never
            transmits them to our servers unless you explicitly submit an optional buyout inquiry. We
            do not run third-party advertising trackers, do not build cross-site ad profiles, and
            never sell user data.
          </p>
        </section>

        <section className="space-y-2 text-sm text-chocobo-light/90 leading-relaxed">
          <h2 className="font-display text-lg font-bold text-chocobo-gold">
            3. Community Submissions &amp; Photo Privacy
          </h2>
          <ul className="list-disc pl-5 space-y-1.5 text-chocobo-light/90">
            <li>
              <strong className="text-chocobo-light">Bot Protection:</strong> Community submission
              forms across all trackers use Cloudflare Turnstile to block automated spam without
              intrusive puzzles.
            </li>
            <li>
              <strong className="text-chocobo-light">Rate Limiting &amp; Abuse Prevention:</strong>{' '}
              To prevent spam, the submission and private concierge APIs hash incoming IP addresses
              with a server-side secret salt (SHA-256) for sliding-window rate limits and store only
              that irreversible hash on submission/inquiry records. Raw IP addresses are never
              stored in our database.
            </li>
            <li>
              <strong className="text-chocobo-light">Private Consignment Inquiries:</strong>{' '}
              Optional owner quote requests store your contact email privately in Postgres solely to
              coordinate introductions you request; your email is never published on the public
              ledger, never sent to Discord webhooks, and never shared with ad networks. Optional
              handle/notes fields may be forwarded to our private admin Discord queue so maintainers
              can respond quickly, and you may request deletion of your inquiry at any time via the
              removal contacts below.
            </li>
            <li>
              <strong className="text-chocobo-light">Opt-In Sealed Price Alerts:</strong>{' '}
              Optional Email and Discord Webhook price-drop subscriptions store only your chosen
              delivery destination, target USD threshold, and an irreversible salted IP hash for
              rate-limiting. Every alert message includes a 1-click unsubscribe link that
              immediately deactivates your subscription.
            </li>
            <li>
              <strong className="text-chocobo-light">EXIF &amp; GPS Stripping:</strong> Every
              uploaded card photo is decoded, resized, re-encoded to WebP, and stripped of all
              EXIF, camera, and GPS location metadata before storage.
            </li>
            <li>
              <strong className="text-chocobo-light">Quarantine &amp; Deletion:</strong> Unreviewed
              photos stay in a private quarantine bucket until an admin approves them; rejected
              uploads are deleted from storage.
            </li>
          </ul>
        </section>

        <section className="space-y-2 text-sm text-chocobo-light/90 leading-relaxed">
          <h2 className="font-display text-lg font-bold text-chocobo-gold">
            4. Admin Authentication
          </h2>
          <p>
            Public visitors never need an account or login cookie. Site moderators authenticate
            solely via GitHub OAuth against an allowlisted administrator list using encrypted
            HTTP-only session cookies.
          </p>
        </section>

        <section className="space-y-2.5 text-sm text-chocobo-light/90 leading-relaxed">
          <h2 className="font-display text-lg font-bold text-chocobo-gold">
            5. Photo Removal, Disputes &amp; Privacy Requests
          </h2>
          <p>
            Card owners, photographers, and stores may request attribution edits, handle
            anonymization (for example, changing a public handle to{' '}
            <strong className="text-chocobo-light">&ldquo;Private Vault&rdquo;</strong>), or prompt
            removal of a hosted card photo at any time:
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-chocobo-light/90">
            <li>
              <strong className="text-chocobo-light">Submit a Correction Request:</strong> Use any
              tracker&rsquo;s{' '}
              <Link
                href="/golden-chocobo/submit?type=correction"
                className="text-chocobo-gold hover:underline"
              >
                Correction / Ownership Change
              </Link>{' '}
              form (or <code className="text-chocobo-gold text-xs">/&lt;tracker&gt;/submit?type=correction</code>)
              specifying the serial number and whether you want attribution updated or an image
              removed.
            </li>
            <li>
              <strong className="text-chocobo-light">GitHub Repository Issues (DMCA / Removal):</strong>{' '}
              Open a takedown, copyright/DMCA, dispute, or privacy request on{' '}
              <a
                href="https://github.com/tafokints/goldenchocobotracker/issues"
                target="_blank"
                rel="noopener noreferrer"
                className="text-chocobo-gold hover:underline"
              >
                github.com/tafokints/goldenchocobotracker/issues
              </a>{' '}
              so maintainers can verify ownership and act promptly.
              {process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() && (
                <>
                  {' '}
                  For private takedown inquiries, email{' '}
                  <a
                    href={`mailto:${process.env.NEXT_PUBLIC_CONTACT_EMAIL.trim()}`}
                    className="text-chocobo-gold hover:underline"
                  >
                    {process.env.NEXT_PUBLIC_CONTACT_EMAIL.trim()}
                  </a>
                  .
                </>
              )}
            </li>
          </ul>
          <p className="text-xs sm:text-sm text-chocobo-muted">
            Legitimate removal and anonymization requests are prioritized and typically completed
            within 24&ndash;48 hours, including permanent deletion of hosted copies from object
            storage.
          </p>
        </section>

        <section className="space-y-2 text-sm text-chocobo-light/90 leading-relaxed">
          <h2 className="font-display text-lg font-bold text-chocobo-gold">
            6. Infrastructure Sub-Processors
          </h2>
          <p>
            To keep our serialized trackers fast, reliable, and spam-free, Serialized Tracker relies
            on the following infrastructure providers:
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-chocobo-light/90">
            <li>
              <strong className="text-chocobo-light">Vercel:</strong> Application hosting, edge
              routing, privacy-focused Web Analytics, and Speed Insights.
            </li>
            <li>
              <strong className="text-chocobo-light">Neon Postgres:</strong> Managed relational
              database storing verified serial records, moderation submissions, and audit logs.
            </li>
            <li>
              <strong className="text-chocobo-light">Upstash Redis:</strong> Sliding-window
              submission rate limiting (salted SHA-256 IP hashes only) and low-latency domain
              routing cache.
            </li>
            <li>
              <strong className="text-chocobo-light">Cloudflare R2:</strong> Private quarantine and
              public object storage for EXIF-stripped card images.
            </li>
            <li>
              <strong className="text-chocobo-light">Cloudflare Turnstile:</strong>{' '}
              Privacy-preserving anti-bot verification on public submission forms.
            </li>
            <li>
              <strong className="text-chocobo-light">Discord Webhooks:</strong> Optional moderation
              queue alerts and public verified-milestone announcements (never includes submitter IPs
              or internal moderation notes).
            </li>
          </ul>
        </section>

        <section className="space-y-2 text-sm text-chocobo-light/90 leading-relaxed">
          <h2 className="font-display text-lg font-bold text-chocobo-gold">
            7. Unofficial Fan Project &amp; Intellectual Property Notices
          </h2>
          <p>
            Serialized Tracker—including Golden Chocobo Tracker, The One Ring Poster Tracker, and
            all future community trackers hosted on this platform—is an independent,
            community-maintained collector resource. It is not affiliated with, endorsed, sponsored,
            or specifically approved by{' '}
            <strong className="text-chocobo-light">Wizards of the Coast LLC</strong>,{' '}
            <strong className="text-chocobo-light">Square Enix Co., Ltd.</strong>, or{' '}
            <strong className="text-chocobo-light">Middle-earth Enterprises</strong>. Magic: The
            Gathering, Final Fantasy, Chocobo, and The Lord of the Rings are trademarks of their
            respective owners.
          </p>
        </section>

        <footer className="pt-4 border-t border-chocobo-gold/15 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/" className="text-chocobo-gold hover:underline font-medium py-1">
              &larr; All Trackers Hub
            </Link>
            <Link href="/golden-chocobo" className="text-chocobo-muted hover:text-chocobo-gold py-1">
              Golden Chocobo
            </Link>
          </div>
          <Link href="/methodology" className="text-chocobo-light hover:text-chocobo-gold py-1">
            Read Verification Methodology &rarr;
          </Link>
        </footer>
      </article>
    </main>
  );
}
