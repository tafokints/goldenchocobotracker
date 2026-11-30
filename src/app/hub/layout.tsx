import type { ReactNode } from 'react';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader, { type SiteNavItem } from '@/components/SiteHeader';

const HUB_NAV_ITEMS: SiteNavItem[] = [
  { href: '/hub', label: 'All Trackers', matchExact: true },
  { href: '/', label: 'Golden Chocobo' },
  { href: '/methodology', label: 'Methodology' },
];

const HUB_IP_NOTICE =
  'Unofficial community fan ledger — not affiliated with, endorsed, or sponsored by Wizards of the Coast, Square Enix, or Middle-earth Enterprises. Magic: The Gathering, Final Fantasy, and The Lord of the Rings are trademarks of their respective owners.';

export default function HubLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col bg-chocobo-dark text-chocobo-light">
      <style dangerouslySetInnerHTML={{ __html: '[data-default-chrome="1"]{display:none!important;}' }} />
      <SiteHeader
        brandName="Serialized Ledger"
        brandHref="/hub"
        navItems={HUB_NAV_ITEMS}
        submitHref={null}
      />
      <div className="flex-1 flex flex-col">{children}</div>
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
