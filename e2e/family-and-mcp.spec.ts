import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

test.describe('Family Mode & Remote MCP OAuth E2E', () => {
  test('creates Family Mode vault, isolates edits from personal binder, checks decks, and renders MCP OAuth UI', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('favicon')) {
        errors.push(msg.text());
      }
    });

    // Stub lore-cdn.tcgcount.com during E2E until the R2 custom domain DNS is attached
    // (runtime falls back to pub-*.r2.dev automatically via handleCardImageError).
    await page.route('https://lore-cdn.tcgcount.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' })
    );

    await openApp(page);

    // 1. Add 1st card in Personal Binder via card detail modal
    const tiles = page.locator('[data-testid="card-tile"]');
    await expect(tiles.first()).toBeVisible();
    await tiles.first().click();
    await expect(page.getByTestId('card-detail')).toBeVisible();
    await page.getByTestId('card-detail').getByRole('button', { name: /Add one/i }).first().click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('card-detail')).not.toBeVisible();
    await expect(page.getByTestId('stats-unique-owned')).toHaveText('1');

    // 2. Open ProfileManagerModal -> Family Mode, create seeded Family Vault
    await page
      .locator('[data-testid="desktop-binder-picker-btn"]:visible, [data-testid="mobile-binder-picker-btn"]:visible')
      .first()
      .click();
    await expect(page.getByTestId('binder-manager-modal')).toBeVisible();
    await page.getByTestId('btn-open-family-from-binders').click();

    await expect(page.getByTestId('family-mode-modal')).toBeVisible();
    await page.getByTestId('family-name-input').fill('Illumineer Family');
    await page.getByTestId('family-seed-checkbox').check();
    await page.getByTestId('btn-create-family').click();
    await expect(page.getByTestId('family-invite-code')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('family-mode-modal')).not.toBeVisible();

    await expect(page.getByTestId('stats-family-badge')).toBeVisible();
    await expect(page.getByTestId('stats-unique-owned')).toHaveText('1');

    // 3. Add a 2nd distinct card inside Family Vault only
    await tiles.nth(1).click();
    await expect(page.getByTestId('card-detail')).toBeVisible();
    await page.getByTestId('card-detail').getByRole('button', { name: /Add one/i }).first().click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('stats-unique-owned')).toHaveText('2');

    // 4. Switch back to Personal Binder and verify complete isolation (Zero Data Loss)
    await page
      .locator('[data-testid="desktop-binder-picker-btn"]:visible, [data-testid="mobile-binder-picker-btn"]:visible')
      .first()
      .click();
    await expect(page.getByTestId('binder-manager-modal')).toBeVisible();
    await page
      .locator('[data-testid^="binder-row-"]')
      .first()
      .getByRole('button', { name: 'Use', exact: true })
      .click();
    await expect(page.getByTestId('stats-family-badge')).toHaveCount(0);
    await expect(page.getByTestId('stats-unique-owned')).toHaveText('1');

    // 5. Switch back to Family Vault and verify Deck Builder Missing Cards checks Family Vault
    await page
      .locator('[data-testid="desktop-binder-picker-btn"]:visible, [data-testid="mobile-binder-picker-btn"]:visible')
      .first()
      .click();
    await page
      .locator('[data-testid^="family-binder-row-"]')
      .first()
      .getByRole('button', { name: 'Use Vault', exact: true })
      .click();
    await expect(page.getByTestId('stats-family-badge')).toBeVisible();

    // Open Deck Builder
    await page
      .locator('nav button:has-text("Decks"), button:has-text("Decks"):visible')
      .first()
      .click();
    await expect(page.getByText('Your Deck Vault')).toBeVisible();

    await page.locator('button:has-text("Create New Deck")').first().click();
    await page.locator('input[placeholder*="Ruby & Amethyst"]').fill('Family Steelsongs');
    await page.getByRole('button', { name: 'Create Deck', exact: true }).click();
    await expect(page.locator('h1:has-text("Family Steelsongs")')).toBeVisible();

    const catalogTab = page.locator('button:has-text("Search Cards")');
    if (await catalogTab.isVisible()) {
      await catalogTab.click();
    }
    await page.locator('button:has-text("+1"):visible').first().click();
    await page.locator('button:has-text("Missing Cards")').click();
    await expect(page.getByText('Missing Cards Check')).toBeVisible();
    await expect(page.getByText('"Illumineer Family"')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText('Missing Cards Check')).not.toBeVisible();

    // 6. Open MCP Connect Modal via ProfileManagerModal
    await page
      .locator('[data-testid="desktop-binder-picker-btn"]:visible, [data-testid="mobile-binder-picker-btn"]:visible')
      .first()
      .click();
    await page.getByTestId('btn-open-mcp-from-binders').click();
    await expect(page.getByTestId('mcp-connect-modal')).toBeVisible();
    await expect(page.getByTestId('mcp-endpoint-url')).toHaveValue(/\/mcp$/);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('mcp-connect-modal')).not.toBeVisible();

    // 7. Verify /oauth/authorize consent page (valid & invalid params) with 0 horizontal overflow
    await page.goto(
      '/oauth/authorize?response_type=code&client_id=test-client&redirect_uri=http%3A%2F%2F127.0.0.1%3A9999%2Fcb&code_challenge=abc123&code_challenge_method=S256&state=xyz'
    );
    await expect(page.getByTestId('mcp-oauth-consent-page')).toBeVisible();
    await expect(page.getByTestId('btn-oauth-signin')).toBeVisible();

    const overflowX = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflowX).toBeLessThanOrEqual(4);

    await page.goto('/oauth/authorize');
    await expect(page.getByTestId('oauth-invalid-params')).toBeVisible();

    expect(errors).toEqual([]);
  });
});
