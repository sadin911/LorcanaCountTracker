import { lazy, Suspense, useEffect, useState } from 'react';
import { CollectionTracker } from './components/collection/CollectionTracker';
import { BottomNav, type AppMode } from './components/layout/BottomNav';
import { OTAUpdateBanner } from './components/common/OTAUpdateBanner';
import { useAuthStore } from './store/authStore';
import { usePricingStore } from './store/pricingStore';

const DeckManager = lazy(() =>
  import('./components/deck/DeckManager').then((m) => ({ default: m.DeckManager }))
);
const AdminPage = lazy(() =>
  import('./components/admin/AdminPage').then((m) => ({ default: m.AdminPage }))
);
const FamilyModeModal = lazy(() =>
  import('./components/collection/FamilyModeModal').then((m) => ({ default: m.FamilyModeModal }))
);
const McpConnectModal = lazy(() =>
  import('./components/mcp/McpConnectModal').then((m) => ({ default: m.McpConnectModal }))
);
const McpOAuthConsentPage = lazy(() =>
  import('./components/mcp/McpOAuthConsentPage').then((m) => ({
    default: m.McpOAuthConsentPage,
  }))
);
const SharedCollectionViewer = lazy(() =>
  import('./components/collection/SharedCollectionViewer').then((m) => ({
    default: m.SharedCollectionViewer,
  }))
);

function getShareRouteParams(): { shareId: string; shareData: string | null } | null {
  if (typeof window === 'undefined') return null;
  const searchParams = new URLSearchParams(window.location.search);
  const shareData = searchParams.get('shareData');
  const shareParam = searchParams.get('share');
  const pathMatch = window.location.pathname.match(/^\/share\/([^/]+)\/?$/i);
  if (shareData) {
    return { shareId: '', shareData };
  }
  if (shareParam) {
    return { shareId: decodeURIComponent(shareParam), shareData: null };
  }
  if (pathMatch?.[1]) {
    return { shareId: decodeURIComponent(pathMatch[1]), shareData: null };
  }
  return null;
}

function isOAuthAuthorizeRoute(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname.toLowerCase().startsWith('/oauth/authorize');
}

function getJoinFamilyParam(): string | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('joinFamily');
  return raw ? raw.trim() : null;
}

function getModeFromURL(): AppMode {
  if (typeof window === 'undefined') return 'collection';
  const searchParams = new URLSearchParams(window.location.search);
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  const modeParam = searchParams.get('mode')?.toLowerCase();

  if (
    searchParams.get('admin') === 'true' ||
    searchParams.get('admin') === '1' ||
    hash.includes('admin') ||
    modeParam === 'admin'
  ) {
    return 'admin';
  }
  if (
    path.includes('/deck') ||
    hash.includes('deck') ||
    modeParam === 'deck' ||
    searchParams.get('deck') === 'true'
  ) {
    return 'deck';
  }
  return 'collection';
}

function updateURLForMode(mode: AppMode) {
  const url = new URL(window.location.href);
  if (mode === 'admin') {
    url.searchParams.set('admin', 'true');
    url.searchParams.delete('mode');
  } else if (mode === 'deck') {
    url.searchParams.delete('admin');
    url.searchParams.set('mode', 'deck');
  } else {
    url.searchParams.delete('admin');
    url.searchParams.delete('mode');
  }
  window.history.pushState({ mode }, '', url.toString());
}

function App() {
  const [appMode, setAppMode] = useState<AppMode>(() => getModeFromURL());
  const [isOAuthRoute, setIsOAuthRoute] = useState<boolean>(() => isOAuthAuthorizeRoute());
  const [shareRoute, setShareRoute] = useState<{ shareId: string; shareData: string | null } | null>(
    () => getShareRouteParams()
  );
  const [isAdminUnlocked, setIsAdminUnlocked] = useState(() => getModeFromURL() === 'admin');
  const [familyModalOpen, setFamilyModalOpen] = useState(() => Boolean(getJoinFamilyParam()));
  const [mcpGuideOpen, setMcpGuideOpen] = useState(false);
  const [initialJoinCode] = useState<string | null>(() => getJoinFamilyParam());

  const user = useAuthStore((s) => s.user);
  const initPricing = usePricingStore((s) => s.initPricing);

  useEffect(() => {
    void initPricing(user?.uid);
  }, [user?.uid, initPricing]);

  useEffect(() => {
    if (getJoinFamilyParam()) {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete('joinFamily');
      window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
    }
  }, []);

  const handleSelectMode = (mode: AppMode) => {
    setIsOAuthRoute(false);
    setAppMode(mode);
    if (mode === 'admin') {
      setIsAdminUnlocked(true);
    }
    updateURLForMode(mode);
  };

  useEffect(() => {
    const handlePopState = () => {
      setIsOAuthRoute(isOAuthAuthorizeRoute());
      setShareRoute(getShareRouteParams());
      const current = getModeFromURL();
      setAppMode(current);
      if (current === 'admin') setIsAdminUnlocked(true);
    };

    // Secret shortcut for owner: Ctrl+Shift+A or Cmd+Shift+A
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'A' || e.key === 'a')) {
        e.preventDefault();
        setAppMode((prev) => {
          const next = prev === 'admin' ? 'collection' : 'admin';
          if (next === 'admin') setIsAdminUnlocked(true);
          updateURLForMode(next);
          return next;
        });
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', handlePopState);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('hashchange', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  if (shareRoute) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#0d0f1a] flex items-center justify-center">
            <div className="w-8 h-8 border-2 border-amber-500/30 border-t-amber-400 rounded-full animate-spin" />
          </div>
        }
      >
        <SharedCollectionViewer
          shareId={shareRoute.shareId}
          inlineData={shareRoute.shareData}
          onNavigateHome={() => {
            setShareRoute(null);
            setAppMode('collection');
            window.history.pushState({ mode: 'collection' }, '', '/');
          }}
        />
      </Suspense>
    );
  }

  if (isOAuthRoute) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#0d0f1a] flex items-center justify-center">
            <div className="w-8 h-8 border-2 border-amber-500/30 border-t-amber-400 rounded-full animate-spin" />
          </div>
        }
      >
        <McpOAuthConsentPage
          onBackToApp={() => {
            setIsOAuthRoute(false);
            setAppMode('collection');
            window.history.pushState({ mode: 'collection' }, '', '/');
          }}
        />
      </Suspense>
    );
  }

  return (
    <div className="min-h-screen bg-[#0d0f1a] text-slate-100 flex flex-col font-sans selection:bg-amber-500/30 selection:text-white">
      {/* Global OTA Update Notification Banner */}
      <OTAUpdateBanner />

      {/* View Content */}
      <div className="flex-1 pb-16">
        <Suspense
          fallback={
            <div className="min-h-[50vh] flex items-center justify-center">
              <div className="w-8 h-8 border-2 border-amber-500/30 border-t-amber-400 rounded-full animate-spin" />
            </div>
          }
        >
          {appMode === 'admin' && <AdminPage />}
          {appMode === 'deck' && (
            <DeckManager
              onSwitchToCollection={() => handleSelectMode('collection')}
              onOpenFamilyMode={() => setFamilyModalOpen(true)}
              onOpenMcpGuide={() => setMcpGuideOpen(true)}
            />
          )}
          {appMode === 'collection' && (
            <CollectionTracker
              onSwitchToDeck={() => handleSelectMode('deck')}
              onOpenFamilyMode={() => setFamilyModalOpen(true)}
              onOpenMcpGuide={() => setMcpGuideOpen(true)}
            />
          )}
        </Suspense>
      </div>

      {/* Family Mode & MCP Connection Modals */}
      <Suspense fallback={null}>
        {familyModalOpen && (
          <FamilyModeModal
            open={familyModalOpen}
            onClose={() => setFamilyModalOpen(false)}
            initialJoinCode={initialJoinCode}
          />
        )}
        {mcpGuideOpen && (
          <McpConnectModal open={mcpGuideOpen} onClose={() => setMcpGuideOpen(false)} />
        )}
      </Suspense>

      {/* Bottom Navigation */}
      {appMode !== 'admin' && (
        <BottomNav
          currentMode={appMode}
          onSelectMode={handleSelectMode}
          isAdmin={isAdminUnlocked}
        />
      )}
    </div>
  );
}

export default App;
