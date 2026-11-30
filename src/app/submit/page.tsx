import type { Metadata } from 'next';
import SubmissionForm from '@/components/SubmissionForm';
import { hasDatabaseEnv, type SubmissionType } from '@/db';
import { hasR2Env } from '@/lib/r2';
import { DEFAULT_SERIES_SLUG, DEFAULT_TRACKER_SLUG } from '@/lib/tracker-store';

export const metadata: Metadata = {
  title: 'Submit a Find or Update',
  description:
    'Report a newly discovered Golden Chocobo card, verified sale price, grading update, or card photo for community review.',
  alternates: {
    canonical: '/submit',
  },
};

const VALID_TYPES = new Set<SubmissionType>([
  'new_find',
  'price_sale',
  'grading_update',
  'photo_upload',
  'correction',
]);

interface SubmitPageProps {
  searchParams: Promise<{ card?: string; type?: string }>;
}

export default async function SubmitPage({ searchParams }: SubmitPageProps) {
  const params = await searchParams;
  const parsedCard = params.card ? parseInt(params.card, 10) : undefined;
  const initialSerial =
    parsedCard && Number.isInteger(parsedCard) && parsedCard >= 1 && parsedCard <= 77
      ? parsedCard
      : undefined;
  const initialType =
    params.type && VALID_TYPES.has(params.type as SubmissionType)
      ? (params.type as SubmissionType)
      : 'new_find';

  const submissionsReady = hasDatabaseEnv();
  const uploadsEnabled = submissionsReady && hasR2Env();
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || undefined;
  const turnstileMissingInProd =
    process.env.NODE_ENV === 'production' &&
    !(turnstileSiteKey && process.env.TURNSTILE_SECRET_KEY?.trim());

  return (
    <main className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-8 flex flex-col items-center">
      <div className="w-full max-w-xl text-center mb-6 space-y-1.5">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-chocobo-gold">
          Submit a Find or Update
        </h1>
        <p className="text-sm text-chocobo-muted">
          No account needed. Every submission is reviewed by a maintainer before going live to keep
          tracker data accurate and spam-free.
        </p>
      </div>

      <SubmissionForm
        trackerSlug={DEFAULT_TRACKER_SLUG}
        seriesSlug={DEFAULT_SERIES_SLUG}
        serialMin={1}
        serialMax={77}
        seriesName="Golden Chocobo"
        initialSerial={initialSerial}
        initialType={initialType}
        turnstileSiteKey={turnstileSiteKey}
        turnstileMissingInProd={turnstileMissingInProd}
        uploadsEnabled={uploadsEnabled}
        submissionsReady={submissionsReady}
      />
    </main>
  );
}
