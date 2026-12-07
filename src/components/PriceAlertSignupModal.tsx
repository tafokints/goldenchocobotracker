'use client';

import React, { useCallback, useRef, useState } from 'react';
import { track } from '@vercel/analytics';
import { formatCentsUsd, parsePriceToCents } from '@/lib/sealed-pricing';
import { useDialogAccessibility } from '@/lib/useDialogAccessibility';
import TurnstileWidget from './TurnstileWidget';

export interface BatchAlertTargetItem {
  slug: string;
  name: string;
  targetPriceCents: number;
}

export interface PriceAlertButtonProps {
  mode: 'sku_target' | 'deals_digest' | 'batch_targets';
  productSlug?: string;
  productName?: string;
  currentPriceCents?: number | null;
  defaultTargetCents?: number | null;
  batchItems?: BatchAlertTargetItem[];
  placement: string;
  buttonLabel?: string;
  buttonClassName?: string;
}

export default function PriceAlertSignupButton({
  mode,
  productSlug,
  productName,
  currentPriceCents,
  defaultTargetCents,
  batchItems = [],
  placement,
  buttonLabel = 'Set Price Alert',
  buttonClassName,
}: PriceAlertButtonProps) {
  const suggestedCents =
    defaultTargetCents ??
    (currentPriceCents && currentPriceCents > 0
      ? Math.max(100, Math.round((currentPriceCents * 0.95) / 100) * 100)
      : null);

  const resolvedSiteKey = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '').trim();
  const requiresTurnstile = resolvedSiteKey.length > 0;

  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<'email' | 'discord_webhook'>('email');
  const [destination, setDestination] = useState('');
  const [targetDollars, setTargetDollars] = useState(
    suggestedCents ? String(Math.round(suggestedCents / 100)) : ''
  );
  const [website, setWebsite] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);

  const handleClose = useCallback(() => {
    setOpen(false);
    setError(null);
    setSuccessMessage(null);
    setTurnstileToken('');
    setTurnstileResetSignal((n) => n + 1);
  }, []);

  useDialogAccessibility({
    isOpen: open,
    containerRef: dialogRef,
    onClose: handleClose,
  });

  const effectiveRuleType: 'sku_target' | 'deals_digest' =
    mode === 'deals_digest' || (mode === 'batch_targets' && batchItems.length === 0)
      ? 'deals_digest'
      : 'sku_target';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (requiresTurnstile && !turnstileToken) {
      setError('Please complete the verification check first.');
      return;
    }

    let parsedTargetCents: number | undefined;
    if (mode === 'sku_target') {
      const c = parsePriceToCents(targetDollars);
      if (!c || c < 100) {
        setError('Enter a valid USD target price (e.g. 420).');
        return;
      }
      parsedTargetCents = c;
    }

    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch('/api/price-alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel,
          destination: destination.trim(),
          ruleType: effectiveRuleType,
          productSlug: mode === 'sku_target' ? productSlug : undefined,
          targetPriceCents: parsedTargetCents,
          items:
            mode === 'batch_targets' && batchItems.length > 0
              ? batchItems.map((i) => ({
                  slug: i.slug,
                  targetPriceCents: i.targetPriceCents,
                }))
              : undefined,
          turnstileToken: turnstileToken || undefined,
          website,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };

      if (!res.ok) {
        setError(data.error || 'Could not save alert subscription. Please try again.');
        return;
      }

      setSuccessMessage(
        data.message || 'Price alert activated! Checked twice daily at 10:00 & 22:00 UTC.'
      );
      try {
        track('price_alert_subscribe', {
          placement,
          channel,
          mode: effectiveRuleType,
        });
      } catch {
        // Ignore analytics errors
      }
      setTurnstileToken('');
      setTurnstileResetSignal((n) => n + 1);
    } catch {
      setError('Network error saving price alert. Please try again.');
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
          setSuccessMessage(null);
          if (mode === 'sku_target' && !targetDollars && suggestedCents) {
            setTargetDollars(String(Math.round(suggestedCents / 100)));
          }
          setOpen(true);
          try {
            track('price_alert_open', { placement, mode });
          } catch {
            // Ignore analytics errors
          }
        }}
        className={
          buttonClassName ||
          'inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors cursor-pointer'
        }
      >
        <span>{buttonLabel}</span>
      </button>

      {open ? (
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
            aria-labelledby="price-alert-modal-title"
            className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-white/[0.14] bg-[#0E1015] text-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] px-5 pt-4 pb-3">
              <div>
                <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-chocobo-gold">
                  Zero-Login USD Deal &amp; Floor Alerts
                </div>
                <h2 id="price-alert-modal-title" className="mt-0.5 text-lg font-bold text-white">
                  {mode === 'sku_target'
                    ? `Price Alert · ${productName ?? 'Sealed Box'}`
                    : effectiveRuleType === 'deals_digest'
                      ? 'Below-MSRP & Arbitrage Deal Alerts'
                      : `Sync ${batchItems.length} My Boxes Target ${batchItems.length === 1 ? 'Alert' : 'Alerts'}`}
                </h2>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close price alert dialog"
                className="min-h-[38px] min-w-[38px] rounded-lg border border-white/15 text-chocobo-muted hover:text-white text-base font-bold cursor-pointer"
              >
                &times;
              </button>
            </div>

            <div className="px-5 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4">
              {successMessage ? (
                <div className="space-y-4 py-1">
                  <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-4 text-xs sm:text-sm text-emerald-100 leading-relaxed">
                    {successMessage}
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleClose}
                      className="min-h-[38px] rounded-full neon-pill-ember px-4 py-1.5 text-xs font-semibold cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-3.5 text-left">
                  <p className="text-xs text-chocobo-muted leading-relaxed">
                    {mode === 'sku_target'
                      ? `Evaluated automatically at 10:00 & 22:00 UTC against live TCGplayer Low asks and verified eBay Sold comps${currentPriceCents ? ` (current floor ${formatCentsUsd(currentPriceCents)})` : ''}.`
                      : effectiveRuleType === 'deals_digest'
                        ? 'Get notified automatically when released English Collector or Booster Boxes drop >=8% below MSRP or open >=10% cross-venue spreads.'
                        : `Sync your ${batchItems.length} local target buy ${batchItems.length === 1 ? 'threshold' : 'thresholds'} so you get notified even when your browser is closed.`}
                  </p>

                  {/* Honeypot */}
                  <div className="hidden" aria-hidden="true">
                    <label htmlFor="alert-hp-website">Website</label>
                    <input
                      id="alert-hp-website"
                      type="text"
                      tabIndex={-1}
                      autoComplete="off"
                      value={website}
                      onChange={(e) => setWebsite(e.target.value)}
                    />
                  </div>

                  {/* Channel Tabs */}
                  <div className="neon-recessed grid grid-cols-2 gap-1 rounded-full p-1 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setChannel('email');
                        setError(null);
                      }}
                      className={`min-h-[34px] rounded-full font-semibold transition-all cursor-pointer ${
                        channel === 'email'
                          ? 'neon-pill-ember'
                          : 'text-chocobo-muted hover:text-white'
                      }`}
                    >
                      Email Alert
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setChannel('discord_webhook');
                        setError(null);
                      }}
                      className={`min-h-[34px] rounded-full font-semibold transition-all cursor-pointer ${
                        channel === 'discord_webhook'
                          ? 'neon-pill-cobalt'
                          : 'text-chocobo-muted hover:text-white'
                      }`}
                    >
                      Discord Webhook
                    </button>
                  </div>

                  {mode === 'sku_target' ? (
                    <div>
                      <label
                        htmlFor="alert-target-usd"
                        className="block font-mono text-[11px] uppercase tracking-wider text-chocobo-muted mb-1"
                      >
                        Alert When Live Floor &lt;= USD ($)
                      </label>
                      <input
                        id="alert-target-usd"
                        type="text"
                        inputMode="decimal"
                        required
                        value={targetDollars}
                        onChange={(e) => setTargetDollars(e.target.value)}
                        placeholder="e.g. 440"
                        className="neon-recessed w-full rounded-xl px-3.5 py-2.5 text-base sm:text-sm text-white tabular-nums focus:border-chocobo-gold focus:outline-none"
                      />
                    </div>
                  ) : mode === 'batch_targets' && batchItems.length > 0 ? (
                    <div className="neon-recessed max-h-32 overflow-y-auto rounded-xl p-2.5 space-y-1 text-xs">
                      {batchItems.map((item) => (
                        <div
                          key={item.slug}
                          className="flex items-center justify-between gap-2 text-white/90 tabular-nums"
                        >
                          <span className="truncate">{item.name}</span>
                          <span className="shrink-0 font-mono text-emerald-300">
                            &lt;= {formatCentsUsd(item.targetPriceCents)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <div>
                    <label
                      htmlFor="alert-destination"
                      className="block font-mono text-[11px] uppercase tracking-wider text-chocobo-muted mb-1"
                    >
                      {channel === 'email'
                        ? 'Your Email Address'
                        : 'Discord Channel Webhook URL'}
                    </label>
                    <input
                      id="alert-destination"
                      type={channel === 'email' ? 'email' : 'url'}
                      required
                      value={destination}
                      onChange={(e) => setDestination(e.target.value)}
                      placeholder={
                        channel === 'email'
                          ? 'collector@example.com'
                          : 'https://discord.com/api/webhooks/...'
                      }
                      className="neon-recessed w-full rounded-xl px-3.5 py-2.5 text-base sm:text-sm text-white placeholder:text-chocobo-muted/55 focus:border-chocobo-gold focus:outline-none"
                    />
                    {channel === 'discord_webhook' ? (
                      <p className="mt-1 text-[11px] text-chocobo-muted">
                        In Discord: Channel Settings → Integrations → Webhooks → New Webhook → Copy
                        Webhook URL. Sends an instant test ping on save.
                      </p>
                    ) : null}
                  </div>

                  {requiresTurnstile ? (
                    <TurnstileWidget
                      siteKey={resolvedSiteKey}
                      onToken={(token) => setTurnstileToken(token)}
                      resetSignal={turnstileResetSignal}
                    />
                  ) : null}

                  {error ? (
                    <div className="rounded-lg border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                      {error}
                    </div>
                  ) : null}

                  <div className="flex items-center justify-between gap-3 pt-1">
                    <span className="text-[11px] text-chocobo-muted">
                      Zero spam · 1-click unsubscribe
                    </span>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex min-h-[40px] items-center justify-center rounded-full neon-pill-ember px-5 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      {submitting ? 'Saving…' : 'Activate Alert →'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
