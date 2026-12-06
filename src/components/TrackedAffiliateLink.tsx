'use client';

import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import { track } from '@vercel/analytics';

export type AffiliateMerchant = 'tcgplayer' | 'ebay' | 'amazon';

export interface TrackedAffiliateLinkProps
  extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'target' | 'rel'> {
  href: string;
  merchant: AffiliateMerchant;
  placement: string;
  slug?: string;
  setCode?: string;
  productType?: string;
  priceCents?: number | null;
}

export default function TrackedAffiliateLink({
  href,
  merchant,
  placement,
  slug,
  setCode,
  productType,
  priceCents,
  onClick,
  onAuxClick,
  children,
  ...rest
}: TrackedAffiliateLinkProps) {
  const emitClick = () => {
    try {
      track('affiliate_click', {
        merchant,
        placement,
        slug: slug ?? '',
        setCode: setCode ?? '',
        productType: productType ?? '',
        priceUsd:
          typeof priceCents === 'number' && Number.isFinite(priceCents) && priceCents > 0
            ? Math.round(priceCents / 100)
            : 0,
      });
    } catch {
      // Never block outbound navigation if analytics is blocked by client extensions
    }
  };

  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    emitClick();
    onClick?.(e);
  };

  const handleAuxClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button === 1) {
      emitClick();
    }
    onAuxClick?.(e);
  };

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer sponsored"
      onClick={handleClick}
      onAuxClick={handleAuxClick}
      {...rest}
    >
      {children}
    </a>
  );
}
