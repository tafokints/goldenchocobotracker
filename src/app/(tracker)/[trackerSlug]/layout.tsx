import type { Viewport } from 'next';
import type { ReactNode } from 'react';
import AffiliateDisclosure from '@/components/AffiliateDisclosure';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';
import { getHydratedTracker } from '@/lib/multi-tracker';
import { isValidTrackerSlug } from '@/lib/routing';
import { getQuickSearchBoxes } from '@/lib/sealed-store';
import { SITE_BRAND_NAME } from '@/lib/site-config';
import {
  buildTrackerThemeCssVars,
  parseHexColor,
  resolveTrackerPalette,
  rgbToTriplet,
} from '@/lib/theme';

export const revalidate = 300;

interface TrackerLayoutProps {
  children: ReactNode;
  params: Promise<{ trackerSlug: string }>;
}

export async function generateViewport({
  params,
}: {
  params: Promise<{ trackerSlug: string }>;
}): Promise<Viewport> {
  const { trackerSlug } = await params;
  const tracker = isValidTrackerSlug(trackerSlug) ? await getHydratedTracker(trackerSlug) : null;
  const palette = resolveTrackerPalette(tracker?.themeConfig);

  return {
    themeColor: palette.bgHex,
    width: 'device-width',
    initialScale: 1,
    viewportFit: 'cover',
  };
}

function buildRootPaletteStyle(themeConfig?: Parameters<typeof resolveTrackerPalette>[0]): string {
  const palette = resolveTrackerPalette(themeConfig);
  const bg = parseHexColor(palette.bgHex)!;
  const surface = parseHexColor(palette.surfaceHex)!;
  const recessed = parseHexColor(palette.recessedHex)!;
  const accent = parseHexColor(palette.accentHex)!;
  const accentBright = parseHexColor(palette.accentBrightHex)!;
  const fg = parseHexColor(palette.fgHex)!;
  const muted = parseHexColor(palette.mutedHex)!;

  return `:root{--theme-bg-rgb:${rgbToTriplet(bg)};--theme-surface-rgb:${rgbToTriplet(surface)};--theme-recessed-rgb:${rgbToTriplet(recessed)};--theme-accent-rgb:${rgbToTriplet(accent)};--theme-accent-bright-rgb:${rgbToTriplet(accentBright)};--theme-fg-rgb:${rgbToTriplet(fg)};--theme-muted-rgb:${rgbToTriplet(muted)};--theme-disclosure-bg:${palette.disclosureBgHex};}`;
}

export default async function TrackerLayout({ children, params }: TrackerLayoutProps) {
  const { trackerSlug } = await params;
  const [tracker, quickSearchBoxes] = await Promise.all([
    isValidTrackerSlug(trackerSlug) ? getHydratedTracker(trackerSlug) : Promise.resolve(null),
    getQuickSearchBoxes(),
  ]);

  if (!tracker || !tracker.isPublished) {
    return (
      <div className="min-h-screen flex flex-col bg-chocobo-dark text-chocobo-light">
        <SiteHeader
          brandName={SITE_BRAND_NAME}
          brandHref="/"
          navItems={[
            { href: '/', label: 'All Trackers', matchExact: true },
            { href: '/boxes', label: 'Boxes' },
            { href: '/golden-chocobo', label: 'Golden Chocobo' },
            { href: '/the-one-ring-poster', label: 'One Ring /100' },
            { href: '/methodology', label: 'Methodology' },
          ]}
          submitHref={null}
          quickSearchBoxes={quickSearchBoxes}
        />
        <div className="flex-1 flex flex-col">{children}</div>
        <SiteFooter
          brandTitle={SITE_BRAND_NAME}
          tagline="Community-verified serialized collectible card trackers."
          trackerHref="/"
          showTrackerLink={false}
          showStatsLink={false}
          showSubmitLink={false}
          showExportLinks={false}
          ipNotice="Unofficial community fan tracker — not affiliated with, endorsed, or sponsored by Wizards of the Coast, Square Enix, or Middle-earth Enterprises. Magic: The Gathering, Final Fantasy, and The Lord of the Rings are trademarks of their respective owners."
        />
      </div>
    );
  }

  const themeVars = buildTrackerThemeCssVars(tracker.themeConfig);
  const rootStyle = buildRootPaletteStyle(tracker.themeConfig);
  const brandTitle = tracker.themeConfig.brandTitle || tracker.name;
  const baseHref = `/${tracker.slug}`;
  const activeMerchants = Array.from(
    new Set(tracker.affiliateConfig.map((link) => link.merchant))
  );
  const showAffiliateBanner = tracker.affiliateLinksEnabled && activeMerchants.length > 0;

  return (
    <div
      style={themeVars}
      className="min-h-screen flex flex-col bg-chocobo-dark text-chocobo-light"
    >
      <style dangerouslySetInnerHTML={{ __html: rootStyle }} />
      {showAffiliateBanner && <AffiliateDisclosure merchants={activeMerchants} />}
      <SiteHeader
        brandName={brandTitle}
        brandHref={baseHref}
        hasTopBanner={showAffiliateBanner}
        navItems={[
          { href: baseHref, label: 'Tracker', matchExact: true },
          { href: `${baseHref}/stats`, label: 'Stats' },
          { href: '/boxes', label: 'Boxes' },
          { href: '/', label: 'All Trackers', matchExact: true },
        ]}
        submitHref={`${baseHref}/submit`}
        submitLabel="Submit Update"
        quickSearchBoxes={quickSearchBoxes}
      />
      <div className="flex-1 flex flex-col">{children}</div>
      <SiteFooter
        brandTitle={tracker.name}
        tagline={`${tracker.setName} · Community-verified serialized tracker.`}
        trackerHref={baseHref}
        statsHref={`${baseHref}/stats`}
        submitHref={`${baseHref}/submit`}
        showExportLinks={true}
        exportHref={`/api/export?tracker=${encodeURIComponent(tracker.slug)}&format=csv`}
        rssHref={`/feed.xml?tracker=${encodeURIComponent(tracker.slug)}`}
        ipNotice={tracker.themeConfig.ipNotice}
      />
    </div>
  );
}
