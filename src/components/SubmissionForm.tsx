'use client';

import Link from 'next/link';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { DiscoveryKind, GradingSubgrades, SubmissionType } from '@/db/schema';
import {
  COMMON_GRADE_LABELS,
  formatGradingDisplay,
  formatSubgrades,
  formatSubgradesCompact,
} from '@/lib/grading';
import { getGradingCertUrl } from '@/lib/grading-certs';
import { MAX_SUBMISSION_UPLOAD_BYTES } from '@/lib/submission-validation';
import { DISCOVERY_KIND_LABELS } from '@/lib/types';
import ConsignmentQuoteButton from './ConsignmentQuoteModal';
import TurnstileWidget from './TurnstileWidget';

interface SubmissionFormProps {
  trackerSlug: string;
  seriesSlug?: string;
  serialMin: number;
  serialMax: number;
  seriesName: string;
  initialSerial?: number;
  initialType?: SubmissionType;
  hasExplicitType?: boolean;
  cardHrefPrefix?: string;
  turnstileSiteKey?: string;
  turnstileMissingInProd?: boolean;
  uploadsEnabled: boolean;
  submissionsReady: boolean;
}

interface LiveCardContext {
  found: boolean;
  name: string;
  paddedId: string;
  foundBy: string | null;
  dateFound: string | null;
  discoveryKind?: DiscoveryKind | null;
  price: number | null;
  priceDate: string | null;
  grading: {
    service: string;
    grade: number;
    gradeLabel: string | null;
    certNumber: string | null;
    dateGraded: string | null;
    subgrades: GradingSubgrades | null;
  } | null;
  subgrades?: GradingSubgrades | null;
  hasPhoto: boolean;
  hasPendingSubmission: boolean;
}

interface SubmissionReceipt {
  submissionId: string;
  serialNumber: number;
  paddedSerial: string;
  submissionType: SubmissionType;
  summaryItems: string[];
  message: string;
}

const SUBMISSION_TYPES: Array<{ value: SubmissionType; label: string; hint: string }> = [
  {
    value: 'new_find',
    label: 'Report Discovery / Sighting',
    hint: 'Pack pull, marketplace sighting, or completed sale (optionally with sale & grading)',
  },
  {
    value: 'price_sale',
    label: 'Reported Sale / Price',
    hint: 'Log a completed public or private realized sale',
  },
  {
    value: 'grading_update',
    label: 'Grading Update',
    hint: 'Add PSA, BGS, CGC, TAG, or SGC grade, subgrades & cert #',
  },
  {
    value: 'photo_upload',
    label: 'Card Photo Upload',
    hint: 'Submit a clear photo of the card or slab',
  },
  {
    value: 'correction',
    label: 'Correction / Ownership Change',
    hint: 'Fix a typo, broken link, or report a transfer',
  },
];

const DISCOVERY_KIND_OPTIONS: Array<{
  value: DiscoveryKind;
  label: string;
  description: string;
}> = [
  {
    value: 'original_pull',
    label: 'Pack Pull',
    description: 'Known finder & pull date',
  },
  {
    value: 'first_sighting',
    label: 'Marketplace Sighting',
    description: 'Spotted online / slabbed (finder optional)',
  },
  {
    value: 'completed_sale',
    label: 'Completed Sale',
    description: 'First seen via sold comp (finder optional)',
  },
];

const TARGET_PHOTO_MAX_DIMENSION = 1600;
const TARGET_PHOTO_MAX_BYTES = 1_500_000;

const INPUT_CLASS =
  'w-full bg-chocobo-recessed text-chocobo-light placeholder:text-chocobo-muted/65 border border-chocobo-gold/30 focus:outline-none focus:border-chocobo-gold rounded py-2.5 px-3';

const COMPACT_INPUT_CLASS =
  'w-full bg-chocobo-recessed text-chocobo-light placeholder:text-chocobo-muted/65 border border-chocobo-gold/30 focus:outline-none focus:border-chocobo-gold rounded py-2 px-3 text-base sm:text-sm';

function filterGradeLabelsForNumericGrade(gradeStr: string): string[] {
  const numeric = parseFloat(gradeStr);
  if (!Number.isFinite(numeric)) {
    return [...COMMON_GRADE_LABELS];
  }

  return COMMON_GRADE_LABELS.filter((label) => {
    if (/\b10\b/.test(label)) {
      return numeric === 10;
    }
    if (/\b9\.5\b/.test(label)) {
      return numeric === 9.5;
    }
    return true;
  });
}

function isGradeLabelIncompatible(gradeStr: string, label: string): boolean {
  const trimmed = label.trim();
  if (!trimmed) return false;
  const numeric = parseFloat(gradeStr);
  if (!Number.isFinite(numeric)) return false;
  if (numeric < 10 && /\b10\b/.test(trimmed)) return true;
  if (numeric !== 9.5 && /\b9\.5\b/.test(trimmed)) return true;
  return false;
}

function formatByteSize(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to decode image'));
    };
    img.src = url;
  });
}

/**
 * Compresses and resizes an image client-side to <= 1600px WebP (or JPEG fallback)
 * targeting < 1.5 MB so mobile camera uploads never hit Vercel's 4.5 MB 413 limit.
 */
async function compressImageClientSide(file: File): Promise<File> {
  let width = 0;
  let height = 0;
  let drawSource: CanvasImageSource;
  let bitmap: ImageBitmap | null = null;

  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
      drawSource = bitmap;
    } else {
      const img = await loadImageElement(file);
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
      drawSource = img;
    }

    if (width <= 0 || height <= 0) {
      return file;
    }

    const scale = Math.min(1, TARGET_PHOTO_MAX_DIMENSION / Math.max(width, height));
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.drawImage(drawSource, 0, 0, targetWidth, targetHeight);

    const qualitySteps = [0.84, 0.74, 0.64, 0.52];
    let bestBlob: Blob | null = null;

    // Try WebP first, fall back to JPEG if browser lacks WebP canvas export
    const testWebp = await canvasToBlob(canvas, 'image/webp', 0.84);
    const preferredMime =
      testWebp && testWebp.type === 'image/webp' ? 'image/webp' : 'image/jpeg';

    if (testWebp && testWebp.type === 'image/webp' && testWebp.size <= TARGET_PHOTO_MAX_BYTES) {
      bestBlob = testWebp;
    } else {
      for (const quality of qualitySteps) {
        const candidate = await canvasToBlob(canvas, preferredMime, quality);
        if (!candidate) continue;
        bestBlob = candidate;
        if (candidate.size <= TARGET_PHOTO_MAX_BYTES) break;
      }
    }

    if (!bestBlob) return file;

    const ext = bestBlob.type === 'image/webp' ? 'webp' : 'jpg';
    const stem = file.name.replace(/\.[^.]+$/, '') || 'card-proof';
    return new File([bestBlob], `${stem}.${ext}`, {
      type: bestBlob.type,
      lastModified: Date.now(),
    });
  } finally {
    if (bitmap) {
      bitmap.close();
    }
  }
}

export default function SubmissionForm({
  trackerSlug,
  seriesSlug,
  serialMin,
  serialMax,
  seriesName,
  initialSerial,
  initialType = 'new_find',
  hasExplicitType,
  cardHrefPrefix,
  turnstileSiteKey,
  turnstileMissingInProd = false,
  uploadsEnabled,
  submissionsReady,
}: SubmissionFormProps) {
  const [submissionType, setSubmissionType] = useState<SubmissionType>(initialType);
  const [serialNumber, setSerialNumber] = useState(
    initialSerial && initialSerial >= serialMin && initialSerial <= serialMax
      ? String(initialSerial)
      : ''
  );
  const [proofUrl, setProofUrl] = useState('');
  const [submitterHandle, setSubmitterHandle] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoLightboxOpen, setPhotoLightboxOpen] = useState(false);
  const [compressingPhoto, setCompressingPhoto] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [formStartedAt, setFormStartedAt] = useState(() => Date.now());

  // Discovery / Smart Sighting fields
  const [discoveryKind, setDiscoveryKind] = useState<DiscoveryKind>('original_pull');
  const [includeSale, setIncludeSale] = useState(false);
  const [includeGrading, setIncludeGrading] = useState(false);

  const [foundBy, setFoundBy] = useState('');
  const [dateFound, setDateFound] = useState('');
  const [pullChannel, setPullChannel] = useState('');
  const [region, setRegion] = useState('');

  // Sale fields
  const [price, setPrice] = useState('');
  const [saleDate, setSaleDate] = useState('');
  const [platform, setPlatform] = useState('');
  const [marketplaceUrl, setMarketplaceUrl] = useState('');
  const [soldBy, setSoldBy] = useState('');
  const [soldTo, setSoldTo] = useState('');
  const [soldRaw, setSoldRaw] = useState(false);

  // Grading fields
  const [gradingService, setGradingService] = useState('PSA');
  const [grade, setGrade] = useState('');
  const [gradeLabel, setGradeLabel] = useState('');
  const [certNumber, setCertNumber] = useState('');
  const [dateGraded, setDateGraded] = useState('');
  const [subCentering, setSubCentering] = useState('');
  const [subCorners, setSubCorners] = useState('');
  const [subEdges, setSubEdges] = useState('');
  const [subSurface, setSubSurface] = useState('');

  const [notes, setNotes] = useState('');

  // Live Card Context state
  const [cardContext, setCardContext] = useState<LiveCardContext | null>(null);
  const [loadingContext, setLoadingContext] = useState(false);
  const [autoSwitchedNotice, setAutoSwitchedNotice] = useState(false);
  const userSelectedTypeRef = useRef(Boolean(hasExplicitType));
  const autoSwitchedForSerialRef = useRef<number | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);
  const [receipt, setReceipt] = useState<SubmissionReceipt | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const padWidth = Math.max(2, serialMax.toString().length);
  const serialCount = serialMax - serialMin + 1;
  const resolvedCardHrefPrefix =
    cardHrefPrefix || (trackerSlug === 'golden-chocobo' ? '/card' : `/t/${trackerSlug}/card`);

  // Detect explicit `?type=` on initial mount if prop was omitted (e.g. legacy `/submit` page)
  useEffect(() => {
    if (hasExplicitType === undefined && typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.has('type')) {
        userSelectedTypeRef.current = true;
      }
    }
  }, [hasExplicitType]);

  // Revoke photo preview object URL cleanly when photo changes or component unmounts
  useEffect(() => {
    if (!photoFile) {
      setPhotoPreviewUrl(null);
      setPhotoLightboxOpen(false);
      return;
    }
    const url = URL.createObjectURL(photoFile);
    setPhotoPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  // Allow Escape key to dismiss the full-scale photo preview modal
  useEffect(() => {
    if (!photoLightboxOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPhotoLightboxOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [photoLightboxOpen]);

  // Fetch live ledger context whenever a valid serial number is selected
  useEffect(() => {
    const parsed = parseInt(serialNumber, 10);
    if (!Number.isInteger(parsed) || parsed < serialMin || parsed > serialMax) {
      setCardContext(null);
      setLoadingContext(false);
      setAutoSwitchedNotice(false);
      return;
    }

    const controller = new AbortController();
    setLoadingContext(true);

    const qs = new URLSearchParams({
      tracker: trackerSlug,
      serial: String(parsed),
    });
    if (seriesSlug) qs.set('series', seriesSlug);

    fetch(`/api/tracker-card?${qs.toString()}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: LiveCardContext | null) => {
        if (controller.signal.aborted) return;
        setCardContext(data);
        setLoadingContext(false);

        if (
          data?.found &&
          !userSelectedTypeRef.current &&
          initialSerial === parsed &&
          autoSwitchedForSerialRef.current !== parsed
        ) {
          autoSwitchedForSerialRef.current = parsed;
          setSubmissionType((current) => {
            if (current === 'new_find') {
              setAutoSwitchedNotice(true);
              return 'price_sale';
            }
            return current;
          });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCardContext(null);
          setLoadingContext(false);
        }
      });

    return () => controller.abort();
  }, [serialNumber, serialMin, serialMax, trackerSlug, seriesSlug, initialSerial]);

  const showSaleSection =
    submissionType === 'price_sale' || (submissionType === 'new_find' && includeSale);
  const showGradingSection =
    submissionType === 'grading_update' || (submissionType === 'new_find' && includeGrading);
  const isAnonymousDiscovery =
    submissionType === 'new_find' &&
    (discoveryKind === 'first_sighting' || discoveryKind === 'completed_sale');

  const suggestedGradeLabels = useMemo(
    () => filterGradeLabelsForNumericGrade(grade),
    [grade]
  );

  const parsedSubgrades = useMemo((): GradingSubgrades | undefined => {
    if (gradingService !== 'BGS') return undefined;
    const out: GradingSubgrades = {};
    const c = parseFloat(subCentering);
    const co = parseFloat(subCorners);
    const e = parseFloat(subEdges);
    const s = parseFloat(subSurface);
    if (Number.isFinite(c)) out.centering = c;
    if (Number.isFinite(co)) out.corners = co;
    if (Number.isFinite(e)) out.edges = e;
    if (Number.isFinite(s)) out.surface = s;
    return Object.keys(out).length > 0 ? out : undefined;
  }, [gradingService, subCentering, subCorners, subEdges, subSurface]);

  const formattedSubgradesPreview = useMemo(
    () => formatSubgrades(parsedSubgrades),
    [parsedSubgrades]
  );

  const hasValidCertProof = useMemo(
    () => Boolean(showGradingSection && getGradingCertUrl(gradingService, certNumber)),
    [showGradingSection, gradingService, certNumber]
  );

  const handleSubmissionTypeChange = (nextType: SubmissionType) => {
    userSelectedTypeRef.current = true;
    setAutoSwitchedNotice(false);
    setSubmissionType(nextType);
  };

  const handleDiscoveryKindChange = (nextKind: DiscoveryKind) => {
    setDiscoveryKind(nextKind);
    if (nextKind === 'completed_sale') {
      setIncludeSale(true);
    }
  };

  const handleGradeChange = (nextGrade: string) => {
    setGrade(nextGrade);
    if (gradeLabel && isGradeLabelIncompatible(nextGrade, gradeLabel)) {
      const numeric = parseFloat(nextGrade);
      if (numeric === 9.5 && gradeLabel.trim().toLowerCase() === 'gem mint 10') {
        setGradeLabel('Gem Mint 9.5');
      } else if ((COMMON_GRADE_LABELS as readonly string[]).includes(gradeLabel.trim())) {
        setGradeLabel('');
      }
    }
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0] || null;
    if (!rawFile) {
      setPhotoFile(null);
      return;
    }

    if (!rawFile.type.startsWith('image/')) {
      setFeedback({ text: 'Please choose a valid image file (JPEG, PNG, WebP, or AVIF).', isError: true });
      e.target.value = '';
      setPhotoFile(null);
      return;
    }

    setFeedback(null);
    setCompressingPhoto(true);
    try {
      const processed = await compressImageClientSide(rawFile);
      if (processed.size > MAX_SUBMISSION_UPLOAD_BYTES) {
        setFeedback({
          text: 'Photo is still over 4.2 MB after compression. Please choose a smaller or cropped photo.',
          isError: true,
        });
        e.target.value = '';
        setPhotoFile(null);
        return;
      }
      setPhotoFile(processed);
    } catch {
      if (rawFile.size > MAX_SUBMISSION_UPLOAD_BYTES) {
        setFeedback({
          text: 'Photo exceeds maximum allowed size of 4.2 MB. Please resize or compress it first.',
          isError: true,
        });
        e.target.value = '';
        setPhotoFile(null);
        return;
      }
      setPhotoFile(rawFile);
    } finally {
      setCompressingPhoto(false);
    }
  };

  const removePhoto = () => {
    setPhotoFile(null);
    setPhotoLightboxOpen(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const resetForm = (clearSerial = false) => {
    if (clearSerial) setSerialNumber('');
    setProofUrl('');
    setPhotoFile(null);
    setPhotoLightboxOpen(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setDiscoveryKind('original_pull');
    setIncludeSale(false);
    setIncludeGrading(false);
    setFoundBy('');
    setDateFound('');
    setPullChannel('');
    setRegion('');
    setPrice('');
    setSaleDate('');
    setPlatform('');
    setMarketplaceUrl('');
    setSoldBy('');
    setSoldTo('');
    setSoldRaw(false);
    setGrade('');
    setGradeLabel('');
    setCertNumber('');
    setDateGraded('');
    setSubCentering('');
    setSubCorners('');
    setSubEdges('');
    setSubSurface('');
    setNotes('');
    setFormStartedAt(Date.now());
    setTurnstileReset((n) => n + 1);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!submissionsReady) {
      setFeedback({
        text: 'Community submissions will open as soon as the moderation database is connected.',
        isError: true,
      });
      return;
    }

    if (turnstileMissingInProd) {
      setFeedback({
        text: 'Community submissions are temporarily paused while anti-bot verification is being finalized — check back shortly.',
        isError: true,
      });
      return;
    }

    if (compressingPhoto) {
      setFeedback({ text: 'Please wait a moment while your photo finishes optimizing.', isError: true });
      return;
    }

    if (turnstileSiteKey && !turnstileToken) {
      setFeedback({ text: 'Please complete the human verification check below.', isError: true });
      return;
    }

    if (
      showGradingSection &&
      grade &&
      gradeLabel &&
      isGradeLabelIncompatible(grade, gradeLabel)
    ) {
      setFeedback({
        text: `Slab designation "${gradeLabel}" does not match numeric grade ${grade}. Please update or clear the slab tier.`,
        isError: true,
      });
      return;
    }

    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.set('trackerSlug', trackerSlug);
      if (seriesSlug) formData.set('seriesSlug', seriesSlug);
      formData.set('serialNumber', serialNumber);
      formData.set('submissionType', submissionType);
      if (proofUrl.trim()) formData.set('proofUrl', proofUrl.trim());
      if (submitterHandle.trim()) formData.set('submitterHandle', submitterHandle.trim());
      formData.set('honeypot', honeypot);
      formData.set('formStartedAt', String(formStartedAt));
      if (turnstileToken) formData.set('turnstileToken', turnstileToken);
      if (photoFile) formData.set('photo', photoFile);

      const summaryItems: string[] = [];

      if (submissionType === 'new_find') {
        formData.set('discoveryKind', discoveryKind);
        if (foundBy.trim()) formData.set('foundBy', foundBy.trim());
        if (dateFound) formData.set('dateFound', dateFound);
        if (pullChannel) formData.set('pullChannel', pullChannel);
        if (region.trim()) formData.set('region', region.trim());
        summaryItems.push(
          `Discovery (${DISCOVERY_KIND_LABELS[discoveryKind]})${foundBy.trim() ? ` · ${foundBy.trim()}` : ''}`
        );
      }

      if (showSaleSection) {
        if (price !== '') formData.set('price', price);
        if (saleDate) formData.set('saleDate', saleDate);
        if (platform.trim()) formData.set('platform', platform.trim());
        if (marketplaceUrl.trim()) formData.set('marketplaceUrl', marketplaceUrl.trim());
        if (soldBy.trim()) formData.set('soldBy', soldBy.trim());
        if (soldTo.trim()) formData.set('soldTo', soldTo.trim());
        if (soldRaw) formData.set('gradeAtSale', 'RAW');

        if (price !== '' && Number.isFinite(Number(price))) {
          summaryItems.push(
            `Realized Sale: $${Number(price).toLocaleString()}${
              platform.trim() ? ` (${platform.trim()})` : ''
            }${soldRaw ? ' · Raw' : ''}`
          );
        }
      }

      if (showGradingSection) {
        formData.set('gradingService', gradingService);
        if (grade !== '') formData.set('grade', grade);
        if (gradeLabel.trim()) formData.set('gradeLabel', gradeLabel.trim());
        if (certNumber.trim()) formData.set('certNumber', certNumber.trim());
        if (dateGraded) formData.set('dateGraded', dateGraded);
        if (parsedSubgrades) {
          formData.set('subgrades', JSON.stringify(parsedSubgrades));
        }
        if (submissionType === 'grading_update' && foundBy.trim()) {
          formData.set('foundBy', foundBy.trim());
          summaryItems.push(`Owner / Vault: ${foundBy.trim()}`);
        }

        if (grade !== '' && Number.isFinite(Number(grade))) {
          const displayGrade = formatGradingDisplay({
            service: gradingService,
            grade: Number(grade),
            gradeLabel: gradeLabel.trim() || undefined,
          });
          summaryItems.push(
            `Grading: ${displayGrade}${formattedSubgradesPreview ? ` (${formattedSubgradesPreview})` : ''}${
              certNumber.trim() ? ` · Cert #${certNumber.trim()}` : ''
            }`
          );
        } else if (certNumber.trim()) {
          summaryItems.push(`Cert Proof: ${gradingService} #${certNumber.trim()}`);
        }
      }

      if (photoFile) {
        summaryItems.push(`Proof photo uploaded (${formatByteSize(photoFile.size)}, EXIF stripped)`);
      }

      if (notes.trim()) {
        formData.set('notes', notes.trim());
        if (submissionType === 'correction') {
          summaryItems.push('Correction / transfer note attached');
        }
      }

      const response = await fetch('/api/submissions', {
        method: 'POST',
        body: formData,
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const firstFieldError =
          data.details && typeof data.details === 'object'
            ? Object.values(data.details as Record<string, string[] | undefined>)
                .flat()
                .find(Boolean)
            : undefined;
        setFeedback({
          text: firstFieldError || data.error || 'Submission failed. Please check your entries.',
          isError: true,
        });
        setTurnstileReset((n) => n + 1);
        return;
      }

      const parsedSerial = parseInt(serialNumber, 10);
      const paddedSerial = Number.isInteger(parsedSerial)
        ? parsedSerial.toString().padStart(padWidth, '0')
        : serialNumber;

      setReceipt({
        submissionId: data.submissionId || 'queued',
        serialNumber: parsedSerial,
        paddedSerial,
        submissionType,
        summaryItems:
          summaryItems.length > 0
            ? summaryItems
            : [SUBMISSION_TYPES.find((t) => t.value === submissionType)?.label || 'Community Update'],
        message:
          data.message ||
          'Thank you! Your submission is in our moderation queue and typically goes live within 24 hours.',
      });
      resetForm(false);
    } catch {
      setFeedback({ text: 'Network error while submitting. Please try again.', isError: true });
    } finally {
      setSubmitting(false);
    }
  };

  if (receipt) {
    const cardUrl = `${resolvedCardHrefPrefix}/${receipt.paddedSerial}`;
    return (
      <section
        role="status"
        className="w-full max-w-xl bg-chocobo-surface border border-chocobo-gold/50 rounded-lg p-5 sm:p-7 space-y-5 animate-fade-in"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300">
            <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path
                fillRule="evenodd"
                d="M16.704 5.29a1 1 0 0 1 .006 1.414l-7.2 7.25a1 1 0 0 1-1.42-.004L3.29 9.15a1 1 0 1 1 1.42-1.408l4.092 4.12 6.488-6.535a1 1 0 0 1 1.414-.037Z"
                clipRule="evenodd"
              />
            </svg>
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-xl font-bold text-chocobo-gold">
              Submission Queued for Review
            </h2>
            <p className="text-sm text-chocobo-light/90">{receipt.message}</p>
          </div>
        </div>

        <div className="rounded-md bg-chocobo-recessed border border-chocobo-gold/25 p-4 space-y-2.5 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-chocobo-gold/20 pb-2">
            <span className="font-semibold text-chocobo-gold">
              {seriesName} #{receipt.paddedSerial} / {serialMax}
            </span>
            <span className="font-mono text-[11px] text-chocobo-muted bg-black/30 px-2 py-0.5 rounded border border-chocobo-gold/20">
              ID: {receipt.submissionId}
            </span>
          </div>
          <ul className="space-y-1 text-xs sm:text-sm text-chocobo-light/90">
            {receipt.summaryItems.map((line, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="text-chocobo-gold" aria-hidden="true">
                  &bull;
                </span>
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <Link
            href={cardUrl}
            className="flex-1 text-center bg-chocobo-gold hover:bg-chocobo-gold-bright text-chocobo-dark font-bold py-2.5 px-4 rounded transition-colors text-sm"
          >
            View #{receipt.paddedSerial} Card Page &rarr;
          </Link>
          <button
            type="button"
            onClick={() => {
              setReceipt(null);
              setFeedback(null);
              resetForm(true);
            }}
            className="flex-1 border border-chocobo-gold/50 hover:border-chocobo-gold text-chocobo-light hover:text-chocobo-gold font-semibold py-2.5 px-4 rounded transition-colors text-sm"
          >
            Submit Another
          </button>
        </div>

        <div className="rounded-md bg-chocobo-recessed/80 border border-chocobo-gold/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-chocobo-gold">
              Pulled or own #{receipt.paddedSerial}? (Optional)
            </p>
            <p className="text-xs text-chocobo-muted leading-snug">
              Compare 2&ndash;3 confidential auction consignment, grading prep, or private cash
              options&mdash;zero obligation.
            </p>
          </div>
          <ConsignmentQuoteButton
            trackerSlug={trackerSlug}
            trackerName={seriesName}
            seriesSlug={seriesSlug}
            serialNumber={receipt.serialNumber}
            padWidth={padWidth}
            turnstileSiteKey={turnstileSiteKey}
            buttonLabel="Request Quotes →"
            buttonClassName="shrink-0 inline-flex items-center justify-center min-h-[38px] text-xs font-semibold px-3.5 py-2 rounded border border-chocobo-gold/50 bg-chocobo-surface text-chocobo-gold hover:bg-chocobo-gold hover:text-chocobo-dark transition-colors"
          />
        </div>
      </section>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="w-full max-w-xl bg-chocobo-surface border border-chocobo-gold/30 rounded-lg p-4 sm:p-6 md:p-7 space-y-5"
    >
      {/* Upfront Trust Shield Banner */}
      <div className="flex items-start gap-2.5 rounded-md bg-chocobo-recessed border border-chocobo-gold/30 px-3.5 py-2.5 text-xs text-chocobo-light/90">
        <svg
          className="h-4 w-4 shrink-0 text-chocobo-gold mt-0.5"
          viewBox="0 0 20 20"
          fill="currentColor"
          aria-hidden="true"
        >
          <path
            fillRule="evenodd"
            d="M10 1.944a1 1 0 0 1 .447.105l6 3A1 1 0 0 1 17 5.944V10c0 4.212-2.724 7.515-6.647 8.938a1 1 0 0 1-.706 0C5.724 17.515 3 14.212 3 10V5.944a1 1 0 0 1 .553-.895l6-3A1 1 0 0 1 10 1.944Zm3.707 6.763a1 1 0 0 0-1.414-1.414L9 10.586 7.707 9.293a1 1 0 0 0-1.414 1.414l2 2a1 1 0 0 0 1.414 0l4-4Z"
            clipRule="evenodd"
          />
        </svg>
        <p className="leading-relaxed">
          <strong className="text-chocobo-gold">Zero Account Needed</strong> &middot; Photo EXIF
          &amp; GPS Automatically Stripped &middot; Private Quarantine Until Moderator Review
        </p>
      </div>

      {!submissionsReady && (
        <div
          role="status"
          className="p-3 rounded bg-chocobo-recessed border border-chocobo-gold/60 text-chocobo-light text-xs sm:text-sm"
        >
          Note: The Postgres moderation queue is not connected in this environment yet. Once{' '}
          <code>DATABASE_URL</code> is configured, submissions will flow directly into{' '}
          <code>/admin/queue</code>.
        </div>
      )}

      {turnstileMissingInProd && (
        <div
          role="alert"
          className="p-3.5 rounded-md bg-chocobo-gold/12 border border-chocobo-gold/55 text-chocobo-gold-bright text-xs sm:text-sm leading-relaxed"
        >
          Community submissions are temporarily paused while anti-bot verification is being
          finalized &mdash; check back shortly.
        </div>
      )}

      {/* Submission Type */}
      <div>
        <label
          htmlFor="submission-type"
          className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-2"
        >
          Update Type
        </label>
        <select
          id="submission-type"
          value={submissionType}
          onChange={(e) => handleSubmissionTypeChange(e.target.value as SubmissionType)}
          className={INPUT_CLASS}
        >
          {SUBMISSION_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label} — {t.hint}
            </option>
          ))}
        </select>
      </div>

      {/* Serial Number */}
      <div className="space-y-2.5">
        <label
          htmlFor="serial-number"
          className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide"
        >
          Card Serial Number ({seriesName})
        </label>
        {serialCount <= 250 ? (
          <select
            id="serial-number"
            required
            value={serialNumber}
            onChange={(e) => setSerialNumber(e.target.value)}
            className={INPUT_CLASS}
          >
            <option value="">
              Select card #{serialMin.toString().padStart(padWidth, '0')}–#{serialMax}...
            </option>
            {Array.from({ length: serialCount }, (_, i) => serialMin + i).map((num) => (
              <option key={num} value={num}>
                {seriesName} #{num.toString().padStart(padWidth, '0')} / {serialMax}
              </option>
            ))}
          </select>
        ) : (
          <input
            id="serial-number"
            type="number"
            required
            min={serialMin}
            max={serialMax}
            value={serialNumber}
            onChange={(e) => setSerialNumber(e.target.value)}
            placeholder={`Enter serial number (${serialMin}–${serialMax})`}
            className={INPUT_CLASS}
          />
        )}

        {/* Live Card Context Banner */}
        {loadingContext && (
          <div className="rounded-md bg-chocobo-recessed/70 border border-chocobo-gold/20 px-3 py-2 text-xs text-chocobo-muted">
            Checking live ledger status for #{serialNumber.padStart(padWidth, '0')}...
          </div>
        )}
        {!loadingContext && cardContext && (() => {
          const compactSubgrades = formatSubgradesCompact(
            cardContext.subgrades ?? cardContext.grading?.subgrades
          );
          const finderLabel =
            cardContext.discoveryKind === 'first_sighting'
              ? 'Sighted via'
              : cardContext.discoveryKind === 'completed_sale'
                ? 'Seller / Source'
                : 'Recorded finder';

          return (
            <div
              role="status"
              className={`rounded-md border px-3.5 py-2.5 text-xs space-y-1.5 ${
                cardContext.found
                  ? 'bg-emerald-950/35 border-emerald-500/40 text-chocobo-light'
                  : 'bg-chocobo-recessed border-chocobo-gold/25 text-chocobo-light/90'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded font-bold uppercase tracking-wide text-[11px] ${
                    cardContext.found
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                      : 'bg-chocobo-gold/15 text-chocobo-gold border border-chocobo-gold/30'
                  }`}
                >
                  {cardContext.found ? 'Found in Ledger' : 'Currently Unpulled'}
                </span>
                <span className="font-semibold text-chocobo-light tabular-nums">
                  #{cardContext.paddedId}
                </span>
                {cardContext.grading && (
                  <span className="text-chocobo-gold font-semibold">
                    &middot;{' '}
                    {formatGradingDisplay({
                      service: cardContext.grading.service,
                      grade: cardContext.grading.grade,
                      gradeLabel: cardContext.grading.gradeLabel,
                    })}
                    {compactSubgrades ? ` (${compactSubgrades})` : ''}
                    {cardContext.grading.certNumber
                      ? ` · Cert #${cardContext.grading.certNumber}`
                      : ''}
                  </span>
                )}
                {typeof cardContext.price === 'number' && (
                  <span className="text-chocobo-light/85 tabular-nums">
                    &middot; ${cardContext.price.toLocaleString()}
                  </span>
                )}
                {cardContext.found && (
                  <span className="text-chocobo-muted">
                    &middot; {cardContext.hasPhoto ? 'Photo on file' : 'Needs photo'}
                  </span>
                )}
              </div>

              {cardContext.found && cardContext.foundBy && (
                <p className="text-chocobo-muted">
                  {finderLabel}: <span className="text-chocobo-light">{cardContext.foundBy}</span>
                  {cardContext.dateFound ? ` (${cardContext.dateFound})` : ''}
                </p>
              )}

              {cardContext.found && submissionType === 'new_find' && (
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <span className="text-chocobo-light/85">
                    #{cardContext.paddedId} is already logged &mdash; reporting a sale or slab
                    update?
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSubmissionTypeChange('price_sale')}
                    className="inline-flex items-center px-2.5 py-1 rounded bg-chocobo-gold/20 hover:bg-chocobo-gold/30 border border-chocobo-gold/55 text-chocobo-gold-bright font-semibold transition-colors"
                  >
                    Switch to Report Sale
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSubmissionTypeChange('grading_update')}
                    className="inline-flex items-center px-2 py-1 rounded border border-chocobo-gold/35 hover:border-chocobo-gold text-chocobo-light/90 hover:text-chocobo-gold transition-colors"
                  >
                    Grading Update
                  </button>
                </div>
              )}

              {autoSwitchedNotice && (
                <p className="text-chocobo-gold">
                  #{cardContext.paddedId} is already verified &mdash; switched to{' '}
                  <strong>Reported Sale / Price</strong> (you can switch to Grading, Photo, or
                  Correction above).
                </p>
              )}

              {cardContext.hasPendingSubmission && (
                <p className="text-chocobo-gold-bright font-medium">
                  Pending review in queue: an update for #{cardContext.paddedId} is already awaiting
                  moderator approval.
                </p>
              )}
            </div>
          );
        })()}
      </div>

      {/* Unified Smart Sighting (`new_find`) */}
      {submissionType === 'new_find' && (
        <div className="space-y-4">
          {/* Discovery Kind Selector */}
          <div>
            <span className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-2">
              Discovery Kind
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {DISCOVERY_KIND_OPTIONS.map((opt) => {
                const active = discoveryKind === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => handleDiscoveryKindChange(opt.value)}
                    className={`text-left rounded-md border px-3 py-2 transition-colors ${
                      active
                        ? 'bg-chocobo-gold/15 border-chocobo-gold text-chocobo-light'
                        : 'bg-chocobo-recessed border-chocobo-gold/25 text-chocobo-muted hover:border-chocobo-gold/60 hover:text-chocobo-light'
                    }`}
                  >
                    <div className="text-xs font-bold text-chocobo-gold">{opt.label}</div>
                    <div className="text-[11px] leading-snug mt-0.5">{opt.description}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="found-by"
                className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-2"
              >
                Found By / Store {isAnonymousDiscovery ? '(optional)' : '*'}
              </label>
              <input
                id="found-by"
                type="text"
                required={!isAnonymousDiscovery}
                value={foundBy}
                onChange={(e) => setFoundBy(e.target.value)}
                placeholder={
                  isAnonymousDiscovery
                    ? 'Leave blank if anonymous seller/listing'
                    : 'Collector, LGS, or handle'
                }
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label
                htmlFor="date-found"
                className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-2"
              >
                {isAnonymousDiscovery ? 'Date Sighted (optional)' : 'Date Found *'}
              </label>
              <input
                id="date-found"
                type="date"
                required={!isAnonymousDiscovery}
                value={dateFound}
                onChange={(e) => setDateFound(e.target.value)}
                className={INPUT_CLASS}
              />
              {isAnonymousDiscovery && (
                <p className="text-[11px] text-chocobo-muted mt-1">
                  Defaults to sale date or today if left blank.
                </p>
              )}
            </div>
            <div>
              <label
                htmlFor="pull-channel"
                className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-2"
              >
                Where Was It Pulled? (optional)
              </label>
              <select
                id="pull-channel"
                value={pullChannel}
                onChange={(e) => setPullChannel(e.target.value)}
                className={INPUT_CLASS}
              >
                <option value="">Unspecified</option>
                <option value="lgs">Local Game Store (LGS)</option>
                <option value="personal_box">Personal Collector Box</option>
                <option value="breaker">Live Breaker / Whatnot</option>
                <option value="retail">Big Box Retail</option>
                <option value="gift_bundle">Gift / Collector Bundle</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="pull-region"
                className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-2"
              >
                Country / Region (optional)
              </label>
              <input
                id="pull-region"
                type="text"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                placeholder="e.g., US, Japan, Canada, UK"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          {/* Collapsible Bundled Toggles */}
          <div className="space-y-3 pt-1">
            <div className="rounded-md border border-chocobo-gold/30 bg-chocobo-recessed/50 p-3 space-y-3">
              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeSale}
                  onChange={(e) => setIncludeSale(e.target.checked)}
                  className="h-4 w-4 rounded border-chocobo-gold/50 accent-chocobo-gold"
                />
                <span className="text-xs sm:text-sm font-bold text-chocobo-gold">
                  + Include Realized Sale
                </span>
                <span className="text-[11px] text-chocobo-muted hidden sm:inline">
                  (bundle price, date &amp; marketplace in this submission)
                </span>
              </label>

              {includeSale && (
                <div className="pt-2 border-t border-chocobo-gold/20 space-y-3">
                  <p className="text-xs text-chocobo-muted bg-black/25 border border-chocobo-gold/20 rounded px-2.5 py-1.5">
                    Completed realized sales only &mdash; unsold asking prices are excluded.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="bundled-sale-price"
                        className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-1.5"
                      >
                        Sale Price (USD)
                      </label>
                      <input
                        id="bundled-sale-price"
                        type="number"
                        min="0"
                        step="1"
                        value={price}
                        onChange={(e) => setPrice(e.target.value)}
                        placeholder="e.g., 8500"
                        className={COMPACT_INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="bundled-sale-date"
                        className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-1.5"
                      >
                        Sale Date
                      </label>
                      <input
                        id="bundled-sale-date"
                        type="date"
                        value={saleDate}
                        onChange={(e) => setSaleDate(e.target.value)}
                        className={COMPACT_INPUT_CLASS}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label
                        htmlFor="bundled-sale-platform"
                        className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-1"
                      >
                        Platform
                      </label>
                      <input
                        id="bundled-sale-platform"
                        type="text"
                        value={platform}
                        onChange={(e) => setPlatform(e.target.value)}
                        placeholder="eBay, Goldin, Private"
                        className={COMPACT_INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="bundled-sold-by"
                        className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-1"
                      >
                        Seller (opt)
                      </label>
                      <input
                        id="bundled-sold-by"
                        type="text"
                        value={soldBy}
                        onChange={(e) => setSoldBy(e.target.value)}
                        placeholder="Handle"
                        className={COMPACT_INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="bundled-sold-to"
                        className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-1"
                      >
                        Buyer (opt)
                      </label>
                      <input
                        id="bundled-sold-to"
                        type="text"
                        value={soldTo}
                        onChange={(e) => setSoldTo(e.target.value)}
                        placeholder="Handle"
                        className={COMPACT_INPUT_CLASS}
                      />
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="bundled-marketplace-url"
                      className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-1"
                    >
                      Marketplace Listing URL (opt)
                    </label>
                    <input
                      id="bundled-marketplace-url"
                      type="url"
                      value={marketplaceUrl}
                      onChange={(e) => setMarketplaceUrl(e.target.value)}
                      placeholder="https://www.ebay.com/itm/..."
                      className={COMPACT_INPUT_CLASS}
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-chocobo-light/85 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={soldRaw}
                      onChange={(e) => setSoldRaw(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-chocobo-gold/50 accent-chocobo-gold"
                    />
                    Sold raw (ungraded at the time of sale)
                  </label>
                </div>
              )}
            </div>

            <div className="rounded-md border border-chocobo-gold/30 bg-chocobo-recessed/50 p-3 space-y-3">
              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeGrading}
                  onChange={(e) => setIncludeGrading(e.target.checked)}
                  className="h-4 w-4 rounded border-chocobo-gold/50 accent-chocobo-gold"
                />
                <span className="text-xs sm:text-sm font-bold text-chocobo-gold">
                  + Include Grading / BGS Subgrades &amp; Cert
                </span>
              </label>

              {includeGrading && (
                <div className="pt-2 border-t border-chocobo-gold/20 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="bundled-grading-service"
                      className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-1.5"
                    >
                      Grading Service
                    </label>
                    <select
                      id="bundled-grading-service"
                      value={gradingService}
                      onChange={(e) => setGradingService(e.target.value)}
                      className={COMPACT_INPUT_CLASS}
                    >
                      <option value="PSA">PSA</option>
                      <option value="BGS">BGS (Beckett)</option>
                      <option value="CGC">CGC</option>
                      <option value="TAG">TAG</option>
                      <option value="SGC">SGC</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="bundled-grade-value"
                      className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-1.5"
                    >
                      Grade (0–10)
                    </label>
                    <input
                      id="bundled-grade-value"
                      type="number"
                      step="0.5"
                      min="0"
                      max="10"
                      value={grade}
                      onChange={(e) => handleGradeChange(e.target.value)}
                      placeholder="e.g., 10 or 9.5"
                      className={COMPACT_INPUT_CLASS}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="bundled-grade-label"
                      className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-1.5"
                    >
                      Slab Tier / Designation (optional)
                    </label>
                    <input
                      id="bundled-grade-label"
                      type="text"
                      list="submission-common-grade-labels"
                      maxLength={60}
                      value={gradeLabel}
                      onChange={(e) => setGradeLabel(e.target.value)}
                      placeholder="e.g., Pristine 10, Black Label 10, Gem Mint 9.5"
                      className={COMPACT_INPUT_CLASS}
                    />
                  </div>
                  {gradingService === 'BGS' && (
                    <div className="sm:col-span-2 space-y-1.5">
                      <span className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide">
                        BGS Subgrades (1–10, 0.5 step · optional)
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <input
                          aria-label="Centering subgrade"
                          type="number"
                          min="1"
                          max="10"
                          step="0.5"
                          value={subCentering}
                          onChange={(e) => setSubCentering(e.target.value)}
                          placeholder="Centering"
                          className={COMPACT_INPUT_CLASS}
                        />
                        <input
                          aria-label="Corners subgrade"
                          type="number"
                          min="1"
                          max="10"
                          step="0.5"
                          value={subCorners}
                          onChange={(e) => setSubCorners(e.target.value)}
                          placeholder="Corners"
                          className={COMPACT_INPUT_CLASS}
                        />
                        <input
                          aria-label="Edges subgrade"
                          type="number"
                          min="1"
                          max="10"
                          step="0.5"
                          value={subEdges}
                          onChange={(e) => setSubEdges(e.target.value)}
                          placeholder="Edges"
                          className={COMPACT_INPUT_CLASS}
                        />
                        <input
                          aria-label="Surface subgrade"
                          type="number"
                          min="1"
                          max="10"
                          step="0.5"
                          value={subSurface}
                          onChange={(e) => setSubSurface(e.target.value)}
                          placeholder="Surface"
                          className={COMPACT_INPUT_CLASS}
                        />
                      </div>
                    </div>
                  )}
                  <div>
                    <label
                      htmlFor="bundled-cert-number"
                      className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-1.5"
                    >
                      Cert Number (optional)
                    </label>
                    <input
                      id="bundled-cert-number"
                      type="text"
                      value={certNumber}
                      onChange={(e) => setCertNumber(e.target.value)}
                      placeholder="e.g., 104829104"
                      className={COMPACT_INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="bundled-date-graded"
                      className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-1.5"
                    >
                      Date Graded (optional)
                    </label>
                    <input
                      id="bundled-date-graded"
                      type="date"
                      value={dateGraded}
                      onChange={(e) => setDateGraded(e.target.value)}
                      className={COMPACT_INPUT_CLASS}
                    />
                  </div>
                  {gradingService && grade !== '' && !Number.isNaN(parseFloat(grade)) && (
                    <p className="sm:col-span-2 text-xs text-chocobo-muted">
                      Display preview:{' '}
                      <span className="text-chocobo-gold font-semibold">
                        {formatGradingDisplay({
                          service: gradingService,
                          grade: parseFloat(grade),
                          gradeLabel:
                            gradeLabel && !isGradeLabelIncompatible(grade, gradeLabel)
                              ? gradeLabel
                              : undefined,
                        })}
                        {formattedSubgradesPreview ? ` (${formattedSubgradesPreview})` : ''}
                      </span>
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Standalone Sale (`price_sale`) */}
      {submissionType === 'price_sale' && (
        <div className="space-y-4">
          <p className="text-xs text-chocobo-muted bg-chocobo-recessed border border-chocobo-gold/25 rounded px-3 py-2">
            Completed realized sales only &mdash; unsold asking prices are excluded.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="sale-price"
                className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-2"
              >
                Sale Price (USD) *
              </label>
              <input
                id="sale-price"
                type="number"
                min="0"
                step="1"
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="e.g., 65000"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label
                htmlFor="sale-date"
                className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-2"
              >
                Sale Date *
              </label>
              <input
                id="sale-date"
                type="date"
                required
                value={saleDate}
                onChange={(e) => setSaleDate(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="sale-platform"
                className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-1"
              >
                Platform
              </label>
              <input
                id="sale-platform"
                type="text"
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
                placeholder="eBay, Goldin, Private"
                className={COMPACT_INPUT_CLASS}
              />
            </div>
            <div>
              <label
                htmlFor="sold-by"
                className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-1"
              >
                Seller (opt)
              </label>
              <input
                id="sold-by"
                type="text"
                value={soldBy}
                onChange={(e) => setSoldBy(e.target.value)}
                placeholder="Handle"
                className={COMPACT_INPUT_CLASS}
              />
            </div>
            <div>
              <label
                htmlFor="sold-to"
                className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-1"
              >
                Buyer (opt)
              </label>
              <input
                id="sold-to"
                type="text"
                value={soldTo}
                onChange={(e) => setSoldTo(e.target.value)}
                placeholder="Handle"
                className={COMPACT_INPUT_CLASS}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-chocobo-light/85 cursor-pointer">
            <input
              type="checkbox"
              checked={soldRaw}
              onChange={(e) => setSoldRaw(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-chocobo-gold/50 accent-chocobo-gold"
            />
            Sold raw (ungraded at the time of sale)
          </label>
        </div>
      )}

      {/* Standalone Grading Update (`grading_update`) */}
      {submissionType === 'grading_update' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="grading-service"
              className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-2"
            >
              Grading Service *
            </label>
            <select
              id="grading-service"
              value={gradingService}
              onChange={(e) => setGradingService(e.target.value)}
              className={INPUT_CLASS}
            >
              <option value="PSA">PSA</option>
              <option value="BGS">BGS (Beckett)</option>
              <option value="CGC">CGC</option>
              <option value="TAG">TAG</option>
              <option value="SGC">SGC</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="grade-value"
              className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-2"
            >
              Grade (0–10) *
            </label>
            <input
              id="grade-value"
              type="number"
              step="0.5"
              min="0"
              max="10"
              required
              value={grade}
              onChange={(e) => handleGradeChange(e.target.value)}
              placeholder="e.g., 10 or 9.5"
              className={INPUT_CLASS}
            />
          </div>
          <div className="sm:col-span-2">
            <label
              htmlFor="grade-label"
              className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-2"
            >
              Slab Tier / Designation (optional)
            </label>
            <input
              id="grade-label"
              type="text"
              list="submission-common-grade-labels"
              maxLength={60}
              value={gradeLabel}
              onChange={(e) => setGradeLabel(e.target.value)}
              placeholder="e.g., Pristine 10, Black Label 10, Gem Mint 9.5, MBA Gold Diamond"
              className={INPUT_CLASS}
            />
            {gradingService && grade !== '' && !Number.isNaN(parseFloat(grade)) && (
              <p className="text-xs text-chocobo-muted mt-1.5">
                Display preview:{' '}
                <span className="text-chocobo-gold font-semibold">
                  {formatGradingDisplay({
                    service: gradingService,
                    grade: parseFloat(grade),
                    gradeLabel:
                      gradeLabel && !isGradeLabelIncompatible(grade, gradeLabel)
                        ? gradeLabel
                        : undefined,
                  })}
                  {formattedSubgradesPreview ? ` (${formattedSubgradesPreview})` : ''}
                </span>
              </p>
            )}
          </div>

          {gradingService === 'BGS' && (
            <div className="sm:col-span-2 space-y-2">
              <span className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide">
                BGS Subgrades (1–10, 0.5 step · optional)
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label htmlFor="sub-centering" className="block text-[11px] text-chocobo-muted mb-1">
                    Centering
                  </label>
                  <input
                    id="sub-centering"
                    type="number"
                    min="1"
                    max="10"
                    step="0.5"
                    value={subCentering}
                    onChange={(e) => setSubCentering(e.target.value)}
                    placeholder="9.5"
                    className={COMPACT_INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="sub-corners" className="block text-[11px] text-chocobo-muted mb-1">
                    Corners
                  </label>
                  <input
                    id="sub-corners"
                    type="number"
                    min="1"
                    max="10"
                    step="0.5"
                    value={subCorners}
                    onChange={(e) => setSubCorners(e.target.value)}
                    placeholder="10"
                    className={COMPACT_INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="sub-edges" className="block text-[11px] text-chocobo-muted mb-1">
                    Edges
                  </label>
                  <input
                    id="sub-edges"
                    type="number"
                    min="1"
                    max="10"
                    step="0.5"
                    value={subEdges}
                    onChange={(e) => setSubEdges(e.target.value)}
                    placeholder="9.5"
                    className={COMPACT_INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="sub-surface" className="block text-[11px] text-chocobo-muted mb-1">
                    Surface
                  </label>
                  <input
                    id="sub-surface"
                    type="number"
                    min="1"
                    max="10"
                    step="0.5"
                    value={subSurface}
                    onChange={(e) => setSubSurface(e.target.value)}
                    placeholder="10"
                    className={COMPACT_INPUT_CLASS}
                  />
                </div>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="cert-number"
              className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-2"
            >
              Cert Number (counts as proof!)
            </label>
            <input
              id="cert-number"
              type="text"
              value={certNumber}
              onChange={(e) => setCertNumber(e.target.value)}
              placeholder="e.g., 104829104"
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label
              htmlFor="date-graded"
              className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-2"
            >
              Date Graded (optional)
            </label>
            <input
              id="date-graded"
              type="date"
              value={dateGraded}
              onChange={(e) => setDateGraded(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div className="sm:col-span-2">
            <label
              htmlFor="grading-owner-handle"
              className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-2"
            >
              Owner / Vault Handle (or &ldquo;Private Vault&rdquo;) (optional)
            </label>
            <input
              id="grading-owner-handle"
              type="text"
              value={foundBy}
              onChange={(e) => setFoundBy(e.target.value)}
              placeholder='e.g., @CollectorHandle, Private Vault, or Anonymous Vault'
              className={INPUT_CLASS}
            />
            <p className="text-[11px] text-chocobo-muted mt-1">
              Optional &mdash; share your collector/vault handle for unattributed slab bounties, or
              leave blank to keep existing attribution unchanged.
            </p>
          </div>
        </div>
      )}

      {/* Shared grade label datalist filtered by current numeric grade */}
      <datalist id="submission-common-grade-labels">
        {suggestedGradeLabels.map((tier) => (
          <option key={tier} value={tier} />
        ))}
      </datalist>

      {/* Proof Link & Photo Section */}
      <div className="space-y-4 rounded-md border border-chocobo-gold/25 bg-chocobo-recessed/35 p-3.5 sm:p-4">
        <div>
          <p className="text-chocobo-gold text-xs font-bold uppercase tracking-wide">
            {submissionType === 'photo_upload'
              ? 'Card Photo Upload (photo required)'
              : 'Proof Link or Photo (provide at least one)'}
          </p>
          <p className="text-xs text-chocobo-muted mt-0.5">
            {hasValidCertProof
              ? 'Valid grading cert # detected — you may still add a link or photo for extra context.'
              : 'Share a Reddit, X, Instagram, eBay, Goldin, or registry link — or upload a photo below.'}
          </p>
        </div>

        <div>
          <label
            htmlFor="proof-url"
            className="block text-chocobo-light/90 text-xs font-semibold mb-1.5"
          >
            Proof Link (Reddit, Instagram, X, eBay, Goldin, PSA/BGS/CGC Cert)
          </label>
          <input
            id="proof-url"
            type="url"
            value={proofUrl}
            onChange={(e) => setProofUrl(e.target.value)}
            placeholder="https://..."
            className={INPUT_CLASS}
          />
        </div>

        <div>
          <label
            htmlFor="proof-photo"
            className="block text-chocobo-light/90 text-xs font-semibold mb-1.5"
          >
            Upload Card / Proof Photo {submissionType === 'photo_upload' ? '*' : ''}
          </label>
          <input
            ref={fileInputRef}
            id="proof-photo"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            disabled={!uploadsEnabled || compressingPhoto}
            onChange={handlePhotoChange}
            className="block w-full text-sm text-chocobo-light file:mr-4 file:py-2 file:px-3 file:rounded file:border-0 file:text-xs file:font-bold file:bg-chocobo-gold file:text-chocobo-dark hover:file:bg-chocobo-gold-bright disabled:opacity-50"
          />
          <p className="text-xs text-chocobo-muted mt-1.5">
            {compressingPhoto
              ? 'Optimizing photo to WebP (< 1.5 MB)...'
              : uploadsEnabled
                ? 'Photos are resized & compressed in your browser (< 1.5 MB WebP), stripped of all EXIF/GPS metadata, and held in private quarantine until approved.'
                : 'Direct photo uploads activate once Cloudflare R2 is configured. Please share a proof link above in the meantime.'}
          </p>

          {/* Instant Zoomable Thumbnail Preview + Remove Button */}
          {photoPreviewUrl && photoFile && (
            <div className="mt-3 flex items-center gap-3 rounded-md bg-chocobo-recessed border border-chocobo-gold/30 p-2.5">
              <button
                type="button"
                onClick={() => setPhotoLightboxOpen(true)}
                className="group relative h-20 w-16 rounded overflow-hidden border border-chocobo-gold/40 hover:border-chocobo-gold focus:outline-none focus:ring-2 focus:ring-chocobo-gold shrink-0"
                aria-label="Inspect selected photo at full size"
                title="Click to inspect full-scale photo"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photoPreviewUrl}
                  alt="Selected card proof preview"
                  className="h-full w-full object-cover transition-transform group-hover:scale-105"
                />
                <span className="absolute inset-x-0 bottom-0 bg-black/70 text-[10px] font-semibold text-chocobo-gold-bright py-0.5 text-center">
                  Zoom
                </span>
              </button>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs font-semibold text-chocobo-light truncate">
                  {photoFile.name}
                </p>
                <p className="text-[11px] text-emerald-300">
                  Optimized ({formatByteSize(photoFile.size)}) &middot; Click thumbnail to verify
                  serial stamp is legible
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setPhotoLightboxOpen(true)}
                    className="text-xs font-semibold text-chocobo-gold hover:text-chocobo-gold-bright underline"
                  >
                    Inspect full size
                  </button>
                  <button
                    type="button"
                    onClick={removePhoto}
                    className="text-xs font-semibold text-red-300 hover:text-red-200 underline"
                  >
                    Remove photo
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Notes */}
      <div>
        <label
          htmlFor="submission-notes"
          className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-2"
        >
          Notes {submissionType === 'correction' ? '*' : '(optional)'}
        </label>
        <textarea
          id="submission-notes"
          rows={3}
          required={submissionType === 'correction'}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Any helpful context for reviewers..."
          className={COMPACT_INPUT_CLASS}
        />
      </div>

      {/* Submitter Credit */}
      <div>
        <label
          htmlFor="submitter-handle"
          className="block text-chocobo-gold text-xs font-bold uppercase tracking-wide mb-2"
        >
          Your Handle / Credit (optional)
        </label>
        <input
          id="submitter-handle"
          type="text"
          value={submitterHandle}
          onChange={(e) => setSubmitterHandle(e.target.value)}
          placeholder="Reddit, Discord, or X handle"
          className={COMPACT_INPUT_CLASS}
        />
      </div>

      {/* Honeypot field — invisible to humans */}
      <div className="hidden" aria-hidden="true">
        <label htmlFor="website-field">Website</label>
        <input
          id="website-field"
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
        />
      </div>

      {/* Cloudflare Turnstile */}
      {turnstileSiteKey && (
        <TurnstileWidget
          siteKey={turnstileSiteKey}
          resetSignal={turnstileReset}
          onToken={setTurnstileToken}
        />
      )}

      <button
        type="submit"
        disabled={submitting || compressingPhoto || !submissionsReady || turnstileMissingInProd}
        className="w-full bg-chocobo-gold hover:bg-chocobo-gold-bright disabled:opacity-60 text-chocobo-dark font-bold py-3 px-4 rounded transition-colors"
      >
        {submitting
          ? 'Submitting for Review...'
          : compressingPhoto
            ? 'Optimizing Photo...'
            : turnstileMissingInProd
              ? 'Submissions Temporarily Paused'
              : 'Submit for Moderation Review'}
      </button>

      {feedback && (
        <p
          role="status"
          className={`text-sm text-center font-semibold ${
            feedback.isError ? 'text-red-400' : 'text-emerald-400'
          }`}
        >
          {feedback.text}
        </p>
      )}

      {/* Full-Scale Photo Inspection Lightbox */}
      {photoLightboxOpen && photoPreviewUrl && photoFile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full-scale proof photo preview"
          onClick={() => setPhotoLightboxOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-3xl max-h-[92vh] flex flex-col items-center gap-3 rounded-lg bg-chocobo-surface border border-chocobo-gold/45 p-3 sm:p-4 shadow-2xl"
          >
            <div className="w-full flex items-center justify-between gap-2 text-xs">
              <p className="text-chocobo-light font-semibold truncate">
                {photoFile.name}{' '}
                <span className="text-chocobo-muted font-normal">
                  ({formatByteSize(photoFile.size)} &middot; verify serial stamp legibility)
                </span>
              </p>
              <button
                type="button"
                onClick={() => setPhotoLightboxOpen(false)}
                className="shrink-0 px-2.5 py-1 rounded border border-chocobo-gold/45 hover:border-chocobo-gold text-chocobo-gold hover:text-chocobo-gold-bright font-semibold transition-colors"
              >
                Close
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photoPreviewUrl}
              alt="Full-scale selected card proof preview"
              className="max-h-[78vh] w-auto max-w-full object-contain rounded border border-chocobo-gold/30 bg-black/50"
            />
          </div>
        </div>
      )}
    </form>
  );
}
