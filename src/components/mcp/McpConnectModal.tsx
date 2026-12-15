import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useScrollLock } from '../../hooks/useScrollLock';

export function McpConnectModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  useScrollLock(open);

  const [copiedKey, setCopiedKey] = useState<'url' | 'json' | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAnnouncementRef = useRef('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!open) return null;

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://lore.tcgcount.com';
  const mcpUrl = `${origin}/mcp`;

  const sampleConfig = JSON.stringify(
    {
      mcpServers: {
        lorcanacounttracker: {
          url: mcpUrl,
        },
      },
    },
    null,
    2
  );

  const handleCopy = async (kind: 'url' | 'json', text: string) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(kind);
      let msg = kind === 'url' ? 'MCP URL copied' : 'JSON config copied';
      if (msg === lastAnnouncementRef.current) msg += '\u00A0';
      lastAnnouncementRef.current = msg;
      setAnnouncement(msg);
    } catch {
      setAnnouncement('Copy failed');
    }
    timerRef.current = setTimeout(() => {
      setCopiedKey((prev) => (prev === kind ? null : prev));
      setAnnouncement('');
    }, 2200);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/80 backdrop-blur-sm animate-fade-in"
      style={{
        paddingTop: 'max(0.75rem, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))',
        paddingLeft: 'max(0.75rem, env(safe-area-inset-left, 0px))',
        paddingRight: 'max(0.75rem, env(safe-area-inset-right, 0px))',
      }}
      onClick={onClose}
    >
      <div
        data-testid="mcp-connect-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto overscroll-contain scrollbar-thin rounded-2xl border border-[#c8b07b]/40 bg-[#131627]/95 backdrop-blur-xl p-4 sm:p-5 space-y-4 text-slate-100 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[#c8b07b]/20 pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-xl shrink-0">🤖</span>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-[#dfc792] truncate">
                Connect AI Assistant (Remote MCP OAuth 2.1)
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Streamable HTTP endpoint with Google Sign-In + PKCE S256
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 text-slate-300 hover:text-white flex items-center justify-center shrink-0"
          >
            ✕
          </button>
        </div>

        <span role="status" className="sr-only">
          {announcement}
        </span>

        <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-indigo-100 leading-relaxed">
          Connect <strong>Claude, Cursor, or Antigravity</strong> to your Lorcana binders,
          Family Mode shared vaults, and 60-card decks via Remote MCP + OAuth 2.1. Your AI client
          will automatically launch Google Sign-In on this domain — no manual API keys required.
        </div>

        {/* Endpoint URL */}
        <div className="space-y-1.5">
          <p className="text-xs font-bold text-slate-200">Remote MCP Server URL (Streamable HTTP)</p>
          <div className="flex gap-2">
            <input
              type="text"
              readOnly
              data-testid="mcp-endpoint-url"
              value={mcpUrl}
              className="h-10 flex-1 min-w-0 rounded-xl border border-slate-700 bg-[#0d0f1a] px-3 font-mono text-xs text-[#dfc792]"
            />
            <button
              type="button"
              data-testid="btn-copy-mcp-url"
              onClick={() => handleCopy('url', mcpUrl)}
              className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-[#c8b07b]/40 bg-[#1b2038] px-3 text-xs font-bold text-[#dfc792] hover:bg-[#252c4d]"
            >
              <span>{copiedKey === 'url' ? '✓ Copied' : 'Copy URL'}</span>
            </button>
          </div>
        </div>

        {/* Capabilities Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div className="rounded-xl border border-slate-800 bg-[#1b2038]/60 p-3 space-y-1">
            <p className="font-bold text-[#dfc792]">✨ Lorcana Catalogue &amp; Prices</p>
            <p className="text-[11px] text-slate-400">
              Search 3,500+ cards by Ink, Cost, Inkwell, Story, Rarity, and live USD market prices.
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#1b2038]/60 p-3 space-y-1">
            <p className="font-bold text-indigo-200">👨‍👩‍👧‍👦 Binders &amp; Family Mode</p>
            <p className="text-[11px] text-slate-400">
              Add, remove, or update Normal/Foil counts in personal binders and Family Vaults via delta sync.
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#1b2038]/60 p-3 space-y-1">
            <p className="font-bold text-emerald-300">🃏 60-Card Deck Builder</p>
            <p className="text-[11px] text-slate-400">
              Create/edit decks, check 2-Ink &amp; 4-copy legality, compute missing cards, and simulate 7-card hands.
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#1b2038]/60 p-3 space-y-1">
            <p className="font-bold text-sky-300">🔐 OAuth 2.1 + PKCE S256</p>
            <p className="text-[11px] text-slate-400">
              Supports RFC 9728/8414 discovery, Dynamic Client Registration, and per-user Firestore rules.
            </p>
          </div>
        </div>

        {/* Config Snippet */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-slate-300">Sample MCP Client JSON Config</p>
            <button
              type="button"
              onClick={() => handleCopy('json', sampleConfig)}
              className="text-[11px] font-bold text-[#dfc792] hover:underline"
            >
              {copiedKey === 'json' ? '✓ JSON Copied' : 'Copy JSON'}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-xl border border-slate-800 bg-[#0d0f1a] p-3 font-mono text-[11px] text-slate-300">
            {sampleConfig}
          </pre>
        </div>
      </div>
    </div>,
    document.body
  );
}
