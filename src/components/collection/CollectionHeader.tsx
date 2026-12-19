import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../../store/authStore';
import { selectActiveCollection, useCollectionStore } from '../../store/collectionStore';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import type { CollectionStats } from '../../types/collection';
import { isFirebaseConfigured } from '../../utils/firebase';
import { APP_VERSION } from '../../constants/version';
import { OTAUpdateButton } from '../common/OTAUpdateButton';
import { CurrencySelector } from '../common/CurrencySelector';
import { FleetAppSwitcher } from '../common/FleetAppSwitcher';

const ProfileManagerModal = lazy(() =>
  import('./ProfileManagerModal').then((m) => ({ default: m.ProfileManagerModal }))
);
const CollectionBackupModal = lazy(() =>
  import('./CollectionBackupModal').then((m) => ({ default: m.CollectionBackupModal }))
);
const CollectionTextImportModal = lazy(() =>
  import('./CollectionTextImportModal').then((m) => ({ default: m.CollectionTextImportModal }))
);
const PWAInstallModal = lazy(() =>
  import('../common/PWAInstallModal').then((m) => ({ default: m.PWAInstallModal }))
);
const ShareCollectionModal = lazy(() =>
  import('./ShareCollectionModal').then((m) => ({ default: m.ShareCollectionModal }))
);
const SetProgressModal = lazy(() =>
  import('./SetProgressModal').then((m) => ({ default: m.SetProgressModal }))
);
const CardCameraScannerModal = lazy(() =>
  import('./CardCameraScannerModal').then((m) => ({ default: m.CardCameraScannerModal }))
);

function getSyncBadge(status: string, hasUser: boolean) {
  const currentStatus = hasUser ? status : 'idle';
  switch (currentStatus) {
    case 'syncing':
      return { text: `Syncing · v${APP_VERSION}`, className: 'bg-sky-950/80 text-sky-300 border-sky-600/50', dot: 'bg-sky-400 animate-pulse' };
    case 'synced':
      return { text: `Cloud · v${APP_VERSION}`, className: 'bg-emerald-950/80 text-emerald-300 border-emerald-600/50', dot: 'bg-emerald-400' };
    case 'error':
      return { text: `Sync Error · v${APP_VERSION}`, className: 'bg-rose-950/80 text-rose-300 border-rose-600/50', dot: 'bg-rose-400' };
    default:
      return { text: `v${APP_VERSION}`, className: 'bg-slate-800/80 text-slate-400 border-slate-700/60', dot: 'bg-slate-500' };
  }
}

interface CollectionHeaderProps {
  stats: CollectionStats;
  onSwitchToDeck?: () => void;
  onOpenFamilyMode?: () => void;
  onOpenMcpGuide?: () => void;
}

export function CollectionHeader({
  stats,
  onSwitchToDeck,
  onOpenFamilyMode,
  onOpenMcpGuide,
}: CollectionHeaderProps) {
  const [showProfiles, setShowProfiles] = useState(false);
  const [showBackup, setShowBackup] = useState(false);
  const [showTextImport, setShowTextImport] = useState(false);
  const [importInitialTab, setImportInitialTab] = useState<'voice' | 'text' | undefined>(undefined);
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showSetProgress, setShowSetProgress] = useState(false);
  const [showCameraScanner, setShowCameraScanner] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const mobileUserMenuRef = useRef<HTMLDivElement>(null);
  const desktopUserMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showUserMenu) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (mobileUserMenuRef.current?.contains(target)) return;
      if (desktopUserMenuRef.current?.contains(target)) return;
      setShowUserMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowUserMenu(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [showUserMenu]);

  const { isInstalled, isIOS, canPromptDirectly, promptInstall } = usePWAInstall();

  const handleInstallClick = async () => {
    if (canPromptDirectly) {
      const outcome = await promptInstall();
      if (outcome === 'manual_instructions') {
        setShowInstallModal(true);
      }
    } else {
      setShowInstallModal(true);
    }
  };

  const user = useAuthStore((s) => s.user);
  const authLoading = useAuthStore((s) => s.loading);
  const authError = useAuthStore((s) => s.error);
  const signIn = useAuthStore((s) => s.signIn);
  const signOut = useAuthStore((s) => s.signOut);
  const clearError = useAuthStore((s) => s.clearError);

  const syncStatus = useCollectionStore((s) => s.syncStatus);
  const activeFamilyId = useCollectionStore((s) => s.activeFamilyId);
  const activeProfile = useCollectionStore(selectActiveCollection);
  const filters = useCollectionStore((s) => s.filters);
  const setFilters = useCollectionStore((s) => s.setFilters);
  const isFamilyActive = Boolean(activeFamilyId);

  const badge = getSyncBadge(syncStatus, !!user);

  const logoUrl = `${import.meta.env.BASE_URL}logo.jpeg`;

  return (
    <header
      className="sticky top-0 z-40 border-b border-[#c8b07b]/20 bg-[#131627]/95 backdrop-blur-xl shadow-lg shadow-black/50"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingLeft: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
      }}
    >
      {/* Signature Disney Lorcana Gold Filigree Header Line */}
      <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-[#c8b07b] to-transparent" />

      <div className="px-2.5 sm:px-4 xl:px-6 py-2 sm:py-2.5 space-y-2 max-w-7xl mx-auto">
        {/* MOBILE LAYOUT (2 Rows: Top Identity & Actions, Bottom Sync & Binder Info) */}
        <div className="flex flex-col gap-2 sm:hidden">
          {/* Row 1: Logo, Title, Actions */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 shrink-0">
              <img
                src={logoUrl}
                alt="Disney Lorcana TCG"
                width={28}
                height={28}
                className="h-7 w-7 rounded-md object-contain drop-shadow-[0_2px_10px_rgba(200,176,123,0.35)] shrink-0 select-none"
              />
              <span className="text-[10px] uppercase font-extrabold tracking-wider text-[#dfc792] px-1.5 py-0.5 rounded-lg bg-[#c8b07b]/15 border border-[#c8b07b]/30 shadow-sm shrink-0 whitespace-nowrap">
                Tracker
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <OTAUpdateButton variant="badge" />

              {/* Install PWA Button (Mobile) */}
              {!isInstalled && (
                <button
                  type="button"
                  onClick={handleInstallClick}
                  aria-label="Install Lorcana Tracker App"
                  title="Install Lorcana Tracker App"
                  className="flex items-center gap-1 px-2 h-8 rounded-xl bg-[#1b2038] border border-[#c8b07b]/40 hover:border-[#c8b07b] active:scale-95 text-xs text-[#dfc792] hover:text-[#f3e5c8] transition-all shadow-sm font-bold shrink-0"
                >
                  <span className="text-sm">📲</span>
                </button>
              )}

              {/* Profile Picker Button */}
              <button
                type="button"
                data-testid="mobile-binder-picker-btn"
                onClick={() => setShowProfiles(true)}
                title={`Active ${isFamilyActive ? 'Family Vault' : 'Binder'}: ${activeProfile?.name ?? 'Binder'}`}
                className="flex items-center gap-1 px-2 h-8 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 hover:border-[#c8b07b] active:scale-95 text-xs transition-all shadow-sm group text-slate-200 hover:text-[#dfc792] shrink-0"
              >
                <span className="text-sm">{activeProfile?.icon ?? '📘'}</span>
                <span className="text-amber-400/80 text-[10px]">▾</span>
              </button>

              {/* Auth Button */}
              {!isFirebaseConfigured ? (
                <span className="px-2 h-8 flex items-center rounded-xl bg-[#1b2038]/60 border border-[#c8b07b]/20 text-[10px] text-slate-400 font-medium">
                  Offline
                </span>
              ) : user ? (
                <div ref={mobileUserMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setShowUserMenu((v) => !v)}
                    className="flex items-center gap-1 px-1.5 h-8 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 hover:border-[#c8b07b] active:scale-95 transition-all"
                  >
                    {user.photoURL ? (
                      <img src={user.photoURL} alt="" className="w-6 h-6 rounded-full ring-1 ring-[#c8b07b]" />
                    ) : (
                      <span className="w-6 h-6 rounded-full bg-gradient-to-tr from-[#dfc792] to-[#c8b07b] text-[#131627] text-xs font-extrabold flex items-center justify-center shadow">
                        {(user.displayName ?? user.email ?? '?').charAt(0).toUpperCase()}
                      </span>
                    )}
                    <span className="text-slate-400 text-[10px]">▾</span>
                  </button>

                  {showUserMenu && (
                    <div className="absolute right-0 mt-2 z-50 w-60 rounded-2xl border border-[#c8b07b]/30 bg-[#1b2038]/95 backdrop-blur-xl shadow-2xl p-3 animate-fade-in space-y-2">
                        <div className="border-b border-slate-700/60 pb-2">
                          <p className="text-xs font-bold text-slate-100 truncate">{user.displayName || 'Illumite'}</p>
                          <p className="text-[10px] text-slate-400 truncate">{user.email}</p>
                          <div className="flex items-center justify-between text-[10px] mt-1.5">
                            <span className="text-slate-400">App Version:</span>
                            <span className="font-mono font-bold text-[#dfc792]">v{APP_VERSION}</span>
                          </div>
                          <div className="flex items-center justify-between text-[10px] mt-1">
                            <span className="text-slate-400">Status:</span>
                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${badge.className}`}>
                              {badge.text}
                            </span>
                          </div>
                        </div>

                        <div className="pt-1 space-y-1.5">
                          <OTAUpdateButton variant="menu" />
                          {onOpenFamilyMode && (
                            <button
                              type="button"
                              data-testid="mobile-menu-family-btn"
                              onClick={() => {
                                setShowUserMenu(false);
                                onOpenFamilyMode();
                              }}
                              className="w-full py-2 px-2.5 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/40 text-xs font-semibold text-indigo-200 transition-colors flex items-center justify-center gap-1.5"
                            >
                              <span>👨‍👩‍👧‍👦</span>
                              <span>Family Mode Vaults</span>
                            </button>
                          )}
                          {onOpenMcpGuide && (
                            <button
                              type="button"
                              data-testid="mobile-menu-mcp-btn"
                              onClick={() => {
                                setShowUserMenu(false);
                                onOpenMcpGuide();
                              }}
                              className="w-full py-2 px-2.5 rounded-xl bg-[#1b2038] hover:bg-[#252c4d] border border-[#c8b07b]/40 text-xs font-semibold text-[#dfc792] transition-colors flex items-center justify-center gap-1.5"
                            >
                              <span>🤖</span>
                              <span>Connect AI (MCP)</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setShowUserMenu(false);
                              setShowTextImport(true);
                            }}
                            className="w-full py-2 px-2.5 rounded-xl bg-[#1b2038] hover:bg-[#252c4d] border border-[#c8b07b]/40 text-xs font-semibold text-[#dfc792] transition-colors flex items-center justify-center gap-1.5"
                          >
                            <span>📥</span>
                            <span>Import Cards from Text</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowUserMenu(false);
                              setShowBackup(true);
                            }}
                            className="w-full py-2 px-2.5 rounded-xl bg-[#1b2038] hover:bg-[#252c4d] border border-[#c8b07b]/40 text-xs font-semibold text-slate-200 hover:text-[#dfc792] transition-colors flex items-center justify-center gap-1.5"
                          >
                            <span>💾</span>
                            <span>Backup &amp; Restore</span>
                          </button>
                        </div>

                        {!isInstalled && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowUserMenu(false);
                              handleInstallClick();
                            }}
                            className="w-full py-2 px-2.5 rounded-xl bg-[#1b2038] hover:bg-[#252c4d] border border-[#c8b07b]/40 text-xs font-semibold text-[#dfc792] transition-colors flex items-center justify-center gap-1.5"
                          >
                            <span>📲</span>
                            <span>Install App</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setShowUserMenu(false);
                            void signOut();
                          }}
                          className="w-full py-2 rounded-xl bg-rose-950/40 hover:bg-rose-900/60 border border-rose-800/40 text-xs font-semibold text-rose-300 transition-colors"
                        >
                          Sign out
                        </button>
                      </div>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={() => void signIn()}
                  className="flex items-center gap-1 px-2.5 h-8 rounded-xl bg-gradient-to-r from-[#dfc792] via-[#c8b07b] to-[#b39552] hover:brightness-110 active:scale-95 text-[#131627] text-xs font-extrabold transition-all shadow-md shadow-[#c8b07b]/20 disabled:opacity-50 shrink-0 whitespace-nowrap"
                >
                  <span>☁️</span>
                  <span>Sign In</span>
                </button>
              )}
            </div>
          </div>

          {/* Row 2: Sync Badge, Currency & Active Binder Name */}
          <div className="flex items-center justify-between gap-1.5 px-0.5 min-w-0">
            <div className="flex items-center gap-1 shrink-0">
              <span
                className={`inline-flex items-center gap-1 px-2 h-7 rounded-full border text-[10px] font-semibold whitespace-nowrap shrink-0 ${badge.className}`}
                title={`App Version: v${APP_VERSION} • Status: ${badge.text}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${badge.dot}`} />
                <span>v{APP_VERSION}</span>
              </span>
              <CurrencySelector variant="compact" className="h-7 px-2 text-[10px]" />
            </div>

            <div className="flex items-center gap-1 min-w-0 flex-1 justify-end">
              <button
                type="button"
                data-testid="mobile-share-button"
                onClick={() => setShowShareModal(true)}
                title="Share collection (read-only link)"
                className="text-[11px] text-[#dfc792] hover:text-[#f3e5c8] font-bold flex items-center justify-center bg-[#1b2038] w-7 h-7 rounded-lg border border-[#c8b07b]/30 active:scale-95 transition-all shadow-sm shrink-0 whitespace-nowrap"
              >
                <span>🔗</span>
              </button>

              <button
                type="button"
                data-testid="import-button"
                onClick={() => {
                  setShowTextImport(true);
                }}
                title="Import cards (Voice & Text)"
                className="text-[11px] text-[#dfc792] hover:text-[#f3e5c8] font-bold flex items-center gap-1 bg-[#1b2038] px-2 h-7 rounded-lg border border-[#c8b07b]/30 active:scale-95 transition-all shadow-sm shrink-0 whitespace-nowrap"
              >
                <span>📥</span>
                <span>Import</span>
              </button>

              <button
                type="button"
                onClick={() => setShowProfiles(true)}
                className="text-[11px] text-[#dfc792] hover:text-[#f3e5c8] font-bold min-w-0 flex-1 max-w-[140px] flex items-center justify-center gap-1 bg-[#1b2038]/60 px-2 h-7 rounded-lg border border-[#c8b07b]/20"
              >
                <span className="shrink-0">{activeProfile?.icon ?? '📘'}</span>
                <span className="truncate">{activeProfile?.name ?? 'Binder'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* DESKTOP / TABLET LAYOUT (Single row on lg+, clean wrap below lg) */}
        <div className="hidden sm:flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-2 gap-y-2">
          {/* Logo & Identity */}
          <div className="flex items-center gap-2 shrink-0">
            <img
              src={logoUrl}
              alt="Disney Lorcana TCG"
              width={36}
              height={36}
              className="h-8 w-8 lg:h-9 lg:w-9 rounded-lg object-contain drop-shadow-[0_2px_10px_rgba(200,176,123,0.35)] shrink-0 select-none"
            />
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-xs uppercase font-extrabold tracking-widest text-[#dfc792] px-2 py-0.5 rounded-lg bg-[#c8b07b]/15 border border-[#c8b07b]/30 shadow-sm whitespace-nowrap">
                Tracker
              </span>
              <span
                className={`hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold whitespace-nowrap ${badge.className}`}
                title={`App Version: v${APP_VERSION} • Status: ${badge.text}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`} />
                <span>{badge.text}</span>
              </span>
            </div>
          </div>

          {/* Right Action Tools */}
          <div className="flex flex-wrap lg:flex-nowrap items-center justify-end gap-1 xl:gap-1.5 min-w-0">
            {/* Currency Selector */}
            <CurrencySelector variant="dropdown" />

            {/* Quick Switch to Deck Builder */}
            {onSwitchToDeck && (
              <button
                type="button"
                onClick={onSwitchToDeck}
                title="Open Deck Builder"
                className="flex items-center gap-1.5 px-2 xl:px-2.5 h-9 rounded-xl bg-gradient-to-r from-[#1b2038] to-[#252c4d] hover:from-[#252c4d] hover:to-[#313962] border border-[#c8b07b]/40 hover:border-[#c8b07b] active:scale-95 text-xs text-[#dfc792] hover:text-[#f3e5c8] transition-all shadow-sm font-bold group shrink-0 whitespace-nowrap"
              >
                <span className="text-sm group-hover:scale-110 transition-transform">🃏</span>
                <span className="hidden xl:inline">Decks</span>
              </button>
            )}

            {/* Profile Picker */}
            <button
              type="button"
              data-testid="desktop-binder-picker-btn"
              onClick={() => setShowProfiles(true)}
              title={`Active ${isFamilyActive ? 'Family Vault' : 'Binder'}: ${activeProfile?.name ?? 'Binder'}`}
              className="flex items-center gap-1.5 px-2 xl:px-2.5 h-9 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 hover:border-[#c8b07b] active:scale-95 text-xs transition-all shadow-sm group hover:text-[#dfc792] shrink-0 whitespace-nowrap"
            >
              <span className="text-sm group-hover:scale-110 transition-transform">{activeProfile?.icon ?? '📘'}</span>
              <span className="max-w-[84px] xl:max-w-[140px] truncate font-bold text-slate-200">
                {activeProfile?.name ?? 'Binder'}
              </span>
              {isFamilyActive && (
                <span className="hidden 2xl:inline px-1.5 py-0.5 rounded bg-indigo-500/25 border border-indigo-400/40 text-[9px] font-bold text-indigo-200">
                  Family
                </span>
              )}
              <span className="text-amber-400/80 text-[10px]">▾</span>
            </button>

            {onOpenFamilyMode && (
              <button
                type="button"
                data-testid="btn-open-family-mode"
                aria-label="Family Mode"
                onClick={onOpenFamilyMode}
                title="Family Mode — Shared Collection Vaults"
                className={`flex px-2 xl:px-2.5 h-9 rounded-xl border active:scale-95 text-xs transition-all shadow-sm items-center gap-1.5 font-bold shrink-0 whitespace-nowrap ${
                  isFamilyActive
                    ? 'bg-indigo-500/20 border-indigo-400/60 text-indigo-100'
                    : 'bg-[#1b2038] border-[#c8b07b]/30 hover:border-[#c8b07b] text-slate-200 hover:text-[#dfc792]'
                }`}
              >
                <span className="text-sm">👨‍👩‍👧‍👦</span>
                <span className="hidden 2xl:inline">Family</span>
              </button>
            )}

            {onOpenMcpGuide && (
              <button
                type="button"
                data-testid="btn-open-mcp-guide"
                aria-label="Connect AI (MCP)"
                onClick={onOpenMcpGuide}
                title="Connect AI Assistant (Remote MCP OAuth 2.1)"
                className="flex px-2 xl:px-2.5 h-9 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 hover:border-[#c8b07b] active:scale-95 text-xs text-slate-200 hover:text-[#dfc792] transition-all shadow-sm items-center gap-1.5 font-bold shrink-0 whitespace-nowrap"
              >
                <span className="text-sm">🤖</span>
                <span className="hidden 2xl:inline">MCP</span>
              </button>
            )}

            {/* Voice Card Collector */}
            <button
              type="button"
              data-testid="voice-import-button"
              aria-label="Voice card collector"
              onClick={() => {
                setImportInitialTab('voice');
                setShowTextImport(true);
              }}
              title="Voice card collector (Speak card numbers or names)"
              className="flex px-2 xl:px-2.5 h-9 rounded-xl bg-gradient-to-r from-[#dfc792]/15 via-[#c8b07b]/15 to-[#dfc792]/20 hover:from-[#dfc792]/25 hover:to-[#dfc792]/30 border border-[#c8b07b]/40 hover:border-[#dfc792] active:scale-95 text-xs text-[#dfc792] hover:text-[#f3e5c8] transition-all shadow-sm items-center gap-1.5 font-bold group shrink-0 whitespace-nowrap"
            >
              <span className="text-sm group-hover:scale-110 transition-transform">🎙️</span>
              <span className="hidden 2xl:inline">Voice</span>
            </button>

            {/* Import Cards from Text */}
            <button
              type="button"
              data-testid="text-import-button"
              onClick={() => {
                setImportInitialTab('text');
                setShowTextImport(true);
              }}
              title="Import cards from voice or text (e.g. Set13 1,3)"
              className="flex px-2 xl:px-2.5 h-9 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 hover:border-[#c8b07b] active:scale-95 text-xs text-slate-300 hover:text-[#dfc792] transition-all shadow-sm items-center gap-1.5 shrink-0 whitespace-nowrap"
            >
              <span className="text-sm">📥</span>
              <span className="hidden 2xl:inline font-bold">Import</span>
            </button>

            {/* Share Collection */}
            <button
              type="button"
              data-testid="btn-share-collection"
              aria-label="Share collection"
              onClick={() => setShowShareModal(true)}
              title="Share read-only collection link"
              className="flex px-2 xl:px-2.5 h-9 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 hover:border-[#c8b07b] active:scale-95 text-xs text-slate-300 hover:text-[#dfc792] transition-all shadow-sm items-center gap-1.5 shrink-0 whitespace-nowrap"
            >
              <span className="text-sm">🔗</span>
              <span className="hidden 2xl:inline font-bold">Share</span>
            </button>

            {/* Backup / Export */}
            <button
              type="button"
              aria-label="Backup and restore collection"
              onClick={() => setShowBackup(true)}
              title="Backup & restore collection"
              className="flex px-2 xl:px-2.5 h-9 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 hover:border-[#c8b07b] active:scale-95 text-xs text-slate-300 hover:text-[#dfc792] transition-all shadow-sm items-center gap-1.5 shrink-0 whitespace-nowrap"
            >
              <span className="text-sm">💾</span>
              <span className="hidden 2xl:inline font-bold">Backup</span>
            </button>

            {/* OTA Update Button */}
            <OTAUpdateButton variant="badge" />

            {/* Install PWA */}
            {!isInstalled && (
              <button
                type="button"
                aria-label="Install Lorcana Tracker App"
                onClick={handleInstallClick}
                title="Install Lorcana Tracker App"
                className="flex px-2 xl:px-2.5 h-9 rounded-xl bg-[#1b2038] border border-[#c8b07b]/40 hover:border-[#c8b07b] active:scale-95 text-xs text-[#dfc792] hover:text-[#f3e5c8] transition-all shadow-sm items-center gap-1.5 group shrink-0 whitespace-nowrap"
              >
                <span className="text-sm group-hover:scale-110 transition-transform">📲</span>
                <span className="hidden 2xl:inline font-bold">Install</span>
              </button>
            )}

            {/* Auth / Cloud Sync */}
            {!isFirebaseConfigured ? (
              <span
                title="Set VITE_FIREBASE_* in .env.local to enable cloud sync"
                className="px-2 h-9 rounded-xl bg-[#1b2038]/60 border border-[#c8b07b]/20 text-[10px] text-slate-400 font-medium flex items-center shrink-0 whitespace-nowrap"
              >
                Offline
              </span>
            ) : user ? (
              <div ref={desktopUserMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setShowUserMenu((v) => !v)}
                  className="flex items-center gap-1 px-2.5 h-9 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 hover:border-[#c8b07b] active:scale-95 transition-all"
                >
                  {user.photoURL ? (
                    <img src={user.photoURL} alt="" className="w-6 h-6 rounded-full ring-1 ring-[#c8b07b]" />
                  ) : (
                    <span className="w-6 h-6 rounded-full bg-gradient-to-tr from-[#dfc792] to-[#c8b07b] text-[#131627] text-xs font-extrabold flex items-center justify-center shadow">
                      {(user.displayName ?? user.email ?? '?').charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span className="text-slate-400 text-[10px]">▾</span>
                </button>

                {showUserMenu && (
                  <div className="absolute right-0 mt-2 z-50 w-60 rounded-2xl border border-[#c8b07b]/30 bg-[#1b2038]/95 backdrop-blur-xl shadow-2xl p-3 animate-fade-in space-y-2">
                      <div className="border-b border-slate-700/60 pb-2">
                        <p className="text-xs font-bold text-slate-100 truncate">{user.displayName || 'Illumite'}</p>
                        <p className="text-[10px] text-slate-400 truncate">{user.email}</p>
                        <div className="flex items-center justify-between text-[10px] mt-1.5">
                          <span className="text-slate-400">App Version:</span>
                          <span className="font-mono font-bold text-[#dfc792]">v{APP_VERSION}</span>
                        </div>
                        <div className="flex items-center justify-between text-[10px] mt-1">
                          <span className="text-slate-400">Status:</span>
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${badge.className}`}>
                            {badge.text}
                          </span>
                        </div>
                      </div>
                      
                      <div className="pt-1 space-y-1.5">
                        <OTAUpdateButton variant="menu" />
                        {onOpenFamilyMode && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowUserMenu(false);
                              onOpenFamilyMode();
                            }}
                            className="w-full py-2 px-2.5 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/40 text-xs font-semibold text-indigo-200 transition-colors flex items-center justify-center gap-1.5"
                          >
                            <span>👨‍👩‍👧‍👦</span>
                            <span>Family Mode Vaults</span>
                          </button>
                        )}
                        {onOpenMcpGuide && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowUserMenu(false);
                              onOpenMcpGuide();
                            }}
                            className="w-full py-2 px-2.5 rounded-xl bg-[#1b2038] hover:bg-[#252c4d] border border-[#c8b07b]/40 text-xs font-semibold text-[#dfc792] transition-colors flex items-center justify-center gap-1.5"
                          >
                            <span>🤖</span>
                            <span>Connect AI (MCP)</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setShowUserMenu(false);
                            setShowBackup(true);
                          }}
                          className="w-full py-2 px-2.5 rounded-xl bg-[#1b2038] hover:bg-[#252c4d] border border-[#c8b07b]/40 text-xs font-semibold text-slate-200 hover:text-[#dfc792] transition-colors flex items-center justify-center gap-1.5"
                        >
                          <span>💾</span>
                          <span>Backup &amp; Restore</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setShowUserMenu(false);
                          void signOut();
                        }}
                        className="w-full py-2.5 rounded-xl bg-rose-950/40 hover:bg-rose-900/60 border border-rose-800/40 text-xs font-semibold text-rose-300 transition-colors"
                      >
                        Sign out
                      </button>
                    </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                disabled={authLoading}
                onClick={() => void signIn()}
                className="flex items-center gap-1.5 px-3 h-9 rounded-xl bg-gradient-to-r from-[#dfc792] via-[#c8b07b] to-[#b39552] hover:brightness-110 active:scale-95 text-[#131627] text-xs font-extrabold transition-all shadow-md shadow-[#c8b07b]/20 disabled:opacity-50 shrink-0 whitespace-nowrap"
              >
                <span>☁️</span>
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>

        {authError && (
          <div className="flex items-start justify-between gap-2 px-3 py-2 rounded-lg bg-rose-950/60 border border-rose-800/60 text-xs text-rose-200 animate-fade-in">
            <p className="text-[11px]">
              Sign-in notice: {authError}
              {authError.includes('popup-blocked') && ' — please allow pop-ups for this site and try again.'}
            </p>
            <button
              type="button"
              onClick={clearError}
              aria-label="Dismiss"
              className="text-rose-400 hover:text-rose-200 font-bold"
            >
              ✕
            </button>
          </div>
        )}

        {/* Collection Stats Bar with Progress */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-[#c8b07b]/15">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {isFamilyActive && (
              <button
                type="button"
                data-testid="stats-family-badge"
                onClick={onOpenFamilyMode}
                className="px-2.5 py-0.5 rounded-lg bg-indigo-500/20 border border-indigo-400/50 text-indigo-100 font-bold flex items-center gap-1 hover:bg-indigo-500/30 min-w-0 max-w-[200px] sm:max-w-[260px]"
              >
                <span className="shrink-0">👨‍👩‍👧‍👦</span>
                <span className="truncate">Family: {activeProfile?.name}</span>
              </button>
            )}
            <span className="px-2.5 py-0.5 rounded-lg bg-[#1b2038]/90 border border-[#c8b07b]/20 text-slate-300 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#dfc792]" />
              <strong data-testid="stats-unique-owned" className="text-[#dfc792] font-bold">{stats.totalUniqueOwned.toLocaleString()}</strong> distinct
            </span>
            <span className="px-2.5 py-0.5 rounded-lg bg-[#1b2038]/90 border border-[#c8b07b]/20 text-slate-300 flex items-center gap-1.5">
              <strong className="text-slate-100 font-bold">{stats.totalCardsCount.toLocaleString()}</strong> copies
            </span>
            {stats.duplicatesCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-lg bg-[#1b2038]/90 border border-[#c8b07b]/20 text-slate-300 flex items-center gap-1.5">
                <strong className="text-amber-300 font-bold">{stats.duplicatesCount.toLocaleString()}</strong> dupes
              </span>
            )}
            {stats.wishlistCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-lg bg-[#1b2038]/90 border border-[#c8b07b]/20 text-[#dfc792] flex items-center gap-1.5">
                ★ <strong>{stats.wishlistCount}</strong> wishlist
              </span>
            )}
          </div>

          {/* Collection Progress Glow + Camera Scanner + Ecosystem Switcher */}
          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
            <button
              type="button"
              data-testid="collection-progress-btn"
              onClick={() => setShowSetProgress(true)}
              title="View per-set completion progress"
              className="flex items-center gap-2.5 shrink-0 h-8 sm:h-9 px-2 rounded-xl hover:bg-[#1b2038]/80 active:scale-[0.98] transition-all cursor-pointer"
            >
              <div className="w-28 sm:w-36 h-2.5 bg-[#131627] rounded-full overflow-hidden border border-[#c8b07b]/30 p-0.5">
                <div
                  className="h-full bg-gradient-to-r from-[#b39552] via-[#c8b07b] to-[#dfc792] rounded-full transition-all duration-500 shadow-[0_0_8px_rgba(200,176,123,0.5)]"
                  style={{ width: `${Math.min(100, Math.max(0, stats.overallPercentage))}%` }}
                />
              </div>
              <span className="text-[11px] font-bold text-[#dfc792] whitespace-nowrap">
                {stats.overallPercentage}% <span className="text-slate-400 font-normal">complete ▾</span>
              </span>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="open-camera-scanner-btn"
                aria-label="Open camera card scanner"
                title="Scan card code with camera or photo OCR"
                onClick={() => setShowCameraScanner(true)}
                className="inline-flex items-center gap-1.5 px-2.5 h-8 sm:h-9 rounded-xl bg-[#1b2038] border border-[#c8b07b]/35 hover:border-[#dfc792] active:scale-95 text-[11px] font-bold text-[#dfc792] hover:text-[#f3e5c8] transition-all shadow-sm shrink-0 whitespace-nowrap"
              >
                <svg
                  className="w-3.5 h-3.5 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
                <span className="hidden lg:inline">Scan</span>
              </button>

              <FleetAppSwitcher />
            </div>
          </div>
        </div>
      </div>

      <Suspense fallback={null}>
        {showProfiles && (
          <ProfileManagerModal
            onClose={() => setShowProfiles(false)}
            onOpenFamilyMode={onOpenFamilyMode}
            onOpenMcpGuide={onOpenMcpGuide}
          />
        )}
        {showBackup && (
          <CollectionBackupModal
            onClose={() => setShowBackup(false)}
            onOpenTextImport={() => {
              setImportInitialTab('text');
              setShowTextImport(true);
            }}
          />
        )}
        {showTextImport && (
          <CollectionTextImportModal
            initialTab={importInitialTab}
            onClose={() => {
              setShowTextImport(false);
              setImportInitialTab(undefined);
            }}
          />
        )}
        {showInstallModal && (
          <PWAInstallModal
            onClose={() => setShowInstallModal(false)}
            onDirectInstall={async () => {
              await promptInstall();
              setShowInstallModal(false);
            }}
            canPromptDirectly={canPromptDirectly}
            isIOS={isIOS}
          />
        )}
        {showShareModal && (
          <ShareCollectionModal open={showShareModal} onClose={() => setShowShareModal(false)} />
        )}
        {showSetProgress && (
          <SetProgressModal
            open={showSetProgress}
            onClose={() => setShowSetProgress(false)}
            cards={activeProfile?.cards ?? {}}
            activeSetCode={filters.selectedSet}
            binderName={activeProfile?.name ?? 'My Main Binder'}
            onSelectSet={(setCode) => setFilters({ selectedSet: setCode })}
          />
        )}
        {showCameraScanner && (
          <CardCameraScannerModal onClose={() => setShowCameraScanner(false)} />
        )}
      </Suspense>
    </header>
  );
}

