import { beforeEach, describe, expect, it, vi } from 'vitest';

const setDocMock = vi.hoisted(() => vi.fn(async () => undefined));
const updateDocMock = vi.hoisted(() => vi.fn(async () => undefined));
const getDocsMock = vi.hoisted(() => vi.fn(async () => ({ empty: true, forEach: () => {} })));
const deleteDocMock = vi.hoisted(() => vi.fn(async () => undefined));
const authMock = vi.hoisted(() => ({
  currentUser: null as {
    uid: string;
    displayName?: string;
    email?: string;
    photoURL?: string;
  } | null,
}));

class MockFieldPath {
  segments: string[];
  constructor(...segments: string[]) {
    this.segments = segments;
  }
}

vi.mock('firebase/firestore', () => ({
  FieldPath: MockFieldPath,
  doc: (...segments: unknown[]) => ({ path: segments.slice(1).join('/') }),
  collection: (...segments: unknown[]) => ({ path: segments.slice(1).join('/') }),
  query: (...args: unknown[]) => ({ args }),
  where: (...args: unknown[]) => ({ args }),
  setDoc: setDocMock,
  updateDoc: updateDocMock,
  getDocs: getDocsMock,
  getDoc: vi.fn(async () => ({ exists: () => false, data: () => null })),
  deleteDoc: deleteDocMock,
  deleteField: () => ({ __deleteField: true }),
  arrayUnion: (v: unknown) => ({ __arrayUnion: v }),
  arrayRemove: (v: unknown) => ({ __arrayRemove: v }),
  onSnapshot: () => () => {},
}));

vi.mock('../utils/firebase', () => ({
  isFirebaseConfigured: true,
  db: {},
  auth: authMock,
}));

function installMemoryStorage() {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  });
}

installMemoryStorage();

const { selectActiveCollection, useCollectionStore } = await import('./collectionStore');
const {
  clearFamilySyncCache,
  seedFamilyCardHashCache,
  syncFamilyCardsDeltaToCloud,
} = await import('../services/familyService');

describe('Family Mode shared vaults & delta sync', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setDocMock.mockClear();
    updateDocMock.mockClear();
    getDocsMock.mockClear();
    deleteDocMock.mockClear();
    installMemoryStorage();
    clearFamilySyncCache();
    authMock.currentUser = null;
    useCollectionStore.getState().resetToGuest();
  });

  it('creates guest Family Vaults (empty and seeded), isolates edits from personal binder, and rotates invites', async () => {
    const store = useCollectionStore.getState();
    store.incrementFinish('1-1', 'normal');
    expect(selectActiveCollection(useCollectionStore.getState()).cards['1-1']?.variants.normal).toBe(1);

    const seededVault = await store.createFamilyVault('Smith Family', '🏰', true);
    expect(seededVault.isFamilyVault).toBe(true);
    expect(seededVault.cards['1-1']?.variants.normal).toBe(1);
    expect(useCollectionStore.getState().activeFamilyId).toBe(seededVault.id);

    // Mutate inside Family Vault only
    useCollectionStore.getState().setFinishCount('1-2', 'foil', 3);
    useCollectionStore.getState().toggleWishlist('1-3');
    useCollectionStore.getState().importCollectionText('Set13\n1,2', { mode: 'merge' });

    const famAfter = useCollectionStore.getState().families[seededVault.id];
    expect(famAfter.cards['1-2']?.variants.foil).toBe(3);
    expect(famAfter.cards['1-3']?.isWishlist).toBe(true);
    expect(famAfter.cards['13-1']?.variants.normal).toBe(2);

    // Personal binder must remain untouched
    const personalId = useCollectionStore.getState().activeProfileId;
    const personal = useCollectionStore.getState().profiles[personalId];
    expect(personal.cards['1-2']).toBeUndefined();
    expect(personal.cards['1-3']).toBeUndefined();
    expect(personal.cards['13-1']).toBeUndefined();

    // Switch back to Personal Binder and back to Family Vault
    useCollectionStore.getState().setActiveFamily(null);
    expect(selectActiveCollection(useCollectionStore.getState()).id).toBe(personalId);
    useCollectionStore.getState().switchProfile(seededVault.id);
    expect(useCollectionStore.getState().activeFamilyId).toBe(seededVault.id);

    // Rotate invite code
    const prevCode = useCollectionStore.getState().families[seededVault.id].inviteCode;
    const nextCode = await useCollectionStore.getState().rotateFamilyInvite(seededVault.id);
    expect(nextCode).toHaveLength(6);
    expect(nextCode).not.toBe(prevCode);

    // Leave/delete vault
    await useCollectionStore.getState().leaveFamilyVault(seededVault.id);
    expect(useCollectionStore.getState().families[seededVault.id]).toBeUndefined();
    expect(useCollectionStore.getState().activeFamilyId).toBeNull();
  });

  it('performs delta-only Firestore writes for Family Vaults and 0 writes when unchanged', async () => {
    const family = {
      id: 'fam-delta-test',
      name: 'Delta Vault',
      icon: '👨‍👩‍👧‍👦',
      createdAt: 1000,
      updatedAt: 1000,
      isFamilyVault: true as const,
      inviteCode: 'ABC123',
      ownerUid: 'uid-1',
      memberUids: ['uid-1'],
      members: {
        'uid-1': { uid: 'uid-1', displayName: 'Alice', role: 'owner' as const, joinedAt: 1000 },
      },
      cards: {
        '1-1': { cardId: '1-1', variants: { normal: 2 }, updatedAt: 1000 },
      },
    };
    seedFamilyCardHashCache(family);

    // Re-syncing identical card entry performs 0 Firestore writes
    const wroteUnchanged = await syncFamilyCardsDeltaToCloud(family.id, ['1-1'], family.cards);
    expect(wroteUnchanged).toBe(false);
    expect(updateDocMock).not.toHaveBeenCalled();

    // Changing only '1-2' writes only '1-2', leaving '1-1' untouched
    const updatedCards = {
      ...family.cards,
      '1-2': { cardId: '1-2', variants: { foil: 1 }, updatedAt: 2000 },
    };
    const wroteDelta = await syncFamilyCardsDeltaToCloud(
      family.id,
      ['1-1', '1-2'],
      updatedCards
    );
    expect(wroteDelta).toBe(true);
    expect(updateDocMock).toHaveBeenCalledTimes(1);

    const callArgs = updateDocMock.mock.calls[0] as unknown[];
    const paths = callArgs
      .filter((arg): arg is MockFieldPath => arg instanceof MockFieldPath)
      .map((fp) => fp.segments.join('.'));
    expect(paths).toContain('cards.1-2');
    expect(paths).not.toContain('cards.1-1');
  });

  it('enforces cloudLoadedUid guard on Family Vault mutations and skips redundant personal binder writes', async () => {
    const uid = 'signed-in-family-uid';
    authMock.currentUser = { uid, displayName: 'Bob' };

    // Before cloud load completes, cloudLoadedUid is null -> 0 writes
    const localVault = await useCollectionStore.getState().createFamilyVault('Pre-load Vault');
    useCollectionStore.getState().incrementFinish('1-5', 'normal');
    await vi.advanceTimersByTimeAsync(2000);
    expect(setDocMock).not.toHaveBeenCalled();
    expect(updateDocMock).not.toHaveBeenCalled();

    // After cloud load completes, personal binder delta check skips unchanged sync
    await useCollectionStore.getState().loadUserFromCloud(uid);
    setDocMock.mockClear();

    const activeId = useCollectionStore.getState().activeProfileId;
    await useCollectionStore.getState().syncProfileToCloud(activeId);
    expect(setDocMock).not.toHaveBeenCalled();

    // Clean up local vault
    await useCollectionStore.getState().leaveFamilyVault(localVault.id);
  });
});
