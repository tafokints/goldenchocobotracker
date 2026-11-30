'use client';

import React, { useRef, useState } from 'react';
import type { ConsignmentInquiryType } from '@/db/schema';
import { useDialogAccessibility } from '@/lib/useDialogAccessibility';

export interface ConsignmentQuoteButtonProps {
  trackerSlug: string;
  trackerName: string;
  seriesSlug?: string;
  serialNumber?: number | null;
  defaultCondition?: string;
  defaultInquiryType?: ConsignmentInquiryType;
  buttonLabel?: string;
  buttonClassName?: string;
  turnstileSiteKey?: string;
}

const VALUE_BANDS = [
  'Under $5,000',
  '$5,000 – $15,000',
  '$15,000 – $50,000',
  '$50,000+',
  'Unsure / Need Comp Check',
];

const CONDITION_PRESETS = [
  'Ungraded / Raw (Pack Fresh)',
  'Ungraded / Raw',
  'PSA 10 Gem Mint',
  'BGS 9.5 / 10 Pristine / Black Label',
  'CGC 9.5 / 10 Pristine',
  'Other Graded Slab',
];

export default function ConsignmentQuoteButton({
  trackerSlug,
  trackerName,
  seriesSlug,
  serialNumber,
  defaultCondition = 'Ungraded / Raw',
  defaultInquiryType = 'sell_consign',
  buttonLabel = 'Get Confidential Quotes →',
  buttonClassName,
}: ConsignmentQuoteButtonProps) {
  const [open, setOpen] = useState(false);
  const [inquiryType, setInquiryType] = useState<ConsignmentInquiryType>(defaultInquiryType);
  const [serialInput, setSerialInput] = useState(serialNumber ? String(serialNumber) : '');
  const [cardCondition, setCardCondition] = useState(defaultCondition);
  const [estimatedValueBand, setEstimatedValueBand] = useState('$15,000 – $50,000');
  const [contactEmail, setContactEmail] = useState('');
  const [contactHandle, setContactHandle] = useState('');
  const [notes, setNotes] = useState('');
  const [website, setWebsite] = useState(''); // honeypot
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);

  useDialogAccessibility({
    isOpen: open,
    containerRef: dialogRef,
    onClose: () => setOpen(false),
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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
          website,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not submit inquiry. Please verify your email and try again.');
        return;
      }
      setSubmittedMessage(
        data.message ||
          'Request received. We will follow up privately by email with competing options.'
      );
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
          setOpen(true);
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
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="consignment-modal-title"
            className="w-full max-w-lg max-h-[92vh] overflow-y-auto bg-chocobo-surface border border-chocobo-gold/40 rounded-t-2xl sm:rounded-xl p-5 sm:p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-chocobo-gold/20 pb-3">
              <div>
                <p className="text-[11px] uppercase tracking-wider font-semibold text-chocobo-gold">
                  Private Owner Concierge · Optional
                </p>
                <h2
                  id="consignment-modal-title"
                  className="font-display text-lg sm:text-xl font-bold text-chocobo-light mt-0.5"
                >
                  {trackerName}
                  {serialNumber ? ` #${serialNumber}` : ''}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close concierge dialog"
                className="min-w-[36px] min-h-[36px] rounded border border-chocobo-gold/30 text-chocobo-muted hover:text-chocobo-light hover:border-chocobo-gold text-sm font-bold"
              >
                &times;
              </button>
            </div>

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
                    onClick={() => {
                      setSubmittedMessage(null);
                      setOpen(false);
                    }}
                    className="min-h-[38px] px-4 py-2 rounded bg-chocobo-gold text-chocobo-dark text-xs font-bold"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3.5 text-left">
                <p className="text-xs text-chocobo-muted leading-relaxed">
                  Request 2&ndash;3 confidential auction, grading-concierge, or private cash-offer
                  introductions (e.g., Goldin, Heritage, Fanatics Collect, or vetted specialists).
                  Zero obligation and zero public disclosure of your contact details.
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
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
                      <option value="sell_consign">Sell / Compare Consignment Quotes</option>
                      <option value="grading_concierge">Grading Prep / Vault Guidance</option>
                      <option value="insurance_dossier">Provenance &amp; Comps Dossier</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="concierge-serial"
                      className="block text-[11px] uppercase tracking-wider font-semibold text-chocobo-gold mb-1"
                    >
                      Serial # (Optional)
                    </label>
                    <input
                      id="concierge-serial"
                      type="text"
                      inputMode="numeric"
                      value={serialInput}
                      onChange={(e) => setSerialInput(e.target.value)}
                      placeholder="e.g., 067"
                      className="w-full h-10 rounded bg-chocobo-recessed border border-chocobo-gold/35 text-chocobo-light text-base sm:text-sm px-3"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="concierge-condition"
                      className="block text-[11px] uppercase tracking-wider font-semibold text-chocobo-gold mb-1"
                    >
                      Current Condition / Grade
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
                      {CONDITION_PRESETS.map((preset) => (
                        <option key={preset} value={preset} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label
                      htmlFor="concierge-value"
                      className="block text-[11px] uppercase tracking-wider font-semibold text-chocobo-gold mb-1"
                    >
                      Target Value Range
                    </label>
                    <select
                      id="concierge-value"
                      value={estimatedValueBand}
                      onChange={(e) => setEstimatedValueBand(e.target.value)}
                      className="w-full h-10 rounded bg-chocobo-recessed border border-chocobo-gold/35 text-chocobo-light text-base sm:text-sm px-2.5"
                    >
                      {VALUE_BANDS.map((band) => (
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
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g., Prefer 0% seller-fee auction terms, looking to grade before selling, or need quick cash sale."
                    className="w-full rounded bg-chocobo-recessed border border-chocobo-gold/35 text-chocobo-light text-base sm:text-sm p-2.5"
                  />
                </div>

                <p className="text-[11px] text-chocobo-muted leading-snug bg-chocobo-recessed/70 border border-chocobo-gold/20 rounded px-3 py-2">
                  <strong className="text-chocobo-light">Privacy &amp; Disclosure:</strong> Your
                  email is never shown on the public ledger or sold to ad networks. Serialized
                  Ledger may earn a standard partner referral fee only if you choose to consign or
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
                    onClick={() => setOpen(false)}
                    className="min-h-[38px] px-3.5 py-2 rounded border border-chocobo-gold/30 text-xs text-chocobo-muted hover:text-chocobo-light"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="min-h-[38px] px-4 py-2 rounded bg-chocobo-gold hover:bg-chocobo-gold-bright disabled:opacity-60 text-chocobo-dark text-xs font-bold transition-colors"
                  >
                    {submitting ? 'Sending...' : 'Request Confidential Options'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
