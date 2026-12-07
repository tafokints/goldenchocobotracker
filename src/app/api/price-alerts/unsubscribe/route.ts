import { and, eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { getDb, hasDatabaseEnv, sealedPriceAlerts } from '@/db';
import { SITE_BRAND_NAME } from '@/lib/site-config';

export const dynamic = 'force-dynamic';

async function deactivateByToken(token: string, deactivateAllForDestination: boolean) {
  if (!hasDatabaseEnv() || !token || !/^[a-f0-9]{16,96}$/i.test(token)) {
    return false;
  }
  const db = getDb();
  const [found] = await db
    .select()
    .from(sealedPriceAlerts)
    .where(eq(sealedPriceAlerts.unsubscribeToken, token))
    .limit(1);

  if (!found) return false;

  if (deactivateAllForDestination) {
    await db
      .update(sealedPriceAlerts)
      .set({ isActive: false, updatedAt: new Date() })
      .where(
        and(
          eq(sealedPriceAlerts.channel, found.channel),
          eq(sealedPriceAlerts.destination, found.destination)
        )
      );
  } else {
    await db
      .update(sealedPriceAlerts)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(sealedPriceAlerts.id, found.id));
  }
  return true;
}

export async function POST(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token')?.trim() || '';
  const all = request.nextUrl.searchParams.get('all') === '1';
  const ok = await deactivateByToken(token, all);
  return NextResponse.json({ unsubscribed: ok }, { status: ok ? 200 : 404 });
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token')?.trim() || '';
  const all = request.nextUrl.searchParams.get('all') === '1';
  const ok = await deactivateByToken(token, all);

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex" />
  <title>Unsubscribe Price Alerts | ${SITE_BRAND_NAME}</title>
</head>
<body style="margin:0;background:#07080a;color:#f4f5f8;font-family:system-ui,-apple-system,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:20px;">
  <main style="max-width:460px;width:100%;background:#0e1015;border:1px solid rgba(255,255,255,0.12);border-radius:18px;padding:28px;text-align:center;">
    <div style="font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:#ff5a1f;font-weight:700;margin-bottom:8px;">${SITE_BRAND_NAME}</div>
    <h1 style="font-size:20px;margin:0 0 10px 0;color:#ffffff;">${
      ok ? 'Price Alerts Unsubscribed' : 'Alert Link Not Found or Already Inactive'
    }</h1>
    <p style="font-size:13px;color:#8a929e;line-height:1.55;margin:0 0 20px 0;">${
      ok
        ? 'Your sealed box price alert subscription has been deactivated immediately. You will not receive further notifications.'
        : 'This unsubscribe token was already deactivated or could not be found.'
    }</p>
    <a href="/boxes" style="display:inline-block;background:#ff5a1f;color:#ffffff;font-size:13px;font-weight:600;padding:10px 18px;border-radius:999px;text-decoration:none;">Return to Sealed Boxes →</a>
  </main>
</body>
</html>`;

  return new NextResponse(html, {
    status: ok ? 200 : 404,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}
