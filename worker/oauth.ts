import { sealToken, unsealToken, verifyPkceS256 } from './crypto.ts';
import {
  exchangeFirebaseRefreshToken,
  verifyFirebaseIdToken,
} from './firebaseAuthRest.ts';

export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id',
  'Access-Control-Max-Age': '86400',
};

interface SealedClientPayload {
  type: 'mcp_client';
  clientName: string;
  redirectUris: string[];
  exp: number;
}

interface SealedAuthCodePayload {
  type: 'mcp_auth_code';
  uid: string;
  email?: string;
  name?: string;
  firebaseRefreshToken: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
  defaultTargetId?: string;
  exp: number;
}

interface SealedAccessTokenPayload {
  type: 'mcp_access';
  uid: string;
  email?: string;
  name?: string;
  firebaseRefreshToken: string;
  scope: string;
  defaultTargetId?: string;
  exp: number;
}

interface SealedRefreshTokenPayload {
  type: 'mcp_refresh';
  uid: string;
  email?: string;
  name?: string;
  firebaseRefreshToken: string;
  clientId: string;
  scope: string;
  defaultTargetId?: string;
  exp: number;
}

export interface McpAuthContext {
  uid: string;
  email?: string;
  name?: string;
  firebaseIdToken: string;
  firebaseProjectId: string;
  defaultTargetId?: string;
  scope: string;
}

export interface WorkerOAuthEnv {
  MCP_TOKEN_SECRET?: string;
  FIREBASE_API_KEY?: string;
  FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_API_KEY?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
}

export function getOAuthConfig(env: WorkerOAuthEnv): {
  tokenSecret: string;
  firebaseApiKey: string;
  firebaseProjectId: string;
} {
  const tokenSecret = env.MCP_TOKEN_SECRET || '';
  const firebaseApiKey = env.FIREBASE_API_KEY || env.VITE_FIREBASE_API_KEY || '';
  const firebaseProjectId =
    env.FIREBASE_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID || 'lorcanacounttracker';
  return { tokenSecret, firebaseApiKey, firebaseProjectId };
}

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

export function isAllowedRedirectUri(rawUri: string): boolean {
  try {
    const parsed = new URL(rawUri);
    const protocol = parsed.protocol.toLowerCase();
    if (
      protocol === 'javascript:' ||
      protocol === 'data:' ||
      protocol === 'vbscript:' ||
      protocol === 'file:'
    ) {
      return false;
    }
    if (protocol === 'https:') {
      return Boolean(parsed.hostname);
    }
    if (protocol === 'http:') {
      const host = parsed.hostname.toLowerCase();
      return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
    }
    // Native IDE/desktop app callback schemes (e.g. cursor://, vscode://, claude://)
    return /^[a-z][a-z0-9+.-]*:$/.test(protocol) && rawUri.includes('://');
  } catch {
    return false;
  }
}

export function buildWwwAuthenticateHeader(origin: string, error?: string): string {
  const base = `Bearer realm="LorcanaCountTracker MCP", resource_metadata="${origin}/.well-known/oauth-protected-resource"`;
  return error ? `${base}, error="${error}"` : base;
}

export async function handleOAuthRoute(
  request: Request,
  env: WorkerOAuthEnv,
  fetchFn: typeof fetch = fetch
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  const origin = url.origin;

  if (
    request.method === 'OPTIONS' &&
    (path.startsWith('/mcp') ||
      path.startsWith('/.well-known/') ||
      path.startsWith('/oauth/') ||
      path.startsWith('/api/oauth/'))
  ) {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  // RFC 9728 OAuth 2.0 Protected Resource Metadata
  if (
    request.method === 'GET' &&
    (path === '/.well-known/oauth-protected-resource' ||
      path === '/.well-known/oauth-protected-resource/mcp')
  ) {
    return jsonResponse({
      resource: `${origin}/mcp`,
      authorization_servers: [origin],
      scopes_supported: ['lorcana:read', 'lorcana:write'],
      bearer_methods_supported: ['header'],
      resource_name: 'LorcanaCountTracker — Disney Lorcana TCG MCP',
      resource_documentation: `${origin}/`,
    });
  }

  // RFC 8414 OAuth 2.0 Authorization Server Metadata
  if (request.method === 'GET' && path === '/.well-known/oauth-authorization-server') {
    return jsonResponse({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      scopes_supported: ['lorcana:read', 'lorcana:write'],
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: [
        'none',
        'client_secret_post',
        'client_secret_basic',
      ],
    });
  }

  // RFC 7591 Dynamic Client Registration
  if (request.method === 'POST' && path === '/oauth/register') {
    const { tokenSecret } = getOAuthConfig(env);
    if (!tokenSecret) {
      return jsonResponse({ error: 'server_error', error_description: 'Missing MCP_TOKEN_SECRET' }, 500);
    }
    let body: { client_name?: unknown; redirect_uris?: unknown };
    try {
      body = (await request.json()) as { client_name?: unknown; redirect_uris?: unknown };
    } catch {
      return jsonResponse({ error: 'invalid_client_metadata', error_description: 'Invalid JSON' }, 400);
    }

    const redirectUris = Array.isArray(body.redirect_uris)
      ? body.redirect_uris.filter((u): u is string => typeof u === 'string')
      : [];

    if (redirectUris.length === 0 || !redirectUris.every(isAllowedRedirectUri)) {
      return jsonResponse(
        {
          error: 'invalid_redirect_uri',
          error_description: 'One or more redirect_uris are missing or disallowed',
        },
        400
      );
    }

    const clientName =
      typeof body.client_name === 'string' && body.client_name.trim()
        ? body.client_name.trim().slice(0, 100)
        : 'MCP Client';

    const now = Math.floor(Date.now() / 1000);
    const clientPayload: SealedClientPayload = {
      type: 'mcp_client',
      clientName,
      redirectUris,
      exp: now + 10 * 365 * 86400,
    };

    const clientId = await sealToken(
      clientPayload as unknown as Record<string, unknown>,
      tokenSecret
    );

    return jsonResponse(
      {
        client_id: clientId,
        client_id_issued_at: now,
        client_name: clientName,
        redirect_uris: redirectUris,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      },
      201
    );
  }

  // Consent Approval Bridge: Firebase ID Token + Refresh Token -> OAuth 2.1 Authorization Code
  if (request.method === 'POST' && path === '/api/oauth/issue-code') {
    const { tokenSecret, firebaseApiKey, firebaseProjectId } = getOAuthConfig(env);
    if (!tokenSecret || !firebaseApiKey || !firebaseProjectId) {
      return jsonResponse(
        { error: 'server_error', error_description: 'OAuth server secrets not configured' },
        500
      );
    }

    const authHeader = request.headers.get('Authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!idToken) {
      return jsonResponse({ error: 'unauthorized', error_description: 'Missing Firebase token' }, 401);
    }

    let body: {
      firebaseRefreshToken?: string;
      clientId?: string;
      redirectUri?: string;
      codeChallenge?: string;
      codeChallengeMethod?: string;
      scope?: string;
      defaultTargetId?: string;
    };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return jsonResponse({ error: 'invalid_request', error_description: 'Invalid JSON body' }, 400);
    }

    if (
      !body.firebaseRefreshToken ||
      !body.redirectUri ||
      !body.codeChallenge ||
      body.codeChallengeMethod !== 'S256'
    ) {
      return jsonResponse(
        {
          error: 'invalid_request',
          error_description: 'Missing redirectUri, PKCE S256 codeChallenge, or refresh token',
        },
        400
      );
    }

    if (!isAllowedRedirectUri(body.redirectUri)) {
      return jsonResponse({ error: 'invalid_request', error_description: 'Disallowed redirectUri' }, 400);
    }

    const clientId = (body.clientId || '').trim();
    if (clientId.startsWith('v1.')) {
      const clientInfo = await unsealToken<SealedClientPayload>(clientId, tokenSecret);
      if (
        !clientInfo ||
        clientInfo.type !== 'mcp_client' ||
        !clientInfo.redirectUris.includes(body.redirectUri)
      ) {
        return jsonResponse(
          { error: 'invalid_client', error_description: 'redirect_uri mismatch with registered client' },
          400
        );
      }
    }

    let verifiedUser;
    try {
      verifiedUser = await verifyFirebaseIdToken(idToken, firebaseProjectId, fetchFn);
      const exchanged = await exchangeFirebaseRefreshToken(
        body.firebaseRefreshToken,
        firebaseApiKey,
        fetchFn
      );
      if (exchanged.uid !== verifiedUser.uid) {
        return jsonResponse({ error: 'access_denied', error_description: 'Token UID mismatch' }, 403);
      }
    } catch (err: unknown) {
      return jsonResponse(
        {
          error: 'invalid_token',
          error_description: err instanceof Error ? err.message : 'Firebase verification failed',
        },
        401
      );
    }

    const now = Math.floor(Date.now() / 1000);
    const scope = body.scope?.trim() || 'lorcana:read lorcana:write';
    const authCodePayload: SealedAuthCodePayload = {
      type: 'mcp_auth_code',
      uid: verifiedUser.uid,
      ...(verifiedUser.email ? { email: verifiedUser.email } : {}),
      ...(verifiedUser.name ? { name: verifiedUser.name } : {}),
      firebaseRefreshToken: body.firebaseRefreshToken,
      clientId,
      redirectUri: body.redirectUri,
      codeChallenge: body.codeChallenge,
      scope,
      ...(body.defaultTargetId ? { defaultTargetId: body.defaultTargetId } : {}),
      exp: now + 300,
    };

    const code = await sealToken(
      authCodePayload as unknown as Record<string, unknown>,
      tokenSecret
    );
    return jsonResponse({ code });
  }

  // OAuth 2.1 Token Endpoint (authorization_code with PKCE S256 + refresh_token)
  if (request.method === 'POST' && path === '/oauth/token') {
    const { tokenSecret, firebaseApiKey } = getOAuthConfig(env);
    if (!tokenSecret || !firebaseApiKey) {
      return jsonResponse({ error: 'server_error', error_description: 'OAuth not configured' }, 500);
    }

    const params = await parseTokenRequestBody(request);
    if (!params) {
      return jsonResponse({ error: 'invalid_request', error_description: 'Malformed token request' }, 400);
    }

    const grantType = params.grant_type;
    const now = Math.floor(Date.now() / 1000);

    if (grantType === 'authorization_code') {
      const code = params.code || '';
      const redirectUri = params.redirect_uri || '';
      const codeVerifier = params.code_verifier || '';
      const clientId = params.client_id || '';

      const payload = await unsealToken<SealedAuthCodePayload>(code, tokenSecret);
      if (!payload || payload.type !== 'mcp_auth_code') {
        return jsonResponse({ error: 'invalid_grant', error_description: 'Invalid or expired code' }, 400);
      }
      if (payload.redirectUri !== redirectUri) {
        return jsonResponse({ error: 'invalid_grant', error_description: 'redirect_uri mismatch' }, 400);
      }
      if (payload.clientId && clientId && payload.clientId !== clientId) {
        return jsonResponse({ error: 'invalid_client', error_description: 'client_id mismatch' }, 400);
      }

      const pkceOk = await verifyPkceS256(codeVerifier, payload.codeChallenge);
      if (!pkceOk) {
        return jsonResponse({ error: 'invalid_grant', error_description: 'PKCE verification failed' }, 400);
      }

      const accessPayload: SealedAccessTokenPayload = {
        type: 'mcp_access',
        uid: payload.uid,
        ...(payload.email ? { email: payload.email } : {}),
        ...(payload.name ? { name: payload.name } : {}),
        firebaseRefreshToken: payload.firebaseRefreshToken,
        scope: payload.scope,
        ...(payload.defaultTargetId ? { defaultTargetId: payload.defaultTargetId } : {}),
        exp: now + 3600,
      };
      const refreshPayload: SealedRefreshTokenPayload = {
        type: 'mcp_refresh',
        uid: payload.uid,
        ...(payload.email ? { email: payload.email } : {}),
        ...(payload.name ? { name: payload.name } : {}),
        firebaseRefreshToken: payload.firebaseRefreshToken,
        clientId: payload.clientId,
        scope: payload.scope,
        ...(payload.defaultTargetId ? { defaultTargetId: payload.defaultTargetId } : {}),
        exp: now + 90 * 86400,
      };

      const [accessToken, refreshToken] = await Promise.all([
        sealToken(accessPayload as unknown as Record<string, unknown>, tokenSecret),
        sealToken(refreshPayload as unknown as Record<string, unknown>, tokenSecret),
      ]);

      return jsonResponse({
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: 3600,
        refresh_token: refreshToken,
        scope: payload.scope,
      });
    }

    if (grantType === 'refresh_token') {
      const refreshTokenRaw = params.refresh_token || '';
      const payload = await unsealToken<SealedRefreshTokenPayload>(refreshTokenRaw, tokenSecret);
      if (!payload || payload.type !== 'mcp_refresh') {
        return jsonResponse(
          { error: 'invalid_grant', error_description: 'Invalid or expired refresh_token' },
          400
        );
      }

      let exchanged;
      try {
        exchanged = await exchangeFirebaseRefreshToken(
          payload.firebaseRefreshToken,
          firebaseApiKey,
          fetchFn
        );
      } catch {
        return jsonResponse(
          { error: 'invalid_grant', error_description: 'Firebase session revoked or expired' },
          400
        );
      }

      const accessPayload: SealedAccessTokenPayload = {
        type: 'mcp_access',
        uid: payload.uid,
        ...(payload.email ? { email: payload.email } : {}),
        ...(payload.name ? { name: payload.name } : {}),
        firebaseRefreshToken: exchanged.refreshToken,
        scope: payload.scope,
        ...(payload.defaultTargetId ? { defaultTargetId: payload.defaultTargetId } : {}),
        exp: now + 3600,
      };
      const nextRefreshPayload: SealedRefreshTokenPayload = {
        type: 'mcp_refresh',
        uid: payload.uid,
        ...(payload.email ? { email: payload.email } : {}),
        ...(payload.name ? { name: payload.name } : {}),
        firebaseRefreshToken: exchanged.refreshToken,
        clientId: payload.clientId,
        scope: payload.scope,
        ...(payload.defaultTargetId ? { defaultTargetId: payload.defaultTargetId } : {}),
        exp: now + 90 * 86400,
      };

      const [accessToken, nextRefreshToken] = await Promise.all([
        sealToken(accessPayload as unknown as Record<string, unknown>, tokenSecret),
        sealToken(nextRefreshPayload as unknown as Record<string, unknown>, tokenSecret),
      ]);

      return jsonResponse({
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: 3600,
        refresh_token: nextRefreshToken,
        scope: payload.scope,
      });
    }

    return jsonResponse(
      { error: 'unsupported_grant_type', error_description: 'Unsupported grant_type' },
      400
    );
  }

  return null;
}

async function parseTokenRequestBody(
  request: Request
): Promise<Record<string, string> | null> {
  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  const out: Record<string, string> = {};

  try {
    if (contentType.includes('application/json')) {
      const json = (await request.json()) as Record<string, unknown>;
      for (const [k, v] of Object.entries(json)) {
        if (typeof v === 'string') out[k] = v;
      }
    } else {
      const text = await request.text();
      const params = new URLSearchParams(text);
      params.forEach((value, key) => {
        out[key] = value;
      });
    }
  } catch {
    return null;
  }

  if (!out.client_id) {
    const auth = request.headers.get('Authorization') || '';
    if (auth.startsWith('Basic ')) {
      try {
        const decoded = atob(auth.slice(6).trim());
        const colonIdx = decoded.indexOf(':');
        out.client_id = colonIdx >= 0 ? decoded.slice(0, colonIdx) : decoded;
      } catch {
        // Ignore malformed Basic auth header
      }
    }
  }

  return out;
}

export async function authenticateMcpBearer(
  request: Request,
  env: WorkerOAuthEnv,
  fetchFn: typeof fetch = fetch
): Promise<{ ok: true; auth: McpAuthContext } | { ok: false; response: Response }> {
  const url = new URL(request.url);
  const origin = url.origin;
  const { tokenSecret, firebaseApiKey, firebaseProjectId } = getOAuthConfig(env);

  if (!tokenSecret || !firebaseApiKey || !firebaseProjectId) {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'server_error', error_description: 'MCP server environment not configured' },
        500
      ),
    };
  }

  const authHeader = request.headers.get('Authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'unauthorized', error_description: 'Authentication required' },
        401,
        { 'WWW-Authenticate': buildWwwAuthenticateHeader(origin) }
      ),
    };
  }

  const payload = await unsealToken<SealedAccessTokenPayload>(bearer, tokenSecret);
  if (!payload || payload.type !== 'mcp_access') {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'invalid_token', error_description: 'Access token is invalid or expired' },
        401,
        { 'WWW-Authenticate': buildWwwAuthenticateHeader(origin, 'invalid_token') }
      ),
    };
  }

  try {
    const exchanged = await exchangeFirebaseRefreshToken(
      payload.firebaseRefreshToken,
      firebaseApiKey,
      fetchFn
    );
    return {
      ok: true,
      auth: {
        uid: payload.uid,
        ...(payload.email ? { email: payload.email } : {}),
        ...(payload.name ? { name: payload.name } : {}),
        firebaseIdToken: exchanged.idToken,
        firebaseProjectId,
        ...(payload.defaultTargetId ? { defaultTargetId: payload.defaultTargetId } : {}),
        scope: payload.scope,
      },
    };
  } catch {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'invalid_token', error_description: 'Firebase session is no longer valid' },
        401,
        { 'WWW-Authenticate': buildWwwAuthenticateHeader(origin, 'invalid_token') }
      ),
    };
  }
}
