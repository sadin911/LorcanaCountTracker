import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ALL_CARDS } from '../../data/catalogue';
import { useScrollLock } from '../../hooks/useScrollLock';
import { useAuthStore } from '../../store/authStore';
import { useCollectionStore } from '../../store/collectionStore';
import { totalCopies } from '../../types/collection';

const FAMILY_ICONS = ['👨‍👩‍👧‍👦', '🏰', '✨', '👑', '🪄', '💎'];

interface FamilyModeModalProps {
  open: boolean;
  onClose: () => void;
  initialJoinCode?: string | null;
}

export function FamilyModeModal({
  open,
  onClose,
  initialJoinCode = null,
}: FamilyModeModalProps) {
  useScrollLock(open);

  const user = useAuthStore((s) => s.user);
  const signIn = useAuthStore((s) => s.signIn);

  const familiesMap = useCollectionStore((s) => s.families);
  const activeFamilyId = useCollectionStore((s) => s.activeFamilyId);
  const cloudLoadedUid = useCollectionStore((s) => s.cloudLoadedUid);
  const setActiveFamily = useCollectionStore((s) => s.setActiveFamily);
  const createFamilyVault = useCollectionStore((s) => s.createFamilyVault);
  const joinFamilyVault = useCollectionStore((s) => s.joinFamilyVault);
  const leaveFamilyVault = useCollectionStore((s) => s.leaveFamilyVault);
  const rotateFamilyInvite = useCollectionStore((s) => s.rotateFamilyInvite);

  const [newName, setNewName] = useState('');
  const [newIcon, setNewIcon] = useState(FAMILY_ICONS[0]);
  const [seedFromCurrent, setSeedFromCurrent] = useState(false);
  const [joinCode, setJoinCode] = useState(initialJoinCode ?? '');

  const [isWorking, setIsWorking] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copyAnnouncement, setCopyAnnouncement] = useState('');
  const [confirmLeaveId, setConfirmLeaveId] = useState<string | null>(null);

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAnnouncementRef = useRef('');

  useEffect(() => {
    if (initialJoinCode) {
      setJoinCode(initialJoinCode);
    }
  }, [initialJoinCode]);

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
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  if (!open) return null;

  const families = Object.values(familiesMap).sort((a, b) => a.createdAt - b.createdAt);
  const isCloudSignedIn = Boolean(user && cloudLoadedUid === user.uid);

  const handleCreateFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setIsWorking(true);
    setFeedback(null);
    try {
      const created = await createFamilyVault(newName.trim(), newIcon, seedFromCurrent);
      setNewName('');
      setSeedFromCurrent(false);
      setFeedback({
        type: 'ok',
        text: `Created shared vault "${created.name}" and switched to it.`,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to create Family Vault.',
      });
    } finally {
      setIsWorking(false);
    }
  };

  const handleJoinFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setIsWorking(true);
    setFeedback(null);
    try {
      const joined = await joinFamilyVault(joinCode.trim());
      setJoinCode('');
      setFeedback({
        type: 'ok',
        text: `Joined shared vault "${joined.name}" successfully.`,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to join Family Vault.',
      });
    } finally {
      setIsWorking(false);
    }
  };

  const handleCopyText = async (key: string, text: string, label: string) => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      let msg = `${label} copied`;
      if (msg === lastAnnouncementRef.current) msg += '\u00A0';
      lastAnnouncementRef.current = msg;
      setCopyAnnouncement(msg);
    } catch {
      setCopyAnnouncement('Copy failed');
    }
    copyTimerRef.current = setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
      setCopyAnnouncement('');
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
        data-testid="family-mode-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto overscroll-contain scrollbar-thin rounded-2xl border border-[#c8b07b]/40 bg-[#131627]/95 backdrop-blur-xl p-4 sm:p-5 space-y-4 text-slate-100 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[#c8b07b]/20 pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-xl shrink-0">👨‍👩‍👧‍👦</span>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-[#dfc792] truncate">
                Family Mode — Shared Collection Vaults
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Collaborate on one real-time Lorcana binder &amp; check decks together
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

        {/* Screen-reader copy status */}
        <span role="status" className="sr-only">
          {copyAnnouncement}
        </span>

        {/* Overview / Sign-In Notice */}
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-indigo-100 space-y-2">
          <p className="leading-relaxed">
            Create a <strong>Shared Family Vault</strong> so family members or teammates can add and
            remove cards in real time using delta-only cloud sync, and build 60-card decks against
            your combined pool.
          </p>
          {!isCloudSignedIn && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
              <span>
                Sign in with Google to sync vaults across devices and invite others (Guest vaults
                work locally on this device).
              </span>
              <button
                type="button"
                onClick={() => void signIn()}
                className="rounded-lg border border-[#c8b07b]/50 bg-[#1b2038] px-2.5 py-1 text-[11px] font-bold text-[#dfc792] hover:bg-[#252c4d]"
              >
                Sign In with Google
              </button>
            </div>
          )}
        </div>

        {feedback && (
          <div
            data-testid="family-feedback"
            className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
              feedback.type === 'ok'
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                : 'border-rose-500/40 bg-rose-500/15 text-rose-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Joined Family Vaults */}
        {families.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-slate-200">
                Your Family Vaults ({families.length})
              </h3>
              {activeFamilyId && (
                <button
                  type="button"
                  data-testid="btn-exit-family-view"
                  onClick={() => {
                    setActiveFamily(null);
                    onClose();
                  }}
                  className="text-[11px] font-bold text-[#dfc792] hover:text-[#f3e5c8] underline underline-offset-2"
                >
                  Switch to Personal Binder
                </button>
              )}
            </div>

            {families.map((fam) => {
              const isActive = fam.id === activeFamilyId;
              const entries = Object.values(fam.cards || {});
              let uniqueOwned = 0;
              let totalCount = 0;
              for (const entry of entries) {
                const count = totalCopies(entry.variants);
                if (count > 0) {
                  uniqueOwned++;
                  totalCount += count;
                }
              }
              const pct = ALL_CARDS.length ? Math.round((uniqueOwned / ALL_CARDS.length) * 100) : 0;
              const isOwner = !user || fam.ownerUid === user.uid || fam.ownerUid === 'guest-local';
              const memberList = Object.values(fam.members || {});
              const inviteUrl =
                typeof window !== 'undefined'
                  ? `${window.location.origin}/?joinFamily=${fam.inviteCode}`
                  : '';

              return (
                <div
                  key={fam.id}
                  data-testid={`family-card-${fam.id}`}
                  className={`rounded-2xl border p-3.5 space-y-3 transition ${
                    isActive
                      ? 'border-[#dfc792]/70 bg-[#1b2038]'
                      : 'border-slate-800 bg-[#15182a]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-2xl shrink-0">{fam.icon || '👨‍👩‍👧‍👦'}</span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-sm font-extrabold text-white truncate">{fam.name}</p>
                          <span className="rounded-md bg-indigo-500/20 border border-indigo-400/30 px-1.5 py-0.5 text-[10px] font-bold text-indigo-200">
                            {fam.memberUids.length} {fam.memberUids.length === 1 ? 'member' : 'members'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          {uniqueOwned.toLocaleString()} distinct ({pct}%) · {totalCount.toLocaleString()} copies
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isActive ? (
                        <span className="rounded-xl border border-emerald-500/40 bg-emerald-500/20 px-2.5 py-1 text-xs font-bold text-emerald-200">
                          Active Vault
                        </span>
                      ) : (
                        <button
                          type="button"
                          data-testid={`btn-activate-family-${fam.id}`}
                          onClick={() => {
                            setActiveFamily(fam.id);
                            onClose();
                          }}
                          className="rounded-xl bg-gradient-to-r from-[#dfc792] via-[#c8b07b] to-[#b39552] px-3 py-1.5 text-xs font-extrabold text-[#131627] hover:brightness-110"
                        >
                          Use Vault
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Invite Code Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#0d0f1a]/80 px-3 py-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-slate-400">Invite Code:</span>
                      <code
                        data-testid="family-invite-code"
                        className="rounded bg-slate-800 px-2 py-0.5 font-mono text-xs font-bold tracking-wider text-[#dfc792]"
                      >
                        {fam.inviteCode}
                      </code>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopyText(`code-${fam.id}`, fam.inviteCode, 'Invite code')}
                        className="flex min-h-[28px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-800"
                      >
                        <span>{copiedKey === `code-${fam.id}` ? '✓ Copied' : 'Copy Code'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopyText(`link-${fam.id}`, inviteUrl, 'Invite link')}
                        className="flex min-h-[28px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-800"
                      >
                        <span>{copiedKey === `link-${fam.id}` ? '✓ Link Copied' : 'Copy Link'}</span>
                      </button>

                      {isOwner && (
                        <button
                          type="button"
                          onClick={async () => {
                            const next = await rotateFamilyInvite(fam.id);
                            setFeedback({ type: 'ok', text: `Rotated invite code to: ${next}` });
                          }}
                          title="Generate a new invite code"
                          className="flex min-h-[28px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-[11px] font-semibold text-slate-300 hover:text-white"
                        >
                          Rotate
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Members + Leave/Delete */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {memberList.map((m) => (
                        <span
                          key={m.uid}
                          className="inline-flex items-center gap-1 rounded-full border border-slate-700/80 bg-[#0d0f1a]/60 px-2.5 py-0.5 text-[11px] text-slate-200"
                        >
                          {m.role === 'owner' && <span className="text-amber-400">👑</span>}
                          <span>{m.displayName}</span>
                        </span>
                      ))}
                    </div>

                    {confirmLeaveId === fam.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await leaveFamilyVault(fam.id);
                            setConfirmLeaveId(null);
                          }}
                          className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-500"
                        >
                          Confirm {fam.memberUids.length <= 1 ? 'Delete' : 'Leave'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmLeaveId(null)}
                          className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmLeaveId(fam.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20"
                      >
                        <span>{fam.memberUids.length <= 1 ? 'Delete Vault' : 'Leave Vault'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Create New Family Vault */}
        <form
          onSubmit={handleCreateFamily}
          className="rounded-2xl border border-[#c8b07b]/25 bg-[#1b2038]/60 p-3.5 space-y-3"
        >
          <p className="text-xs font-bold text-[#dfc792]">Create Shared Family Vault</p>

          <div className="flex flex-wrap gap-1.5">
            {FAMILY_ICONS.map((icon) => (
              <button
                key={icon}
                type="button"
                onClick={() => setNewIcon(icon)}
                className={`h-8 w-8 rounded-lg border text-sm transition ${
                  newIcon === icon
                    ? 'border-[#dfc792] bg-[#c8b07b]/20'
                    : 'border-slate-700 bg-[#0d0f1a]/60 hover:border-slate-500'
                }`}
              >
                {icon}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              data-testid="family-name-input"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Vault name (e.g. Smith Family Vault)"
              className="h-10 flex-1 rounded-xl border border-slate-700 bg-[#0d0f1a] px-3 text-xs text-white placeholder:text-slate-500 focus:border-[#c8b07b] focus:outline-none"
            />
            <button
              type="submit"
              disabled={isWorking || !newName.trim()}
              data-testid="btn-create-family"
              className="h-10 rounded-xl bg-gradient-to-r from-[#dfc792] via-[#c8b07b] to-[#b39552] px-4 text-xs font-extrabold text-[#131627] hover:brightness-110 disabled:opacity-50"
            >
              + Create Vault
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              data-testid="family-seed-checkbox"
              checked={seedFromCurrent}
              onChange={(e) => setSeedFromCurrent(e.target.checked)}
              className="h-4 w-4 rounded border-slate-600 bg-[#0d0f1a] text-[#c8b07b]"
            />
            <span>Copy cards from current binder into this shared vault</span>
          </label>
        </form>

        {/* Join Existing Family by Invite Code */}
        <form
          onSubmit={handleJoinFamily}
          className="rounded-2xl border border-slate-800 bg-[#1b2038]/40 p-3.5 space-y-2.5"
        >
          <p className="text-xs font-bold text-slate-200">Join Family Vault with Invite Code</p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              data-testid="family-join-code-input"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="Enter 6-character code (e.g. 7K9P2M)"
              className="h-10 flex-1 rounded-xl border border-slate-700 bg-[#0d0f1a] px-3 font-mono text-xs uppercase tracking-wider text-white placeholder:text-slate-500 focus:border-[#c8b07b] focus:outline-none"
            />
            <button
              type="submit"
              disabled={isWorking || !joinCode.trim()}
              data-testid="btn-join-family"
              className="h-10 rounded-xl border border-indigo-400/50 bg-indigo-500/20 px-4 text-xs font-bold text-indigo-100 hover:bg-indigo-500/30 disabled:opacity-50"
            >
              Join Vault
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
