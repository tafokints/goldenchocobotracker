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
}

/**
 * Renders the top/bottom chrome for non-`/t/*` and non-`/hub/*` routes without invoking
 * `headers()` in RootLayout (preserving full Next.js ISR edge caching across all pages).
 * - Returns `null` on `/t/*` and `/hub/*` paths (handled by their own nested layouts).
 * - Custom-domain rewrites hide `[data-default-chrome="1"]` via SSR-safe scoped CSS in
 *   `t/[trackerSlug]/layout.tsx` and `hub/layout.tsx` with zero hydration flash.
 * - Renders a neutral multi-tracker "Serialized Ledger" shell on `/methodology` and `/privacy`.
 * - Renders the Golden Chocobo shell on the primary Golden Chocobo routes.
 */
export default function DefaultSiteChrome({ children, slot }: DefaultSiteChromeProps) {
  const pathname = usePathname() || '';

  // Hide default chrome on direct /t/* and /hub/* routes (rendered by their dedicated layouts)
  if (
    pathname === '/t' ||
    pathname.startsWith('/t/') ||
    pathname === '/hub' ||
    pathname.startsWith('/hub/')
  ) {
    return null;
  }

  const isNeutralPlatformRoute =
    pathname === '/methodology' ||
    pathname.startsWith('/methodology/') ||
    pathname === '/privacy' ||
    pathname.startsWith('/privacy/') ||
    isSharedPlatformPath(pathname);

  if (slot === 'header') {
    if (isNeutralPlatformRoute) {
      return (
        <div data-default-chrome="1" className="contents">
          <SiteHeader
            brandName="Serialized Ledger"
            brandHref="/hub"
            navItems={HUB_NAV_ITEMS}
            submitHref={null}
          />
        </div>
      );
    }

    return (
      <div data-default-chrome="1" className="contents">
        <AffiliateDisclosure />
        <SiteHeader hasTopBanner={true} />
      </div>
    );
  }

  if (slot === 'footer') {
    if (isNeutralPlatformRoute) {
      return (
        <div data-default-chrome="1" className="contents">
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
        </div>
      );
    }

    return (
      <div data-default-chrome="1" className="contents">
        <SiteFooter />
      </div>
    );
  }

  return <>{children}</>;
}
