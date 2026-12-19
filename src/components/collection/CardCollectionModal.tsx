import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CONDITIONS,
  FINISH_META,
  INK_STYLES,
  RARITY_STYLES,
  TYPE_ICONS,
  foilPulseDelay,
  isPremiumRarity,
} from '../../constants/lorcana';
import { DEFAULT_COLLECTION_FILTERS, selectActiveCollection, useCollectionStore } from '../../store/collectionStore';
import type { FinishKey, LorcanaCard } from '../../types/card';
import { cardDisplayName, rarityLabel } from '../../types/card';
import type { CardCondition, CollectionFilters } from '../../types/collection';
import { totalCopies } from '../../types/collection';
import { useFoilTilt } from '../../hooks/useFoilTilt';
import { useScrollLock } from '../../hooks/useScrollLock';
import { relatedByStory, relatedBySameName } from '../../utils/cardRelations';
import { handleCardImageError, resolveCardImageUrl } from '../../utils/cardImage';
import { RelatedCardStrip } from './RelatedCardStrip';
import {
  LorcanaInkIcon,
  LorcanaInkwellIcon,
  LorcanaLoreIcon,
  LorcanaRarityIcon,
  LorcanaStrengthIcon,
  LorcanaWillpowerIcon,
} from '../icons/LorcanaIcons';
import { useAuthStore } from '../../store/authStore';
import { usePricingStore, CURRENCY_SYMBOLS } from '../../store/pricingStore';
import { CurrencySelector } from '../common/CurrencySelector';
import { analytics } from '../../utils/analytics';
import { getCardLore } from '../../utils/cardLore';

interface Props {
  card: LorcanaCard;
  onClose: () => void;
}

/**
 * The finishes to show steppers for: the ones this card is printed in, plus any
 * finish that already holds a count. That second half means a wrong entry in the
 * finish rule table can never hide a collector's existing data.
 */
function visibleFinishes(card: LorcanaCard, variants: Record<string, number | undefined>): FinishKey[] {
  const list = [...card.finishes];
  for (const key of Object.keys(FINISH_META) as FinishKey[]) {
    if (!list.includes(key) && (variants[key] ?? 0) > 0) list.push(key);
  }
  return list;
}

export function CardCollectionModal({ card: initialCard, onClose }: Props) {
  const [card, setCard] = useState(initialCard);
  const [showZoom, setShowZoom] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  /* Held for the whole modal, so it covers the fullscreen viewer this opens on
     top of itself too. */
  useScrollLock();

  const entry = useCollectionStore((s) => selectActiveCollection(s)?.cards[card.id]);
  const setFinishCount = useCollectionStore((s) => s.setFinishCount);
  const incrementFinish = useCollectionStore((s) => s.incrementFinish);
  const decrementFinish = useCollectionStore((s) => s.decrementFinish);
  const toggleWishlist = useCollectionStore((s) => s.toggleWishlist);
  const setCardDetails = useCollectionStore((s) => s.setCardDetails);
  const clearCard = useCollectionStore((s) => s.clearCard);
  const setFilters = useCollectionStore((s) => s.setFilters);
  const showFullColor = useCollectionStore((s) => s.filters.showFullColor);

  const user = useAuthStore((s) => s.user);
  const marketPrice = usePricingStore((s) => s.getCardMarketPrice(card.id));
  const userPrice = usePricingStore((s) => s.getCardUserPrice(card.id));
  const setUserPrice = usePricingStore((s) => s.setUserPrice);
  const currency = usePricingStore((s) => s.currency);
  const formatPrice = usePricingStore((s) => s.formatPrice);
  const calculateCardTotalValue = usePricingStore((s) => s.calculateCardTotalValue);
  const logCardSaleTransaction = usePricingStore((s) => s.logCardSaleTransaction);

  const cardLore = useMemo(() => getCardLore(card), [card]);

  const [costInput, setCostInput] = useState<string>('');
  const [sellInput, setSellInput] = useState<string>('');
  const [isGraded, setIsGraded] = useState<boolean>(false);
  const [gradingCompany, setGradingCompany] = useState<'PSA' | 'BGS' | 'CGC' | 'OTHER' | 'RAW'>('PSA');
  const [grade, setGrade] = useState<string>('10');

  // Recent Sales & Quick Log state
  const [showSalesFeed, setShowSalesFeed] = useState<boolean>(false);
  const [showLogSaleForm, setShowLogSaleForm] = useState<boolean>(false);
  const [newSalePrice, setNewSalePrice] = useState<string>('');
  const [newSaleDate, setNewSaleDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [newSaleCondition, setNewSaleCondition] = useState<'NM' | 'LP' | 'MP' | 'HP' | 'Foil' | 'PSA 10' | 'PSA 9' | 'BGS 9.5' | 'Raw'>('NM');
  const [newSaleSource, setNewSaleSource] = useState<'TCGplayer' | 'eBay' | 'Cardmarket' | 'Local Market' | 'Other'>('TCGplayer');
  const [newSaleNotes, setNewSaleNotes] = useState<string>('');
  const [isSavingSale, setIsSavingSale] = useState<boolean>(false);

  const handleQuickLogSale = async (e: React.FormEvent) => {
    e.preventDefault();
    const priceNum = parseFloat(newSalePrice);
    if (isNaN(priceNum) || priceNum <= 0) return;
    setIsSavingSale(true);
    try {
      await logCardSaleTransaction(card.id, {
        date: newSaleDate || new Date().toISOString().split('T')[0],
        price: priceNum,
        condition: newSaleCondition,
        source: newSaleSource,
        notes: newSaleNotes.trim() || undefined,
      });
      setNewSalePrice('');
      setNewSaleNotes('');
      setShowLogSaleForm(false);
      setShowSalesFeed(true);
    } finally {
      setIsSavingSale(false);
    }
  };

  useEffect(() => {
    setCostInput(userPrice?.costPrice !== null && userPrice?.costPrice !== undefined ? String(userPrice.costPrice) : '');
    setSellInput(userPrice?.sellPrice !== null && userPrice?.sellPrice !== undefined ? String(userPrice.sellPrice) : '');
    setIsGraded(!!userPrice?.isGraded);
    setGradingCompany(userPrice?.gradingCompany || 'PSA');
    setGrade(userPrice?.grade || '10');
  }, [userPrice, card.id]);

  const handleUpdateCost = (val: string) => {
    setCostInput(val);
    const cost = val.trim() === '' ? null : parseFloat(val);
    const sell = sellInput.trim() === '' ? null : parseFloat(sellInput);
    void setUserPrice(
      card.id,
      {
        costPrice: isNaN(Number(cost)) ? null : cost,
        sellPrice: isNaN(Number(sell)) ? null : sell,
        isGraded,
        gradingCompany,
        grade,
      },
      user?.uid
    );
  };

  const handleUpdateSell = (val: string) => {
    setSellInput(val);
    const cost = costInput.trim() === '' ? null : parseFloat(costInput);
    const sell = val.trim() === '' ? null : parseFloat(val);
    void setUserPrice(
      card.id,
      {
        costPrice: isNaN(Number(cost)) ? null : cost,
        sellPrice: isNaN(Number(sell)) ? null : sell,
        isGraded,
        gradingCompany,
        grade,
      },
      user?.uid
    );
  };

  const handleUpdateGrading = (newIsGraded: boolean, newCompany: 'PSA' | 'BGS' | 'CGC' | 'OTHER' | 'RAW', newGrade: string) => {
    setIsGraded(newIsGraded);
    setGradingCompany(newCompany);
    setGrade(newGrade);
    const cost = costInput.trim() === '' ? null : parseFloat(costInput);
    const sell = sellInput.trim() === '' ? null : parseFloat(sellInput);
    void setUserPrice(
      card.id,
      {
        costPrice: isNaN(Number(cost)) ? null : cost,
        sellPrice: isNaN(Number(sell)) ? null : sell,
        isGraded: newIsGraded,
        gradingCompany: newCompany,
        grade: newGrade,
      },
      user?.uid
    );
  };

  const sameName = useMemo(() => relatedBySameName(card), [card]);
  const sameStory = useMemo(() => relatedByStory(card), [card]);

  const sameNameTitle = card.types.includes('Character') ? 'Same Character in Other Sets' : 'Cards With This Name';

  const goToCard = (next: LorcanaCard) => {
    setCard(next);
    setShowZoom(false);
    scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const seeAll = (patch: Partial<CollectionFilters>) => {
    setFilters({ ...DEFAULT_COLLECTION_FILTERS, showFullColor, ...patch });
    onClose();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const variants = entry?.variants ?? {};
  const count = totalCopies(variants);
  const finishes = visibleFinishes(card, variants);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showZoom) setShowZoom(false);
      else onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, showZoom]);

  const imageUrl = resolveCardImageUrl(card.setCode, card.collectorNumber, true);
  const showSheen = isPremiumRarity(card.rarity);
  const isFoil =
    showSheen ||
    card.rarity === 'Legendary' ||
    (variants.foil ?? 0) > 0 ||
    (card.finishes.length === 1 && card.finishes[0] === 'foil');
  /* Gyro only here, on a card being looked at on its own — sixty grid tiles
     tilting in unison every time the phone moves is motion sickness, not depth. */
  const tilt = useFoilTilt<HTMLButtonElement>(showSheen, { gyro: true });

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-fade-in"
      style={{
        paddingTop: 'max(0.75rem, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))',
        paddingLeft: 'max(0.75rem, env(safe-area-inset-left, 0px))',
        paddingRight: 'max(0.75rem, env(safe-area-inset-right, 0px))',
      }}
      onClick={onClose}
    >
      <div
        ref={scrollRef}
        data-testid="card-detail"
        data-card-id={card.id}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[92vh] overflow-y-auto overscroll-contain scrollbar-thin rounded-3xl border border-[#c8b07b]/40 bg-[#131627]/95 backdrop-blur-2xl shadow-2xl shadow-black/90"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 p-4 sm:p-6">
          {/* Image Column */}
          <div className="md:col-span-5 space-y-3">
            <button
              type="button"
              data-testid={isFoil ? 'card-foil-3d' : undefined}
              onClick={() => setShowZoom(true)}
              ref={tilt.ref}
              onPointerMove={showSheen ? tilt.onPointerMove : undefined}
              onPointerLeave={showSheen ? tilt.onPointerLeave : undefined}
              className={`relative block w-full ${
                card.layout === 'landscape' ? 'aspect-[3.5/2.5]' : 'aspect-[2.5/3.5]'
              } rounded-2xl overflow-hidden border bg-[#1b2038] group ${
                showSheen
                  ? 'foil-3d border-[#dfc792]/50 hover:border-[#dfc792]'
                  : 'border-[#c8b07b]/30 hover:border-[#c8b07b] transition-all shadow-xl shadow-black/50'
              }`}
            >
              <img
                src={imageUrl}
                alt={cardDisplayName(card)}
                onError={(e) => handleCardImageError(e, card.setCode, card.collectorNumber)}
                className="w-full h-full object-contain transition-transform duration-300 group-hover:scale-[1.02]"
              />
              {showSheen && (
                <>
                  {/* The stagger sits on this layer, not on the tilt target: custom
                      properties inherit down through the wrappers, animation-delay
                      does not. */}
                  <div
                    className="foil-holo"
                    aria-hidden="true"
                    style={{ animationDelay: `${foilPulseDelay(card.id)}s` }}
                  />
                </>
              )}
            </button>
            {/* iOS 13+ will only open the motion permission prompt from a user
                gesture, so the tilt needs a button rather than an effect.
                Android starts on its own and never renders this. */}
            {showSheen && tilt.gyro.needsGesture && (
              <button
                type="button"
                onClick={tilt.gyro.enable}
                className="w-full py-2 rounded-xl border border-[#dfc792]/40 bg-[#dfc792]/10 text-xs font-bold text-[#dfc792] hover:bg-[#dfc792]/20 transition-all flex items-center justify-center gap-1.5"
              >
                <span>✨</span>
                <span>Tilt your phone to catch the foil</span>
              </button>
            )}
            {showSheen && tilt.gyro.status === 'denied' && (
              <p className="text-[10px] text-slate-400 text-center">
                Motion access was declined — the foil still shifts, just without the tilt.
              </p>
            )}

            <button
              type="button"
              onClick={() => setShowZoom(true)}
              className="w-full py-2 rounded-xl border border-[#c8b07b]/30 bg-[#1b2038]/80 hover:bg-[#252a48] text-xs font-bold text-slate-200 hover:text-[#dfc792] transition-all flex items-center justify-center gap-1.5"
            >
              <span>🔍</span>
              <span>View Fullscreen Artwork</span>
            </button>
            <p className="text-[11px] text-slate-400 text-center font-mono font-medium">
              {card.setName} · {card.setCode}·{card.collectorNumber}
            </p>
          </div>

          {/* Details Column */}
          <div className="md:col-span-7 space-y-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded-md bg-[#1b2038] border border-[#c8b07b]/30 font-mono text-[10px] text-[#dfc792] font-bold">
                    {card.setCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => seeAll({ selectedStory: card.story })}
                    title={`Show every card from ${card.story}`}
                    className="px-2 py-0.5 rounded-md bg-[#1b2038] border border-sky-500/40 text-[10px] text-sky-200 hover:border-sky-400 hover:bg-sky-900/40 font-semibold transition-colors"
                  >
                    🎬 {card.story}
                  </button>
                  <span className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-[#1b2038] border border-[#c8b07b]/20 font-bold ${RARITY_STYLES[card.rarity]}`}>
                    <LorcanaRarityIcon rarity={card.rarity} className="w-3.5 h-3.5 shrink-0" />
                    {rarityLabel(card.rarity)}
                  </span>
                  {card.types.map((t) => (
                    <span key={t} className="text-[10px] text-slate-300 font-medium px-1.5 py-0.5 rounded bg-[#1b2038]">
                      {TYPE_ICONS[t] ?? ''} {t}
                    </span>
                  ))}
                </div>
                <h2 className="text-xl font-extrabold text-slate-100 leading-tight">{card.name}</h2>
                {card.version && <p className="text-sm font-medium text-[#dfc792] italic">{card.version}</p>}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    analytics.trackWishlist(card.name, card.setCode, !entry?.isWishlist);
                    toggleWishlist(card.id);
                  }}
                  aria-label="Toggle wishlist"
                  className={`w-9 h-9 rounded-xl text-base transition-all flex items-center justify-center ${
                    entry?.isWishlist
                      ? 'bg-gradient-to-tr from-[#dfc792] to-[#c8b07b] text-[#131627] shadow-md shadow-[#c8b07b]/40 font-bold'
                      : 'bg-[#1b2038] border border-[#c8b07b]/30 text-slate-400 hover:text-[#dfc792] hover:bg-[#252a48]'
                  }`}
                >
                  ★
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close"
                  className="w-9 h-9 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 text-slate-400 hover:text-slate-100 hover:bg-[#252a48] flex items-center justify-center font-bold"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Stat Strip */}
            <div className="flex flex-wrap items-center gap-1.5">
              {card.inks.map((ink) => (
                <span
                  key={ink}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${INK_STYLES[ink].activeChip}`}
                >
                  <LorcanaInkIcon ink={ink} className="w-3.5 h-3.5 shrink-0" />
                  {ink}
                </span>
              ))}
              {card.cost !== null && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1b2038] border border-[#c8b07b]/20 text-[11px] font-bold text-slate-200">
                  <LorcanaInkwellIcon inkable={card.inkwell} className="w-3.5 h-3.5 shrink-0" />
                  Cost {card.cost} {card.inkwell ? '(Inkable)' : '(Uninkable)'}
                </span>
              )}
              {card.strength !== null && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1b2038] border border-[#c8b07b]/20 text-[11px] font-bold text-amber-200">
                  <LorcanaStrengthIcon className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                  {card.strength} Strength
                </span>
              )}
              {card.willpower !== null && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1b2038] border border-[#c8b07b]/20 text-[11px] font-bold text-slate-200">
                  <LorcanaWillpowerIcon className="w-3.5 h-3.5 shrink-0 text-slate-300" />
                  {card.willpower} Willpower
                </span>
              )}
              {card.lore !== null && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1b2038] border border-[#c8b07b]/40 text-[11px] font-bold text-[#dfc792]">
                  <LorcanaLoreIcon className="w-3.5 h-3.5 shrink-0 text-[#dfc792]" />
                  {card.lore} Lore
                </span>
              )}
              {card.moveCost !== null && (
                <span className="px-2.5 py-1 rounded-lg bg-[#1b2038] border border-[#c8b07b]/20 text-[11px] font-bold text-slate-200">
                  Move {card.moveCost}
                </span>
              )}
            </div>

            {!!card.classifications.length && (
              <p className="text-xs text-slate-400 font-medium">{card.classifications.join(' · ')}</p>
            )}

            {card.text && (
              <p className="text-xs leading-relaxed text-slate-200 bg-[#1b2038]/80 border border-[#c8b07b]/25 rounded-xl p-3 whitespace-pre-wrap shadow-inner font-normal">
                {card.text}
              </p>
            )}

            {/* Lore & Story Origin (Talingchan-style Dual Boxes) */}
            <div
              data-testid="card-detail-lore"
              className="bg-gradient-to-br from-amber-950/45 via-[#1b192b] to-rose-950/35 p-3.5 rounded-xl border border-amber-500/35 space-y-1.5"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300">
                <svg
                  className="w-3.5 h-3.5 shrink-0 text-amber-400"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                </svg>
                <span>ที่มาเรื่องราว Disney &amp; เกร็ดการ์ด Lorcana:</span>
              </div>
              <p className="text-xs leading-relaxed text-amber-100/90 whitespace-pre-wrap">
                {cardLore.lore}
              </p>
            </div>

            <div
              data-testid="card-detail-flavor-text"
              className="bg-slate-900/75 p-3 rounded-xl border border-slate-700/70 flex items-start gap-2.5"
            >
              <svg
                className="w-4 h-4 shrink-0 text-amber-400/70 mt-0.5"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M4.583 17.321C3.553 16.227 3 15 3 13.011c0-3.5 2.457-6.637 6.03-8.188l.893 1.378c-3.335 1.804-3.987 4.145-4.247 5.621.537-.278 1.24-.375 1.929-.311 1.804.167 3.226 1.648 3.226 3.489a3.5 3.5 0 0 1-3.5 3.5c-1.073 0-2.099-.49-2.748-1.179zm10 0C13.553 16.227 13 15 13 13.011c0-3.5 2.457-6.637 6.03-8.188l.893 1.378c-3.335 1.804-3.987 4.145-4.247 5.621.537-.278 1.24-.375 1.929-.311 1.804.167 3.226 1.648 3.226 3.489a3.5 3.5 0 0 1-3.5 3.5c-1.073 0-2.099-.49-2.748-1.179z" />
              </svg>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {cardLore.isOfficialFlavor ? 'คำโปรยบนการ์ด' : 'คำคมประจำเรื่อง'}
                  </span>
                </div>
                <p className="text-xs italic leading-relaxed text-slate-300">
                  {cardLore.flavorText}
                </p>
              </div>
            </div>

            {/* Finish Counters */}
            <div className="space-y-2.5 pt-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Copies in Binder</p>
              {finishes.map((finish) => {
                const meta = FINISH_META[finish];
                const value = variants[finish] ?? 0;
                return (
                  <div
                    key={finish}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#1b2038] border border-[#c8b07b]/25 shadow-sm"
                  >
                    <div className="min-w-0">
                      <p className={`text-xs sm:text-sm font-bold ${meta.color}`}>
                        {meta.icon} {meta.label} Printing
                      </p>
                      <p className="text-[10px] sm:text-xs text-slate-400 truncate">{meta.description}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        aria-label={`Remove one ${meta.label}`}
                        onClick={() => {
                          analytics.trackCardRemoved(card.name, card.setCode, finish, Math.max(0, value - 1));
                          decrementFinish(card.id, finish);
                        }}
                        className="w-11 h-11 sm:w-9 sm:h-9 rounded-xl bg-[#252a48] hover:bg-[#2e3459] text-slate-100 text-xl sm:text-base font-black transition-all active:scale-90 border border-[#c8b07b]/20 flex items-center justify-center"
                      >
                        −
                      </button>
                      <input
                        type="number"
                        min={0}
                        max={999}
                        value={value}
                        onChange={(e) => {
                          const n = Math.max(0, Number(e.target.value));
                          analytics.trackCardAdded(card.name, card.setCode, finish, n);
                          setFinishCount(card.id, finish, n);
                        }}
                        className="w-14 h-11 sm:h-9 text-center rounded-xl bg-[#131627] border border-[#c8b07b]/30 text-base sm:text-sm font-bold text-slate-100 focus:outline-none focus:border-[#c8b07b]"
                      />
                      <button
                        type="button"
                        aria-label={`Add one ${meta.label}`}
                        onClick={() => {
                          analytics.trackCardAdded(card.name, card.setCode, finish, value + 1);
                          incrementFinish(card.id, finish);
                        }}
                        className="w-11 h-11 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-r from-[#dfc792] via-[#c8b07b] to-[#b39552] hover:brightness-110 text-[#131627] text-xl sm:text-base font-black transition-all shadow-md shadow-[#c8b07b]/20 active:scale-90 flex items-center justify-center"
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pricing & Valuation Section */}
            <div className="p-3.5 rounded-2xl bg-gradient-to-br from-[#1b2038] to-[#14182b] border border-[#c8b07b]/30 space-y-3 shadow-md">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm shrink-0">💎</span>
                  <span className="text-xs font-black uppercase tracking-wider text-[#dfc792]">Market Price & Valuation</span>
                </div>
                <CurrencySelector variant="tabs" />
              </div>

              {/* Market Reference Row (Regular, Foil, PSA 10, Last Sold) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="p-2 rounded-xl bg-[#131627]/80 border border-[#c8b07b]/15">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block truncate">Regular</span>
                  <span className="text-xs sm:text-sm font-extrabold text-slate-100 mt-0.5 block truncate">
                    {marketPrice?.regular !== null && marketPrice?.regular !== undefined
                      ? formatPrice(marketPrice.regular, currency)
                      : '—'}
                  </span>
                </div>
                <div className="p-2 rounded-xl bg-[#131627]/80 border border-[#c8b07b]/15">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#dfc792] block truncate">✨ Foil</span>
                  <span className="text-xs sm:text-sm font-extrabold text-[#dfc792] mt-0.5 block truncate">
                    {marketPrice?.foil !== null && marketPrice?.foil !== undefined
                      ? formatPrice(marketPrice.foil, currency)
                      : '—'}
                  </span>
                </div>
                <div className="p-2 rounded-xl bg-gradient-to-b from-[#1b2038] to-[#131627] border border-amber-400/30">
                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-300 block truncate">🏆 PSA 10</span>
                  <span className="text-xs sm:text-sm font-black text-amber-300 mt-0.5 block truncate">
                    {marketPrice?.psa10 !== null && marketPrice?.psa10 !== undefined
                      ? formatPrice(marketPrice.psa10, currency)
                      : '—'}
                  </span>
                </div>
                <div className="p-2 rounded-xl bg-[#131627]/80 border border-emerald-500/20">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 block truncate">📉 Last Sold</span>
                  <span className="text-xs sm:text-sm font-extrabold text-emerald-300 mt-0.5 block truncate">
                    {marketPrice?.lastSold !== null && marketPrice?.lastSold !== undefined
                      ? formatPrice(marketPrice.lastSold, currency)
                      : '—'}
                  </span>
                  {marketPrice?.lastSoldDate && (
                    <span className="text-[9px] text-slate-400 block truncate">{marketPrice.lastSoldDate}</span>
                  )}
                </div>
              </div>

              {/* Direct 1-Click Verification Links */}
              <div className="pt-2 border-t border-[#c8b07b]/15 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1">
                    <span>🔗</span> Verify Real Market Sales
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowSalesFeed(!showSalesFeed)}
                    className="text-[10px] font-bold text-[#dfc792] hover:underline flex items-center gap-1"
                  >
                    <span>📈 Sales History ({marketPrice?.recentSales?.length ?? 0})</span>
                    <span>{showSalesFeed ? '▲' : '▼'}</span>
                  </button>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-1.5 text-[11px]">
                  <a
                    href={`https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(`disney lorcana ${card.name} ${card.version || ''} ${card.collectorNumber}/${card.setCode}`)}&LH_Sold=1&LH_Complete=1&_sop=12`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2 py-1.5 rounded-lg bg-[#131627] hover:bg-[#1f243f] border border-amber-500/30 text-amber-300 font-bold text-center flex items-center justify-center gap-1 transition-all hover:scale-[1.02]"
                    title="View real completed/sold listings on eBay"
                  >
                    <span>🏷️</span> eBay Sold
                  </a>
                  <a
                    href={`https://www.tcgplayer.com/search/disney-lorcana/product?q=${encodeURIComponent(`${card.name} ${card.version || ''}`)}&productLineName=disney-lorcana`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2 py-1.5 rounded-lg bg-[#131627] hover:bg-[#1f243f] border border-sky-500/30 text-sky-300 font-bold text-center flex items-center justify-center gap-1 transition-all hover:scale-[1.02]"
                    title="View active market & sales on TCGplayer"
                  >
                    <span>🛒</span> TCGplayer
                  </a>
                  <a
                    href={`https://www.pricecharting.com/search-products?type=prices&q=${encodeURIComponent(`lorcana ${card.name} ${card.version || ''}`)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2 py-1.5 rounded-lg bg-[#131627] hover:bg-[#1f243f] border border-emerald-500/30 text-emerald-300 font-bold text-center flex items-center justify-center gap-1 transition-all hover:scale-[1.02]"
                    title="Check price history on PriceCharting"
                  >
                    <span>📊</span> PriceChart
                  </a>
                  <a
                    href={`https://www.cardmarket.com/en/Lorcana/Products/Search?searchString=${encodeURIComponent(card.name)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2 py-1.5 rounded-lg bg-[#131627] hover:bg-[#1f243f] border border-purple-500/30 text-purple-300 font-bold text-center flex items-center justify-center gap-1 transition-all hover:scale-[1.02]"
                    title="Check European card market prices"
                  >
                    <span>🇪🇺</span> Cardmarket
                  </a>
                </div>
              </div>

              {/* Collapsible Sales Transaction History Feed */}
              {showSalesFeed && (
                <div className="p-3 rounded-xl bg-[#131627]/90 border border-slate-700/70 space-y-2.5 animate-fade-in text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-200 flex items-center gap-1.5">
                      <span>📉</span> Recent Completed Transactions
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowLogSaleForm(!showLogSaleForm)}
                      className="px-2 py-0.5 rounded-md bg-[#1b2038] hover:bg-[#252c4d] border border-[#c8b07b]/40 text-[#dfc792] text-[10px] font-bold transition-all"
                    >
                      {showLogSaleForm ? '✕ Cancel' : '+ Log Sale'}
                    </button>
                  </div>

                  {/* Inline Form to Log Sale */}
                  {showLogSaleForm && (
                    <form onSubmit={handleQuickLogSale} className="p-2.5 rounded-lg bg-[#1b2038] border border-[#c8b07b]/30 space-y-2">
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-1.5">
                        <label className="block">
                          <span className="text-[9px] text-slate-400">Sold Price (USD $)</span>
                          <input
                            type="number"
                            step="any"
                            min={0.01}
                            required
                            value={newSalePrice}
                            onChange={(e) => setNewSalePrice(e.target.value)}
                            placeholder="e.g. 25.50"
                            className="mt-0.5 w-full px-2 py-1 rounded bg-[#131627] border border-slate-700 text-xs font-mono text-slate-100 focus:outline-none"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[9px] text-slate-400">Date</span>
                          <input
                            type="date"
                            required
                            value={newSaleDate}
                            onChange={(e) => setNewSaleDate(e.target.value)}
                            className="mt-0.5 w-full px-2 py-1 rounded bg-[#131627] border border-slate-700 text-xs font-mono text-slate-100 focus:outline-none"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[9px] text-slate-400">Condition</span>
                          <select
                            value={newSaleCondition}
                            onChange={(e) => setNewSaleCondition(e.target.value as any)}
                            className="mt-0.5 w-full px-1.5 py-1 rounded bg-[#131627] border border-slate-700 text-xs text-slate-100 focus:outline-none"
                          >
                            <option value="NM">Near Mint</option>
                            <option value="Foil">Foil</option>
                            <option value="PSA 10">PSA 10</option>
                            <option value="PSA 9">PSA 9</option>
                            <option value="BGS 9.5">BGS 9.5</option>
                            <option value="LP">Lightly Played</option>
                            <option value="Raw">Raw</option>
                          </select>
                        </label>
                        <label className="block">
                          <span className="text-[9px] text-slate-400">Source</span>
                          <select
                            value={newSaleSource}
                            onChange={(e) => setNewSaleSource(e.target.value as any)}
                            className="mt-0.5 w-full px-1.5 py-1 rounded bg-[#131627] border border-slate-700 text-xs text-slate-100 focus:outline-none"
                          >
                            <option value="TCGplayer">TCGplayer</option>
                            <option value="eBay">eBay Sold</option>
                            <option value="Cardmarket">Cardmarket</option>
                            <option value="Local Market">Local (TH)</option>
                            <option value="Other">Other</option>
                          </select>
                        </label>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={newSaleNotes}
                          onChange={(e) => setNewSaleNotes(e.target.value)}
                          placeholder="Optional notes (e.g. FB group transaction, mint condition)"
                          className="flex-1 min-w-0 px-2 py-1 rounded bg-[#131627] border border-slate-700 text-xs text-slate-200 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={isSavingSale}
                          className="shrink-0 whitespace-nowrap px-3 py-1 rounded bg-[#c8b07b] hover:bg-[#dfc792] text-[#131627] text-xs font-bold transition-all disabled:opacity-50"
                        >
                          {isSavingSale ? 'Saving...' : 'Add Sale'}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Transactions Table */}
                  {marketPrice?.recentSales && marketPrice.recentSales.length > 0 ? (
                    <div className="max-h-40 overflow-y-auto divide-y divide-slate-800 rounded-lg bg-[#0d0f1b] border border-slate-800">
                      {marketPrice.recentSales.map((sale) => (
                        <div key={sale.id} className="p-2 flex items-center justify-between gap-2 hover:bg-slate-900/60 transition-colors">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-slate-400">
                              {sale.date}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-500/30 text-[10px] font-bold text-amber-300">
                              {sale.condition}
                            </span>
                            <span className="text-[10px] text-slate-400 truncate">
                              via <span className="text-slate-300 font-semibold">{sale.source}</span>
                              {sale.notes ? ` · ${sale.notes}` : ''}
                            </span>
                          </div>
                          <div className="font-mono font-bold text-emerald-400 text-xs shrink-0">
                            {formatPrice(sale.price, currency)}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-400 italic text-center py-2">
                      No recorded sales yet. Use the links above to view live market transactions.
                    </p>
                  )}
                </div>
              )}

              {/* User Custom Prices (Purchase Cost / Valuation / Graded) */}
              <div className="pt-2 border-t border-[#c8b07b]/15 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300">My Custom Pricing</span>
                  {count > 0 && (() => {
                    const regCount = variants.normal ?? 0;
                    const foilCount = variants.foil ?? 0;
                    const summary = calculateCardTotalValue(card.id, regCount, foilCount);
                    return (
                      <span className="text-[10px] font-semibold text-[#dfc792]">
                        Total Value: {formatPrice(summary.marketUSD, currency)}
                      </span>
                    );
                  })()}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-[10px] text-slate-400">My Purchase Cost ({CURRENCY_SYMBOLS[currency] || '$'})</span>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      value={costInput}
                      onChange={(e) => handleUpdateCost(e.target.value)}
                      placeholder="e.g. 150"
                      className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-[#131627] border border-[#c8b07b]/30 text-xs font-semibold text-slate-200 focus:outline-none focus:border-[#c8b07b]"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] text-slate-400">My Target Price ({CURRENCY_SYMBOLS[currency] || '$'})</span>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      value={sellInput}
                      onChange={(e) => handleUpdateSell(e.target.value)}
                      placeholder="e.g. 300"
                      className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-[#131627] border border-[#c8b07b]/30 text-xs font-semibold text-slate-200 focus:outline-none focus:border-[#c8b07b]"
                    />
                  </label>
                </div>

                {/* Graded Slab Details */}
                <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={isGraded}
                      onChange={(e) => handleUpdateGrading(e.target.checked, gradingCompany, grade)}
                      className="rounded border-[#c8b07b]/40 text-[#c8b07b] focus:ring-0 bg-[#131627]"
                    />
                    <span className="text-[11px] font-bold text-amber-300">🏆 Graded Slab</span>
                  </label>

                  {isGraded && (
                    <div className="flex items-center gap-1.5">
                      <select
                        value={gradingCompany}
                        onChange={(e) =>
                          handleUpdateGrading(
                            isGraded,
                            e.target.value as 'PSA' | 'BGS' | 'CGC' | 'OTHER' | 'RAW',
                            grade
                          )
                        }
                        className="px-2 py-1 rounded-lg bg-[#131627] border border-[#c8b07b]/30 text-[10px] font-bold text-slate-200 focus:outline-none"
                      >
                        <option value="PSA">PSA</option>
                        <option value="BGS">BGS</option>
                        <option value="CGC">CGC</option>
                        <option value="OTHER">Other</option>
                      </select>
                      <select
                        value={grade}
                        onChange={(e) => handleUpdateGrading(isGraded, gradingCompany, e.target.value)}
                        className="px-2 py-1 rounded-lg bg-[#131627] border border-[#c8b07b]/30 text-[10px] font-bold text-amber-300 focus:outline-none"
                      >
                        <option value="10">Gem Mint 10</option>
                        <option value="9.5">Mint+ 9.5</option>
                        <option value="9">Mint 9</option>
                        <option value="8.5">NM-MT+ 8.5</option>
                        <option value="8">NM-MT 8</option>
                      </select>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Condition + Note */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Card Condition</span>
                <select
                  value={entry?.condition ?? ''}
                  onChange={(e) =>
                    setCardDetails(card.id, { condition: (e.target.value || undefined) as CardCondition })
                  }
                  className="mt-1 w-full px-3 py-2.5 sm:py-2 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 text-sm sm:text-xs text-slate-200 focus:outline-none focus:border-[#c8b07b] min-h-[42px] sm:min-h-[38px]"
                >
                  <option value="">— Select Condition —</option>
                  {CONDITIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Personal Note</span>
                <input
                  value={entry?.note ?? ''}
                  onChange={(e) => setCardDetails(card.id, { note: e.target.value })}
                  placeholder="Graded, signed, deck slot…"
                  className="mt-1 w-full px-3 py-2.5 sm:py-2 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 text-sm sm:text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-[#c8b07b] min-h-[42px] sm:min-h-[38px]"
                />
              </label>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#c8b07b]/15">
              <button
                type="button"
                disabled={!entry}
                onClick={() => {
                  if (window.confirm(`Remove ${cardDisplayName(card)} from this binder?`)) {
                    clearCard(card.id);
                    onClose();
                  }
                }}
                className="px-3.5 py-2.5 sm:px-3 sm:py-1.5 rounded-xl text-xs font-bold text-rose-300 border border-rose-900/60 hover:bg-rose-950/50 disabled:opacity-30 disabled:hover:bg-transparent transition-colors min-h-[40px] sm:min-h-[34px]"
              >
                Remove from Binder
              </button>
              <span className="text-xs sm:text-[11px] text-slate-400 font-medium">
                {count > 0 ? `${count} cop${count === 1 ? 'y' : 'ies'} · saved` : 'Auto-saved'}
              </span>
            </div>
          </div>
        </div>

        {/* Related Cards */}
        {(sameName.length > 0 || sameStory.length > 0) && (
          <div
            data-testid="related-cards-strip"
            className="border-t border-[#c8b07b]/20 px-4 sm:px-6 py-4 space-y-4 bg-[#1b2038]/50"
          >
            <RelatedCardStrip
              title={sameNameTitle}
              cards={sameName}
              onSelect={goToCard}
              onSeeAll={() => seeAll({ selectedCharacter: card.name })}
            />
            <RelatedCardStrip
              title={`Same Series — ${card.story}`}
              cards={sameStory}
              onSelect={goToCard}
              onSeeAll={() => seeAll({ selectedStory: card.story })}
            />
          </div>
        )}
      </div>

      {showZoom &&
        createPortal(
          <div
            /* touch-none: without it a drag here is handed to the page behind and
               scrolls the grid, since this overlay has nothing to scroll itself. */
            data-testid="artwork-fullscreen"
            className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/95 backdrop-blur-xl animate-fade-in touch-none overscroll-none"
            /* stopPropagation matters more than it looks: this is a portal, and a
               portal's events bubble through the React tree, not the DOM tree. So
               without it the click reaches the detail modal's own backdrop
               onClick={onClose} and leaving fullscreen drops you all the way back
               to the grid. */
            onClick={(e) => {
              e.stopPropagation();
              setShowZoom(false);
            }}
          >
            <img
              src={imageUrl}
              alt={cardDisplayName(card)}
              onError={(e) => handleCardImageError(e, card.setCode, card.collectorNumber)}
              className="max-w-full max-h-full object-contain rounded-2xl shadow-2xl shadow-black"
            />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowZoom(false);
              }}
              aria-label="Close fullscreen"
              className="absolute w-10 h-10 rounded-full bg-slate-800/90 text-slate-100 text-lg flex items-center justify-center hover:bg-slate-700"
              style={{
                top: 'max(1rem, env(safe-area-inset-top, 0px))',
                right: 'max(1rem, env(safe-area-inset-right, 0px))',
              }}
            >
              ✕
            </button>
          </div>,
          document.body
        )}
    </div>,
    document.body
  );
}
