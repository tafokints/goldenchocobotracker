import { revalidatePath, revalidateTag } from 'next/cache';
import { NextResponse } from 'next/server';
import { SEALED_BOXES_CACHE_TAG } from '@/lib/sealed-store';

export async function POST(request: Request) {
  const secret = process.env.REVALIDATE_SECRET?.trim();
  if (!secret) {
    return NextResponse.json(
      { error: 'REVALIDATE_SECRET is not configured' },
      { status: 503 }
    );
  }

  const authHeader = request.headers.get('authorization') || '';
  if (authHeader !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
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
  revalidatePath('/sitemap.xml');

  return NextResponse.json({
    revalidated: true,
    timestamp: new Date().toISOString(),
  });
}
