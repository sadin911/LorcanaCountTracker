import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  encodeShareSnapshot,
  publishSharedCollection,
  type SharedCollectionPayload,
} from '../../services/shareService';
import { useAuthStore } from '../../store/authStore';
import { selectActiveCollection, useCollectionStore } from '../../store/collectionStore';
import { isFirebaseConfigured } from '../../utils/firebase';

interface ShareCollectionModalProps {
  open: boolean;
  onClose: () => void;
}

export function ShareCollectionModal({ open, onClose }: ShareCollectionModalProps) {
  const activeCollection = useCollectionStore(selectActiveCollection);
  const user = useAuthStore((s) => s.user);

  const [shareUrl, setShareUrl] = useState('');
  const [shareMode, setShareMode] = useState<'cloud' | 'offline' | null>(null);
  const [copied, setCopied] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleGenerateShareLink = async () => {
    setIsPublishing(true);
    setCopied(false);

    const payload: SharedCollectionPayload = {
      version: 1,
      binderName: activeCollection?.name ?? 'My Main Binder',
      binderIcon: activeCollection?.icon ?? '📘',
      ownerName: user?.displayName ?? 'Guest Illumineer',
      ...(user?.uid ? { ownerUid: user.uid } : {}),
      createdAt: Date.now(),
      cards: activeCollection?.cards ?? {},
    };

    try {
      if (isFirebaseConfigured && user) {
        const shareId = `lore-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        await publishSharedCollection(shareId, payload);
        setShareUrl(`${window.location.origin}/share/${shareId}`);
        setShareMode('cloud');
      } else {
        const token = encodeShareSnapshot(payload);
        setShareUrl(`${window.location.origin}/?shareData=${token}`);
        setShareMode('offline');
      }
    } catch {
      const token = encodeShareSnapshot(payload);
      setShareUrl(`${window.location.origin}/?shareData=${token}`);
      setShareMode('offline');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
      onClick={onClose}
      data-testid="share-modal"
    >
      <div
        className="w-full max-w-lg rounded-3xl border border-[#c8b07b]/40 bg-[#131627] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#c8b07b]/20 bg-[#1b2038]/80">
          <div className="flex items-center gap-2.5">
            <span className="text-xl">🔗</span>
            <div>
              <h2 className="text-sm sm:text-base font-black text-[#dfc792]">
                Share Collection
              </h2>
              <p className="text-[11px] text-slate-400">Read-only snapshot link</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share modal"
            className="w-8 h-8 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 font-bold text-sm"
          >
            ✕
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs leading-relaxed text-slate-300">
            Create a read-only link so friends can browse the cards in{' '}
            <strong className="text-[#dfc792]">
              {activeCollection?.icon ?? '📘'} {activeCollection?.name ?? 'My Main Binder'}
            </strong>
            . {user && isFirebaseConfigured
              ? 'Signed-in links are saved to Cloud Firestore with offline fallback.'
              : 'Guest links are encoded directly into the URL so they work offline without login.'}
          </p>

          <button
            type="button"
            data-testid="btn-generate-share-link"
            onClick={() => void handleGenerateShareLink()}
            disabled={isPublishing}
            className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#dfc792] via-[#c8b07b] to-[#b39552] hover:brightness-110 active:scale-[0.99] text-[#131627] text-xs font-extrabold shadow-md disabled:opacity-50 transition-all"
          >
            {isPublishing ? 'Generating link…' : '🔗 Generate Share Link'}
          </button>

          {shareUrl && (
            <div className="rounded-2xl border border-[#c8b07b]/25 bg-[#0d0f1b] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-emerald-300 font-bold">
                  {shareMode === 'cloud'
                    ? '✓ Published to Cloud'
                    : '✓ Offline URL Snapshot Ready'}
                </span>
                <a
                  href={shareUrl}
                  data-testid="share-preview-link"
                  className="text-[#dfc792] hover:underline font-semibold"
                >
                  Preview →
                </a>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  data-testid="share-url-input"
                  value={shareUrl}
                  className="flex-1 min-w-0 rounded-xl border border-slate-700 bg-[#1b2038] px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none"
                />
                <button
                  type="button"
                  data-testid="btn-copy-share-url"
                  onClick={() => void handleCopy()}
                  className="px-3.5 py-2 rounded-xl border border-[#c8b07b]/40 bg-[#1b2038] hover:bg-[#252c4d] text-xs font-bold text-[#dfc792] shrink-0 transition-colors"
                >
                  {copied ? 'Copied!' : 'Copy'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
