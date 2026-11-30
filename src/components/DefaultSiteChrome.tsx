'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import AffiliateDisclosure from '@/components/AffiliateDisclosure';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader, { type SiteNavItem } from '@/components/SiteHeader';

const HUB_NAV_ITEMS: SiteNavItem[] = [
  { href: '/hub', label: 'All Trackers', matchExact: true },
  { href: '/', label: 'Golden Chocobo' },
  { href: '/methodology', label: 'Methodology' },
];

const SHARED_PLATFORM_PREFIXES = ['/hub', '/methodology', '/privacy', '/admin'];

const HUB_IP_NOTICE =
  'Unofficial community fan ledger — not affiliated with, endorsed, or sponsored by Wizards of the Coast, Square Enix, or Middle-earth Enterprises. Magic: The Gathering, Final Fantasy, and The Lord of the Rings are trademarks of their respective owners.';

function isSharedPlatformPath(pathname: string): boolean {
  return SHARED_PLATFORM_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export interface DefaultSiteChromeProps {
  children?: ReactNode;
  slot?: 'header' | 'footer';
  hideDefaultChrome?: boolean;
  isCustomTrackerDomain?: boolean;
  isHubRoute?: boolean;
  isCustomHubDomain?: boolean;
}

/**
 * Renders the top/bottom chrome for non-`/t/*` routes:
 * - Returns `null` on `/t/*` paths and custom tracker domains (which render motif-themed chrome via `src/app/t/[trackerSlug]/layout.tsx`).
 * - Renders a neutral multi-tracker "Serialized Ledger" shell on `/hub`, `/methodology`, `/privacy`, and custom hub domains.
 * - Renders the Golden Chocobo shell on the primary Golden Chocobo routes.
 */
export default function DefaultSiteChrome({
  children,
  slot,
  hideDefaultChrome = false,
  isCustomTrackerDomain = false,
  isHubRoute = false,
  isCustomHubDomain = false,
}: DefaultSiteChromeProps) {
  const pathname = usePathname() || '';

  // Hide default chrome on direct /t/* routes and on custom tracker domain rewrites
  if (pathname === '/t' || pathname.startsWith('/t/')) {
    return null;
  }

  if (isCustomTrackerDomain && !isSharedPlatformPath(pathname)) {
    return null;
  }

  if (!pathname && hideDefaultChrome) {
    return null;
  }

  const isNeutralPlatformRoute =
    pathname === '/hub' ||
    pathname.startsWith('/hub/') ||
    pathname === '/methodology' ||
    pathname.startsWith('/methodology/') ||
    pathname === '/privacy' ||
    pathname.startsWith('/privacy/') ||
    (isCustomHubDomain && pathname === '/') ||
    (!pathname && isHubRoute);

  if (slot === 'header') {
    if (isNeutralPlatformRoute) {
      return (
        <SiteHeader
          brandName="Serialized Ledger"
          brandHref="/hub"
          navItems={HUB_NAV_ITEMS}
          submitHref={null}
        />
      );
    }

    return (
      <>
        <AffiliateDisclosure />
        <SiteHeader />
      </>
    );
  }

  if (slot === 'footer') {
    if (isNeutralPlatformRoute) {
      return (
        <SiteFooter
          brandTitle="Serialized Ledger"
          tagline="Community-verified serialized card trackers across flagship collector runs."
          trackerHref="/hub"
          showTrackerLink={false}
          showStatsLink={false}
          showSubmitLink={false}
          showExportLinks={false}
          ipNotice={HUB_IP_NOTICE}
        />
      );
    }

    return <SiteFooter />;
  }

  return <>{children}</>;
}
