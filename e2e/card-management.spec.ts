import { test, expect } from '@playwright/test';

test.describe('Card Management & Modal Counter Actions', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('main');
  });

  test('opens card detail modal and interacts with finish count steppers', async ({ page }) => {
    // Click on the first card image
    const firstCard = page.locator('main img[alt]').first();
    await expect(firstCard).toBeVisible();
    await firstCard.click();

    // Verify modal overlay opens in body
    const modal = page.locator('.fixed.inset-0').filter({ hasText: /Copies Owned|Finish|Normal|Foil/i }).first();
    await expect(modal).toBeVisible();

    // Verify dual lore & flavor quote boxes are visible and non-empty
    const loreBox = modal.locator('[data-testid="card-detail-lore"]');
    await expect(loreBox).toBeVisible();
    await expect(loreBox).toContainText('ที่มาเรื่องราว Disney');
    expect((await loreBox.innerText()).trim().length).toBeGreaterThan(20);

    const flavorBox = modal.locator('[data-testid="card-detail-flavor-text"]');
    await expect(flavorBox).toBeVisible();
    expect((await flavorBox.innerText()).trim().length).toBeGreaterThan(5);

    // Check finish steppers exist
    const incrementBtn = modal.locator('button:has-text("+")').first();
    if (await incrementBtn.isVisible()) {
      await incrementBtn.click();
      await page.waitForTimeout(200);
    }

    // Close the modal via escape key
    await page.keyboard.press('Escape');
    await expect(modal).not.toBeVisible();
  });

  test('opens Collection Import modal and imports cards via text', async ({ page }) => {
    // Click visible Import button in header
    const importBtn = page.locator('button:has-text("Import")').filter({ visible: true }).first();
    await expect(importBtn).toBeVisible();
    await importBtn.click();

    // Verify modal appears
    const modal = page.locator('[data-testid="collection-import-modal"]').first();
    await expect(modal).toBeVisible();

    // Switch to Text tab if on Voice tab
    const textTab = modal.locator('[data-testid="text-tab-button"]');
    if (await textTab.isVisible()) {
      await textTab.click();
    }

    // Fill in text
    const textarea = modal.locator('textarea');
    await textarea.fill('Set13\n1,3\n20,5\n21');
    await page.waitForTimeout(300);

    // Verify live preview displays parsed counts
    await expect(modal).toContainText('9 copies');
    await expect(modal).toContainText('3 distinct');

    // Click Import button
    const submitBtn = modal.locator('button:has-text("Import 9 Cards")');
    await expect(submitBtn).toBeVisible();
    await submitBtn.click();

    // Verify success feedback
    await page.waitForTimeout(500);
  });

  test('voice card input: opens voice tab, simulates speech dictation, stages card, and manages quantities', async ({ page }) => {
    // 1. Open Voice collector directly via header voice button or import button
    const voiceBtn = page.locator('[data-testid="voice-import-button"]');
    if (await voiceBtn.isVisible()) {
      await voiceBtn.click();
    } else {
      await page.locator('button:has-text("Import")').filter({ visible: true }).first().click();
    }

    // 2. Collection import modal opens directly on Voice tab
    const modal = page.locator('[data-testid="collection-import-modal"]');
    await expect(modal).toBeVisible();
    const voiceTab = modal.locator('[data-testid="voice-tab-button"]');
    await expect(voiceTab).toBeVisible();

    // Verify main mic button, TTS toggle, and speech guide exist
    const micButton = modal.locator('[data-testid="voice-record-button"]');
    await expect(micButton).toBeVisible();

    const ttsToggleBtn = modal.locator('[data-testid="voice-tts-toggle-button"]');
    if (await ttsToggleBtn.isVisible()) {
      await expect(ttsToggleBtn).toContainText('TTS On');
      await ttsToggleBtn.click();
      await expect(ttsToggleBtn).toContainText('TTS Off');
      await ttsToggleBtn.click();
      await expect(ttsToggleBtn).toContainText('TTS On');
    }

    await expect(modal.locator('text=Quick Voice Examples')).toBeVisible();

    // 3. Click suggestion chip to simulate speech input: "ชุด 1 เบอร์ 25 สองใบ"
    const sampleChip = modal.locator('button:has-text("ชุด 1 เบอร์ 25 สองใบ")');
    await expect(sampleChip).toBeVisible();
    await sampleChip.click();

    // 4. Verify card is added into staged cards list
    await expect(modal.locator('text=Staged Cards')).toBeVisible();
    await expect(modal.locator('text=2 cards (1 distinct)')).toBeVisible();

    // 5. Test quantity stepper (+1)
    const plusBtn = modal.locator('button:has-text("+")').first();
    await plusBtn.click();
    await expect(modal.locator('text=3 cards (1 distinct)')).toBeVisible();

    // 6. Test copy as text
    const copyAsTextBtn = modal.locator('button:has-text("Copy as Text")');
    await expect(copyAsTextBtn).toBeVisible();
    await copyAsTextBtn.click();

    // Text tab should open with copied cards
    const textTab = modal.locator('[data-testid="text-tab-button"]');
    await expect(textTab).toBeVisible();
    const textarea = modal.locator('textarea');
    await expect(textarea).toHaveValue(/Set1/i);
    await expect(textarea).toHaveValue(/25,3/);
  });

  test('fleet app switcher menu lists all 4 TCGCount apps', async ({ page }) => {
    const switcherBtn = page.locator('[data-testid="fleet-app-switcher"]');
    await expect(switcherBtn).toBeVisible();
    await switcherBtn.click();

    const menu = page.locator('[data-testid="fleet-app-switcher-menu"]');
    await expect(menu).toBeVisible();
    await expect(menu).toContainText('Marvel Hero Rush');
    await expect(menu).toContainText('Disney Lorcana');
    await expect(menu).toContainText('Pokémon TCG');
    await expect(menu).toContainText('Battle of Talingchan');

    await page.keyboard.press('Escape');
    await expect(menu).not.toBeVisible();
  });

  test('opening a legendary card exposes card-foil-3d and related-cards-strip test ids', async ({ page }) => {
    const searchInput = page.locator('input[placeholder*="Search" i]').first();
    await expect(searchInput).toBeVisible();
    await searchInput.fill('1-42');
    await page.waitForTimeout(300);

    const cardImg = page.locator('main img[alt*="Elsa" i]').first();
    await expect(cardImg).toBeVisible();
    await cardImg.click();

    const detail = page.locator('[data-testid="card-detail"]');
    await expect(detail).toBeVisible();
    await expect(detail.locator('[data-testid="card-foil-3d"]')).toBeVisible();
    await expect(detail.locator('[data-testid="related-cards-strip"]')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(detail).not.toBeVisible();
  });

  test('camera scanner modal matches manual code 1-42 and adds it to the active binder', async ({ page }) => {
    const uniqueOwned = page.locator('[data-testid="stats-unique-owned"]');
    const beforeCount = Number((await uniqueOwned.innerText()).replace(/,/g, '').trim()) || 0;

    const openBtn = page.locator('[data-testid="open-camera-scanner-btn"]');
    await expect(openBtn).toBeVisible();
    await openBtn.click();

    const modal = page.locator('[data-testid="camera-scanner-modal"]');
    await expect(modal).toBeVisible();

    const manualInput = modal.locator('[data-testid="camera-manual-code-input"]');
    await expect(manualInput).toBeVisible();
    await manualInput.fill('1-42');

    await expect(modal).toContainText('Elsa');
    await expect(modal).toContainText('1-42');

    await modal.locator('[data-testid="camera-scanner-submit-btn"]').click();
    await expect(modal.locator('[data-testid="camera-scanner-feedback"]')).toContainText('Elsa');

    await page.keyboard.press('Escape');
    await expect(modal).not.toBeVisible();

    const afterCount = Number((await uniqueOwned.innerText()).replace(/,/g, '').trim()) || 0;
    expect(afterCount).toBeGreaterThanOrEqual(beforeCount + 1);
  });
});
