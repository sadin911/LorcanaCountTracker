import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ALL_CARDS, SETS_NEWEST_FIRST } from '../../data/catalogue';
import type { CollectionCardEntry } from '../../types/collection';
import { totalCopies } from '../../types/collection';

interface SetProgressModalProps {
  open: boolean;
  onClose: () => void;
  cards: Record<string, CollectionCardEntry>;
  activeSetCode: string;
  binderName: string;
  onSelectSet: (setCode: string) => void;
}

type SetTab = 'all' | 'main' | 'promo';

const isNumberedSet = (code: string) => /^\d+$/.test(code);

export function SetProgressModal({
  open,
  onClose,
  cards,
  activeSetCode,
  binderName,
  onSelectSet,
}: SetProgressModalProps) {
  const [tab, setTab] = useState<SetTab>('all');

  const { overall, setRows } = useMemo(() => {
    const bySet = new Map<
      string,
      { total: number; unique: number; playset: number; copies: number }
    >();

    let totalUnique = 0;
    let totalPlayset = 0;
    let totalCopiesCount = 0;

    for (const card of ALL_CARDS) {
      const bucket = bySet.get(card.setCode) ?? { total: 0, unique: 0, playset: 0, copies: 0 };
      bucket.total += 1;
      const qty = totalCopies(cards[card.id]?.variants);
      if (qty > 0) {
        bucket.unique += 1;
        bucket.copies += qty;
        totalUnique += 1;
        totalCopiesCount += qty;
        if (qty >= 4) {
          bucket.playset += 1;
          totalPlayset += 1;
        }
      }
      bySet.set(card.setCode, bucket);
    }

    const rows = SETS_NEWEST_FIRST.map((s) => {
      const b = bySet.get(s.code) ?? { total: s.cardCount, unique: 0, playset: 0, copies: 0 };
      const isMain = isNumberedSet(s.code);
      return {
        setCode: s.code,
        setName: s.name,
        releasedAt: s.releasedAt,
        isMain,
        totalCards: b.total,
        uniqueOwned: b.unique,
        playsetOwned: b.playset,
        totalCopies: b.copies,
        completionPercent: b.total > 0 ? Math.round((b.unique / b.total) * 100) : 0,
        playsetPercent: b.total > 0 ? Math.round((b.playset / b.total) * 100) : 0,
      };
    });

    const totalInCatalogue = ALL_CARDS.length;
    return {
      overall: {
        totalInCatalogue,
        uniqueOwned: totalUnique,
        playsetOwned: totalPlayset,
        totalCopies: totalCopiesCount,
        completionPercent:
          totalInCatalogue > 0 ? Math.round((totalUnique / totalInCatalogue) * 100) : 0,
        playsetPercent:
          totalInCatalogue > 0 ? Math.round((totalPlayset / totalInCatalogue) * 100) : 0,
      },
      setRows: rows,
    };
  }, [cards]);

  const visibleSets = useMemo(() => {
    if (tab === 'main') return setRows.filter((s) => s.isMain);
    if (tab === 'promo') return setRows.filter((s) => !s.isMain);
    return setRows;
  }, [setRows, tab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
      onClick={onClose}
      data-testid="set-progress-modal"
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-3xl border border-[#c8b07b]/40 bg-[#131627] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#c8b07b]/20 bg-[#1b2038]/80">
          <div className="flex items-center gap-2.5">
            <span className="text-xl">📊</span>
            <div>
              <h2 className="text-sm sm:text-base font-black text-[#dfc792]">
                Set Completion Progress
              </h2>
              <p className="text-[11px] text-slate-400">Binder: {binderName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close set progress modal"
            className="w-8 h-8 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 font-bold text-sm"
          >
            ✕
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          {/* Overall Summary */}
          <div className="rounded-2xl border border-[#c8b07b]/30 bg-[#1b2038]/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <span className="text-2xl sm:text-3xl font-black text-[#dfc792]">
                  {overall.completionPercent}%
                </span>
                <span className="text-xs text-slate-300">
                  <strong className="text-white">{overall.uniqueOwned.toLocaleString()}</strong> /{' '}
                  {overall.totalInCatalogue.toLocaleString()} distinct cards
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="px-2.5 py-1 rounded-xl border border-emerald-500/40 bg-emerald-950/60 text-emerald-300 font-bold">
                  Playset (4+): {overall.playsetPercent}% ({overall.playsetOwned.toLocaleString()})
                </span>
                <span className="px-2.5 py-1 rounded-xl border border-[#c8b07b]/30 bg-[#131627] text-slate-200 font-bold">
                  {overall.totalCopies.toLocaleString()} total copies
                </span>
              </div>
            </div>

            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#0d0f1b] border border-[#c8b07b]/25">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#b39552] via-[#c8b07b] to-[#dfc792] transition-all duration-500"
                style={{ width: `${overall.completionPercent}%` }}
              />
            </div>
          </div>

          {/* Filter Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="set-progress-tab-all"
                onClick={() => setTab('all')}
                className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors ${
                  tab === 'all'
                    ? 'bg-gradient-to-r from-[#b39552] to-[#dfc792] border-[#dfc792] text-[#131627]'
                    : 'border-[#c8b07b]/25 bg-[#1b2038] text-slate-300 hover:text-[#dfc792]'
                }`}
              >
                All Sets ({setRows.length})
              </button>
              <button
                type="button"
                data-testid="set-progress-tab-main"
                onClick={() => setTab('main')}
                className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors ${
                  tab === 'main'
                    ? 'bg-gradient-to-r from-[#b39552] to-[#dfc792] border-[#dfc792] text-[#131627]'
                    : 'border-[#c8b07b]/25 bg-[#1b2038] text-slate-300 hover:text-[#dfc792]'
                }`}
              >
                Main Expansions ({setRows.filter((s) => s.isMain).length})
              </button>
              <button
                type="button"
                data-testid="set-progress-tab-promo"
                onClick={() => setTab('promo')}
                className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors ${
                  tab === 'promo'
                    ? 'bg-gradient-to-r from-[#b39552] to-[#dfc792] border-[#dfc792] text-[#131627]'
                    : 'border-[#c8b07b]/25 bg-[#1b2038] text-slate-300 hover:text-[#dfc792]'
                }`}
              >
                Promos &amp; Special ({setRows.filter((s) => !s.isMain).length})
              </button>
            </div>

            {activeSetCode !== 'ALL' && (
              <button
                type="button"
                onClick={() => {
                  onSelectSet('ALL');
                  onClose();
                }}
                className="text-xs font-bold text-[#dfc792] hover:underline"
              >
                Show All Sets
              </button>
            )}
          </div>

          {/* Per-Set Completion Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[50vh] overflow-y-auto pr-1">
            {visibleSets.map((s) => {
              const isComplete = s.completionPercent >= 100;
              const isSelected = activeSetCode === s.setCode;
              return (
                <button
                  key={s.setCode}
                  type="button"
                  data-testid={`set-progress-card-${s.setCode}`}
                  onClick={() => {
                    onSelectSet(s.setCode);
                    onClose();
                  }}
                  className={`text-left rounded-2xl border p-3.5 transition-all ${
                    isSelected
                      ? 'border-[#dfc792] bg-[#c8b07b]/15'
                      : isComplete
                        ? 'border-emerald-500/45 bg-emerald-950/30 hover:border-emerald-400'
                        : 'border-[#c8b07b]/20 bg-[#1b2038]/60 hover:border-[#c8b07b]/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-black text-white">Set {s.setCode}</span>
                        <span className="px-1.5 py-0.5 rounded bg-[#0d0f1b] text-[10px] font-semibold text-slate-400">
                          {s.isMain ? 'Expansion' : 'Special'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 truncate mt-0.5">{s.setName}</p>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-lg border text-xs font-black ${
                        isComplete
                          ? 'border-emerald-500/50 bg-emerald-950/80 text-emerald-300'
                          : s.completionPercent > 0
                            ? 'border-[#c8b07b]/40 bg-[#c8b07b]/15 text-[#dfc792]'
                            : 'border-slate-700 bg-[#0d0f1b] text-slate-400'
                      }`}
                    >
                      {s.completionPercent}%
                    </span>
                  </div>

                  <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#0d0f1b]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        isComplete
                          ? 'bg-emerald-400'
                          : 'bg-gradient-to-r from-[#b39552] to-[#dfc792]'
                      }`}
                      style={{ width: `${s.completionPercent}%` }}
                    />
                  </div>

                  <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      <strong className="text-slate-200">{s.uniqueOwned}</strong> / {s.totalCards} cards
                    </span>
                    <span>Playset {s.playsetPercent}%</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
