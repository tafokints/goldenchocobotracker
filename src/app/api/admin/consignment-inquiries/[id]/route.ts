import { eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/auth';
import { auditLogs, consignmentInquiries, getDb, hasDatabaseEnv } from '@/db';
import { consignmentInquiryPatchSchema } from '@/lib/routing';

export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(request: NextRequest, context: RouteContext) {
  const adminCheck = await requireAdmin();
  if (!adminCheck.ok) {
    return adminCheck.response;
  }

  if (!hasDatabaseEnv()) {
    return NextResponse.json({ error: 'Database is not configured.' }, { status: 503 });
  }

  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: 'Invalid inquiry ID.' }, { status: 400 });
  }
  const body = await request.json().catch(() => null);
  const parsed = consignmentInquiryPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const db = getDb();
  const [existing] = await db
    .select()
    .from(consignmentInquiries)
    .where(eq(consignmentInquiries.id, id))
    .limit(1);

  if (!existing) {
    return NextResponse.json({ error: 'Inquiry not found.' }, { status: 404 });
  }

  const [updated] = await db
    .update(consignmentInquiries)
    .set({
      status: parsed.data.status ?? existing.status,
      adminNote:
        parsed.data.adminNote !== undefined ? parsed.data.adminNote : existing.adminNote,
      updatedAt: new Date(),
    })
    .where(eq(consignmentInquiries.id, id))
    .returning();

  const actorId = adminCheck.session.user.githubId || adminCheck.session.user.githubLogin || 'admin';
  await db.insert(auditLogs).values({
    actorId,
    actorLogin: adminCheck.session.user.githubLogin ?? null,
    action: 'consignment_inquiry.update',
    entityType: 'consignment_inquiry',
    entityId: id,
    beforeJson: { status: existing.status, adminNote: existing.adminNote },
    afterJson: { status: updated.status, adminNote: updated.adminNote },
  });

  return NextResponse.json({ success: true, inquiry: updated });
}
