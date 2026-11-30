import { desc } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/auth';
import { consignmentInquiries, getDb, hasDatabaseEnv } from '@/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const adminCheck = await requireAdmin();
  if (!adminCheck.ok) {
    return adminCheck.response;
  }

  if (!hasDatabaseEnv()) {
    return NextResponse.json({ databaseConfigured: false, inquiries: [] });
  }

  const db = getDb();
  const rows = await db
    .select()
    .from(consignmentInquiries)
    .orderBy(desc(consignmentInquiries.createdAt))
    .limit(100);

  return NextResponse.json({ databaseConfigured: true, inquiries: rows });
}
