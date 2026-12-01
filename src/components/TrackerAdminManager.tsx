'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { ConsignmentInquiryStatus, ConsignmentInquiryType } from '@/db/schema';
import {
  buildEbayAffiliateSearchUrl,
  type AffiliateProductLink,
  type TrackerSponsorConfig,
} from '@/lib/affiliate';

interface SeriesDraft {
  name: string;
  slug: string;
  serialMin: string;
  serialMax: string;
}

interface AdminTrackerRecord {
  id: string;
  slug: string;
  customDomain: string | null;
  name: string;
  game: string;
  setName: string;
  description: string;
  affiliateLinksEnabled: boolean;
  affiliateConfig: AffiliateProductLink[];
  sponsorConfig: TrackerSponsorConfig | null;
  isPublished: boolean;
  series: Array<{ id: string; slug: string; name: string; serialMin: number; serialMax: number }>;
}

interface ConsignmentInquiryRecord {
  id: string;
  trackerSlug: string;
  seriesSlug: string | null;
  serialNumber: number | null;
  inquiryType: ConsignmentInquiryType;
  cardCondition: string;
  estimatedValueBand: string | null;
  contactEmail: string;
  contactHandle: string | null;
  notes: string | null;
  status: ConsignmentInquiryStatus;
  adminNote: string | null;
  createdAt: string;
}

interface MonetizationDraft {
  affiliateLinks: AffiliateProductLink[];
  epnQuery: string;
  epnLabel: string;
  sponsorEnabled: boolean;
  sponsorName: string;
  sponsorTagline: string;
  sponsorCtaLabel: string;
  sponsorUrl: string;
  sponsorBadgeLabel: string;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function createMonetizationDraft(tracker: AdminTrackerRecord): MonetizationDraft {
  const cleanCardTitle = tracker.name.replace(/\btracker\b/gi, '').trim() || tracker.name;
  return {
    affiliateLinks: Array.isArray(tracker.affiliateConfig)
      ? tracker.affiliateConfig.map((link) => ({ ...link }))
      : [],
    epnQuery: `${tracker.game.toUpperCase()} ${cleanCardTitle} -proxy -custom`,
    epnLabel: `${cleanCardTitle} — Active eBay Listings`,
    sponsorEnabled: Boolean(tracker.sponsorConfig?.enabled),
    sponsorName: tracker.sponsorConfig?.sponsorName || '',
    sponsorTagline: tracker.sponsorConfig?.tagline || '',
    sponsorCtaLabel: tracker.sponsorConfig?.ctaLabel || 'Learn More',
    sponsorUrl: tracker.sponsorConfig?.url || '',
    sponsorBadgeLabel: tracker.sponsorConfig?.badgeLabel || 'Sponsor · No editorial control',
  };
}

const INQUIRY_STATUS_STYLES: Record<ConsignmentInquiryStatus, string> = {
  new: 'bg-emerald-950/75 border-emerald-500/45 text-emerald-300',
  contacted: 'bg-sky-950/75 border-sky-400/45 text-sky-300',
  referred: 'bg-chocobo-gold/20 border-chocobo-gold/55 text-chocobo-gold-bright',
  closed: 'bg-white/5 border-white/15 text-chocobo-muted',
};

export default function TrackerAdminManager() {
  const [records, setRecords] = useState<AdminTrackerRecord[]>([]);
  const [inquiries, setInquiries] = useState<ConsignmentInquiryRecord[]>([]);
  const [dbConfigured, setDbConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingTrackerId, setSavingTrackerId] = useState<string | null>(null);
  const [expandedTrackerId, setExpandedTrackerId] = useState<string | null>(null);
  const [monetizationDrafts, setMonetizationDrafts] = useState<Record<string, MonetizationDraft>>(
    {}
  );
  const [leadNotesById, setLeadNotesById] = useState<Record<string, string>>({});
  const [savingLeadId, setSavingLeadId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  // Create form state
  const [trackerName, setTrackerName] = useState('');
  const [slug, setSlug] = useState('');
  const [game, setGame] = useState<'mtg' | 'pokemon' | 'one-piece' | 'lorcana' | 'sports' | 'other'>(
    'mtg'
  );
  const [collectionSetName, setCollectionSetName] = useState('');
  const [description, setDescription] = useState('');
  const [customDomain, setCustomDomain] = useState('');
  const [accentHex, setAccentHex] = useState('#D6A73D');
  const [bgHex, setBgHex] = useState('#201A15');
  const [seriesDrafts, setSeriesDrafts] = useState<SeriesDraft[]>([
    { name: '', slug: '', serialMin: '1', serialMax: '500' },
  ]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [trackersRes, inquiriesRes] = await Promise.all([
        fetch('/api/admin/trackers', { cache: 'no-store' }),
        fetch('/api/admin/consignment-inquiries', { cache: 'no-store' }),
      ]);
      if (trackersRes.ok) {
        const data = await trackersRes.json();
        setDbConfigured(Boolean(data.databaseConfigured));
        const nextTrackers: AdminTrackerRecord[] = data.trackers || [];
        setRecords(nextTrackers);
        setMonetizationDrafts((prev) => {
          const synced: Record<string, MonetizationDraft> = {};
          for (const tracker of nextTrackers) {
            if (prev[tracker.id]) {
              synced[tracker.id] = createMonetizationDraft(tracker);
            }
          }
          return synced;
        });
      }
      if (inquiriesRes.ok) {
        const leadData = await inquiriesRes.json();
        const nextLeads: ConsignmentInquiryRecord[] = leadData.inquiries || [];
        setInquiries(nextLeads);
        setLeadNotesById((prev) => {
          const next = { ...prev };
          for (const lead of nextLeads) {
            if (next[lead.id] === undefined) {
              next[lead.id] = lead.adminNote || '';
            }
          }
          return next;
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const openMonetizationEditor = (tracker: AdminTrackerRecord) => {
    if (expandedTrackerId === tracker.id) {
      setExpandedTrackerId(null);
      return;
    }
    setMonetizationDrafts((prev) => ({
      ...prev,
      [tracker.id]: createMonetizationDraft(tracker),
    }));
    setExpandedTrackerId(tracker.id);
  };

  const updateDraft = (trackerId: string, updater: (draft: MonetizationDraft) => MonetizationDraft) => {
    setMonetizationDrafts((prev) => {
      const current = prev[trackerId];
      if (!current) return prev;
      return { ...prev, [trackerId]: updater(current) };
    });
  };

  const saveMonetization = async (tracker: AdminTrackerRecord) => {
    const draft = monetizationDrafts[tracker.id];
    if (!draft) return;

    setSavingTrackerId(tracker.id);
    setFeedback(null);

    const cleanLinks = draft.affiliateLinks
      .map((link) => ({
        name: link.name.trim(),
        merchant: link.merchant,
        url: link.url.trim(),
      }))
      .filter((link) => link.name.length > 0 && link.url.length > 0);

    const anySponsorFieldSet =
      draft.sponsorEnabled ||
      draft.sponsorName.trim().length > 0 ||
      draft.sponsorUrl.trim().length > 0 ||
      draft.sponsorTagline.trim().length > 0;
    const hasRequiredSponsorFields =
      draft.sponsorName.trim().length >= 2 && draft.sponsorUrl.trim().length > 0;

    if (anySponsorFieldSet && !hasRequiredSponsorFields) {
      setSavingTrackerId(null);
      setFeedback({
        text: 'Sponsor requires both Sponsor Name (2+ chars) and a valid Sponsor URL—or click "Clear Sponsor" to remove it.',
        isError: true,
      });
      return;
    }

    const sponsorConfig: TrackerSponsorConfig | null = hasRequiredSponsorFields
      ? {
          enabled: draft.sponsorEnabled,
          sponsorName: draft.sponsorName.trim(),
          tagline: draft.sponsorTagline.trim() || `Supporting ${tracker.name}`,
          ctaLabel: draft.sponsorCtaLabel.trim() || 'Visit Sponsor',
          url: draft.sponsorUrl.trim(),
          badgeLabel: draft.sponsorBadgeLabel.trim() || 'Sponsor · No editorial control',
        }
      : null;

    try {
      const res = await fetch(`/api/admin/trackers/${tracker.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          affiliateConfig: cleanLinks,
          sponsorConfig,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        details?: Record<string, string[] | undefined>;
      };
      if (!res.ok) {
        const detailText = data.details
          ? Object.entries(data.details)
              .flatMap(([k, v]) => (v && v.length > 0 ? [`${k}: ${v.join(', ')}`] : []))
              .join(' · ')
          : '';
        setFeedback({
          text: detailText
            ? `${data.error || 'Validation failed'}: ${detailText}`
            : data.error || 'Failed to save monetization settings.',
          isError: true,
        });
        return;
      }
      setFeedback({
        text: `Saved affiliate links (${cleanLinks.length}) & sponsor config for "${tracker.name}".`,
        isError: false,
      });
      await loadAll();
    } catch {
      setFeedback({ text: 'Network error saving monetization config.', isError: true });
    } finally {
      setSavingTrackerId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);

    try {
      const payload = {
        name: trackerName,
        slug: slug || slugify(trackerName),
        game,
        setName: collectionSetName,
        description,
        customDomain: customDomain.trim() || undefined,
        themeConfig: { accentHex, bgHex, fgHex: '#FFF8F0' },
        affiliateLinksEnabled: false,
        isPublished: true,
        series: seriesDrafts.map((s, idx) => ({
          name: s.name,
          slug: s.slug || slugify(s.name),
          serialMin: parseInt(s.serialMin, 10) || 1,
          serialMax: parseInt(s.serialMax, 10) || 100,
          sortOrder: idx,
        })),
      };

      const res = await fetch('/api/admin/trackers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ text: data.error || 'Failed to create tracker.', isError: true });
        return;
      }

      setFeedback({
        text: `Created tracker "${data.tracker.name}" at /t/${data.tracker.slug}.`,
        isError: false,
      });
      setTrackerName('');
      setSlug('');
      setCollectionSetName('');
      setDescription('');
      setCustomDomain('');
      setSeriesDrafts([{ name: '', slug: '', serialMin: '1', serialMax: '500' }]);
      await loadAll();
    } catch {
      setFeedback({ text: 'Network error creating tracker.', isError: true });
    } finally {
      setSaving(false);
    }
  };

  const toggleFlag = async (
    trackerId: string,
    field: 'isPublished' | 'affiliateLinksEnabled',
    nextVal: boolean
  ) => {
    setFeedback(null);
    const res = await fetch(`/api/admin/trackers/${trackerId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [field]: nextVal }),
    });
    if (res.ok) {
      await loadAll();
    } else {
      const data = await res.json().catch(() => ({}));
      setFeedback({ text: data.error || 'Update failed.', isError: true });
    }
  };

  const updateInquiry = async (
    inquiryId: string,
    patch: { status?: ConsignmentInquiryStatus; adminNote?: string | null }
  ) => {
    setFeedback(null);
    setSavingLeadId(inquiryId);
    try {
      const res = await fetch(`/api/admin/consignment-inquiries/${inquiryId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        setInquiries((prev) =>
          prev.map((row) =>
            row.id === inquiryId
              ? {
                  ...row,
                  status: data.inquiry?.status ?? patch.status ?? row.status,
                  adminNote:
                    data.inquiry?.adminNote !== undefined
                      ? data.inquiry.adminNote
                      : patch.adminNote !== undefined
                        ? patch.adminNote
                        : row.adminNote,
                }
              : row
          )
        );
        if (patch.adminNote !== undefined) {
          setFeedback({ text: 'Saved internal lead note.', isError: false });
        }
      } else {
        const data = await res.json().catch(() => ({}));
        setFeedback({ text: data.error || 'Failed to update inquiry.', isError: true });
      }
    } finally {
      setSavingLeadId(null);
    }
  };

  if (!dbConfigured) {
    return (
      <div className="w-full max-w-4xl bg-chocobo-dark border border-chocobo-gold rounded-lg p-6 text-center space-y-2">
        <h2 className="text-xl font-bold text-chocobo-gold">
          Neon Postgres Required for Multi-Tracker Management
        </h2>
        <p className="text-sm text-chocobo-light/85">
          Once <code>DATABASE_URL</code> is configured and migrated, you can launch new serialized
          trackers and manage monetization directly from this page without code changes.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full max-w-5xl space-y-8">
      {feedback && (
        <p
          role="status"
          className={`text-sm text-center font-semibold px-4 py-2.5 rounded border ${
            feedback.isError
              ? 'bg-red-950/50 border-red-500/50 text-red-300'
              : 'bg-emerald-950/50 border-emerald-500/50 text-emerald-300'
          }`}
        >
          {feedback.text}
        </p>
      )}

      {/* Existing Trackers */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-chocobo-gold">Configured Trackers</h2>
        {loading ? (
          <p className="text-chocobo-light/80 text-sm">Loading trackers...</p>
        ) : records.length === 0 ? (
          <p className="text-chocobo-light/80 text-sm">
            No trackers in Postgres yet. Run <code>npm run db:migrate-redis</code> or create one
            below.
          </p>
        ) : (
          <div className="space-y-3">
            {records.map((t) => {
              const isExpanded = expandedTrackerId === t.id;
              const draft = monetizationDrafts[t.id];

              return (
                <div
                  key={t.id}
                  className="bg-chocobo-dark border border-chocobo-gold/70 rounded-lg p-4 space-y-4"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Link
                          href={`/t/${t.slug}`}
                          className="text-lg font-bold text-chocobo-gold hover:underline"
                        >
                          {t.name}
                        </Link>
                        <span className="text-xs px-2 py-0.5 rounded bg-chocobo-gold/20 text-chocobo-gold uppercase">
                          {t.game}
                        </span>
                        <code className="text-xs text-chocobo-light/70">/t/{t.slug}</code>
                        {t.customDomain && (
                          <code className="text-xs text-green-300">{t.customDomain}</code>
                        )}
                      </div>
                      <p className="text-xs text-chocobo-light/75">
                        Series:{' '}
                        {t.series
                          .map((s) => `${s.name} (${s.serialMin}–${s.serialMax})`)
                          .join(', ')}{' '}
                        &middot; {t.affiliateConfig?.length ?? 0} affiliate links
                        {t.sponsorConfig?.enabled ? ` · Sponsor: ${t.sponsorConfig.sponsorName}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => openMonetizationEditor(t)}
                        className="px-3 py-1.5 rounded text-xs font-bold border border-chocobo-gold/60 bg-chocobo-surface text-chocobo-gold hover:bg-chocobo-gold hover:text-chocobo-dark transition-colors"
                      >
                        {isExpanded ? 'Close Monetization' : 'Links & Sponsor'}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleFlag(t.id, 'isPublished', !t.isPublished)}
                        className={`px-3 py-1.5 rounded text-xs font-bold border ${
                          t.isPublished
                            ? 'bg-green-800/50 border-green-500 text-green-200'
                            : 'bg-gray-800 border-gray-600 text-gray-300'
                        }`}
                      >
                        {t.isPublished ? 'Published' : 'Draft'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          toggleFlag(t.id, 'affiliateLinksEnabled', !t.affiliateLinksEnabled)
                        }
                        title="Enable only after registering domain with EPN, Amazon Associates, and TCGplayer"
                        className={`px-3 py-1.5 rounded text-xs font-bold border ${
                          t.affiliateLinksEnabled
                            ? 'bg-yellow-700/50 border-chocobo-gold text-yellow-200'
                            : 'bg-gray-800 border-gray-600 text-gray-300'
                        }`}
                      >
                        {t.affiliateLinksEnabled ? 'Affiliates: ON' : 'Affiliates: OFF'}
                      </button>
                    </div>
                  </div>

                  {/* Per-Tracker Affiliate Links & Sponsor Editor */}
                  {isExpanded && draft && (
                    <div className="border-t border-chocobo-gold/25 pt-4 space-y-5">
                      {/* Affiliate Links */}
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-bold text-chocobo-gold uppercase tracking-wide">
                              Affiliate Commerce Links (Amazon / TCGplayer / eBay EPN)
                            </h3>
                            <p className="text-[11px] text-chocobo-muted">
                              Paste your Amazon Associates (<code>amzn.to</code>), TCGplayer
                              Impact, or eBay Partner Network links—or generate an EPN search link
                              below.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              updateDraft(t.id, (prev) => ({
                                ...prev,
                                affiliateLinks: [
                                  ...prev.affiliateLinks,
                                  { name: '', merchant: 'Amazon', url: '' },
                                ],
                              }))
                            }
                            className="text-xs px-2.5 py-1 rounded border border-chocobo-gold text-chocobo-gold hover:bg-chocobo-gold hover:text-chocobo-dark font-bold"
                          >
                            + Add Link
                          </button>
                        </div>

                        {/* 1-Click EPN Builder */}
                        <div className="bg-chocobo-recessed border border-chocobo-gold/25 rounded p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                          <div className="sm:col-span-4">
                            <label className="block text-[11px] text-chocobo-muted mb-1">
                              EPN Link Label
                            </label>
                            <input
                              type="text"
                              value={draft.epnLabel}
                              onChange={(e) =>
                                updateDraft(t.id, (prev) => ({ ...prev, epnLabel: e.target.value }))
                              }
                              className="w-full bg-chocobo-surface text-chocobo-light border border-chocobo-gold/40 rounded py-1.5 px-2.5 text-xs"
                            />
                          </div>
                          <div className="sm:col-span-5">
                            <label className="block text-[11px] text-chocobo-muted mb-1">
                              eBay Search Keywords (auto-tagged with EPN campid)
                            </label>
                            <input
                              type="text"
                              value={draft.epnQuery}
                              onChange={(e) =>
                                updateDraft(t.id, (prev) => ({ ...prev, epnQuery: e.target.value }))
                              }
                              className="w-full bg-chocobo-surface text-chocobo-light border border-chocobo-gold/40 rounded py-1.5 px-2.5 text-xs"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <button
                              type="button"
                              onClick={() => {
                                if (!draft.epnQuery.trim()) return;
                                const url = buildEbayAffiliateSearchUrl(draft.epnQuery, {
                                  customId: `${t.slug}-shop`,
                                });
                                updateDraft(t.id, (prev) => ({
                                  ...prev,
                                  affiliateLinks: [
                                    ...prev.affiliateLinks,
                                    {
                                      name: prev.epnLabel.trim() || `${t.name} — eBay Listings`,
                                      merchant: 'eBay',
                                      url,
                                    },
                                  ],
                                }));
                              }}
                              className="w-full text-xs bg-chocobo-gold/20 border border-chocobo-gold text-chocobo-gold hover:bg-chocobo-gold hover:text-chocobo-dark rounded py-1.5 px-2.5 font-bold"
                            >
                              + Generate EPN Link
                            </button>
                          </div>
                        </div>

                        {draft.affiliateLinks.length === 0 ? (
                          <p className="text-xs text-chocobo-muted">
                            No affiliate links configured for this tracker yet.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {draft.affiliateLinks.map((link, idx) => (
                              <div
                                key={idx}
                                className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                              >
                                <select
                                  value={link.merchant}
                                  onChange={(e) => {
                                    const merchant = e.target
                                      .value as AffiliateProductLink['merchant'];
                                    updateDraft(t.id, (prev) => ({
                                      ...prev,
                                      affiliateLinks: prev.affiliateLinks.map((row, i) =>
                                        i === idx ? { ...row, merchant } : row
                                      ),
                                    }));
                                  }}
                                  className="sm:col-span-2 bg-chocobo-surface text-chocobo-light border border-chocobo-gold/40 rounded py-1.5 px-2 text-xs"
                                >
                                  <option value="Amazon">Amazon</option>
                                  <option value="TCGplayer">TCGplayer</option>
                                  <option value="eBay">eBay</option>
                                </select>
                                <input
                                  type="text"
                                  value={link.name}
                                  placeholder="Display label (e.g., Holiday Collector Box)"
                                  onChange={(e) => {
                                    const name = e.target.value;
                                    updateDraft(t.id, (prev) => ({
                                      ...prev,
                                      affiliateLinks: prev.affiliateLinks.map((row, i) =>
                                        i === idx ? { ...row, name } : row
                                      ),
                                    }));
                                  }}
                                  className="sm:col-span-4 bg-chocobo-surface text-chocobo-light border border-chocobo-gold/40 rounded py-1.5 px-2.5 text-xs"
                                />
                                <input
                                  type="url"
                                  value={link.url}
                                  placeholder="https://..."
                                  onChange={(e) => {
                                    const url = e.target.value;
                                    updateDraft(t.id, (prev) => ({
                                      ...prev,
                                      affiliateLinks: prev.affiliateLinks.map((row, i) =>
                                        i === idx ? { ...row, url } : row
                                      ),
                                    }));
                                  }}
                                  className="sm:col-span-5 bg-chocobo-surface text-chocobo-light border border-chocobo-gold/40 rounded py-1.5 px-2.5 text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateDraft(t.id, (prev) => ({
                                      ...prev,
                                      affiliateLinks: prev.affiliateLinks.filter(
                                        (_, i) => i !== idx
                                      ),
                                    }))
                                  }
                                  className="sm:col-span-1 text-xs border border-red-500/60 text-red-300 hover:bg-red-950/50 rounded py-1.5"
                                >
                                  &times;
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Sponsor Banner Config */}
                      <div className="border-t border-chocobo-gold/20 pt-4 space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <h3 className="text-sm font-bold text-chocobo-gold uppercase tracking-wide">
                            Per-Tracker Title Sponsor Slot
                          </h3>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() =>
                                updateDraft(t.id, (prev) => ({
                                  ...prev,
                                  sponsorEnabled: false,
                                  sponsorName: '',
                                  sponsorTagline: '',
                                  sponsorCtaLabel: 'Learn More',
                                  sponsorUrl: '',
                                  sponsorBadgeLabel: 'Sponsor · No editorial control',
                                }))
                              }
                              className="text-[11px] text-red-300 hover:underline"
                            >
                              Clear Sponsor
                            </button>
                            <label className="inline-flex items-center gap-2 text-xs text-chocobo-light cursor-pointer">
                              <input
                                type="checkbox"
                                checked={draft.sponsorEnabled}
                                onChange={(e) =>
                                  updateDraft(t.id, (prev) => ({
                                    ...prev,
                                    sponsorEnabled: e.target.checked,
                                  }))
                                }
                              />
                              Show sponsor banner live
                            </label>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <input
                            type="text"
                            value={draft.sponsorName}
                            placeholder="Sponsor Name (e.g., Card Kingdom / Goldin)"
                            onChange={(e) =>
                              updateDraft(t.id, (prev) => ({
                                ...prev,
                                sponsorName: e.target.value,
                              }))
                            }
                            className="bg-chocobo-surface text-chocobo-light border border-chocobo-gold/40 rounded py-1.5 px-2.5 text-xs"
                          />
                          <input
                            type="url"
                            value={draft.sponsorUrl}
                            placeholder="Sponsor URL (https://...)"
                            onChange={(e) =>
                              updateDraft(t.id, (prev) => ({
                                ...prev,
                                sponsorUrl: e.target.value,
                              }))
                            }
                            className="bg-chocobo-surface text-chocobo-light border border-chocobo-gold/40 rounded py-1.5 px-2.5 text-xs"
                          />
                          <input
                            type="text"
                            value={draft.sponsorTagline}
                            placeholder="Short tagline (e.g., 0% seller fees on serialized MTG consignments)"
                            onChange={(e) =>
                              updateDraft(t.id, (prev) => ({
                                ...prev,
                                sponsorTagline: e.target.value,
                              }))
                            }
                            className="bg-chocobo-surface text-chocobo-light border border-chocobo-gold/40 rounded py-1.5 px-2.5 text-xs"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={draft.sponsorCtaLabel}
                              placeholder="CTA Button Label"
                              onChange={(e) =>
                                updateDraft(t.id, (prev) => ({
                                  ...prev,
                                  sponsorCtaLabel: e.target.value,
                                }))
                              }
                              className="bg-chocobo-surface text-chocobo-light border border-chocobo-gold/40 rounded py-1.5 px-2.5 text-xs"
                            />
                            <input
                              type="text"
                              value={draft.sponsorBadgeLabel}
                              placeholder="Badge (Sponsor · No editorial control)"
                              onChange={(e) =>
                                updateDraft(t.id, (prev) => ({
                                  ...prev,
                                  sponsorBadgeLabel: e.target.value,
                                }))
                              }
                              className="bg-chocobo-surface text-chocobo-light border border-chocobo-gold/40 rounded py-1.5 px-2.5 text-xs"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={savingTrackerId === t.id}
                          onClick={() => saveMonetization(t)}
                          className="px-4 py-2 rounded bg-chocobo-gold hover:bg-chocobo-gold-bright disabled:opacity-60 text-chocobo-dark text-xs font-bold"
                        >
                          {savingTrackerId === t.id
                            ? 'Saving...'
                            : 'Save Links & Sponsor Config'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Consignment & Concierge Lead Inbox */}
      <section
        id="consignment-leads"
        className="bg-chocobo-dark border border-chocobo-gold/50 rounded-lg p-5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 className="text-xl font-bold text-chocobo-gold">
              Private Consignment &amp; Concierge Leads
            </h2>
            <p className="text-xs text-chocobo-muted">
              Owner-initiated quote &amp; grading concierge inquiries submitted privately from card,
              stats, and submission confirmation screens.
            </p>
          </div>
          <span className="text-xs font-semibold px-2.5 py-1 rounded bg-chocobo-surface border border-chocobo-gold/30 text-chocobo-gold tabular-nums">
            {inquiries.length} {inquiries.length === 1 ? 'Lead' : 'Leads'}
          </span>
        </div>

        {inquiries.length === 0 ? (
          <p className="text-xs text-chocobo-muted py-2">
            No private consignment inquiries yet. Leads submitted via &ldquo;Get Confidential
            Quotes&rdquo; will appear here.
          </p>
        ) : (
          <div className="space-y-2.5">
            {inquiries.map((lead) => (
              <div
                key={lead.id}
                className="bg-chocobo-surface border border-chocobo-gold/25 rounded-md p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs"
              >
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-chocobo-gold">
                      {lead.trackerSlug}
                      {lead.serialNumber ? ` #${lead.serialNumber}` : ''}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] uppercase font-semibold ${INQUIRY_STATUS_STYLES[lead.status]}`}
                    >
                      {lead.status}
                    </span>
                    <span className="text-chocobo-light/85">{lead.inquiryType}</span>
                    <span className="text-chocobo-muted">&middot; {lead.cardCondition}</span>
                    {lead.estimatedValueBand && (
                      <span className="text-emerald-300 font-semibold">
                        {lead.estimatedValueBand}
                      </span>
                    )}
                    {lead.createdAt && (
                      <span className="text-chocobo-muted tabular-nums">
                        &middot; {new Date(lead.createdAt).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </span>
                    )}
                  </div>
                  <p className="text-chocobo-light">
                    Email:{' '}
                    <a
                      href={`mailto:${lead.contactEmail}`}
                      className="text-chocobo-gold hover:underline"
                    >
                      {lead.contactEmail}
                    </a>
                    {lead.contactHandle ? ` · Handle: ${lead.contactHandle}` : ''}
                  </p>
                  {lead.notes && <p className="text-chocobo-muted">{lead.notes}</p>}
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      aria-label={`Internal note for inquiry ${lead.id}`}
                      value={leadNotesById[lead.id] ?? lead.adminNote ?? ''}
                      onChange={(e) =>
                        setLeadNotesById((prev) => ({ ...prev, [lead.id]: e.target.value }))
                      }
                      placeholder="Internal broker / follow-up note..."
                      className="flex-1 bg-chocobo-recessed border border-chocobo-gold/30 text-chocobo-light rounded px-2.5 py-1 text-xs"
                    />
                    <button
                      type="button"
                      disabled={savingLeadId === lead.id}
                      onClick={() =>
                        updateInquiry(lead.id, {
                          adminNote: (leadNotesById[lead.id] ?? '').trim() || null,
                        })
                      }
                      className="px-2.5 py-1 rounded border border-chocobo-gold/50 text-chocobo-gold hover:bg-chocobo-gold hover:text-chocobo-dark disabled:opacity-50 font-semibold"
                    >
                      Save Note
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <select
                    aria-label={`Status for inquiry ${lead.id}`}
                    value={lead.status}
                    onChange={(e) =>
                      updateInquiry(lead.id, {
                        status: e.target.value as ConsignmentInquiryStatus,
                      })
                    }
                    className="bg-chocobo-recessed border border-chocobo-gold/40 text-chocobo-light rounded px-2 py-1 text-xs"
                  >
                    <option value="new">New</option>
                    <option value="contacted">Contacted</option>
                    <option value="referred">Referred</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Create New Tracker Form */}
      <section className="bg-chocobo-dark border border-chocobo-gold rounded-lg p-6">
        <h2 className="text-xl font-bold text-chocobo-gold mb-1">Launch New Serialized Tracker</h2>
        <p className="text-xs text-chocobo-light/75 mb-5">
          Affiliate links start disabled by default until you configure your links and confirm the
          domain is registered in EPN, Amazon Associates, or TCGplayer (Impact).
        </p>

        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold uppercase text-chocobo-gold mb-1">
                Tracker Name *
              </label>
              <input
                type="text"
                required
                value={trackerName}
                onChange={(e) => {
                  setTrackerName(e.target.value);
                  if (!slug) setSlug(slugify(e.target.value));
                }}
                placeholder="e.g., LOTR Serialized Sol Rings"
                className="w-full bg-chocobo-light text-chocobo-dark border border-chocobo-gold rounded py-2 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase text-chocobo-gold mb-1">
                URL Slug *
              </label>
              <input
                type="text"
                required
                value={slug}
                onChange={(e) => setSlug(slugify(e.target.value))}
                placeholder="e.g., lotr-sol-rings"
                className="w-full bg-chocobo-light text-chocobo-dark border border-chocobo-gold rounded py-2 px-3 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold uppercase text-chocobo-gold mb-1">
                Game
              </label>
              <select
                value={game}
                onChange={(e) => setGame(e.target.value as typeof game)}
                className="w-full bg-chocobo-light text-chocobo-dark border border-chocobo-gold rounded py-2 px-3 text-sm"
              >
                <option value="mtg">Magic: The Gathering</option>
                <option value="pokemon">Pokemon</option>
                <option value="one-piece">One Piece</option>
                <option value="lorcana">Disney Lorcana</option>
                <option value="sports">Sports Cards</option>
                <option value="other">Other Collectible</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold uppercase text-chocobo-gold mb-1">
                Set / Collection Name *
              </label>
              <input
                type="text"
                required
                value={collectionSetName}
                onChange={(e) => setCollectionSetName(e.target.value)}
                placeholder="e.g., Tales of Middle-earth"
                className="w-full bg-chocobo-light text-chocobo-dark border border-chocobo-gold rounded py-2 px-3 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase text-chocobo-gold mb-1">
              Description *
            </label>
            <textarea
              rows={2}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Track every serialized Elven, Dwarven, and Human Sol Ring pull and sale."
              className="w-full bg-chocobo-light text-chocobo-dark border border-chocobo-gold rounded py-2 px-3 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold uppercase text-chocobo-gold mb-1">
                Custom Domain (optional)
              </label>
              <input
                type="text"
                value={customDomain}
                onChange={(e) => setCustomDomain(e.target.value)}
                placeholder="solringtracker.com"
                className="w-full bg-chocobo-light text-chocobo-dark border border-chocobo-gold rounded py-2 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase text-chocobo-gold mb-1">
                Accent Hex
              </label>
              <input
                type="color"
                value={accentHex}
                onChange={(e) => setAccentHex(e.target.value)}
                className="w-full h-10 bg-chocobo-light border border-chocobo-gold rounded p-1"
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase text-chocobo-gold mb-1">
                Background Hex
              </label>
              <input
                type="color"
                value={bgHex}
                onChange={(e) => setBgHex(e.target.value)}
                className="w-full h-10 bg-chocobo-light border border-chocobo-gold rounded p-1"
              />
            </div>
          </div>

          {/* Series Builder */}
          <div className="border-t border-chocobo-gold/30 pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-chocobo-gold uppercase tracking-wide">
                Series / Variants (1 or More)
              </h3>
              <button
                type="button"
                onClick={() =>
                  setSeriesDrafts((prev) => [
                    ...prev,
                    { name: '', slug: '', serialMin: '1', serialMax: '500' },
                  ])
                }
                className="text-xs bg-chocobo-gold/20 border border-chocobo-gold text-chocobo-gold px-2.5 py-1 rounded hover:bg-chocobo-gold hover:text-chocobo-dark font-bold"
              >
                + Add Series
              </button>
            </div>

            {seriesDrafts.map((s, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                <div className="sm:col-span-5">
                  <label className="block text-[11px] text-chocobo-light/75 mb-1">
                    Series Name
                  </label>
                  <input
                    type="text"
                    required
                    value={s.name}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSeriesDrafts((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, name: val, slug: slugify(val) } : row
                        )
                      );
                    }}
                    placeholder="e.g., Elven Sol Ring"
                    className="w-full bg-chocobo-light text-chocobo-dark border border-chocobo-gold rounded py-1.5 px-2.5 text-sm"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] text-chocobo-light/75 mb-1">Slug</label>
                  <input
                    type="text"
                    required
                    value={s.slug}
                    onChange={(e) => {
                      const val = slugify(e.target.value);
                      setSeriesDrafts((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, slug: val } : row))
                      );
                    }}
                    placeholder="elven-sol-ring"
                    className="w-full bg-chocobo-light text-chocobo-dark border border-chocobo-gold rounded py-1.5 px-2.5 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-chocobo-light/75 mb-1">Max #</label>
                  <input
                    type="number"
                    min="1"
                    max="100000"
                    required
                    value={s.serialMax}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSeriesDrafts((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, serialMax: val } : row))
                      );
                    }}
                    className="w-full bg-chocobo-light text-chocobo-dark border border-chocobo-gold rounded py-1.5 px-2.5 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  {seriesDrafts.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSeriesDrafts((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="w-full text-xs border border-red-500/70 text-red-300 hover:bg-red-900/40 rounded py-2"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full bg-chocobo-gold hover:bg-yellow-400 disabled:opacity-60 text-chocobo-dark font-bold py-2.5 px-4 rounded transition-colors"
          >
            {saving ? 'Creating Tracker...' : 'Create Tracker'}
          </button>
        </form>
      </section>
    </div>
  );
}
