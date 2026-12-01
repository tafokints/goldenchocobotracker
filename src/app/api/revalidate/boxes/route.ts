import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';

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

  revalidatePath('/boxes');
  revalidatePath('/boxes/[slug]', 'page');
  revalidatePath('/golden-chocobo/stats');
  revalidatePath('/the-one-ring-poster/stats');
  revalidatePath('/sitemap.xml');

  return NextResponse.json({
    revalidated: true,
    timestamp: new Date().toISOString(),
  });
}
