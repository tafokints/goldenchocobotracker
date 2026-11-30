'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import { MagnifyingGlassPlusIcon } from '@heroicons/react/24/outline';

const CardLightbox = dynamic(() => import('./CardLightbox'), { ssr: false });

interface CardImageZoomProps {
  src: string;
  alt: string;
  sizes?: string;
  priority?: boolean;
}

export default function CardImageZoom({
  src,
  alt,
  sizes = '(max-width: 640px) 260px, (max-width: 768px) 320px, 400px',
  priority = false,
}: CardImageZoomProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Zoom photo of ${alt}`}
        className="group relative block aspect-[3/4] w-full bg-black/35 rounded-lg overflow-hidden border border-chocobo-gold/35 hover:border-chocobo-gold cursor-zoom-in transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocobo-gold"
      >
        <Image
          src={src}
          alt={alt}
          fill
          priority={priority}
          sizes={sizes}
          className="object-contain"
        />
        <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-md bg-black/75 border border-chocobo-gold/40 px-2 py-1 text-[11px] font-medium text-chocobo-gold-bright opacity-90 group-hover:opacity-100 transition-opacity">
          <MagnifyingGlassPlusIcon className="h-3.5 w-3.5" aria-hidden="true" />
          Zoom
        </span>
      </button>

      {open && (
        <CardLightbox
          open={open}
          onClose={() => setOpen(false)}
          index={0}
          slides={[{ src, alt }]}
        />
      )}
    </>
  );
}

interface CopyCertButtonProps {
  certNumber: string;
  className?: string;
}

export function CopyCertButton({ certNumber, className = '' }: CopyCertButtonProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(certNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={`Copy cert number ${certNumber}`}
      className={
        className ||
        'ml-2 inline-flex items-center min-h-[28px] sm:min-h-0 px-2 py-0.5 rounded border border-chocobo-gold/30 bg-chocobo-surface/80 text-[11px] font-medium text-chocobo-muted hover:text-chocobo-gold hover:border-chocobo-gold/60 transition-colors align-middle'
      }
    >
      {copied ? 'Copied!' : 'Copy Cert'}
    </button>
  );
}
