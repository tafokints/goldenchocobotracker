'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  DiscoveryKind,
  GradingSubgrades,
  SubmissionPayload,
  SubmissionStatus,
  SubmissionType,
  VerificationTier,
} from '@/db/schema';
import { isSafeHttpUrl } from '@/lib/affiliate';
import { COMMON_GRADE_LABELS, formatGradingDisplay, formatSubgrades } from '@/lib/grading';
import { getGradingCertUrl } from '@/lib/grading-certs';
import {
  buildModerationOverridesPayload,
  createModerationDraftFromPayload,
  type ModerationOverrideDraft,
} from '@/lib/submission-validation';
import {
  DISCOVERY_KIND_LABELS,
  PULL_CHANNEL_LABELS,
  VERIFICATION_TIER_LABELS,
  type PullChannel,
} from '@/lib/types';

const QUEUE_INPUT_CLASS =
  'w-full bg-chocobo-recessed text-chocobo-light placeholder:text-chocobo-muted/65 border border-chocobo-gold/30 focus:outline-none focus:border-chocobo-gold rounded px-2.5 py-1.5';

interface CurrentItemSnapshot {
  status: string;
  foundBy: string | null;
  dateFound: string | null;
  discoveryKind?: DiscoveryKind | null;
  pullChannel?: PullChannel | null;
  region?: string | null;
  sourceUrl: string | null;
  marketplaceUrl: string | null;
  imageUrl: string | null;
  latestPriceCents: number | null;
  latestPriceDate: string | null;
  gradingService: string | null;
  grade: number | null;
  gradeLabel: string | null;
  certNumber: string | null;
  dateGraded: string | null;
  subgrades?: GradingSubgrades | null;
  notes?: string | null;
}

interface EnrichedSubmission {
  id: string;
  trackerName: string;
  trackerSlug: string;
  seriesName: string;
  seriesMax: number;
  serialNumber: number;
  submissionType: SubmissionType;
  payloadJson: SubmissionPayload;
  proofUrl: string | null;
  proofImageKey: string | null;
  previewImageUrl: string | null;
  submitterHandle: string | null;
  status: SubmissionStatus;
  reviewedBy: string | null;
  reviewNote: string | null;
  createdAt: string;
  currentItem: CurrentItemSnapshot | null;
}

export type EditOverrideDraft = ModerationOverrideDraft;

const TYPE_BADGES: Record<SubmissionType, string> = {
  new_find: 'New Discovery',
  price_sale: 'Sale / Price',
  grading_update: 'Grading',
  photo_upload: 'Photo Upload',
  correction: 'Correction',
};

function createDraftFromSubmission(
  item: Pick<EnrichedSubmission, 'payloadJson' | 'proofImageKey' | 'previewImageUrl'>
): EditOverrideDraft {
  // Leave verificationTier as '' (Auto) unless explicitly present on the payload so clearing a bad
  // cert in Edit never accidentally stamps 'slab_cert_verified'; the server computes the final default.
  return createModerationDraftFromPayload(item.payloadJson);
}

function buildOverridesPayload(
  draft: EditOverrideDraft,
  original: SubmissionPayload = {}
): Record<string, unknown> {
  return buildModerationOverridesPayload(draft, original);
}

function CertBadge({
  service,
  certNumber,
}: {
  service?: string | null;
  certNumber?: string | null;
}) {
  if (!certNumber) return null;
  const verifyUrl = getGradingCertUrl(service, certNumber);
  if (!verifyUrl) {
    return <span> &middot; Cert #{certNumber}</span>;
  }
  return (
    <>
      {' '}
      &middot;{' '}
      <a
        href={verifyUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="text-chocobo-gold hover:text-chocobo-gold-bright underline font-medium"
        title={`Verify ${service || ''} Cert #${certNumber} on official registry`}
      >
        Cert #{certNumber} &#8599;
      </a>
    </>
  );
}

export default function ModerationQueue() {
  const [filter, setFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [trackerFilter, setTrackerFilter] = useState<string>('all');
  const [items, setItems] = useState<EnrichedSubmission[]>([]);
  const [dbConfigured, setDbConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftsById, setDraftsById] = useState<Record<string, EditOverrideDraft>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadQueue = useCallback(async (statusFilter: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/submissions?status=${statusFilter}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        setErrorMsg(`Failed to load moderation queue (${res.status})`);
        return;
      }
      const data = await res.json();
      setDbConfigured(Boolean(data.databaseConfigured));
      setItems(data.submissions || []);
    } catch {
      setErrorMsg('Network error loading submissions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadQueue(filter);
  }, [filter, loadQueue]);

  const trackerOptions = useMemo(() => {
    const map = new Map<string, { slug: string; name: string; count: number }>();
    for (const item of items) {
      const existing = map.get(item.trackerSlug);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(item.trackerSlug, { slug: item.trackerSlug, name: item.trackerName, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [items]);

  // Reset tracker filter if the selected tracker has 0 items after refresh/tab switch
  useEffect(() => {
    if (trackerFilter !== 'all' && !trackerOptions.some((t) => t.slug === trackerFilter)) {
      setTrackerFilter('all');
    }
  }, [trackerFilter, trackerOptions]);

  const visibleItems = useMemo(
    () =>
      trackerFilter === 'all'
        ? items
        : items.filter((item) => item.trackerSlug === trackerFilter),
    [items, trackerFilter]
  );

  const toggleEdit = (item: EnrichedSubmission) => {
    if (editingId === item.id) {
      setEditingId(null);
      setDraftsById((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      return;
    }
    setDraftsById((prev) => ({
      ...prev,
      [item.id]: prev[item.id] ?? createDraftFromSubmission(item),
    }));
    setEditingId(item.id);
  };

  const updateDraftField = <K extends keyof EditOverrideDraft>(
    id: string,
    field: K,
    value: EditOverrideDraft[K]
  ) => {
    setDraftsById((prev) => {
      const current = prev[id];
      if (!current) return prev;
      return {
        ...prev,
        [id]: { ...current, [field]: value },
      };
    });
  };

  const handleDecision = async (item: EnrichedSubmission, decision: 'approve' | 'reject') => {
    const id = item.id;
    setBusyId(id);
    setErrorMsg(null);
    try {
      const draft = draftsById[id];
      const res = await fetch(`/api/admin/submissions/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          reviewNote: notesById[id] || undefined,
          overrides:
            decision === 'approve' && draft
              ? buildOverridesPayload(draft, item.payloadJson)
              : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || `Action failed (${res.status})`);
        return;
      }
      if (editingId === id) setEditingId(null);
      await loadQueue(filter);
    } catch {
      setErrorMsg('Network error processing review action.');
    } finally {
      setBusyId(null);
    }
  };

  if (!dbConfigured) {
    return (
      <div className="w-full max-w-4xl bg-chocobo-dark border border-chocobo-gold rounded-lg p-6 text-center space-y-2">
        <h2 className="text-xl font-bold text-chocobo-gold">Neon Postgres Not Configured Yet</h2>
        <p className="text-sm text-chocobo-light/85">
          Add <code>DATABASE_URL</code> in Vercel and run <code>npm run db:push</code> +{' '}
          <code>npm run db:migrate-redis</code> to enable the community moderation queue.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(['pending', 'approved', 'rejected', 'all'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 rounded text-xs font-bold uppercase tracking-wide transition-colors ${
                filter === tab
                  ? 'bg-chocobo-gold text-chocobo-dark'
                  : 'border border-chocobo-gold/50 text-chocobo-light hover:border-chocobo-gold'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-chocobo-muted">
            <span className="font-semibold uppercase tracking-wide">Tracker:</span>
            <select
              aria-label="Filter submissions by tracker"
              value={trackerFilter}
              onChange={(e) => setTrackerFilter(e.target.value)}
              className="bg-chocobo-recessed text-chocobo-light border border-chocobo-gold/40 focus:outline-none focus:border-chocobo-gold rounded px-2.5 py-1.5 text-xs"
            >
              <option value="all">All Trackers ({items.length})</option>
              {trackerOptions.map((t) => (
                <option key={t.slug} value={t.slug}>
                  {t.name} ({t.count})
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => loadQueue(filter)}
            className="text-xs text-chocobo-gold hover:underline"
          >
            Refresh Queue
          </button>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="p-3 rounded bg-red-950/60 border border-red-500 text-red-200 text-sm">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="text-center py-10 text-chocobo-gold">Loading submissions...</div>
      ) : visibleItems.length === 0 ? (
        <div className="text-center py-12 bg-chocobo-dark border border-chocobo-gold/40 rounded-lg text-chocobo-light/80">
          No {filter === 'all' ? '' : filter} submissions
          {trackerFilter !== 'all' ? ' for this tracker' : ''} right now.
        </div>
      ) : (
        <div className="space-y-6">
          {visibleItems.map((item) => {
            const padded = item.serialNumber
              .toString()
              .padStart(Math.max(2, item.seriesMax.toString().length), '0');
            const p = item.payloadJson;
            const cur = item.currentItem;
            const isEditing = editingId === item.id;
            const draft = draftsById[item.id];
            const proposedSubgrades = formatSubgrades(p.subgrades);
            const currentSubgrades = formatSubgrades(cur?.subgrades);

            return (
              <article
                key={item.id}
                className="bg-chocobo-surface border border-chocobo-gold/30 rounded-lg p-5 space-y-4"
              >
                <div className="flex flex-wrap justify-between items-start gap-2 border-b border-chocobo-gold/30 pb-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="bg-chocobo-gold text-chocobo-dark text-xs font-bold px-2 py-0.5 rounded">
                        {TYPE_BADGES[item.submissionType]}
                      </span>
                      <h2 className="text-lg font-bold text-chocobo-gold">
                        {item.seriesName} #{padded}/{item.seriesMax}
                      </h2>
                      <span className="text-xs text-chocobo-light/70">({item.trackerName})</span>
                    </div>
                    <p className="text-xs text-chocobo-light/70 mt-1">
                      Submitted {new Date(item.createdAt).toLocaleString()}
                      {item.submitterHandle ? ` by ${item.submitterHandle}` : ' (anonymous)'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {item.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => toggleEdit(item)}
                        className="text-xs border border-chocobo-gold/70 text-chocobo-gold hover:bg-chocobo-gold/15 px-2.5 py-1 rounded font-semibold"
                      >
                        {isEditing ? 'Close Editor' : 'Edit Before Approving'}
                      </button>
                    )}
                    <span
                      className={`text-xs font-bold uppercase px-2 py-0.5 rounded ${
                        item.status === 'pending'
                          ? 'bg-yellow-800/60 text-yellow-200'
                          : item.status === 'approved'
                            ? 'bg-green-800/60 text-green-200'
                            : 'bg-red-800/60 text-red-200'
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>
                </div>

                {/* Side-by-side Diff */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                  <div className="bg-black/30 border border-chocobo-gold/25 rounded p-4 space-y-1">
                    <h3 className="text-xs uppercase tracking-wider font-bold text-chocobo-light/70 mb-2">
                      Current Live Record
                    </h3>
                    {cur ? (
                      <>
                        <p>Status: {cur.status}</p>
                        {cur.discoveryKind && (
                          <p>
                            Discovery Kind:{' '}
                            {DISCOVERY_KIND_LABELS[cur.discoveryKind] || cur.discoveryKind}
                          </p>
                        )}
                        <p>Found By: {cur.foundBy || '—'}</p>
                        <p>Date Found: {cur.dateFound || '—'}</p>
                        {cur.pullChannel && (
                          <p>
                            Pull Channel:{' '}
                            {PULL_CHANNEL_LABELS[cur.pullChannel] || cur.pullChannel}
                          </p>
                        )}
                        {cur.region && <p>Region: {cur.region}</p>}
                        <p>
                          Latest Price:{' '}
                          {cur.latestPriceCents !== null
                            ? `$${Math.round(cur.latestPriceCents / 100).toLocaleString()} (${cur.latestPriceDate || 'n/a'})`
                            : '—'}
                        </p>
                        <p>
                          Grading:{' '}
                          {cur.gradingService && cur.grade !== null ? (
                            <>
                              {formatGradingDisplay({
                                service: cur.gradingService,
                                grade: cur.grade,
                                gradeLabel: cur.gradeLabel,
                              })}
                              <CertBadge
                                service={cur.gradingService}
                                certNumber={cur.certNumber}
                              />
                            </>
                          ) : cur.gradingService ? (
                            <>
                              {cur.gradingService}
                              <CertBadge
                                service={cur.gradingService}
                                certNumber={cur.certNumber}
                              />
                            </>
                          ) : (
                            '—'
                          )}
                        </p>
                        {currentSubgrades && <p>Subgrades: {currentSubgrades}</p>}
                      </>
                    ) : (
                      <p className="text-chocobo-light/60">Not yet recorded (Unfound)</p>
                    )}
                  </div>

                  <div className="bg-chocobo-gold/10 border border-chocobo-gold/60 rounded p-4 space-y-1">
                    <h3 className="text-xs uppercase tracking-wider font-bold text-chocobo-gold mb-2">
                      Proposed Update
                    </h3>
                    {p.discoveryKind && (
                      <p>
                        Discovery Kind:{' '}
                        <strong>
                          {DISCOVERY_KIND_LABELS[p.discoveryKind] || p.discoveryKind}
                        </strong>
                      </p>
                    )}
                    {p.foundBy && (
                      <p>
                        Found By: <strong>{p.foundBy}</strong>
                      </p>
                    )}
                    {p.dateFound && (
                      <p>
                        Date Found: <strong>{p.dateFound}</strong>
                      </p>
                    )}
                    {p.pullChannel && (
                      <p>
                        Pull Channel:{' '}
                        <strong>{PULL_CHANNEL_LABELS[p.pullChannel] || p.pullChannel}</strong>
                      </p>
                    )}
                    {p.region && (
                      <p>
                        Region: <strong>{p.region}</strong>
                      </p>
                    )}
                    {p.price !== undefined && (
                      <p>
                        Sale Price: <strong>${p.price.toLocaleString()}</strong>
                        {p.saleDate ? ` on ${p.saleDate}` : ''}
                        {p.platform ? ` (${p.platform})` : ''}
                        {p.gradeAtSale === null
                          ? ' · Sold Raw'
                          : p.gradeAtSale
                            ? ` · Sold as ${formatGradingDisplay(p.gradeAtSale)}`
                            : ''}
                      </p>
                    )}
                    {p.platform && p.price === undefined && (
                      <p>
                        Platform: <strong>{p.platform}</strong>
                      </p>
                    )}
                    {(p.soldBy || p.soldTo) && (
                      <p>
                        Transfer: {p.soldBy || '?'} &rarr; {p.soldTo || '?'}
                      </p>
                    )}
                    {(p.gradingService || p.certNumber) && (
                      <p>
                        Grading:{' '}
                        <strong>
                          {p.gradingService && p.grade !== undefined
                            ? formatGradingDisplay({
                                service: p.gradingService,
                                grade: p.grade,
                                gradeLabel: p.gradeLabel,
                              })
                            : p.gradingService || 'Unspecified'}
                        </strong>
                        <CertBadge service={p.gradingService} certNumber={p.certNumber} />
                        {p.dateGraded ? ` (${p.dateGraded})` : ''}
                      </p>
                    )}
                    {proposedSubgrades && (
                      <p>
                        Subgrades: <strong>{proposedSubgrades}</strong>
                      </p>
                    )}
                    {p.sourceUrl && p.sourceUrl !== item.proofUrl && (
                      <p>
                        Source URL:{' '}
                        {isSafeHttpUrl(p.sourceUrl) ? (
                          <a
                            href={p.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-chocobo-gold underline break-all"
                          >
                            {p.sourceUrl}
                          </a>
                        ) : (
                          <span className="text-red-300 break-all">
                            [Blocked non-HTTP URL: {p.sourceUrl}]
                          </span>
                        )}
                      </p>
                    )}
                    {p.marketplaceUrl && p.marketplaceUrl !== item.proofUrl && (
                      <p>
                        Marketplace ({p.marketplaceLabel || 'Listing'}):{' '}
                        {isSafeHttpUrl(p.marketplaceUrl) ? (
                          <a
                            href={p.marketplaceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-chocobo-gold underline break-all"
                          >
                            {p.marketplaceUrl}
                          </a>
                        ) : (
                          <span className="text-red-300 break-all">
                            [Blocked non-HTTP URL: {p.marketplaceUrl}]
                          </span>
                        )}
                      </p>
                    )}
                    {p.notes && <p>Notes: {p.notes}</p>}
                    {item.proofUrl && (
                      <p className="pt-1">
                        Proof:{' '}
                        {isSafeHttpUrl(item.proofUrl) ? (
                          <a
                            href={item.proofUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-chocobo-gold underline break-all"
                          >
                            {item.proofUrl}
                          </a>
                        ) : (
                          <span className="text-red-300 break-all">
                            [Blocked non-HTTP URL: {item.proofUrl}]
                          </span>
                        )}
                      </p>
                    )}
                  </div>
                </div>

                {/* Inline Admin Override Editor */}
                {isEditing && draft && item.status === 'pending' && (
                  <div className="bg-black/40 border border-chocobo-gold/50 rounded p-4 space-y-3 text-xs">
                    <p className="font-bold uppercase tracking-wider text-chocobo-gold">
                      Edit Fields Before Approving (Clear any box to remove a bad submitted value)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Discovery Kind</span>
                        <select
                          value={draft.discoveryKind}
                          onChange={(e) =>
                            updateDraftField(item.id, 'discoveryKind', e.target.value)
                          }
                          className={QUEUE_INPUT_CLASS}
                        >
                          <option value="">Unspecified</option>
                          <option value="original_pull">Original Pull</option>
                          <option value="first_sighting">First Sighting</option>
                          <option value="completed_sale">Completed Sale</option>
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Verification Tier</span>
                        <select
                          value={draft.verificationTier}
                          onChange={(e) =>
                            updateDraftField(item.id, 'verificationTier', e.target.value)
                          }
                          className={QUEUE_INPUT_CLASS}
                        >
                          <option value="">Auto (Cert &rarr; Slab · Photo &rarr; Stamp)</option>
                          <option value="photo_stamp_verified">
                            {VERIFICATION_TIER_LABELS.photo_stamp_verified}
                          </option>
                          <option value="slab_cert_verified">
                            {VERIFICATION_TIER_LABELS.slab_cert_verified}
                          </option>
                          <option value="masked_op_confirmed">
                            {VERIFICATION_TIER_LABELS.masked_op_confirmed}
                          </option>
                          <option value="community_claim">
                            {VERIFICATION_TIER_LABELS.community_claim}
                          </option>
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Found By</span>
                        <input
                          type="text"
                          value={draft.foundBy}
                          onChange={(e) => updateDraftField(item.id, 'foundBy', e.target.value)}
                          className={QUEUE_INPUT_CLASS}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Date Found</span>
                        <input
                          type="date"
                          value={draft.dateFound}
                          onChange={(e) => updateDraftField(item.id, 'dateFound', e.target.value)}
                          className={QUEUE_INPUT_CLASS}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Pull Channel</span>
                        <select
                          value={draft.pullChannel}
                          onChange={(e) => updateDraftField(item.id, 'pullChannel', e.target.value)}
                          className={QUEUE_INPUT_CLASS}
                        >
                          <option value="">Unspecified</option>
                          <option value="lgs">Local Game Store (LGS)</option>
                          <option value="personal_box">Personal Collector Box</option>
                          <option value="breaker">Live Breaker / Whatnot</option>
                          <option value="retail">Big Box Retail</option>
                          <option value="gift_bundle">Gift / Collector Bundle</option>
                          <option value="unknown">Unknown</option>
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Region</span>
                        <input
                          type="text"
                          value={draft.region}
                          onChange={(e) => updateDraftField(item.id, 'region', e.target.value)}
                          placeholder="e.g., US, Japan, UK"
                          className={QUEUE_INPUT_CLASS}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Pull Source URL</span>
                        <input
                          type="url"
                          value={draft.sourceUrl}
                          onChange={(e) => updateDraftField(item.id, 'sourceUrl', e.target.value)}
                          className={QUEUE_INPUT_CLASS}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Marketplace URL</span>
                        <input
                          type="url"
                          value={draft.marketplaceUrl}
                          onChange={(e) =>
                            updateDraftField(item.id, 'marketplaceUrl', e.target.value)
                          }
                          className={QUEUE_INPUT_CLASS}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Marketplace Label</span>
                        <input
                          type="text"
                          value={draft.marketplaceLabel}
                          onChange={(e) =>
                            updateDraftField(item.id, 'marketplaceLabel', e.target.value)
                          }
                          placeholder="eBay, TCGplayer, Goldin"
                          className={QUEUE_INPUT_CLASS}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Sale Price ($)</span>
                        <input
                          type="number"
                          min="0"
                          value={draft.price}
                          onChange={(e) => updateDraftField(item.id, 'price', e.target.value)}
                          className={QUEUE_INPUT_CLASS}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Sale Date</span>
                        <input
                          type="date"
                          value={draft.saleDate}
                          onChange={(e) => updateDraftField(item.id, 'saleDate', e.target.value)}
                          className={QUEUE_INPUT_CLASS}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Sale Platform</span>
                        <input
                          type="text"
                          value={draft.platform}
                          onChange={(e) => updateDraftField(item.id, 'platform', e.target.value)}
                          placeholder="eBay, Goldin, Private"
                          className={QUEUE_INPUT_CLASS}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Seller</span>
                        <input
                          type="text"
                          value={draft.soldBy}
                          onChange={(e) => updateDraftField(item.id, 'soldBy', e.target.value)}
                          className={QUEUE_INPUT_CLASS}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Buyer</span>
                        <input
                          type="text"
                          value={draft.soldTo}
                          onChange={(e) => updateDraftField(item.id, 'soldTo', e.target.value)}
                          className={QUEUE_INPUT_CLASS}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Grading Service</span>
                        <input
                          type="text"
                          value={draft.gradingService}
                          onChange={(e) =>
                            updateDraftField(item.id, 'gradingService', e.target.value)
                          }
                          placeholder="PSA, BGS, CGC, TAG, SGC"
                          className={QUEUE_INPUT_CLASS}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Grade (0–10)</span>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          max="10"
                          value={draft.grade}
                          onChange={(e) => updateDraftField(item.id, 'grade', e.target.value)}
                          className={QUEUE_INPUT_CLASS}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Slab Tier / Label</span>
                        <input
                          type="text"
                          list={`queue-grade-labels-${item.id}`}
                          maxLength={60}
                          value={draft.gradeLabel}
                          onChange={(e) => updateDraftField(item.id, 'gradeLabel', e.target.value)}
                          placeholder="e.g., Pristine 10, Gem Mint 9.5"
                          className={QUEUE_INPUT_CLASS}
                        />
                        <datalist id={`queue-grade-labels-${item.id}`}>
                          {COMMON_GRADE_LABELS.map((tier) => (
                            <option key={tier} value={tier} />
                          ))}
                        </datalist>
                      </label>
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Cert Number</span>
                        <input
                          type="text"
                          value={draft.certNumber}
                          onChange={(e) => updateDraftField(item.id, 'certNumber', e.target.value)}
                          className={QUEUE_INPUT_CLASS}
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-chocobo-light/80">Date Graded</span>
                        <input
                          type="date"
                          value={draft.dateGraded}
                          onChange={(e) => updateDraftField(item.id, 'dateGraded', e.target.value)}
                          className={QUEUE_INPUT_CLASS}
                        />
                      </label>
                    </div>

                    {/* Explicit Sold Raw override when reviewing price_sale or bundled sale */}
                    {(item.submissionType === 'price_sale' ||
                      p.price !== undefined ||
                      draft.price.trim() !== '') && (
                      <label className="flex items-center gap-2 pt-1 text-chocobo-light/90 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={draft.soldRaw}
                          onChange={(e) => updateDraftField(item.id, 'soldRaw', e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-chocobo-gold/50 accent-chocobo-gold"
                        />
                        <span>
                          Sold Raw (clear grade at sale &mdash; protects historical raw comp if card
                          is slabbed)
                        </span>
                      </label>
                    )}

                    {/* BGS / CGC Subgrades */}
                    <div className="pt-1 space-y-1.5">
                      <span className="block text-chocobo-light/80 font-semibold">
                        Subgrades (1–10, 0.5 step · leave all blank to clear)
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <input
                          aria-label="Centering subgrade"
                          type="number"
                          min="1"
                          max="10"
                          step="0.5"
                          value={draft.subgradeCentering}
                          onChange={(e) =>
                            updateDraftField(item.id, 'subgradeCentering', e.target.value)
                          }
                          placeholder="Centering"
                          className={QUEUE_INPUT_CLASS}
                        />
                        <input
                          aria-label="Corners subgrade"
                          type="number"
                          min="1"
                          max="10"
                          step="0.5"
                          value={draft.subgradeCorners}
                          onChange={(e) =>
                            updateDraftField(item.id, 'subgradeCorners', e.target.value)
                          }
                          placeholder="Corners"
                          className={QUEUE_INPUT_CLASS}
                        />
                        <input
                          aria-label="Edges subgrade"
                          type="number"
                          min="1"
                          max="10"
                          step="0.5"
                          value={draft.subgradeEdges}
                          onChange={(e) =>
                            updateDraftField(item.id, 'subgradeEdges', e.target.value)
                          }
                          placeholder="Edges"
                          className={QUEUE_INPUT_CLASS}
                        />
                        <input
                          aria-label="Surface subgrade"
                          type="number"
                          min="1"
                          max="10"
                          step="0.5"
                          value={draft.subgradeSurface}
                          onChange={(e) =>
                            updateDraftField(item.id, 'subgradeSurface', e.target.value)
                          }
                          placeholder="Surface"
                          className={QUEUE_INPUT_CLASS}
                        />
                      </div>
                    </div>

                    <label className="block space-y-1">
                      <span className="block text-chocobo-light/80">Notes</span>
                      <textarea
                        rows={2}
                        value={draft.notes}
                        onChange={(e) => updateDraftField(item.id, 'notes', e.target.value)}
                        className={QUEUE_INPUT_CLASS}
                      />
                    </label>
                  </div>
                )}

                {/* Quarantined Photo Preview */}
                {item.previewImageUrl && (
                  <div className="bg-black/30 border border-chocobo-gold/30 rounded p-4">
                    <p className="text-xs uppercase tracking-wider font-bold text-chocobo-gold mb-2">
                      Quarantined Photo Preview (EXIF Stripped — Private Until Approved)
                    </p>
                    {/* Signed presigned R2 preview URL for authenticated admins only */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.previewImageUrl}
                      alt={`Submitted proof for #${padded}`}
                      className="max-h-72 rounded border border-chocobo-gold/40 object-contain"
                    />
                  </div>
                )}

                {/* Moderation Actions */}
                {item.status === 'pending' ? (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                    <input
                      type="text"
                      value={notesById[item.id] || ''}
                      onChange={(e) =>
                        setNotesById((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      placeholder="Optional review note..."
                      className="flex-1 bg-chocobo-recessed text-chocobo-light placeholder:text-chocobo-muted/65 border border-chocobo-gold/30 focus:outline-none focus:border-chocobo-gold rounded py-2 px-3 text-sm"
                    />
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handleDecision(item, 'approve')}
                      className="bg-green-600 hover:bg-green-500 disabled:opacity-60 text-white font-bold py-2 px-4 rounded text-sm"
                    >
                      {busyId === item.id
                        ? 'Working...'
                        : draft
                          ? 'Save Edits & Approve'
                          : 'Approve & Publish'}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handleDecision(item, 'reject')}
                      className="bg-red-700 hover:bg-red-600 disabled:opacity-60 text-white font-bold py-2 px-4 rounded text-sm"
                    >
                      Reject
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-chocobo-light/70">
                    Reviewed by {item.reviewedBy || 'admin'}
                    {item.reviewNote ? ` — "${item.reviewNote}"` : ''}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
