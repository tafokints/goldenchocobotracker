import { z } from 'zod';
import type { GradeSnapshot, GradingSubgrades } from '@/db/schema';
import { getGradingCertUrl } from '@/lib/grading-certs';
import { isoDateSchema, optionalSafeHttpUrlSchema, safeHttpUrlSchema } from '@/lib/validation';

export const MIN_FORM_FILL_MS = 2000;

/**
 * Server upload ceiling kept strictly under Vercel's 4.5 MB Serverless Function payload limit
 * so multipart overhead never triggers an opaque platform 413 HTML response.
 */
export const MAX_SUBMISSION_UPLOAD_BYTES = 4_200_000;

export const submissionTypeSchema = z.enum([
  'new_find',
  'price_sale',
  'grading_update',
  'photo_upload',
  'correction',
]);

export const discoveryKindSchema = z.enum(['original_pull', 'first_sighting', 'completed_sale']);

export const verificationTierSchema = z.enum([
  'photo_stamp_verified',
  'slab_cert_verified',
  'masked_op_confirmed',
  'community_claim',
]);

export const pullChannelValueSchema = z.enum([
  'lgs',
  'personal_box',
  'breaker',
  'retail',
  'gift_bundle',
  'unknown',
]);

const optionalShortText = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .optional()
    .transform((v) => (v ? v : undefined));

const optionalIsoDate = z
  .union([z.literal(''), isoDateSchema])
  .optional()
  .transform((v) => (v ? v : undefined));

const subgradeValueSchema = z
  .union([
    z.literal(''),
    z.null(),
    z.coerce
      .number()
      .finite('Subgrade must be a valid number')
      .min(1, 'Subgrade must be between 1 and 10')
      .max(10, 'Subgrade must be between 1 and 10')
      .refine((val) => Math.round(val * 2) === val * 2, {
        message: 'Subgrades must use 0.5 increments (e.g., 9.5 or 10)',
      }),
  ])
  .optional()
  .transform((v) => (typeof v === 'number' ? v : undefined));

const subgradesRawObjectSchema = z
  .object({
    centering: subgradeValueSchema,
    corners: subgradeValueSchema,
    edges: subgradeValueSchema,
    surface: subgradeValueSchema,
  })
  .transform((val): GradingSubgrades | undefined => {
    const cleaned: GradingSubgrades = {};
    if (val.centering !== undefined) cleaned.centering = val.centering;
    if (val.corners !== undefined) cleaned.corners = val.corners;
    if (val.edges !== undefined) cleaned.edges = val.edges;
    if (val.surface !== undefined) cleaned.surface = val.surface;
    return Object.keys(cleaned).length > 0 ? cleaned : undefined;
  });

export const subgradesSchema = z.preprocess((raw) => {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}, subgradesRawObjectSchema.optional());

export const gradeSnapshotSchema = z.object({
  service: z.string().trim().min(1).max(40),
  grade: z.coerce.number().finite().min(0).max(10),
  gradeLabel: optionalShortText(60),
});

const optionalGradeAtSaleSchema = z.preprocess((raw) => {
  if (raw === undefined || raw === '') return undefined;
  if (raw === null || raw === 'RAW') return null;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}, z.union([z.null(), gradeSnapshotSchema]).optional());

export const publicSubmissionSchema = z
  .object({
    trackerSlug: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[a-z0-9-]+$/)
      .default('golden-chocobo'),
    seriesSlug: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[a-z0-9-]+$/)
      .optional(),
    serialNumber: z.coerce.number().int().min(1).max(100_000),
    submissionType: submissionTypeSchema,
    proofUrl: optionalSafeHttpUrlSchema,
    submitterHandle: optionalShortText(80),
    hasPhotoUpload: z.boolean().default(false),
    // Anti-bot fields
    honeypot: z.string().optional().default(''),
    formStartedAt: z.coerce.number().optional(),
    turnstileToken: z.string().optional(),
    // Discovery / Sighting fields
    discoveryKind: z
      .union([z.literal(''), discoveryKindSchema])
      .optional()
      .transform((v) => (v ? v : undefined)),
    foundBy: optionalShortText(120),
    dateFound: optionalIsoDate,
    pullChannel: z
      .union([z.literal(''), pullChannelValueSchema])
      .optional()
      .transform((v) => (v ? v : undefined)),
    region: optionalShortText(60),
    sourceUrl: optionalSafeHttpUrlSchema,
    marketplaceUrl: optionalSafeHttpUrlSchema,
    marketplaceLabel: optionalShortText(60),
    // Sale fields (standalone `price_sale` or bundled on `new_find`)
    price: z
      .union([z.literal(''), z.coerce.number().finite().min(0).max(10_000_000)])
      .optional()
      .transform((v) => (typeof v === 'number' ? v : undefined)),
    saleDate: optionalIsoDate,
    priceDate: optionalIsoDate,
    platform: optionalShortText(60),
    soldBy: optionalShortText(120),
    soldTo: optionalShortText(120),
    gradeAtSale: optionalGradeAtSaleSchema,
    // Grading fields (standalone `grading_update` or bundled on `new_find`)
    gradingService: optionalShortText(40),
    grade: z
      .union([z.literal(''), z.coerce.number().finite().min(0).max(10)])
      .optional()
      .transform((v) => (typeof v === 'number' ? v : undefined)),
    gradeLabel: optionalShortText(60),
    certNumber: optionalShortText(40),
    dateGraded: optionalIsoDate,
    subgrades: subgradesSchema,
    notes: optionalShortText(1000),
  })
  .superRefine((data, ctx) => {
    const hasCertProof = Boolean(getGradingCertUrl(data.gradingService, data.certNumber));
    const hasProof = Boolean(
      data.proofUrl ||
        data.sourceUrl ||
        data.marketplaceUrl ||
        data.hasPhotoUpload ||
        hasCertProof
    );
    if (!hasProof) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['proofUrl'],
        message:
          'Please provide a proof link (https://...), upload a proof photo, or include a valid grading cert #.',
      });
    }

    const effectiveSaleDate = data.saleDate ?? data.priceDate;

    switch (data.submissionType) {
      case 'new_find': {
        const allowAnonymousSighting =
          data.discoveryKind === 'first_sighting' || data.discoveryKind === 'completed_sale';
        if (!allowAnonymousSighting) {
          if (!data.foundBy) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['foundBy'],
              message: 'Finder name or handle is required for a new pack pull.',
            });
          }
          if (!data.dateFound) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['dateFound'],
              message: 'Discovery date is required.',
            });
          }
        }
        if ((data.grade !== undefined || data.subgrades) && !data.gradingService) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['gradingService'],
            message: 'Grading service (PSA, BGS, CGC, TAG, or SGC) is required when adding a grade.',
          });
        }
        break;
      }
      case 'price_sale':
        if (data.price === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['price'],
            message: 'Sale price is required.',
          });
        }
        if (!effectiveSaleDate) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['saleDate'],
            message: 'Sale date is required.',
          });
        }
        break;
      case 'grading_update':
        if (!data.gradingService) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['gradingService'],
            message: 'Grading service (e.g., PSA, BGS, CGC) is required.',
          });
        }
        if (data.grade === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['grade'],
            message: 'Numeric grade (0–10) is required.',
          });
        }
        break;
      case 'photo_upload':
        if (!data.hasPhotoUpload) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['hasPhotoUpload'],
            message: 'Please attach a photo for a photo upload submission.',
          });
        }
        break;
      case 'correction':
        if (!data.notes) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['notes'],
            message: 'Please describe the correction or ownership change.',
          });
        }
        break;
    }
  })
  .transform((data) => {
    const effectiveSaleDate = data.saleDate ?? data.priceDate;
    const isSightingOrSale =
      data.submissionType === 'new_find' &&
      (data.discoveryKind === 'first_sighting' || data.discoveryKind === 'completed_sale');

    const resolvedDateFound =
      data.dateFound ??
      (isSightingOrSale
        ? effectiveSaleDate ?? new Date().toISOString().split('T')[0]
        : undefined);

    const resolvedSaleDate =
      effectiveSaleDate ??
      (data.submissionType === 'new_find' && data.price !== undefined
        ? resolvedDateFound ?? new Date().toISOString().split('T')[0]
        : undefined);

    return {
      ...data,
      dateFound: resolvedDateFound,
      saleDate: resolvedSaleDate,
      priceDate: resolvedSaleDate,
    };
  });

export function isBotSubmission(input: {
  honeypot?: string;
  formStartedAt?: number;
  nowMs?: number;
}): { blocked: boolean; reason?: string } {
  if (input.honeypot && input.honeypot.trim().length > 0) {
    return { blocked: true, reason: 'honeypot' };
  }

  if (typeof input.formStartedAt === 'number' && Number.isFinite(input.formStartedAt)) {
    const elapsed = (input.nowMs ?? Date.now()) - input.formStartedAt;
    if (elapsed < MIN_FORM_FILL_MS) {
      return { blocked: true, reason: 'too_fast' };
    }
  }

  return { blocked: false };
}

const nullableOverrideText = (maxLen: number) =>
  z
    .union([z.null(), z.string().trim().max(maxLen)])
    .optional()
    .transform((v) => {
      if (v === null) return null;
      if (v === undefined || v === '') return undefined;
      return v;
    });

const nullableOverrideDate = z
  .union([z.null(), z.literal(''), isoDateSchema])
  .optional()
  .transform((v) => {
    if (v === null) return null;
    if (v === undefined || v === '') return undefined;
    return v;
  });

const nullableOverrideUrl = z
  .union([z.null(), z.literal(''), safeHttpUrlSchema])
  .optional()
  .transform((v) => {
    if (v === null) return null;
    if (v === undefined || v === '') return undefined;
    return v;
  });

const nullableOverrideNumber = (min: number, max: number) =>
  z
    .union([z.null(), z.literal(''), z.coerce.number().finite().min(min).max(max)])
    .optional()
    .transform((v) => {
      if (v === null) return null;
      if (typeof v === 'number') return v;
      return undefined;
    });

export const reviewSubmissionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  reviewNote: optionalShortText(500),
  /** Optional admin edits applied before approval; explicit `null` clears a submitted value. */
  overrides: z
    .object({
      foundBy: nullableOverrideText(120),
      dateFound: nullableOverrideDate,
      discoveryKind: z
        .union([z.null(), z.literal(''), discoveryKindSchema])
        .optional()
        .transform((v) => (v === null ? null : v ? v : undefined)),
      verificationTier: z
        .union([z.null(), z.literal(''), verificationTierSchema])
        .optional()
        .transform((v) => (v === null ? null : v ? v : undefined)),
      pullChannel: z
        .union([z.null(), z.literal(''), pullChannelValueSchema])
        .optional()
        .transform((v) => (v === null ? null : v ? v : undefined)),
      region: nullableOverrideText(60),
      sourceUrl: nullableOverrideUrl,
      marketplaceUrl: nullableOverrideUrl,
      marketplaceLabel: nullableOverrideText(60),
      price: nullableOverrideNumber(0, 10_000_000),
      saleDate: nullableOverrideDate,
      platform: nullableOverrideText(60),
      soldBy: nullableOverrideText(120),
      soldTo: nullableOverrideText(120),
      gradeAtSale: z.union([z.null(), gradeSnapshotSchema]).optional(),
      gradingService: nullableOverrideText(40),
      grade: nullableOverrideNumber(0, 10),
      gradeLabel: nullableOverrideText(60),
      certNumber: nullableOverrideText(40),
      dateGraded: nullableOverrideDate,
      subgrades: z.union([z.null(), subgradesRawObjectSchema]).optional(),
      notes: nullableOverrideText(1000),
    })
    .optional(),
});

export interface ModerationOverrideDraft {
  foundBy: string;
  dateFound: string;
  discoveryKind: string;
  verificationTier: string;
  pullChannel: string;
  region: string;
  sourceUrl: string;
  marketplaceUrl: string;
  marketplaceLabel: string;
  price: string;
  saleDate: string;
  platform: string;
  soldBy: string;
  soldTo: string;
  soldRaw: boolean;
  gradingService: string;
  grade: string;
  gradeLabel: string;
  certNumber: string;
  dateGraded: string;
  subgradeCentering: string;
  subgradeCorners: string;
  subgradeEdges: string;
  subgradeSurface: string;
  notes: string;
}

function diffStringField(
  draftValue: string,
  originalValue?: string | null
): string | null | undefined {
  const next = draftValue.trim();
  const prev = (originalValue ?? '').trim();
  if (next === prev) return undefined;
  if (next === '' && prev !== '') return null;
  return next || undefined;
}

function diffNumberField(
  draftValue: string,
  originalValue?: number | null
): number | null | undefined {
  const next = draftValue.trim();
  const hadOriginal = originalValue !== undefined && originalValue !== null;
  if (next === '') {
    return hadOriginal ? null : undefined;
  }
  const parsed = Number(next);
  if (!Number.isFinite(parsed)) return undefined;
  if (hadOriginal && parsed === originalValue) return undefined;
  return parsed;
}

function parseSubgradesDraft(draft: ModerationOverrideDraft): GradingSubgrades | null {
  const out: GradingSubgrades = {};
  const entries: Array<[keyof GradingSubgrades, string]> = [
    ['centering', draft.subgradeCentering],
    ['corners', draft.subgradeCorners],
    ['edges', draft.subgradeEdges],
    ['surface', draft.subgradeSurface],
  ];
  for (const [key, raw] of entries) {
    const trimmed = raw.trim();
    if (trimmed === '') continue;
    const num = Number(trimmed);
    if (Number.isFinite(num)) {
      out[key] = num;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

function subgradesEqual(a?: GradingSubgrades | null, b?: GradingSubgrades | null): boolean {
  const keys: Array<keyof GradingSubgrades> = ['centering', 'corners', 'edges', 'surface'];
  return keys.every((k) => (a?.[k] ?? undefined) === (b?.[k] ?? undefined));
}

export function createModerationDraftFromPayload(
  p: {
    foundBy?: string;
    dateFound?: string;
    discoveryKind?: string;
    verificationTier?: string;
    pullChannel?: string;
    region?: string;
    sourceUrl?: string;
    marketplaceUrl?: string;
    marketplaceLabel?: string;
    price?: number;
    saleDate?: string;
    platform?: string;
    soldBy?: string;
    soldTo?: string;
    gradeAtSale?: GradeSnapshot | null;
    gradingService?: string;
    grade?: number;
    gradeLabel?: string;
    certNumber?: string;
    dateGraded?: string;
    subgrades?: GradingSubgrades;
    notes?: string;
  }
): ModerationOverrideDraft {
  return {
    foundBy: p.foundBy || '',
    dateFound: p.dateFound || '',
    discoveryKind: p.discoveryKind || '',
    verificationTier: p.verificationTier || '',
    pullChannel: p.pullChannel || '',
    region: p.region || '',
    sourceUrl: p.sourceUrl || '',
    marketplaceUrl: p.marketplaceUrl || '',
    marketplaceLabel: p.marketplaceLabel || '',
    price: p.price !== undefined ? String(p.price) : '',
    saleDate: p.saleDate || '',
    platform: p.platform || '',
    soldBy: p.soldBy || '',
    soldTo: p.soldTo || '',
    soldRaw: p.gradeAtSale === null,
    gradingService: p.gradingService || '',
    grade: p.grade !== undefined ? String(p.grade) : '',
    gradeLabel: p.gradeLabel || '',
    certNumber: p.certNumber || '',
    dateGraded: p.dateGraded || '',
    subgradeCentering: p.subgrades?.centering !== undefined ? String(p.subgrades.centering) : '',
    subgradeCorners: p.subgrades?.corners !== undefined ? String(p.subgrades.corners) : '',
    subgradeEdges: p.subgrades?.edges !== undefined ? String(p.subgrades.edges) : '',
    subgradeSurface: p.subgrades?.surface !== undefined ? String(p.subgrades.surface) : '',
    notes: p.notes || '',
  };
}

/**
 * Builds a sparse moderator override payload comparing edited draft inputs against the original
 * submission payload. Unchanged fields remain `undefined`; explicitly cleared fields send `null`
 * so `JSON.stringify` preserves the clear instruction.
 */
export function buildModerationOverridesPayload(
  draft: ModerationOverrideDraft,
  original: {
    foundBy?: string;
    dateFound?: string;
    discoveryKind?: string;
    verificationTier?: string;
    pullChannel?: string;
    region?: string;
    sourceUrl?: string;
    marketplaceUrl?: string;
    marketplaceLabel?: string;
    price?: number;
    saleDate?: string;
    platform?: string;
    soldBy?: string;
    soldTo?: string;
    gradeAtSale?: GradeSnapshot | null;
    gradingService?: string;
    grade?: number;
    gradeLabel?: string;
    certNumber?: string;
    dateGraded?: string;
    subgrades?: GradingSubgrades;
    notes?: string;
  } = {}
): Record<string, unknown> {
  const nextSubgrades = parseSubgradesDraft(draft);
  const hadSubgrades = Boolean(
    original.subgrades &&
      Object.values(original.subgrades).some((v) => typeof v === 'number' && Number.isFinite(v))
  );

  let subgradesOverride: GradingSubgrades | null | undefined = undefined;
  if (!subgradesEqual(nextSubgrades, original.subgrades)) {
    if (nextSubgrades === null) {
      subgradesOverride = hadSubgrades ? null : undefined;
    } else {
      subgradesOverride = nextSubgrades;
    }
  }

  let gradeAtSaleOverride: GradeSnapshot | null | undefined = undefined;
  if (draft.soldRaw) {
    if (original.gradeAtSale !== null) {
      gradeAtSaleOverride = null;
    }
  } else if (original.gradeAtSale === null) {
    const parsedGrade = Number(draft.grade.trim());
    if (draft.gradingService.trim() && draft.grade.trim() !== '' && Number.isFinite(parsedGrade)) {
      gradeAtSaleOverride = {
        service: draft.gradingService.trim(),
        grade: parsedGrade,
        gradeLabel: draft.gradeLabel.trim() || undefined,
      };
    }
  }

  return {
    foundBy: diffStringField(draft.foundBy, original.foundBy),
    dateFound: diffStringField(draft.dateFound, original.dateFound),
    discoveryKind: diffStringField(draft.discoveryKind, original.discoveryKind),
    verificationTier: diffStringField(draft.verificationTier, original.verificationTier),
    pullChannel: diffStringField(draft.pullChannel, original.pullChannel),
    region: diffStringField(draft.region, original.region),
    sourceUrl: diffStringField(draft.sourceUrl, original.sourceUrl),
    marketplaceUrl: diffStringField(draft.marketplaceUrl, original.marketplaceUrl),
    marketplaceLabel: diffStringField(draft.marketplaceLabel, original.marketplaceLabel),
    price: diffNumberField(draft.price, original.price),
    saleDate: diffStringField(draft.saleDate, original.saleDate),
    platform: diffStringField(draft.platform, original.platform),
    soldBy: diffStringField(draft.soldBy, original.soldBy),
    soldTo: diffStringField(draft.soldTo, original.soldTo),
    gradeAtSale: gradeAtSaleOverride,
    gradingService: diffStringField(draft.gradingService, original.gradingService),
    grade: diffNumberField(draft.grade, original.grade),
    gradeLabel: diffStringField(draft.gradeLabel, original.gradeLabel),
    certNumber: diffStringField(draft.certNumber, original.certNumber),
    dateGraded: diffStringField(draft.dateGraded, original.dateGraded),
    subgrades: subgradesOverride,
    notes: diffStringField(draft.notes, original.notes),
  };
}
