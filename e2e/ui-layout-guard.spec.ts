import { test, expect, type Page } from '@playwright/test';
import { openApp } from './helpers';

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
];

async function collectLayoutAudit(page: Page) {
  return page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;

    const isVisible = (el: Element): boolean => {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const describe = (el: Element) =>
      `${el.tagName.toLowerCase()}[${(
        el.getAttribute('data-testid') ||
        el.getAttribute('aria-label') ||
        el.textContent ||
        el.getAttribute('title') ||
        ''
      )
        .trim()
        .slice(0, 28)}]`;

    const header = document.querySelector('header');
    const headerOverlaps: string[] = [];
    const headerOutOfBounds: string[] = [];
    if (header) {
      const raw = Array.from(header.querySelectorAll('button, a, img, span.rounded-full, span.uppercase')).filter(isVisible);
      const items = raw.filter((el) => !raw.some((other) => other !== el && other.contains(el)));

      for (let i = 0; i < items.length; i++) {
        const aEl = items[i];
        const a = aEl.getBoundingClientRect();
        if (a.left < -1 || a.right > window.innerWidth + 1) {
          headerOutOfBounds.push(`${describe(aEl)} (${Math.round(a.left)}..${Math.round(a.right)})`);
        }
        for (let j = i + 1; j < items.length; j++) {
          const bEl = items[j];
          const b = bEl.getBoundingClientRect();
          const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (overlapX > 1 && overlapY > 1) {
            headerOverlaps.push(
              `${describe(aEl)} vs ${describe(bEl)} (${Math.round(overlapX)}x${Math.round(overlapY)}px)`
            );
          }
        }
      }
    }

    const tiles = Array.from(document.querySelectorAll('[data-testid="card-tile"]')).filter(isVisible);
    const rows = new Map<number, DOMRect[]>();
    const cardOverlaps: string[] = [];

    for (const tile of tiles) {
      const rect = tile.getBoundingClientRect();
      const rowKey = Math.round(rect.top / 4) * 4;
      const list = rows.get(rowKey) ?? [];
      list.push(rect);
      rows.set(rowKey, list);

      const addBtn = tile.querySelector('button[aria-label="Add one copy"]');
      const priceBadge = tile.querySelector('div[title^="Market Price:"]');
      if (addBtn && priceBadge) {
        const a = priceBadge.getBoundingClientRect();
        const b = addBtn.getBoundingClientRect();
        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (overlapX > 1 && overlapY > 1) {
          cardOverlaps.push(
            `${tile.getAttribute('data-card-id')}: price vs + (${Math.round(overlapX)}x${Math.round(overlapY)}px)`
          );
        }
      }
    }

    const unevenRows: string[] = [];
    for (const [top, rects] of rows.entries()) {
      if (rects.length < 2) continue;
      const heights = rects.map((r) => r.height);
      const diff = Math.max(...heights) - Math.min(...heights);
      if (diff > 1) {
        unevenRows.push(`row@${top}px diff=${diff.toFixed(1)}px (${heights.map((h) => h.toFixed(1)).join(', ')})`);
      }
    }

    return { overflow, headerOverlaps, headerOutOfBounds, unevenRows, cardOverlaps, tileCount: tiles.length };
  });
}

test.describe('UI Layout Guard', () => {
  test('maintains overflow-free, aligned layout across viewports in collection view', async ({ page }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await openApp(page);
    await page.locator('[data-testid="card-tile"]').first().waitFor({ timeout: 10_000 });

    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(150);

      const report = await collectLayoutAudit(page);
      expect(report.tileCount, `Expected cards at ${vp.width}x${vp.height}`).toBeGreaterThan(0);
      expect(report.overflow, `Horizontal overflow at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(1);
      expect(report.headerOutOfBounds, `Header out-of-bounds at ${vp.width}x${vp.height}`).toEqual([]);
      expect(report.headerOverlaps, `Header overlaps at ${vp.width}x${vp.height}`).toEqual([]);
      expect(report.unevenRows, `Uneven card row heights at ${vp.width}x${vp.height}`).toEqual([]);
      expect(report.cardOverlaps, `Price vs + button overlap at ${vp.width}x${vp.height}`).toEqual([]);
    }

    expect(pageErrors, 'Uncaught page errors').toEqual([]);
    expect(consoleErrors, 'Console errors').toEqual([]);
  });

  test('maintains overflow-free header across viewports in deck builder view', async ({ page }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.goto('/?mode=deck');
    await page.locator('header').waitFor({ timeout: 10_000 });
    await page.locator('[data-testid="fleet-app-switcher"]:visible').first().waitFor({ timeout: 10_000 });

    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(150);

      const report = await collectLayoutAudit(page);
      expect(report.overflow, `Horizontal overflow on deck view at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(1);
      expect(report.headerOutOfBounds, `Deck header out-of-bounds at ${vp.width}x${vp.height}`).toEqual([]);
      expect(report.headerOverlaps, `Deck header overlaps at ${vp.width}x${vp.height}`).toEqual([]);
    }

    expect(pageErrors, 'Uncaught page errors').toEqual([]);
    expect(consoleErrors, 'Console errors').toEqual([]);
  });
});
