import React from 'react';
import { isSafeHttpUrl, type TrackerSponsorConfig } from '@/lib/affiliate';

interface TrackerSponsorBannerProps {
  sponsor?: TrackerSponsorConfig | null;
}

export default function TrackerSponsorBanner({ sponsor }: TrackerSponsorBannerProps) {
  if (!sponsor?.enabled || !isSafeHttpUrl(sponsor.url)) {
    return null;
  }

  const rawBadge = sponsor.badgeLabel?.trim();
  const badge = rawBadge
    ? /sponsor/i.test(rawBadge)
      ? rawBadge
      : `Sponsor · ${rawBadge}`
    : 'Sponsor · No editorial control';

  return (
    <aside
      aria-label={`Sponsored by ${sponsor.sponsorName}`}
      className="bg-chocobo-surface border border-chocobo-gold/30 rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center px-2 py-0.5 rounded bg-chocobo-recessed border border-chocobo-gold/30 text-[10px] font-semibold uppercase tracking-wider text-chocobo-muted">
            {badge}
          </span>
          <span className="text-sm font-semibold text-chocobo-light">{sponsor.sponsorName}</span>
        </div>
        <p className="text-xs text-chocobo-muted leading-snug">{sponsor.tagline}</p>
      </div>
      <a
        href={sponsor.url}
        target="_blank"
        rel="sponsored noopener noreferrer"
        className="inline-flex items-center justify-center shrink-0 min-h-[36px] text-xs font-semibold px-3.5 py-2 rounded border border-chocobo-gold/50 bg-chocobo-recessed text-chocobo-gold hover:bg-chocobo-gold hover:text-chocobo-dark transition-colors"
      >
        {sponsor.ctaLabel} &rarr;
      </a>
    </aside>
  );
}
