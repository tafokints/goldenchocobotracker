'use client';

import { toggleStarredBox, useIsBoxStarred } from '@/lib/my-boxes-store';

interface BoxWatchStarButtonProps {
  slug: string;
  productName: string;
  compact?: boolean;
}

export default function BoxWatchStarButton({
  slug,
  productName,
  compact = false,
}: BoxWatchStarButtonProps) {
  const isStarred = useIsBoxStarred(slug);

  return (
    <button
      type="button"
      onClick={() => toggleStarredBox(slug)}
      aria-pressed={isStarred}
      aria-label={isStarred ? `Remove ${productName} from My Boxes` : `Add ${productName} to My Boxes`}
      title={isStarred ? 'Saved in My Boxes watchlist' : 'Add to My Boxes watchlist & price alerts'}
      className={`inline-flex items-center justify-center gap-1 rounded-full border font-semibold transition-colors cursor-pointer ${
        compact ? 'min-h-[32px] px-2.5 py-1 text-[11px]' : 'min-h-[36px] px-3 py-1 text-xs'
      } ${
        isStarred
          ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
          : 'border-white/[0.12] bg-white/[0.03] text-chocobo-muted hover:border-white/25 hover:text-white'
      }`}
    >
      <span aria-hidden="true">{isStarred ? '★' : '☆'}</span>
      <span>{isStarred ? 'Watched' : 'Watch'}</span>
    </button>
  );
}
