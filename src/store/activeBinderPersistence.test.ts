import { beforeEach, describe, expect, it, vi } from 'vitest';

const setDocMock = vi.hoisted(() => vi.fn(async () => undefined));
const getDocMock = vi.hoisted(() =>
  vi.fn(async (): Promise<{ exists: () => boolean; data: () => Record<string, unknown> | null }> => ({
    exists: () => false,
    data: () => null,
  }))
);
const getDocsMock = vi.hoisted(() =>
  vi.fn(
    async (
      _ref?: { path?: string; args?: unknown[] }
    ): Promise<{ empty: boolean; forEach: (cb: (d: { id: string; data: () => unknown }) => void) => void }> => ({
      empty: true,
      forEach: () => {},
    })
  )
);
const onSnapshotMock = vi.hoisted(() => vi.fn(() => () => {}));
const authMock = vi.hoisted(() => ({
  currentUser: null as { uid: string; displayName?: string } | null,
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
  updateDoc: vi.fn(async () => undefined),
  getDoc: getDocMock,
  getDocs: getDocsMock,
  deleteDoc: vi.fn(async () => undefined),
  deleteField: () => ({ __deleteField: true }),
  arrayUnion: (v: unknown) => ({ __arrayUnion: v }),
  arrayRemove: (v: unknown) => ({ __arrayRemove: v }),
  onSnapshot: onSnapshotMock,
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

const { useCollectionStore } = await import('./collectionStore');

describe('LorcanaCountTracker active binder & family vault cross-device sync', () => {
  const UID = 'user-lorcana-persist';

  beforeEach(() => {
    installMemoryStorage();
    setDocMock.mockClear();
    onSnapshotMock.mockClear();
    getDocMock.mockReset();
    getDocMock.mockResolvedValue({ exists: () => false, data: () => null });
    getDocsMock.mockReset();
    getDocsMock.mockResolvedValue({ empty: true, forEach: () => {} });
    authMock.currentUser = null;
    useCollectionStore.getState().resetToGuest();
  });

  it('syncs switched personal binder and Family Vault to Firestore users/{uid}', () => {
    authMock.currentUser = { uid: UID, displayName: 'Keng' };
    const mainBinder = {
      id: 'default-main-binder',
      name: 'Main Collection',
      icon: '✨',
      cards: {},
      createdAt: 1000,
      updatedAt: 1000,
    };
    const tradeBinder = {
      id: 'binder-trade-lorcana',
      name: 'Trade Binder',
      icon: '🤝',
      cards: {},
      createdAt: 2000,
      updatedAt: 2000,
    };
    const familyVault = {
      id: 'fam-lor-1',
      name: 'Illumineers Family',
      icon: '🏰',
      cards: {},
      createdAt: 3000,
      updatedAt: 3000,
      isFamilyVault: true as const,
      inviteCode: 'LOR123',
      ownerUid: UID,
      memberUids: [UID],
      members: { [UID]: { uid: UID, displayName: 'Keng', role: 'owner' as const, joinedAt: 3000 } },
    };

    useCollectionStore.setState({
      profiles: { [mainBinder.id]: mainBinder, [tradeBinder.id]: tradeBinder },
      families: { [familyVault.id]: familyVault },
      activeProfileId: mainBinder.id,
      activeFamilyId: null,
      cloudLoadedUid: UID,
    });

    useCollectionStore.getState().switchProfile(tradeBinder.id);
    expect(setDocMock).toHaveBeenCalledWith(
      { path: `users/${UID}` },
      expect.objectContaining({
        lastActiveBinderId: tradeBinder.id,
        lastActiveFamilyId: null,
      }),
      { merge: true }
    );

    setDocMock.mockClear();
    useCollectionStore.getState().switchProfile(familyVault.id);
    expect(setDocMock).toHaveBeenCalledWith(
      { path: `users/${UID}` },
      expect.objectContaining({
        lastActiveBinderId: tradeBinder.id,
        lastActiveFamilyId: familyVault.id,
      }),
      { merge: true }
    );
  });

  it('adopts newer cross-device binder & Family Vault from Firestore on loadUserFromCloud', async () => {
    authMock.currentUser = { uid: UID, displayName: 'Keng' };
    const mainBinder = {
      id: 'default-main-binder',
      name: 'Main',
      icon: '✨',
      cards: {},
      createdAt: 1000,
      updatedAt: 1000,
    };
    const foilBinder = {
      id: 'binder-foils',
      name: 'Foil Binder',
      icon: '🌟',
      cards: {},
      createdAt: 2000,
      updatedAt: 2000,
    };
    const familyVault = {
      id: 'fam-lor-cloud',
      name: 'Cloud Family',
      icon: '🏰',
      cards: {},
      createdAt: 3000,
      updatedAt: 3000,
      isFamilyVault: true as const,
      inviteCode: 'LOR999',
      ownerUid: UID,
      memberUids: [UID],
      members: { [UID]: { uid: UID, displayName: 'Keng', role: 'owner' as const, joinedAt: 3000 } },
    };

    // Stale local pref
    localStorage.setItem(
      `lorcana_active_binder_${UID}`,
      JSON.stringify({
        activeBinderId: mainBinder.id,
        activeFamilyId: null,
        updatedAt: 100,
      })
    );

    // Newer cloud pref pointing to foilBinder + familyVault
    getDocMock.mockResolvedValue({
      exists: () => true,
      data: () => ({
        lastActiveBinderId: foilBinder.id,
        lastActiveFamilyId: familyVault.id,
        lastActiveBinderUpdatedAt: 900,
      }),
    });

    getDocsMock.mockImplementation(async (ref?: { path?: string; args?: unknown[] }) => {
      if (ref?.path === `users/${UID}/binders`) {
        return {
          empty: false,
          forEach: (cb: (d: { id: string; data: () => unknown }) => void) => {
            cb({ id: mainBinder.id, data: () => mainBinder });
            cb({ id: foilBinder.id, data: () => foilBinder });
          },
        };
      }
      if (ref?.args) {
        return {
          empty: false,
          forEach: (cb: (d: { id: string; data: () => unknown }) => void) => {
            cb({ id: familyVault.id, data: () => familyVault });
          },
        };
      }
      return { empty: true, forEach: () => {} };
    });

    await useCollectionStore.getState().loadUserFromCloud(UID);
    expect(useCollectionStore.getState().activeProfileId).toBe(foilBinder.id);
    expect(useCollectionStore.getState().activeFamilyId).toBe(familyVault.id);
    await vi.waitFor(() => expect(onSnapshotMock).toHaveBeenCalledTimes(1));
  });
});
