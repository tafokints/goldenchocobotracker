import type { Metadata } from 'next';
import Link from 'next/link';
import type { Session } from 'next-auth';
import { auth } from '@/auth';
import HubDirectory from '@/components/HubDirectory';
import { listPublishedTrackers } from '@/lib/multi-tracker';
import { DEFAULT_TRACKER_SLUG } from '@/lib/tracker-store';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: {
    absolute: 'Serialized Card Trackers Hub | Serialized Ledger',
  },
  description:
    'Browse live community trackers for Magic: The Gathering and serialized collectible card runs, including pull progress, reported sales, and grading analytics.',
  alternates: {
    canonical: '/hub',
  },
};

function isAdminSession(session: Session | null): boolean {
  return Boolean(session?.user?.isAdmin);
}

export default async function HubPage() {
  const [trackerList, session] = await Promise.all([
    listPublishedTrackers(),
    auth().catch(() => null),
  ]);
  const showAdminManage = isAdminSession(session);

  return (
    <main className="w-full max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 pt-3 sm:pt-6 pb-8 space-y-5 sm:space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4 border-b border-chocobo-gold/20 pb-3.5 sm:pb-4">
        <div>
          <h1 className="font-display text-xl sm:text-3xl font-bold text-chocobo-gold">
            Serialized Card Trackers
          </h1>
          <p className="text-xs sm:text-sm text-chocobo-muted mt-1">
            Community-verified pull tracking, official grading census comparisons, and realized
            sale ledgers across flagship serialized runs.
          </p>
        </div>
        {showAdminManage && (
          <Link
            href="/admin/trackers"
            className="inline-flex items-center justify-center min-h-[38px] sm:min-h-0 text-xs border border-chocobo-gold/50 hover:border-chocobo-gold hover:bg-chocobo-gold/10 text-chocobo-gold font-semibold px-3 py-2 sm:py-1.5 rounded transition-colors"
          >
            Manage Trackers
          </Link>
        )}
      </div>

      <HubDirectory trackers={trackerList} defaultTrackerSlug={DEFAULT_TRACKER_SLUG} />
    </main>
  );
}
