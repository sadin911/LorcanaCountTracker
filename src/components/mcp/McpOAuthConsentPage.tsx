import { useMemo, useState } from 'react';
import { useAuthStore } from '../../store/authStore';
import { useCollectionStore } from '../../store/collectionStore';
import { auth, isFirebaseConfigured } from '../../utils/firebase';

interface OAuthAuthorizeParams {
  clientId: string;
  redirectUri: string;
  responseType: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  state: string;
  scope: string;
}

function parseAuthorizeParams(): OAuthAuthorizeParams {
  if (typeof window === 'undefined') {
    return {
      clientId: '',
      redirectUri: '',
      responseType: '',
      codeChallenge: '',
      codeChallengeMethod: '',
      state: '',
      scope: 'lorcana:read lorcana:write',
    };
  }
  const sp = new URLSearchParams(window.location.search);
  return {
    clientId: sp.get('client_id') ?? '',
    redirectUri: sp.get('redirect_uri') ?? '',
    responseType: sp.get('response_type') ?? '',
    codeChallenge: sp.get('code_challenge') ?? '',
    codeChallengeMethod: sp.get('code_challenge_method') ?? 'S256',
    state: sp.get('state') ?? '',
    scope: sp.get('scope') ?? 'lorcana:read lorcana:write',
  };
}

function getSafeRedirectDisplay(rawUri: string): { valid: boolean; originLabel: string } {
  try {
    const parsed = new URL(rawUri);
    const proto = parsed.protocol.toLowerCase();
    if (
      proto === 'javascript:' ||
      proto === 'data:' ||
      proto === 'vbscript:' ||
      proto === 'file:'
    ) {
      return { valid: false, originLabel: 'Unsafe URI scheme' };
    }
    if (proto === 'http:') {
      const host = parsed.hostname.toLowerCase();
      if (host !== 'localhost' && host !== '127.0.0.1' && host !== '[::1]') {
        return { valid: false, originLabel: parsed.origin };
      }
    }
    return {
      valid: true,
      originLabel: parsed.host ? `${parsed.protocol}//${parsed.host}` : rawUri,
    };
  } catch {
    return { valid: false, originLabel: 'Invalid redirect URL' };
  }
}

export function McpOAuthConsentPage({ onBackToApp }: { onBackToApp: () => void }) {
  const user = useAuthStore((s) => s.user);
  const authLoading = useAuthStore((s) => s.loading);
  const signIn = useAuthStore((s) => s.signIn);

  const profilesMap = useCollectionStore((s) => s.profiles);
  const familiesMap = useCollectionStore((s) => s.families);

  const params = useMemo(() => parseAuthorizeParams(), []);
  const redirectMeta = useMemo(
    () => getSafeRedirectDisplay(params.redirectUri),
    [params.redirectUri]
  );

  const [defaultTargetId, setDefaultTargetId] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const binders = useMemo(() => Object.values(profilesMap), [profilesMap]);
  const families = useMemo(
    () => Object.values(familiesMap).sort((a, b) => a.createdAt - b.createdAt),
    [familiesMap]
  );

  const isParamsValid =
    params.responseType === 'code' &&
    Boolean(params.redirectUri) &&
    redirectMeta.valid &&
    Boolean(params.codeChallenge) &&
    params.codeChallengeMethod === 'S256';

  const handleApprove = async () => {
    if (!auth?.currentUser) {
      setError('Please sign in with Google before authorizing MCP access.');
      return;
    }
    setSubmitting(true);
    setError(null);

    try {
      const idToken = await auth.currentUser.getIdToken(true);
      const refreshToken = auth.currentUser.refreshToken;
      if (!refreshToken) {
        throw new Error(
          'Missing Firebase refresh token. Please sign out and sign in again to authorize.'
        );
      }

      const res = await fetch('/api/oauth/issue-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          firebaseRefreshToken: refreshToken,
          clientId: params.clientId,
          redirectUri: params.redirectUri,
          codeChallenge: params.codeChallenge,
          codeChallengeMethod: params.codeChallengeMethod,
          scope: params.scope,
          ...(defaultTargetId ? { defaultTargetId } : {}),
        }),
      });

      const data = (await res.json()) as {
        code?: string;
        error_description?: string;
        error?: string;
      };
      if (!res.ok || !data.code) {
        throw new Error(data.error_description || data.error || 'Failed to issue OAuth code.');
      }

      const callbackUrl = new URL(params.redirectUri);
      callbackUrl.searchParams.set('code', data.code);
      if (params.state) callbackUrl.searchParams.set('state', params.state);
      window.location.assign(callbackUrl.toString());
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Authorization failed.');
      setSubmitting(false);
    }
  };

  const handleDeny = () => {
    if (!redirectMeta.valid || !params.redirectUri) {
      onBackToApp();
      return;
    }
    const callbackUrl = new URL(params.redirectUri);
    callbackUrl.searchParams.set('error', 'access_denied');
    if (params.state) callbackUrl.searchParams.set('state', params.state);
    window.location.assign(callbackUrl.toString());
  };

  return (
    <div
      data-testid="mcp-oauth-consent-page"
      className="min-h-screen w-full overflow-x-hidden bg-[#0d0f1a] text-slate-100 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[#c8b07b]/40 bg-[#131627] p-5 sm:p-6 shadow-2xl space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#c8b07b]/40 bg-[#1b2038] text-xl">
              🤖
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-extrabold text-[#dfc792] truncate">
                Authorize AI Assistant (MCP OAuth)
              </h1>
              <p className="text-xs text-slate-400 truncate">
                LorcanaCountTracker — Disney Lorcana TCG
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onBackToApp}
            className="flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-[#1b2038] px-2.5 text-xs font-semibold text-slate-300 hover:text-white"
          >
            <span>← Back</span>
          </button>
        </div>

        {!isParamsValid ? (
          <div
            data-testid="oauth-invalid-params"
            className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 space-y-2 text-xs text-rose-200"
          >
            <p className="font-bold text-rose-100">Invalid OAuth 2.1 Authorization Request</p>
            <p className="leading-relaxed">
              Required parameters <code>response_type=code</code>, a safe <code>redirect_uri</code>,
              and PKCE S256 <code>code_challenge</code> are missing or invalid. Please restart the
              connection from your MCP client (e.g. Claude, Cursor, or Antigravity).
            </p>
          </div>
        ) : (
          <>
            <div className="rounded-xl border border-slate-800 bg-[#0d0f1a]/80 p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400 shrink-0">Callback Origin:</span>
                <span className="font-mono font-semibold text-[#dfc792] truncate max-w-[230px]">
                  {redirectMeta.originLabel}
                </span>
              </div>
              <div className="border-t border-slate-800 pt-2 space-y-1.5">
                <p className="font-bold text-slate-200">Permissions Requested:</p>
                <ul className="space-y-1 pl-5 list-disc text-slate-300">
                  <li>Search Disney Lorcana cards, rules, and USD market prices</li>
                  <li>Read collection progress across personal binders and Family Vaults</li>
                  <li>Add, remove, and update card counts in binders and Family Vaults</li>
                  <li>Create, edit, validate, and simulate hands for 60-card decks</li>
                </ul>
              </div>
            </div>

            {!user ? (
              <div className="rounded-xl border border-[#c8b07b]/30 bg-[#1b2038]/60 p-4 space-y-3 text-center">
                <p className="text-xs text-slate-200 leading-relaxed">
                  Sign in with your Google account to verify your identity and connect your
                  LorcanaCountTracker collection to this MCP client.
                </p>
                {isFirebaseConfigured ? (
                  <button
                    type="button"
                    data-testid="btn-oauth-signin"
                    onClick={() => void signIn()}
                    disabled={authLoading}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#dfc792] via-[#c8b07b] to-[#b39552] px-5 text-xs font-extrabold text-[#131627] hover:brightness-110 disabled:opacity-50"
                  >
                    <span>☁️</span>
                    <span>{authLoading ? 'Signing in...' : 'Sign In with Google to Connect'}</span>
                  </button>
                ) : (
                  <p className="text-xs text-rose-300">Firebase Auth is not configured.</p>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {/* Signed-in User Summary */}
                <div className="flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'User'}
                      className="h-9 w-9 rounded-full object-cover border border-[#c8b07b]/40 shrink-0"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="h-9 w-9 rounded-full bg-[#c8b07b]/20 text-[#dfc792] font-bold flex items-center justify-center shrink-0">
                      {(user.displayName ?? user.email ?? 'U').charAt(0).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-white truncate">
                      {user.displayName || 'Illumineer'}
                    </p>
                    <p className="text-[11px] text-emerald-200/80 truncate">{user.email}</p>
                  </div>
                </div>

                {/* Default Target Selector */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-200">
                    Default Binder / Family Vault for MCP (Optional)
                  </label>
                  <select
                    data-testid="select-oauth-default-target"
                    value={defaultTargetId}
                    onChange={(e) => setDefaultTargetId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-700 bg-[#0d0f1a] px-3 text-xs text-slate-200 focus:border-[#c8b07b] focus:outline-none"
                  >
                    <option value="">Primary Binder (Automatic)</option>
                    {binders.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.icon ?? '📘'} {b.name} (Personal)
                      </option>
                    ))}
                    {families.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.icon ?? '👨‍👩‍👧‍👦'} {f.name} (Family Mode · {f.memberUids.length} members)
                      </option>
                    ))}
                  </select>
                </div>

                {error && (
                  <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                    {error}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                  <button
                    type="button"
                    data-testid="btn-oauth-deny"
                    onClick={handleDeny}
                    disabled={submitting}
                    className="h-10 flex-1 rounded-xl border border-slate-700 bg-[#1b2038] text-xs font-bold text-slate-300 hover:bg-slate-800 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="btn-oauth-approve"
                    onClick={handleApprove}
                    disabled={submitting}
                    className="h-10 flex-1 rounded-xl bg-gradient-to-r from-[#dfc792] via-[#c8b07b] to-[#b39552] text-xs font-extrabold text-[#131627] hover:brightness-110 disabled:opacity-50"
                  >
                    {submitting ? 'Authorizing...' : 'Authorize'}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
