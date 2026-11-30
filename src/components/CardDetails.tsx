'use client';

import React, { useEffect, useRef } from 'react';
import Link from 'next/link';
import { MagnifyingGlassPlusIcon } from '@heroicons/react/24/outline';
import { isAffiliateUrl, isSafeHttpUrl, resolveCardLinks } from '@/lib/affiliate';
import { formatGradingDisplay, SUBGRADE_LABELS } from '@/lib/grading';
import { getGradingCertUrl } from '@/lib/grading-certs';
import { getIconicLabel } from '@/lib/iconic-numbers';
import {
  DISCOVERY_KIND_LABELS,
  PULL_CHANNEL_LABELS,
  VERIFICATION_TIER_LABELS,
  type ResolvedCard,
  type VerificationTier,
} from '@/lib/types';
import { useDialogAccessibility } from '@/lib/useDialogAccessibility';
import { CopyCertButton } from './CardImageZoom';
import CardPhoto from './CardPhoto';
import CopyLinkButton from './CopyLinkButton';

interface CardDetailsProps {
  card: ResolvedCard;
  isOpen: boolean;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  positionLabel?: string;
  seriesName?: string;
  padWidth?: number;
  cardHrefPrefix?: string;
  submitHrefPrefix?: string;
  seriesQuerySuffix?: string;
  iconicMap?: Record<number, string>;
  onOpenLightbox?: () => void;
}

const VERIFICATION_TIER_STYLES: Record<VerificationTier, string> = {
  photo_stamp_verified: 'bg-emerald-950/75 border-emerald-500/35 text-emerald-300',
  slab_cert_verified: 'bg-sky-950/80 border-sky-400/35 text-sky-300',
  masked_op_confirmed: 'bg-chocobo-gold/15 border-chocobo-gold/55 text-chocobo-gold-bright',
  community_claim: 'bg-white/5 border-white/15 text-chocobo-muted',
};

export default function CardDetails({
  card,
  isOpen,
  onClose,
  onPrev,
  onNext,
  positionLabel,
  seriesName = 'Golden Chocobo',
  padWidth = 2,
  cardHrefPrefix = '/card',
  submitHrefPrefix = '/submit?card=',
  seriesQuerySuffix = '',
  iconicMap,
  onOpenLightbox,
}: CardDetailsProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  useDialogAccessibility({
    isOpen,
    containerRef: dialogRef,
    onClose,
    lockBodyScroll: true,
  });

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.key === 'ArrowLeft' && onPrev) {
        event.preventDefault();
        onPrev();
      } else if (event.key === 'ArrowRight' && onNext) {
        event.preventDefault();
        onNext();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onPrev, onNext]);

  useEffect(() => {
    if (isOpen && modalRef.current) {
      modalRef.current.scrollTop = 0;
    }
  }, [isOpen, card.id]);

  if (!isOpen) return null;

  const paddedId = card.id.toString().padStart(padWidth, '0');
  const iconicLabel = getIconicLabel(card.id, iconicMap);
  const { pullSourceUrl, marketplaceUrl, marketplaceLabel, isMarketplaceAffiliate } =
    resolveCardLinks(card);
  const certLookupUrl = getGradingCertUrl(card.grading?.service, card.grading?.certNumber);
  const showStepper = Boolean(onPrev || onNext || positionLabel);
  const cardDetailHref = `${cardHrefPrefix}/${paddedId}${seriesQuerySuffix}`;
  const suggestHref = `${submitHrefPrefix}${paddedId}`;

  const subgradeEntries = card.grading?.subgrades
    ? SUBGRADE_LABELS.filter((item) => {
        const val = card.grading?.subgrades?.[item.key];
        return typeof val === 'number' && Number.isFinite(val);
      })
    : [];

  const isFirstSighting = card.discoveryKind === 'first_sighting';
  const isCompletedSale = card.discoveryKind === 'completed_sale';
  const attributionLabel = isFirstSighting
    ? marketplaceUrl
      ? 'Listed by:'
      : 'Sighted via:'
    : isCompletedSale
      ? 'Seller / Source:'
      : 'Found by:';
  const dateLabel = isFirstSighting
    ? 'Sighted on:'
    : isCompletedSale
      ? 'Sale date:'
      : 'Date found:';
  const sourceLinkLabel = isFirstSighting
    ? 'View Sighting Post'
    : isCompletedSale
      ? 'View Source Post'
      : 'View Discovery Post';
  const basicInfoHeading = isFirstSighting ? 'Sighting Information' : 'Basic Information';
  const hasSummaryStrip = Boolean(card.grading || typeof card.price === 'number');
  const isBlackLabel = Boolean(
    card.grading?.gradeLabel?.toLowerCase().includes('black label')
  );

  return (
    <div
      className="fixed inset-0 bg-black/75 flex items-end sm:items-center justify-center z-50 p-0 sm:p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="card-details-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="bg-chocobo-surface border-t sm:border border-chocobo-gold/55 rounded-t-2xl sm:rounded-lg w-full sm:w-[min(92vw,42rem)] max-h-[92dvh] sm:max-h-[90vh] flex flex-col overflow-hidden shadow-2xl animate-sheet-up focus:outline-none"
      >
        {/* Mobile Bottom-Sheet Drag Handle */}
        <div
          className="sm:hidden flex justify-center pt-2 pb-0.5 bg-chocobo-surface shrink-0"
          aria-hidden="true"
        >
          <div className="w-10 h-1 rounded-full bg-chocobo-muted/35" />
        </div>

        {/* Sticky Sheet / Modal Header */}
        <div className="shrink-0 bg-chocobo-surface border-b border-chocobo-gold/15 px-4 pt-2.5 pb-3 sm:px-6 sm:pt-5 sm:pb-4 space-y-2.5 sm:space-y-3">
          {showStepper && (
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-chocobo-gold/15">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onPrev}
                  disabled={!onPrev}
                  aria-label="Previous card"
                  title="Previous card (←)"
                  className="inline-flex items-center justify-center gap-1 min-h-[38px] sm:min-h-0 px-3 sm:px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-medium border border-chocobo-gold/30 bg-chocobo-recessed text-chocobo-light hover:border-chocobo-gold hover:text-chocobo-gold disabled:opacity-35 disabled:hover:border-chocobo-gold/30 disabled:hover:text-chocobo-light disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocobo-gold"
                >
                  <span aria-hidden="true">&larr;</span>
                  <span>Prev</span>
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  disabled={!onNext}
                  aria-label="Next card"
                  title="Next card (→)"
                  className="inline-flex items-center justify-center gap-1 min-h-[38px] sm:min-h-0 px-3 sm:px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-medium border border-chocobo-gold/30 bg-chocobo-recessed text-chocobo-light hover:border-chocobo-gold hover:text-chocobo-gold disabled:opacity-35 disabled:hover:border-chocobo-gold/30 disabled:hover:text-chocobo-light disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocobo-gold"
                >
                  <span>Next</span>
                  <span aria-hidden="true">&rarr;</span>
                </button>
                {positionLabel && (
                  <span className="ml-1.5 text-xs text-chocobo-muted tabular-nums">
                    {positionLabel}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <span className="hidden sm:inline text-[11px] text-chocobo-muted select-none">
                  &larr; &rarr; step &middot; Esc close
                </span>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close card details"
                  className="inline-flex items-center justify-center min-w-[38px] min-h-[38px] sm:min-w-0 sm:min-h-0 text-chocobo-muted hover:text-chocobo-gold rounded-md border border-chocobo-gold/20 sm:border-transparent px-2 py-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocobo-gold"
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          <div className="flex justify-between items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <h2
                  id="card-details-title"
                  className="font-display text-lg sm:text-xl font-bold text-chocobo-gold tabular-nums"
                >
                  {seriesName} #{paddedId}
                </h2>
                <span
                  className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold ${
                    card.found
                      ? 'bg-emerald-950/90 text-emerald-300 border border-emerald-500/30'
                      : 'bg-white/5 text-chocobo-muted border border-white/10'
                  }`}
                >
                  {card.found ? 'Found' : 'Unpulled'}
                </span>
                {card.verificationTier && (
                  <span
                    className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium border ${VERIFICATION_TIER_STYLES[card.verificationTier]}`}
                  >
                    {VERIFICATION_TIER_LABELS[card.verificationTier]}
                  </span>
                )}
                {iconicLabel && (
                  <span className="rounded px-2 py-0.5 text-[11px] font-medium bg-chocobo-gold/15 border border-chocobo-gold/45 text-chocobo-gold-bright">
                    ★ {iconicLabel}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-2">
                <Link
                  href={cardDetailHref}
                  className="inline-flex items-center justify-center min-h-[36px] sm:min-h-0 px-2.5 py-1 rounded border border-chocobo-gold/30 bg-chocobo-recessed text-xs text-chocobo-light/90 hover:border-chocobo-gold hover:text-chocobo-gold transition-colors"
                >
                  Full Card Page &rarr;
                </Link>
                <Link
                  href={suggestHref}
                  className="inline-flex items-center justify-center min-h-[36px] sm:min-h-0 px-2.5 py-1 rounded border border-chocobo-gold/65 text-xs text-chocobo-gold hover:bg-chocobo-gold hover:text-chocobo-dark font-semibold transition-colors"
                >
                  Suggest Update
                </Link>
                <CopyLinkButton
                  path={cardDetailHref}
                  label="Copy Link"
                  className="inline-flex items-center justify-center min-h-[36px] sm:min-h-0 px-2.5 py-1 rounded border border-chocobo-gold/30 bg-chocobo-recessed text-xs text-chocobo-light/90 hover:border-chocobo-gold hover:text-chocobo-gold transition-colors"
                />
              </div>
            </div>
            {!showStepper && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close card details"
                className="inline-flex items-center justify-center min-w-[38px] min-h-[38px] sm:min-w-0 sm:min-h-0 text-chocobo-muted hover:text-chocobo-gold rounded-md border border-chocobo-gold/20 sm:border-transparent px-2 py-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocobo-gold shrink-0"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Sheet Body */}
        <div
          ref={modalRef}
          className="flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-5 space-y-4 sm:space-y-5"
        >
          {/* Card Photo — Shown Upfront; Clickable for Full Lightbox Zoom */}
          {card.resolvedImage &&
            (onOpenLightbox ? (
              <button
                type="button"
                onClick={onOpenLightbox}
                aria-label={`Zoom photo of ${seriesName} #${paddedId}`}
                className="group relative block aspect-[3/4] w-full max-w-[210px] sm:max-w-[250px] mx-auto bg-black/35 border border-chocobo-gold/30 hover:border-chocobo-gold rounded-md overflow-hidden cursor-zoom-in transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocobo-gold"
              >
                <CardPhoto
                  src={card.resolvedImage}
                  alt={`${seriesName} Card #${paddedId}`}
                  quality={80}
                  sizes="(max-width: 640px) 210px, 250px"
                  fallbackSerial={paddedId}
                />
                <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded bg-black/75 border border-chocobo-gold/35 px-2 py-0.5 text-[10px] font-medium text-chocobo-gold-bright opacity-90 group-hover:opacity-100 transition-opacity">
                  <MagnifyingGlassPlusIcon className="h-3 w-3" aria-hidden="true" />
                  Zoom
                </span>
              </button>
            ) : (
              <div className="relative aspect-[3/4] max-w-[210px] sm:max-w-[250px] mx-auto bg-black/35 border border-chocobo-gold/25 rounded-md overflow-hidden">
                <CardPhoto
                  src={card.resolvedImage}
                  alt={`${seriesName} Card #${paddedId}`}
                  quality={80}
                  sizes="(max-width: 640px) 210px, 250px"
                  fallbackSerial={paddedId}
                />
              </div>
            ))}

          {/* Whale-First Summary Strip: Grade + Subgrades + Cert + Latest Realized Sale */}
          {hasSummaryStrip && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
              {card.grading && (
                <div
                  className={`p-3.5 rounded-md space-y-2 border ${
                    isBlackLabel
                      ? 'bg-chocobo-dark border-chocobo-gold/65 shadow-inner shadow-chocobo-gold/10'
                      : 'bg-chocobo-recessed/90 border-sky-400/30'
                  } ${typeof card.price !== 'number' ? 'sm:col-span-2' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <h3 className="text-[11px] uppercase tracking-wider font-semibold text-chocobo-gold">
                        Grading &amp; Slab
                      </h3>
                      {isBlackLabel && (
                        <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider bg-chocobo-gold/15 border border-chocobo-gold/55 text-chocobo-gold-bright">
                          Black Label
                        </span>
                      )}
                    </div>
                    {card.grading.dateGraded && (
                      <span className="text-[11px] text-chocobo-muted tabular-nums">
                        {card.grading.dateGraded}
                      </span>
                    )}
                  </div>
                  <p
                    className={`text-base sm:text-lg font-bold leading-snug ${
                      isBlackLabel ? 'text-chocobo-gold-bright' : 'text-sky-300'
                    }`}
                  >
                    {formatGradingDisplay(card.grading)}
                  </p>
                  {subgradeEntries.length > 0 && (
                    <div
                      className="grid grid-cols-4 gap-1.5 pt-0.5"
                      aria-label="Grading subgrades"
                    >
                      {subgradeEntries.map((item) => {
                        const score = card.grading?.subgrades?.[item.key];
                        const isPerfect = score === 10;
                        return (
                          <div
                            key={item.key}
                            className={`rounded border px-1.5 py-1 text-center ${
                              isPerfect
                                ? 'bg-chocobo-gold/10 border-chocobo-gold/45'
                                : 'bg-chocobo-surface/80 border-chocobo-light/15'
                            }`}
                          >
                            <span className="block text-[9px] uppercase tracking-wider text-chocobo-muted leading-none">
                              {item.short}
                            </span>
                            <span
                              className={`block text-xs font-bold tabular-nums mt-0.5 ${
                                isPerfect ? 'text-chocobo-gold-bright' : 'text-chocobo-light'
                              }`}
                            >
                              {score}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {card.grading.certNumber && (
                    <p className="text-chocobo-light text-xs sm:text-sm tabular-nums pt-0.5">
                      <span className="text-chocobo-muted">Cert #:</span>{' '}
                      {certLookupUrl ? (
                        <a
                          href={certLookupUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-chocobo-gold hover:text-chocobo-gold-bright hover:underline font-semibold inline-block py-0.5"
                        >
                          {card.grading.certNumber} (Verify &rarr;)
                        </a>
                      ) : (
                        <span className="font-medium">{card.grading.certNumber}</span>
                      )}
                      <CopyCertButton certNumber={card.grading.certNumber} />
                    </p>
                  )}
                </div>
              )}

              {typeof card.price === 'number' && (
                <div
                  className={`bg-chocobo-recessed/90 border border-emerald-500/25 p-3.5 rounded-md flex flex-col justify-between space-y-1.5 ${
                    !card.grading ? 'sm:col-span-2' : ''
                  }`}
                >
                  <h3 className="text-[11px] uppercase tracking-wider font-semibold text-chocobo-gold">
                    Latest Realized Sale
                  </h3>
                  <div>
                    <p className="text-emerald-400 text-xl sm:text-2xl font-bold tabular-nums leading-tight">
                      ${card.price.toLocaleString()}
                    </p>
                    {card.priceDate && (
                      <p className="text-chocobo-muted text-xs mt-1 tabular-nums">
                        Reported {card.priceDate}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Editorial / Verification Notes Callout */}
          {card.notes && (
            <div className="border-l-2 border-chocobo-gold/65 bg-chocobo-recessed/75 rounded-r-md px-3.5 py-2.5 text-xs sm:text-sm text-chocobo-light/90 leading-relaxed">
              <span className="block text-[10px] uppercase tracking-wider font-semibold text-chocobo-gold mb-1">
                Ledger Note
              </span>
              {card.notes}
            </div>
          )}

          {/* Basic / Sighting Information */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="text-xs uppercase tracking-wider font-semibold text-chocobo-gold">
                {basicInfoHeading}
              </h3>
              {card.discoveryKind && (
                <span className="text-[11px] font-medium text-chocobo-muted">
                  {DISCOVERY_KIND_LABELS[card.discoveryKind]}
                </span>
              )}
            </div>
            <div className="bg-chocobo-recessed/80 border border-chocobo-gold/15 p-3.5 sm:p-4 rounded-md space-y-1.5 text-sm">
              <p className="text-chocobo-light">
                <span className="text-chocobo-muted font-medium">Status:</span>{' '}
                {card.found ? 'Found' : 'Unpulled'}
              </p>
              {card.found && (
                <>
                  {card.foundBy && (
                    <p className="text-chocobo-light">
                      <span className="text-chocobo-muted font-medium">{attributionLabel}</span>{' '}
                      {card.foundBy}
                    </p>
                  )}
                  {card.dateFound && (
                    <p className="text-chocobo-light tabular-nums">
                      <span className="text-chocobo-muted font-medium">{dateLabel}</span>{' '}
                      {card.dateFound}
                    </p>
                  )}
                  {card.pullChannel && (
                    <p className="text-chocobo-light">
                      <span className="text-chocobo-muted font-medium">Pull Origin:</span>{' '}
                      {PULL_CHANNEL_LABELS[card.pullChannel]}
                    </p>
                  )}
                  {card.region && (
                    <p className="text-chocobo-light">
                      <span className="text-chocobo-muted font-medium">Region:</span> {card.region}
                    </p>
                  )}
                  {pullSourceUrl && (
                    <p className="text-chocobo-light">
                      <span className="text-chocobo-muted font-medium">
                        {isFirstSighting ? 'Sighting Source:' : 'Pull Source:'}
                      </span>{' '}
                      <a
                        href={pullSourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-chocobo-gold hover:underline inline-block py-0.5"
                      >
                        {sourceLinkLabel}
                      </a>
                    </p>
                  )}
                  {marketplaceUrl && (
                    <p className="text-chocobo-light">
                      <span className="text-chocobo-muted font-medium">Marketplace:</span>{' '}
                      <a
                        href={marketplaceUrl}
                        target="_blank"
                        rel={
                          isMarketplaceAffiliate
                            ? 'sponsored noopener noreferrer'
                            : 'noopener noreferrer'
                        }
                        className="text-chocobo-gold hover:underline inline-block py-0.5"
                      >
                        View on {marketplaceLabel}
                        {isMarketplaceAffiliate ? ' (Paid Link)' : ''}
                      </a>
                    </p>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Sale History */}
          {card.priceHistory && card.priceHistory.length > 0 && (
            <div>
              <h3 className="text-xs uppercase tracking-wider font-semibold text-chocobo-gold mb-2">
                Sale History
              </h3>
              <div className="bg-chocobo-recessed/80 border border-chocobo-gold/15 p-3.5 sm:p-4 rounded-md max-h-64 overflow-y-auto">
                <div className="space-y-3">
                  {card.priceHistory.map((entry, index) => {
                    const safeEntryUrl = isSafeHttpUrl(entry.sourceUrl) ? entry.sourceUrl : null;
                    const entryIsAffiliate = safeEntryUrl ? isAffiliateUrl(safeEntryUrl) : false;

                    return (
                      <div
                        key={`${entry.date}-${entry.price}-${index}`}
                        className="border-b border-chocobo-gold/20 pb-3 last:border-b-0 last:pb-0"
                      >
                        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-1.5 sm:gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-emerald-400 font-bold tabular-nums">
                                ${entry.price.toLocaleString()}
                              </p>
                              {entry.gradeAtSale ? (
                                <span className="inline-block rounded px-1.5 py-0.5 text-[10px] font-medium bg-sky-950/80 border border-sky-400/35 text-sky-300">
                                  {formatGradingDisplay(entry.gradeAtSale)}
                                </span>
                              ) : entry.gradeAtSale === null ? (
                                <span className="inline-block rounded px-1.5 py-0.5 text-[10px] font-medium bg-white/5 border border-white/15 text-chocobo-muted">
                                  Raw
                                </span>
                              ) : null}
                              {entry.platform && (
                                <span className="inline-block rounded px-1.5 py-0.5 text-[10px] font-medium bg-chocobo-surface border border-chocobo-gold/25 text-chocobo-light/85">
                                  {entry.platform}
                                </span>
                              )}
                            </div>
                            <p className="text-chocobo-muted text-xs tabular-nums">{entry.date}</p>
                          </div>

                          <div className="sm:text-right text-xs text-chocobo-muted space-y-0.5">
                            {entry.soldBy && <p>From: {entry.soldBy}</p>}
                            {entry.soldTo && <p>To: {entry.soldTo}</p>}
                            {safeEntryUrl && (
                              <a
                                href={safeEntryUrl}
                                target="_blank"
                                rel={
                                  entryIsAffiliate
                                    ? 'sponsored noopener noreferrer'
                                    : 'noopener noreferrer'
                                }
                                className="inline-block text-chocobo-gold hover:text-chocobo-gold-bright hover:underline font-medium py-0.5"
                              >
                                View Proof &rarr;
                                {entryIsAffiliate ? ' (Paid Link)' : ''}
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
