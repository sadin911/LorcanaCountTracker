import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../utils/firebase';
import { stripUndefinedDeep } from '../utils/deltaHash';
import type { CollectionCardEntry } from '../types/collection';
import { totalCopies } from '../types/collection';

export interface SharedCollectionPayload {
  version: 1;
  binderName: string;
  binderIcon?: string;
  ownerName?: string;
  ownerUid?: string;
  createdAt: number;
  cards: Record<string, CollectionCardEntry>;
}

/**
 * Compact UTF-8 safe URL-base64 encoder for offline `?shareData=` links.
 * Keeps only owned or wishlisted entries to minimize URL length.
 */
export function encodeShareSnapshot(payload: SharedCollectionPayload): string {
  const compactEntries: Record<string, { v: CollectionCardEntry['variants']; w?: 1 }> = {};
  for (const [cardId, entry] of Object.entries(payload.cards || {})) {
    const owned = totalCopies(entry?.variants) > 0;
    if (!owned && !entry?.isWishlist) continue;
    compactEntries[cardId] = {
      v: entry.variants || {},
      ...(entry.isWishlist ? { w: 1 } : {}),
    };
  }

  const compact = {
    ver: 1,
    n: payload.binderName,
    i: payload.binderIcon || '📘',
    o: payload.ownerName || 'Guest Illumineer',
    t: payload.createdAt,
    c: compactEntries,
  };

  const json = JSON.stringify(compact);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Decodes an offline `?shareData=` snapshot created by `encodeShareSnapshot`.
 */
export function decodeShareSnapshot(token: string): SharedCollectionPayload {
  const normalized = token.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const json = new TextDecoder().decode(bytes);
  const raw = JSON.parse(json) as Record<string, unknown>;

  // Support both compact format (`c`) and full format (`cards`).
  if (raw.c && typeof raw.c === 'object' && !Array.isArray(raw.c)) {
    const cards: Record<string, CollectionCardEntry> = {};
    const ts = typeof raw.t === 'number' ? raw.t : Date.now();
    for (const [cardId, val] of Object.entries(raw.c as Record<string, { v?: CollectionCardEntry['variants']; w?: number }>)) {
      cards[cardId] = {
        cardId,
        variants: val?.v || {},
        ...(val?.w ? { isWishlist: true } : {}),
        updatedAt: ts,
      };
    }
    return {
      version: 1,
      binderName: typeof raw.n === 'string' ? raw.n : 'Shared Binder',
      binderIcon: typeof raw.i === 'string' ? raw.i : '📘',
      ownerName: typeof raw.o === 'string' ? raw.o : 'Guest Illumineer',
      createdAt: ts,
      cards,
    };
  }

  return {
    version: 1,
    binderName: typeof raw.binderName === 'string' ? raw.binderName : 'Shared Binder',
    binderIcon: typeof raw.binderIcon === 'string' ? raw.binderIcon : '📘',
    ownerName: typeof raw.ownerName === 'string' ? raw.ownerName : 'Guest Illumineer',
    ownerUid: typeof raw.ownerUid === 'string' ? raw.ownerUid : undefined,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
    cards: (raw.cards as Record<string, CollectionCardEntry>) || {},
  };
}

export async function publishSharedCollection(
  shareId: string,
  payload: SharedCollectionPayload
): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase is not configured');
  }
  const clean = stripUndefinedDeep(payload);
  await setDoc(doc(db, 'shared_collections', shareId), clean);
}

export async function fetchSharedCollection(
  shareId: string
): Promise<SharedCollectionPayload | null> {
  if (!isFirebaseConfigured || !db) return null;
  const snap = await getDoc(doc(db, 'shared_collections', shareId));
  if (!snap.exists()) return null;
  return snap.data() as SharedCollectionPayload;
}
