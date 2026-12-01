'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

export default function HubAdminLink() {
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/me', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { isAdmin?: boolean } | null) => {
        if (active && data?.isAdmin) {
          setIsAdmin(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!isAdmin) return null;

  return (
    <Link
      href="/admin/trackers"
      className="inline-flex items-center justify-center min-h-[38px] sm:min-h-0 text-xs border border-chocobo-gold/50 hover:border-chocobo-gold hover:bg-chocobo-gold/10 text-chocobo-gold font-semibold px-3 py-2 sm:py-1.5 rounded transition-colors"
    >
      Manage Trackers
    </Link>
  );
}
