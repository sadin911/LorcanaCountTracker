import { describe, it, expect, vi } from 'vitest';

vi.mock('../utils/firebase', () => ({
  db: null,
  auth: null,
  app: null,
  isFirebaseConfigured: false,
}));

import {
  decodeShareSnapshot,
  encodeShareSnapshot,
  type SharedCollectionPayload,
} from './shareService';

describe('shareService snapshot encoding', () => {
  it('round-trips owned and wishlisted entries with unicode binder names', () => {
    const now = Date.now();
    const payload: SharedCollectionPayload = {
      version: 1,
      binderName: 'Elsa & Friends ✨',
      binderIcon: '❄️',
      ownerName: 'Illumineer',
      createdAt: now,
      cards: {
        '1-1': { cardId: '1-1', variants: { normal: 2, foil: 1 }, updatedAt: now },
        '1-2': { cardId: '1-2', variants: {}, isWishlist: true, updatedAt: now },
        '1-3': { cardId: '1-3', variants: {}, updatedAt: now }, // should be omitted
      },
    };

    const token = encodeShareSnapshot(payload);
    expect(token.length).toBeGreaterThan(10);
    expect(token).not.toMatch(/[+/=]/); // URL-safe base64

    const decoded = decodeShareSnapshot(token);
    expect(decoded.binderName).toBe('Elsa & Friends ✨');
    expect(decoded.binderIcon).toBe('❄️');
    expect(decoded.ownerName).toBe('Illumineer');
    expect(decoded.cards['1-1']?.variants).toEqual({ normal: 2, foil: 1 });
    expect(decoded.cards['1-2']?.isWishlist).toBe(true);
    expect(decoded.cards['1-3']).toBeUndefined();
  });
});
