import { notFound } from 'next/navigation';

/**
 * Catch-all inside `/t/[trackerSlug]` so unmatched subpaths like `/t/the-one-ring-poster/nope-404`
 * stay inside the tracker layout and render `src/app/t/[trackerSlug]/not-found.tsx` instead of
 * falling through to the root Golden Chocobo 404 page.
 */
export default function TrackerUnknownSubroutePage(): never {
  notFound();
}
