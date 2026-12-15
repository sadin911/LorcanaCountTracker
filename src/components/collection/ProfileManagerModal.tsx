import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { PROFILE_ICONS } from '../../constants/lorcana';
import { useCollectionStore } from '../../store/collectionStore';
import { totalCopies } from '../../types/collection';

interface ProfileManagerModalProps {
  onClose: () => void;
  onOpenFamilyMode?: () => void;
  onOpenMcpGuide?: () => void;
}

export function ProfileManagerModal({
  onClose,
  onOpenFamilyMode,
  onOpenMcpGuide,
}: ProfileManagerModalProps) {
  const profiles = useCollectionStore((s) => s.profiles);
  const activeProfileId = useCollectionStore((s) => s.activeProfileId);
  const familiesMap = useCollectionStore((s) => s.families);
  const activeFamilyId = useCollectionStore((s) => s.activeFamilyId);
  const createProfile = useCollectionStore((s) => s.createProfile);
  const switchProfile = useCollectionStore((s) => s.switchProfile);
  const renameProfile = useCollectionStore((s) => s.renameProfile);
  const deleteProfile = useCollectionStore((s) => s.deleteProfile);
  const setActiveFamily = useCollectionStore((s) => s.setActiveFamily);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newIcon, setNewIcon] = useState(PROFILE_ICONS[0]);

  const list = Object.values(profiles);
  const familyList = Object.values(familiesMap).sort((a, b) => a.createdAt - b.createdAt);
  const isLastBinder = list.length <= 1;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submitCreate = () => {
    if (!newName.trim()) return;
    createProfile(newName, newIcon);
    setNewName('');
    setShowCreate(false);
    onClose();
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
        data-testid="binder-manager-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto scrollbar-thin rounded-2xl border border-[#c8b07b]/40 bg-[#131627] p-4 space-y-3"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-100">Binders</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg bg-slate-800 text-slate-400 hover:text-slate-100"
          >
            ✕
          </button>
        </div>

        <div className="space-y-1.5">
          {list.map((p) => {
            const distinct = Object.keys(p.cards).length;
            const copies = Object.values(p.cards).reduce((n, e) => n + totalCopies(e.variants), 0);
            const isActive = !activeFamilyId && p.id === activeProfileId;

            return (
              <div
                key={p.id}
                data-testid={`binder-row-${p.id}`}
                className={`rounded-xl border p-2.5 ${
                  isActive ? 'border-[#dfc792]/60 bg-[#1b2038]' : 'border-slate-800 bg-slate-950/40'
                }`}
              >
                {editingId === p.id ? (
                  <div className="flex items-center gap-2">
                    <span className="text-lg">{p.icon}</span>
                    <input
                      autoFocus
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          renameProfile(p.id, editingName);
                          setEditingId(null);
                        }
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      className="flex-1 px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        renameProfile(p.id, editingName);
                        setEditingId(null);
                      }}
                      className="px-2 py-1 rounded-lg bg-sky-600 text-white text-[11px] font-bold"
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="text-lg shrink-0">{p.icon}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-bold text-slate-100 truncate">{p.name}</p>
                        {isActive && (
                          <span className="px-1.5 rounded bg-sky-600 text-white text-[9px] font-bold shrink-0">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-500">
                        {distinct} distinct · {copies} copies
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {!isActive && (
                        <button
                          type="button"
                          onClick={() => {
                            switchProfile(p.id);
                            onClose();
                          }}
                          className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-slate-200"
                        >
                          Use
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Rename ${p.name}`}
                        onClick={() => {
                          setEditingId(p.id);
                          setEditingName(p.name);
                        }}
                        className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px]"
                      >
                        ✏️
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${p.name}`}
                        disabled={isLastBinder}
                        title={isLastBinder ? 'You must keep at least one binder' : undefined}
                        onClick={() => {
                          if (window.confirm(`Delete "${p.name}" and everything in it?`)) void deleteProfile(p.id);
                        }}
                        className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-rose-900/60 text-[11px] disabled:opacity-30 disabled:hover:bg-slate-800"
                      >
                        🗑️
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {showCreate ? (
          <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-2.5 space-y-2">
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitCreate();
                if (e.key === 'Escape') setShowCreate(false);
              }}
              placeholder="Binder name"
              className="w-full px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
            />
            <div className="flex flex-wrap gap-1">
              {PROFILE_ICONS.map((icon) => (
                <button
                  key={icon}
                  type="button"
                  onClick={() => setNewIcon(icon)}
                  className={`w-8 h-8 rounded-lg border text-sm ${
                    newIcon === icon ? 'border-sky-500 bg-sky-950/40' : 'border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  {icon}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={submitCreate}
                disabled={!newName.trim()}
                className="flex-1 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold disabled:opacity-40"
              >
                Create binder
              </button>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="w-full py-2 rounded-xl border border-dashed border-slate-700 text-xs font-bold text-slate-400 hover:border-sky-600 hover:text-sky-300"
          >
            + New binder
          </button>
        )}

        {/* Family Mode — Shared Vaults */}
        <div className="pt-2 border-t border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-indigo-200 flex items-center gap-1.5">
              <span>👨‍👩‍👧‍👦</span>
              <span>Family Mode — Shared Vaults</span>
            </h3>
            {onOpenFamilyMode && (
              <button
                type="button"
                data-testid="btn-open-family-from-binders"
                onClick={() => {
                  onClose();
                  onOpenFamilyMode();
                }}
                className="text-[11px] font-bold text-[#dfc792] hover:underline"
              >
                Manage Family Mode
              </button>
            )}
          </div>

          {familyList.length > 0 ? (
            <div className="space-y-1.5">
              {familyList.map((fam) => {
                const isActive = activeFamilyId === fam.id;
                const distinct = Object.keys(fam.cards || {}).length;
                const copies = Object.values(fam.cards || {}).reduce(
                  (n, e) => n + totalCopies(e.variants),
                  0
                );
                return (
                  <div
                    key={fam.id}
                    data-testid={`family-binder-row-${fam.id}`}
                    className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 ${
                      isActive
                        ? 'border-indigo-400/60 bg-indigo-500/15'
                        : 'border-slate-800 bg-slate-950/40'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-lg shrink-0">{fam.icon || '👨‍👩‍👧‍👦'}</span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold text-slate-100 truncate">{fam.name}</p>
                          <span className="px-1.5 rounded bg-indigo-500/30 text-indigo-200 text-[9px] font-bold shrink-0">
                            Family · {fam.memberUids.length}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-400">
                          {distinct} distinct · {copies} copies
                        </p>
                      </div>
                    </div>
                    {isActive ? (
                      <span className="px-2 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 text-[10px] font-bold shrink-0">
                        Active
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveFamily(fam.id);
                          onClose();
                        }}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold shrink-0"
                      >
                        Use Vault
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFamilyMode?.();
              }}
              className="w-full py-2 rounded-xl border border-dashed border-indigo-500/40 bg-indigo-500/5 text-xs font-bold text-indigo-200 hover:bg-indigo-500/15"
            >
              + Create or Join Shared Family Vault
            </button>
          )}

          {onOpenMcpGuide && (
            <button
              type="button"
              data-testid="btn-open-mcp-from-binders"
              onClick={() => {
                onClose();
                onOpenMcpGuide();
              }}
              className="w-full py-2 rounded-xl border border-[#c8b07b]/30 bg-[#1b2038]/80 hover:bg-[#252c4d] text-xs font-bold text-[#dfc792] transition-colors flex items-center justify-center gap-1.5"
            >
              <span>🤖</span>
              <span>Connect AI Assistant (MCP OAuth)</span>
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
