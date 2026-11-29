'use client';

import { useRef, useState } from 'react';
import Image from 'next/image';
import { MagnifyingGlassPlusIcon } from '@heroicons/react/24/outline';
import { useDialogAccessibility } from '@/lib/useDialogAccessibility';

interface PosterSpotlightButtonProps {
  imageUrl: string;
  title: string;
  setName: string;
  loreHeadline?: string;
  loreBlurb?: string;
  artistName?: string;
  cardCode?: string;
}

export default function PosterSpotlightButton({
  imageUrl,
  title,
  setName,
  loreHeadline,
  loreBlurb,
  artistName,
  cardCode,
}: PosterSpotlightButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useDialogAccessibility({
    isOpen,
    containerRef: dialogRef,
    onClose: () => setIsOpen(false),
    lockBodyScroll: true,
  });

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        aria-label={`Inspect ${title} reference artwork and lore`}
        title="Click to inspect full artwork & lore"
        className="group relative w-[62px] sm:w-[86px] aspect-[5/7] shrink-0 rounded-md overflow-hidden border border-chocobo-gold/45 hover:border-chocobo-gold bg-chocobo-recessed shadow-md transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocobo-gold cursor-zoom-in"
      >
        <Image
          src={imageUrl}
          alt={`${title} reference card`}
          fill
          priority
          sizes="(max-width: 640px) 62px, 86px"
          className="object-contain p-0.5 transition-transform duration-200 group-hover:scale-[1.03]"
        />
        <span
          aria-hidden="true"
          className="absolute bottom-1 right-1 inline-flex items-center justify-center rounded bg-black/75 border border-chocobo-gold/40 p-0.5 sm:p-1 text-chocobo-gold-bright shadow-sm group-hover:bg-chocobo-gold group-hover:text-chocobo-dark transition-colors"
        >
          <MagnifyingGlassPlusIcon className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
        </span>
      </button>

      {isOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
          role="dialog"
          aria-modal="true"
          aria-labelledby="poster-spotlight-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsOpen(false);
            }
          }}
        >
          <div
            ref={dialogRef}
            tabIndex={-1}
            className="bg-chocobo-surface border-t sm:border border-chocobo-gold/55 rounded-t-2xl sm:rounded-xl w-full sm:max-w-2xl max-h-[92dvh] sm:max-h-[90vh] flex flex-col overflow-hidden shadow-2xl animate-sheet-up focus:outline-none"
          >
            {/* Mobile Drag Handle */}
            <div
              className="sm:hidden flex justify-center pt-2 pb-0.5 bg-chocobo-surface shrink-0"
              aria-hidden="true"
            >
              <div className="w-10 h-1 rounded-full bg-chocobo-muted/35" />
            </div>

            <div className="shrink-0 flex items-start justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4 border-b border-chocobo-gold/15">
              <div className="min-w-0 space-y-1">
                {cardCode && (
                  <span className="inline-block font-mono text-[10px] sm:text-[11px] uppercase tracking-wider px-2 py-0.5 rounded bg-chocobo-recessed border border-chocobo-gold/30 text-chocobo-gold-bright">
                    {cardCode}
                  </span>
                )}
                <h2
                  id="poster-spotlight-title"
                  className="font-display text-lg sm:text-xl font-bold text-chocobo-gold leading-tight"
                >
                  {title}
                </h2>
                {loreHeadline && (
                  <p className="text-xs sm:text-sm font-medium text-chocobo-light/90">
                    {loreHeadline}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close artwork spotlight"
                className="inline-flex items-center justify-center min-w-[38px] min-h-[38px] sm:min-w-0 sm:min-h-0 text-chocobo-muted hover:text-chocobo-gold rounded-md border border-chocobo-gold/20 sm:border-transparent px-2 py-1 text-sm transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocobo-gold"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-6 grid grid-cols-1 sm:grid-cols-12 gap-4 sm:gap-6 items-start">
              <div className="sm:col-span-6 w-full max-w-[260px] sm:max-w-none mx-auto">
                <div className="relative aspect-[5/7] w-full rounded-lg overflow-hidden border border-chocobo-gold/35 bg-black/45 shadow-lg">
                  <Image
                    src={imageUrl}
                    alt={`${title} full reference card artwork`}
                    fill
                    quality={90}
                    sizes="(max-width: 640px) 260px, 320px"
                    className="object-contain p-1"
                  />
                </div>
              </div>

              <div className="sm:col-span-6 space-y-3.5 text-sm">
                <div className="bg-chocobo-recessed/80 border border-chocobo-gold/20 rounded-md p-3.5 space-y-1.5 text-xs sm:text-sm">
                  <p className="text-chocobo-light">
                    <span className="text-chocobo-muted font-medium">Release:</span> {setName}
                  </p>
                  {artistName && (
                    <p className="text-chocobo-light">
                      <span className="text-chocobo-muted font-medium">Illustrated by:</span>{' '}
                      <span className="text-chocobo-gold-bright font-medium">{artistName}</span>
                    </p>
                  )}
                  {cardCode && (
                    <p className="text-chocobo-light font-mono text-xs">
                      <span className="font-sans text-chocobo-muted font-medium">Print Code:</span>{' '}
                      {cardCode}
                    </p>
                  )}
                </div>

                {loreBlurb && (
                  <div className="bg-chocobo-recessed/80 border-l-2 border-chocobo-gold/65 rounded-r-md p-3.5 space-y-1.5">
                    <h3 className="text-[11px] uppercase tracking-wider font-semibold text-chocobo-gold">
                      Artwork &amp; Release Lore
                    </h3>
                    <p className="text-xs sm:text-sm text-chocobo-light/90 leading-relaxed">
                      {loreBlurb}
                    </p>
                  </div>
                )}

                <p className="text-[11px] text-chocobo-muted leading-relaxed">
                  Reference image shown at true 5:7 Magic card proportions with zero cropping.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
