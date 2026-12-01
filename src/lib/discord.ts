import type {
  ConsignmentInquiryType,
  DiscoveryKind,
  SubmissionPayload,
  SubmissionType,
} from '@/db/schema';
import { formatGradingDisplay, formatSubgrades } from '@/lib/grading';
import { getSiteUrl } from '@/lib/site-config';
import { DISCOVERY_KIND_LABELS, PULL_CHANNEL_LABELS } from '@/lib/types';

const DEFAULT_EMBED_COLOR = 0xd6a73d;

function parseHexColor(hex?: string | null, fallback = DEFAULT_EMBED_COLOR): number {
  if (!hex) return fallback;
  let clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    clean = clean
      .split('')
      .map((ch) => ch + ch)
      .join('');
  }
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return fallback;
  }
  return parseInt(clean, 16);
}

const TYPE_LABELS: Record<SubmissionType, string> = {
  new_find: 'New Pull / Discovery',
  price_sale: 'Reported Sale / Price',
  grading_update: 'Grading Update',
  photo_upload: 'Card Photo Upload',
  correction: 'Correction / Ownership Change',
};

export interface DiscordSubmissionNotification {
  submissionId: string;
  trackerName: string;
  seriesName: string;
  serialNumber: number;
  serialMax: number;
  submissionType: SubmissionType;
  payload: SubmissionPayload;
  proofUrl?: string | null;
  hasPhotoUpload: boolean;
  submitterHandle?: string | null;
}

/**
 * Fires a rich embed to a private Discord channel webhook when a community submission lands
 * in the moderation queue. Never throws so webhook issues never fail a valid submission.
 */
export async function notifyDiscordNewSubmission(
  info: DiscordSubmissionNotification
): Promise<boolean> {
  const webhookUrl = process.env.DISCORD_SUBMISSIONS_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    return false;
  }

  const padded = info.serialNumber
    .toString()
    .padStart(Math.max(2, info.serialMax.toString().length), '0');
  const queueUrl = `${getSiteUrl()}/admin/queue`;

  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    { name: 'Tracker', value: info.trackerName, inline: true },
    { name: 'Card', value: `${info.seriesName} #${padded}/${info.serialMax}`, inline: true },
    { name: 'Type', value: TYPE_LABELS[info.submissionType], inline: true },
  ];

  if (info.payload.discoveryKind) {
    fields.push({
      name: 'Discovery Kind',
      value: DISCOVERY_KIND_LABELS[info.payload.discoveryKind] || info.payload.discoveryKind,
      inline: true,
    });
  }
  if (info.payload.foundBy) {
    fields.push({ name: 'Found By', value: info.payload.foundBy, inline: true });
  }
  if (info.payload.dateFound) {
    fields.push({ name: 'Date Found', value: info.payload.dateFound, inline: true });
  }
  if (info.payload.pullChannel) {
    fields.push({
      name: 'Pull Channel',
      value: PULL_CHANNEL_LABELS[info.payload.pullChannel] || info.payload.pullChannel,
      inline: true,
    });
  }
  if (info.payload.region) {
    fields.push({ name: 'Region', value: info.payload.region, inline: true });
  }
  if (info.payload.price !== undefined) {
    fields.push({
      name: 'Reported Sale',
      value: `$${info.payload.price.toLocaleString()}${
        info.payload.saleDate ? ` (${info.payload.saleDate})` : ''
      }${info.payload.platform ? ` · ${info.payload.platform}` : ''}`,
      inline: true,
    });
  }
  if (info.payload.gradingService && info.payload.grade !== undefined) {
    const gradingText = formatGradingDisplay({
      service: info.payload.gradingService,
      grade: info.payload.grade,
      gradeLabel: info.payload.gradeLabel,
    });
    fields.push({
      name: 'Grading',
      value: `${gradingText}${info.payload.certNumber ? ` · Cert #${info.payload.certNumber}` : ''}`,
      inline: true,
    });
  } else if (info.payload.gradingService && info.payload.certNumber) {
    fields.push({
      name: 'Grading Cert',
      value: `${info.payload.gradingService}${
        info.payload.gradeLabel ? ` ${info.payload.gradeLabel}` : ''
      } · Cert #${info.payload.certNumber}`,
      inline: true,
    });
  }
  const formattedSubgrades = formatSubgrades(info.payload.subgrades);
  if (formattedSubgrades) {
    fields.push({ name: 'Subgrades', value: formattedSubgrades, inline: true });
  }
  if (info.payload.notes) {
    fields.push({ name: 'Notes', value: info.payload.notes.slice(0, 500), inline: false });
  }
  if (info.proofUrl) {
    fields.push({ name: 'Proof Link', value: info.proofUrl.slice(0, 500), inline: false });
  }
  if (info.payload.marketplaceUrl && info.payload.marketplaceUrl !== info.proofUrl) {
    fields.push({
      name: info.payload.marketplaceLabel ? `Marketplace (${info.payload.marketplaceLabel})` : 'Marketplace Link',
      value: info.payload.marketplaceUrl.slice(0, 500),
      inline: false,
    });
  }
  if (info.hasPhotoUpload) {
    fields.push({
      name: 'Uploaded Photo',
      value: 'Attached in R2 quarantine (preview inside Admin Queue)',
      inline: false,
    });
  }
  if (info.submitterHandle) {
    fields.push({ name: 'Submitted By', value: info.submitterHandle, inline: true });
  }

  fields.push({
    name: 'Review Action',
    value: `[Open Admin Moderation Queue](${queueUrl})`,
    inline: false,
  });

  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'Serial Tracker Bot',
        embeds: [
          {
            title: `New Submission: #${padded} (${TYPE_LABELS[info.submissionType]})`,
            url: queueUrl,
            color: 0xd6a73d,
            fields,
            footer: { text: `Submission ID: ${info.submissionId}` },
            timestamp: new Date().toISOString(),
          },
        ],
      }),
    });

    if (!response.ok) {
      console.error('Discord webhook returned non-OK status:', response.status);
      return false;
    }
    return true;
  } catch (error) {
    console.error('Failed to send Discord submission notification:', error);
    return false;
  }
}

export interface PublicMilestoneNotification {
  trackerSlug: string;
  trackerName: string;
  serialNumber: number;
  serialMax?: number;
  totalCards?: number;
  padWidth?: number;
  foundCount: number;
  submissionType: SubmissionType;
  discoveryKind?: DiscoveryKind;
  accentHex?: string;
  cardUrl?: string;
  foundBy?: string;
  price?: number;
  gradeLabel?: string;
  /** @deprecated Prefer `gradeLabel`; kept for backward compatibility */
  gradingLabel?: string;
}

function resolvePublicMilestoneTypeLabel(
  submissionType: SubmissionType,
  discoveryKind?: DiscoveryKind
): string {
  if (submissionType === 'new_find') {
    if (discoveryKind === 'first_sighting') return 'New Sighting';
    if (discoveryKind === 'completed_sale') return 'Reported Sale';
  }
  return TYPE_LABELS[submissionType];
}

/**
 * Optional public community Discord announcement fired when an admin approves a submission.
 * Never exposes submitter IPs or internal moderation notes.
 */
export async function notifyDiscordPublicMilestone(
  info: PublicMilestoneNotification
): Promise<boolean> {
  const webhookUrl = process.env.DISCORD_PUBLIC_ANNOUNCEMENTS_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    return false;
  }

  const serialMax = info.serialMax ?? info.totalCards ?? 77;
  const totalCards = info.totalCards ?? info.serialMax ?? 77;
  const padWidth = info.padWidth ?? Math.max(2, serialMax.toString().length);
  const padded = info.serialNumber.toString().padStart(padWidth, '0');
  const siteUrl = getSiteUrl();
  const cardUrl =
    info.cardUrl ||
    (info.trackerSlug === 'golden-chocobo'
      ? `${siteUrl}/card/${padded}`
      : `${siteUrl}/t/${info.trackerSlug}/card/${padded}`);

  const resolvedGradeLabel = info.gradeLabel || info.gradingLabel;
  const milestoneTypeLabel = resolvePublicMilestoneTypeLabel(
    info.submissionType,
    info.discoveryKind
  );
  const embedColor = parseHexColor(info.accentHex, DEFAULT_EMBED_COLOR);

  const details: string[] = [];
  if (info.foundBy) {
    const finderPrefix =
      info.discoveryKind === 'first_sighting'
        ? 'Sighted via'
        : info.discoveryKind === 'completed_sale'
          ? 'Seller / Source:'
          : 'Found by';
    details.push(`${finderPrefix} **${info.foundBy}**`);
  }
  if (typeof info.price === 'number') {
    details.push(`Reported sale: **$${info.price.toLocaleString()}**`);
  }
  if (resolvedGradeLabel) details.push(`Graded: **${resolvedGradeLabel}**`);

  const ogImageUrl =
    info.trackerSlug && info.trackerSlug !== 'golden-chocobo'
      ? `${siteUrl}/api/og?tracker=${encodeURIComponent(info.trackerSlug)}&card=${padded}`
      : `${siteUrl}/api/og?card=${padded}`;

  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: info.trackerName,
        embeds: [
          {
            title: `${info.trackerName} · ${milestoneTypeLabel}: #${padded}/${serialMax}`,
            url: cardUrl,
            description: details.join(' · ') || `Verified update published for #${padded}.`,
            color: embedColor,
            image: { url: ogImageUrl },
            footer: {
              text: `${info.trackerName} · ${info.foundCount}/${totalCards} Found (${((info.foundCount / Math.max(1, totalCards)) * 100).toFixed(1)}%)`,
            },
            timestamp: new Date().toISOString(),
          },
        ],
      }),
    });
    return res.ok;
  } catch (error) {
    console.error('Failed to send public Discord milestone:', error);
    return false;
  }
}

export interface DiscordConsignmentInquiryNotification {
  inquiryId: string;
  trackerName: string;
  trackerSlug: string;
  serialNumber?: number | null;
  inquiryType: ConsignmentInquiryType;
  cardCondition: string;
  estimatedValueBand?: string | null;
  contactHandle?: string | null;
  notes?: string | null;
}

const INQUIRY_TYPE_LABELS: Record<ConsignmentInquiryType, string> = {
  sell_consign: 'Sell / Consignment Quotes',
  grading_concierge: 'Grading Prep / Vault Guidance',
  insurance_dossier: 'Provenance & Comps Dossier',
};

function sanitizeDiscordFieldText(raw: string, maxLen: number): string {
  return raw
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/gi, '$1 ($2)')
    .replace(/@(everyone|here)/gi, '@\u200b$1')
    .trim()
    .slice(0, maxLen);
}

/**
 * Fires a private admin Discord alert when a collector requests consignment or grading options.
 * Intentionally omits raw email from Discord — view full contact inside `/admin/trackers`.
 */
export async function notifyDiscordConsignmentInquiry(
  info: DiscordConsignmentInquiryNotification
): Promise<boolean> {
  const webhookUrl = process.env.DISCORD_SUBMISSIONS_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    return false;
  }

  const adminUrl = `${getSiteUrl()}/admin/trackers#consignment-leads`;
  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    { name: 'Tracker', value: info.trackerName, inline: true },
    {
      name: 'Serial',
      value: info.serialNumber ? `#${info.serialNumber}` : 'Not specified',
      inline: true,
    },
    { name: 'Request Type', value: INQUIRY_TYPE_LABELS[info.inquiryType], inline: true },
    { name: 'Condition', value: sanitizeDiscordFieldText(info.cardCondition, 100), inline: true },
  ];

  if (info.estimatedValueBand) {
    fields.push({ name: 'Est. Value Band', value: info.estimatedValueBand, inline: true });
  }
  if (info.contactHandle) {
    fields.push({
      name: 'Handle',
      value: sanitizeDiscordFieldText(info.contactHandle, 80),
      inline: true,
    });
  }
  if (info.notes) {
    fields.push({
      name: 'Notes',
      value: sanitizeDiscordFieldText(info.notes, 400),
      inline: false,
    });
  }
  fields.push({
    name: 'Admin Inbox',
    value: `[View Private Contact & Respond](${adminUrl})`,
    inline: false,
  });

  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'Serialized Ledger Concierge',
        embeds: [
          {
            title: `New Concierge Lead: ${info.trackerName}${info.serialNumber ? ` #${info.serialNumber}` : ''}`,
            color: 0x10b981,
            fields,
            footer: { text: `Inquiry ID: ${info.inquiryId}` },
            timestamp: new Date().toISOString(),
          },
        ],
      }),
    });
    return res.ok;
  } catch (error) {
    console.error('Failed to send consignment inquiry Discord notification:', error);
    return false;
  }
}
