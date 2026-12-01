'use client';

import { useState } from 'react';

export default function AdminBoxesSyncButton() {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  async function handleSync() {
    setLoading(true);
    setMessage(null);
    setIsError(false);
    try {
      const res = await fetch('/api/admin/boxes/sync', { method: 'POST' });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setIsError(true);
        setMessage(data.error || `Request failed (${res.status})`);
      } else {
        setMessage(data.message || 'Sync triggered.');
      }
    } catch (err) {
      setIsError(true);
      setMessage(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={handleSync}
        disabled={loading}
        className="rounded-lg bg-chocobo-gold px-4 py-2 text-xs font-bold text-chocobo-dark hover:bg-yellow-400 disabled:opacity-50 transition-colors"
      >
        {loading ? 'Triggering Sync...' : 'Sync Now / Revalidate Boxes'}
      </button>
      {message && (
        <p className={`text-xs ${isError ? 'text-rose-400' : 'text-emerald-300'}`}>{message}</p>
      )}
    </div>
  );
}
