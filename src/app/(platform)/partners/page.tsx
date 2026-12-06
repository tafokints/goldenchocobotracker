import type { Metadata } from 'next';
import Link from 'next/link';
import ConsignmentQuoteButton from '@/components/ConsignmentQuoteModal';
import { listPublishedTrackers } from '@/lib/multi-tracker';
import { formatCentsUsd } from '@/lib/sealed-pricing';
import { getHubBoxMoversSummary, listSealedSetsSummary } from '@/lib/sealed-store';
import { getSiteUrl, SITE_BRAND_NAME } from '@/lib/site-config';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: 'Partner, Sponsor & Advertise — MTG Sealed Box & Grail Media Kit',
  description:
    'Sponsor MTG sealed box price pages, expansion set hubs, or serialized grail trackers, or apply as a vetted sealed case buyout, grading, or auction partner.',
  alternates: {
    canonical: `${getSiteUrl()}/partners`,
  },
  openGraph: {
    title: `Sponsor & Partner Media Kit | ${SITE_BRAND_NAME}`,
    description:
      'Reach high-intent Magic: The Gathering Collector Box buyers, LGS owners, and serialized grail collectors with editorial-safe placements.',
    url: `${getSiteUrl()}/partners`,
    images: [
      {
        url: '/api/og?view=boxes',
        width: 1200,
        height: 630,
        alt: `Partner & Sponsor Media Kit | ${SITE_BRAND_NAME}`,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: `Sponsor & Partner Media Kit | ${SITE_BRAND_NAME}`,
    description:
      'Reach high-intent Magic: The Gathering Collector Box buyers, LGS owners, and serialized grail collectors.',
    images: ['/api/og?view=boxes'],
  },
};

const PARTNERS_NEON_ROOT_CSS = `
:root {
  --theme-bg-rgb: 7 8 10;
  --theme-surface-rgb: 14 16 21;
  --theme-recessed-rgb: 9 11 14;
  --theme-accent-rgb: 255 90 31;
  --theme-accent-bright-rgb: 255 130 77;
  --theme-fg-rgb: 244 245 248;
  --theme-muted-rgb: 138 146 158;
  --theme-disclosure-bg: #101218;
  --font-display: var(--font-sans);
}
h1, h2, .font-display {
  font-family: var(--font-sans), system-ui, -apple-system, sans-serif;
  letter-spacing: -0.025em;
}
`;

export default async function PartnersMediaKitPage() {
  const [boxSummary, sets, publishedTrackers] = await Promise.all([
    getHubBoxMoversSummary(),
    listSealedSetsSummary(),
    listPublishedTrackers(),
  ]);

  const totalSkus = boxSummary?.totalSkus ?? 293;
  const setCount = sets.length || 58;
  const trackerCount = publishedTrackers.length;
  const totalSerials = publishedTrackers.reduce((s, t) => s + t.totalSerials, 0);

  return (
    <div className="flex-1 flex flex-col">
      <style dangerouslySetInnerHTML={{ __html: PARTNERS_NEON_ROOT_CSS }} />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 sm:px-6 py-6 sm:py-10 space-y-8">
        {/* Hero */}
        <header className="neon-dusk-card rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/40 px-3 py-1 font-mono text-[10px] uppercase tracking-widest text-chocobo-gold">
            <span>Brand, LGS &amp; Liquidity Partnerships</span>
          </div>

          <div className="space-y-3">
            <h1 className="text-2xl sm:text-4xl font-bold text-white tracking-tight">
              Reach High-Intent MTG Sealed &amp; Grail Buyers
            </h1>
            <p className="max-w-3xl text-sm sm:text-base text-chocobo-muted leading-relaxed">
              {SITE_BRAND_NAME} is built for collectors, LGS buyers, and sealed-box investors
              actively checking live TCGplayer floors, eBay spreads, and verified serialized card
              censuses right before they buy, grade, or consign.
            </p>
          </div>

          {/* Live Platform Scale Bento */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            <div className="neon-recessed rounded-xl p-3.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                Tracked Sealed SKUs
              </div>
              <div className="mt-1 text-2xl font-bold text-white tabular-nums">{totalSkus}</div>
              <div className="font-mono text-[11px] text-chocobo-muted">
                Collector, Booster, Cases
              </div>
            </div>

            <div className="neon-recessed rounded-xl p-3.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                Expansion Set Hubs
              </div>
              <div className="mt-1 text-2xl font-bold text-chocobo-gold tabular-nums">
                {setCount}
              </div>
              <div className="font-mono text-[11px] text-chocobo-muted">2019–Present SEO Hubs</div>
            </div>

            <div className="neon-recessed rounded-xl p-3.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                Median Collector Box
              </div>
              <div className="mt-1 text-2xl font-bold text-emerald-300 tabular-nums">
                {formatCentsUsd(boxSummary?.medianCollectorCents ?? null)}
              </div>
              <div className="font-mono text-[11px] text-chocobo-muted">High-ticket AOV intent</div>
            </div>

            <div className="neon-recessed rounded-xl p-3.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-muted">
                Grail Registries
              </div>
              <div className="mt-1 text-2xl font-bold text-white tabular-nums">{trackerCount}</div>
              <div className="font-mono text-[11px] text-chocobo-muted">
                {totalSerials.toLocaleString()} numbered serials
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <ConsignmentQuoteButton
              trackerSlug="partners"
              trackerName="Sponsorship & Brand Partnerships"
              defaultInquiryType="sponsor_inquiry"
              defaultCondition="Sealed Boxes Directory & Deals Sponsor Slot"
              defaultValueBand="$500 – $1,500 / mo (Boxes Telemetry Banner)"
              buttonLabel="Request Rates & Slot Availability →"
              buttonClassName="inline-flex min-h-[44px] items-center justify-center rounded-full neon-pill-ember px-5 py-2.5 text-sm font-semibold hover:opacity-95 cursor-pointer"
            />
            <Link
              href="/boxes/deals"
              className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-white/15 bg-black/35 px-4 py-2 text-xs font-semibold text-white hover:border-white/30 transition-colors"
            >
              Preview Live Deals Radar →
            </Link>
          </div>
        </header>

        {/* Partnership Formats */}
        <section className="space-y-4">
          <h2 className="text-xl sm:text-2xl font-bold text-white">
            Partnership &amp; Sponsorship Formats
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <article className="neon-bento rounded-2xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="font-mono text-[10px] uppercase tracking-wider text-chocobo-gold">
                  01 · LGS, Online Stores &amp; Breakers
                </div>
                <h3 className="text-lg font-bold text-white font-sans">
                  Sealed Directory &amp; Set Hub Sponsorship
                </h3>
                <p className="text-xs sm:text-sm text-chocobo-muted leading-relaxed">
                  Own a native, non-intrusive sponsor banner on{' '}
                  <Link href="/boxes" className="text-chocobo-gold hover:underline">
                    /boxes
                  </Link>
                  ,{' '}
                  <Link href="/boxes/deals" className="text-chocobo-gold hover:underline">
                    /boxes/deals
                  </Link>
                  , or flagship release hubs like Final Fantasy (FIN) and Tales of Middle-earth
                  (LTR) during preorder and release windows.
                </p>
              </div>
              <div className="neon-recessed rounded-xl p-3 text-xs text-chocobo-muted">
                Single clean slot per view · Zero popups or layout shift · Clearly labeled{' '}
                <span className="text-white">Sponsor · No editorial control</span>
              </div>
            </article>

            <article className="neon-bento rounded-2xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="font-mono text-[10px] uppercase tracking-wider text-emerald-300">
                  02 · Case Buyers, Auction Houses &amp; Vaults
                </div>
                <h3 className="text-lg font-bold text-white font-sans">
                  Buyout &amp; Consignment Lead Partner
                </h3>
                <p className="text-xs sm:text-sm text-chocobo-muted leading-relaxed">
                  Receive vetted, opt-in private introductions from collectors liquidating
                  $1,500–$150,000+ factory-sealed Collector Cases, closet portfolios, or graded
                  serialized 1/77 &amp; /100 grails.
                </p>
              </div>
              <div className="space-y-3">
                <div className="neon-recessed rounded-xl p-3 text-xs text-chocobo-muted">
                  Private email handoff · Pre-qualified condition &amp; value band · Referral or
                  monthly retainer options
                </div>
                <ConsignmentQuoteButton
                  trackerSlug="partners"
                  trackerName="Buyout & Vault Lead Partnership"
                  defaultInquiryType="sponsor_inquiry"
                  defaultCondition="Sealed Case Buyout / Grading / Vault Partner"
                  defaultValueBand="Consignment / Grading Revenue-Share Partner"
                  buttonLabel="Apply as Buyout / Vault Partner →"
                  buttonClassName="inline-flex min-h-[38px] w-full items-center justify-center rounded-full border border-emerald-400/40 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors cursor-pointer"
                />
              </div>
            </article>

            <article className="neon-bento rounded-2xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="font-mono text-[10px] uppercase tracking-wider text-sky-300">
                  03 · Grading, Insurance &amp; Accessories
                </div>
                <h3 className="text-lg font-bold text-white font-sans">
                  Grail Registry &amp; Collector Utility Sponsor
                </h3>
                <p className="text-xs sm:text-sm text-chocobo-muted leading-relaxed">
                  Feature acrylic box cases, grading prep services, or collectible insurance inside{' '}
                  <Link href="/golden-chocobo" className="text-chocobo-gold hover:underline">
                    /golden-chocobo
                  </Link>
                  ,{' '}
                  <Link href="/the-one-ring-poster" className="text-chocobo-gold hover:underline">
                    /the-one-ring-poster
                  </Link>
                  , and high-value box detail pages.
                </p>
              </div>
              <div className="neon-recessed rounded-xl p-3 text-xs text-chocobo-muted">
                Contextual placement alongside verified PSA / BGS / CGC pop censuses
              </div>
            </article>
          </div>
        </section>

        {/* Editorial Independence Commitment */}
        <section className="neon-bento rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <h2 className="text-lg font-bold text-white">
              Editorial &amp; Telemetry Independence Guarantee
            </h2>
            <p className="text-xs sm:text-sm text-chocobo-muted leading-relaxed">
              Sponsors never alter TCGplayer Market snapshots, TCG Low buy floors, PriceCharting
              eBay Sold comps, deal rankings, or serialized card verification statuses. All paid
              placements carry explicit FTC-compliant <code className="font-mono text-white">rel=&quot;sponsored&quot;</code> disclosure.
            </p>
          </div>

          <ConsignmentQuoteButton
            trackerSlug="partners"
            trackerName="Sponsorship & Brand Partnerships"
            defaultInquiryType="sponsor_inquiry"
            defaultCondition="Sealed Boxes Directory & Deals Sponsor Slot"
            defaultValueBand="$500 – $1,500 / mo (Boxes Telemetry Banner)"
            buttonLabel="Start a Partnership Inquiry →"
            buttonClassName="inline-flex min-h-[42px] items-center justify-center rounded-full border border-chocobo-gold/50 bg-chocobo-gold/10 px-4 py-2 text-xs font-semibold text-chocobo-gold hover:bg-chocobo-gold/20 transition-colors shrink-0 cursor-pointer"
          />
        </section>
      </main>
    </div>
  );
}
