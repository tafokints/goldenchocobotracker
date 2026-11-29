import type { GradingInfo, GradingSubgrades } from './types';

export const COMMON_GRADE_LABELS = [
  'Pristine 10',
  'Black Label 10',
  'Gold Label 10',
  'Gem Mint 10',
  'Gem Mint 9.5',
  'Perfect 10',
  'MBA Gold Diamond',
  'MBA Black Diamond',
  'MBA Silver Diamond',
] as const;

export const SUBGRADE_LABELS: ReadonlyArray<{
  key: keyof GradingSubgrades;
  label: string;
  short: string;
}> = [
  { key: 'centering', label: 'Centering', short: 'C' },
  { key: 'corners', label: 'Corners', short: 'Co' },
  { key: 'edges', label: 'Edges', short: 'E' },
  { key: 'surface', label: 'Surface', short: 'S' },
];

export type GradingDisplayInput = Pick<GradingInfo, 'service' | 'grade'> & {
  gradeLabel?: string | null;
};

const INLINE_TIER_RE =
  /^(pristine|black label|gold label|gem mint|mint|perfect|pristine black label|pristine gold label)$/i;

/**
 * Formats BGS/CGC subgrades into a labeled breakdown string (e.g. "C 9.5 · Co 10 · E 9 · S 10").
 */
export function formatSubgrades(subgrades?: GradingSubgrades | null): string | null {
  if (!subgrades) return null;
  const parts: string[] = [];
  for (const item of SUBGRADE_LABELS) {
    const val = subgrades[item.key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      parts.push(`${item.short} ${val}`);
    }
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * Formats BGS/CGC subgrades into a compact slash string when all four are present
 * (e.g. "10 / 10 / 10 / 10"), or falls back to labeled short form when partial.
 */
export function formatSubgradesCompact(subgrades?: GradingSubgrades | null): string | null {
  if (!subgrades) return null;
  const values = SUBGRADE_LABELS.map((item) => subgrades[item.key]);
  if (values.every((v): v is number => typeof v === 'number' && Number.isFinite(v))) {
    return values.join(' / ');
  }
  return formatSubgrades(subgrades);
}

/**
 * Formats a compact slab badge for dense 1-N matrix/wall tiles without losing prestige tiers.
 *
 * Examples:
 * - BGS 10 Black Label 10   -> "BGS BL 10"
 * - BGS 10 Pristine 10      -> "BGS P10"
 * - CGC 10 Pristine 10      -> "CGC P10"
 * - BGS 9.5 Gem Mint 9.5    -> "BGS 9.5"
 * - PSA 10 Gem Mint 10      -> "PSA 10"
 * - PSA 10 MBA Gold Diamond -> "PSA 10 MBA"
 */
export function formatMatrixGradeShort(grading: GradingDisplayInput | null | undefined): string {
  if (!grading) return '';

  const rawService = grading.service.trim().toUpperCase();
  const service = rawService === 'BECKETT' ? 'BGS' : rawService;
  const gradeStr = String(grading.grade);
  const label = grading.gradeLabel?.trim().toLowerCase() ?? '';

  if (label.includes('black label')) {
    return service ? `${service} BL ${gradeStr}` : `BL ${gradeStr}`;
  }
  if (label.includes('pristine')) {
    return service ? `${service} P${gradeStr}` : `P${gradeStr}`;
  }
  if (label.includes('gold label')) {
    return service ? `${service} GL ${gradeStr}` : `GL ${gradeStr}`;
  }
  if (label.includes('perfect')) {
    return service ? `${service} PF${gradeStr}` : `PF${gradeStr}`;
  }
  if (label.includes('mba')) {
    return service ? `${service} ${gradeStr} MBA` : `${gradeStr} MBA`;
  }

  return service ? `${service} ${gradeStr}` : gradeStr;
}

/**
 * Formats a card's grading info into a collector-friendly display label.
 *
 * Examples:
 * - { service: 'CGC', grade: 10, gradeLabel: 'Pristine 10' }      -> "CGC Pristine 10"
 * - { service: 'CGC', grade: 10, gradeLabel: 'Pristine' }         -> "CGC Pristine 10"
 * - { service: 'BGS', grade: 10, gradeLabel: 'Black Label 10' }   -> "BGS Black Label 10"
 * - { service: 'PSA', grade: 10, gradeLabel: 'MBA Gold Diamond' } -> "PSA 10 · MBA Gold Diamond"
 * - { service: 'PSA', grade: 8 }                                  -> "PSA 8"
 */
export function formatGradingDisplay(grading: GradingDisplayInput | null | undefined): string {
  if (!grading) return '';

  const service = grading.service.trim();
  const gradeStr = String(grading.grade);
  const base = service ? `${service} ${gradeStr}` : gradeStr;

  const rawLabel = grading.gradeLabel?.trim();
  if (!rawLabel) {
    return base;
  }

  // Avoid repeating the grading service if a user typed it into gradeLabel (e.g. "CGC Pristine 10")
  let label = rawLabel;
  if (service) {
    const escapedService = service.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    label = label.replace(new RegExp(`^${escapedService}\\s+`, 'i'), '').trim();
    if (!label) {
      return base;
    }
  }

  // If the label already includes the numeric grade (e.g. "Pristine 10", "Black Label 10", "Gem Mint 10"),
  // display as "<Service> <Label>" without repeating the grade number.
  const escapedGrade = gradeStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const containsGrade = new RegExp(`(^|\\s)${escapedGrade}($|\\s|[^0-9.])`).test(label);
  if (containsGrade) {
    return service ? `${service} ${label}` : label;
  }

  // Known inline grade tier without the numeric grade (e.g. "Pristine", "Black Label", "Gem Mint")
  if (INLINE_TIER_RE.test(label)) {
    return service ? `${service} ${label} ${gradeStr}` : `${label} ${gradeStr}`;
  }

  // Secondary designation / authentication tier (e.g. "MBA Gold Diamond")
  return `${base} · ${label}`;
}
