import { useCallback, useEffect, useMemo, useState } from 'react';
import { analytics, type AnalyticsSummary } from '../../utils/analytics';
import { AdminAuthGate } from './AdminAuthGate';
import { AdminPriceManager } from './AdminPriceManager';
import { INK_STYLES } from '../../constants/lorcana';
import { LorcanaInkIcon } from '../icons/LorcanaIcons';
import { useAuthStore } from '../../store/authStore';
import { ALL_CARDS, ALL_SETS } from '../../data/catalogue';
import {
  fetchAdminCloudMetrics,
  fetchSingleUserCloudStats,
  getCachedAdminCloudMetrics,
  getCatalogAdminOverview,
  type AdminCloudMetrics,
} from '../../services/adminAnalyticsService';

type AdminTab = 'overview' | 'users' | 'pricing' | 'cards' | 'trends' | 'events' | 'ga4';

function formatRelativeTime(timestamp?: number): string {
  if (!timestamp) return 'Never';
  const diffMs = Date.now() - timestamp;
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString();
}

export function AdminPage() {
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [summary, setSummary] = useState<AnalyticsSummary>(() => analytics.getSummary());
  const [cloudMetrics, setCloudMetrics] = useState<AdminCloudMetrics | null>(() =>
    getCachedAdminCloudMetrics()
  );
  const [isLoadingCloud, setIsLoadingCloud] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [copiedUid, setCopiedUid] = useState<string | null>(null);
  const [refreshingUid, setRefreshingUid] = useState<string | null>(null);

  const catalogOverview = useMemo(() => getCatalogAdminOverview(ALL_CARDS, ALL_SETS), []);

  const gaId = (import.meta.env.VITE_GA_MEASUREMENT_ID as string | undefined)?.trim() || null;

  const loadCloudMetrics = useCallback(async () => {
    setIsLoadingCloud(true);
    try {
      const next = await fetchAdminCloudMetrics();
      setCloudMetrics(next);
    } finally {
      setIsLoadingCloud(false);
    }
  }, []);

  const refresh = () => {
    setSummary(analytics.getSummary());
    if (isAuthenticated) {
      void loadCloudMetrics();
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      void loadCloudMetrics();
    }
  }, [isAuthenticated, loadCloudMetrics]);

  const handleCopyUid = async (uid: string) => {
    try {
      await navigator.clipboard.writeText(uid);
      setCopiedUid(uid);
      window.setTimeout(() => setCopiedUid((prev) => (prev === uid ? null : prev)), 1800);
    } catch {
      // Clipboard API unavailable in some non-HTTPS environments
    }
  };

  const handleRefreshUserStats = async (uid: string) => {
    setRefreshingUid(uid);
    try {
      const stats = await fetchSingleUserCloudStats(uid);
      if (stats) {
        setCloudMetrics((prev) => {
          if (!prev) return prev;
          const nextList = prev.users.list.map((u) => (u.uid === uid ? { ...u, ...stats } : u));
          let totalBindersAcrossUsers = 0;
          let totalUniqueCardsAcrossUsers = 0;
          let totalCardsAcrossUsers = 0;
          let totalDecksAcrossUsers = 0;
          for (const u of nextList) {
            totalBindersAcrossUsers += u.binderCount ?? 0;
            totalUniqueCardsAcrossUsers += u.uniqueCardsOwned ?? 0;
            totalCardsAcrossUsers += u.totalCardsOwned ?? 0;
            totalDecksAcrossUsers += u.deckCount ?? 0;
          }
          return {
            ...prev,
            users: {
              ...prev.users,
              totalBindersAcrossUsers,
              totalUniqueCardsAcrossUsers,
              totalCardsAcrossUsers,
              totalDecksAcrossUsers,
              list: nextList,
            },
          };
        });
      }
    } finally {
      setRefreshingUid(null);
    }
  };

  const filteredUsers = useMemo(() => {
    const list = cloudMetrics?.users.list ?? [];
    const q = userSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (u) =>
        (u.displayName ?? '').toLowerCase().includes(q) ||
        (u.email ?? '').toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
    );
  }, [cloudMetrics, userSearch]);

  const returnToTracker = () => {
    // Clear admin query/hash and return to main app
    const url = new URL(window.location.href);
    url.searchParams.delete('admin');
    if (url.hash === '#/admin') url.hash = '';
    window.location.href = url.pathname + (url.search ? url.search : '') + (url.hash ? url.hash : '');
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') returnToTracker();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Derived metrics
  const topCardsAdded = Object.values(summary.cardsAdded)
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const topWishlist = Object.values(summary.wishlistCards)
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const topSearches = Object.entries(summary.searchQueries)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 15);

  const totalCardsAddedCount = Object.values(summary.cardsAdded).reduce((acc, c) => acc + c.count, 0);
  const totalWishlistCount = Object.values(summary.wishlistCards).reduce((acc, c) => acc + c.count, 0);

  return (
    <div className="min-h-screen bg-[#0d0f1b] text-slate-200 flex flex-col">
      {/* Top Admin Navigation Header */}
      <header
        className="sticky top-0 z-30 border-b border-[#c8b07b]/20 bg-[#131627]/95 backdrop-blur-xl shadow-lg"
        style={{
          paddingTop: 'env(safe-area-inset-top, 0px)',
          paddingLeft: 'env(safe-area-inset-left, 0px)',
          paddingRight: 'env(safe-area-inset-right, 0px)',
        }}
      >
        <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-[#c8b07b] to-transparent" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#dfc792] to-[#c8b07b] text-[#131627] flex items-center justify-center font-extrabold text-xl shadow-md">
              🛡️
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-black text-slate-100">Disney Lorcana Admin Console</h1>
                <span className="text-[10px] px-2 py-0.5 rounded-full font-mono font-bold bg-[#c8b07b]/20 text-[#dfc792] border border-[#c8b07b]/40">
                  OAuth Protected
                </span>
              </div>
              <p className="text-xs text-slate-400">Live Traffic & Collector Telemetry Insights</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {gaId ? (
              <span className="hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-950/80 border border-emerald-600/50 text-xs text-emerald-300 font-semibold">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                GA4 Active: {gaId}
              </span>
            ) : (
              <span className="hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-950/80 border border-amber-600/50 text-xs text-amber-300 font-semibold">
                Local Telemetry Mode
              </span>
            )}

            {user && isAuthenticated && (
              <div className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30">
                {user.photoURL ? (
                  <img src={user.photoURL} alt="Admin Avatar" className="w-6 h-6 rounded-full border border-[#c8b07b]/50 object-cover" />
                ) : (
                  <span className="w-6 h-6 rounded-full bg-[#131627] text-[10px] font-bold text-[#dfc792] flex items-center justify-center border border-[#c8b07b]/30">
                    {user.email?.charAt(0).toUpperCase()}
                  </span>
                )}
                <span className="text-xs font-semibold text-slate-200 truncate max-w-[140px]">{user.email}</span>
                <button
                  type="button"
                  onClick={async () => {
                    await signOut();
                    setIsAuthenticated(false);
                  }}
                  className="text-[11px] text-rose-400 hover:text-rose-300 font-bold ml-1"
                  title="Sign out of Admin"
                >
                  Log out
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={returnToTracker}
              className="px-3.5 py-1.5 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 hover:border-[#c8b07b] text-xs font-bold text-slate-300 hover:text-[#dfc792] transition-all flex items-center gap-1.5"
            >
              ← Back to App
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main
        className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 flex flex-col"
        style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom, 0px))' }}
      >
        {!isAuthenticated ? (
          <div className="flex-1 flex items-center justify-center py-12">
            <div className="w-full max-w-md bg-[#131627] border border-[#c8b07b]/40 rounded-3xl p-6 shadow-2xl">
              <AdminAuthGate
                onAuthenticated={() => setIsAuthenticated(true)}
                onClose={returnToTracker}
              />
            </div>
          </div>
        ) : (
          <div className="space-y-6 flex-1 flex flex-col">
            {/* Tabs Bar */}
            <div className="flex items-center gap-2 p-1.5 rounded-2xl bg-[#131627] border border-[#c8b07b]/20 overflow-x-auto text-xs font-bold shadow-inner">
              <button
                type="button"
                onClick={() => setActiveTab('overview')}
                className={`px-4 py-2 rounded-xl transition-all whitespace-nowrap ${
                  activeTab === 'overview'
                    ? 'bg-gradient-to-r from-[#b39552] to-[#dfc792] text-[#131627] font-extrabold shadow'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-[#1b2038]'
                }`}
              >
                📈 Analytics Overview
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('users')}
                className={`px-4 py-2 rounded-xl transition-all whitespace-nowrap ${
                  activeTab === 'users'
                    ? 'bg-gradient-to-r from-[#b39552] to-[#dfc792] text-[#131627] font-extrabold shadow'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-[#1b2038]'
                }`}
              >
                👥 Cloud Users ({cloudMetrics?.users.total ?? 0})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('pricing')}
                className={`px-4 py-2 rounded-xl transition-all ${
                  activeTab === 'pricing'
                    ? 'bg-gradient-to-r from-[#b39552] to-[#dfc792] text-[#131627] font-extrabold shadow'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-[#1b2038]'
                }`}
              >
                💎 Card Pricing
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('cards')}
                className={`px-4 py-2 rounded-xl transition-all ${
                  activeTab === 'cards'
                    ? 'bg-gradient-to-r from-[#b39552] to-[#dfc792] text-[#131627] font-extrabold shadow'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-[#1b2038]'
                }`}
              >
                🎴 Popular Cards & Wishlists
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('trends')}
                className={`px-4 py-2 rounded-xl transition-all ${
                  activeTab === 'trends'
                    ? 'bg-gradient-to-r from-[#b39552] to-[#dfc792] text-[#131627] font-extrabold shadow'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-[#1b2038]'
                }`}
              >
                ✨ Inks & Sets Distribution
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('events')}
                className={`px-4 py-2 rounded-xl transition-all ${
                  activeTab === 'events'
                    ? 'bg-gradient-to-r from-[#b39552] to-[#dfc792] text-[#131627] font-extrabold shadow'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-[#1b2038]'
                }`}
              >
                📜 Realtime Events ({summary.eventsLog?.length || 0})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('ga4')}
                className={`px-4 py-2 rounded-xl transition-all ${
                  activeTab === 'ga4'
                    ? 'bg-gradient-to-r from-[#b39552] to-[#dfc792] text-[#131627] font-extrabold shadow'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-[#1b2038]'
                }`}
              >
                ⚙️ GA4 Settings
              </button>

              <div className="ml-auto flex items-center gap-2 pl-2">
                <button
                  type="button"
                  onClick={refresh}
                  className="px-3 py-1.5 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 text-xs font-bold text-slate-200 hover:text-[#dfc792] transition-colors"
                >
                  🔄 Refresh
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (confirm('Are you sure you want to clear all telemetry records?')) {
                      analytics.clearTelemetry();
                      refresh();
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl bg-rose-950/40 border border-rose-800/40 text-xs font-bold text-rose-300 hover:bg-rose-900/60 transition-colors"
                >
                  🗑️ Clear Data
                </button>
              </div>
            </div>

            {/* Content Body */}
            {activeTab === 'pricing' && <AdminPriceManager />}

            {activeTab === 'users' && (
              <div className="space-y-6">
                {/* Active Users & Collection Summary KPIs */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-5 rounded-3xl bg-[#131627] border border-[#c8b07b]/25 shadow-lg space-y-1">
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total Cloud Users</p>
                    <p className="text-3xl font-black text-[#dfc792]">
                      {(cloudMetrics?.users.total ?? 0).toLocaleString()}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {(cloudMetrics?.users.totalBindersAcrossUsers ?? 0).toLocaleString()} binders ·{' '}
                      {(cloudMetrics?.users.totalDecksAcrossUsers ?? 0).toLocaleString()} decks
                    </p>
                  </div>
                  <div className="p-5 rounded-3xl bg-[#131627] border border-emerald-500/30 shadow-lg space-y-1">
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Active 24h</p>
                    <p className="text-3xl font-black text-emerald-400">
                      {(cloudMetrics?.users.active24h ?? 0).toLocaleString()}
                    </p>
                    <p className="text-[11px] text-slate-500">Signed in past 24 hours</p>
                  </div>
                  <div className="p-5 rounded-3xl bg-[#131627] border border-sky-500/30 shadow-lg space-y-1">
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Active 7d</p>
                    <p className="text-3xl font-black text-sky-400">
                      {(cloudMetrics?.users.active7d ?? 0).toLocaleString()}
                    </p>
                    <p className="text-[11px] text-slate-500">Signed in past 7 days</p>
                  </div>
                  <div className="p-5 rounded-3xl bg-[#131627] border border-amber-500/30 shadow-lg space-y-1">
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Active 30d</p>
                    <p className="text-3xl font-black text-amber-300">
                      {(cloudMetrics?.users.active30d ?? 0).toLocaleString()}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {(cloudMetrics?.users.totalCardsAcrossUsers ?? 0).toLocaleString()} total cards owned
                    </p>
                  </div>
                </div>

                {/* Search & Directory Table */}
                <div className="p-6 rounded-3xl bg-[#131627] border border-[#c8b07b]/20 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-extrabold text-slate-200 flex items-center gap-2">
                        <span>👥</span> Cloud Users Directory
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        {cloudMetrics?.fetchedAt
                          ? `Last refreshed ${formatRelativeTime(cloudMetrics.fetchedAt)}`
                          : 'Waiting for directory fetch'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="search"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder="Search name, email, or UID…"
                        aria-label="Search cloud users"
                        className="w-full sm:w-64 px-3.5 py-2 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#dfc792]"
                      />
                      <button
                        type="button"
                        onClick={() => void loadCloudMetrics()}
                        disabled={isLoadingCloud}
                        className="px-3 py-2 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 text-xs font-bold text-slate-200 hover:text-[#dfc792] disabled:opacity-50 whitespace-nowrap"
                      >
                        {isLoadingCloud ? 'Syncing…' : 'Sync'}
                      </button>
                    </div>
                  </div>

                  {filteredUsers.length === 0 ? (
                    <p className="text-xs text-slate-500 italic py-8 text-center">
                      {isLoadingCloud
                        ? 'Loading cloud users…'
                        : userSearch.trim()
                          ? 'No users match your search.'
                          : 'No cloud user summaries recorded yet.'}
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-[#c8b07b]/20 text-[10px] uppercase tracking-wider text-slate-400">
                            <th className="py-2.5 pr-3">User</th>
                            <th className="py-2.5 px-3">UID</th>
                            <th className="py-2.5 px-3 text-right">Binders</th>
                            <th className="py-2.5 px-3 text-right">Unique</th>
                            <th className="py-2.5 px-3 text-right">Total</th>
                            <th className="py-2.5 px-3 text-right">Decks</th>
                            <th className="py-2.5 px-3">Last Active</th>
                            <th className="py-2.5 pl-3 text-right">Inspect</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {filteredUsers.map((u) => (
                            <tr key={u.uid} className="hover:bg-[#1b2038]/60 transition-colors">
                              <td className="py-3 pr-3">
                                <div className="flex items-center gap-2.5 min-w-[160px]">
                                  {u.photoURL ? (
                                    <img
                                      src={u.photoURL}
                                      alt=""
                                      className="w-7 h-7 rounded-full border border-[#c8b07b]/40 object-cover shrink-0"
                                    />
                                  ) : (
                                    <span className="w-7 h-7 rounded-full bg-[#1b2038] border border-[#c8b07b]/30 text-[11px] font-bold text-[#dfc792] flex items-center justify-center shrink-0">
                                      {(u.displayName || u.email || u.uid).charAt(0).toUpperCase()}
                                    </span>
                                  )}
                                  <div className="min-w-0">
                                    <p className="font-bold text-slate-100 truncate">
                                      {u.displayName || 'Unnamed Illumineer'}
                                    </p>
                                    <p className="text-[11px] text-slate-400 truncate">
                                      {u.email || '—'}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-3 font-mono text-[11px] text-slate-300">
                                <button
                                  type="button"
                                  onClick={() => void handleCopyUid(u.uid)}
                                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#1b2038] border border-[#c8b07b]/25 hover:border-[#dfc792] text-[11px] transition-colors"
                                  title="Copy UID"
                                >
                                  <span>{u.uid.length > 14 ? `${u.uid.slice(0, 12)}…` : u.uid}</span>
                                  <span className="text-[10px] text-[#dfc792]">
                                    {copiedUid === u.uid ? 'Copied!' : 'Copy'}
                                  </span>
                                </button>
                              </td>
                              <td className="py-3 px-3 text-right font-mono text-slate-300">
                                {u.binderCount ?? '—'}
                              </td>
                              <td className="py-3 px-3 text-right font-mono text-emerald-300">
                                {u.uniqueCardsOwned !== undefined
                                  ? u.uniqueCardsOwned.toLocaleString()
                                  : '—'}
                              </td>
                              <td className="py-3 px-3 text-right font-mono text-[#dfc792]">
                                {u.totalCardsOwned !== undefined
                                  ? u.totalCardsOwned.toLocaleString()
                                  : '—'}
                              </td>
                              <td className="py-3 px-3 text-right font-mono text-sky-300">
                                {u.deckCount ?? '—'}
                              </td>
                              <td className="py-3 px-3 text-slate-400 whitespace-nowrap">
                                {formatRelativeTime(u.lastLoginAt)}
                              </td>
                              <td className="py-3 pl-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => void handleRefreshUserStats(u.uid)}
                                  disabled={refreshingUid === u.uid}
                                  className="px-2.5 py-1 rounded-lg bg-[#1b2038] border border-slate-700 hover:border-[#c8b07b] text-[11px] font-semibold text-slate-300 hover:text-[#dfc792] disabled:opacity-50"
                                >
                                  {refreshingUid === u.uid ? '…' : 'Refresh'}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'overview' && (
              <div className="space-y-6">
                {/* Cloud Summary Cards */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <button
                    type="button"
                    onClick={() => setActiveTab('users')}
                    className="text-left p-5 rounded-3xl bg-[#131627] border border-[#c8b07b]/30 hover:border-[#dfc792] shadow-lg space-y-1 transition-colors"
                  >
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Cloud Users</p>
                    <p className="text-3xl font-black text-[#dfc792]">
                      {(cloudMetrics?.users.total ?? 0).toLocaleString()}
                    </p>
                    <p className="text-[11px] text-emerald-400">
                      {cloudMetrics?.users.active24h ?? 0} active 24h · {cloudMetrics?.users.active7d ?? 0} active 7d
                    </p>
                  </button>
                  <div className="p-5 rounded-3xl bg-[#131627] border border-[#c8b07b]/25 shadow-lg space-y-1">
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Cloud Cards Owned</p>
                    <p className="text-3xl font-black text-emerald-400">
                      {(cloudMetrics?.users.totalCardsAcrossUsers ?? 0).toLocaleString()}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {(cloudMetrics?.users.totalUniqueCardsAcrossUsers ?? 0).toLocaleString()} unique across users
                    </p>
                  </div>
                  <div className="p-5 rounded-3xl bg-[#131627] border border-[#c8b07b]/25 shadow-lg space-y-1">
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Cloud Decks</p>
                    <p className="text-3xl font-black text-sky-400">
                      {(cloudMetrics?.users.totalDecksAcrossUsers ?? 0).toLocaleString()}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {(cloudMetrics?.users.totalBindersAcrossUsers ?? 0).toLocaleString()} binders synced
                    </p>
                  </div>
                  <div className="p-5 rounded-3xl bg-[#131627] border border-[#c8b07b]/25 shadow-lg space-y-1">
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Catalogue Size</p>
                    <p className="text-3xl font-black text-amber-300">
                      {catalogOverview.totalCards.toLocaleString()}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {catalogOverview.totalSets} sets · {catalogOverview.inkablePercent}% inkable
                    </p>
                  </div>
                </div>

                {/* Metric Cards */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="p-5 rounded-3xl bg-[#131627] border border-[#c8b07b]/25 shadow-lg space-y-1">
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total Actions</p>
                    <p className="text-3xl font-black text-[#dfc792]">{summary.totalEvents.toLocaleString()}</p>
                    <p className="text-[11px] text-slate-500">Telemetry logs recorded</p>
                  </div>
                  <div className="p-5 rounded-3xl bg-[#131627] border border-[#c8b07b]/25 shadow-lg space-y-1">
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Cards Collected</p>
                    <p className="text-3xl font-black text-emerald-400">{totalCardsAddedCount.toLocaleString()}</p>
                    <p className="text-[11px] text-slate-500">Total binder additions</p>
                  </div>
                  <div className="p-5 rounded-3xl bg-[#131627] border border-[#c8b07b]/25 shadow-lg space-y-1">
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Wishlist Starred</p>
                    <p className="text-3xl font-black text-amber-300">{totalWishlistCount.toLocaleString()}</p>
                    <p className="text-[11px] text-slate-500">Wanted card tags</p>
                  </div>
                  <div className="p-5 rounded-3xl bg-[#131627] border border-[#c8b07b]/25 shadow-lg space-y-1">
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Search Terms</p>
                    <p className="text-3xl font-black text-sky-400">{topSearches.length}</p>
                    <p className="text-[11px] text-slate-500">Unique searches logged</p>
                  </div>
                </div>

                {/* Search Keywords */}
                <div className="p-6 rounded-3xl bg-[#131627] border border-[#c8b07b]/20 space-y-4">
                  <h2 className="text-sm font-extrabold text-slate-200 flex items-center gap-2">
                    <span>🔍</span> Top Searched Terms
                  </h2>
                  {topSearches.length === 0 ? (
                    <p className="text-xs text-slate-500 italic">No search events recorded yet.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2.5">
                      {topSearches.map(([term, count]) => (
                        <span
                          key={term}
                          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 text-xs font-semibold text-slate-200"
                        >
                          <span className="text-[#dfc792]">"{term}"</span>
                          <span className="text-[10px] px-2 py-0.5 rounded-md bg-[#131627] text-slate-400 font-mono font-bold">
                            {count} searches
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'cards' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Top Added Cards */}
                <div className="p-6 rounded-3xl bg-[#131627] border border-[#c8b07b]/20 space-y-4">
                  <h2 className="text-sm font-extrabold text-slate-200 flex items-center gap-2">
                    <span>🎴</span> Most Collected Lorcana Cards
                  </h2>
                  {topCardsAdded.length === 0 ? (
                    <p className="text-xs text-slate-500 italic">No cards collected yet.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {topCardsAdded.map((card, idx) => (
                        <div
                          key={card.name + card.setCode}
                          className="flex items-center justify-between p-3 rounded-2xl bg-[#1b2038] border border-[#c8b07b]/15 text-xs"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-6 h-6 rounded-full bg-[#131627] border border-[#c8b07b]/30 text-[11px] font-bold text-[#dfc792] flex items-center justify-center shrink-0">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="font-bold text-slate-100 truncate">{card.name}</p>
                              <p className="text-[10px] text-slate-400 font-mono">{card.setCode}</p>
                            </div>
                          </div>
                          <span className="px-2.5 py-1 rounded-xl bg-emerald-950/70 border border-emerald-600/40 text-emerald-300 font-bold text-xs shrink-0">
                            +{card.count} copies
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Top Wishlist */}
                <div className="p-6 rounded-3xl bg-[#131627] border border-[#c8b07b]/20 space-y-4">
                  <h2 className="text-sm font-extrabold text-slate-200 flex items-center gap-2">
                    <span>⭐</span> Most Wanted Wishlist Cards
                  </h2>
                  {topWishlist.length === 0 ? (
                    <p className="text-xs text-slate-500 italic">No wishlist cards yet.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {topWishlist.map((card, idx) => (
                        <div
                          key={card.name + card.setCode}
                          className="flex items-center justify-between p-3 rounded-2xl bg-[#1b2038] border border-[#c8b07b]/15 text-xs"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-6 h-6 rounded-full bg-[#131627] border border-[#c8b07b]/30 text-[11px] font-bold text-amber-400 flex items-center justify-center shrink-0">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="font-bold text-slate-100 truncate">{card.name}</p>
                              <p className="text-[10px] text-slate-400 font-mono">{card.setCode}</p>
                            </div>
                          </div>
                          <span className="px-2.5 py-1 rounded-xl bg-amber-950/70 border border-amber-600/40 text-amber-300 font-bold text-xs shrink-0">
                            ★ {card.count} wants
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'trends' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Ink Breakdown */}
                <div className="p-6 rounded-3xl bg-[#131627] border border-[#c8b07b]/20 space-y-4">
                  <h2 className="text-sm font-extrabold text-slate-200 flex items-center gap-2">
                    <span>🎨</span> Ink Element Popularity
                  </h2>
                  <div className="space-y-3">
                    {(['Amber', 'Amethyst', 'Emerald', 'Ruby', 'Sapphire', 'Steel'] as const).map((ink) => {
                      const count = summary.inkFilterUsage[ink] || 0;
                      const max = Math.max(1, ...Object.values(summary.inkFilterUsage));
                      const pct = Math.round((count / max) * 100);
                      return (
                        <div key={ink} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span className={`inline-flex items-center gap-2 ${INK_STYLES[ink].text}`}>
                              <LorcanaInkIcon ink={ink} className="w-4 h-4" />
                              {ink}
                            </span>
                            <span className="text-slate-400 font-mono">{count} clicks</span>
                          </div>
                          <div className="h-2.5 w-full bg-[#1b2038] rounded-full overflow-hidden border border-slate-700">
                            <div
                              className={`h-full rounded-full transition-all ${INK_STYLES[ink].dot}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Set Popularity */}
                <div className="p-6 rounded-3xl bg-[#131627] border border-[#c8b07b]/20 space-y-4">
                  <h2 className="text-sm font-extrabold text-slate-200 flex items-center gap-2">
                    <span>📦</span> Set Interaction Rates
                  </h2>
                  {Object.keys(summary.setFilterUsage).length === 0 ? (
                    <p className="text-xs text-slate-500 italic">No set filters logged yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {Object.entries(summary.setFilterUsage)
                        .sort(([, a], [, b]) => b - a)
                        .map(([setCode, count]) => (
                          <div
                            key={setCode}
                            className="flex items-center justify-between p-3 rounded-2xl bg-[#1b2038] border border-[#c8b07b]/15 text-xs"
                          >
                            <span className="font-bold text-slate-200">{setCode}</span>
                            <span className="px-2.5 py-1 rounded-lg bg-[#131627] text-slate-300 font-mono text-xs font-bold">
                              {count} views
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'events' && (
              <div className="p-6 rounded-3xl bg-[#131627] border border-[#c8b07b]/20 space-y-4 flex-1 flex flex-col">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-extrabold text-slate-200">Chronological Telemetry Stream</h2>
                  <span className="text-xs text-slate-400 font-mono">Last {summary.eventsLog?.length || 0} events</span>
                </div>

                <div className="space-y-2 font-mono text-xs max-h-[500px] overflow-y-auto pr-2 flex-1">
                  {summary.eventsLog?.length === 0 ? (
                    <p className="text-slate-500 italic py-8 text-center">No telemetry events captured yet.</p>
                  ) : (
                    summary.eventsLog?.map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-center gap-3 p-3 rounded-2xl bg-[#1b2038] border border-[#c8b07b]/10 text-slate-300"
                      >
                        <span className="text-[10px] text-slate-500 shrink-0">
                          {new Date(ev.timestamp).toLocaleTimeString()}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-[#131627] text-[#dfc792] text-[10px] font-bold uppercase shrink-0">
                          {ev.category}
                        </span>
                        <span className="font-bold text-slate-100 shrink-0">{ev.action}</span>
                        <span className="text-slate-400 truncate">{ev.label || '-'}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {activeTab === 'ga4' && (
              <div className="p-6 rounded-3xl bg-[#131627] border border-[#c8b07b]/20 space-y-5 max-w-2xl">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-2xl">
                    📈
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-100">Google Analytics 4 (GA4)</h2>
                    <p className="text-xs text-slate-400">Connect Google Analytics for global visitor insights.</p>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-[#1b2038] border border-[#c8b07b]/20 space-y-3 text-xs">
                  <p className="font-semibold text-slate-200">How to set up:</p>
                  <ol className="list-decimal list-inside space-y-1.5 text-slate-300 text-[11px]">
                    <li>Create a Web Stream in your Google Analytics property.</li>
                    <li>Copy your Measurement ID (<code className="text-amber-300">G-XXXXXXXXXX</code>).</li>
                    <li>
                      Add to your <code className="text-emerald-300">.env.local</code>:
                      <pre className="mt-1.5 p-2.5 rounded-xl bg-black/60 text-[#dfc792] font-mono text-[11px]">
                        VITE_GA_MEASUREMENT_ID=G-XXXXXXXXXX
                      </pre>
                    </li>
                  </ol>
                </div>

                <div className="flex items-center justify-between p-4 rounded-2xl bg-[#1b2038] border border-slate-700 text-xs">
                  <span className="text-slate-400 font-medium">Measurement Status:</span>
                  {gaId ? (
                    <span className="font-bold text-emerald-400">Connected ({gaId})</span>
                  ) : (
                    <span className="font-bold text-amber-400">Local Telemetry Mode (Standalone)</span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
