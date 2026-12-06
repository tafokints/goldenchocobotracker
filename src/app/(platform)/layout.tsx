import type { ReactNode } from 'react';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader, { type SiteNavItem } from '@/components/SiteHeader';
import { getQuickSearchBoxes } from '@/lib/sealed-store';
import { SITE_BRAND_NAME } from '@/lib/site-config';

const PLATFORM_NAV_ITEMS: SiteNavItem[] = [
  { href: '/', label: 'All Trackers', matchExact: true },
  { href: '/boxes', label: 'Boxes' },
  { href: '/boxes/deals', label: 'Deals' },
  { href: '/golden-chocobo', label: 'Golden Chocobo' },
  { href: '/the-one-ring-poster', label: 'One Ring /100' },
  { href: '/methodology', label: 'Methodology' },
];

const PLATFORM_IP_NOTICE =
  'Unofficial community fan tracker — not affiliated with, endorsed, or sponsored by Wizards of the Coast, Square Enix, or Middle-earth Enterprises. Magic: The Gathering, Final Fantasy, and The Lord of the Rings are trademarks of their respective owners.';

export default async function PlatformLayout({ children }: { children: ReactNode }) {
  const quickSearchBoxes = await getQuickSearchBoxes();

  return (
    <div className="min-h-screen flex flex-col bg-chocobo-dark text-chocobo-light">
      <SiteHeader
        brandName={SITE_BRAND_NAME}
        brandHref="/"
        navItems={PLATFORM_NAV_ITEMS}
        submitHref={null}
        quickSearchBoxes={quickSearchBoxes}
      />
      <div className="flex-1 flex flex-col">{children}</div>
      <SiteFooter
        brandTitle={SITE_BRAND_NAME}
        tagline="Community-verified serialized card trackers across flagship collector runs."
        trackerHref="/"
        showTrackerLink={false}
        showStatsLink={false}
        showSubmitLink={false}
        showExportLinks={false}
        ipNotice={PLATFORM_IP_NOTICE}
      />
    </div>
  );
}
