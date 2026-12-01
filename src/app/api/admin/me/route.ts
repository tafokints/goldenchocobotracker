import { NextResponse } from 'next/server';
import { auth } from '@/auth';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await auth().catch(() => null);
  return NextResponse.json(
    { isAdmin: Boolean(session?.user?.isAdmin) },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
