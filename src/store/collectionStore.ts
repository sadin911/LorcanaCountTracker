import { create } from 'zustand';
import { collection, doc, getDoc, getDocs, setDoc, deleteDoc } from 'firebase/firestore';
import { auth, db } from '../utils/firebase';
import type { FinishKey } from '../types/card';
import type {
  CardCondition,
  CollectionCardEntry,
  CollectionFilters,
  CollectionProfile,
  FamilyGroup,
  FinishCount,
  SyncStatus,
} from '../types/collection';
import { totalCopies } from '../types/collection';
import { ALL_CARDS } from '../data/catalogue';
import { parseCollectionText } from '../utils/collectionTextParser';
import { computeCanonicalHash, stripUndefinedDeep } from '../utils/deltaHash';
import {
  clearFamilySyncCache,
  createFamilyInCloud,
  fetchUserFamiliesFromCloud,
  generateFamilyId,
  generateInviteCode,
  joinFamilyByInviteCode,
  leaveOrDeleteFamilyInCloud,
  renameFamilyInCloud,
  rotateFamilyInviteCodeInCloud,
  subscribeToFamilyVault,
  syncFamilyCardsDeltaToCloud,
} from '../services/familyService';

export interface CollectionTextImportOptions {
  mode?: 'merge' | 'replace';
  finish?: FinishKey;
  profileId?: string;
}

export interface CollectionTextImportResult {
  success: boolean;
  message: string;
  cardsImportedCount: number;
  distinctCardsCount: number;
  unmatchedLines: string[];
  setsFound: string[];
}

export interface BatchCardImportItem {
  cardId: string;
  quantity: number;
  finish?: FinishKey;
}

export interface BatchCardImportOptions {
  mode?: 'merge' | 'replace';
  defaultFinish?: FinishKey;
  profileId?: string;
}

export interface BatchCardImportResult {
  success: boolean;
  message: string;
  cardsImportedCount: number;
  distinctCardsCount: number;
}

const DEFAULT_PROFILE_ID = 'default-main-binder';
const GUEST_STORAGE_KEY = 'lorcana_guest_profiles_v1';
const USER_CACHE_KEY_PREFIX = 'lorcana_user_cache_';
const GUEST_FAMILIES_STORAGE_KEY = 'lorcana_guest_families_v1';
const USER_FAMILIES_CACHE_PREFIX = 'lorcana_user_families_cache_';
const FILTERS_STORAGE_KEY = 'lorcana_collection_filters_v1';
const BACKUP_VERSION = '1.0.0';
const SAVE_DEBOUNCE_MS = 600;

export const DEFAULT_COLLECTION_FILTERS: CollectionFilters = {
  selectedSet: 'ALL',
  selectedStory: 'ALL',
  selectedCharacter: 'ALL',
  statusFilter: 'all',
  search: '',
  selectedInk: 'ALL',
  selectedCost: 'ALL',
  selectedInkwell: 'ALL',
  selectedType: 'ALL',
  selectedRarity: 'ALL',
  selectedClassification: 'ALL',
  sortBy: 'number',
  sortOrder: 'asc',
  showFullColor: true,
  cardZoom: 'normal',
  customColumns: 6,
};

function createDefaultProfile(): CollectionProfile {
  const now = Date.now();
  return {
    id: DEFAULT_PROFILE_ID,
    name: 'My Main Binder',
    icon: '📘',
    cards: {},
    createdAt: now,
    updatedAt: now,
  };
}

function loadInitialFilters(): CollectionFilters {
  try {
    const raw = localStorage.getItem(FILTERS_STORAGE_KEY);
    if (raw) {
      // Defaults underneath the parsed value, so adding a filter field later
      // stays backward-compatible with saved state.
      return { ...DEFAULT_COLLECTION_FILTERS, ...JSON.parse(raw) };
    }
  } catch {}
  return { ...DEFAULT_COLLECTION_FILTERS };
}

function loadGuestState(): { profiles: Record<string, CollectionProfile>; activeProfileId: string } {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.profiles && Object.keys(parsed.profiles).length) {
        return {
          profiles: parsed.profiles,
          activeProfileId: parsed.activeProfileId ?? Object.keys(parsed.profiles)[0],
        };
      }
    }
  } catch {}
  const fresh = createDefaultProfile();
  return { profiles: { [fresh.id]: fresh }, activeProfileId: fresh.id };
}

function loadGuestFamilies(): { families: Record<string, FamilyGroup>; activeFamilyId: string | null } {
  try {
    const raw = localStorage.getItem(GUEST_FAMILIES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.families && typeof parsed.families === 'object') {
        const activeId =
          typeof parsed.activeFamilyId === 'string' && parsed.families[parsed.activeFamilyId]
            ? parsed.activeFamilyId
            : null;
        return {
          families: parsed.families as Record<string, FamilyGroup>,
          activeFamilyId: activeId,
        };
      }
    }
  } catch {}
  return { families: {}, activeFamilyId: null };
}

interface CollectionState {
  profiles: Record<string, CollectionProfile>;
  activeProfileId: string;
  families: Record<string, FamilyGroup>;
  activeFamilyId: string | null;
  cloudLoadedUid: string | null;
  syncStatus: SyncStatus;
  lastSyncedAt: number | null;

  filters: CollectionFilters;
  setFilters: (filters: Partial<CollectionFilters>) => void;
  resetFilters: () => void;

  createProfile: (name: string, icon?: string) => string;
  switchProfile: (profileId: string) => void;
  renameProfile: (profileId: string, name: string) => void;
  deleteProfile: (profileId: string) => Promise<void>;

  // Family Mode
  setActiveFamily: (familyId: string | null) => void;
  createFamilyVault: (
    name: string,
    icon?: string,
    copyFromActive?: boolean
  ) => Promise<FamilyGroup>;
  joinFamilyVault: (inviteCode: string) => Promise<FamilyGroup>;
  leaveFamilyVault: (familyId: string) => Promise<void>;
  rotateFamilyInvite: (familyId: string) => Promise<string>;
  renameFamilyVault: (familyId: string, name: string, icon?: string) => Promise<void>;

  setFinishCount: (cardId: string, finish: FinishKey, count: number) => void;
  incrementFinish: (cardId: string, finish: FinishKey) => void;
  decrementFinish: (cardId: string, finish: FinishKey) => void;
  toggleWishlist: (cardId: string) => void;
  setCardDetails: (cardId: string, details: { condition?: CardCondition; note?: string }) => void;
  clearCard: (cardId: string) => void;

  loadUserFromCloud: (uid: string) => Promise<boolean>;
  syncProfileToCloud: (profileId: string) => Promise<void>;
  uploadLocalProfilesToCloud: (uid: string) => Promise<void>;
  forceSyncCloud: (uid: string) => Promise<boolean>;
  resetToGuest: () => void;

  exportCollectionJSON: () => string;
  importCollectionJSON: (jsonString: string) => { success: boolean; message: string };
  importCollectionText: (
    text: string,
    options?: CollectionTextImportOptions
  ) => CollectionTextImportResult;
  importBatchCards: (
    cardsList: BatchCardImportItem[],
    options?: BatchCardImportOptions
  ) => BatchCardImportResult;
}

export function selectActiveCollection(
  state: Pick<CollectionState, 'profiles' | 'activeProfileId' | 'families' | 'activeFamilyId'>
): CollectionProfile | FamilyGroup {
  if (state.activeFamilyId && state.families[state.activeFamilyId]) {
    return state.families[state.activeFamilyId];
  }
  return state.profiles[state.activeProfileId] ?? Object.values(state.profiles)[0];
}

const ACTIVE_BINDER_PREF_KEY_PREFIX = 'lorcana_active_binder_';
const lastSyncedActivePrefByUid = new Map<string, string>();

interface ActiveBinderPreference {
  activeBinderId: string | null;
  activeFamilyId: string | null;
  updatedAt: number;
}

function readLocalActiveBinderPref(uid: string | null): ActiveBinderPreference | null {
  try {
    const raw = localStorage.getItem(`${ACTIVE_BINDER_PREF_KEY_PREFIX}${uid || 'guest'}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      activeBinderId: typeof parsed.activeBinderId === 'string' ? parsed.activeBinderId : null,
      activeFamilyId: typeof parsed.activeFamilyId === 'string' ? parsed.activeFamilyId : null,
      updatedAt:
        typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
          ? parsed.updatedAt
          : 0,
    };
  } catch {
    return null;
  }
}

function writeLocalActiveBinderPref(uid: string | null, pref: ActiveBinderPreference): void {
  try {
    localStorage.setItem(`${ACTIVE_BINDER_PREF_KEY_PREFIX}${uid || 'guest'}`, JSON.stringify(pref));
  } catch {}
}

function syncActiveBinderPrefToCloud(
  uid: string | null,
  cloudLoadedUid: string | null,
  pref: ActiveBinderPreference
): void {
  if (!db || !uid || cloudLoadedUid !== uid) return;
  const sig = `${pref.activeBinderId ?? ''}|${pref.activeFamilyId ?? ''}`;
  if (lastSyncedActivePrefByUid.get(uid) === sig) return;
  lastSyncedActivePrefByUid.set(uid, sig);
  try {
    void setDoc(
      doc(db, 'users', uid),
      {
        lastActiveBinderId: pref.activeBinderId,
        lastActiveFamilyId: pref.activeFamilyId,
        lastActiveBinderUpdatedAt: pref.updatedAt,
      },
      { merge: true }
    ).catch((err) => {
      lastSyncedActivePrefByUid.delete(uid);
      console.warn('[collection] could not sync active binder preference:', err);
    });
  } catch {
    lastSyncedActivePrefByUid.delete(uid);
  }
}

async function fetchActiveBinderPrefFromCloud(uid: string): Promise<ActiveBinderPreference | null> {
  if (!db || !uid) return null;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap || typeof snap.exists !== 'function' || !snap.exists()) return null;
    const data = snap.data() as Record<string, unknown> | undefined;
    if (!data) return null;
    const activeBinderId =
      typeof data.lastActiveBinderId === 'string' ? data.lastActiveBinderId : null;
    const activeFamilyId =
      typeof data.lastActiveFamilyId === 'string' ? data.lastActiveFamilyId : null;
    if (!activeBinderId && !activeFamilyId) return null;
    const updatedAt =
      typeof data.lastActiveBinderUpdatedAt === 'number' &&
      Number.isFinite(data.lastActiveBinderUpdatedAt)
        ? data.lastActiveBinderUpdatedAt
        : 0;
    return { activeBinderId, activeFamilyId, updatedAt };
  } catch {
    return null;
  }
}

function persistActiveBinderSelection(
  uid: string | null,
  cloudLoadedUid: string | null,
  activeBinderId: string | null,
  activeFamilyId: string | null
): void {
  const pref: ActiveBinderPreference = {
    activeBinderId,
    activeFamilyId,
    updatedAt: Date.now(),
  };
  writeLocalActiveBinderPref(uid, pref);
  syncActiveBinderPrefToCloud(uid, cloudLoadedUid, pref);
}

// One debounce timer PER BINDER. A single shared timer (as in the Pokemon app)
// drops the earlier binder's cloud write when you edit two binders in quick
// succession.
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const lastSyncedBinderHashes = new Map<string, string>();
const familySaveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingFamilyCardIds = new Map<string, Set<string>>();
let familyUnsubscribe: (() => void) | null = null;

function detachFamilyListener(): void {
  if (familyUnsubscribe) {
    familyUnsubscribe();
    familyUnsubscribe = null;
  }
}

function attachFamilyListener(familyId: string | null, cloudLoadedUid: string | null): void {
  detachFamilyListener();
  if (!familyId || !cloudLoadedUid) return;
  familyUnsubscribe = subscribeToFamilyVault(familyId, (remoteFamily) => {
    useCollectionStore.setState((s) => ({
      families: {
        ...s.families,
        [remoteFamily.id]: remoteFamily,
      },
    }));
    persistFamiliesCache(useCollectionStore.getState, auth?.currentUser?.uid ?? null);
  });
}

function persistFamiliesCache(get: () => CollectionState, uid: string | null): void {
  const state = get();
  const payload = JSON.stringify({
    families: state.families,
    activeFamilyId: state.activeFamilyId,
  });
  try {
    localStorage.setItem(
      uid ? `${USER_FAMILIES_CACHE_PREFIX}${uid}` : GUEST_FAMILIES_STORAGE_KEY,
      payload
    );
  } catch {}
}

function triggerFamilySave(get: () => CollectionState, familyId: string, cardIds: string[]): void {
  const user = auth?.currentUser;
  persistFamiliesCache(get, user?.uid ?? null);
  if (!user || get().cloudLoadedUid !== user.uid) return;

  let pending = pendingFamilyCardIds.get(familyId);
  if (!pending) {
    pending = new Set<string>();
    pendingFamilyCardIds.set(familyId, pending);
  }
  for (const id of cardIds) pending.add(id);

  const existing = familySaveTimers.get(familyId);
  if (existing) clearTimeout(existing);

  familySaveTimers.set(
    familyId,
    setTimeout(() => {
      familySaveTimers.delete(familyId);
      const ids = Array.from(pendingFamilyCardIds.get(familyId) ?? []);
      pendingFamilyCardIds.delete(familyId);
      const fam = get().families[familyId];
      if (!fam || ids.length === 0) return;

      useCollectionStore.setState({ syncStatus: 'syncing' });
      syncFamilyCardsDeltaToCloud(familyId, ids, fam.cards)
        .then(() => {
          useCollectionStore.setState({ syncStatus: 'synced', lastSyncedAt: Date.now() });
        })
        .catch((err) => {
          console.error('Family cloud sync failed:', err);
          useCollectionStore.setState({ syncStatus: 'error' });
        });
    }, SAVE_DEBOUNCE_MS)
  );
}

function cloneCards(cards: Record<string, CollectionCardEntry>): Record<string, CollectionCardEntry> {
  const copy: Record<string, CollectionCardEntry> = {};
  for (const [cardId, entry] of Object.entries(cards)) {
    copy[cardId] = {
      ...entry,
      variants: { ...entry.variants },
    };
  }
  return copy;
}

/**
 * Persist after every mutation. Signed-in users get an instant localStorage
 * cache plus a debounced Firestore write; guests get localStorage only.
 */
function triggerSave(get: () => CollectionState, profileId: string) {
  const state = get();
  const user = auth?.currentUser;
  const payload = JSON.stringify({ profiles: state.profiles, activeProfileId: state.activeProfileId });

  try {
    localStorage.setItem(user ? `${USER_CACHE_KEY_PREFIX}${user.uid}` : GUEST_STORAGE_KEY, payload);
  } catch {}

  if (!user) return;

  const existing = saveTimers.get(profileId);
  if (existing) clearTimeout(existing);
  saveTimers.set(
    profileId,
    setTimeout(() => {
      saveTimers.delete(profileId);
      get().syncProfileToCloud(profileId);
    }, SAVE_DEBOUNCE_MS)
  );
}

/** Blank entry for a card not yet in the binder. */
function emptyEntry(cardId: string): CollectionCardEntry {
  return { cardId, variants: {}, updatedAt: Date.now() };
}

/**
 * Write an entry back into a profile's card map, deleting it outright when it
 * carries no information. Keeps documents small and, because we now write full
 * documents rather than merges, actually removes cleared cards from Firestore.
 */
function putEntry(
  cards: Record<string, CollectionCardEntry>,
  cardId: string,
  entry: CollectionCardEntry
): Record<string, CollectionCardEntry> {
  const next = { ...cards };
  const isEmpty = totalCopies(entry.variants) === 0 && !entry.isWishlist && !entry.note;
  if (isEmpty) delete next[cardId];
  else next[cardId] = { ...entry, updatedAt: Date.now() };
  return next;
}

/** Drop zero-valued finishes so they never reach Firestore. */
function pruneVariants(variants: FinishCount): FinishCount {
  const out: FinishCount = {};
  for (const [k, v] of Object.entries(variants)) {
    const n = Number(v) || 0;
    if (n > 0) out[k as FinishKey] = n;
  }
  return out;
}

const initialGuest = loadGuestState();
const initialGuestFamilies = loadGuestFamilies();

export const useCollectionStore = create<CollectionState>((set, get) => ({
  profiles: initialGuest.profiles,
  activeProfileId: initialGuest.activeProfileId,
  families: initialGuestFamilies.families,
  activeFamilyId: initialGuestFamilies.activeFamilyId,
  cloudLoadedUid: null,
  syncStatus: 'idle',
  lastSyncedAt: null,

  filters: loadInitialFilters(),

  setFilters: (patch) => {
    const next = { ...get().filters, ...patch };
    set({ filters: next });
    try {
      localStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  },

  resetFilters: () => {
    const next = { ...DEFAULT_COLLECTION_FILTERS };
    set({ filters: next });
    try {
      localStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  },

  createProfile: (name, icon) => {
    const id = `binder-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const now = Date.now();
    const profile: CollectionProfile = {
      id,
      name: name.trim() || 'New Binder',
      icon: icon || '📁',
      cards: {},
      createdAt: now,
      updatedAt: now,
    };
    detachFamilyListener();
    set((s) => ({
      profiles: { ...s.profiles, [id]: profile },
      activeProfileId: id,
      activeFamilyId: null,
    }));
    triggerSave(get, id);
    persistFamiliesCache(get, auth?.currentUser?.uid ?? null);
    persistActiveBinderSelection(auth?.currentUser?.uid ?? null, get().cloudLoadedUid, id, null);
    return id;
  },

  switchProfile: (profileId) => {
    const { profiles, families, activeProfileId, cloudLoadedUid } = get();
    const uid = auth?.currentUser?.uid ?? null;
    if (profiles[profileId]) {
      detachFamilyListener();
      set({ activeProfileId: profileId, activeFamilyId: null });
      triggerSave(get, profileId);
      persistFamiliesCache(get, uid);
      persistActiveBinderSelection(uid, cloudLoadedUid, profileId, null);
      return;
    }
    if (families[profileId]) {
      set({ activeFamilyId: profileId });
      attachFamilyListener(profileId, cloudLoadedUid);
      persistFamiliesCache(get, uid);
      persistActiveBinderSelection(uid, cloudLoadedUid, activeProfileId, profileId);
    }
  },

  renameProfile: (profileId, name) => {
    const profile = get().profiles[profileId];
    if (!profile) return;
    set((s) => ({
      profiles: { ...s.profiles, [profileId]: { ...profile, name: name.trim() || profile.name, updatedAt: Date.now() } },
    }));
    triggerSave(get, profileId);
  },

  deleteProfile: async (profileId) => {
    const state = get();
    const ids = Object.keys(state.profiles);
    // Guard BEFORE any remote delete. The Pokemon app deletes the Firestore doc
    // first and only then refuses, which silently wipes your last binder from
    // the cloud while keeping it locally.
    if (ids.length <= 1 || !state.profiles[profileId]) return;

    const remaining = { ...state.profiles };
    delete remaining[profileId];
    const nextActive =
      state.activeProfileId === profileId ? Object.keys(remaining)[0] : state.activeProfileId;

    set({ profiles: remaining, activeProfileId: nextActive });
    lastSyncedBinderHashes.delete(profileId);
    triggerSave(get, nextActive);
    persistActiveBinderSelection(
      auth?.currentUser?.uid ?? null,
      state.cloudLoadedUid,
      nextActive,
      state.activeFamilyId
    );

    const user = auth?.currentUser;
    if (user && db) {
      try {
        await deleteDoc(doc(db, 'users', user.uid, 'binders', profileId));
      } catch (err) {
        console.warn('Failed to delete binder from cloud:', err);
      }
    }
  },

  setActiveFamily: (familyId) => {
    const { families, activeProfileId, cloudLoadedUid } = get();
    const uid = auth?.currentUser?.uid ?? null;
    if (familyId === null) {
      detachFamilyListener();
      set({ activeFamilyId: null });
      persistFamiliesCache(get, uid);
      persistActiveBinderSelection(uid, cloudLoadedUid, activeProfileId, null);
      return;
    }
    if (families[familyId]) {
      set({ activeFamilyId: familyId });
      attachFamilyListener(familyId, cloudLoadedUid);
      persistFamiliesCache(get, uid);
      persistActiveBinderSelection(uid, cloudLoadedUid, activeProfileId, familyId);
    }
  },

  createFamilyVault: async (name, icon = '👨‍👩‍👧‍👦', copyFromActive = false) => {
    const state = get();
    const activeCollection = selectActiveCollection(state);
    const seedCards = copyFromActive ? cloneCards(activeCollection?.cards ?? {}) : {};
    const trimmedName = name.trim() || 'Shared Family Vault';
    const user = auth?.currentUser;
    const isCloud = Boolean(user && state.cloudLoadedUid === user.uid);

    if (isCloud && user) {
      const created = await createFamilyInCloud(
        {
          uid: user.uid,
          displayName: user.displayName,
          email: user.email,
          photoURL: user.photoURL,
        },
        { name: trimmedName, icon, seedCards }
      );
      set((s) => ({
        families: { ...s.families, [created.id]: created },
        activeFamilyId: created.id,
      }));
      attachFamilyListener(created.id, state.cloudLoadedUid);
      persistFamiliesCache(get, user.uid);
      persistActiveBinderSelection(user.uid, state.cloudLoadedUid, get().activeProfileId, created.id);
      return created;
    }

    const now = Date.now();
    const guestUid = user?.uid ?? 'guest-local';
    const localFamily: FamilyGroup = {
      id: generateFamilyId(),
      name: trimmedName,
      icon,
      createdAt: now,
      updatedAt: now,
      cards: seedCards,
      isFamilyVault: true,
      inviteCode: generateInviteCode(6),
      ownerUid: guestUid,
      memberUids: [guestUid],
      members: {
        [guestUid]: {
          uid: guestUid,
          displayName: user?.displayName || 'Collector (This Device)',
          role: 'owner',
          joinedAt: now,
        },
      },
    };
    set((s) => ({
      families: { ...s.families, [localFamily.id]: localFamily },
      activeFamilyId: localFamily.id,
    }));
    persistFamiliesCache(get, null);
    persistActiveBinderSelection(null, null, get().activeProfileId, localFamily.id);
    return localFamily;
  },

  joinFamilyVault: async (inviteCode) => {
    const state = get();
    const user = auth?.currentUser;
    if (!user || state.cloudLoadedUid !== user.uid) {
      throw new Error('Please sign in with Google before joining a Family Vault by invite code.');
    }
    const joined = await joinFamilyByInviteCode(
      {
        uid: user.uid,
        displayName: user.displayName,
        email: user.email,
        photoURL: user.photoURL,
      },
      inviteCode
    );
    set((s) => ({
      families: { ...s.families, [joined.id]: joined },
      activeFamilyId: joined.id,
    }));
    attachFamilyListener(joined.id, state.cloudLoadedUid);
    persistFamiliesCache(get, user.uid);
    persistActiveBinderSelection(user.uid, state.cloudLoadedUid, get().activeProfileId, joined.id);
    return joined;
  },

  leaveFamilyVault: async (familyId) => {
    const state = get();
    const target = state.families[familyId];
    if (!target) return;

    const user = auth?.currentUser;
    if (user && state.cloudLoadedUid === user.uid) {
      await leaveOrDeleteFamilyInCloud(user.uid, target);
    }

    if (state.activeFamilyId === familyId) {
      detachFamilyListener();
    }
    const pendingTimer = familySaveTimers.get(familyId);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      familySaveTimers.delete(familyId);
    }
    pendingFamilyCardIds.delete(familyId);

    const nextActiveFamilyId = state.activeFamilyId === familyId ? null : state.activeFamilyId;
    set((s) => {
      const nextFamilies = { ...s.families };
      delete nextFamilies[familyId];
      return {
        families: nextFamilies,
        activeFamilyId: nextActiveFamilyId,
      };
    });
    persistFamiliesCache(get, user?.uid ?? null);
    persistActiveBinderSelection(
      user?.uid ?? null,
      state.cloudLoadedUid,
      get().activeProfileId,
      nextActiveFamilyId
    );
  },

  rotateFamilyInvite: async (familyId) => {
    const state = get();
    const target = state.families[familyId];
    if (!target) throw new Error('Family Vault not found.');

    const user = auth?.currentUser;
    let nextCode: string;
    if (user && state.cloudLoadedUid === user.uid) {
      nextCode = await rotateFamilyInviteCodeInCloud(user.uid, target);
    } else {
      nextCode = generateInviteCode(6);
    }

    set((s) => {
      const fam = s.families[familyId];
      if (!fam) return s;
      return {
        families: {
          ...s.families,
          [familyId]: { ...fam, inviteCode: nextCode, updatedAt: Date.now() },
        },
      };
    });
    persistFamiliesCache(get, user?.uid ?? null);
    return nextCode;
  },

  renameFamilyVault: async (familyId, name, icon) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const state = get();
    const user = auth?.currentUser;
    if (user && state.cloudLoadedUid === user.uid) {
      await renameFamilyInCloud(familyId, trimmed, icon);
    }
    set((s) => {
      const fam = s.families[familyId];
      if (!fam) return s;
      return {
        families: {
          ...s.families,
          [familyId]: {
            ...fam,
            name: trimmed,
            icon: icon ?? fam.icon,
            updatedAt: Date.now(),
          },
        },
      };
    });
    persistFamiliesCache(get, user?.uid ?? null);
  },

  setFinishCount: (cardId, finish, count) => {
    const { profiles, activeProfileId, families, activeFamilyId } = get();
    if (activeFamilyId && families[activeFamilyId]) {
      const fam = families[activeFamilyId];
      const entry = fam.cards[cardId] ?? emptyEntry(cardId);
      const variants = pruneVariants({ ...entry.variants, [finish]: Math.max(0, Math.floor(count)) });
      const cards = putEntry(fam.cards, cardId, { ...entry, variants });
      set({
        families: {
          ...families,
          [activeFamilyId]: { ...fam, cards, updatedAt: Date.now() },
        },
      });
      triggerFamilySave(get, activeFamilyId, [cardId]);
      return;
    }

    const profile = profiles[activeProfileId];
    if (!profile) return;

    const entry = profile.cards[cardId] ?? emptyEntry(cardId);
    const variants = pruneVariants({ ...entry.variants, [finish]: Math.max(0, Math.floor(count)) });
    const cards = putEntry(profile.cards, cardId, { ...entry, variants });

    set({ profiles: { ...profiles, [activeProfileId]: { ...profile, cards, updatedAt: Date.now() } } });
    triggerSave(get, activeProfileId);
  },

  incrementFinish: (cardId, finish) => {
    const active = selectActiveCollection(get());
    const current = active?.cards[cardId]?.variants?.[finish] ?? 0;
    get().setFinishCount(cardId, finish, current + 1);
  },

  decrementFinish: (cardId, finish) => {
    const active = selectActiveCollection(get());
    const current = active?.cards[cardId]?.variants?.[finish] ?? 0;
    get().setFinishCount(cardId, finish, Math.max(0, current - 1));
  },

  toggleWishlist: (cardId) => {
    const { profiles, activeProfileId, families, activeFamilyId } = get();
    if (activeFamilyId && families[activeFamilyId]) {
      const fam = families[activeFamilyId];
      const entry = fam.cards[cardId] ?? emptyEntry(cardId);
      const cards = putEntry(fam.cards, cardId, { ...entry, isWishlist: !entry.isWishlist });
      set({
        families: {
          ...families,
          [activeFamilyId]: { ...fam, cards, updatedAt: Date.now() },
        },
      });
      triggerFamilySave(get, activeFamilyId, [cardId]);
      return;
    }

    const profile = profiles[activeProfileId];
    if (!profile) return;

    const entry = profile.cards[cardId] ?? emptyEntry(cardId);
    const cards = putEntry(profile.cards, cardId, { ...entry, isWishlist: !entry.isWishlist });

    set({ profiles: { ...profiles, [activeProfileId]: { ...profile, cards, updatedAt: Date.now() } } });
    triggerSave(get, activeProfileId);
  },

  setCardDetails: (cardId, details) => {
    const { profiles, activeProfileId, families, activeFamilyId } = get();
    if (activeFamilyId && families[activeFamilyId]) {
      const fam = families[activeFamilyId];
      const entry = fam.cards[cardId] ?? emptyEntry(cardId);
      const next: CollectionCardEntry = { ...entry };
      if (details.condition !== undefined) next.condition = details.condition;
      if (details.note !== undefined) {
        const note = details.note.trim();
        if (note) next.note = note;
        else delete next.note;
      }
      const cards = putEntry(fam.cards, cardId, next);
      set({
        families: {
          ...families,
          [activeFamilyId]: { ...fam, cards, updatedAt: Date.now() },
        },
      });
      triggerFamilySave(get, activeFamilyId, [cardId]);
      return;
    }

    const profile = profiles[activeProfileId];
    if (!profile) return;

    const entry = profile.cards[cardId] ?? emptyEntry(cardId);
    const next: CollectionCardEntry = { ...entry };
    if (details.condition !== undefined) next.condition = details.condition;
    if (details.note !== undefined) {
      const note = details.note.trim();
      if (note) next.note = note;
      else delete next.note;
    }
    // putEntry prunes: clearing a note on an unowned card removes the entry
    // instead of leaving an all-zero record in Firestore forever.
    const cards = putEntry(profile.cards, cardId, next);

    set({ profiles: { ...profiles, [activeProfileId]: { ...profile, cards, updatedAt: Date.now() } } });
    triggerSave(get, activeProfileId);
  },

  clearCard: (cardId) => {
    const { profiles, activeProfileId, families, activeFamilyId } = get();
    if (activeFamilyId && families[activeFamilyId]) {
      const fam = families[activeFamilyId];
      if (!fam.cards[cardId]) return;
      const cards = { ...fam.cards };
      delete cards[cardId];
      set({
        families: {
          ...families,
          [activeFamilyId]: { ...fam, cards, updatedAt: Date.now() },
        },
      });
      triggerFamilySave(get, activeFamilyId, [cardId]);
      return;
    }

    const profile = profiles[activeProfileId];
    if (!profile?.cards[cardId]) return;

    const cards = { ...profile.cards };
    delete cards[cardId];
    set({ profiles: { ...profiles, [activeProfileId]: { ...profile, cards, updatedAt: Date.now() } } });
    triggerSave(get, activeProfileId);
  },

  loadUserFromCloud: async (uid) => {
    if (!db) return false;
    set({ syncStatus: 'syncing' });

    // Show the per-user cache immediately, then reconcile with Firestore.
    let cachedActiveId: string | null = null;
    try {
      const cached = localStorage.getItem(`${USER_CACHE_KEY_PREFIX}${uid}`);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.profiles && Object.keys(parsed.profiles).length) {
          cachedActiveId = parsed.activeProfileId ?? null;
          set({
            profiles: parsed.profiles,
            activeProfileId: parsed.activeProfileId ?? Object.keys(parsed.profiles)[0],
          });
        }
      }
    } catch {}

    let cachedActiveFamilyId: string | null = null;
    try {
      const cachedFam = localStorage.getItem(`${USER_FAMILIES_CACHE_PREFIX}${uid}`);
      if (cachedFam) {
        const parsedFam = JSON.parse(cachedFam);
        if (parsedFam?.families && typeof parsedFam.families === 'object') {
          cachedActiveFamilyId =
            typeof parsedFam.activeFamilyId === 'string' && parsedFam.families[parsedFam.activeFamilyId]
              ? parsedFam.activeFamilyId
              : null;
          set({
            families: parsedFam.families,
            activeFamilyId: cachedActiveFamilyId,
          });
        }
      }
    } catch {}

    const localPref = readLocalActiveBinderPref(uid);
    let cloudPref: ActiveBinderPreference | null = null;
    let useCloudPref = false;
    let chosenPref: ActiveBinderPreference | null = localPref;

    const syncFamiliesFromCloud = async () => {
      try {
        const familyList = await fetchUserFamiliesFromCloud(uid);
        const familiesMap: Record<string, FamilyGroup> = {};
        for (const fam of familyList) {
          familiesMap[fam.id] = fam;
        }

        let resolvedActiveFam: string | null = null;
        if (chosenPref) {
          resolvedActiveFam =
            chosenPref.activeFamilyId && familiesMap[chosenPref.activeFamilyId]
              ? chosenPref.activeFamilyId
              : null;
        } else {
          const currentActiveFam = get().activeFamilyId ?? cachedActiveFamilyId;
          resolvedActiveFam =
            currentActiveFam && familiesMap[currentActiveFam] ? currentActiveFam : null;
        }

        set({
          families: familiesMap,
          activeFamilyId: resolvedActiveFam,
        });
        persistFamiliesCache(get, uid);
        if (resolvedActiveFam) {
          attachFamilyListener(resolvedActiveFam, uid);
        } else {
          detachFamilyListener();
        }

        const finalPref: ActiveBinderPreference = {
          activeBinderId: get().activeProfileId,
          activeFamilyId: resolvedActiveFam,
          updatedAt: chosenPref?.updatedAt || Date.now(),
        };
        writeLocalActiveBinderPref(uid, finalPref);
        if (useCloudPref && cloudPref) {
          lastSyncedActivePrefByUid.set(
            uid,
            `${finalPref.activeBinderId ?? ''}|${finalPref.activeFamilyId ?? ''}`
          );
        } else if (localPref && (!cloudPref || localPref.updatedAt > cloudPref.updatedAt)) {
          syncActiveBinderPrefToCloud(uid, uid, finalPref);
        }
      } catch (famErr) {
        console.warn('Family vaults load skipped or failed:', famErr);
      }
    };

    try {
      const [snap, fetchedPref] = await Promise.all([
        getDocs(collection(db, 'users', uid, 'binders')),
        fetchActiveBinderPrefFromCloud(uid),
      ]);
      cloudPref = fetchedPref;
      useCloudPref =
        cloudPref !== null && (!localPref || cloudPref.updatedAt > localPref.updatedAt);
      chosenPref = useCloudPref ? cloudPref : localPref;

      if (!snap.empty) {
        const cloudProfiles: Record<string, CollectionProfile> = {};
        snap.forEach((d) => {
          if (d.id === 'lorcana_decks_vault' || d.id === '__lorcana_decks__') return;
          const data = d.data() as CollectionProfile;
          if (data?.id) {
            const normalized = { ...data, cards: data.cards ?? {} };
            cloudProfiles[data.id] = normalized;
            lastSyncedBinderHashes.set(data.id, computeCanonicalHash(stripUndefinedDeep(normalized)));
          }
        });

        if (Object.keys(cloudProfiles).length > 0) {
          // Keep the binder the user was last looking at (cross-device LWW),
          // rather than whichever document Firestore happened to return first.
          const preferredBinderId = chosenPref?.activeBinderId ?? cachedActiveId;
          const activeProfileId =
            preferredBinderId && cloudProfiles[preferredBinderId]
              ? preferredBinderId
              : Object.keys(cloudProfiles)[0];

          set({
            profiles: cloudProfiles,
            activeProfileId,
            syncStatus: 'synced',
            lastSyncedAt: Date.now(),
            cloudLoadedUid: uid,
          });
          try {
            localStorage.setItem(
              `${USER_CACHE_KEY_PREFIX}${uid}`,
              JSON.stringify({ profiles: cloudProfiles, activeProfileId })
            );
          } catch {}
          await syncFamiliesFromCloud();
          return true;
        }
      }

      // Cloud is empty: migrate whatever the user built as a guest, else seed.
      const hasCards = Object.values(get().profiles).some((p) => Object.keys(p.cards || {}).length > 0);
      if (hasCards) {
        set({ cloudLoadedUid: uid });
        await get().uploadLocalProfilesToCloud(uid);
      } else {
        const fresh = createDefaultProfile();
        set({
          profiles: { [fresh.id]: fresh },
          activeProfileId: fresh.id,
          syncStatus: 'synced',
          lastSyncedAt: Date.now(),
          cloudLoadedUid: uid,
        });
        await setDoc(doc(db, 'users', uid, 'binders', fresh.id), fresh);
        lastSyncedBinderHashes.set(fresh.id, computeCanonicalHash(stripUndefinedDeep(fresh)));
      }
      await syncFamiliesFromCloud();
      return true;
    } catch (err) {
      console.error('Cloud load failed:', err);
      set({ syncStatus: 'error' });
      return false;
    }
  },

  syncProfileToCloud: async (profileId) => {
    const user = auth?.currentUser;
    if (!user || !db) return;

    // The gate. Between Firebase restoring the session and loadUserFromCloud
    // returning, the user looks signed in while the store still holds the empty
    // guest binder. A write here would replace their real binder with it.
    if (get().cloudLoadedUid !== user.uid) {
      console.warn(
        '[collection] skipped a cloud write: binders for this account have not been loaded yet'
      );
      return;
    }

    const profile = get().profiles[profileId];
    if (!profile) return;

    const cleanProfile = stripUndefinedDeep(profile);
    const nextHash = computeCanonicalHash(cleanProfile);
    if (lastSyncedBinderHashes.get(profileId) === nextHash) {
      set({ syncStatus: 'synced' });
      return;
    }

    set({ syncStatus: 'syncing' });
    try {
      // Full-document write, NOT { merge: true }: a merge never removes cards
      // deleted from the map, so cleared cards would linger in the cloud
      // forever. Trade-off: concurrent edits are last-write-wins per binder.
      await setDoc(doc(db, 'users', user.uid, 'binders', profileId), cleanProfile);
      lastSyncedBinderHashes.set(profileId, nextHash);
      set({ syncStatus: 'synced', lastSyncedAt: Date.now() });
    } catch (err) {
      console.error('Cloud sync failed:', err);
      set({ syncStatus: 'error' });
    }
  },

  uploadLocalProfilesToCloud: async (uid) => {
    if (!db) return;
    set({ syncStatus: 'syncing' });
    try {
      await Promise.all(
        Object.values(get().profiles).map(async (p) => {
          const clean = stripUndefinedDeep(p);
          await setDoc(doc(db!, 'users', uid, 'binders', p.id), clean);
          lastSyncedBinderHashes.set(p.id, computeCanonicalHash(clean));
        })
      );
      set({ syncStatus: 'synced', lastSyncedAt: Date.now() });
    } catch (err) {
      console.error('Cloud upload failed:', err);
      set({ syncStatus: 'error' });
    }
  },

  forceSyncCloud: async (uid) => {
    if (get().cloudLoadedUid !== uid) {
      console.warn('[collection] force sync skipped: binders have not been loaded yet');
      return false;
    }
    if (!db) return false;
    set({ syncStatus: 'syncing' });
    try {
      await Promise.all(
        Object.values(get().profiles).map(async (p) => {
          const clean = stripUndefinedDeep(p);
          await setDoc(doc(db!, 'users', uid, 'binders', p.id), clean);
          lastSyncedBinderHashes.set(p.id, computeCanonicalHash(clean));
        })
      );
      const activeFamilyId = get().activeFamilyId;
      const activeFamily = activeFamilyId ? get().families[activeFamilyId] : undefined;
      if (activeFamily) {
        const allCardIds = Object.keys(activeFamily.cards);
        if (allCardIds.length > 0) {
          await syncFamilyCardsDeltaToCloud(activeFamily.id, allCardIds, activeFamily.cards);
        }
      }
      set({ syncStatus: 'synced', lastSyncedAt: Date.now() });
      try {
        localStorage.setItem(
          `${USER_CACHE_KEY_PREFIX}${uid}`,
          JSON.stringify({ profiles: get().profiles, activeProfileId: get().activeProfileId })
        );
      } catch {}
      persistFamiliesCache(get, uid);
      return true;
    } catch (err) {
      console.error('Failed to force sync binders to cloud:', err);
      set({ syncStatus: 'error' });
      return false;
    }
  },

  resetToGuest: () => {
    for (const t of saveTimers.values()) clearTimeout(t);
    saveTimers.clear();
    for (const t of familySaveTimers.values()) clearTimeout(t);
    familySaveTimers.clear();
    pendingFamilyCardIds.clear();
    detachFamilyListener();
    lastSyncedBinderHashes.clear();
    clearFamilySyncCache();
    const guest = loadGuestState();
    const guestFamilies = loadGuestFamilies();
    set({
      ...guest,
      families: guestFamilies.families,
      activeFamilyId: guestFamilies.activeFamilyId,
      syncStatus: 'idle',
      lastSyncedAt: null,
      cloudLoadedUid: null,
    });
  },

  exportCollectionJSON: () => {
    const state = get();
    return JSON.stringify(
      {
        version: BACKUP_VERSION,
        game: 'lorcana',
        exportedAt: new Date().toISOString(),
        activeProfileId: state.activeProfileId,
        activeFamilyId: state.activeFamilyId,
        profiles: state.profiles,
        families: state.families,
      },
      null,
      2
    );
  },

  importCollectionJSON: (jsonString) => {
    let data: any;
    try {
      data = JSON.parse(jsonString);
    } catch {
      return { success: false, message: 'That is not valid JSON.' };
    }

    if (!data?.profiles || typeof data.profiles !== 'object') {
      return { success: false, message: 'No "profiles" found — this does not look like a backup file.' };
    }
    // Checked now, while there is only one format to check against.
    if (data.version && data.version !== BACKUP_VERSION) {
      return {
        success: false,
        message: `Backup format ${data.version} is not supported (expected ${BACKUP_VERSION}).`,
      };
    }

    const profiles: Record<string, CollectionProfile> = {};
    for (const [id, raw] of Object.entries<any>(data.profiles)) {
      if (!raw?.name) continue;
      const cards: Record<string, CollectionCardEntry> = {};
      for (const [cardId, entry] of Object.entries<any>(raw.cards ?? {})) {
        const variants = pruneVariants(entry?.variants ?? {});
        if (totalCopies(variants) === 0 && !entry?.isWishlist && !entry?.note) continue;
        cards[cardId] = {
          cardId,
          variants,
          isWishlist: !!entry?.isWishlist,
          condition: entry?.condition,
          note: entry?.note,
          updatedAt: entry?.updatedAt ?? Date.now(),
        };
      }
      profiles[id] = {
        id,
        name: String(raw.name),
        description: raw.description,
        icon: raw.icon || '📘',
        cards,
        createdAt: raw.createdAt ?? Date.now(),
        updatedAt: raw.updatedAt ?? Date.now(),
      };
    }

    const ids = Object.keys(profiles);
    if (!ids.length) return { success: false, message: 'The backup contains no usable binders.' };

    const activeProfileId = profiles[data.activeProfileId] ? data.activeProfileId : ids[0];
    set({ profiles, activeProfileId });

    // Push every restored binder, not just the active one.
    const user = auth?.currentUser;
    if (user) {
      void get().uploadLocalProfilesToCloud(user.uid);
    } else {
      triggerSave(get, activeProfileId);
    }

    const cardTotal = ids.reduce((n, id) => n + Object.keys(profiles[id].cards).length, 0);
    return {
      success: true,
      message: `Restored ${ids.length} binder${ids.length === 1 ? '' : 's'} with ${cardTotal} card${cardTotal === 1 ? '' : 's'}.`,
    };
  },

  importCollectionText: (text, options) => {
    const mode = options?.mode ?? 'merge';
    const finish = options?.finish ?? 'normal';
    const stateSnapshot = get();
    const requestedId = options?.profileId;
    const targetFamily = requestedId
      ? stateSnapshot.families[requestedId]
      : stateSnapshot.activeFamilyId
        ? stateSnapshot.families[stateSnapshot.activeFamilyId]
        : undefined;
    const profileId = requestedId ?? stateSnapshot.activeProfileId;
    const profile = targetFamily ? undefined : stateSnapshot.profiles[profileId];

    if (!targetFamily && !profile) {
      return {
        success: false,
        message: 'Active binder not found.',
        cardsImportedCount: 0,
        distinctCardsCount: 0,
        unmatchedLines: [],
        setsFound: [],
      };
    }

    const parseResult = parseCollectionText(text, ALL_CARDS);
    if (parseResult.cards.length === 0) {
      return {
        success: false,
        message:
          parseResult.unmatchedLines.length > 0
            ? 'No cards could be matched from the provided text.'
            : 'Please provide card lines under a set header (e.g. Set13\n1,3\n20,5\n21).',
        cardsImportedCount: 0,
        distinctCardsCount: 0,
        unmatchedLines: parseResult.unmatchedLines,
        setsFound: parseResult.setsFound,
      };
    }

    let cards = { ...(targetFamily ? targetFamily.cards : profile!.cards) };
    const touchedIds: string[] = [];
    for (const item of parseResult.cards) {
      const entry = cards[item.cardId] ?? emptyEntry(item.cardId);
      const currentQty = entry.variants[finish] ?? 0;
      const nextQty = mode === 'replace' ? item.quantity : currentQty + item.quantity;
      const variants = pruneVariants({ ...entry.variants, [finish]: nextQty });
      cards = putEntry(cards, item.cardId, { ...entry, variants });
      touchedIds.push(item.cardId);
    }

    if (targetFamily) {
      const nextFamily: FamilyGroup = {
        ...targetFamily,
        cards,
        updatedAt: Date.now(),
      };
      set((state) => ({
        families: {
          ...state.families,
          [targetFamily.id]: nextFamily,
        },
      }));
      triggerFamilySave(get, targetFamily.id, touchedIds);
    } else {
      const nextProfile: CollectionProfile = {
        ...profile!,
        cards,
        updatedAt: Date.now(),
      };

      set((state) => ({
        profiles: {
          ...state.profiles,
          [profileId]: nextProfile,
        },
      }));

      triggerSave(get, profileId);
    }

    const finishLabel = finish === 'foil' ? 'Foil' : 'Normal';
    const modeLabel = mode === 'replace' ? 'set' : 'added';

    return {
      success: true,
      message: `Successfully ${modeLabel} ${parseResult.totalQuantity} card${parseResult.totalQuantity === 1 ? '' : 's'} (${parseResult.distinctCardsCount} distinct) in ${finishLabel} finish across sets: ${parseResult.setsFound.join(', ')}.`,
      cardsImportedCount: parseResult.totalQuantity,
      distinctCardsCount: parseResult.distinctCardsCount,
      unmatchedLines: parseResult.unmatchedLines,
      setsFound: parseResult.setsFound,
    };
  },

  importBatchCards: (cardsList, options) => {
    const mode = options?.mode ?? 'merge';
    const defaultFinish = options?.defaultFinish ?? 'normal';
    const stateSnapshot = get();
    const requestedId = options?.profileId;
    const targetFamily = requestedId
      ? stateSnapshot.families[requestedId]
      : stateSnapshot.activeFamilyId
        ? stateSnapshot.families[stateSnapshot.activeFamilyId]
        : undefined;
    const profileId = requestedId ?? stateSnapshot.activeProfileId;
    const profile = targetFamily ? undefined : stateSnapshot.profiles[profileId];

    if (!targetFamily && !profile) {
      return {
        success: false,
        message: 'Active binder not found.',
        cardsImportedCount: 0,
        distinctCardsCount: 0,
      };
    }

    if (!cardsList || cardsList.length === 0) {
      return {
        success: false,
        message: 'No cards provided to import.',
        cardsImportedCount: 0,
        distinctCardsCount: 0,
      };
    }

    let cards = { ...(targetFamily ? targetFamily.cards : profile!.cards) };
    let importedTotal = 0;
    const distinctSet = new Set<string>();

    for (const item of cardsList) {
      const finish = item.finish ?? defaultFinish;
      const entry = cards[item.cardId] ?? emptyEntry(item.cardId);
      const currentQty = entry.variants[finish] ?? 0;
      const nextQty = mode === 'replace' ? item.quantity : currentQty + item.quantity;
      const variants = pruneVariants({ ...entry.variants, [finish]: nextQty });
      cards = putEntry(cards, item.cardId, { ...entry, variants });
      importedTotal += item.quantity;
      distinctSet.add(item.cardId);
    }

    const targetName = targetFamily ? targetFamily.name : profile!.name;
    if (targetFamily) {
      const nextFamily: FamilyGroup = {
        ...targetFamily,
        cards,
        updatedAt: Date.now(),
      };
      set((state) => ({
        families: {
          ...state.families,
          [targetFamily.id]: nextFamily,
        },
      }));
      triggerFamilySave(get, targetFamily.id, [...distinctSet]);
    } else {
      const nextProfile: CollectionProfile = {
        ...profile!,
        cards,
        updatedAt: Date.now(),
      };

      set((state) => ({
        profiles: {
          ...state.profiles,
          [profileId]: nextProfile,
        },
      }));

      triggerSave(get, profileId);
    }

    const modeLabel = mode === 'replace' ? 'set' : 'added';

    return {
      success: true,
      message: `Successfully ${modeLabel} ${importedTotal} card${importedTotal === 1 ? '' : 's'} (${distinctSet.size} distinct) to binder "${targetName}".`,
      cardsImportedCount: importedTotal,
      distinctCardsCount: distinctSet.size,
    };
  },
}));
