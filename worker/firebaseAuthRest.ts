import { fromBase64Url } from './crypto.ts';

const FIREBASE_JWK_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const SECURETOKEN_EXCHANGE_URL = 'https://securetoken.googleapis.com/v1/token';

interface GoogleJwkKey extends JsonWebKey {
  kid?: string;
  alg?: string;
}

interface JwkCacheEntry {
  keys: GoogleJwkKey[];
  expiresAt: number;
}

// Per-isolate read-only public JWK cache (public keys from Google, not user state)
let jwkCache: JwkCacheEntry | null = null;

export interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  name?: string;
}

async function fetchGoogleJwks(fetchFn: typeof fetch): Promise<GoogleJwkKey[]> {
  const now = Date.now();
  if (jwkCache && jwkCache.expiresAt > now) {
    return jwkCache.keys;
  }

  const res = await fetchFn(FIREBASE_JWK_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase JWKs (${res.status})`);
  }

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600_000;

  const data = (await res.json()) as { keys?: GoogleJwkKey[] };
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  jwkCache = {
    keys,
    expiresAt: now + Math.max(60_000, ttlMs),
  };
  return keys;
}

export function clearJwkCacheForTests(): void {
  jwkCache = null;
}

export async function verifyFirebaseIdToken(
  idToken: string,
  projectId: string,
  fetchFn: typeof fetch = fetch
): Promise<VerifiedFirebaseUser> {
  if (!idToken || !projectId) {
    throw new Error('Missing Firebase ID token or projectId');
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid Firebase JWT format');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(new TextDecoder().decode(fromBase64Url(headerB64))) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Firebase JWT header');
  }

  const keys = await fetchGoogleJwks(fetchFn);
  let matchingJwk = keys.find((k) => k.kid === header.kid);
  if (!matchingJwk) {
    jwkCache = null;
    const refreshed = await fetchGoogleJwks(fetchFn);
    matchingJwk = refreshed.find((k) => k.kid === header.kid);
  }
  if (!matchingJwk) {
    throw new Error('Matching Firebase public key not found');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    matchingJwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signature = fromBase64Url(sigB64);

  const validSig = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    signature as Uint8Array<ArrayBuffer>,
    signingInput
  );
  if (!validSig) {
    throw new Error('Invalid Firebase token signature');
  }

  const claims = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64))) as {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    name?: string;
  };

  const now = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  if (claims.iss !== expectedIssuer) {
    throw new Error('Invalid Firebase token issuer');
  }
  if (claims.aud !== projectId) {
    throw new Error('Invalid Firebase token audience');
  }
  if (!claims.sub || typeof claims.sub !== 'string') {
    throw new Error('Missing Firebase token subject');
  }
  if (typeof claims.exp !== 'number' || claims.exp <= now) {
    throw new Error('Firebase token expired');
  }

  return {
    uid: claims.sub,
    ...(claims.email ? { email: claims.email } : {}),
    ...(claims.name ? { name: claims.name } : {}),
  };
}

export async function exchangeFirebaseRefreshToken(
  refreshToken: string,
  firebaseApiKey: string,
  fetchFn: typeof fetch = fetch
): Promise<{ idToken: string; refreshToken: string; uid: string; expiresIn: number }> {
  if (!refreshToken || !firebaseApiKey) {
    throw new Error('Missing Firebase refresh token or API key');
  }

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });

  const res = await fetchFn(
    `${SECURETOKEN_EXCHANGE_URL}?key=${encodeURIComponent(firebaseApiKey)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Firebase refresh exchange failed (${res.status}): ${errText.slice(0, 120)}`);
  }

  const data = (await res.json()) as {
    id_token?: string;
    refresh_token?: string;
    user_id?: string;
    expires_in?: string;
  };

  if (!data.id_token || !data.user_id) {
    throw new Error('Incomplete response from Firebase SecureToken');
  }

  return {
    idToken: data.id_token,
    refreshToken: data.refresh_token || refreshToken,
    uid: data.user_id,
    expiresIn: Number(data.expires_in || 3600),
  };
}
