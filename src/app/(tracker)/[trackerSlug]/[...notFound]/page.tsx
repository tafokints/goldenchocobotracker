import { notFound } from 'next/navigation';

/**
 * Catch-all inside `/[trackerSlug]` so unmatched subpaths like `/the-one-ring-poster/nope-404`
 * stay inside the tracker layout and render `src/app/(tracker)/[trackerSlug]/not-found.tsx` instead of
 * falling through to the root 404 page.
 */
export default function TrackerUnknownSubroutePage(): never {
  notFound();
}
