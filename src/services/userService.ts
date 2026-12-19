import { collection, deleteDoc, doc, getDocs, serverTimestamp, setDoc } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, isFirebaseConfigured } from '../utils/firebase';
import { computeCanonicalHash, stripUndefinedDeep } from '../utils/deltaHash';
import type { CollectionProfile } from '../types/collection';
import { totalCopies } from '../types/collection';
import type { Deck } from '../types/deck';

export interface UserSummaryStats {
  binderCount?: number;
  uniqueCardsOwned?: number;
  totalCardsOwned?: number;
  deckCount?: number;
}

export interface WebUser extends UserSummaryStats {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  lastLoginAt?: number;
  createdAt?: number;
}

const LOCAL_USERS_CACHE_KEY = 'lorcana_all_web_users_cache_v1';
const PROFILE_HASH_STORAGE_PREFIX = 'lorcana_user_profile_hash_';
const lastProfileHashByUid = new Map<string, string>();
let memoryUsersCache: WebUser[] = [];

function canUseLocalStorage(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.localStorage !== 'undefined' &&
      typeof window.localStorage.getItem === 'function' &&
      typeof window.localStorage.setItem === 'function'
    );
  } catch {
    return false;
  }
}

function getLastSyncedProfileHash(uid: string): string | null {
  const mem = lastProfileHashByUid.get(uid);
  if (mem) return mem;
  if (!canUseLocalStorage()) return null;
  try {
    return window.localStorage.getItem(`${PROFILE_HASH_STORAGE_PREFIX}${uid}`);
  } catch {
    return null;
  }
}

function setLastSyncedProfileHash(uid: string, hash: string): void {
  lastProfileHashByUid.set(uid, hash);
  if (!canUseLocalStorage()) return;
  try {
    window.localStorage.setItem(`${PROFILE_HASH_STORAGE_PREFIX}${uid}`, hash);
  } catch {
    // ignore storage quota errors
  }
}

export function clearProfileSyncCache(uid?: string): void {
  if (uid) {
    lastProfileHashByUid.delete(uid);
    if (canUseLocalStorage()) {
      try {
        window.localStorage.removeItem(`${PROFILE_HASH_STORAGE_PREFIX}${uid}`);
      } catch {
        // ignore
      }
    }
    return;
  }
  lastProfileHashByUid.clear();
}

export function getLocalWebUsers(): WebUser[] {
  if (!canUseLocalStorage()) return memoryUsersCache;
  try {
    const raw = window.localStorage.getItem(LOCAL_USERS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WebUser[]) : [];
  } catch (err) {
    console.warn('Failed to read local web users cache:', err);
    return [];
  }
}

export function setLocalWebUsers(users: WebUser[]): void {
  memoryUsersCache = users;
  if (!canUseLocalStorage()) return;
  try {
    window.localStorage.setItem(LOCAL_USERS_CACHE_KEY, JSON.stringify(users));
  } catch (err) {
    console.warn('Failed to save local web users cache:', err);
  }
}

/**
 * Computes summary binder, card, and deck counts across a user's Lorcana binders.
 */
export function computeLocalUserSummaryStats(
  profiles: Record<string, CollectionProfile> | CollectionProfile[],
  decks: Deck[]
): UserSummaryStats {
  const list = Array.isArray(profiles) ? profiles : Object.values(profiles || {});
  const ownedIds = new Set<string>();
  let totalCardsOwned = 0;

  for (const profile of list) {
    if (!profile?.cards) continue;
    for (const [cardId, entry] of Object.entries(profile.cards)) {
      const count = totalCopies(entry?.variants);
      if (count > 0) {
        ownedIds.add(cardId);
        totalCardsOwned += count;
      }
    }
  }

  return {
    binderCount: list.length,
    uniqueCardsOwned: ownedIds.size,
    totalCardsOwned,
    deckCount: Array.isArray(decks) ? decks.length : 0,
  };
}

/**
 * Delta-guarded sync of the signed-in user's profile summary to `users/{uid}`.
 * Unchanged identity + stats hashes incur 0 Firestore writes.
 */
export async function syncUserProfileSummary(
  user: Pick<User, 'uid' | 'email' | 'displayName' | 'photoURL'>,
  stats?: UserSummaryStats
): Promise<boolean> {
  if (!user?.uid) return false;

  const now = Date.now();
  const userObj: WebUser = {
    uid: user.uid,
    email: user.email || null,
    displayName: user.displayName || null,
    photoURL: user.photoURL || null,
    lastLoginAt: now,
    ...(stats?.binderCount !== undefined ? { binderCount: stats.binderCount } : {}),
    ...(stats?.uniqueCardsOwned !== undefined ? { uniqueCardsOwned: stats.uniqueCardsOwned } : {}),
    ...(stats?.totalCardsOwned !== undefined ? { totalCardsOwned: stats.totalCardsOwned } : {}),
    ...(stats?.deckCount !== undefined ? { deckCount: stats.deckCount } : {}),
  };

  // 1. Update local directory cache immediately
  const localList = [...getLocalWebUsers()];
  const existingIdx = localList.findIndex((u) => u.uid === user.uid);
  if (existingIdx >= 0) {
    localList[existingIdx] = { ...localList[existingIdx], ...userObj };
  } else {
    localList.unshift({ ...userObj, createdAt: now });
  }
  setLocalWebUsers(localList);

  // 2. Delta-guard Firestore profile summary write
  const hashPayload = {
    uid: user.uid,
    email: userObj.email,
    displayName: userObj.displayName,
    photoURL: userObj.photoURL,
    binderCount: userObj.binderCount ?? null,
    uniqueCardsOwned: userObj.uniqueCardsOwned ?? null,
    totalCardsOwned: userObj.totalCardsOwned ?? null,
    deckCount: userObj.deckCount ?? null,
  };
  const nextHash = computeCanonicalHash(hashPayload);
  if (getLastSyncedProfileHash(user.uid) === nextHash) {
    return false;
  }

  if (!isFirebaseConfigured || !db) {
    setLastSyncedProfileHash(user.uid, nextHash);
    return false;
  }

  try {
    const cleanPayload = stripUndefinedDeep({
      uid: user.uid,
      email: userObj.email,
      displayName: userObj.displayName,
      photoURL: userObj.photoURL,
      ...(stats?.binderCount !== undefined ? { binderCount: stats.binderCount } : {}),
      ...(stats?.uniqueCardsOwned !== undefined ? { uniqueCardsOwned: stats.uniqueCardsOwned } : {}),
      ...(stats?.totalCardsOwned !== undefined ? { totalCardsOwned: stats.totalCardsOwned } : {}),
      ...(stats?.deckCount !== undefined ? { deckCount: stats.deckCount } : {}),
    });
    await setDoc(
      doc(db, 'users', user.uid),
      {
        ...cleanPayload,
        lastLoginAt: serverTimestamp(),
      },
      { merge: true }
    );
    setLastSyncedProfileHash(user.uid, nextHash);
    return true;
  } catch (err) {
    console.warn('Firestore syncUserProfileSummary skipped/failed, kept local cache:', err);
    return false;
  }
}

export const syncUserProfile = syncUserProfileSummary;

/**
 * Fetches all registered web users for the Admin directory (Firestore merged with local cache).
 */
export async function fetchAllWebUsers(): Promise<WebUser[]> {
  const mergedMap = new Map<string, WebUser>();

  for (const u of getLocalWebUsers()) {
    mergedMap.set(u.uid, u);
  }

  if (!isFirebaseConfigured || !db) {
    return Array.from(mergedMap.values()).sort(
      (a, b) => (b.lastLoginAt || 0) - (a.lastLoginAt || 0)
    );
  }

  try {
    const snapshot = await getDocs(collection(db, 'users'));
    snapshot.docs.forEach((docSnap) => {
      const data = docSnap.data();
      const uid = docSnap.id;
      const existing = mergedMap.get(uid);
      const lastLoginAt =
        data.lastLoginAt?.toMillis?.() ??
        (typeof data.lastLoginAt === 'number' ? data.lastLoginAt : undefined);
      const createdAt =
        data.createdAt?.toMillis?.() ??
        (typeof data.createdAt === 'number' ? data.createdAt : undefined);

      mergedMap.set(uid, {
        uid,
        email: (data.email as string | null | undefined) ?? existing?.email ?? null,
        displayName:
          (data.displayName as string | null | undefined) ?? existing?.displayName ?? null,
        photoURL: (data.photoURL as string | null | undefined) ?? existing?.photoURL ?? null,
        lastLoginAt: lastLoginAt ?? existing?.lastLoginAt,
        createdAt: createdAt ?? existing?.createdAt,
        binderCount:
          typeof data.binderCount === 'number' ? data.binderCount : existing?.binderCount,
        uniqueCardsOwned:
          typeof data.uniqueCardsOwned === 'number'
            ? data.uniqueCardsOwned
            : existing?.uniqueCardsOwned,
        totalCardsOwned:
          typeof data.totalCardsOwned === 'number'
            ? data.totalCardsOwned
            : existing?.totalCardsOwned,
        deckCount: typeof data.deckCount === 'number' ? data.deckCount : existing?.deckCount,
      });
    });

    const combined = Array.from(mergedMap.values()).sort(
      (a, b) => (b.lastLoginAt || 0) - (a.lastLoginAt || 0)
    );
    setLocalWebUsers(combined);
    return combined;
  } catch (err) {
    console.warn('Firestore fetchAllWebUsers skipped/failed, using local fallback:', err);
    return Array.from(mergedMap.values()).sort(
      (a, b) => (b.lastLoginAt || 0) - (a.lastLoginAt || 0)
    );
  }
}

/**
 * Permanently deletes a user's cloud subcollections and root profile document.
 */
export async function deleteUserCloudData(uid: string): Promise<void> {
  if (!uid) return;
  clearProfileSyncCache(uid);
  const remaining = getLocalWebUsers().filter((u) => u.uid !== uid);
  setLocalWebUsers(remaining);

  if (!isFirebaseConfigured || !db) return;

  const subcollections = ['binders', 'decks', 'custom_prices'];
  for (const sub of subcollections) {
    const snap = await getDocs(collection(db, 'users', uid, sub));
    for (const docSnap of snap.docs) {
      await deleteDoc(docSnap.ref);
    }
  }
  await deleteDoc(doc(db, 'users', uid));
}
