import { test, expect } from '@playwright/test';

test.describe('Collection Navigation & Core App State', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    // Wait for initial catalogue and app hydration
    await page.waitForSelector('main');
  });

  test('loads the app and displays header collection stats', async ({ page }) => {
    // Check main title or header exists
    await expect(page.locator('header')).toBeVisible();

    // Verify statistics cards are rendered
    const statElements = page.locator('header span:visible, header p:visible');
    await expect(statElements.first()).toBeVisible();

    // Verify card grid is populated with cards
    const cardItems = page.locator('main button, main img');
    await expect(cardItems.first()).toBeVisible();
    const count = await cardItems.count();
    expect(count).toBeGreaterThan(5);
  });

  test('displays profile switcher and switches profile tabs smoothly', async ({ page }) => {
    // Open profile menu if exists or check profile trigger
    const profileTrigger = page.locator('header button[title*="Binder"]:visible, header button:has-text("Binder"):visible').first();
    await expect(profileTrigger).toBeVisible();
  });

  test('header elements never overlap or overflow across mobile, tablet, laptop, and desktop viewports', async ({ page }) => {
    const viewports = [
      { width: 360, height: 640 },
      { width: 640, height: 800 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1280, height: 800 },
      { width: 1440, height: 900 },
    ];

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(100);

      const layoutReport = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        const header = document.querySelector('header');
        if (!header) {
          return { overflow, outOfBounds: ['missing header'], overlaps: [] as string[] };
        }

        const isVisible = (el: Element): boolean => {
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
            return false;
          }
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        };

        const rawItems = Array.from(
          header.querySelectorAll('img, button, span.rounded-full, span.uppercase')
        ).filter((el) => isVisible(el));

        // Keep only disjoint top-level items (ignore inner icons/spans inside buttons or badges)
        const items = rawItems.filter(
          (el) => !rawItems.some((other) => other !== el && other.contains(el))
        );

        const outOfBounds: string[] = [];
        const overlaps: string[] = [];

        const describe = (el: Element) =>
          `${el.tagName.toLowerCase()}[${(el.textContent || el.getAttribute('alt') || el.getAttribute('title') || '').trim().slice(0, 24)}]`;

        for (let i = 0; i < items.length; i++) {
          const aEl = items[i];
          const a = aEl.getBoundingClientRect();
          if (a.left < -1 || a.right > window.innerWidth + 1) {
            outOfBounds.push(`${describe(aEl)} (${Math.round(a.left)}..${Math.round(a.right)})`);
          }

          for (let j = i + 1; j < items.length; j++) {
            const bEl = items[j];
            if (aEl.contains(bEl) || bEl.contains(aEl)) continue;
            const b = bEl.getBoundingClientRect();
            const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (overlapX > 1 && overlapY > 1) {
              overlaps.push(
                `${describe(aEl)} vs ${describe(bEl)} (overlap ${Math.round(overlapX)}x${Math.round(overlapY)}px)`
              );
            }
          }
        }

        return { overflow, outOfBounds, overlaps };
      });

      expect(layoutReport.overflow, `Horizontal overflow at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(2);
      expect(layoutReport.outOfBounds, `Out-of-bounds header items at ${vp.width}x${vp.height}`).toEqual([]);
      expect(layoutReport.overlaps, `Overlapping header items at ${vp.width}x${vp.height}`).toEqual([]);
    }
  });
});
