import type {
  CollectionCardEntry,
  CollectionProfile,
  FamilyGroup,
  FamilyMemberInfo,
} from '../src/types/collection.ts';
import type { Deck } from '../src/types/deck.ts';
import { computeCanonicalHash, stripUndefinedDeep } from '../src/utils/deltaHash.ts';

export interface FirestoreRestCtx {
  projectId: string;
  uid: string;
  idToken: string;
  fetchFn?: typeof fetch;
}

export type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } }
  | { timestampValue: string };

export interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

const RESERVED_BINDER_IDS = new Set(['lorcana_decks_vault', '__lorcana_decks__']);
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateInviteCode(length = 6): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return out;
}

export function normalizeInviteCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function escapeFirestoreFieldPath(segment: string): string {
  if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(segment)) {
    return segment;
  }
  const escaped = segment.replace(/\\/g, '\\\\').replace(/`/g, '\\`');
  return `\`${escaped}\``;
}

export function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { nullValue: null };
    if (Number.isInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (Array.isArray(val)) {
    const values = val
      .filter((item) => item !== undefined)
      .map((item) => toFirestoreValue(item));
    return { arrayValue: { values } };
  }
  if (typeof val === 'object') {
    return { mapValue: { fields: toFirestoreFields(val as Record<string, unknown>) } };
  }
  return { stringValue: String(val) };
}

export function toFirestoreFields(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
    }
  }
  return fields;
}

export function fromFirestoreValue(val: FirestoreValue): unknown {
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    return (val.arrayValue.values ?? []).map((item) => fromFirestoreValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields ?? {})) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return null;
}

export function fromFirestoreDoc<T>(doc: FirestoreDocument): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields ?? {})) {
    out[k] = fromFirestoreValue(v);
  }
  return out as T;
}

function getBaseUrl(projectId: string): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents`;
}

function getDocResourceName(projectId: string, docPath: string): string {
  return `projects/${projectId}/databases/(default)/documents/${docPath}`;
}

async function fsRequest(
  ctx: FirestoreRestCtx,
  url: string,
  init: RequestInit = {}
): Promise<Response> {
  const fetchFn = ctx.fetchFn ?? fetch;
  return fetchFn(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${ctx.idToken}`,
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });
}

async function getDocumentOrNull<T>(
  ctx: FirestoreRestCtx,
  docPath: string
): Promise<T | null> {
  const res = await fsRequest(ctx, `${getBaseUrl(ctx.projectId)}/${docPath}`);
  if (res.status === 404) return null;
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Firestore GET ${docPath} failed (${res.status}): ${errText.slice(0, 140)}`);
  }
  const doc = (await res.json()) as FirestoreDocument;
  return fromFirestoreDoc<T>(doc);
}

async function listCollectionDocs<T>(
  ctx: FirestoreRestCtx,
  collectionPath: string
): Promise<T[]> {
  const items: T[] = [];
  let pageToken = '';
  do {
    const qs = pageToken
      ? `?pageSize=100&pageToken=${encodeURIComponent(pageToken)}`
      : '?pageSize=100';
    const res = await fsRequest(ctx, `${getBaseUrl(ctx.projectId)}/${collectionPath}${qs}`);
    if (res.status === 404) break;
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        `Firestore LIST ${collectionPath} failed (${res.status}): ${errText.slice(0, 140)}`
      );
    }
    const data = (await res.json()) as {
      documents?: FirestoreDocument[];
      nextPageToken?: string;
    };
    for (const doc of data.documents ?? []) {
      items.push(fromFirestoreDoc<T>(doc));
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return items;
}

export async function listBinders(ctx: FirestoreRestCtx): Promise<CollectionProfile[]> {
  const binders = await listCollectionDocs<CollectionProfile & { isDeckStorage?: boolean }>(
    ctx,
    `users/${ctx.uid}/binders`
  );
  return binders
    .filter((b) => b && b.id && !RESERVED_BINDER_IDS.has(b.id) && !b.isDeckStorage)
    .map((b) => ({ ...b, cards: b.cards ?? {} }))
    .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
}

export async function getBinder(
  ctx: FirestoreRestCtx,
  binderId: string
): Promise<CollectionProfile | null> {
  if (RESERVED_BINDER_IDS.has(binderId)) return null;
  const b = await getDocumentOrNull<CollectionProfile & { isDeckStorage?: boolean }>(
    ctx,
    `users/${ctx.uid}/binders/${encodeURIComponent(binderId)}`
  );
  if (!b || b.isDeckStorage) return null;
  return { ...b, cards: b.cards ?? {} };
}

export async function saveBinderDelta(
  ctx: FirestoreRestCtx,
  prevBinder: CollectionProfile | null,
  nextBinder: CollectionProfile
): Promise<boolean> {
  if (RESERVED_BINDER_IDS.has(nextBinder.id)) {
    throw new Error(`Reserved binder ID "${nextBinder.id}" cannot be overwritten`);
  }
  const cleanNext = stripUndefinedDeep(nextBinder);
  if (prevBinder) {
    const prevHash = computeCanonicalHash(stripUndefinedDeep(prevBinder));
    const nextHash = computeCanonicalHash(cleanNext);
    if (prevHash === nextHash) return false;
  }

  const res = await fsRequest(
    ctx,
    `${getBaseUrl(ctx.projectId)}/users/${ctx.uid}/binders/${encodeURIComponent(cleanNext.id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        fields: toFirestoreFields(cleanNext as unknown as Record<string, unknown>),
      }),
    }
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Firestore save binder failed (${res.status}): ${errText.slice(0, 140)}`);
  }
  return true;
}

export async function deleteBinder(ctx: FirestoreRestCtx, binderId: string): Promise<void> {
  if (RESERVED_BINDER_IDS.has(binderId)) {
    throw new Error(`Reserved binder ID "${binderId}" cannot be deleted`);
  }
  const res = await fsRequest(
    ctx,
    `${getBaseUrl(ctx.projectId)}/users/${ctx.uid}/binders/${encodeURIComponent(binderId)}`,
    { method: 'DELETE' }
  );
  if (!res.ok && res.status !== 404) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Firestore delete binder failed (${res.status}): ${errText.slice(0, 140)}`);
  }
}

export async function listFamilies(ctx: FirestoreRestCtx): Promise<FamilyGroup[]> {
  const res = await fsRequest(ctx, `${getBaseUrl(ctx.projectId)}:runQuery`, {
    method: 'POST',
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'families' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'memberUids' },
            op: 'ARRAY_CONTAINS',
            value: { stringValue: ctx.uid },
          },
        },
      },
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Firestore query families failed (${res.status}): ${errText.slice(0, 140)}`);
  }

  const rows = (await res.json()) as Array<{ document?: FirestoreDocument }>;
  const families: FamilyGroup[] = [];
  for (const row of rows) {
    if (!row.document) continue;
    const f = fromFirestoreDoc<FamilyGroup>(row.document);
    if (f && f.id) {
      families.push({
        ...f,
        isFamilyVault: true,
        cards: f.cards ?? {},
        members: f.members ?? {},
        memberUids: f.memberUids ?? [],
      });
    }
  }
  families.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
  return families;
}

export async function getFamily(
  ctx: FirestoreRestCtx,
  familyId: string
): Promise<FamilyGroup | null> {
  const fam = await getDocumentOrNull<FamilyGroup>(
    ctx,
    `families/${encodeURIComponent(familyId)}`
  );
  if (!fam) return null;
  if (!Array.isArray(fam.memberUids) || !fam.memberUids.includes(ctx.uid)) {
    throw new Error('You are not a member of this Family Vault.');
  }
  return {
    ...fam,
    isFamilyVault: true,
    cards: fam.cards ?? {},
    members: fam.members ?? {},
    memberUids: fam.memberUids ?? [],
  };
}

export async function patchFamilyCardsDelta(
  ctx: FirestoreRestCtx,
  familyId: string,
  prevCards: Record<string, CollectionCardEntry>,
  nextCards: Record<string, CollectionCardEntry>,
  changedCardIds: string[],
  updatedAt = Date.now()
): Promise<boolean> {
  const uniqueIds = [...new Set(changedCardIds)];
  const actuallyChanged: string[] = [];

  for (const cardId of uniqueIds) {
    const prevHash = prevCards[cardId] ? computeCanonicalHash(prevCards[cardId]) : null;
    const nextHash = nextCards[cardId] ? computeCanonicalHash(nextCards[cardId]) : null;
    if (prevHash !== nextHash) {
      actuallyChanged.push(cardId);
    }
  }

  if (actuallyChanged.length === 0) {
    return false;
  }

  const cardFieldsPatch: Record<string, FirestoreValue> = {};
  const maskParams = new URLSearchParams();
  maskParams.append('updateMask.fieldPaths', 'updatedAt');

  for (const cardId of actuallyChanged) {
    maskParams.append('updateMask.fieldPaths', `cards.${escapeFirestoreFieldPath(cardId)}`);
    const nextEntry = nextCards[cardId];
    if (nextEntry) {
      cardFieldsPatch[cardId] = toFirestoreValue(stripUndefinedDeep(nextEntry));
    }
  }

  const bodyFields: Record<string, FirestoreValue> = {
    updatedAt: toFirestoreValue(updatedAt),
    cards: { mapValue: { fields: cardFieldsPatch } },
  };

  const url = `${getBaseUrl(ctx.projectId)}/families/${encodeURIComponent(familyId)}?${maskParams.toString()}`;
  const res = await fsRequest(ctx, url, {
    method: 'PATCH',
    body: JSON.stringify({ fields: bodyFields }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Firestore patch family failed (${res.status}): ${errText.slice(0, 140)}`);
  }
  return true;
}

export async function createFamilyRest(
  ctx: FirestoreRestCtx,
  userMeta: { displayName?: string; email?: string },
  params: {
    name: string;
    icon?: string;
    seedCards?: Record<string, CollectionCardEntry>;
  }
): Promise<FamilyGroup> {
  const now = Date.now();
  const familyId = `fam-${crypto.randomUUID().slice(0, 12)}`;
  const inviteCode = generateInviteCode(6);

  const ownerMember: FamilyMemberInfo = stripUndefinedDeep({
    uid: ctx.uid,
    displayName: userMeta.displayName || userMeta.email || 'Family Owner',
    ...(userMeta.email ? { email: userMeta.email } : {}),
    role: 'owner',
    joinedAt: now,
  });

  const cleanCards = stripUndefinedDeep(params.seedCards ?? {});
  const family: FamilyGroup = {
    id: familyId,
    name: params.name.trim() || 'Shared Family Vault',
    icon: params.icon?.trim() || '👨‍👩‍👧‍👦',
    createdAt: now,
    updatedAt: now,
    cards: cleanCards,
    isFamilyVault: true,
    inviteCode,
    ownerUid: ctx.uid,
    memberUids: [ctx.uid],
    members: {
      [ctx.uid]: ownerMember,
    },
  };

  const famRes = await fsRequest(
    ctx,
    `${getBaseUrl(ctx.projectId)}/families/${encodeURIComponent(familyId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        fields: toFirestoreFields(stripUndefinedDeep(family) as unknown as Record<string, unknown>),
      }),
    }
  );
  if (!famRes.ok) {
    const errText = await famRes.text().catch(() => '');
    throw new Error(`Firestore create family failed (${famRes.status}): ${errText.slice(0, 140)}`);
  }

  const inviteRes = await fsRequest(
    ctx,
    `${getBaseUrl(ctx.projectId)}/family_invites/${encodeURIComponent(inviteCode)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        fields: toFirestoreFields({
          familyId,
          ownerUid: ctx.uid,
          createdAt: now,
        }),
      }),
    }
  );
  if (!inviteRes.ok) {
    const errText = await inviteRes.text().catch(() => '');
    throw new Error(`Firestore create family invite failed (${inviteRes.status}): ${errText.slice(0, 140)}`);
  }

  return family;
}

export async function joinFamilyByCodeRest(
  ctx: FirestoreRestCtx,
  userMeta: { displayName?: string; email?: string },
  rawCode: string
): Promise<FamilyGroup> {
  const code = normalizeInviteCode(rawCode);
  if (code.length < 4) {
    throw new Error('Please provide a valid family invite code.');
  }

  const invite = await getDocumentOrNull<{ familyId?: string }>(
    ctx,
    `family_invites/${encodeURIComponent(code)}`
  );
  if (!invite?.familyId) {
    throw new Error(`Invite code "${code}" was not found or has expired.`);
  }

  const now = Date.now();
  const memberInfo: FamilyMemberInfo = stripUndefinedDeep({
    uid: ctx.uid,
    displayName: userMeta.displayName || userMeta.email || 'Family Member',
    ...(userMeta.email ? { email: userMeta.email } : {}),
    role: 'member',
    joinedAt: now,
  });

  const commitRes = await fsRequest(ctx, `${getBaseUrl(ctx.projectId)}:commit`, {
    method: 'POST',
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: getDocResourceName(ctx.projectId, `families/${invite.familyId}`),
            fields: toFirestoreFields({
              joinCode: code,
              updatedAt: now,
              members: {
                [ctx.uid]: memberInfo,
              },
            }),
          },
          updateMask: {
            fieldPaths: [
              'joinCode',
              'updatedAt',
              `members.${escapeFirestoreFieldPath(ctx.uid)}`,
            ],
          },
          updateTransforms: [
            {
              fieldPath: 'memberUids',
              appendMissingElements: {
                values: [{ stringValue: ctx.uid }],
              },
            },
          ],
        },
      ],
    }),
  });

  if (!commitRes.ok) {
    const errText = await commitRes.text().catch(() => '');
    throw new Error(`Firestore join family failed (${commitRes.status}): ${errText.slice(0, 140)}`);
  }

  const joined = await getFamily(ctx, invite.familyId);
  if (!joined) {
    throw new Error('Family Vault no longer exists.');
  }
  return joined;
}

interface FallbackDeckVaultDoc {
  id: string;
  name?: string;
  isDeckStorage?: boolean;
  decks?: Record<string, Deck>;
  updatedAt?: number;
}

function normalizeDeck(d: Deck): Deck {
  return {
    ...d,
    cards: d.cards ?? {},
    createdAt: typeof d.createdAt === 'number' ? d.createdAt : Date.now(),
    updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : Date.now(),
  };
}

export async function listDecks(ctx: FirestoreRestCtx): Promise<Deck[]> {
  try {
    const decks = await listCollectionDocs<Deck>(ctx, `users/${ctx.uid}/decks`);
    const valid = decks.filter((d) => d && d.id).map(normalizeDeck);
    if (valid.length > 0) {
      return valid.sort((a, b) => b.updatedAt - a.updatedAt);
    }
  } catch {
    // Fall back to lorcana_decks_vault below
  }

  const fallback = await getDocumentOrNull<FallbackDeckVaultDoc>(
    ctx,
    `users/${ctx.uid}/binders/lorcana_decks_vault`
  ).catch(() => null);
  if (fallback?.decks && typeof fallback.decks === 'object') {
    return Object.values(fallback.decks)
      .filter((d) => d && d.id)
      .map(normalizeDeck)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }
  return [];
}

export async function getDeck(ctx: FirestoreRestCtx, deckId: string): Promise<Deck | null> {
  try {
    const deck = await getDocumentOrNull<Deck>(
      ctx,
      `users/${ctx.uid}/decks/${encodeURIComponent(deckId)}`
    );
    if (deck) return normalizeDeck(deck);
  } catch {
    // Fall back to lorcana_decks_vault below
  }

  const fallback = await getDocumentOrNull<FallbackDeckVaultDoc>(
    ctx,
    `users/${ctx.uid}/binders/lorcana_decks_vault`
  ).catch(() => null);
  const found = fallback?.decks?.[deckId];
  return found ? normalizeDeck(found) : null;
}

export async function saveDeckDelta(
  ctx: FirestoreRestCtx,
  prevDeck: Deck | null,
  nextDeck: Deck
): Promise<boolean> {
  const cleanNext = stripUndefinedDeep(nextDeck);
  if (prevDeck) {
    const prevHash = computeCanonicalHash(stripUndefinedDeep(prevDeck));
    const nextHash = computeCanonicalHash(cleanNext);
    if (prevHash === nextHash) return false;
  }

  const res = await fsRequest(
    ctx,
    `${getBaseUrl(ctx.projectId)}/users/${ctx.uid}/decks/${encodeURIComponent(cleanNext.id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        fields: toFirestoreFields(cleanNext as unknown as Record<string, unknown>),
      }),
    }
  );
  if (res.ok) return true;

  if (res.status === 403) {
    const existingDecks = await listDecks(ctx).catch(() => []);
    const allDecks: Record<string, Deck> = {};
    for (const d of existingDecks) allDecks[d.id] = stripUndefinedDeep(d);
    allDecks[cleanNext.id] = cleanNext;

    const fbRes = await fsRequest(
      ctx,
      `${getBaseUrl(ctx.projectId)}/users/${ctx.uid}/binders/lorcana_decks_vault`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          fields: toFirestoreFields({
            id: 'lorcana_decks_vault',
            name: 'lorcana_decks_vault',
            isDeckStorage: true,
            decks: allDecks,
            updatedAt: Date.now(),
          }),
        }),
      }
    );
    if (!fbRes.ok) {
      const fbErr = await fbRes.text().catch(() => '');
      throw new Error(`Firestore save deck fallback failed (${fbRes.status}): ${fbErr.slice(0, 140)}`);
    }
    return true;
  }

  const errText = await res.text().catch(() => '');
  throw new Error(`Firestore save deck failed (${res.status}): ${errText.slice(0, 140)}`);
}

export async function deleteDeck(ctx: FirestoreRestCtx, deckId: string): Promise<void> {
  const res = await fsRequest(
    ctx,
    `${getBaseUrl(ctx.projectId)}/users/${ctx.uid}/decks/${encodeURIComponent(deckId)}`,
    { method: 'DELETE' }
  );
  if (res.ok || res.status === 404) return;

  if (res.status === 403) {
    const fallback = await getDocumentOrNull<FallbackDeckVaultDoc>(
      ctx,
      `users/${ctx.uid}/binders/lorcana_decks_vault`
    ).catch(() => null);
    if (fallback?.decks && fallback.decks[deckId]) {
      const nextDecks = { ...fallback.decks };
      delete nextDecks[deckId];
      await fsRequest(
        ctx,
        `${getBaseUrl(ctx.projectId)}/users/${ctx.uid}/binders/lorcana_decks_vault`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            fields: toFirestoreFields({
              id: 'lorcana_decks_vault',
              name: 'lorcana_decks_vault',
              isDeckStorage: true,
              decks: nextDecks,
              updatedAt: Date.now(),
            }),
          }),
        }
      );
      return;
    }
  }

  const errText = await res.text().catch(() => '');
  throw new Error(`Firestore delete deck failed (${res.status}): ${errText.slice(0, 140)}`);
}
