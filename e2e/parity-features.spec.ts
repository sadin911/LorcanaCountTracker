import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

test('Set Progress modal opens from collection progress badge and filters sets', async ({ page }) => {
  await openApp(page);

  const progressBtn = page.getByTestId('collection-progress-btn');
  await expect(progressBtn).toBeVisible();
  await progressBtn.click();

  const modal = page.getByTestId('set-progress-modal');
  await expect(modal).toBeVisible();
  await expect(page.getByText('Set Completion Progress')).toBeVisible();
  await expect(page.getByTestId('set-progress-tab-main')).toBeVisible();
  await expect(page.getByTestId('set-progress-tab-promo')).toBeVisible();

  // Switch tab to Main Expansions and jump to Set 1
  await page.getByTestId('set-progress-tab-main').click();
  const set1Card = page.getByTestId('set-progress-card-1');
  await expect(set1Card).toBeVisible();
  await set1Card.click();

  await expect(modal).not.toBeVisible();
  await expect(page.getByText(/The First Chapter/i).first()).toBeVisible();
});

test('Share Collection modal generates offline ?shareData= URL and viewer renders binder', async ({
  page,
}) => {
  await openApp(page);

  // Seed one owned card in guest storage so the viewer displays a card
  await page.evaluate(() => {
    const now = Date.now();
    const guest = {
      activeProfileId: 'default-main-binder',
      profiles: {
        'default-main-binder': {
          id: 'default-main-binder',
          name: 'Parity Test Binder',
          icon: '✨',
          cards: {
            '1-1': { cardId: '1-1', variants: { normal: 2, foil: 1 }, updatedAt: now },
          },
          createdAt: now,
          updatedAt: now,
        },
      },
    };
    window.localStorage.setItem('lorcana_guest_profiles_v1', JSON.stringify(guest));
  });
  await page.reload();
  await expect(page.getByTestId('stats-unique-owned')).toHaveText('1');

  // Open Share modal (desktop button or mobile button)
  const desktopShare = page.getByTestId('btn-share-collection');
  const mobileShare = page.getByTestId('mobile-share-button');
  if (await desktopShare.isVisible()) {
    await desktopShare.click();
  } else {
    await mobileShare.click();
  }

  await expect(page.getByTestId('share-modal')).toBeVisible();
  await page.getByTestId('btn-generate-share-link').click();

  const urlInput = page.getByTestId('share-url-input');
  await expect(urlInput).toBeVisible();
  const shareUrl = await urlInput.inputValue();
  expect(shareUrl).toContain('?shareData=');

  // Navigate to offline share viewer
  await page.goto(shareUrl);
  const viewer = page.getByTestId('shared-collection-viewer');
  await expect(viewer).toBeVisible();
  await expect(viewer.getByText('Parity Test Binder')).toBeVisible();
  await expect(viewer.getByText('3 total copies')).toBeVisible();
  await expect(viewer.getByText('×3')).toBeVisible();
});

test('Hand Simulator deals 7-card opening hand, supports alter and +1 draw', async ({ page }) => {
  await openApp(page);

  // Go to Decks and create a quick deck with 10+ copies across multiple cards
  const deckNavBtn = page
    .locator('nav button:has-text("Decks"), button:has-text("Decks"):visible')
    .first();
  await deckNavBtn.click();
  await page.locator('button:has-text("Create New Deck")').first().click();
  await page.locator('input[placeholder*="Ruby & Amethyst"]').fill('Sim Test Deck');
  await page.getByRole('button', { name: 'Create Deck', exact: true }).click();
  await expect(page.locator('h1:has-text("Sim Test Deck")')).toBeVisible();

  const catalogTab = page.locator('button:has-text("Search Cards")');
  if (await catalogTab.isVisible()) {
    await catalogTab.click();
  }

  // Add 1 copy each of 9 different cards (enough for 7-card hand + alter + draw)
  const plusOneBtns = page.locator('button:has-text("+1")');
  await expect(plusOneBtns.first()).toBeVisible();
  for (let i = 0; i < 9; i++) {
    await plusOneBtns.nth(i).click();
  }
  await expect(page.getByText('9 / 60')).toBeVisible();

  // Open Hand Simulator
  await page.getByTestId('open-hand-sim-btn').click();
  const simModal = page.getByTestId('hand-simulator-modal');
  await expect(simModal).toBeVisible();
  await expect(page.getByTestId('sim-hand-count')).toHaveText('7');
  await expect(page.getByTestId('sim-library-count')).toHaveText('2');

  // Select 2 cards and Alter
  await page.getByTestId('sim-hand-card-0').click();
  await page.getByTestId('sim-hand-card-1').click();
  await page.getByTestId('btn-execute-alter').click();
  await expect(page.getByTestId('sim-hand-count')).toHaveText('7');
  await expect(page.getByTestId('sim-library-count')).toHaveText('2');

  // Draw +1 card
  await page.getByTestId('btn-draw-one').click();
  await expect(page.getByTestId('sim-hand-count')).toHaveText('8');
  await expect(page.getByTestId('sim-library-count')).toHaveText('1');
});

test('Admin route loads OAuth gate cleanly', async ({ page }) => {
  await page.goto('/?admin=true');
  await expect(page.getByText('Disney Lorcana Admin Console')).toBeVisible();
  await expect(page.getByText('OAuth Protected')).toBeVisible();
});
