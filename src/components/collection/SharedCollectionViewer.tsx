import { useEffect, useMemo, useState } from 'react';
import {
  decodeShareSnapshot,
  fetchSharedCollection,
  type SharedCollectionPayload,
} from '../../services/shareService';
import { ALL_CARDS } from '../../data/catalogue';
import { cardDisplayName } from '../../types/card';
import { totalCopies } from '../../types/collection';
import { handleCardImageError, resolveCardImageUrl } from '../../utils/cardImage';

interface SharedCollectionViewerProps {
  shareId: string;
  inlineData?: string | null;
  onNavigateHome: () => void;
}

export function SharedCollectionViewer({
  shareId,
  inlineData,
  onNavigateHome,
}: SharedCollectionViewerProps) {
  const [payload, setPayload] = useState<SharedCollectionPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        if (inlineData) {
          const decoded = decodeShareSnapshot(inlineData);
          if (active) setPayload(decoded);
        } else if (shareId) {
          const cloudData = await fetchSharedCollection(shareId);
          if (!cloudData) {
            if (active) setError('Shared collection not found or link has expired.');
          } else if (active) {
            setPayload(cloudData);
          }
        } else if (active) {
          setError('No share link provided.');
        }
      } catch {
        if (active) setError('Invalid or corrupted share link.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [shareId, inlineData]);

  const { ownedCards, totalCopiesCount, uniqueOwned, completionPercent } = useMemo(() => {
    if (!payload) {
      return { ownedCards: [], totalCopiesCount: 0, uniqueOwned: 0, completionPercent: 0 };
    }
    let copies = 0;
    const owned = ALL_CARDS.filter((c) => {
      const n = totalCopies(payload.cards[c.id]?.variants);
      if (n > 0) {
        copies += n;
        return true;
      }
      return false;
    });
    const pct = ALL_CARDS.length > 0 ? Math.round((owned.length / ALL_CARDS.length) * 100) : 0;
    return {
      ownedCards: owned,
      totalCopiesCount: copies,
      uniqueOwned: owned.length,
      completionPercent: pct,
    };
  }, [payload]);

  const visibleCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ownedCards;
    return ownedCards.filter(
      (c) =>
        cardDisplayName(c).toLowerCase().includes(q) ||
        c.setName.toLowerCase().includes(q) ||
        c.setCode.toLowerCase() === q
    );
  }, [ownedCards, search]);

  return (
    <div
      className="min-h-screen bg-[#0d0f1a] text-slate-100 px-3 sm:px-6 py-6"
      data-testid="shared-collection-viewer"
    >
      <div className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onNavigateHome}
            className="flex items-center gap-1.5 rounded-xl border border-[#c8b07b]/40 bg-[#1b2038] hover:border-[#dfc792] px-3.5 py-2 text-xs font-bold text-[#dfc792] transition-colors"
          >
            ← Back to Lorcana Tracker
          </button>
          <span className="px-3 py-1 rounded-full border border-[#c8b07b]/30 bg-[#131627] text-[11px] font-semibold text-slate-300">
            Read-Only Shared Binder
          </span>
        </div>

        {loading && (
          <div className="rounded-3xl border border-[#c8b07b]/20 bg-[#131627] py-16 text-center text-sm text-slate-400">
            Loading shared collection…
          </div>
        )}

        {error && (
          <div className="rounded-3xl border border-rose-500/40 bg-rose-950/30 py-12 text-center text-sm text-rose-200">
            {error}
          </div>
        )}

        {payload && !loading && !error && (
          <>
            <div className="rounded-3xl border border-[#c8b07b]/30 bg-[#131627] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-black text-[#dfc792] truncate">
                  {payload.binderIcon || '📘'} {payload.binderName}
                </h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  Shared by <strong className="text-slate-200">{payload.ownerName || 'Illumineer'}</strong> ·{' '}
                  {uniqueOwned.toLocaleString()} distinct cards ({completionPercent}% complete)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-xl border border-[#c8b07b]/25 bg-[#1b2038] px-3 py-2 font-bold text-slate-100">
                  {totalCopiesCount.toLocaleString()} total copies
                </span>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter cards…"
                  className="rounded-xl border border-[#c8b07b]/30 bg-[#1b2038] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#dfc792]"
                />
              </div>
            </div>

            {visibleCards.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-slate-700 py-12 text-center text-xs text-slate-400">
                {ownedCards.length === 0
                  ? 'This binder currently has no owned cards.'
                  : 'No cards match your filter.'}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3">
                {visibleCards.map((card) => {
                  const entry = payload.cards[card.id];
                  const normal = entry?.variants?.normal ?? 0;
                  const foil = entry?.variants?.foil ?? 0;
                  const total = normal + foil;
                  return (
                    <div
                      key={card.id}
                      className="overflow-hidden rounded-2xl border border-[#c8b07b]/20 bg-[#131627] shadow"
                    >
                      <div className="aspect-[5/7] w-full bg-slate-950 overflow-hidden">
                        <img
                          src={resolveCardImageUrl(card.setCode, card.collectorNumber, false)}
                          alt={cardDisplayName(card)}
                          loading="lazy"
                          onError={(e) => handleCardImageError(e, card.setCode, card.collectorNumber)}
                          className={`h-full w-full ${card.layout === 'landscape' ? 'object-contain' : 'object-cover'}`}
                        />
                      </div>
                      <div className="p-2.5 space-y-1">
                        <p className="truncate text-xs font-bold text-slate-100">
                          {cardDisplayName(card)}
                        </p>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400 font-mono">
                            {card.setCode} #{card.collectorNumber}
                          </span>
                          <span className="font-extrabold text-emerald-300">×{total}</span>
                        </div>
                        {(normal > 0 || foil > 0) && (
                          <div className="flex gap-1.5 text-[10px] font-mono">
                            {normal > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                                N:{normal}
                              </span>
                            )}
                            {foil > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-950/70 border border-amber-500/40 text-amber-300">
                                F:{foil}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
