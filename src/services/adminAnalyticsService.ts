import { collection, getDocs } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../utils/firebase';
import type { LorcanaCard, LorcanaSet } from '../types/card';
import type { CollectionProfile } from '../types/collection';
import { totalCopies } from '../types/collection';
import {
  fetchAllWebUsers,
  getLocalWebUsers,
  setLocalWebUsers,
  type UserSummaryStats,
  type WebUser,
} from './userService';

export interface AdminCloudMetrics {
  users: {
    total: number;
    active24h: number;
    active7d: number;
    active30d: number;
    totalBindersAcrossUsers: number;
    totalUniqueCardsAcrossUsers: number;
    totalCardsAcrossUsers: number;
    totalDecksAcrossUsers: number;
    list: WebUser[];
  };
  fetchedAt: number;
}

export interface CatalogAdminOverview {
  totalCards: number;
  totalSets: number;
  dualInkCount: number;
  inkableCount: number;
  inkablePercent: number;
  byInk: { ink: string; count: number; percent: number }[];
  byType: { cardType: string; count: number; percent: number }[];
  byRarity: { rarity: string; count: number; percent: number }[];
  topSets: { code: string; name: string; count: number }[];
}

const METRICS_CACHE_KEY = 'lorcana_admin_cloud_metrics_cache_v1';
let memoryMetricsCache: AdminCloudMetrics | null = null;

function readCachedMetricsRaw(): string | null {
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      return localStorage.getItem(METRICS_CACHE_KEY);
    }
  } catch {
    // ignore
  }
  return null;
}

function writeCachedMetricsRaw(raw: string): void {
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
      localStorage.setItem(METRICS_CACHE_KEY, raw);
    }
  } catch {
    // ignore
  }
}

export function getCachedAdminCloudMetrics(): AdminCloudMetrics | null {
  if (memoryMetricsCache) return memoryMetricsCache;
  try {
    const raw = readCachedMetricsRaw();
    if (raw) return JSON.parse(raw) as AdminCloudMetrics;
  } catch {
    // ignore
  }
  return null;
}

/**
 * Aggregates user directory metrics from Firestore/local cache for the Admin console.
 */
export async function fetchAdminCloudMetrics(): Promise<AdminCloudMetrics> {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  let usersList: WebUser[] = [];
  try {
    usersList = await fetchAllWebUsers();
  } catch (err) {
    console.warn('Admin metrics: failed to fetch users:', err);
  }

  const active24h = usersList.filter(
    (u) => typeof u.lastLoginAt === 'number' && now - u.lastLoginAt <= dayMs
  ).length;
  const active7d = usersList.filter(
    (u) => typeof u.lastLoginAt === 'number' && now - u.lastLoginAt <= 7 * dayMs
  ).length;
  const active30d = usersList.filter(
    (u) => typeof u.lastLoginAt === 'number' && now - u.lastLoginAt <= 30 * dayMs
  ).length;

  let totalBindersAcrossUsers = 0;
  let totalUniqueCardsAcrossUsers = 0;
  let totalCardsAcrossUsers = 0;
  let totalDecksAcrossUsers = 0;

  for (const u of usersList) {
    totalBindersAcrossUsers += u.binderCount ?? 0;
    totalUniqueCardsAcrossUsers += u.uniqueCardsOwned ?? 0;
    totalCardsAcrossUsers += u.totalCardsOwned ?? 0;
    totalDecksAcrossUsers += u.deckCount ?? 0;
  }

  const metrics: AdminCloudMetrics = {
    users: {
      total: usersList.length,
      active24h,
      active7d,
      active30d,
      totalBindersAcrossUsers,
      totalUniqueCardsAcrossUsers,
      totalCardsAcrossUsers,
      totalDecksAcrossUsers,
      list: usersList,
    },
    fetchedAt: now,
  };

  memoryMetricsCache = metrics;
  writeCachedMetricsRaw(JSON.stringify(metrics));
  return metrics;
}

/**
 * Read-only on-demand inspector for a single user's cloud binders and decks.
 * Updates the local user directory cache with zero Firestore writes.
 */
export async function fetchSingleUserCloudStats(uid: string): Promise<UserSummaryStats | null> {
  if (!isFirebaseConfigured || !db || !uid) return null;
  try {
    const [bindersSnap, decksSnap] = await Promise.all([
      getDocs(collection(db, 'users', uid, 'binders')),
      getDocs(collection(db, 'users', uid, 'decks')),
    ]);

    const ownedIds = new Set<string>();
    let totalCardsOwned = 0;

    bindersSnap.forEach((docSnap) => {
      const profile = docSnap.data() as Partial<CollectionProfile>;
      if (!profile?.cards) return;
      for (const [cardId, entry] of Object.entries(profile.cards)) {
        const sum = totalCopies(entry?.variants);
        if (sum > 0) {
          ownedIds.add(cardId);
          totalCardsOwned += sum;
        }
      }
    });

    const stats: UserSummaryStats = {
      binderCount: bindersSnap.size,
      uniqueCardsOwned: ownedIds.size,
      totalCardsOwned,
      deckCount: decksSnap.size,
    };

    const localUsers = getLocalWebUsers();
    const updated = localUsers.map((u) => (u.uid === uid ? { ...u, ...stats } : u));
    setLocalWebUsers(updated);
    return stats;
  } catch (err) {
    console.warn('fetchSingleUserCloudStats failed:', err);
    return null;
  }
}

/**
 * Pure Lorcana catalogue distribution summary for the Admin console.
 */
export function getCatalogAdminOverview(
  cards: LorcanaCard[],
  sets: LorcanaSet[]
): CatalogAdminOverview {
  const totalCards = cards.length;
  const totalSets = sets.length;
  let dualInkCount = 0;
  let inkableCount = 0;

  const inkCounts: Record<string, number> = {};
  const typeCounts: Record<string, number> = {};
  const rarityCounts: Record<string, number> = {};
  const setCounts: Record<string, number> = {};

  for (const card of cards) {
    if (card.inks.length > 1) dualInkCount += 1;
    if (card.inkwell) inkableCount += 1;

    if (card.inks.length === 0) {
      inkCounts.Colorless = (inkCounts.Colorless || 0) + 1;
    } else {
      for (const ink of card.inks) {
        inkCounts[ink] = (inkCounts[ink] || 0) + 1;
      }
    }

    for (const type of card.types) {
      typeCounts[type] = (typeCounts[type] || 0) + 1;
    }
    rarityCounts[card.rarity] = (rarityCounts[card.rarity] || 0) + 1;
    setCounts[card.setCode] = (setCounts[card.setCode] || 0) + 1;
  }

  const pct = (n: number) => (totalCards > 0 ? Math.round((n / totalCards) * 100) : 0);

  const byInk = Object.entries(inkCounts)
    .map(([ink, count]) => ({ ink, count, percent: pct(count) }))
    .sort((a, b) => b.count - a.count);

  const byType = Object.entries(typeCounts)
    .map(([cardType, count]) => ({ cardType, count, percent: pct(count) }))
    .sort((a, b) => b.count - a.count);

  const byRarity = Object.entries(rarityCounts)
    .map(([rarity, count]) => ({ rarity, count, percent: pct(count) }))
    .sort((a, b) => b.count - a.count);

  const setNameMap = new Map(sets.map((s) => [s.code, s.name]));
  const topSets = Object.entries(setCounts)
    .map(([code, count]) => ({
      code,
      name: setNameMap.get(code) || code,
      count,
    }))
    .sort((a, b) => b.count - a.count);

  return {
    totalCards,
    totalSets,
    dualInkCount,
    inkableCount,
    inkablePercent: pct(inkableCount),
    byInk,
    byType,
    byRarity,
    topSets,
  };
}
