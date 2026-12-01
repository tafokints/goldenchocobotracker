import React from 'react';
import { getAffiliateDisclosureBanner, type AffiliateMerchant } from '@/lib/affiliate';

interface AffiliateDisclosureProps {
  merchants?: AffiliateMerchant[];
}

export default function AffiliateDisclosure({ merchants }: AffiliateDisclosureProps) {
  const bannerText = getAffiliateDisclosureBanner(merchants);

  return (
    <aside
      role="note"
      aria-label="Affiliate disclosure"
      style={{ backgroundColor: 'var(--theme-disclosure-bg, #2A2013)' }}
      className="w-full text-chocobo-light/95 text-center text-[10px] sm:text-xs leading-tight sm:leading-snug px-3 sm:px-4 pt-[calc(0.25rem+env(safe-area-inset-top))] pb-1 sm:py-1.5 border-b border-chocobo-gold/40"
    >
      <div className="max-w-6xl mx-auto">
        <strong className="text-chocobo-gold font-semibold">Affiliate Disclosure:</strong>{' '}
        {bannerText}
      </div>
    </aside>
  );
}
