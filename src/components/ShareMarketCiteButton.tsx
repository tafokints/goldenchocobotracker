'use client';

import { useState } from 'react';
import { track } from '@vercel/analytics';

interface ShareMarketCiteButtonProps {
  markdownText: string;
  shareUrl: string;
  placement: string;
  label?: string;
  compact?: boolean;
}

export default function ShareMarketCiteButton({
  markdownText,
  shareUrl,
  placement,
  label = 'Copy Reddit / Discord Table',
  compact = false,
}: ShareMarketCiteButtonProps) {
  const [copiedKind, setCopiedKind] = useState<'markdown' | 'url' | null>(null);

  const copyText = async (text: string, kind: 'markdown' | 'url') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKind(kind);
      window.setTimeout(() => setCopiedKind(null), 2200);
    } catch {
      // Clipboard API unavailable
    }
    try {
      track('share_market_cite', { placement, kind });
    } catch {
      // Ignore analytics errors
    }
  };

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={() => copyText(markdownText, 'markdown')}
        title="Copy a formatted Markdown price table with source backlink for Reddit (r/mtgfinance) or Discord"
        className={`inline-flex items-center gap-1.5 rounded-full border transition-colors cursor-pointer font-semibold ${
          compact ? 'min-h-[34px] px-3 py-1 text-[11px]' : 'min-h-[38px] px-3.5 py-1.5 text-xs'
        } ${
          copiedKind === 'markdown'
            ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
            : 'border-white/[0.14] bg-white/[0.04] text-white/90 hover:border-chocobo-gold/50 hover:text-chocobo-gold'
        }`}
      >
        <span>{copiedKind === 'markdown' ? '✓ Markdown Table Copied' : label}</span>
      </button>
      <button
        type="button"
        onClick={() => copyText(shareUrl, 'url')}
        title="Copy direct share link"
        className={`inline-flex items-center gap-1 rounded-full border transition-colors cursor-pointer font-semibold ${
          compact ? 'min-h-[34px] px-2.5 py-1 text-[11px]' : 'min-h-[38px] px-3 py-1.5 text-xs'
        } ${
          copiedKind === 'url'
            ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
            : 'border-white/[0.10] bg-white/[0.02] text-chocobo-muted hover:border-white/25 hover:text-white'
        }`}
      >
        <span>{copiedKind === 'url' ? '✓ Link Copied' : 'Copy Link'}</span>
      </button>
    </div>
  );
}
