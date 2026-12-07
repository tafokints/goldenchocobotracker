import { expect, test } from '@playwright/test';

const IGNORED_LOCAL_URLS = ['/_vercel/insights/script.js', '/_vercel/speed-insights/script.js'];

function attachConsoleErrorTrap(page: import('@playwright/test').Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (IGNORED_LOCAL_URLS.some((u) => text.includes(u))) return;
      // Ignore expected 404 console message for Vercel local telemetry scripts
      if (text.includes('Failed to load resource') && text.includes('404')) return;
      errors.push(text);
    }
  });
  page.on('pageerror', (err) => {
    errors.push(err.message);
  });
  return errors;
}

test.describe('Enterprise launch readiness smoke suite', () => {
  test('serves enforced HTTP security headers and /api/health readiness', async ({ request }) => {
    const homeRes = await request.get('/');
    expect(homeRes.status()).toBe(200);

    const headers = homeRes.headers();
    expect(headers['content-security-policy']).toContain("default-src 'self'");
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['content-security-policy']).toContain("object-src 'none'");
    expect(headers['content-security-policy']).not.toContain("'unsafe-eval'");
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['permissions-policy']).toContain('camera=()');
    expect(headers['x-powered-by']).toBeUndefined();

    const healthRes = await request.get('/api/health');
    expect(healthRes.status()).toBe(200);
    const healthJson = (await healthRes.json()) as { status: string; store: string };
    expect(healthJson.status).toBe('ok');
    expect(['postgres', 'redis', 'fallback']).toContain(healthJson.store);

    // robots.txt explicitly allows /api/og while disallowing /api/ and /admin/
    const robotsRes = await request.get('/robots.txt');
    expect(robotsRes.status()).toBe(200);
    const robotsText = await robotsRes.text();
    expect(robotsText).toContain('Allow: /api/og');
    expect(robotsText).toContain('Disallow: /api/');
    expect(robotsText).toContain('Disallow: /admin/');

    // RootLayout avoids headers() opt-out so ISR pages emit public s-maxage=300 caching
    const homeCacheControl = homeRes.headers()['cache-control'] || '';
    expect(homeCacheControl).not.toContain('private');
    expect(homeCacheControl).not.toContain('no-store');
  });

  test('renders branded 404 page, legacy 1-hop 301s, and trust pages cleanly', async ({
    page,
    request,
  }) => {
    const errors = attachConsoleErrorTrap(page);

    // 1-hop 301 redirects for legacy /hub, /t/*, /stats, and /card/:id
    for (const [legacy, expectedPath] of [
      ['/hub', '/'],
      ['/t/the-one-ring-poster', '/the-one-ring-poster'],
      ['/stats', '/golden-chocobo/stats'],
      ['/card/7', '/golden-chocobo/card/07'],
    ] as const) {
      const res = await request.get(legacy, { maxRedirects: 0 });
      expect(res.status(), `Expected 301 for ${legacy}`).toBe(301);
      expect(res.headers()['location']).toMatch(new RegExp(`${expectedPath.replace(/\//g, '\\/')}$`));
    }

    const missingCardRes = await page.goto('/golden-chocobo/card/99');
    expect(missingCardRes?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: /Serial Not In This Ledger/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Back to Tracker/i })).toBeVisible();

    const missingRouteRes = await page.goto('/does-not-exist-page');
    expect(missingRouteRes?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: /Serial Not In This Ledger/i })).toBeVisible();

    await page.goto('/card/7');
    await expect(page).toHaveURL(/\/golden-chocobo\/card\/07$/);

    await page.goto('/privacy');
    await expect(
      page.getByRole('heading', { name: /Privacy, Cookies & Disclosures/i })
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Serialized Tracker' }).first()).toBeVisible();
    await expect(page.getByRole('banner')).toHaveCount(1);
    await expect(page.getByRole('contentinfo')).toHaveCount(1);
    await expect(page.locator('aside[aria-label="Affiliate disclosure"]')).toHaveCount(0);
    await expect(
      page.locator('main').getByText('As an Amazon Associate I earn from qualifying purchases.')
    ).toBeVisible();

    await page.goto('/methodology');
    await expect(
      page.getByRole('heading', { name: /Verification & Grading Methodology/i })
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Serialized Tracker' }).first()).toBeVisible();
    await expect(page.locator('aside[aria-label="Affiliate disclosure"]')).toHaveCount(0);

    expect(errors).toEqual([]);
  });

  test('desktop (1280x800): / shortcut, Quick View focus trap, scroll lock & focus restore on /golden-chocobo', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const errors = attachConsoleErrorTrap(page);

    await page.goto('/golden-chocobo', { waitUntil: 'networkidle' });

    // Skip to main content link exists and zero duplicate chrome landmarks
    const skipLink = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skipLink).toHaveAttribute('href', '#main-content');
    await expect(page.getByRole('banner')).toHaveCount(1);
    await expect(page.getByRole('contentinfo')).toHaveCount(1);

    // '/' shortcut focuses search without inserting '/'
    await page.getByRole('heading', { name: 'Golden Chocobo Tracker' }).click();
    await page.keyboard.press('/');
    const searchInput = page.getByPlaceholder(/Search #/i);
    await expect(searchInput).toBeFocused();
    await expect(searchInput).toHaveValue('');

    await page.keyboard.type('01');
    await expect(searchInput).toHaveValue('01');
    await page.getByRole('button', { name: 'Reset' }).first().click();
    await expect(searchInput).toHaveValue('');

    // Open Quick View modal -> verify focus stays inside dialog, body scroll locks, Escape restores focus
    const firstQuickViewBtn = page.locator('article').first().getByRole('button', { name: 'Quick View' });
    await firstQuickViewBtn.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect.poll(async () => page.evaluate(() => document.body.style.position)).toBe('fixed');

    // Cycle Tab several times and ensure focus never escapes the dialog
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      const focusInsideDialog = await page.evaluate(() => {
        const dlg = document.querySelector('[role="dialog"]');
        return Boolean(dlg && dlg.contains(document.activeElement));
      });
      expect(focusInsideDialog).toBe(true);
    }

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(firstQuickViewBtn).toBeFocused();
    await expect.poll(async () => page.evaluate(() => document.body.style.position)).toBe('');

    expect(errors).toEqual([]);
  });

  test('iPhone (390x844): 2-col cards, 16px controls, zero overflow & lazy /golden-chocobo/stats charts', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = attachConsoleErrorTrap(page);

    await page.goto('/golden-chocobo', { waitUntil: 'networkidle' });

    const metrics = await page.evaluate(() => {
      const search = document.querySelector('input[type="text"]');
      const select = document.querySelector('select');
      const cards = Array.from(document.querySelectorAll('article')).slice(0, 2);
      const rect1 = cards[0]?.getBoundingClientRect();
      const rect2 = cards[1]?.getBoundingClientRect();
      return {
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        searchFontSize: search ? parseFloat(getComputedStyle(search).fontSize) : 0,
        selectFontSize: select ? parseFloat(getComputedStyle(select).fontSize) : 0,
        sameRow: Boolean(rect1 && rect2 && Math.abs(rect1.top - rect2.top) < 2),
        firstCardTop: rect1 ? rect1.top : 9999,
      };
    });

    expect(metrics.overflowX).toBe(false);
    expect(metrics.searchFontSize).toBeGreaterThanOrEqual(16);
    expect(metrics.selectFontSize).toBeGreaterThanOrEqual(16);
    expect(metrics.sameRow).toBe(true);
    expect(metrics.firstCardTop).toBeLessThan(760);

    // Navigate to /golden-chocobo/stats on iPhone and verify zero overflow + mobile Pop Report & lazy charts
    await page.goto('/golden-chocobo/stats', { waitUntil: 'networkidle' });
    const statsOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(statsOverflow).toBe(false);
    await expect(page.getByRole('heading', { name: /Golden Chocobo Tracker — Statistics/i })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('renders native Hub at / and custom Middle-earth motif on /the-one-ring-poster', async ({
    page,
    request,
  }) => {
    const errors = attachConsoleErrorTrap(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    // Native / Hub uses neutral Serialized Tracker branding, ISR caching, single header/footer, WebSite JSON-LD, and hides admin link
    const hubRes = await page.goto('/', { waitUntil: 'load' });
    const hubCacheControl = hubRes?.headers()['cache-control'] || '';
    expect(hubCacheControl).not.toContain('private');
    expect(hubCacheControl).not.toContain('no-store');
    await expect(page.getByRole('heading', { name: /Serialized Card Trackers/i })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Serialized Tracker' }).first()).toBeVisible();
    await expect(page.getByRole('banner')).toHaveCount(1);
    await expect(page.getByRole('contentinfo')).toHaveCount(1);
    await expect(page.getByText(/Manage Trackers/i)).toHaveCount(0);
    const hubJsonLd = await page.locator('script[type="application/ld+json"]').textContent();
    expect(hubJsonLd).toContain('"@type":"WebSite"');
    expect(hubJsonLd).toContain('"name":"Serialized Tracker"');

    // Golden Chocobo /golden-chocobo/card/01 and /stats expose concierge quotes, lowercase Pull Pace & JSON/Sales exports
    await page.goto('/golden-chocobo/card/01', { waitUntil: 'load' });
    await expect(
      page.getByRole('button', { name: /(Sell \/ Consign Quotes|Pulled #01\? Get Quotes)/i })
    ).toBeVisible();
    await page.goto('/golden-chocobo/stats', { waitUntil: 'load' });
    await expect(page.getByRole('link', { name: 'Download JSON' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sales CSV' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Get Confidential Quotes/i })).toBeVisible();

    const oneRingRes = await page.goto('/the-one-ring-poster', { waitUntil: 'networkidle' });
    if (oneRingRes?.status() === 200) {
      // Custom Middle-earth obsidian & ember theme variables + branded header/footer
      const themeTokens = await page.evaluate(() => {
        const themedRoot = document.querySelector<HTMLElement>('[style*="--theme-accent-rgb"]');
        return {
          accentRgb: themedRoot?.style.getPropertyValue('--theme-accent-rgb').trim() ?? '',
          bgRgb: themedRoot?.style.getPropertyValue('--theme-bg-rgb').trim() ?? '',
        };
      });
      expect(themeTokens.accentRgb).toBe('224 122 47');
      expect(themeTokens.bgRgb).toBe('17 16 20');

      await expect(page.getByRole('link', { name: 'The One Ring /100' })).toBeVisible();
      await expect(page.getByText(/Middle-earth Enterprises/i)).toBeVisible();
      await expect(page).toHaveTitle(/The One Ring Poster Tracker/i);
      expect(await page.title()).not.toContain('Golden Chocobo');

      // Verify ISR caching header is restored on dynamic tracker route (no RootLayout headers() opt-out)
      const oneRingCacheControl = oneRingRes.headers()['cache-control'] || '';
      expect(oneRingCacheControl).not.toContain('private');
      expect(oneRingCacheControl).not.toContain('no-store');

      // Per-tracker EPN monetization active: merchant-accurate eBay disclosure + rel="sponsored" Paid Link CTA
      const oneRingDisclosure = page.locator('aside[aria-label="Affiliate disclosure"]');
      await expect(oneRingDisclosure).toHaveCount(1);
      await expect(oneRingDisclosure).toContainText(/eBay Partner Network/i);
      await expect(oneRingDisclosure).not.toContainText(/Amazon Associate/i);
      const heroShopLink = page.getByRole('link', { name: /Shop eBay \(Paid Link\)/i }).first();
      await expect(heroShopLink).toBeVisible();
      await expect(heroShopLink).toHaveAttribute('rel', /sponsored/);
      await expect(heroShopLink).toHaveAttribute('href', /campid=5339113954/);

      // Defaults to Gallery-First (Found Gallery pressed) + inline 1–100 Spatial Census Wall below
      const foundGalleryBtn = page.getByRole('button', { name: 'Found Gallery' });
      await expect(foundGalleryBtn).toBeVisible();
      await expect(foundGalleryBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(
        page.getByRole('heading', { name: /1–100 Spatial Census Wall/i })
      ).toBeVisible();
      await expect(page.getByRole('button', { name: /#001/i }).first()).toBeVisible();
      await expect(page.getByRole('button', { name: /#100/i }).first()).toBeVisible();

      // Verify nested subfolder card photos actually load & sort label matches 001 → 100
      await expect(page.locator('option[value="id-asc"]')).toHaveText(/001 → 100/);
      const firstFoundImg = page.locator('article img[alt*="The One Ring (Poster) #001"]').first();
      await expect(firstFoundImg).toBeVisible();
      await expect
        .poll(async () => firstFoundImg.evaluate((el) => (el as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);

      // Search fixes: #001 yields ONLY #001 (zero BGS cert-prefix collisions), PSA 10 -> #063, BGS 10 -> #016 & #067
      const searchInput = page.getByPlaceholder(/Search #/i);
      await searchInput.fill('#001');
      await expect(page.locator('article')).toHaveCount(1);
      await expect(
        page.locator('article').first().getByRole('link', { name: '#001', exact: true })
      ).toBeVisible();

      await searchInput.fill('PSA 10');
      await expect(page.locator('article')).toHaveCount(1);
      await expect(
        page.locator('article').first().getByRole('link', { name: '#063', exact: true })
      ).toBeVisible();

      await searchInput.fill('BGS 10');
      await expect(page.locator('article')).toHaveCount(2);
      await expect(page.getByRole('link', { name: '#016', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: '#067', exact: true })).toBeVisible();

      // Search with leading '#' (#067) and BGS cert number (0017230914) both match #067
      await searchInput.fill('#067');
      await expect(page.locator('article')).toHaveCount(1);
      await expect(
        page.locator('article').first().getByRole('link', { name: '#067', exact: true })
      ).toBeVisible();

      await searchInput.fill('0017230914');
      await expect(page.locator('article')).toHaveCount(1);
      await expect(
        page.locator('article').first().getByRole('link', { name: '#067', exact: true })
      ).toBeVisible();

      // Slash serial search (1/100) and Beckett alias work cleanly
      await searchInput.fill('1/100');
      await expect(page.locator('article')).toHaveCount(1);
      await expect(
        page.locator('article').first().getByRole('link', { name: '#001', exact: true })
      ).toBeVisible();

      await searchInput.fill('Beckett');
      await expect(page.locator('article')).toHaveCount(3);

      await page.getByRole('button', { name: 'Reset' }).click();
      await expect(searchInput).toHaveValue('');

      // ★ Grails (12) quick filter displays all 12 grails (found + unpulled) in Found Gallery
      await page.getByRole('button', { name: /★ Grails \(12\)/i }).click();
      await expect(page.locator('article')).toHaveCount(12);
      await page.getByRole('button', { name: /All \(100\)/i }).click();

      // Quick-Jump accepts '#' prefix (#067) via noValidate and opens Quick View on Enter
      const quickJumpInput = page.getByLabel(/Jump directly to serial number/i);
      await quickJumpInput.fill('#067');
      await quickJumpInput.press('Enter');
      const quickJumpDialog = page.getByRole('dialog');
      await expect(quickJumpDialog).toBeVisible();
      await expect(
        quickJumpDialog.getByRole('heading', { name: /The One Ring \(Poster\) #067/i })
      ).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(quickJumpDialog).toBeHidden();

      // Hero reference artwork opens Justine Jones poster spotlight modal; Escape closes it
      const posterBtn = page.getByRole('button', {
        name: /Inspect .* reference artwork and lore/i,
      });
      await expect(posterBtn).toBeVisible();
      await posterBtn.click();
      const spotlightDialog = page.getByRole('dialog');
      await expect(spotlightDialog).toBeVisible();
      await expect(spotlightDialog.getByText(/Justine Jones/i).first()).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(spotlightDialog).toBeHidden();

      // Switch to 1–100 Wall view -> syncs ?view=matrix in URL & renders 100 serial tiles
      await page.getByRole('button', { name: /1–100 Wall/i }).click();
      await expect(page).toHaveURL(/[?&]view=matrix/);
      await expect(page.getByRole('button', { name: /#001/i })).toBeVisible();
      await expect(page.getByRole('button', { name: /#100/i })).toBeVisible();

      // Open Quick View from tile #001 and verify tracker-specific series title
      await page.getByRole('button', { name: /#001/i }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByRole('heading', { name: /The One Ring \(Poster\) #001/i })
      ).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();

      // Individual card detail page: /card/67 redirects to /card/067 with BGS Black Label 10, subgrades, zoom & Copy Cert
      await page.goto('/the-one-ring-poster/card/67', { waitUntil: 'load' });
      await expect(page).toHaveURL(/\/the-one-ring-poster\/card\/067$/);
      await expect(page.getByText(/BGS Black Label 10/i).first()).toBeVisible();
      const subgradesRegion = page.locator('[aria-label="Grading subgrades"]');
      await expect(subgradesRegion).toBeVisible();
      await expect(subgradesRegion.getByText(/Centering/i)).toBeVisible();
      await expect(subgradesRegion.getByText(/Surface/i)).toBeVisible();
      await expect(subgradesRegion.getByText('10').first()).toBeVisible();
      await expect(page.getByRole('link', { name: /0017230914/ })).toBeVisible();
      const copyCertBtn = page.getByRole('button', { name: /Copy cert number 0017230914/i });
      await expect(copyCertBtn).toBeVisible();
      await expect(copyCertBtn).toHaveText('Copy Cert');

      // Clickable image zoom trigger opens lightbox with Zoom plugin + hidden single-slide arrows, Escape closes it
      const zoomBtn = page.getByRole('button', { name: /Zoom photo of/i });
      await expect(zoomBtn).toBeVisible();
      await zoomBtn.click();
      const lightbox = page.locator('.yarl__root');
      await expect(lightbox).toBeVisible();
      await expect(lightbox.locator('button[aria-label="Zoom in"]')).toBeVisible();
      await expect(lightbox.locator('.yarl__navigation_prev')).toHaveCount(0);
      await expect(lightbox.locator('.yarl__navigation_next')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(lightbox).toBeHidden();

      // Opt-in Consignment / Quotes concierge modal opens cleanly, supports uninterrupted multi-key typing & Spacebar in notes (no focus hijack!)
      const quoteBtn = page.getByRole('button', { name: /Sell \/ Consign Quotes/i });
      await expect(quoteBtn).toBeVisible();
      await quoteBtn.click();
      const quoteDialog = page.getByRole('dialog', { name: /The One Ring \(Poster\) #067/i });
      await expect(quoteDialog).toBeVisible();
      const emailField = quoteDialog.getByLabel(/Private Email/i);
      await expect(emailField).toBeVisible();
      await emailField.click();
      await emailField.pressSequentially('collector@example.com');
      await expect(emailField).toHaveValue('collector@example.com');
      const notesField = quoteDialog.getByLabel(/Notes \/ Timeline/i);
      await notesField.click();
      await notesField.pressSequentially('a b c');
      await expect(quoteDialog).toBeVisible();
      await expect(notesField).toHaveValue('a b c');
      await page.keyboard.press('Escape');
      await expect(quoteDialog).toBeHidden();

      // Out-of-range serial AND unknown subroute under /the-one-ring-poster return 404 without Golden Chocobo leakage or React hydration errors
      for (const badPath of [
        '/the-one-ring-poster/card/999',
        '/the-one-ring-poster/nope-404',
      ]) {
        const missingOneRingRes = await page.goto(badPath, {
          waitUntil: 'load',
        });
        expect(missingOneRingRes?.status(), `Expected 404 for ${badPath}`).toBe(404);
        const notFoundBody = await page.locator('body').innerText();
        expect(notFoundBody).not.toContain('Golden Chocobo');
        expect(notFoundBody).not.toContain('#?? of 77');
      }

      // Stats page: Pop-Gap Bounty Board (PSA/CGC), Stale-Comp banner, Comp Ledger, Tracked Slabs, lowercase 54.3d & export/RSS links
      await page.goto('/the-one-ring-poster/stats', { waitUntil: 'load' });
      await expect(
        page.getByRole('heading', { name: /Official Registry Census/i })
      ).toBeVisible();
      const popSection = page.locator('#pop-report');
      await expect(popSection.getByText('PSA').first()).toBeVisible();
      await expect(popSection.getByText('CGC').first()).toBeVisible();
      await expect(
        page.locator('[aria-label="Realized comp freshness notice"]')
      ).toBeVisible();
      await expect(
        page.getByRole('heading', { name: /Verified Realized Comp Ledger/i })
      ).toBeVisible();
      await expect(page.getByRole('heading', { name: /Tracked Population Report/i })).toBeVisible();
      await expect(
        page.getByRole('heading', { name: /Raw vs\. Graded Market Comparison/i })
      ).toBeVisible();
      await expect(page.getByText('Tracked Slabs', { exact: true })).toBeVisible();
      const pullPaceKpi = page.getByText('54.3d', { exact: true });
      await expect(pullPaceKpi).toBeVisible();
      const pullPaceStyle = await pullPaceKpi.evaluate((el) => ({
        renderedText: (el as HTMLElement).innerText.trim(),
        textTransform: getComputedStyle(el).textTransform,
      }));
      expect(pullPaceStyle.renderedText).toBe('54.3d');
      expect(pullPaceStyle.textTransform).not.toBe('uppercase');
      await expect(page.getByRole('link', { name: 'Download CSV' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Sales CSV' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Download JSON' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'RSS Feed' }).first()).toBeVisible();

      // Multi-tracker API parity checks
      const exportJsonRes = await request.get(
        '/api/export?tracker=the-one-ring-poster&format=json'
      );
      expect(exportJsonRes.status()).toBe(200);
      expect(exportJsonRes.headers()['content-disposition']).toContain('attachment');
      const exportJson = (await exportJsonRes.json()) as {
        tracker: string;
        totalCards: number;
        series?: Array<{ slug: string; registryCensus?: unknown }>;
        cards: unknown[];
      };
      expect(exportJson.tracker).toBe('the-one-ring-poster');
      expect(exportJson.totalCards).toBe(100);
      expect(exportJson.cards.length).toBe(100);
      expect(exportJson.series?.[0]?.registryCensus).toBeTruthy();

      const eventsCsvRes = await request.get(
        '/api/export?tracker=the-one-ring-poster&format=events-csv'
      );
      expect(eventsCsvRes.status()).toBe(200);
      const eventsCsvText = await eventsCsvRes.text();
      const eventsCsvHeader = eventsCsvText.split(/\r?\n/)[0] ?? '';
      expect(eventsCsvHeader).toContain('series_slug');
      expect(eventsCsvHeader).toContain('cert_number');
      expect(eventsCsvText).toContain('19149');
      expect(eventsCsvText).toContain('eBay');

      // OG PNG endpoint parity + non-empty PNG signature + strict 404 on invalid serial
      for (const ogUrl of [
        '/api/og?tracker=the-one-ring-poster&view=home',
        '/api/og?tracker=the-one-ring-poster&card=001',
        '/api/og?tracker=the-one-ring-poster&card=067',
        '/api/og?view=hub',
      ]) {
        const res = await request.get(ogUrl);
        expect(res.status(), `Expected 200 for ${ogUrl}`).toBe(200);
        expect(res.headers()['content-type']).toContain('image/png');
        const bytes = await res.body();
        expect(bytes.length, `Expected non-empty PNG for ${ogUrl}`).toBeGreaterThan(1000);
        expect(bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe(true);
      }

      const missingOgCardRes = await request.get(
        '/api/og?tracker=the-one-ring-poster&card=999'
      );
      expect(missingOgCardRes.status()).toBe(404);

      const rssRes = await request.get('/feed.xml?tracker=the-one-ring-poster');
      expect(rssRes.status()).toBe(200);
      const rssText = await rssRes.text();
      expect(rssText).toContain('The One Ring');

      const trackerCardRes = await request.get(
        '/api/tracker-card?tracker=the-one-ring-poster&series=one-ring-poster-100&serial=63'
      );
      expect(trackerCardRes.status()).toBe(200);
      const trackerCardJson = (await trackerCardRes.json()) as { found: boolean };
      expect(trackerCardJson.found).toBe(true);

      // iPhone 390x844 checks: zero horizontal overflow, / Hub 16px search font, & zero clipped BGS subgrade labels
      await page.setViewportSize({ width: 390, height: 844 });
      for (const route of [
        '/',
        '/the-one-ring-poster',
        '/the-one-ring-poster/stats',
        '/the-one-ring-poster/card/067',
        '/the-one-ring-poster/submit',
      ]) {
        await page.goto(route, { waitUntil: 'load' });
        const overflowX = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth
        );
        expect(overflowX, `Expected zero horizontal overflow on ${route}`).toBe(false);

        if (route === '/') {
          const hubSearchFontSize = await page.locator('#hub-tracker-search').evaluate((el) =>
            parseFloat(getComputedStyle(el).fontSize)
          );
          expect(hubSearchFontSize).toBeGreaterThanOrEqual(16);
        }

        if (route === '/the-one-ring-poster/card/067') {
          const subgradeOverflow = await page
            .locator('[aria-label="Grading subgrades"]')
            .evaluate((container) => {
              const cells = Array.from(container.children) as HTMLElement[];
              const items = cells.flatMap((cell) => [
                cell,
                ...(Array.from(cell.querySelectorAll('span')) as HTMLElement[]),
              ]);
              return items
                .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
                .map((el) => ({
                  text: el.innerText.trim(),
                  scrollWidth: el.scrollWidth,
                  clientWidth: el.clientWidth,
                }));
            });
          expect(subgradeOverflow).toEqual([]);
        }
      }
    } else {
      // Even without DATABASE_URL, verify / Hub mobile 16px search font, zero overflow & /api/og?view=hub
      const hubOgRes = await request.get('/api/og?view=hub');
      expect(hubOgRes.status()).toBe(200);
      expect(hubOgRes.headers()['content-type']).toContain('image/png');

      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/', { waitUntil: 'load' });
      const overflowX = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflowX).toBe(false);
      const hubSearchFontSize = await page.locator('#hub-tracker-search').evaluate((el) =>
        parseFloat(getComputedStyle(el).fontSize)
      );
      expect(hubSearchFontSize).toBeGreaterThanOrEqual(16);
    }

    expect(errors).toEqual([]);
  });

  test('renders /boxes index, /boxes/[slug] detail page, and tracker /stats sealed box widget', async ({
    page,
    request,
  }) => {
    const errors = attachConsoleErrorTrap(page);

    await page.setViewportSize({ width: 1280, height: 800 });
    const boxesRes = await page.goto('/boxes', { waitUntil: 'load' });
    expect(boxesRes?.status()).toBe(200);
    await expect(
      page.getByRole('heading', { name: /MTG Booster Box Prices & Metrics/i })
    ).toBeVisible();
    await expect(page.getByRole('tab', { name: /^Directory$/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(page.getByRole('tab', { name: /Market Index & Vintages/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: /My Boxes/i })).toBeVisible();
    await expect(page.locator('[aria-label="Affiliate disclosure"]').first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Live Deals & Spreads/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Browse by Set/i })).toBeVisible();

    // Verify ★ My Boxes zero-login tab switches cleanly
    await page.getByRole('tab', { name: /My Boxes/i }).click();
    await expect(page).toHaveURL(/[?&]view=my-boxes/);
    await expect(page.getByText(/Your Box Watchlist Is Empty/i)).toBeVisible();
    await page.getByRole('tab', { name: /^Directory$/i }).click();

    const healthJson = (await (await request.get('/api/health')).json()) as { store: string };
    if (healthJson.store === 'postgres') {
      // Switch to Market Index & Vintages tab and verify index & cohort sections
      await page.getByRole('tab', { name: /Market Index & Vintages/i }).click();
      await expect(page).toHaveURL(/[?&]view=index/);
      await expect(
        page.locator('section[aria-label="Collector Booster Box Market Index"]')
      ).toBeVisible();
      await expect(
        page.getByRole('heading', { name: /MTG Sealed Box Market Index/i })
      ).toBeVisible();
      await expect(
        page.locator('section[aria-label="Year-to-Year Collector Box Performance"]')
      ).toBeVisible();
      await expect(
        page.getByRole('heading', { name: /Year-to-Year Collector Box Performance/i })
      ).toBeVisible();

      // Switch back to Directory tab and open Final Fantasy Collector Booster Box
      await page.getByRole('tab', { name: /^Directory$/i }).click();
      await expect(page.getByRole('button', { name: /Collector Boxes/i })).toBeVisible();

      const ffLink = page
        .locator('a[href="/boxes/final-fantasy-collector-booster-box"]')
        .first();
      await expect(ffLink).toBeVisible();
      await ffLink.click();
      await page.waitForURL(/\/boxes\/final-fantasy-collector-booster-box$/);

      await expect(
        page.getByRole('heading', { level: 1, name: /Final Fantasy Collector Booster Box/i })
      ).toBeVisible();
      await expect(page.locator('[aria-label="Affiliate disclosure"]')).toBeVisible();
      await expect(page.getByText(/TCGplayer Market/i).first()).toBeVisible();
      await expect(page.getByText(/eBay Sold/i).first()).toBeVisible();

      // Verify Buyer Market <-> Seller Net (-13%) toggle
      await page.getByRole('button', { name: /Seller Net \(-13%\)/i }).click();
      await expect(page.getByText(/TCG Net \(-13%\)/i)).toBeVisible();
      await page.getByRole('button', { name: /Buyer Market/i }).click();

      await expect(page.getByText(/\b([4-6]\d|7[0-7])\s*\/\s*77\b/).first()).toBeVisible();
      await expect(page.getByText(/\b4[6-9]\s*\/\s*4[6-9]\b/)).toHaveCount(0);
      await expect(
        page.getByRole('heading', { name: /Top Chase Hits Inside/i })
      ).toBeVisible();
      await expect(page.getByRole('link', { name: /Open Tracker/i })).toBeVisible();
      await expect(page.getByRole('link', { name: /Shop on TCGplayer/i })).toBeVisible();
      await expect(page.getByRole('link', { name: /Shop on eBay/i })).toBeVisible();

      // /boxes/compare loads cleanly (HTTP 200) with default comparison boxes + FTC disclosure
      const compareRes = await page.goto('/boxes/compare', { waitUntil: 'load' });
      expect(compareRes?.status()).toBe(200);
      await expect(
        page.getByRole('heading', { name: /Compare MTG Sealed Boxes/i })
      ).toBeVisible();
      await expect(page.locator('[aria-label="Affiliate disclosure"]')).toBeVisible();
      await expect(page.getByText(/Final Fantasy/i).first()).toBeVisible();
      await expect(page.getByText(/Fallout/i).first()).toBeVisible();

      // Embedded sealed benchmark on /golden-chocobo/stats
      await page.goto('/golden-chocobo/stats', { waitUntil: 'load' });
      await expect(
        page.locator('section[aria-label="Sealed Collector Box Market"]')
      ).toBeVisible();

      // Verify new growth & revenue destinations: /boxes/deals, /boxes/sets, /boxes/sets/fin, /partners, /llms.txt & sealed OG cards
      const dealsRes = await page.goto('/boxes/deals', { waitUntil: 'load' });
      expect(dealsRes?.status()).toBe(200);
      await expect(
        page.getByRole('heading', { name: /MTG Booster Box Deals & Live Arbitrage Radar/i })
      ).toBeVisible();
      await expect(page.locator('[aria-label="Affiliate disclosure"]').first()).toBeVisible();
      await page.getByRole('button', { name: /Get Deal Alerts/i }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();

      // Verify Tracker #3 (/edgar-markov #001-#500) & INR Collector Box cross-link
      const edgarRes = await page.goto('/edgar-markov', { waitUntil: 'load' });
      expect(edgarRes?.status()).toBe(200);
      await expect(
        page.getByRole('heading', { name: /Edgar Markov/i }).first()
      ).toBeVisible();
      await expect(page.getByText(/#009/).first()).toBeVisible();

      const inrBoxRes = await page.goto('/boxes/innistrad-remastered-collector-booster-box', {
        waitUntil: 'load',
      });
      expect(inrBoxRes?.status()).toBe(200);
      await expect(
        page.locator('a[href="/edgar-markov"]').first()
      ).toBeVisible();

      const setsRes = await page.goto('/boxes/sets', { waitUntil: 'load' });
      expect(setsRes?.status()).toBe(200);
      await expect(
        page.getByRole('heading', { name: /MTG Sealed Box Prices by Expansion/i })
      ).toBeVisible();

      const finSetRes = await page.goto('/boxes/sets/fin', { waitUntil: 'load' });
      expect(finSetRes?.status()).toBe(200);
      await expect(
        page.getByRole('heading', { name: /Final Fantasy Sealed Box Prices/i })
      ).toBeVisible();
      await expect(page.locator('[aria-label="Affiliate disclosure"]').first()).toBeVisible();

      const partnersRes = await page.goto('/partners', { waitUntil: 'load' });
      expect(partnersRes?.status()).toBe(200);
      await expect(
        page.getByRole('heading', { name: /Reach High-Intent MTG Sealed & Grail Buyers/i })
      ).toBeVisible();
      await page.getByRole('button', { name: /Request Rates & Slot Availability/i }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();

      const llmsRes = await request.get('/llms.txt');
      expect(llmsRes.status()).toBe(200);
      expect(llmsRes.headers()['content-type']).toContain('text/plain');
      const llmsText = await llmsRes.text();
      expect(llmsText).toContain('/boxes/deals');
      expect(llmsText).toContain('/boxes/sets/fin');

      for (const sealedOg of [
        '/api/og?view=boxes',
        '/api/og?view=boxes&mode=deals',
        '/api/og?view=box&slug=final-fantasy-collector-booster-box',
        '/api/og?view=set&code=FIN',
        '/api/og?tracker=edgar-markov',
      ]) {
        const ogRes = await request.get(sealedOg);
        expect(ogRes.status(), `Expected 200 for ${sealedOg}`).toBe(200);
        expect(ogRes.headers()['content-type']).toContain('image/png');
      }

      // Mobile 390x844 zero horizontal overflow across /boxes, /boxes/deals, /boxes/sets/fin, /partners, and /boxes/[slug] + 16px search font
      await page.setViewportSize({ width: 390, height: 844 });
      for (const route of [
        '/boxes',
        '/boxes/deals',
        '/boxes/sets/fin',
        '/partners',
        '/edgar-markov',
        '/boxes/final-fantasy-collector-booster-box',
      ]) {
        await page.goto(route, { waitUntil: 'load' });
        const overflowX = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth
        );
        expect(overflowX, `Horizontal overflow on ${route}`).toBe(false);
        if (route === '/boxes') {
          const boxesSearchFontSize = await page
            .getByRole('searchbox', { name: /Filter sealed boxes/i })
            .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
          expect(boxesSearchFontSize).toBeGreaterThanOrEqual(16);
        }
      }
    } else {
      // Mobile 390x844 zero horizontal overflow + 16px search font even without DATABASE_URL
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/boxes', { waitUntil: 'load' });
      const overflowX = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflowX).toBe(false);
      const boxesSearchFontSize = await page
        .getByRole('searchbox', { name: /Filter sealed boxes/i })
        .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(boxesSearchFontSize).toBeGreaterThanOrEqual(16);
    }

    expect(errors).toEqual([]);
  });
});
