'use client';

import React, { useCallback, useRef, useState } from 'react';
import { track } from '@vercel/analytics';
import type { ConsignmentInquiryType } from '@/db/schema';
import { useDialogAccessibility } from '@/lib/useDialogAccessibility';
import TurnstileWidget from './TurnstileWidget';

export interface ConsignmentQuoteButtonProps {
  trackerSlug: string;
  trackerName: string;
  seriesSlug?: string;
  serialNumber?: number | null;
  padWidth?: number;
  defaultCondition?: string;
  defaultValueBand?: string;
  defaultInquiryType?: ConsignmentInquiryType;
  defaultNotes?: string;
  buttonLabel?: string;
  buttonClassName?: string;
  turnstileSiteKey?: string;
}

const VALUE_BANDS = [
  '$1,500 – $5,000',
  'Under $5,000',
  '$5,000 – $15,000',
  '$15,000 – $50,000',
  '$50,000 – $150,000',
  '$150,000+',
  'Unsure / Need Comp Check',
];

const SPONSOR_BUDGET_BANDS = [
  '$250 – $500 / mo (Set Hub / Tracker Slot)',
  '$500 – $1,500 / mo (Boxes Telemetry Banner)',
  '$1,500 – $5,000 / mo (Exclusive Category Partner)',
  'Consignment / Grading Revenue-Share Partner',
  'Custom Campaign / Launch Takeover',
];

const CONDITION_PRESETS = [
  'Factory Sealed Case (Unopened Stopper Tape)',
  'Factory Sealed Boxes (Clean Shrinkwrap)',
  'Ungraded / Raw (Pack Fresh)',
  'Ungraded / Raw',
  'PSA 10 Gem Mint',
  'BGS 9.5 / 10 Pristine / Black Label',
  'CGC 9.5 / 10 Pristine',
  'Other Graded Slab',
];

const SPONSOR_PLACEMENT_PRESETS = [
  'Sealed Boxes Directory & Deals Sponsor Slot',
  'Expansion Set Hub Sponsor (e.g. FIN, LTR, MH3)',
  'Serialized Grail Tracker Sponsor Banner',
  'Sealed Case / Grail Buyout & Consignment Partner',
  'Grading / Vault Partner Integration',
];

function formatPaddedSerial(serialNumber: number | null | undefined, padWidth: number): string {
  if (!serialNumber || !Number.isFinite(serialNumber)) return '';
  return String(serialNumber).padStart(Math.max(2, padWidth), '0');
}

function resolveDefaultValueBand(defaultValueBand?: string, defaultCondition?: string): string {
  if (
    defaultValueBand &&
    (VALUE_BANDS.includes(defaultValueBand) || SPONSOR_BUDGET_BANDS.includes(defaultValueBand))
  ) {
    return defaultValueBand;
  }
  const lower = (defaultCondition || '').toLowerCase();
  if (lower.includes('sponsor')) {
    return SPONSOR_BUDGET_BANDS[1];
  }
  if (lower.includes('black label')) {
    return '$50,000 – $150,000';
  }
  if (lower.includes('sealed')) {
    return '$1,500 – $5,000';
  }
  if (lower.includes('raw') || lower.includes('ungraded')) {
    return '$5,000 – $15,000';
  }
  return '$15,000 – $50,000';
}

export default function ConsignmentQuoteButton({
  trackerSlug,
  trackerName,
  seriesSlug,
  serialNumber,
  padWidth = 2,
  defaultCondition = 'Ungraded / Raw',
  defaultValueBand,
  defaultInquiryType = 'sell_consign',
  defaultNotes,
  buttonLabel = 'Get Confidential Quotes →',
  buttonClassName,
  turnstileSiteKey,
}: ConsignmentQuoteButtonProps) {
  const paddedInitial = formatPaddedSerial(serialNumber, padWidth);
  const resolvedSiteKey = (
    turnstileSiteKey ??
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ??
    ''
  ).trim();
  const requiresTurnstile = resolvedSiteKey.length > 0;

  const [open, setOpen] = useState(false);
  const [inquiryType, setInquiryType] = useState<ConsignmentInquiryType>(defaultInquiryType);
  const [serialInput, setSerialInput] = useState(paddedInitial);
  const [cardCondition, setCardCondition] = useState(defaultCondition);
  const [estimatedValueBand, setEstimatedValueBand] = useState(
    resolveDefaultValueBand(defaultValueBand, defaultCondition)
  );
  const [contactEmail, setContactEmail] = useState('');
  const [contactHandle, setContactHandle] = useState('');
  const [notes, setNotes] = useState(defaultNotes ?? '');
  const [website, setWebsite] = useState(''); // honeypot
  const [turnstileToken, setTurnstileToken] = useState<string>('');
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);

  const handleClose = useCallback(() => {
    setOpen(false);
    setSubmittedMessage(null);
    setError(null);
    setTurnstileToken('');
    setTurnstileResetSignal((n) => n + 1);
  }, []);

  useDialogAccessibility({
    isOpen: open,
    containerRef: dialogRef,
    onClose: handleClose,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (requiresTurnstile && !turnstileToken) {
      setError('Please complete the verification check before sending your request.');
      return;
    }

    setSubmitting(true);
    setError(null);

    const parsedSerial = serialInput.trim()
      ? parseInt(serialInput.replace(/[^0-9]/g, ''), 10)
      : null;

    try {
      const res = await fetch('/api/consignment-inquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          trackerSlug,
          seriesSlug: seriesSlug || undefined,
          serialNumber: Number.isFinite(parsedSerial) ? parsedSerial : null,
          inquiryType,
          cardCondition,
          estimatedValueBand,
          contactEmail: contactEmail.trim(),
          contactHandle: contactHandle.trim() || undefined,
          notes: notes.trim() || undefined,
          turnstileToken: turnstileToken || undefined,
          website,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        details?: Record<string, string[] | undefined>;
      };
      if (!res.ok) {
        const firstFieldError = data.details
          ? Object.values(data.details)
              .flat()
              .find((msg): msg is string => Boolean(msg))
          : undefined;
        setError(
          firstFieldError ||
            data.error ||
            'Could not submit inquiry. Please verify your email and try again.'
        );
        return;
      }
      setSubmittedMessage(
        data.message ||
          'Request received. We will follow up privately by email with competing options.'
      );
      track('consignment_submit', {
        tracker: trackerSlug,
        type: inquiryType,
        valueBand: estimatedValueBand,
      });
      setTurnstileToken('');
      setTurnstileResetSignal((n) => n + 1);
    } catch {
      setError('Network error sending inquiry. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setSubmittedMessage(null);
          setTurnstileToken('');
          if (defaultNotes && !notes.trim()) {
            setNotes(defaultNotes);
          }
          setOpen(true);
          track('consignment_open', {
            tracker: trackerSlug,
            serial: serialNumber ?? 0,
          });
        }}
        className={
          buttonClassName ||
          'inline-flex items-center justify-center min-h-[38px] text-xs font-semibold px-3.5 py-2 rounded border border-chocobo-gold/40 bg-chocobo-recessed text-chocobo-light hover:border-chocobo-gold hover:text-chocobo-gold transition-colors'
        }
      >
        {buttonLabel}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleClose();
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="consignment-modal-title"
            className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-chocobo-surface border border-chocobo-gold/40 rounded-t-2xl sm:rounded-xl shadow-2xl"
          >
            <div className="sticky top-0 z-10 flex items-start justify-between gap-3 bg-chocobo-surface/95 backdrop-blur-sm border-b border-chocobo-gold/20 px-5 sm:px-6 pt-4 sm:pt-5 pb-3">
              <div>
                <p className="text-[11px] uppercase tracking-wider font-semibold text-chocobo-gold">
                  {inquiryType === 'sponsor_inquiry' || trackerSlug === 'partners'
                    ? 'Direct Brand & LGS Partnerships'
                    : 'Private Owner Concierge · Optional'}
                </p>
                <h2
                  id="consignment-modal-title"
                  className="font-display text-lg sm:text-xl font-bold text-chocobo-light mt-0.5 tabular-nums"
                >
                  {trackerName}
                  {paddedInitial ? ` #${paddedInitial}` : ''}
                </h2>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close concierge dialog"
                className="min-w-[40px] min-h-[40px] rounded border border-chocobo-gold/30 text-chocobo-muted hover:text-chocobo-light hover:border-chocobo-gold text-base font-bold"
              >
                &times;
              </button>
            </div>

            <div className="px-5 sm:px-6 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-4">
              {submittedMessage ? (
                <div className="space-y-4 py-2">
                  <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/35 p-4 space-y-1.5">
                    <p className="text-sm font-semibold text-emerald-300">Private Inquiry Logged</p>
                    <p className="text-xs text-chocobo-light/90 leading-relaxed">
                      {submittedMessage}
                    </p>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleClose}
                      className="min-h-[40px] px-4 py-2 rounded bg-chocobo-gold text-chocobo-dark text-xs font-bold"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-3.5 text-left">
                  <p className="text-xs text-chocobo-muted leading-relaxed">
                    {inquiryType === 'sponsor_inquiry' || trackerSlug === 'partners'
                      ? 'Reach high-intent MTG sealed box buyers, LGS owners, and serialized grail collectors with clearly labeled, non-intrusive sponsor placements. Zero editorial influence over market prices or verified census data.'
                      : 'Request 2–3 confidential auction, sealed-case buyout, grading-concierge, or private cash-offer introductions (e.g., Goldin, Heritage, Fanatics Collect, or vetted sealed buyers). Zero obligation and zero public disclosure of your contact details.'}
                  </p>

                  {/* Honeypot anti-bot field */}
                  <div className="hidden" aria-hidden="true">
                    <label htmlFor="concierge-website">Website</label>
                    <input
                      id="concierge-website"
                      type="text"
                      tabIndex={-1}
                      autoComplete="off"
                      value={website}
                      onChange={(e) => setWebsite(e.target.value)}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="concierge-type"
                        className="block text-[11px] uppercase tracking-wider font-semibold text-chocobo-gold mb-1"
                      >
                        Goal
                      </label>
                      <select
                        id="concierge-type"
                        value={inquiryType}
                        onChange={(e) => setInquiryType(e.target.value as ConsignmentInquiryType)}
                        className="w-full h-10 rounded bg-chocobo-recessed border border-chocobo-gold/35 text-chocobo-light text-base sm:text-sm px-2.5"
                      >
                        <option value="sell_consign">Sell / Compare Buyout &amp; Consignment Quotes</option>
                        <option value="grading_concierge">Grading Prep / Vault Guidance</option>
                        <option value="insurance_dossier">Provenance &amp; Comps Dossier</option>
                        <option value="sponsor_inquiry">Sponsorship / Brand Partnership</option>
                      </select>
                    </div>

                    {inquiryType !== 'sponsor_inquiry' && trackerSlug !== 'partners' && trackerSlug !== 'boxes' ? (
                      <div>
                        <label
                          htmlFor="concierge-serial"
                          className="block text-[11px] uppercase tracking-wider font-semibold text-chocobo-gold mb-1"
                        >
                          Serial # (Opt.)
                        </label>
                        <input
                          id="concierge-serial"
                          type="text"
                          inputMode="numeric"
                          value={serialInput}
                          onChange={(e) => setSerialInput(e.target.value)}
                          placeholder={padWidth >= 3 ? 'e.g., 067' : 'e.g., 47'}
                          className="w-full h-10 rounded bg-chocobo-recessed border border-chocobo-gold/35 text-chocobo-light text-base sm:text-sm px-3"
                        />
                      </div>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="concierge-condition"
                        className="block text-[11px] uppercase tracking-wider font-semibold text-chocobo-gold mb-1"
                      >
                        {inquiryType === 'sponsor_inquiry' || trackerSlug === 'partners'
                          ? 'Target Placement / Format'
                          : 'Condition / Seal / Grade'}
                      </label>
                      <input
                        id="concierge-condition"
                        type="text"
                        list="concierge-condition-presets"
                        required
                        value={cardCondition}
                        onChange={(e) => setCardCondition(e.target.value)}
                        className="w-full h-10 rounded bg-chocobo-recessed border border-chocobo-gold/35 text-chocobo-light text-base sm:text-sm px-3"
                      />
                      <datalist id="concierge-condition-presets">
                        {(inquiryType === 'sponsor_inquiry' || trackerSlug === 'partners'
                          ? SPONSOR_PLACEMENT_PRESETS
                          : CONDITION_PRESETS
                        ).map((preset) => (
                          <option key={preset} value={preset} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <label
                        htmlFor="concierge-value"
                        className="block text-[11px] uppercase tracking-wider font-semibold text-chocobo-gold mb-1"
                      >
                        {inquiryType === 'sponsor_inquiry' || trackerSlug === 'partners'
                          ? 'Monthly Budget / Model'
                          : 'Target Value Range'}
                      </label>
                      <select
                        id="concierge-value"
                        value={estimatedValueBand}
                        onChange={(e) => setEstimatedValueBand(e.target.value)}
                        className="w-full h-10 rounded bg-chocobo-recessed border border-chocobo-gold/35 text-chocobo-light text-base sm:text-sm px-2.5"
                      >
                        {(inquiryType === 'sponsor_inquiry' || trackerSlug === 'partners'
                          ? SPONSOR_BUDGET_BANDS
                          : VALUE_BANDS
                        ).map((band) => (
                          <option key={band} value={band}>
                            {band}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="concierge-email"
                        className="block text-[11px] uppercase tracking-wider font-semibold text-chocobo-gold mb-1"
                      >
                        Private Email *
                      </label>
                      <input
                        id="concierge-email"
                        type="email"
                        required
                        value={contactEmail}
                        onChange={(e) => setContactEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full h-10 rounded bg-chocobo-recessed border border-chocobo-gold/35 text-chocobo-light text-base sm:text-sm px-3"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="concierge-handle"
                        className="block text-[11px] uppercase tracking-wider font-semibold text-chocobo-gold mb-1"
                      >
                        Discord / X / Reddit (Optional)
                      </label>
                      <input
                        id="concierge-handle"
                        type="text"
                        value={contactHandle}
                        onChange={(e) => setContactHandle(e.target.value)}
                        placeholder="@handle"
                        className="w-full h-10 rounded bg-chocobo-recessed border border-chocobo-gold/35 text-chocobo-light text-base sm:text-sm px-3"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="concierge-notes"
                      className="block text-[11px] uppercase tracking-wider font-semibold text-chocobo-gold mb-1"
                    >
                      Notes / Timeline (Optional)
                    </label>
                    <textarea
                      id="concierge-notes"
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="e.g., Prefer 0% seller-fee auction terms, looking to grade before selling, or need a quick cash offer."
                      className="w-full rounded bg-chocobo-recessed border border-chocobo-gold/35 text-chocobo-light text-base sm:text-sm p-2.5"
                    />
                  </div>

                  {requiresTurnstile && (
                    <div className="pt-0.5">
                      <TurnstileWidget
                        siteKey={resolvedSiteKey}
                        resetSignal={turnstileResetSignal}
                        onToken={(token) => {
                          setTurnstileToken(token);
                          if (token) setError(null);
                        }}
                      />
                    </div>
                  )}

                  <p className="text-[11px] text-chocobo-muted leading-snug bg-chocobo-recessed/70 border border-chocobo-gold/20 rounded px-3 py-2">
                    <strong className="text-chocobo-light">Privacy &amp; Disclosure:</strong> Your
                    email is never shown on the public ledger or sold to ad networks. Serialized
                    Tracker may earn a standard partner referral fee only if you choose to consign or
                    close a deal with an introduced partner, at no added cost to you.
                  </p>

                  {error && (
                    <p role="alert" className="text-xs text-red-400 font-medium">
                      {error}
                    </p>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleClose}
                      className="min-h-[40px] px-3.5 py-2 rounded border border-chocobo-gold/30 text-xs text-chocobo-muted hover:text-chocobo-light"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting || (requiresTurnstile && !turnstileToken)}
                      className="min-h-[40px] px-4 py-2 rounded bg-chocobo-gold hover:bg-chocobo-gold-bright disabled:opacity-60 text-chocobo-dark text-xs font-bold transition-colors"
                    >
                      {submitting ? 'Sending...' : 'Request Confidential Options'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
