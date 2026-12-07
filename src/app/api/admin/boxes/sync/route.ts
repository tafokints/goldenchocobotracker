import { revalidatePath, revalidateTag } from 'next/cache';
import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { SEALED_BOXES_CACHE_TAG } from '@/lib/sealed-store';

export async function POST() {
  const session = await auth();
  if (!session?.user?.isAdmin) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  let workflowDispatched = false;
  let dispatchNote = 'Cache revalidated locally.';

  const ghToken = process.env.GITHUB_DISPATCH_TOKEN?.trim();
  const ghRepo = process.env.GITHUB_REPO_SLUG?.trim() || 'tafokints/goldenchocobotracker';

  if (ghToken) {
    try {
      const res = await fetch(
        `https://api.github.com/repos/${ghRepo}/actions/workflows/sync-sealed-prices.yml/dispatches`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ghToken}`,
            Accept: 'application/vnd.github+json',
            'User-Agent': 'SerializedTracker-Admin',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ref: 'main' }),
        }
      );
      if (res.status === 204 || res.ok) {
        workflowDispatched = true;
        dispatchNote = 'GitHub Actions daily sync workflow dispatched and cache revalidated.';
      } else {
        dispatchNote = `GitHub dispatch returned HTTP ${res.status}; cache revalidated.`;
      }
    } catch (err) {
      dispatchNote = `GitHub dispatch failed (${err instanceof Error ? err.message : 'unknown'}); cache revalidated.`;
    }
  } else {
    dispatchNote =
      'ISR cache revalidated. Set GITHUB_DISPATCH_TOKEN in Vercel to trigger the GitHub Actions sync directly from here.';
  }

  revalidateTag(SEALED_BOXES_CACHE_TAG);
  revalidatePath('/');
  revalidatePath('/boxes');
  revalidatePath('/boxes/deals');
  revalidatePath('/boxes/compare');
  revalidatePath('/boxes/[slug]', 'page');
  revalidatePath('/boxes/sets');
  revalidatePath('/boxes/sets/[setCode]', 'page');
  revalidatePath('/partners');
  revalidatePath('/llms.txt');
  revalidatePath('/golden-chocobo/stats');
  revalidatePath('/the-one-ring-poster/stats');
  revalidatePath('/edgar-markov');
  revalidatePath('/edgar-markov/stats');

  return NextResponse.json({
    ok: true,
    workflowDispatched,
    message: dispatchNote,
    timestamp: new Date().toISOString(),
  });
}
