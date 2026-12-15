import { ALL_CARDS, ALL_SETS, ALL_STORIES, SET_ORDER } from '../src/data/catalogue.ts';
import marketPricesFile from '../src/data/market_prices.json';
import {
  CARD_TYPES,
  INKS,
  RARITIES,
  cardDisplayName,
  rarityLabel,
  type CardType,
  type FinishKey,
  type Ink,
  type LorcanaCard,
  type Rarity,
} from '../src/types/card.ts';
import {
  totalCopies,
  type CardCondition,
  type CollectionCardEntry,
  type CollectionProfile,
  type FamilyGroup,
  type FinishCount,
} from '../src/types/collection.ts';
import type { Deck, DeckCardEntry } from '../src/types/deck.ts';
import type { MarketPrice } from '../src/types/pricing.ts';
import { relatedBySameName, relatedByStory } from '../src/utils/cardRelations.ts';
import { parseCollectionText } from '../src/utils/collectionTextParser.ts';
import {
  calculateDeckStats,
  calculateMissingCards,
  formatLorcanaDeckText,
  generateShoppingListText,
  parseLorcanaDeckText,
} from '../src/utils/deckCalculator.ts';
import {
  createCardMatcher,
  matchesSetCode,
  normalizeCollectorNum,
} from '../src/utils/searchHelpers.ts';
import { computeCanonicalHash } from '../src/utils/deltaHash.ts';
import {
  type FirestoreRestCtx,
  createFamilyRest,
  deleteBinder,
  deleteDeck,
  getBinder,
  getDeck,
  getFamily,
  joinFamilyByCodeRest,
  listBinders,
  listDecks,
  listFamilies,
  patchFamilyCardsDelta,
  saveBinderDelta,
  saveDeckDelta,
} from './firestoreRest.ts';

const R2_CDN_BASE = 'https://pub-106d2a10ead74810a7ea0e381ff1f0e1.r2.dev';

const MARKET_PRICES = (
  (marketPricesFile as { prices?: Record<string, MarketPrice> })?.prices ?? {}
) as Record<string, MarketPrice>;

const CARD_BY_ID = new Map<string, LorcanaCard>();
const CARD_BY_SET_AND_NUM = new Map<string, LorcanaCard>();
const CARD_BY_FULL_NAME = new Map<string, LorcanaCard[]>();
const CARD_BY_SIMPLE_NAME = new Map<string, LorcanaCard[]>();

for (const card of ALL_CARDS) {
  CARD_BY_ID.set(card.id.toLowerCase(), card);
  CARD_BY_SET_AND_NUM.set(
    `${card.setCode.toLowerCase()}:${normalizeCollectorNum(card.collectorNumber)}`,
    card
  );
  const full = cardDisplayName(card).toLowerCase().replace(/–/g, '-').replace(/\s+/g, ' ').trim();
  const fullBucket = CARD_BY_FULL_NAME.get(full) ?? [];
  fullBucket.push(card);
  CARD_BY_FULL_NAME.set(full, fullBucket);

  const simple = card.name.toLowerCase().trim();
  const simpleBucket = CARD_BY_SIMPLE_NAME.get(simple) ?? [];
  simpleBucket.push(card);
  CARD_BY_SIMPLE_NAME.set(simple, simpleBucket);
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpToolContext {
  fsCtx: FirestoreRestCtx;
  userMeta?: { displayName?: string; email?: string };
  defaultTargetId?: string;
}

function makeDefaultBinder(now = Date.now()): CollectionProfile {
  return {
    id: 'default-main-binder',
    name: 'My Main Binder',
    icon: '📘',
    cards: {},
    createdAt: now,
    updatedAt: now,
  };
}

function getCardImageUrl(card: LorcanaCard, large = false): string {
  const dir = large ? 'card-images-lg' : 'card-images';
  return `${R2_CDN_BASE}/${dir}/${card.setCode}/${card.collectorNumber}.webp`;
}

function getCardMarketPrice(cardId: string): MarketPrice | undefined {
  return MARKET_PRICES[cardId];
}

function serializeCardSummary(card: LorcanaCard) {
  const mp = getCardMarketPrice(card.id);
  return {
    id: card.id,
    name: card.name,
    version: card.version,
    fullName: cardDisplayName(card),
    setCode: card.setCode,
    setName: card.setName,
    collectorNumber: card.collectorNumber,
    story: card.story,
    rarity: rarityLabel(card.rarity),
    inks: card.inks,
    inkwell: card.inkwell,
    cost: card.cost,
    types: card.types,
    classifications: card.classifications,
    strength: card.strength,
    willpower: card.willpower,
    lore: card.lore,
    moveCost: card.moveCost,
    keywords: card.keywords,
    finishes: card.finishes,
    text: card.text,
    imageUrl: getCardImageUrl(card, false),
    marketPriceUsd: mp
      ? {
          regular: mp.regular,
          foil: mp.foil,
          psa10: mp.psa10 ?? null,
          lastSold: mp.lastSold ?? null,
          lastSoldDate: mp.lastSoldDate ?? null,
        }
      : null,
  };
}

type ResolvedTarget =
  | { kind: 'binder'; target: CollectionProfile; existsInCloud: boolean }
  | { kind: 'family'; target: FamilyGroup; existsInCloud: true };

async function resolveCollectionTarget(
  toolCtx: McpToolContext,
  requestedTargetId?: string
): Promise<ResolvedTarget> {
  const targetId = (requestedTargetId || toolCtx.defaultTargetId || '').trim();

  if (targetId) {
    if (targetId.startsWith('fam-')) {
      const fam = await getFamily(toolCtx.fsCtx, targetId);
      if (!fam) throw new Error(`Family Vault "${targetId}" was not found.`);
      return { kind: 'family', target: fam, existsInCloud: true };
    }
    const binder = await getBinder(toolCtx.fsCtx, targetId);
    if (binder) {
      return { kind: 'binder', target: binder, existsInCloud: true };
    }
    const famFallback = await getFamily(toolCtx.fsCtx, targetId).catch(() => null);
    if (famFallback) {
      return { kind: 'family', target: famFallback, existsInCloud: true };
    }
    throw new Error(`Binder or Family Vault "${targetId}" was not found.`);
  }

  const binders = await listBinders(toolCtx.fsCtx);
  if (binders.length > 0) {
    return { kind: 'binder', target: binders[0], existsInCloud: true };
  }
  return { kind: 'binder', target: makeDefaultBinder(), existsInCloud: false };
}

function resolveLorcanaCard(input: {
  cardId?: string;
  setCode?: string;
  collectorNumber?: string;
  name?: string;
}): LorcanaCard {
  if (input.cardId) {
    const clean = input.cardId.trim().toLowerCase();
    const direct = CARD_BY_ID.get(clean);
    if (direct) return direct;

    // Handle optional "-normal" or "-foil" suffix
    if (clean.endsWith('-normal') || clean.endsWith('-foil')) {
      const base = clean.replace(/-(normal|foil)$/, '');
      const byBase = CARD_BY_ID.get(base);
      if (byBase) return byBase;
    }
  }

  if (input.setCode && input.collectorNumber) {
    const rawSet = input.setCode.trim();
    const normNum = normalizeCollectorNum(input.collectorNumber);
    const direct = CARD_BY_SET_AND_NUM.get(`${rawSet.toLowerCase()}:${normNum}`);
    if (direct) return direct;

    const matchedSet = ALL_SETS.find((s) =>
      matchesSetCode(
        {
          id: '',
          name: '',
          version: null,
          setCode: s.code,
          setName: s.name,
          story: '',
          collectorNumber: '',
          sortNum: 0,
          sortSuffix: '',
          rarity: 'Common',
          inks: [],
          inkwell: true,
          cost: null,
          types: [],
          classifications: [],
          strength: null,
          willpower: null,
          lore: null,
          moveCost: null,
          text: '',
          keywords: [],
          illustrators: [],
          layout: 'normal',
          finishes: ['normal'],
        },
        rawSet
      )
    );
    if (matchedSet) {
      const byNormSet = CARD_BY_SET_AND_NUM.get(
        `${matchedSet.code.toLowerCase()}:${normNum}`
      );
      if (byNormSet) return byNormSet;
    }
  }

  if (input.name) {
    const cleanName = input.name.toLowerCase().replace(/–/g, '-').replace(/\s+/g, ' ').trim();
    const fullMatches = CARD_BY_FULL_NAME.get(cleanName);
    if (fullMatches && fullMatches.length > 0) return fullMatches[0];
    const simpleMatches = CARD_BY_SIMPLE_NAME.get(cleanName);
    if (simpleMatches && simpleMatches.length > 0) return simpleMatches[0];
  }

  throw new Error(
    `Card not found (${input.cardId || input.name || `${input.setCode ?? ''}-${input.collectorNumber ?? ''}`})`
  );
}

function resolveFinishForCard(card: LorcanaCard, rawFinish?: string): FinishKey {
  if (rawFinish) {
    const lower = rawFinish.trim().toLowerCase();
    if (lower !== 'normal' && lower !== 'foil') {
      throw new Error(`Invalid finish "${rawFinish}". Expected "normal" or "foil".`);
    }
    if (!card.finishes.includes(lower)) {
      throw new Error(
        `Card ${card.id} (${cardDisplayName(card)}) does not exist in "${lower}" finish (available: ${card.finishes.join(', ')}).`
      );
    }
    return lower;
  }
  return card.finishes[0] ?? 'normal';
}

function pruneVariants(variants: FinishCount): FinishCount {
  const out: FinishCount = {};
  for (const [k, v] of Object.entries(variants)) {
    const n = Number(v) || 0;
    if (n > 0) out[k as FinishKey] = n;
  }
  return out;
}

function putCardEntry(
  cards: Record<string, CollectionCardEntry>,
  cardId: string,
  entry: CollectionCardEntry,
  now: number
): Record<string, CollectionCardEntry> {
  const next = { ...cards };
  const isEmpty = totalCopies(entry.variants) === 0 && !entry.isWishlist && !entry.note;
  if (isEmpty) {
    delete next[cardId];
    return next;
  }

  const prev = cards[cardId];
  const sameContent =
    prev &&
    computeCanonicalHash({
      variants: prev.variants ?? {},
      isWishlist: Boolean(prev.isWishlist),
      condition: prev.condition ?? null,
      note: prev.note ?? null,
    }) ===
      computeCanonicalHash({
        variants: entry.variants ?? {},
        isWishlist: Boolean(entry.isWishlist),
        condition: entry.condition ?? null,
        note: entry.note ?? null,
      });

  next[cardId] = {
    ...entry,
    cardId,
    updatedAt: sameContent ? prev.updatedAt : now,
  };
  return next;
}

function cloneCardsMap(
  cards: Record<string, CollectionCardEntry>
): Record<string, CollectionCardEntry> {
  const out: Record<string, CollectionCardEntry> = {};
  for (const [k, v] of Object.entries(cards)) {
    out[k] = { ...v, variants: { ...v.variants } };
  }
  return out;
}

function countForFinish(entry: CollectionCardEntry | undefined, finish: 'all' | FinishKey): number {
  if (!entry) return 0;
  if (finish === 'all') return totalCopies(entry.variants);
  return Number(entry.variants?.[finish]) || 0;
}

function computeProgressStats(
  scopedCards: LorcanaCard[],
  ownedCards: Record<string, CollectionCardEntry>,
  finishFilter: 'all' | FinishKey = 'all'
) {
  let uniqueOwned = 0;
  let totalOwnedCopies = 0;
  let normalCopies = 0;
  let foilCopies = 0;
  let playsetCopies = 0;
  let wishlistCount = 0;
  let duplicatesCount = 0;
  let estimatedValueUsd = 0;

  for (const card of scopedCards) {
    const entry = ownedCards[card.id];
    if (entry?.isWishlist) wishlistCount++;
    const n = Number(entry?.variants?.normal) || 0;
    const f = Number(entry?.variants?.foil) || 0;
    const count = countForFinish(entry, finishFilter);

    if (count > 0) {
      uniqueOwned++;
      totalOwnedCopies += count;
      playsetCopies += Math.min(4, count);
      if (count > 1) duplicatesCount += count - 1;
    }
    if (finishFilter === 'all' || finishFilter === 'normal') normalCopies += n;
    if (finishFilter === 'all' || finishFilter === 'foil') foilCopies += f;

    const mp = getCardMarketPrice(card.id);
    if (mp) {
      if (finishFilter === 'all' || finishFilter === 'normal') {
        estimatedValueUsd += n * (mp.regular ?? 0);
      }
      if (finishFilter === 'all' || finishFilter === 'foil') {
        estimatedValueUsd += f * (mp.foil ?? mp.regular ?? 0);
      }
    }
  }

  const totalInScope = scopedCards.length;
  const completionPercent =
    totalInScope > 0 ? Number(((uniqueOwned / totalInScope) * 100).toFixed(1)) : 0;
  const playsetPercent =
    totalInScope > 0 ? Number(((playsetCopies / (totalInScope * 4)) * 100).toFixed(1)) : 0;

  return {
    uniqueOwned,
    totalInCatalogue: totalInScope,
    completionPercent,
    playsetPercent,
    totalCopies: totalOwnedCopies,
    normalCopies,
    foilCopies,
    wishlistCount,
    duplicatesCount,
    estimatedValueUsd: Number(estimatedValueUsd.toFixed(2)),
  };
}

function computePerSetProgress(
  ownedCards: Record<string, CollectionCardEntry>,
  finishFilter: 'all' | FinishKey = 'all'
) {
  const bySet = new Map<string, LorcanaCard[]>();
  for (const card of ALL_CARDS) {
    const bucket = bySet.get(card.setCode) ?? [];
    bucket.push(card);
    bySet.set(card.setCode, bucket);
  }

  return ALL_SETS.map((s) => {
    const cardsInSet = (bySet.get(s.code) ?? []).filter((c) =>
      finishFilter === 'all' ? true : c.finishes.includes(finishFilter)
    );
    const stats = computeProgressStats(cardsInSet, ownedCards, finishFilter);
    return {
      setCode: s.code,
      setName: s.name,
      releasedAt: s.releasedAt,
      ...stats,
    };
  });
}

function computeDeckMarketValueUsd(deck: Deck): number {
  let total = 0;
  for (const [cardId, entry] of Object.entries(deck.cards)) {
    const count = entry?.count || 0;
    if (count <= 0) continue;
    const mp = getCardMarketPrice(cardId);
    total += (mp?.regular ?? mp?.foil ?? 0) * count;
  }
  return Number(total.toFixed(2));
}

function secureShuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const j = buf[0] % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

async function persistTargetCardsDelta(
  toolCtx: McpToolContext,
  resolved: ResolvedTarget,
  prevCards: Record<string, CollectionCardEntry>,
  nextCards: Record<string, CollectionCardEntry>,
  touchedCardIds: string[],
  now: number
): Promise<boolean> {
  if (resolved.kind === 'family') {
    return patchFamilyCardsDelta(
      toolCtx.fsCtx,
      resolved.target.id,
      prevCards,
      nextCards,
      touchedCardIds,
      now
    );
  }
  const nextBinder: CollectionProfile = {
    ...resolved.target,
    cards: nextCards,
    updatedAt: now,
  };
  return saveBinderDelta(
    toolCtx.fsCtx,
    resolved.existsInCloud ? resolved.target : null,
    nextBinder
  );
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'lorcana_list_sets',
    description:
      'List all Disney Lorcana TCG sets (code, name, release date, card count) and top Disney stories.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'lorcana_search_cards',
    description:
      'Search Disney Lorcana cards by query (name, version, set-number like 1-42 or s13 1), setCode, story, ink, cardType, rarity, cost, inkwell, classification, or keyword, with market USD prices.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query (e.g. Elsa, 1-42, s13 1, Evasive)' },
        setCode: { type: 'string', description: 'Set code (e.g. 1, 13, P1)' },
        story: { type: 'string', description: 'Disney story name (e.g. Frozen)' },
        ink: { type: 'string', enum: INKS },
        cardType: { type: 'string', enum: CARD_TYPES },
        rarity: { type: 'string', enum: RARITIES },
        cost: { type: 'number', description: 'Exact ink cost (0-12)' },
        inkwell: { type: 'boolean', description: 'Filter by inkable (true) or uninkable (false)' },
        classification: { type: 'string', description: 'Card classification (e.g. Floodborn, Princess)' },
        keyword: { type: 'string', description: 'Keyword ability (e.g. Singer, Evasive, Shift)' },
        sortBy: {
          type: 'string',
          enum: ['number', 'name', 'cost', 'lore', 'strength', 'price'],
        },
        sortOrder: { type: 'string', enum: ['asc', 'desc'] },
        limit: { type: 'number', description: 'Max results to return (default 25, max 100)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'lorcana_get_card',
    description:
      'Get complete details for a single Disney Lorcana card (stats, text, R2 image URLs, USD market prices & recent sales, same-character cards, and same-story cards).',
    inputSchema: {
      type: 'object',
      properties: {
        cardId: { type: 'string', description: 'Card ID such as "1-42" or "13-1"' },
        setCode: { type: 'string', description: 'Set code (paired with collectorNumber)' },
        collectorNumber: { type: 'string', description: 'Collector number (e.g. "42", "4a")' },
        name: { type: 'string', description: 'Full or base card name (e.g. "Elsa - Spirit of Winter")' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'collection_list_targets',
    description:
      'List all personal binders and Family Mode Shared Vaults for the signed-in user with completion %, 4x playset %, copy counts, and USD valuation.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'collection_get_progress',
    description:
      'Get overall and per-set collection completion progress (unique %, 4x playset %, normal/foil counts, and USD market valuation) for a binder or Family Vault.',
    inputSchema: {
      type: 'object',
      properties: {
        targetId: {
          type: 'string',
          description: 'Binder ID or Family Vault ID (fam-...). Leave empty for default target.',
        },
        finish: { type: 'string', enum: ['all', 'normal', 'foil'] },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'collection_get_cards',
    description:
      'List cards in a personal binder or Family Vault filtered by ownership status (owned, missing, duplicates, wishlist, all), setCode, story, ink, rarity, finish, or search.',
    inputSchema: {
      type: 'object',
      properties: {
        targetId: { type: 'string' },
        status: {
          type: 'string',
          enum: ['all', 'owned', 'missing', 'duplicates', 'wishlist'],
          description: 'Default: owned',
        },
        setCode: { type: 'string' },
        story: { type: 'string' },
        ink: { type: 'string', enum: INKS },
        rarity: { type: 'string', enum: RARITIES },
        finish: { type: 'string', enum: ['all', 'normal', 'foil'] },
        search: { type: 'string' },
        limit: { type: 'number', description: 'Default 50, max 200' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'collection_add_cards',
    description:
      'Add card copies to a personal binder or Family Vault via delta-only Firestore sync. Supports structured items and/or shorthandText (e.g. "Set13\\n1,3\\n20,5").',
    inputSchema: {
      type: 'object',
      properties: {
        targetId: { type: 'string', description: 'Binder ID or Family Vault ID (fam-...)' },
        defaultFinish: { type: 'string', enum: ['normal', 'foil'] },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              cardId: { type: 'string' },
              setCode: { type: 'string' },
              collectorNumber: { type: 'string' },
              name: { type: 'string' },
              finish: { type: 'string', enum: ['normal', 'foil'] },
              quantity: { type: 'number', minimum: 1 },
            },
            additionalProperties: false,
          },
        },
        shorthandText: {
          type: 'string',
          description: 'Set-header text import (e.g. "Set13\\n1,3\\n20,5")',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'collection_remove_cards',
    description:
      'Decrement or remove cards from a personal binder or Family Vault via delta-only Firestore sync.',
    inputSchema: {
      type: 'object',
      properties: {
        targetId: { type: 'string' },
        items: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: {
              cardId: { type: 'string' },
              setCode: { type: 'string' },
              collectorNumber: { type: 'string' },
              name: { type: 'string' },
              finish: { type: 'string', enum: ['normal', 'foil'] },
              quantity: { type: 'number', minimum: 1 },
              removeAll: { type: 'boolean' },
            },
            additionalProperties: false,
          },
        },
      },
      required: ['items'],
      additionalProperties: false,
    },
  },
  {
    name: 'collection_set_card',
    description:
      'Set exact normal/foil counts, wishlist flag, card condition (NM/LP/MP/HP), or note for a card in a binder or Family Vault.',
    inputSchema: {
      type: 'object',
      properties: {
        targetId: { type: 'string' },
        cardId: { type: 'string' },
        setCode: { type: 'string' },
        collectorNumber: { type: 'string' },
        name: { type: 'string' },
        finish: { type: 'string', enum: ['normal', 'foil'] },
        count: { type: 'number', minimum: 0 },
        normalCount: { type: 'number', minimum: 0 },
        foilCount: { type: 'number', minimum: 0 },
        isWishlist: { type: 'boolean' },
        condition: { type: 'string', enum: ['NM', 'LP', 'MP', 'HP'] },
        note: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'collection_manage_binder',
    description: 'Create, rename, or delete a personal binder (refuses deleting the last binder).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['create', 'rename', 'delete'] },
        binderId: { type: 'string' },
        name: { type: 'string' },
        icon: { type: 'string' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'family_create_vault',
    description:
      'Create a new Family Mode Shared Vault in Firestore and optionally seed it from an existing binder or vault, returning its invite code.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        icon: { type: 'string' },
        seedFromTargetId: {
          type: 'string',
          description: 'Optional binder or family vault ID to copy cards from',
        },
      },
      required: ['name'],
      additionalProperties: false,
    },
  },
  {
    name: 'family_join_vault',
    description: 'Join an existing Family Mode Shared Vault using its 6-character invite code.',
    inputSchema: {
      type: 'object',
      properties: {
        inviteCode: { type: 'string' },
      },
      required: ['inviteCode'],
      additionalProperties: false,
    },
  },
  {
    name: 'deck_list',
    description:
      'List all user Lorcana decks with 60-card / max 2-Ink / max 4-copy legality status, USD value, and missing card counts against a binder or Family Vault.',
    inputSchema: {
      type: 'object',
      properties: {
        targetId: { type: 'string', description: 'Binder or Family Vault ID for missing checks' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'deck_get',
    description:
      'Inspect a Lorcana deck in detail: card list, 60-card legality stats, Inkwell %, Lore total, Cost curve, Dreamborn text export, USD valuation, and missing cards report.',
    inputSchema: {
      type: 'object',
      properties: {
        deckId: { type: 'string' },
        targetId: { type: 'string' },
      },
      required: ['deckId'],
      additionalProperties: false,
    },
  },
  {
    name: 'deck_save',
    description:
      'Create or update a Disney Lorcana deck. Supports Dreamborn/plain text import (deckText), full cards array replacement, and/or incremental add/remove/set operations, returning legality validation.',
    inputSchema: {
      type: 'object',
      properties: {
        deckId: { type: 'string', description: 'Omit to create a new deck' },
        name: { type: 'string' },
        description: { type: 'string' },
        coverCardId: { type: 'string' },
        deckText: { type: 'string', description: 'Dreamborn or plain-text decklist' },
        cards: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              cardId: { type: 'string' },
              name: { type: 'string' },
              count: { type: 'number', minimum: 1 },
            },
            required: ['count'],
            additionalProperties: false,
          },
        },
        operations: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              action: { type: 'string', enum: ['add', 'remove', 'set'] },
              cardId: { type: 'string' },
              name: { type: 'string' },
              count: { type: 'number', minimum: 0 },
            },
            required: ['action'],
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'deck_delete',
    description: 'Delete a user deck by deckId.',
    inputSchema: {
      type: 'object',
      properties: {
        deckId: { type: 'string' },
      },
      required: ['deckId'],
      additionalProperties: false,
    },
  },
  {
    name: 'deck_missing_cards',
    description:
      'Compare a saved deck (deckId) or unsaved decklist (deckText) against a personal binder or Family Vault to get missing cards, completion %, USD missing cost, and shopping list text.',
    inputSchema: {
      type: 'object',
      properties: {
        deckId: { type: 'string' },
        deckText: { type: 'string' },
        targetId: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'deck_simulate_hand',
    description:
      'Draw a random 7-card Disney Lorcana opening hand from deckId or deckText and optionally perform Alter Hand (mulligan) on selected card slots (0..6).',
    inputSchema: {
      type: 'object',
      properties: {
        deckId: { type: 'string' },
        deckText: { type: 'string' },
        mulliganIndices: {
          type: 'array',
          items: { type: 'number', minimum: 0, maximum: 6 },
          description: 'Indices 0..6 in the 7-card opening hand to alter (mulligan)',
        },
      },
      additionalProperties: false,
    },
  },
];

export async function executeMcpTool(
  toolName: string,
  rawArgs: Record<string, unknown>,
  toolCtx: McpToolContext
): Promise<unknown> {
  switch (toolName) {
    case 'lorcana_list_sets': {
      return {
        totalSets: ALL_SETS.length,
        totalCards: ALL_CARDS.length,
        totalStories: ALL_STORIES.length,
        sets: ALL_SETS.map((s) => ({
          code: s.code,
          name: s.name,
          releasedAt: s.releasedAt,
          cardCount: s.cardCount,
        })),
        topStories: ALL_STORIES.slice(0, 20),
      };
    }

    case 'lorcana_search_cards': {
      const limit = Math.min(100, Math.max(1, Number(rawArgs.limit || 25)));
      const queryStr = typeof rawArgs.query === 'string' ? rawArgs.query : '';
      const setCode = typeof rawArgs.setCode === 'string' ? rawArgs.setCode.trim() : 'ALL';
      const story = typeof rawArgs.story === 'string' ? rawArgs.story.trim() : 'ALL';
      const ink = typeof rawArgs.ink === 'string' ? (rawArgs.ink as Ink) : 'ALL';
      const cardType = typeof rawArgs.cardType === 'string' ? (rawArgs.cardType as CardType) : 'ALL';
      const rarity = typeof rawArgs.rarity === 'string' ? (rawArgs.rarity as Rarity) : 'ALL';
      const cost = typeof rawArgs.cost === 'number' ? rawArgs.cost : null;
      const inkwell = typeof rawArgs.inkwell === 'boolean' ? rawArgs.inkwell : null;
      const classification =
        typeof rawArgs.classification === 'string' ? rawArgs.classification.trim().toLowerCase() : '';
      const keyword = typeof rawArgs.keyword === 'string' ? rawArgs.keyword.trim().toLowerCase() : '';
      const sortBy = typeof rawArgs.sortBy === 'string' ? rawArgs.sortBy : 'number';
      const dir = rawArgs.sortOrder === 'desc' ? -1 : 1;

      const matcher = createCardMatcher(queryStr, setCode);

      const matched = ALL_CARDS.filter((card) => {
        if (setCode !== 'ALL' && !matchesSetCode(card, setCode)) return false;
        if (story !== 'ALL' && card.story.toLowerCase() !== story.toLowerCase()) return false;
        if (ink !== 'ALL' && !card.inks.includes(ink)) return false;
        if (cardType !== 'ALL' && !card.types.includes(cardType)) return false;
        if (rarity !== 'ALL' && card.rarity !== rarity) return false;
        if (cost !== null && card.cost !== cost) return false;
        if (inkwell !== null && card.inkwell !== inkwell) return false;
        if (
          classification &&
          !card.classifications.some((cl) => cl.toLowerCase().includes(classification))
        ) {
          return false;
        }
        if (
          keyword &&
          !card.keywords.some((kw) => kw.toLowerCase().includes(keyword)) &&
          !card.text.toLowerCase().includes(keyword)
        ) {
          return false;
        }
        return matcher(card);
      });

      matched.sort((a, b) => {
        let cmp = 0;
        switch (sortBy) {
          case 'price': {
            const pa = getCardMarketPrice(a.id);
            const pb = getCardMarketPrice(b.id);
            cmp = (pa?.regular ?? pa?.foil ?? 0) - (pb?.regular ?? pb?.foil ?? 0);
            break;
          }
          case 'name':
            cmp = a.name.localeCompare(b.name) || (a.version ?? '').localeCompare(b.version ?? '');
            break;
          case 'cost':
            cmp = (a.cost ?? -1) - (b.cost ?? -1);
            break;
          case 'lore':
            cmp = (a.lore ?? -1) - (b.lore ?? -1);
            break;
          case 'strength':
            cmp = (a.strength ?? -1) - (b.strength ?? -1);
            break;
          default:
            cmp =
              (SET_ORDER.get(a.setCode) ?? 0) - (SET_ORDER.get(b.setCode) ?? 0) ||
              a.sortNum - b.sortNum ||
              a.sortSuffix.localeCompare(b.sortSuffix);
            break;
        }
        return (cmp || a.id.localeCompare(b.id)) * dir;
      });

      return {
        totalMatches: matched.length,
        returnedCount: Math.min(limit, matched.length),
        cards: matched.slice(0, limit).map(serializeCardSummary),
      };
    }

    case 'lorcana_get_card': {
      const card = resolveLorcanaCard({
        cardId: typeof rawArgs.cardId === 'string' ? rawArgs.cardId : undefined,
        setCode: typeof rawArgs.setCode === 'string' ? rawArgs.setCode : undefined,
        collectorNumber:
          typeof rawArgs.collectorNumber === 'string' ? rawArgs.collectorNumber : undefined,
        name: typeof rawArgs.name === 'string' ? rawArgs.name : undefined,
      });
      const mp = getCardMarketPrice(card.id);
      return {
        ...serializeCardSummary(card),
        largeImageUrl: getCardImageUrl(card, true),
        illustrators: card.illustrators,
        layout: card.layout,
        recentSales: mp?.recentSales ?? [],
        sameCharacterCards: relatedBySameName(card)
          .slice(0, 12)
          .map((c) => ({
            id: c.id,
            fullName: cardDisplayName(c),
            setCode: c.setCode,
            rarity: rarityLabel(c.rarity),
            inks: c.inks,
            cost: c.cost,
          })),
        sameStoryCardsCount: relatedByStory(card).length,
      };
    }

    case 'collection_list_targets': {
      const [binders, families] = await Promise.all([
        listBinders(toolCtx.fsCtx),
        listFamilies(toolCtx.fsCtx),
      ]);
      const effectiveBinders = binders.length > 0 ? binders : [makeDefaultBinder()];
      return {
        defaultTargetId: toolCtx.defaultTargetId || effectiveBinders[0].id,
        personalBinders: effectiveBinders.map((b) => ({
          id: b.id,
          name: b.name,
          icon: b.icon ?? '📘',
          isFamilyVault: false,
          ...computeProgressStats(ALL_CARDS, b.cards),
        })),
        familyVaults: families.map((f) => ({
          id: f.id,
          name: f.name,
          icon: f.icon ?? '👨‍👩‍👧‍👦',
          isFamilyVault: true,
          inviteCode: f.inviteCode,
          memberCount: f.memberUids.length,
          members: Object.values(f.members).map((m) => ({
            uid: m.uid,
            displayName: m.displayName,
            role: m.role,
          })),
          ...computeProgressStats(ALL_CARDS, f.cards),
        })),
      };
    }

    case 'collection_get_progress': {
      const finishFilter =
        rawArgs.finish === 'normal' || rawArgs.finish === 'foil' ? rawArgs.finish : 'all';
      const resolved = await resolveCollectionTarget(
        toolCtx,
        typeof rawArgs.targetId === 'string' ? rawArgs.targetId : undefined
      );
      const scopedCards =
        finishFilter === 'all'
          ? ALL_CARDS
          : ALL_CARDS.filter((c) => c.finishes.includes(finishFilter));
      const overall = computeProgressStats(scopedCards, resolved.target.cards, finishFilter);
      const sets = computePerSetProgress(resolved.target.cards, finishFilter);
      return {
        targetId: resolved.target.id,
        targetName: resolved.target.name,
        isFamilyVault: resolved.kind === 'family',
        finishFilter,
        overall,
        sets,
      };
    }

    case 'collection_get_cards': {
      const resolved = await resolveCollectionTarget(
        toolCtx,
        typeof rawArgs.targetId === 'string' ? rawArgs.targetId : undefined
      );
      const limit = Math.min(200, Math.max(1, Number(rawArgs.limit || 50)));
      const status = typeof rawArgs.status === 'string' ? rawArgs.status : 'owned';
      const setCode = typeof rawArgs.setCode === 'string' ? rawArgs.setCode.trim() : 'ALL';
      const story = typeof rawArgs.story === 'string' ? rawArgs.story.trim() : 'ALL';
      const ink = typeof rawArgs.ink === 'string' ? (rawArgs.ink as Ink) : 'ALL';
      const rarity = typeof rawArgs.rarity === 'string' ? (rawArgs.rarity as Rarity) : 'ALL';
      const finish =
        rawArgs.finish === 'normal' || rawArgs.finish === 'foil' ? rawArgs.finish : 'all';
      const search = typeof rawArgs.search === 'string' ? rawArgs.search : '';
      const matcher = createCardMatcher(search, setCode);

      const matched = ALL_CARDS.filter((card) => {
        const entry = resolved.target.cards[card.id];
        const copies = countForFinish(entry, finish);
        if (status === 'owned' && copies === 0) return false;
        if (status === 'missing' && copies > 0) return false;
        if (status === 'duplicates' && copies < 2) return false;
        if (status === 'wishlist' && !entry?.isWishlist) return false;
        if (setCode !== 'ALL' && !matchesSetCode(card, setCode)) return false;
        if (story !== 'ALL' && card.story.toLowerCase() !== story.toLowerCase()) return false;
        if (ink !== 'ALL' && !card.inks.includes(ink)) return false;
        if (rarity !== 'ALL' && card.rarity !== rarity) return false;
        if (finish !== 'all' && !card.finishes.includes(finish)) return false;
        return matcher(card);
      });

      return {
        targetId: resolved.target.id,
        targetName: resolved.target.name,
        isFamilyVault: resolved.kind === 'family',
        totalMatches: matched.length,
        cards: matched.slice(0, limit).map((card) => {
          const entry = resolved.target.cards[card.id];
          return {
            id: card.id,
            fullName: cardDisplayName(card),
            setCode: card.setCode,
            inks: card.inks,
            rarity: rarityLabel(card.rarity),
            totalOwned: totalCopies(entry?.variants),
            variants: entry?.variants ?? {},
            isWishlist: Boolean(entry?.isWishlist),
            condition: entry?.condition,
            note: entry?.note,
          };
        }),
      };
    }

    case 'collection_add_cards': {
      const resolved = await resolveCollectionTarget(
        toolCtx,
        typeof rawArgs.targetId === 'string' ? rawArgs.targetId : undefined
      );
      const defaultFinish: FinishKey | undefined =
        rawArgs.defaultFinish === 'foil' || rawArgs.defaultFinish === 'normal'
          ? rawArgs.defaultFinish
          : undefined;
      const now = Date.now();
      const prevCards = resolved.target.cards;
      let nextCards = cloneCardsMap(prevCards);
      const touchedCardIds = new Set<string>();
      let addedCopies = 0;
      const unmatchedLines: string[] = [];

      if (typeof rawArgs.shorthandText === 'string' && rawArgs.shorthandText.trim()) {
        const parsed = parseCollectionText(rawArgs.shorthandText, ALL_CARDS);
        unmatchedLines.push(...parsed.unmatchedLines);
        for (const item of parsed.cards) {
          const finish = defaultFinish && item.card.finishes.includes(defaultFinish)
            ? defaultFinish
            : item.card.finishes[0] ?? 'normal';
          const prev = nextCards[item.cardId] ?? {
            cardId: item.cardId,
            variants: {},
            updatedAt: now,
          };
          const variants = pruneVariants({
            ...prev.variants,
            [finish]: (prev.variants[finish] ?? 0) + item.quantity,
          });
          nextCards = putCardEntry(nextCards, item.cardId, { ...prev, variants }, now);
          touchedCardIds.add(item.cardId);
          addedCopies += item.quantity;
        }
      }

      if (Array.isArray(rawArgs.items)) {
        for (const rawItem of rawArgs.items as Array<Record<string, unknown>>) {
          const card = resolveLorcanaCard({
            cardId: typeof rawItem.cardId === 'string' ? rawItem.cardId : undefined,
            setCode: typeof rawItem.setCode === 'string' ? rawItem.setCode : undefined,
            collectorNumber:
              typeof rawItem.collectorNumber === 'string' ? rawItem.collectorNumber : undefined,
            name: typeof rawItem.name === 'string' ? rawItem.name : undefined,
          });
          const finish = resolveFinishForCard(
            card,
            typeof rawItem.finish === 'string' ? rawItem.finish : defaultFinish
          );
          const qty = Math.max(1, Math.floor(Number(rawItem.quantity ?? 1)));
          const prev = nextCards[card.id] ?? {
            cardId: card.id,
            variants: {},
            updatedAt: now,
          };
          const variants = pruneVariants({
            ...prev.variants,
            [finish]: (prev.variants[finish] ?? 0) + qty,
          });
          nextCards = putCardEntry(nextCards, card.id, { ...prev, variants }, now);
          touchedCardIds.add(card.id);
          addedCopies += qty;
        }
      }

      if (touchedCardIds.size === 0) {
        return {
          ok: false,
          addedCopies: 0,
          unmatchedLines,
          message: 'No valid cards were provided to add.',
        };
      }

      const wroteToCloud = await persistTargetCardsDelta(
        toolCtx,
        resolved,
        prevCards,
        nextCards,
        [...touchedCardIds],
        now
      );
      const updatedProgress = computeProgressStats(ALL_CARDS, nextCards);

      return {
        ok: true,
        targetId: resolved.target.id,
        targetName: resolved.target.name,
        isFamilyVault: resolved.kind === 'family',
        addedCopies,
        touchedCardIds: [...touchedCardIds],
        unmatchedLines,
        wroteToCloud,
        updatedProgress,
      };
    }

    case 'collection_remove_cards': {
      const resolved = await resolveCollectionTarget(
        toolCtx,
        typeof rawArgs.targetId === 'string' ? rawArgs.targetId : undefined
      );
      const now = Date.now();
      const prevCards = resolved.target.cards;
      let nextCards = cloneCardsMap(prevCards);
      const touchedCardIds = new Set<string>();
      let removedCopies = 0;

      const rawItems = Array.isArray(rawArgs.items)
        ? (rawArgs.items as Array<Record<string, unknown>>)
        : [];

      for (const rawItem of rawItems) {
        const card = resolveLorcanaCard({
          cardId: typeof rawItem.cardId === 'string' ? rawItem.cardId : undefined,
          setCode: typeof rawItem.setCode === 'string' ? rawItem.setCode : undefined,
          collectorNumber:
            typeof rawItem.collectorNumber === 'string' ? rawItem.collectorNumber : undefined,
          name: typeof rawItem.name === 'string' ? rawItem.name : undefined,
        });
        const entry = nextCards[card.id];
        if (!entry) continue;

        const nextVariants: FinishCount = { ...entry.variants };
        const removeAll = rawItem.removeAll === true;

        if (removeAll && typeof rawItem.finish !== 'string') {
          for (const [f, q] of Object.entries(nextVariants)) {
            if (typeof q === 'number' && q > 0) removedCopies += q;
            delete nextVariants[f as FinishKey];
          }
        } else {
          const finish = resolveFinishForCard(
            card,
            typeof rawItem.finish === 'string' ? rawItem.finish : undefined
          );
          const current = nextVariants[finish] ?? 0;
          if (current > 0) {
            const dec = removeAll
              ? current
              : Math.min(current, Math.max(1, Math.floor(Number(rawItem.quantity ?? 1))));
            const remaining = current - dec;
            removedCopies += dec;
            if (remaining <= 0) delete nextVariants[finish];
            else nextVariants[finish] = remaining;
          }
        }

        touchedCardIds.add(card.id);
        nextCards = putCardEntry(
          nextCards,
          card.id,
          { ...entry, variants: pruneVariants(nextVariants) },
          now
        );
      }

      const wroteToCloud =
        touchedCardIds.size > 0
          ? await persistTargetCardsDelta(
              toolCtx,
              resolved,
              prevCards,
              nextCards,
              [...touchedCardIds],
              now
            )
          : false;

      return {
        ok: true,
        targetId: resolved.target.id,
        targetName: resolved.target.name,
        isFamilyVault: resolved.kind === 'family',
        removedCopies,
        touchedCardIds: [...touchedCardIds],
        wroteToCloud,
        updatedProgress: computeProgressStats(ALL_CARDS, nextCards),
      };
    }

    case 'collection_set_card': {
      const resolved = await resolveCollectionTarget(
        toolCtx,
        typeof rawArgs.targetId === 'string' ? rawArgs.targetId : undefined
      );
      const card = resolveLorcanaCard({
        cardId: typeof rawArgs.cardId === 'string' ? rawArgs.cardId : undefined,
        setCode: typeof rawArgs.setCode === 'string' ? rawArgs.setCode : undefined,
        collectorNumber:
          typeof rawArgs.collectorNumber === 'string' ? rawArgs.collectorNumber : undefined,
        name: typeof rawArgs.name === 'string' ? rawArgs.name : undefined,
      });

      const now = Date.now();
      const prevCards = resolved.target.cards;
      const prevEntry = prevCards[card.id] ?? {
        cardId: card.id,
        variants: {},
        updatedAt: now,
      };
      const nextVariants: FinishCount = { ...prevEntry.variants };

      if (typeof rawArgs.normalCount === 'number') {
        resolveFinishForCard(card, 'normal');
        nextVariants.normal = Math.max(0, Math.floor(rawArgs.normalCount));
      }
      if (typeof rawArgs.foilCount === 'number') {
        resolveFinishForCard(card, 'foil');
        nextVariants.foil = Math.max(0, Math.floor(rawArgs.foilCount));
      }
      if (typeof rawArgs.count === 'number') {
        const finish = resolveFinishForCard(
          card,
          typeof rawArgs.finish === 'string' ? rawArgs.finish : undefined
        );
        nextVariants[finish] = Math.max(0, Math.floor(rawArgs.count));
      }

      const nextWishlist =
        typeof rawArgs.isWishlist === 'boolean' ? rawArgs.isWishlist : prevEntry.isWishlist;
      const nextCondition =
        typeof rawArgs.condition === 'string'
          ? (rawArgs.condition as CardCondition)
          : prevEntry.condition;
      const nextNote =
        typeof rawArgs.note === 'string' ? rawArgs.note.trim() || undefined : prevEntry.note;

      const candidate: CollectionCardEntry = {
        cardId: card.id,
        variants: pruneVariants(nextVariants),
        ...(nextWishlist ? { isWishlist: true } : {}),
        ...(nextCondition ? { condition: nextCondition } : {}),
        ...(nextNote ? { note: nextNote } : {}),
        updatedAt: now,
      };
      const nextCards = putCardEntry(prevCards, card.id, candidate, now);
      const wroteToCloud = await persistTargetCardsDelta(
        toolCtx,
        resolved,
        prevCards,
        nextCards,
        [card.id],
        now
      );

      return {
        ok: true,
        targetId: resolved.target.id,
        targetName: resolved.target.name,
        isFamilyVault: resolved.kind === 'family',
        cardId: card.id,
        fullName: cardDisplayName(card),
        entry: nextCards[card.id] ?? null,
        wroteToCloud,
      };
    }

    case 'collection_manage_binder': {
      const action = rawArgs.action as 'create' | 'rename' | 'delete';
      const now = Date.now();
      if (action === 'create') {
        const name = typeof rawArgs.name === 'string' ? rawArgs.name.trim() : '';
        if (!name) throw new Error('Please provide a binder name.');
        const icon = typeof rawArgs.icon === 'string' && rawArgs.icon.trim() ? rawArgs.icon.trim() : '📘';
        const binder: CollectionProfile = {
          id: `binder-${now}-${crypto.randomUUID().slice(0, 6)}`,
          name,
          icon,
          cards: {},
          createdAt: now,
          updatedAt: now,
        };
        await saveBinderDelta(toolCtx.fsCtx, null, binder);
        return { ok: true, action, binder };
      }

      const binderId = typeof rawArgs.binderId === 'string' ? rawArgs.binderId.trim() : '';
      if (!binderId) throw new Error('Please provide binderId.');

      if (action === 'rename') {
        const name = typeof rawArgs.name === 'string' ? rawArgs.name.trim() : '';
        if (!name) throw new Error('Please provide a new binder name.');
        const existing = await getBinder(toolCtx.fsCtx, binderId);
        if (!existing) throw new Error(`Binder "${binderId}" was not found.`);
        const updated: CollectionProfile = {
          ...existing,
          name,
          icon: typeof rawArgs.icon === 'string' && rawArgs.icon.trim() ? rawArgs.icon.trim() : existing.icon,
          updatedAt: now,
        };
        const wroteToCloud = await saveBinderDelta(toolCtx.fsCtx, existing, updated);
        return { ok: true, action, binder: updated, wroteToCloud };
      }

      if (action === 'delete') {
        const allBinders = await listBinders(toolCtx.fsCtx);
        if (allBinders.length <= 1) {
          throw new Error('Cannot delete your last remaining personal binder.');
        }
        if (!allBinders.some((b) => b.id === binderId)) {
          throw new Error(`Binder "${binderId}" was not found.`);
        }
        await deleteBinder(toolCtx.fsCtx, binderId);
        return { ok: true, action, deletedBinderId: binderId };
      }

      throw new Error(`Unsupported binder action: ${String(action)}`);
    }

    case 'family_create_vault': {
      const name = typeof rawArgs.name === 'string' ? rawArgs.name.trim() : '';
      if (!name) throw new Error('Please provide a Family Vault name.');
      const icon = typeof rawArgs.icon === 'string' ? rawArgs.icon.trim() : '👨‍👩‍👧‍👦';

      let seedCards: Record<string, CollectionCardEntry> = {};
      if (typeof rawArgs.seedFromTargetId === 'string' && rawArgs.seedFromTargetId.trim()) {
        const source = await resolveCollectionTarget(toolCtx, rawArgs.seedFromTargetId.trim());
        seedCards = cloneCardsMap(source.target.cards);
      }

      const created = await createFamilyRest(toolCtx.fsCtx, toolCtx.userMeta ?? {}, {
        name,
        icon,
        seedCards,
      });
      return {
        ok: true,
        family: created,
        inviteCode: created.inviteCode,
        inviteUrl: `https://lore.tcgcount.com/?joinFamily=${created.inviteCode}`,
      };
    }

    case 'family_join_vault': {
      const inviteCode = typeof rawArgs.inviteCode === 'string' ? rawArgs.inviteCode : '';
      const joined = await joinFamilyByCodeRest(toolCtx.fsCtx, toolCtx.userMeta ?? {}, inviteCode);
      return {
        ok: true,
        family: joined,
        progress: computeProgressStats(ALL_CARDS, joined.cards),
      };
    }

    case 'deck_list': {
      const [decks, target] = await Promise.all([
        listDecks(toolCtx.fsCtx),
        resolveCollectionTarget(
          toolCtx,
          typeof rawArgs.targetId === 'string' ? rawArgs.targetId : undefined
        ),
      ]);
      return {
        checkedAgainst: {
          id: target.target.id,
          name: target.target.name,
          isFamilyVault: target.kind === 'family',
        },
        totalDecks: decks.length,
        decks: decks.map((d) => {
          const stats = calculateDeckStats(d, CARD_BY_ID);
          const missing = calculateMissingCards(d, CARD_BY_ID, target.target.cards);
          return {
            id: d.id,
            name: d.name,
            description: d.description,
            totalCards: stats.totalCards,
            isLegal60: stats.isLegal60,
            activeInks: stats.activeInks,
            inkablePercentage: stats.inkablePercentage,
            ruleViolations: stats.ruleViolations,
            estimatedValueUsd: computeDeckMarketValueUsd(d),
            completionPercentage: missing.completionPercentage,
            missingCardsCount: missing.totalCardsMissing,
            updatedAt: d.updatedAt,
          };
        }),
      };
    }

    case 'deck_get': {
      const deckId = typeof rawArgs.deckId === 'string' ? rawArgs.deckId.trim() : '';
      if (!deckId) throw new Error('Please provide deckId.');
      const [deck, target] = await Promise.all([
        getDeck(toolCtx.fsCtx, deckId),
        resolveCollectionTarget(
          toolCtx,
          typeof rawArgs.targetId === 'string' ? rawArgs.targetId : undefined
        ),
      ]);
      if (!deck) throw new Error(`Deck "${deckId}" was not found.`);

      const stats = calculateDeckStats(deck, CARD_BY_ID);
      const missingReport = calculateMissingCards(deck, CARD_BY_ID, target.target.cards);
      const resolvedCards = Object.values(deck.cards)
        .filter((e) => e.count > 0)
        .map((e) => {
          const card = CARD_BY_ID.get(e.cardId.toLowerCase());
          return {
            cardId: e.cardId,
            count: e.count,
            fullName: card ? cardDisplayName(card) : e.cardId,
            inks: card?.inks ?? [],
            cost: card?.cost ?? null,
            inkwell: card?.inkwell ?? false,
            types: card?.types ?? [],
            lore: card?.lore ?? null,
          };
        });

      return {
        deck: {
          ...deck,
          resolvedCards,
        },
        stats,
        estimatedValueUsd: computeDeckMarketValueUsd(deck),
        dreambornText: formatLorcanaDeckText(deck, CARD_BY_ID),
        checkedAgainst: {
          id: target.target.id,
          name: target.target.name,
          isFamilyVault: target.kind === 'family',
        },
        missingReport,
        shoppingListText: generateShoppingListText(deck.name, missingReport),
      };
    }

    case 'deck_save': {
      const now = Date.now();
      const deckId = typeof rawArgs.deckId === 'string' ? rawArgs.deckId.trim() : '';
      const existing = deckId ? await getDeck(toolCtx.fsCtx, deckId) : null;
      if (deckId && !existing) {
        throw new Error(`Deck "${deckId}" was not found for editing.`);
      }

      let name =
        typeof rawArgs.name === 'string' && rawArgs.name.trim()
          ? rawArgs.name.trim()
          : existing?.name || 'New Lorcana Deck';
      const description =
        typeof rawArgs.description === 'string' ? rawArgs.description.trim() : existing?.description;
      let coverCardId =
        typeof rawArgs.coverCardId === 'string' && rawArgs.coverCardId.trim()
          ? resolveLorcanaCard({ cardId: rawArgs.coverCardId }).id
          : existing?.coverCardId;
      let cards: Record<string, DeckCardEntry> = existing
        ? Object.fromEntries(
            Object.entries(existing.cards).map(([k, v]) => [k, { ...v }])
          )
        : {};
      const unmatchedLines: string[] = [];

      if (typeof rawArgs.deckText === 'string' && rawArgs.deckText.trim()) {
        const parsed = parseLorcanaDeckText(rawArgs.deckText, ALL_CARDS);
        unmatchedLines.push(...parsed.unmatched);
        if (Object.keys(parsed.cards).length > 0) {
          cards = parsed.cards;
          if (!coverCardId) coverCardId = Object.keys(cards)[0];
        }
      }

      if (Array.isArray(rawArgs.cards)) {
        const nextMap: Record<string, DeckCardEntry> = {};
        for (const item of rawArgs.cards as Array<{ cardId?: string; name?: string; count: number }>) {
          const card = resolveLorcanaCard({
            cardId: typeof item.cardId === 'string' ? item.cardId : undefined,
            name: typeof item.name === 'string' ? item.name : undefined,
          });
          const count = Math.min(60, Math.max(1, Math.floor(Number(item.count || 1))));
          const prev = nextMap[card.id]?.count ?? 0;
          nextMap[card.id] = { cardId: card.id, count: Math.min(60, prev + count) };
        }
        cards = nextMap;
      }

      if (Array.isArray(rawArgs.operations)) {
        for (const op of rawArgs.operations as Array<{
          action: 'add' | 'remove' | 'set';
          cardId?: string;
          name?: string;
          count?: number;
        }>) {
          const card = resolveLorcanaCard({
            cardId: typeof op.cardId === 'string' ? op.cardId : undefined,
            name: typeof op.name === 'string' ? op.name : undefined,
          });
          const current = cards[card.id]?.count ?? 0;
          const amount = Math.floor(Number(op.count ?? 1));
          let targetCount = current;
          if (op.action === 'add') targetCount = Math.min(60, current + Math.max(1, amount));
          else if (op.action === 'remove') targetCount = Math.max(0, current - Math.max(1, amount));
          else if (op.action === 'set') targetCount = Math.min(60, Math.max(0, amount));

          if (targetCount <= 0) {
            delete cards[card.id];
          } else {
            cards[card.id] = { cardId: card.id, count: targetCount };
          }
        }
      }

      if (!coverCardId) {
        coverCardId = Object.keys(cards)[0];
      }

      const nextDeck: Deck = {
        id: existing ? existing.id : `deck-${now}-${crypto.randomUUID().slice(0, 6)}`,
        name,
        ...(description !== undefined ? { description } : {}),
        ...(coverCardId ? { coverCardId } : {}),
        cards,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };

      const wroteToCloud = await saveDeckDelta(toolCtx.fsCtx, existing, nextDeck);
      const stats = calculateDeckStats(nextDeck, CARD_BY_ID);

      return {
        ok: true,
        wroteToCloud,
        deck: nextDeck,
        stats,
        estimatedValueUsd: computeDeckMarketValueUsd(nextDeck),
        unmatchedLines,
      };
    }

    case 'deck_delete': {
      const deckId = typeof rawArgs.deckId === 'string' ? rawArgs.deckId.trim() : '';
      if (!deckId) throw new Error('Please provide deckId.');
      await deleteDeck(toolCtx.fsCtx, deckId);
      return { ok: true, deletedDeckId: deckId };
    }

    case 'deck_missing_cards': {
      const target = await resolveCollectionTarget(
        toolCtx,
        typeof rawArgs.targetId === 'string' ? rawArgs.targetId : undefined
      );
      let deck: Deck | null = null;

      if (typeof rawArgs.deckId === 'string' && rawArgs.deckId.trim()) {
        deck = await getDeck(toolCtx.fsCtx, rawArgs.deckId.trim());
        if (!deck) throw new Error(`Deck "${rawArgs.deckId}" was not found.`);
      } else if (typeof rawArgs.deckText === 'string' && rawArgs.deckText.trim()) {
        const parsed = parseLorcanaDeckText(rawArgs.deckText, ALL_CARDS);
        deck = {
          id: 'adhoc',
          name: 'Ad-hoc Decklist',
          cards: parsed.cards,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
      } else {
        throw new Error('Please provide either deckId or deckText.');
      }

      const report = calculateMissingCards(deck, CARD_BY_ID, target.target.cards);
      let estimatedMissingUsd = 0;
      for (const item of report.missingItems) {
        const mp = getCardMarketPrice(item.cardId);
        estimatedMissingUsd += (mp?.regular ?? mp?.foil ?? 0) * item.missingCount;
      }

      return {
        deckName: deck.name,
        checkedAgainst: {
          id: target.target.id,
          name: target.target.name,
          isFamilyVault: target.kind === 'family',
        },
        estimatedMissingUsd: Number(estimatedMissingUsd.toFixed(2)),
        report,
        shoppingListText: generateShoppingListText(deck.name, report),
      };
    }

    case 'deck_simulate_hand': {
      let cardsMap: Record<string, DeckCardEntry> = {};
      let deckName = '';

      if (typeof rawArgs.deckId === 'string' && rawArgs.deckId.trim()) {
        const deck = await getDeck(toolCtx.fsCtx, rawArgs.deckId.trim());
        if (!deck) throw new Error(`Deck "${rawArgs.deckId}" was not found.`);
        cardsMap = deck.cards;
        deckName = deck.name;
      } else if (typeof rawArgs.deckText === 'string' && rawArgs.deckText.trim()) {
        const parsed = parseLorcanaDeckText(rawArgs.deckText, ALL_CARDS);
        cardsMap = parsed.cards;
        deckName = 'Ad-hoc Decklist';
      } else {
        throw new Error('Please provide either deckId or deckText.');
      }

      const expanded: LorcanaCard[] = [];
      for (const entry of Object.values(cardsMap)) {
        const card = CARD_BY_ID.get(entry.cardId.toLowerCase());
        if (!card) continue;
        for (let i = 0; i < (entry.count || 0); i++) {
          expanded.push(card);
        }
      }
      if (expanded.length === 0) {
        throw new Error('Deck contains no valid cards to draw from.');
      }

      const shuffled = secureShuffle(expanded);
      const initialHand = shuffled.slice(0, 7);
      let remainingLibrary = shuffled.slice(7);

      const mulliganIndices = Array.isArray(rawArgs.mulliganIndices)
        ? [...new Set(rawArgs.mulliganIndices as number[])].filter(
            (i) => Number.isInteger(i) && i >= 0 && i < initialHand.length
          )
        : [];

      let handAfterMulligan: LorcanaCard[] | null = null;
      if (mulliganIndices.length > 0) {
        const mulliganSet = new Set(mulliganIndices);
        const kept = initialHand.filter((_, idx) => !mulliganSet.has(idx));
        const returned = initialHand.filter((_, idx) => mulliganSet.has(idx));
        const drawn = remainingLibrary.slice(0, returned.length);
        remainingLibrary = secureShuffle([...remainingLibrary.slice(returned.length), ...returned]);
        handAfterMulligan = [...kept, ...drawn];
      }

      const formatHand = (hand: LorcanaCard[]) =>
        hand.map((c, slot) => ({
          slot,
          id: c.id,
          fullName: cardDisplayName(c),
          inks: c.inks,
          cost: c.cost,
          inkwell: c.inkwell,
          lore: c.lore,
          types: c.types,
        }));

      const activeHand = handAfterMulligan ?? initialHand;
      return {
        deckName,
        totalDeckCards: expanded.length,
        initialHand: formatHand(initialHand),
        ...(handAfterMulligan
          ? {
              mulliganIndices,
              handAfterMulligan: formatHand(handAfterMulligan),
            }
          : {}),
        remainingLibraryCount: remainingLibrary.length,
        handSummary: {
          inkableCount: activeHand.filter((c) => c.inkwell).length,
          uninkableCount: activeHand.filter((c) => !c.inkwell).length,
          turn1To3PlayableCount: activeHand.filter((c) => c.cost !== null && c.cost <= 3).length,
        },
      };
    }

    default:
      throw new Error(`Unknown tool: ${toolName}`);
  }
}
