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
  });

  test('renders branded 404 page for invalid serials and trust pages cleanly', async ({ page }) => {
    const errors = attachConsoleErrorTrap(page);

    const missingCardRes = await page.goto('/card/99');
    expect(missingCardRes?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: /Serial Not In The Ledger/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Browse All 77 Cards/i })).toBeVisible();

    const missingRouteRes = await page.goto('/does-not-exist-page');
    expect(missingRouteRes?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: /Serial Not In The Ledger/i })).toBeVisible();

    await page.goto('/card/7');
    await expect(page).toHaveURL(/\/card\/07$/);

    await page.goto('/privacy');
    await expect(
      page.getByRole('heading', { name: /Privacy, Cookies & Disclosures/i })
    ).toBeVisible();
    await expect(
      page.locator('main').getByText('As an Amazon Associate I earn from qualifying purchases.')
    ).toBeVisible();

    await page.goto('/methodology');
    await expect(
      page.getByRole('heading', { name: /Verification & Grading Methodology/i })
    ).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('desktop (1280x800): / shortcut, Quick View focus trap, scroll lock & focus restore', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const errors = attachConsoleErrorTrap(page);

    await page.goto('/', { waitUntil: 'networkidle' });

    // Skip to main content link exists
    const skipLink = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skipLink).toHaveAttribute('href', '#main-content');

    // '/' shortcut focuses search without inserting '/'
    await page.getByRole('heading', { name: 'Golden Chocobo Tracker' }).click();
    await page.keyboard.press('/');
    const searchInput = page.getByPlaceholder(/Search #/i);
    await expect(searchInput).toBeFocused();
    await expect(searchInput).toHaveValue('');

    await page.keyboard.type('01');
    await expect(searchInput).toHaveValue('01');
    await page.getByRole('button', { name: 'Reset filters' }).first().click();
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

  test('iPhone (390x844): 2-col cards, 16px controls, zero overflow & lazy /stats charts', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = attachConsoleErrorTrap(page);

    await page.goto('/', { waitUntil: 'networkidle' });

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
    expect(metrics.firstCardTop).toBeLessThan(640);

    // Navigate to /stats on iPhone and verify zero overflow + mobile Pop Report & lazy charts
    await page.goto('/stats', { waitUntil: 'networkidle' });
    const statsOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(statsOverflow).toBe(false);
    await expect(page.getByRole('heading', { name: /Market & Pull Statistics/i })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('renders multi-tracker /hub and custom Middle-earth motif on /t/the-one-ring-poster', async ({
    page,
    request,
  }) => {
    const errors = attachConsoleErrorTrap(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    // /hub uses neutral Serialized Ledger branding and hides admin Manage Trackers from anonymous visitors
    await page.goto('/hub', { waitUntil: 'load' });
    await expect(page.getByRole('heading', { name: /Serialized Card Trackers/i })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Serialized Ledger' }).first()).toBeVisible();
    await expect(page.getByText(/Manage Trackers/i)).toHaveCount(0);

    const oneRingRes = await page.goto('/t/the-one-ring-poster', { waitUntil: 'networkidle' });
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

      // No Amazon affiliate disclosure banner (affiliateLinksEnabled === false) and no (Paid Link) on plain eBay links
      await expect(page.locator('aside[aria-label="Affiliate disclosure"]')).toHaveCount(0);
      await expect(page.getByText(/As an Amazon Associate/i)).toHaveCount(0);
      await expect(page.getByText('(Paid Link)')).toHaveCount(0);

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

      // Search with leading '#' (#067) and BGS cert number (0017230914) both match #067
      const searchInput = page.getByPlaceholder(/Search #/i);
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

      await page.getByRole('button', { name: 'Reset' }).click();
      await expect(searchInput).toHaveValue('');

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

      // Individual card detail page: /card/67 redirects to /card/067 with BGS Black Label 10, subgrades & cert
      await page.goto('/t/the-one-ring-poster/card/67', { waitUntil: 'load' });
      await expect(page).toHaveURL(/\/t\/the-one-ring-poster\/card\/067$/);
      await expect(page.getByText(/BGS Black Label 10/i).first()).toBeVisible();
      const subgradesRegion = page.locator('[aria-label="Grading subgrades"]');
      await expect(subgradesRegion).toBeVisible();
      await expect(subgradesRegion.getByText(/Centering/i)).toBeVisible();
      await expect(subgradesRegion.getByText(/Surface/i)).toBeVisible();
      await expect(subgradesRegion.getByText('10').first()).toBeVisible();
      await expect(page.getByRole('link', { name: /0017230914/ })).toBeVisible();

      // Out-of-range serial returns 404 without Golden Chocobo leakage
      const missingOneRingRes = await page.goto('/t/the-one-ring-poster/card/999', {
        waitUntil: 'load',
      });
      expect(missingOneRingRes?.status()).toBe(404);
      const notFoundBody = await page.locator('body').innerText();
      expect(notFoundBody).not.toContain('Golden Chocobo');
      expect(notFoundBody).not.toContain('#?? of 77');

      // Stats page: Pop-Gap Bounty Board (PSA/CGC), Stale-Comp banner, Comp Ledger & export/RSS links
      await page.goto('/t/the-one-ring-poster/stats', { waitUntil: 'load' });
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
      await expect(page.getByRole('link', { name: 'Download CSV' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Sales CSV' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'RSS Feed' }).first()).toBeVisible();

      // Multi-tracker API parity checks
      const exportJsonRes = await request.get(
        '/api/export?tracker=the-one-ring-poster&format=json'
      );
      expect(exportJsonRes.status()).toBe(200);
      const exportJson = (await exportJsonRes.json()) as {
        tracker: string;
        totalCards: number;
        cards: unknown[];
      };
      expect(exportJson.tracker).toBe('the-one-ring-poster');
      expect(exportJson.totalCards).toBe(100);
      expect(exportJson.cards.length).toBe(100);

      const eventsCsvRes = await request.get(
        '/api/export?tracker=the-one-ring-poster&format=events-csv'
      );
      expect(eventsCsvRes.status()).toBe(200);
      const eventsCsvText = await eventsCsvRes.text();
      expect(eventsCsvText).toContain('19149');
      expect(eventsCsvText).toContain('eBay');

      const ogRes = await request.get('/api/og?tracker=the-one-ring-poster&view=home');
      expect(ogRes.status()).toBe(200);
      expect(ogRes.headers()['content-type']).toContain('image/png');

      const ogCardRes = await request.get('/api/og?tracker=the-one-ring-poster&card=067');
      expect(ogCardRes.status()).toBe(200);
      expect(ogCardRes.headers()['content-type']).toContain('image/png');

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

      // iPhone 390x844 zero horizontal overflow checks across all key multi-tracker routes
      await page.setViewportSize({ width: 390, height: 844 });
      for (const route of [
        '/hub',
        '/t/the-one-ring-poster',
        '/t/the-one-ring-poster/stats',
        '/t/the-one-ring-poster/card/067',
        '/t/the-one-ring-poster/submit',
      ]) {
        await page.goto(route, { waitUntil: 'load' });
        const overflowX = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth
        );
        expect(overflowX, `Expected zero horizontal overflow on ${route}`).toBe(false);
      }
    } else {
      // Even without DATABASE_URL, verify /hub has zero mobile horizontal overflow
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/hub', { waitUntil: 'load' });
      const overflowX = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflowX).toBe(false);
    }

    expect(errors).toEqual([]);
  });
});
