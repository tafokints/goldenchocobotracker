import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth } from '@/auth';
import AdminBoxesSyncButton from '@/components/AdminBoxesSyncButton';
import { listRecentSealedSyncRuns, listSealedProducts } from '@/lib/sealed-store';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Sealed Boxes Sync | Admin',
  robots: { index: false, follow: false },
};

export default async function AdminBoxesPage() {
  const session = await auth();
  if (!session?.user?.isAdmin) {
    redirect('/admin');
  }

  const [products, runs] = await Promise.all([
    listSealedProducts(),
    listRecentSealedSyncRuns(12),
  ]);

  const tcgPriced = products.filter((p) => p.latestTcgMarketCents !== null).length;
  const ebayPriced = products.filter((p) => p.latestEbayMarketCents !== null).length;
  const linkedTrackers = products.filter((p) => p.trackerId !== null).length;

  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-10 space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-chocobo-gold/20 pb-4">
        <div>
          <h1 className="font-serif text-2xl font-bold text-chocobo-gold">
            Sealed Collector Boxes Sync
          </h1>
          <p className="text-xs text-chocobo-light/65 mt-1">
            Monitor daily TCGCSV + PriceCharting ingestion runs and trigger cache revalidation.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <Link href="/boxes" className="text-chocobo-gold hover:underline">
            View /boxes →
          </Link>
          <Link href="/admin" className="border border-chocobo-gold/40 px-3 py-1.5 rounded text-chocobo-gold hover:bg-chocobo-gold/10">
            ← Admin
          </Link>
        </div>
      </header>

      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-lg border border-chocobo-gold/20 bg-chocobo-surface/80 p-4">
          <div className="text-[10px] uppercase text-chocobo-light/55">Active SKUs</div>
          <div className="mt-1 font-serif text-2xl font-bold text-chocobo-gold tabular-nums">
            {products.length}
          </div>
        </div>
        <div className="rounded-lg border border-chocobo-gold/20 bg-chocobo-surface/80 p-4">
          <div className="text-[10px] uppercase text-chocobo-light/55">TCGplayer Priced</div>
          <div className="mt-1 font-serif text-2xl font-bold text-chocobo-light tabular-nums">
            {tcgPriced}
          </div>
        </div>
        <div className="rounded-lg border border-chocobo-gold/20 bg-chocobo-surface/80 p-4">
          <div className="text-[10px] uppercase text-chocobo-light/55">PriceCharting Priced</div>
          <div className="mt-1 font-serif text-2xl font-bold text-orange-300 tabular-nums">
            {ebayPriced}
          </div>
        </div>
        <div className="rounded-lg border border-chocobo-gold/20 bg-chocobo-surface/80 p-4">
          <div className="text-[10px] uppercase text-chocobo-light/55">Tracker-Linked SKUs</div>
          <div className="mt-1 font-serif text-2xl font-bold text-emerald-300 tabular-nums">
            {linkedTrackers}
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/80 p-5 space-y-3">
        <h2 className="font-serif text-lg font-bold text-chocobo-gold">Manual Trigger</h2>
        <AdminBoxesSyncButton />
      </section>

      <section className="rounded-xl border border-chocobo-gold/20 bg-chocobo-surface/80 overflow-hidden">
        <div className="border-b border-chocobo-gold/15 px-5 py-3">
          <h2 className="font-serif text-lg font-bold text-chocobo-gold">Recent Sync Runs</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-chocobo-gold/15 text-chocobo-light/55 uppercase">
                <th className="py-2.5 px-4">Started (UTC)</th>
                <th className="py-2.5 px-3">Trigger</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">TCGCSV</th>
                <th className="py-2.5 px-3 text-right">PriceCharting</th>
                <th className="py-2.5 px-4">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-chocobo-gold/10">
              {runs.map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 px-4 tabular-nums text-chocobo-light/80">
                    {r.startedAt.replace('T', ' ').slice(0, 19)}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-chocobo-light/70">{r.trigger}</td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`rounded px-2 py-0.5 font-semibold ${
                        r.status === 'success'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : r.status === 'partial'
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {r.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-chocobo-gold">
                    {r.tcgUpdatedCount}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-orange-300">
                    {r.pcUpdatedCount}
                  </td>
                  <td className="py-2.5 px-4 text-chocobo-light/60 max-w-xs truncate">
                    {r.errorSummary ?? 'OK'}
                  </td>
                </tr>
              ))}
              {runs.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-chocobo-light/50">
                    No sync runs recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
