import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getSetBoosterImage } from '../../utils/boosterImages';

/**
 * A pickable option. Named for its first user, the set filter; the series filter
 * reuses the same control with `code` and `name` both set to the story name.
 */
export interface SetOption {
  code: string;
  name: string;
  count: number;
  owned: number;
}

interface Props {
  sets: SetOption[];
  selectedSet: string;
  onSelectSet: (code: string) => void;
  placeholder?: string;
  className?: string;
  /** Label for the clear-the-filter row, e.g. "All Series". */
  allLabel?: string;
  /** Lowercase plural used in the empty state and the footer count. */
  itemNoun?: string;
  icon?: string;
  /** Off when `code` and `name` are the same string, as they are for stories. */
  showCode?: boolean;
}

function pct(owned: number, count: number) {
  return count > 0 ? Math.round((owned / count) * 100) : 0;
}

export function SearchableSetSelect({
  sets,
  selectedSet,
  onSelectSet,
  placeholder = 'Choose a set…',
  className = '',
  allLabel = 'All Sets',
  itemNoun = 'sets',
  icon = '📦',
  showCode = true,
}: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [coords, setCoords] = useState<{ top: number; left: number; width: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /** How the list was opened, so the effect below knows whether to focus. */
  const openedByTouch = useRef(false);

  const updateCoords = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const isMobile = window.innerWidth < 640;
    const margin = 12;
    const width = isMobile
      ? window.innerWidth - margin * 2
      : Math.min(420, window.innerWidth - margin * 2);
    const left = isMobile
      ? margin
      : Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
    const top = Math.min(rect.bottom + 6, Math.max(margin, window.innerHeight - 160));
    setCoords({ top, left, width });
  }, []);

  const selected = sets.find((s) => s.code === selectedSet);
  const selectedBooster = selected && showCode ? getSetBoosterImage(selected.code) : null;
  const totalCards = sets.reduce((n, s) => n + s.count, 0);
  const totalOwned = sets.reduce((n, s) => n + s.owned, 0);

  const q = query.trim().toLowerCase();
  const filtered = q ? sets.filter((s) => s.code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)) : sets;
  const showAllRow = !q || allLabel.toLowerCase().includes(q);

  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      return;
    }
    updateCoords();
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setIsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    const onViewportChange = () => updateCoords();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);

    /* Focus the search field only when the list was opened with a mouse, where it
       lets you type straight away. Opened with a finger, focusing would summon the
       on-screen keyboard over the very list you just opened — the keyboard belongs
       to the moment you tap the field yourself.
       This reads how the list was actually opened rather than inferring it from a
       media query, which is more direct and stays right on a tablet with a
       trackpad attached. */
    const t = openedByTouch.current ? undefined : setTimeout(() => inputRef.current?.focus(), 50);

    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
      if (t !== undefined) clearTimeout(t);
    };
  }, [isOpen, updateCoords]);

  const pick = (code: string) => {
    onSelectSet(code);
    setIsOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setIsOpen(false);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!q) pick('ALL');
      else if (filtered.length) pick(filtered[0].code);
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const list = popoverRef.current?.querySelector('[data-setlist]');
      list?.scrollBy({ top: e.key === 'ArrowDown' ? 48 : -48, behavior: 'smooth' });
    }
  };

  return (
    <div ref={containerRef} className={`relative ${isOpen ? 'z-50' : 'z-20'} ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        onPointerDown={(e) => {
          openedByTouch.current = e.pointerType === 'touch' || e.pointerType === 'pen';
        }}
        onClick={() => setIsOpen((v) => !v)}
        className={`w-full flex items-center justify-between gap-2 px-3 rounded-xl border text-sm sm:text-xs font-semibold transition-all shadow-sm h-10 sm:h-9 active:scale-98 ${
          isOpen
            ? 'bg-[#252a48] border-[#c8b07b] text-[#dfc792] ring-2 ring-[#c8b07b]/30'
            : selected
              ? 'bg-[#1b2038] border-[#c8b07b]/60 text-[#dfc792] hover:border-[#c8b07b] hover:bg-[#252a48]'
              : 'bg-[#1b2038] border-[#c8b07b]/25 text-slate-300 hover:border-[#c8b07b]/50 hover:bg-[#252a48]/70'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          {selected ? (
            <>
              {selectedBooster && (
                <img
                  src={selectedBooster}
                  alt=""
                  loading="lazy"
                  className="w-4 h-5.5 rounded object-cover border border-[#c8b07b]/40 shrink-0 shadow-xs"
                />
              )}
              {showCode ? (
                <span className="px-1.5 py-0.5 rounded bg-[#c8b07b]/20 border border-[#c8b07b]/40 font-mono text-[10px] text-[#dfc792] font-bold shrink-0">
                  {selected.code}
                </span>
              ) : (
                <span className="text-sm shrink-0">{icon}</span>
              )}
              <span className="truncate font-bold text-slate-100">{selected.name}</span>
              <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-950/60 border border-emerald-500/40 text-emerald-300">
                {pct(selected.owned, selected.count)}%
              </span>
            </>
          ) : (
            <>
              <span className="text-sm shrink-0">{icon}</span>
              <span className="truncate text-slate-300">
                {allLabel} <span className="text-slate-400 text-[11px]">({sets.length})</span>
              </span>
              <span className="shrink-0 text-[10px] text-slate-400 font-medium ml-auto">
                {pct(totalOwned, totalCards)}%
              </span>
            </>
          )}
        </span>
        <span className="flex items-center gap-1 shrink-0 ml-1">
          {selected && (
            <span
              role="button"
              tabIndex={0}
              aria-label={`Clear ${itemNoun} filter`}
              onClick={(e) => {
                e.stopPropagation();
                onSelectSet('ALL');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation();
                  e.preventDefault();
                  onSelectSet('ALL');
                }
              }}
              className="w-5 h-5 sm:w-4 sm:h-4 rounded-full flex items-center justify-center text-slate-400 hover:text-rose-300 hover:bg-rose-950/40 text-xs"
            >
              ✕
            </span>
          )}
          <span className={`transition-transform text-[#c8b07b] text-[10px] ${isOpen ? 'rotate-180 text-[#dfc792]' : ''}`}>
            ▾
          </span>
        </span>
      </button>

      {isOpen && coords && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          className="fixed z-[110] rounded-2xl border border-[#c8b07b]/40 bg-[#1b2038]/95 backdrop-blur-2xl shadow-2xl shadow-black/90 animate-fade-in overflow-hidden"
          style={{ top: coords.top, left: coords.left, width: coords.width, maxHeight: 'min(440px, calc(100dvh - 5rem))' }}
        >
          <div className="p-2.5 border-b border-[#c8b07b]/20 bg-[#131627]/80">
            <div className="relative">
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={placeholder}
                className="w-full pl-9 pr-9 py-2.5 sm:py-2 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 text-sm sm:text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#c8b07b] focus:ring-1 focus:ring-[#c8b07b]/40 min-h-[40px] sm:min-h-[36px]"
              />
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm sm:text-xs">🔍</span>
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 sm:w-5 sm:h-5 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-100 text-xs bg-[#252a48] sm:bg-transparent"
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          <div data-setlist className="max-h-[310px] overflow-y-auto scrollbar-thin p-1.5 space-y-1">
            {showAllRow && (
              <button
                type="button"
                onClick={() => pick('ALL')}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 sm:px-3 sm:py-2.5 rounded-xl text-xs transition-all active:scale-98 ${
                  selectedSet === 'ALL'
                    ? 'bg-[#c8b07b]/20 border border-[#c8b07b]/50 text-[#dfc792] font-bold'
                    : 'hover:bg-[#252a48]/70 text-slate-200'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span className="text-base">{icon}</span>
                  <span className="font-bold">{allLabel}</span>
                </span>
                <div className="flex items-center gap-2.5">
                  <span className="text-xs sm:text-[11px] text-slate-400 font-medium">
                    {totalOwned}/{totalCards} ({pct(totalOwned, totalCards)}%)
                  </span>
                  {selectedSet === 'ALL' && <span className="text-[#dfc792] font-bold">✓</span>}
                </div>
              </button>
            )}

            {filtered.map((s) => {
              const p = pct(s.owned, s.count);
              const isPicked = selectedSet === s.code;
              const boosterImg = showCode ? getSetBoosterImage(s.code) : null;
              return (
                <button
                  key={s.code}
                  type="button"
                  onClick={() => pick(s.code)}
                  className={`w-full flex flex-col gap-1 px-3.5 py-2.5 sm:px-3 sm:py-2 rounded-xl text-xs transition-all text-left group active:scale-98 ${
                    isPicked
                      ? 'bg-[#c8b07b]/20 border border-[#c8b07b]/50 text-[#dfc792]'
                      : 'hover:bg-[#252a48]/70 text-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="flex items-center gap-2 min-w-0">
                      {boosterImg ? (
                        <img
                          src={boosterImg}
                          alt=""
                          loading="lazy"
                          className="w-4 h-5.5 rounded object-cover border border-[#c8b07b]/30 shrink-0 shadow-2xs group-hover:scale-105 transition-transform"
                        />
                      ) : null}
                      {showCode && (
                        <span className="px-1.5 py-0.5 rounded bg-[#131627] border border-[#c8b07b]/30 font-mono text-[10px] text-[#dfc792] font-bold shrink-0">
                          {s.code}
                        </span>
                      )}
                      <span className="truncate font-medium group-hover:text-slate-100">{s.name}</span>
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] font-bold text-slate-400 group-hover:text-slate-200">
                        {s.owned}/{s.count} <span className="text-emerald-400 ml-0.5">{p}%</span>
                      </span>
                      {isPicked && <span className="text-[#dfc792] font-bold">✓</span>}
                    </div>
                  </div>

                  {/* Visual micro progress bar */}
                  <div className="w-full h-1 bg-[#131627] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        p === 100 ? 'bg-emerald-400' : p > 0 ? 'bg-gradient-to-r from-[#b39552] to-[#dfc792]' : 'bg-transparent'
                      }`}
                      style={{ width: `${p}%` }}
                    />
                  </div>
                </button>
              );
            })}

            {!filtered.length && !showAllRow && (
              <div className="px-3 py-8 text-center text-xs text-slate-500">
                No {itemNoun} match “{query}”.
                <button onClick={() => setQuery('')} className="ml-1 text-[#dfc792] hover:underline font-semibold">
                  Clear search
                </button>
              </div>
            )}
          </div>

          <div className="px-3.5 py-2 border-t border-[#c8b07b]/20 bg-[#131627]/60 text-[10px] text-slate-400 flex justify-between items-center">
            <span>Esc to close · Enter to select</span>
            <span className="font-medium text-[#dfc792]">
              {filtered.length} {itemNoun}
            </span>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

