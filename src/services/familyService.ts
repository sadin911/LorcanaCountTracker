import type {
  CollectionCardEntry,
  FamilyGroup,
  FamilyMemberInfo,
} from '../types/collection';
import { computeCanonicalHash, stripUndefinedDeep } from '../utils/deltaHash';
import * as firebaseModule from '../utils/firebase';

export interface FamilyUserSummary {
  uid: string;
  displayName?: string | null;
  email?: string | null;
  photoURL?: string | null;
}

function getCloudDb() {
  try {
    if (!firebaseModule.isFirebaseConfigured || !firebaseModule.db) return null;
    return firebaseModule.db;
  } catch {
    return null;
  }
}

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const lastFamilyCardHashMap = new Map<string, Map<string, string>>();

export function generateInviteCode(length = 6): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return out;
}

export function generateFamilyId(): string {
  if (typeof crypto.randomUUID === 'function') {
    return `fam-${crypto.randomUUID().slice(0, 12)}`;
  }
  return `fam-${generateInviteCode(10).toLowerCase()}`;
}

export function normalizeInviteCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function seedFamilyCardHashCache(family: FamilyGroup): void {
  const cardHashes = new Map<string, string>();
  for (const [cardId, entry] of Object.entries(family.cards || {})) {
    cardHashes.set(cardId, computeCanonicalHash(entry));
  }
  lastFamilyCardHashMap.set(family.id, cardHashes);
}

export function clearFamilySyncCache(): void {
  lastFamilyCardHashMap.clear();
}

export function getLastFamilyCardHash(familyId: string, cardId: string): string | undefined {
  return lastFamilyCardHashMap.get(familyId)?.get(cardId);
}

export async function fetchUserFamiliesFromCloud(uid: string): Promise<FamilyGroup[]> {
  const db = getCloudDb();
  if (!db) return [];
  const { collection, getDocs, query, where } = await import('firebase/firestore');
  const q = query(collection(db, 'families'), where('memberUids', 'array-contains', uid));
  const snap = await getDocs(q);
  const families: FamilyGroup[] = [];
  snap.forEach((docSnap) => {
    const data = docSnap.data() as FamilyGroup;
    if (data && data.id) {
      const normalized: FamilyGroup = {
        ...data,
        isFamilyVault: true,
        cards: data.cards ?? {},
        members: data.members ?? {},
        memberUids: data.memberUids ?? [],
      };
      families.push(normalized);
      seedFamilyCardHashCache(normalized);
    }
  });
  families.sort((a, b) => a.createdAt - b.createdAt);
  return families;
}

export async function createFamilyInCloud(
  user: FamilyUserSummary,
  params: {
    name: string;
    icon: string;
    seedCards?: Record<string, CollectionCardEntry>;
  }
): Promise<FamilyGroup> {
  const db = getCloudDb();
  if (!db) {
    throw new Error('Firebase is not configured for cloud Family Mode.');
  }

  const { doc, setDoc } = await import('firebase/firestore');
  const now = Date.now();
  const familyId = generateFamilyId();
  const inviteCode = generateInviteCode(6);

  const ownerMember: FamilyMemberInfo = stripUndefinedDeep({
    uid: user.uid,
    displayName: user.displayName || user.email || 'Family Owner',
    ...(user.email ? { email: user.email } : {}),
    ...(user.photoURL ? { photoURL: user.photoURL } : {}),
    role: 'owner',
    joinedAt: now,
  });

  const cleanCards = stripUndefinedDeep(params.seedCards ?? {});
  const family: FamilyGroup = {
    id: familyId,
    name: params.name.trim() || 'Shared Family Vault',
    icon: params.icon || '👨‍👩‍👧‍👦',
    createdAt: now,
    updatedAt: now,
    cards: cleanCards,
    isFamilyVault: true,
    inviteCode,
    ownerUid: user.uid,
    memberUids: [user.uid],
    members: {
      [user.uid]: ownerMember,
    },
  };

  await setDoc(doc(db, 'families', familyId), stripUndefinedDeep(family));
  await setDoc(doc(db, 'family_invites', inviteCode), {
    familyId,
    ownerUid: user.uid,
    createdAt: now,
  });

  seedFamilyCardHashCache(family);
  return family;
}

export async function joinFamilyByInviteCode(
  user: FamilyUserSummary,
  rawCode: string
): Promise<FamilyGroup> {
  const db = getCloudDb();
  if (!db) {
    throw new Error('Firebase is not configured for joining a Family Vault.');
  }

  const code = normalizeInviteCode(rawCode);
  if (code.length < 4) {
    throw new Error('Please enter a valid family invite code.');
  }

  const { FieldPath, arrayUnion, doc, getDoc, updateDoc } = await import('firebase/firestore');
  const inviteSnap = await getDoc(doc(db, 'family_invites', code));
  if (!inviteSnap.exists()) {
    throw new Error(`Invite code "${code}" was not found or has expired.`);
  }

  const inviteData = inviteSnap.data() as { familyId?: string };
  if (!inviteData?.familyId) {
    throw new Error('Invite record is incomplete.');
  }

  const familyRef = doc(db, 'families', inviteData.familyId);
  const now = Date.now();
  const memberInfo: FamilyMemberInfo = stripUndefinedDeep({
    uid: user.uid,
    displayName: user.displayName || user.email || 'Family Member',
    ...(user.email ? { email: user.email } : {}),
    ...(user.photoURL ? { photoURL: user.photoURL } : {}),
    role: 'member',
    joinedAt: now,
  });

  await updateDoc(
    familyRef,
    new FieldPath('memberUids'),
    arrayUnion(user.uid),
    new FieldPath('members', user.uid),
    memberInfo,
    new FieldPath('joinCode'),
    code,
    new FieldPath('updatedAt'),
    now
  );

  const updatedSnap = await getDoc(familyRef);
  if (!updatedSnap.exists()) {
    throw new Error('This Shared Family Vault no longer exists.');
  }
  const raw = updatedSnap.data() as FamilyGroup;
  const family: FamilyGroup = {
    ...raw,
    isFamilyVault: true,
    cards: raw.cards ?? {},
    members: raw.members ?? {},
    memberUids: raw.memberUids ?? [],
  };
  seedFamilyCardHashCache(family);
  return family;
}

export async function leaveOrDeleteFamilyInCloud(
  uid: string,
  family: FamilyGroup
): Promise<void> {
  const db = getCloudDb();
  if (!db) return;
  const { FieldPath, arrayRemove, deleteDoc, deleteField, doc, setDoc, updateDoc } =
    await import('firebase/firestore');
  const familyRef = doc(db, 'families', family.id);
  const remainingUids = family.memberUids.filter((m) => m !== uid);

  if (family.ownerUid === uid && remainingUids.length === 0) {
    await deleteDoc(doc(db, 'family_invites', family.inviteCode)).catch(() => {});
    await deleteDoc(familyRef);
    lastFamilyCardHashMap.delete(family.id);
    return;
  }

  const now = Date.now();
  if (family.ownerUid === uid && remainingUids.length > 0) {
    const nextOwnerUid =
      remainingUids
        .slice()
        .sort(
          (a, b) =>
            (family.members[a]?.joinedAt ?? Number.MAX_SAFE_INTEGER) -
            (family.members[b]?.joinedAt ?? Number.MAX_SAFE_INTEGER)
        )[0] ?? remainingUids[0];

    await updateDoc(
      familyRef,
      new FieldPath('ownerUid'),
      nextOwnerUid,
      new FieldPath('memberUids'),
      arrayRemove(uid),
      new FieldPath('members', uid),
      deleteField(),
      new FieldPath('members', nextOwnerUid, 'role'),
      'owner',
      new FieldPath('updatedAt'),
      now
    );

    await setDoc(doc(db, 'family_invites', family.inviteCode), {
      familyId: family.id,
      ownerUid: nextOwnerUid,
      createdAt: now,
    }).catch(() => {});
  } else {
    await updateDoc(
      familyRef,
      new FieldPath('memberUids'),
      arrayRemove(uid),
      new FieldPath('members', uid),
      deleteField(),
      new FieldPath('updatedAt'),
      now
    );
  }

  lastFamilyCardHashMap.delete(family.id);
}

export async function rotateFamilyInviteCodeInCloud(
  uid: string,
  family: FamilyGroup
): Promise<string> {
  const db = getCloudDb();
  if (!db) {
    throw new Error('Firebase is not configured.');
  }
  if (family.ownerUid !== uid) {
    throw new Error('Only the vault owner can rotate the invite code.');
  }

  const { FieldPath, deleteDoc, doc, setDoc, updateDoc } = await import('firebase/firestore');
  const nextCode = generateInviteCode(6);
  const now = Date.now();

  await setDoc(doc(db, 'family_invites', nextCode), {
    familyId: family.id,
    ownerUid: uid,
    createdAt: now,
  });
  await updateDoc(
    doc(db, 'families', family.id),
    new FieldPath('inviteCode'),
    nextCode,
    new FieldPath('updatedAt'),
    now
  );
  if (family.inviteCode && family.inviteCode !== nextCode) {
    await deleteDoc(doc(db, 'family_invites', family.inviteCode)).catch(() => {});
  }
  return nextCode;
}

export async function renameFamilyInCloud(
  familyId: string,
  name: string,
  icon?: string
): Promise<void> {
  const db = getCloudDb();
  if (!db) return;
  const { FieldPath, doc, updateDoc } = await import('firebase/firestore');
  const now = Date.now();
  if (icon) {
    await updateDoc(
      doc(db, 'families', familyId),
      new FieldPath('name'),
      name,
      new FieldPath('icon'),
      icon,
      new FieldPath('updatedAt'),
      now
    );
  } else {
    await updateDoc(
      doc(db, 'families', familyId),
      new FieldPath('name'),
      name,
      new FieldPath('updatedAt'),
      now
    );
  }
}

/**
 * Delta-only Firestore sync for Family Vault cards.
 * Computes per-card canonical hashes in memory and only writes changed card IDs.
 * Performs 0 Firestore writes if all card entries match the cached hashes.
 */
export async function syncFamilyCardsDeltaToCloud(
  familyId: string,
  changedCardIds: string[],
  currentCards: Record<string, CollectionCardEntry>
): Promise<boolean> {
  const db = getCloudDb();
  if (!db || changedCardIds.length === 0) return false;

  const { FieldPath, deleteField, doc, updateDoc } = await import('firebase/firestore');

  let familyHashes = lastFamilyCardHashMap.get(familyId);
  if (!familyHashes) {
    familyHashes = new Map<string, string>();
    lastFamilyCardHashMap.set(familyId, familyHashes);
  }

  const fieldUpdates: Array<InstanceType<typeof FieldPath> | unknown> = [];
  const pendingHashUpdates = new Map<string, string | null>();
  const uniqueCardIds = [...new Set(changedCardIds)];

  for (const cardId of uniqueCardIds) {
    const entry = currentCards[cardId];
    if (entry) {
      const clean = stripUndefinedDeep(entry);
      const nextHash = computeCanonicalHash(clean);
      if (familyHashes.get(cardId) === nextHash) continue;
      fieldUpdates.push(new FieldPath('cards', cardId), clean);
      pendingHashUpdates.set(cardId, nextHash);
    } else {
      if (!familyHashes.has(cardId)) continue;
      fieldUpdates.push(new FieldPath('cards', cardId), deleteField());
      pendingHashUpdates.set(cardId, null);
    }
  }

  if (fieldUpdates.length === 0) {
    return false;
  }

  const firstField = fieldUpdates[0] as InstanceType<typeof FieldPath>;
  const firstVal = fieldUpdates[1];
  const restArgs = fieldUpdates.slice(2);
  restArgs.push(new FieldPath('updatedAt'), Date.now());

  await updateDoc(doc(db, 'families', familyId), firstField, firstVal, ...restArgs);

  for (const [cardId, hash] of pendingHashUpdates.entries()) {
    if (hash === null) {
      familyHashes.delete(cardId);
    } else {
      familyHashes.set(cardId, hash);
    }
  }

  return true;
}

export function subscribeToFamilyVault(
  familyId: string,
  onUpdate: (family: FamilyGroup) => void
): () => void {
  const firestoreDb = getCloudDb();
  if (!firestoreDb) return () => {};
  let cancelled = false;
  let unsubscribeFn: (() => void) | null = null;

  void import('firebase/firestore').then(({ doc, onSnapshot }) => {
    if (cancelled) return;
    unsubscribeFn = onSnapshot(doc(firestoreDb, 'families', familyId), (snap) => {
      if (!snap.exists()) return;
      const raw = snap.data() as FamilyGroup;
      if (!raw || !raw.id) return;
      const normalized: FamilyGroup = {
        ...raw,
        isFamilyVault: true,
        cards: raw.cards ?? {},
        members: raw.members ?? {},
        memberUids: raw.memberUids ?? [],
      };
      seedFamilyCardHashCache(normalized);
      onUpdate(normalized);
    });
  });

  return () => {
    cancelled = true;
    if (unsubscribeFn) {
      unsubscribeFn();
      unsubscribeFn = null;
    }
  };
}
