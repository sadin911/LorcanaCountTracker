import { useEffect, useMemo, useState } from 'react';
import { cardDisplayName, type LorcanaCard } from '../../types/card';
import type { Deck } from '../../types/deck';
import { handleCardImageError, resolveCardImageUrl } from '../../utils/cardImage';

interface HandSimulatorModalProps {
  open: boolean;
  onClose: () => void;
  deck: Deck;
  cardDataMap: Map<string, LorcanaCard>;
}

const OPENING_HAND_SIZE = 7;

function shuffleCards<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function binomial(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  const m = Math.min(k, n - k);
  let res = 1;
  for (let i = 1; i <= m; i++) {
    res = (res * (n - m + i)) / i;
  }
  return res;
}

/** Probability of drawing at least `minSuccess` successes in `drawCount` cards. */
function hypergeometricAtLeast(
  population: number,
  successes: number,
  drawCount: number,
  minSuccess: number
): number {
  if (population <= 0 || drawCount <= 0 || successes < minSuccess) return 0;
  const n = Math.min(drawCount, population);
  const denom = binomial(population, n);
  if (denom === 0) return 0;
  let prob = 0;
  const maxK = Math.min(n, successes);
  for (let k = minSuccess; k <= maxK; k++) {
    prob += (binomial(successes, k) * binomial(population - successes, n - k)) / denom;
  }
  return Math.min(100, Math.max(0, Math.round(prob * 1000) / 10));
}

export function HandSimulatorModal({
  open,
  onClose,
  deck,
  cardDataMap,
}: HandSimulatorModalProps) {
  const fullDeck = useMemo(() => {
    const cards: LorcanaCard[] = [];
    for (const [cardId, entry] of Object.entries(deck.cards || {})) {
      const count = typeof entry === 'number' ? entry : entry?.count ?? 0;
      const card = cardDataMap.get(cardId);
      if (!card || count <= 0) continue;
      for (let i = 0; i < count; i++) {
        cards.push(card);
      }
    }
    return cards;
  }, [deck.cards, cardDataMap]);

  const [hand, setHand] = useState<LorcanaCard[]>([]);
  const [library, setLibrary] = useState<LorcanaCard[]>([]);
  const [selectedAlter, setSelectedAlter] = useState<number[]>([]);
  const [hasAltered, setHasAltered] = useState(false);

  const dealOpeningHand = () => {
    const shuffled = shuffleCards(fullDeck);
    const drawCount = Math.min(OPENING_HAND_SIZE, shuffled.length);
    setHand(shuffled.slice(0, drawCount));
    setLibrary(shuffled.slice(drawCount));
    setSelectedAlter([]);
    setHasAltered(false);
  };

  useEffect(() => {
    if (open) {
      dealOpeningHand();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fullDeck]);

  const odds = useMemo(() => {
    const total = fullDeck.length;
    const inkable = fullDeck.filter((c) => c.inkwell).length;
    const oneDrops = fullDeck.filter((c) => c.cost === 1).length;
    const twoDrops = fullDeck.filter((c) => c.cost === 2).length;
    const characters = fullDeck.filter((c) => c.types.includes('Character')).length;
    return {
      total,
      inkable,
      oneDropChance: hypergeometricAtLeast(total, oneDrops, OPENING_HAND_SIZE, 1),
      twoDropChance: hypergeometricAtLeast(total, twoDrops, OPENING_HAND_SIZE, 1),
      fiveInkChance: hypergeometricAtLeast(total, inkable, OPENING_HAND_SIZE, 5),
      twoCharChance: hypergeometricAtLeast(total, characters, OPENING_HAND_SIZE, 2),
    };
  }, [fullDeck]);

  const handStats = useMemo(() => {
    const inkable = hand.filter((c) => c.inkwell).length;
    const uninkable = hand.length - inkable;
    const curve1 = hand.filter((c) => c.cost === 1).length;
    const curve2 = hand.filter((c) => c.cost === 2).length;
    return { inkable, uninkable, curve1, curve2 };
  }, [hand]);

  const toggleSelect = (idx: number) => {
    if (hasAltered) return;
    setSelectedAlter((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
    );
  };

  /** Official Lorcana alter: put selected cards on bottom, draw replacements, then shuffle. */
  const handleAlter = () => {
    if (hasAltered || selectedAlter.length === 0) return;
    const toBottom = selectedAlter.map((i) => hand[i]).filter(Boolean);
    const kept = hand.filter((_, i) => !selectedAlter.includes(i));
    const drawCount = Math.min(toBottom.length, library.length);
    const replacements = library.slice(0, drawCount);
    const remainingLibrary = shuffleCards([...library.slice(drawCount), ...toBottom]);
    setHand([...kept, ...replacements]);
    setLibrary(remainingLibrary);
    setSelectedAlter([]);
    setHasAltered(true);
  };

  const handleDrawOne = () => {
    if (library.length === 0) return;
    setHand((prev) => [...prev, library[0]]);
    setLibrary((prev) => prev.slice(1));
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
      onClick={onClose}
      data-testid="hand-simulator-modal"
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-3xl border border-[#c8b07b]/40 bg-[#131627] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#c8b07b]/20 bg-[#1b2038]/80">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-xl">🎲</span>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black text-[#dfc792] truncate">
                Opening Hand Simulator — {deck.name}
              </h2>
              <p className="text-[11px] text-slate-400">
                7-card Lorcana opening draw, alter (mulligan) &amp; turn-curve odds
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close hand simulator"
            className="w-8 h-8 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 font-bold text-sm shrink-0"
          >
            ✕
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          {/* Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#c8b07b]/25 bg-[#1b2038]/70 p-3 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-slate-300">
              <span>
                Hand:{' '}
                <strong data-testid="sim-hand-count" className="text-[#dfc792]">
                  {hand.length}
                </strong>
              </span>
              <span className="text-slate-600">•</span>
              <span>
                Library:{' '}
                <strong data-testid="sim-library-count" className="text-sky-300">
                  {library.length}
                </strong>
              </span>
              <span className="text-slate-600">•</span>
              <span className="text-emerald-300 font-semibold">
                {handStats.inkable} inkable
              </span>
              <span className="text-rose-300 font-semibold">
                {handStats.uninkable} uninkable
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="btn-execute-alter"
                onClick={handleAlter}
                disabled={hasAltered || selectedAlter.length === 0}
                className="px-3 py-1.5 rounded-xl border border-amber-500/50 bg-amber-500/20 text-amber-200 font-bold disabled:opacity-40 transition-colors"
              >
                Alter ({selectedAlter.length})
              </button>
              <button
                type="button"
                data-testid="btn-draw-one"
                onClick={handleDrawOne}
                disabled={library.length === 0}
                className="px-3 py-1.5 rounded-xl border border-slate-600 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold disabled:opacity-40 transition-colors"
              >
                +1 Draw
              </button>
              <button
                type="button"
                data-testid="btn-reset-hand"
                onClick={dealOpeningHand}
                className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#dfc792] via-[#c8b07b] to-[#b39552] hover:brightness-110 text-[#131627] font-extrabold shadow"
              >
                🔄 New Hand
              </button>
            </div>
          </div>

          {/* Opening Hand Probability Summary */}
          {fullDeck.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="rounded-2xl border border-[#c8b07b]/20 bg-[#0d0f1b] p-3">
                <p className="text-[10px] uppercase font-bold text-slate-400">1-Cost Turn 1</p>
                <p className="text-lg font-black text-[#dfc792]">{odds.oneDropChance}%</p>
                <p className="text-[10px] text-slate-500">≥1 in opening 7</p>
              </div>
              <div className="rounded-2xl border border-[#c8b07b]/20 bg-[#0d0f1b] p-3">
                <p className="text-[10px] uppercase font-bold text-slate-400">2-Cost Turn 2</p>
                <p className="text-lg font-black text-sky-400">{odds.twoDropChance}%</p>
                <p className="text-[10px] text-slate-500">≥1 in opening 7</p>
              </div>
              <div className="rounded-2xl border border-[#c8b07b]/20 bg-[#0d0f1b] p-3">
                <p className="text-[10px] uppercase font-bold text-slate-400">5+ Inkable</p>
                <p className="text-lg font-black text-emerald-400">{odds.fiveInkChance}%</p>
                <p className="text-[10px] text-slate-500">{odds.inkable}/{odds.total} in deck</p>
              </div>
              <div className="rounded-2xl border border-[#c8b07b]/20 bg-[#0d0f1b] p-3">
                <p className="text-[10px] uppercase font-bold text-slate-400">2+ Characters</p>
                <p className="text-lg font-black text-amber-300">{odds.twoCharChance}%</p>
                <p className="text-[10px] text-slate-500">Opening curve</p>
              </div>
            </div>
          )}

          {!hasAltered && hand.length > 0 && (
            <p className="text-xs text-slate-400">
              Tap cards to mark for <strong className="text-amber-300">Alter (Mulligan)</strong> — put
              selected cards on the bottom of your deck, draw replacements, then shuffle.
            </p>
          )}

          {hand.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-700 py-14 text-center text-xs text-slate-400">
              Add cards to this deck first to simulate a 7-card opening hand.
            </div>
          ) : (
            <div
              data-testid="sim-hand-cards"
              className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2.5"
            >
              {hand.map((card, idx) => {
                const selected = selectedAlter.includes(idx);
                return (
                  <button
                    key={`${card.id}-${idx}`}
                    type="button"
                    data-testid={`sim-hand-card-${idx}`}
                    onClick={() => toggleSelect(idx)}
                    className={`relative overflow-hidden rounded-2xl border text-left transition-all ${
                      selected
                        ? 'border-amber-400 ring-2 ring-amber-400/60 -translate-y-1'
                        : 'border-slate-700/80 hover:border-[#c8b07b]/60'
                    }`}
                  >
                    <div className="aspect-[5/7] w-full bg-slate-950 overflow-hidden">
                      <img
                        src={resolveCardImageUrl(card.setCode, card.collectorNumber, false)}
                        alt={cardDisplayName(card)}
                        onError={(e) => handleCardImageError(e, card.setCode, card.collectorNumber)}
                        className={`h-full w-full ${card.layout === 'landscape' ? 'object-contain' : 'object-cover'}`}
                      />
                    </div>
                    <div className="bg-[#0d0f1b] p-1.5">
                      <p className="truncate text-[10px] font-bold text-slate-100">{card.name}</p>
                      <p className="text-[10px] text-slate-400 flex items-center justify-between">
                        <span>Cost {card.cost ?? '—'}</span>
                        <span className={card.inkwell ? 'text-emerald-400' : 'text-rose-400'}>
                          {card.inkwell ? 'Ink' : 'No'}
                        </span>
                      </p>
                    </div>
                    {selected && (
                      <span className="absolute top-1.5 right-1.5 rounded-md bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950 shadow">
                        Alter
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
