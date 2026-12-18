import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../utils/firebase', () => ({
  db: null,
  auth: null,
  app: null,
  isFirebaseConfigured: false,
}));

import { fetchAdminCloudMetrics, getCatalogAdminOverview } from './adminAnalyticsService';
import {
  clearProfileSyncCache,
  computeLocalUserSummaryStats,
  setLocalWebUsers,
  syncUserProfileSummary,
} from './userService';
import { ALL_CARDS, ALL_SETS } from '../data/catalogue';
import type { CollectionProfile } from '../types/collection';
import type { Deck } from '../types/deck';

describe('adminAnalyticsService & userService', () => {
  beforeEach(() => {
    setLocalWebUsers([]);
    clearProfileSyncCache();
  });

  it('aggregates active windows and collection totals from web users', async () => {
    const now = Date.now();
    setLocalWebUsers([
      {
        uid: 'u1',
        email: 'a@test.com',
        displayName: 'User A',
        photoURL: null,
        lastLoginAt: now - 1000 * 60 * 30, // 30m ago
        binderCount: 2,
        uniqueCardsOwned: 100,
        totalCardsOwned: 250,
        deckCount: 3,
      },
      {
        uid: 'u2',
        email: 'b@test.com',
        displayName: 'User B',
        photoURL: null,
        lastLoginAt: now - 1000 * 60 * 60 * 24 * 5, // 5d ago
        binderCount: 1,
        uniqueCardsOwned: 20,
        totalCardsOwned: 40,
        deckCount: 1,
      },
      {
        uid: 'u3',
        email: 'c@test.com',
        displayName: 'User C',
        photoURL: null,
        lastLoginAt: now - 1000 * 60 * 60 * 24 * 45, // 45d ago
        binderCount: 1,
        uniqueCardsOwned: 5,
        totalCardsOwned: 5,
        deckCount: 0,
      },
    ]);

    const metrics = await fetchAdminCloudMetrics();
    expect(metrics.users.total).toBe(3);
    expect(metrics.users.active24h).toBe(1);
    expect(metrics.users.active7d).toBe(2);
    expect(metrics.users.active30d).toBe(2);
    expect(metrics.users.totalBindersAcrossUsers).toBe(4);
    expect(metrics.users.totalUniqueCardsAcrossUsers).toBe(125);
    expect(metrics.users.totalCardsAcrossUsers).toBe(295);
    expect(metrics.users.totalDecksAcrossUsers).toBe(4);
  });

  it('computes Lorcana user summary stats across multiple binders without double counting unique ids', () => {
    const now = Date.now();
    const profiles: Record<string, CollectionProfile> = {
      b1: {
        id: 'b1',
        name: 'Main',
        cards: {
          '1-1': { cardId: '1-1', variants: { normal: 2, foil: 1 }, updatedAt: now },
          '1-2': { cardId: '1-2', variants: { foil: 1 }, updatedAt: now },
        },
        createdAt: now,
        updatedAt: now,
      },
      b2: {
        id: 'b2',
        name: 'Trades',
        cards: {
          '1-1': { cardId: '1-1', variants: { normal: 3 }, updatedAt: now },
          '1-3': { cardId: '1-3', variants: {}, isWishlist: true, updatedAt: now },
        },
        createdAt: now,
        updatedAt: now,
      },
    };
    const decks = [{ id: 'd1' }, { id: 'd2' }] as Deck[];

    const stats = computeLocalUserSummaryStats(profiles, decks);
    expect(stats).toEqual({
      binderCount: 2,
      uniqueCardsOwned: 2,
      totalCardsOwned: 7,
      deckCount: 2,
    });
  });

  it('keeps local cache fresh and skips unchanged profile summary hashes', async () => {
    const wrote1 = await syncUserProfileSummary(
      { uid: 'test-u1', email: 'test@lore.tcgcount.com', displayName: 'Illumineer', photoURL: null },
      { binderCount: 1, uniqueCardsOwned: 10, totalCardsOwned: 25, deckCount: 2 }
    );
    expect(wrote1).toBe(false); // Mocked offline Firebase in unit test env

    const metrics = await fetchAdminCloudMetrics();
    expect(metrics.users.total).toBe(1);
    expect(metrics.users.list[0]?.uid).toBe('test-u1');
    expect(metrics.users.list[0]?.totalCardsOwned).toBe(25);
  });

  it('computes accurate catalog distribution across the full Lorcana catalogue', () => {
    const overview = getCatalogAdminOverview(ALL_CARDS, ALL_SETS);
    expect(overview.totalCards).toBe(ALL_CARDS.length);
    expect(overview.totalSets).toBe(ALL_SETS.length);
    expect(overview.byInk.length).toBeGreaterThanOrEqual(6);
    expect(overview.byType.length).toBeGreaterThanOrEqual(5);
    expect(overview.byRarity.length).toBeGreaterThan(0);
    expect(overview.topSets[0]?.count).toBeGreaterThan(0);
    expect(overview.inkablePercent).toBeGreaterThan(0);
    expect(overview.inkablePercent).toBeLessThanOrEqual(100);
  });
});
