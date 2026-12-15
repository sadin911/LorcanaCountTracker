import { describe, expect, it } from 'vitest';
import type { CollectionProfile, FamilyGroup } from '../../src/types/collection.ts';
import type { Deck } from '../../src/types/deck.ts';
import { computeS256Challenge, toBase64Url } from '../crypto.ts';
import { clearJwkCacheForTests } from '../firebaseAuthRest.ts';
import {
  escapeFirestoreFieldPath,
  fromFirestoreDoc,
  patchFamilyCardsDelta,
  toFirestoreFields,
} from '../firestoreRest.ts';
import { handleWorkerRequest } from '../index.ts';

const TEST_ENV = {
  ASSETS: {
    fetch: async () => new Response('SPA', { status: 200 }),
  } as unknown as Fetcher,
  MCP_TOKEN_SECRET: 'test-super-secret-mcp-key-32bytes!',
  FIREBASE_API_KEY: 'test-firebase-api-key',
  FIREBASE_PROJECT_ID: 'test-lorcana-project',
  VITE_FIREBASE_API_KEY: 'test-firebase-api-key',
  VITE_FIREBASE_AUTH_DOMAIN: 'test-lorcana-project.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'test-lorcana-project',
  VITE_FIREBASE_STORAGE_BUCKET: 'test-lorcana-project.firebasestorage.app',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '123456',
  VITE_FIREBASE_APP_ID: '1:123456:web:abc',
  VITE_R2_CDN_BASE: 'https://pub-106d2a10ead74810a7ea0e381ff1f0e1.r2.dev',
  VITE_GA_MEASUREMENT_ID: 'G-TEST',
  VITE_ADMIN_PASSKEY: 'test',
  VITE_ADMIN_EMAILS: 'admin@example.com',
} as unknown as Env;

async function createSignedFirebaseJwt(projectId: string, uid: string) {
  const keyPair = (await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  )) as CryptoKeyPair;

  const pubJwk = (await crypto.subtle.exportKey('jwk', keyPair.publicKey)) as JsonWebKey & {
    kid?: string;
    alg?: string;
    use?: string;
  };
  pubJwk.kid = 'test-kid-1';
  pubJwk.alg = 'RS256';
  pubJwk.use = 'sig';

  const now = Math.floor(Date.now() / 1000);
  const enc = new TextEncoder();
  const headerB64 = toBase64Url(enc.encode(JSON.stringify({ alg: 'RS256', kid: 'test-kid-1' })));
  const payloadB64 = toBase64Url(
    enc.encode(
      JSON.stringify({
        iss: `https://securetoken.google.com/${projectId}`,
        aud: projectId,
        sub: uid,
        email: 'illumineer@example.com',
        name: 'Mickey Collector',
        iat: now - 10,
        exp: now + 3600,
      })
    )
  );
  const signingInput = enc.encode(`${headerB64}.${payloadB64}`);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey, signingInput);
  const jwt = `${headerB64}.${payloadB64}.${toBase64Url(new Uint8Array(sig))}`;
  return { jwt, pubJwk };
}

interface MockFirestoreState {
  binders: Map<string, CollectionProfile>;
  families: Map<string, FamilyGroup>;
  invites: Map<string, { familyId: string; ownerUid: string; createdAt: number }>;
  decks: Map<string, Deck>;
  patchUrls: string[];
  commitCount: number;
}

function createMockFetch(
  uid: string,
  jwt: string,
  pubJwk: JsonWebKey,
  fsState: MockFirestoreState
): typeof fetch {
  return async (input, init) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(urlStr);
    const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();

    if (url.hostname === 'www.googleapis.com' && url.pathname.includes('/jwk/')) {
      return new Response(JSON.stringify({ keys: [pubJwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=3600' },
      });
    }

    if (url.hostname === 'securetoken.googleapis.com') {
      return new Response(
        JSON.stringify({
          id_token: jwt,
          refresh_token: 'rotated-fb-refresh-token',
          user_id: uid,
          expires_in: '3600',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.hostname === 'firestore.googleapis.com') {
      const marker = '/databases/(default)/documents';
      const idx = url.pathname.indexOf(marker);
      const subPath = idx >= 0 ? url.pathname.slice(idx + marker.length) : '';

      if (subPath === ':runQuery' && method === 'POST') {
        const docs = [...fsState.families.values()]
          .filter((f) => f.memberUids.includes(uid))
          .map((f) => ({
            document: {
              name: `projects/test-lorcana-project/databases/(default)/documents/families/${f.id}`,
              fields: toFirestoreFields(f as unknown as Record<string, unknown>),
            },
          }));
        return new Response(JSON.stringify(docs), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (subPath === ':commit' && method === 'POST') {
        fsState.commitCount++;
        const rawBody = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        for (const write of rawBody.writes ?? []) {
          const docName: string = write.update?.name || '';
          const famId = docName.split('/').pop() || '';
          const fam = fsState.families.get(famId);
          if (fam) {
            const parsed = fromFirestoreDoc<Partial<FamilyGroup>>({
              fields: write.update?.fields,
            });
            if (!fam.memberUids.includes(uid)) {
              fam.memberUids = [...fam.memberUids, uid];
            }
            fam.members = { ...fam.members, ...parsed.members };
            fam.updatedAt = parsed.updatedAt ?? Date.now();
            fsState.families.set(famId, fam);
          }
        }
        return new Response(JSON.stringify({ writeResults: [{}] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const bindersPrefix = `/users/${uid}/binders`;
      if (subPath === bindersPrefix && method === 'GET') {
        const documents = [...fsState.binders.values()].map((b) => ({
          name: `projects/test-lorcana-project/databases/(default)/documents/users/${uid}/binders/${b.id}`,
          fields: toFirestoreFields(b as unknown as Record<string, unknown>),
        }));
        return new Response(JSON.stringify({ documents }), { status: 200 });
      }

      if (subPath.startsWith(`${bindersPrefix}/`)) {
        const binderId = decodeURIComponent(subPath.slice(bindersPrefix.length + 1));
        if (method === 'GET') {
          const b = fsState.binders.get(binderId);
          if (!b) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
          return new Response(
            JSON.stringify({ fields: toFirestoreFields(b as unknown as Record<string, unknown>) }),
            { status: 200 }
          );
        }
        if (method === 'PATCH') {
          fsState.patchUrls.push(url.toString());
          const body = JSON.parse(String(init?.body || '{}'));
          const parsed = fromFirestoreDoc<CollectionProfile>({ fields: body.fields });
          fsState.binders.set(binderId, { ...parsed, cards: parsed.cards ?? {} });
          return new Response(JSON.stringify({ fields: body.fields }), { status: 200 });
        }
        if (method === 'DELETE') {
          fsState.binders.delete(binderId);
          return new Response(JSON.stringify({}), { status: 200 });
        }
      }

      const decksPrefix = `/users/${uid}/decks`;
      if (subPath === decksPrefix && method === 'GET') {
        const documents = [...fsState.decks.values()].map((d) => ({
          name: `projects/test-lorcana-project/databases/(default)/documents/users/${uid}/decks/${d.id}`,
          fields: toFirestoreFields(d as unknown as Record<string, unknown>),
        }));
        return new Response(JSON.stringify({ documents }), { status: 200 });
      }

      if (subPath.startsWith(`${decksPrefix}/`)) {
        const deckId = decodeURIComponent(subPath.slice(decksPrefix.length + 1));
        if (method === 'GET') {
          const d = fsState.decks.get(deckId);
          if (!d) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
          return new Response(
            JSON.stringify({ fields: toFirestoreFields(d as unknown as Record<string, unknown>) }),
            { status: 200 }
          );
        }
        if (method === 'PATCH') {
          fsState.patchUrls.push(url.toString());
          const body = JSON.parse(String(init?.body || '{}'));
          const parsed = fromFirestoreDoc<Deck>({ fields: body.fields });
          fsState.decks.set(deckId, { ...parsed, cards: parsed.cards ?? {} });
          return new Response(JSON.stringify({ fields: body.fields }), { status: 200 });
        }
        if (method === 'DELETE') {
          fsState.decks.delete(deckId);
          return new Response(JSON.stringify({}), { status: 200 });
        }
      }

      if (subPath.startsWith('/family_invites/')) {
        const code = decodeURIComponent(subPath.slice('/family_invites/'.length));
        if (method === 'GET') {
          const inv = fsState.invites.get(code);
          if (!inv) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
          return new Response(
            JSON.stringify({ fields: toFirestoreFields(inv as unknown as Record<string, unknown>) }),
            { status: 200 }
          );
        }
        if (method === 'PATCH') {
          const body = JSON.parse(String(init?.body || '{}'));
          const parsed = fromFirestoreDoc<{ familyId: string; ownerUid: string; createdAt: number }>({
            fields: body.fields,
          });
          fsState.invites.set(code, parsed);
          return new Response(JSON.stringify({ fields: body.fields }), { status: 200 });
        }
      }

      if (subPath.startsWith('/families/')) {
        const familyId = decodeURIComponent(subPath.slice('/families/'.length));
        if (method === 'GET') {
          const f = fsState.families.get(familyId);
          if (!f) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
          return new Response(
            JSON.stringify({ fields: toFirestoreFields(f as unknown as Record<string, unknown>) }),
            { status: 200 }
          );
        }
        if (method === 'PATCH') {
          fsState.patchUrls.push(url.toString());
          const body = JSON.parse(String(init?.body || '{}'));
          const masks = url.searchParams.getAll('updateMask.fieldPaths');
          const existing = fsState.families.get(familyId);
          if (masks.length === 0 || !existing) {
            const parsed = fromFirestoreDoc<FamilyGroup>({ fields: body.fields });
            fsState.families.set(familyId, {
              ...parsed,
              isFamilyVault: true,
              cards: parsed.cards ?? {},
              members: parsed.members ?? {},
              memberUids: parsed.memberUids ?? [],
            });
          } else {
            const parsedPatch = fromFirestoreDoc<Partial<FamilyGroup>>({ fields: body.fields });
            const nextCards = { ...existing.cards };
            for (const mask of masks) {
              if (!mask.startsWith('cards.')) continue;
              const rawKey = mask.slice('cards.'.length).replace(/^`|`$/g, '').replace(/\\`/g, '`');
              const patchedEntry = parsedPatch.cards?.[rawKey];
              if (patchedEntry) nextCards[rawKey] = patchedEntry;
              else delete nextCards[rawKey];
            }
            fsState.families.set(familyId, {
              ...existing,
              cards: nextCards,
              updatedAt: parsedPatch.updatedAt ?? existing.updatedAt,
            });
          }
          return new Response(JSON.stringify({ fields: body.fields }), { status: 200 });
        }
      }
    }

    return new Response(`Unhandled mock fetch: ${method} ${urlStr}`, { status: 500 });
  };
}

describe('Lorcana Remote OAuth 2.1 + Firestore REST + MCP Server', () => {
  it('enforces 401 WWW-Authenticate on /mcp and serves RFC 9728 / 8414 / 7591 OAuth endpoints', async () => {
    const unauthRes = await handleWorkerRequest(
      new Request('https://lore.tcgcount.com/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
      }),
      TEST_ENV
    );
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.headers.get('WWW-Authenticate')).toContain(
      'resource_metadata="https://lore.tcgcount.com/.well-known/oauth-protected-resource"'
    );

    const prRes = await handleWorkerRequest(
      new Request('https://lore.tcgcount.com/.well-known/oauth-protected-resource'),
      TEST_ENV
    );
    expect(prRes.status).toBe(200);
    const prJson = (await prRes.json()) as {
      resource: string;
      authorization_servers: string[];
      scopes_supported: string[];
    };
    expect(prJson.resource).toBe('https://lore.tcgcount.com/mcp');
    expect(prJson.authorization_servers).toEqual(['https://lore.tcgcount.com']);
    expect(prJson.scopes_supported).toEqual(['lorcana:read', 'lorcana:write']);

    const asRes = await handleWorkerRequest(
      new Request('https://lore.tcgcount.com/.well-known/oauth-authorization-server'),
      TEST_ENV
    );
    expect(asRes.status).toBe(200);
    const asJson = (await asRes.json()) as {
      authorization_endpoint: string;
      token_endpoint: string;
      registration_endpoint: string;
      code_challenge_methods_supported: string[];
    };
    expect(asJson.authorization_endpoint).toBe('https://lore.tcgcount.com/oauth/authorize');
    expect(asJson.token_endpoint).toBe('https://lore.tcgcount.com/oauth/token');
    expect(asJson.registration_endpoint).toBe('https://lore.tcgcount.com/oauth/register');
    expect(asJson.code_challenge_methods_supported).toEqual(['S256']);

    const badJsDcr = await handleWorkerRequest(
      new Request('https://lore.tcgcount.com/oauth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ redirect_uris: ['javascript:alert(1)'] }),
      }),
      TEST_ENV
    );
    expect(badJsDcr.status).toBe(400);

    const badHttpDcr = await handleWorkerRequest(
      new Request('https://lore.tcgcount.com/oauth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ redirect_uris: ['http://evil.example.com/cb'] }),
      }),
      TEST_ENV
    );
    expect(badHttpDcr.status).toBe(400);

    const okDcr = await handleWorkerRequest(
      new Request('https://lore.tcgcount.com/oauth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_name: 'Claude Desktop',
          redirect_uris: ['http://127.0.0.1:41234/callback', 'cursor://anysphere.cursor-retrieval/oauth'],
        }),
      }),
      TEST_ENV
    );
    expect(okDcr.status).toBe(201);
    const okDcrJson = (await okDcr.json()) as { client_id: string };
    expect(okDcrJson.client_id.startsWith('v1.')).toBe(true);
  });

  it('executes full OAuth 2.1 PKCE flow and all 18 Lorcana MCP tools with delta sync', async () => {
    clearJwkCacheForTests();
    const uid = 'uid-mickey-1';
    const { jwt, pubJwk } = await createSignedFirebaseJwt('test-lorcana-project', uid);

    const fsState: MockFirestoreState = {
      binders: new Map([
        [
          'default-main-binder',
          {
            id: 'default-main-binder',
            name: 'My Main Binder',
            icon: '📘',
            cards: {
              '1-42': { cardId: '1-42', variants: { normal: 2 }, updatedAt: 1000 },
            },
            createdAt: 1000,
            updatedAt: 1000,
          },
        ],
      ]),
      families: new Map([
        [
          'fam-existing',
          {
            id: 'fam-existing',
            name: 'Disneyland Family',
            icon: '🏰',
            createdAt: 1000,
            updatedAt: 1000,
            isFamilyVault: true,
            inviteCode: 'JOIN99',
            ownerUid: 'other-owner',
            memberUids: ['other-owner'],
            members: {
              'other-owner': {
                uid: 'other-owner',
                displayName: 'Partner',
                role: 'owner',
                joinedAt: 1000,
              },
            },
            cards: {
              '1-1': { cardId: '1-1', variants: { foil: 1 }, updatedAt: 1000 },
            },
          },
        ],
      ]),
      invites: new Map([
        ['JOIN99', { familyId: 'fam-existing', ownerUid: 'other-owner', createdAt: 1000 }],
      ]),
      decks: new Map(),
      patchUrls: [],
      commitCount: 0,
    };

    const mockFetch = createMockFetch(uid, jwt, pubJwk, fsState);

    // 1. Register client
    const dcrRes = await handleWorkerRequest(
      new Request('https://lore.tcgcount.com/oauth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_name: 'Test MCP Client',
          redirect_uris: ['http://127.0.0.1:43210/callback'],
        }),
      }),
      TEST_ENV,
      mockFetch
    );
    const { client_id } = (await dcrRes.json()) as { client_id: string };

    // 2. Consent approval bridge -> code
    const verifier = 'test_pkce_verifier_string_with_sufficient_length_1234567890';
    const challenge = await computeS256Challenge(verifier);
    const issueRes = await handleWorkerRequest(
      new Request('https://lore.tcgcount.com/api/oauth/issue-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jwt}`,
        },
        body: JSON.stringify({
          firebaseRefreshToken: 'fb-refresh-initial',
          clientId: client_id,
          redirectUri: 'http://127.0.0.1:43210/callback',
          codeChallenge: challenge,
          codeChallengeMethod: 'S256',
          scope: 'lorcana:read lorcana:write',
        }),
      }),
      TEST_ENV,
      mockFetch
    );
    expect(issueRes.status).toBe(200);
    const { code } = (await issueRes.json()) as { code: string };
    expect(code.startsWith('v1.')).toBe(true);

    // 3. Reject wrong PKCE verifier
    const badTokenRes = await handleWorkerRequest(
      new Request('https://lore.tcgcount.com/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: 'http://127.0.0.1:43210/callback',
          client_id,
          code_verifier: 'wrong_verifier_value_that_must_fail_pkce_check_00000000000',
        }).toString(),
      }),
      TEST_ENV,
      mockFetch
    );
    expect(badTokenRes.status).toBe(400);

    // 4. Exchange with valid PKCE verifier -> access_token + refresh_token
    const tokenRes = await handleWorkerRequest(
      new Request('https://lore.tcgcount.com/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: 'http://127.0.0.1:43210/callback',
          client_id,
          code_verifier: verifier,
        }).toString(),
      }),
      TEST_ENV,
      mockFetch
    );
    expect(tokenRes.status).toBe(200);
    const tokens = (await tokenRes.json()) as { access_token: string; refresh_token: string };
    expect(tokens.access_token.startsWith('v1.')).toBe(true);
    expect(tokens.refresh_token.startsWith('v1.')).toBe(true);

    // 5. Refresh token rotation
    const refreshRes = await handleWorkerRequest(
      new Request('https://lore.tcgcount.com/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: tokens.refresh_token,
          client_id,
        }).toString(),
      }),
      TEST_ENV,
      mockFetch
    );
    expect(refreshRes.status).toBe(200);
    const rotated = (await refreshRes.json()) as { access_token: string };

    const callMcp = async (method: string, params: Record<string, unknown> = {}) => {
      const res = await handleWorkerRequest(
        new Request('https://lore.tcgcount.com/mcp', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${rotated.access_token}`,
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        }),
        TEST_ENV,
        mockFetch
      );
      expect(res.status).toBe(200);
      return (await res.json()) as { result: Record<string, unknown>; error?: unknown };
    };

    const callTool = async (name: string, args: Record<string, unknown> = {}) => {
      const rpc = await callMcp('tools/call', { name, arguments: args });
      expect(rpc.error).toBeUndefined();
      return rpc.result.structuredContent as Record<string, unknown>;
    };

    // Protocol handshake, tools, resources, prompts
    const init = await callMcp('initialize', { protocolVersion: '2025-03-26' });
    expect((init.result.serverInfo as { name: string }).name).toBe('lorcanacounttracker-mcp');

    const toolsList = await callMcp('tools/list');
    const tools = toolsList.result.tools as Array<{ name: string }>;
    expect(tools).toHaveLength(18);

    const resList = await callMcp('resources/list');
    expect((resList.result.resources as Array<unknown>).length).toBe(4);
    const rulesRes = await callMcp('resources/read', { uri: 'lorcana://rules' });
    expect(JSON.stringify(rulesRes.result)).toContain('minDeckSize');

    const promptsList = await callMcp('prompts/list');
    expect((promptsList.result.prompts as Array<unknown>).length).toBe(2);
    const promptGet = await callMcp('prompts/get', {
      name: 'analyze-collection-progress',
      arguments: { targetId: 'default-main-binder' },
    });
    expect(JSON.stringify(promptGet.result)).toContain('default-main-binder');

    // Catalogue tools
    const setsOut = await callTool('lorcana_list_sets');
    expect(Number(setsOut.totalSets)).toBeGreaterThan(20);

    const searchOut = await callTool('lorcana_search_cards', {
      query: 'Elsa',
      ink: 'Amethyst',
      limit: 5,
    });
    expect(Number(searchOut.totalMatches)).toBeGreaterThan(0);

    const cardOut = await callTool('lorcana_get_card', { cardId: '1-42' });
    expect(cardOut.id).toBe('1-42');
    expect(cardOut.marketPriceUsd).not.toBeNull();
    expect(Array.isArray(cardOut.sameCharacterCards)).toBe(true);

    // Collection & Family Mode tools + Delta sync verification
    const joinedOut = await callTool('family_join_vault', { inviteCode: 'JOIN99' });
    expect(joinedOut.ok).toBe(true);
    expect(fsState.commitCount).toBe(1);

    const targetsOut = await callTool('collection_list_targets');
    expect((targetsOut.personalBinders as Array<unknown>).length).toBe(1);
    expect((targetsOut.familyVaults as Array<unknown>).length).toBe(1);

    const createdFam = await callTool('family_create_vault', {
      name: 'House of Mouse',
      icon: '🏰',
      seedFromTargetId: 'default-main-binder',
    });
    const newFamId = (createdFam.family as FamilyGroup).id;
    expect((createdFam.family as FamilyGroup).cards['1-42']?.variants.normal).toBe(2);

    fsState.patchUrls.length = 0;
    const addFamOut = await callTool('collection_add_cards', {
      targetId: newFamId,
      shorthandText: 'Set13\n1,3\n20,5',
      items: [{ cardId: '1-1', finish: 'normal', quantity: 2 }],
    });
    expect(addFamOut.ok).toBe(true);
    expect(addFamOut.addedCopies).toBe(10);
    expect(addFamOut.wroteToCloud).toBe(true);
    expect(fsState.patchUrls).toHaveLength(1);
    expect(fsState.patchUrls[0]).toContain(encodeURIComponent(`cards.${escapeFirestoreFieldPath('13-1')}`));

    // Re-setting exact same values in Family Vault performs 0 Firestore PATCH writes
    fsState.patchUrls.length = 0;
    const sameSetOut = await callTool('collection_set_card', {
      targetId: newFamId,
      cardId: '13-1',
      normalCount: 3,
    });
    expect(sameSetOut.wroteToCloud).toBe(false);
    expect(fsState.patchUrls).toHaveLength(0);

    // Remove card & update progress
    const removeOut = await callTool('collection_remove_cards', {
      targetId: newFamId,
      items: [{ cardId: '13-20', removeAll: true }],
    });
    expect(removeOut.removedCopies).toBe(5);

    const progressOut = await callTool('collection_get_progress', { targetId: newFamId });
    expect((progressOut.overall as { uniqueOwned: number }).uniqueOwned).toBe(3);

    const cardsOut = await callTool('collection_get_cards', {
      targetId: newFamId,
      status: 'owned',
    });
    expect(cardsOut.totalMatches).toBe(3);

    // Personal binder management
    const newBinder = await callTool('collection_manage_binder', {
      action: 'create',
      name: 'Trade Binder',
      icon: '✨',
    });
    const tradeId = (newBinder.binder as CollectionProfile).id;
    await callTool('collection_manage_binder', {
      action: 'rename',
      binderId: tradeId,
      name: 'Foil Trade Binder',
    });
    await callTool('collection_manage_binder', {
      action: 'delete',
      binderId: tradeId,
    });

    // Deck tools: save, list, get, missing, simulate 7-card hand + Alter Hand, delete
    const savedDeck = await callTool('deck_save', {
      name: 'Amber Amethyst Test',
      deckText: '4 1-1\n4 1-42',
      operations: [{ action: 'add', cardId: '1-2', count: 3 }],
    });
    const deckId = (savedDeck.deck as Deck).id;
    expect((savedDeck.stats as { totalCards: number }).totalCards).toBe(11);

    const deckListOut = await callTool('deck_list', { targetId: newFamId });
    expect(deckListOut.totalDecks).toBe(1);

    const deckGetOut = await callTool('deck_get', { deckId, targetId: newFamId });
    expect((deckGetOut.missingReport as { totalCardsMissing: number }).totalCardsMissing).toBe(7);

    const missingOut = await callTool('deck_missing_cards', {
      deckText: '4 1-42',
      targetId: newFamId,
    });
    expect((missingOut.report as { totalCardsMissing: number }).totalCardsMissing).toBe(2);

    const simOut = await callTool('deck_simulate_hand', {
      deckId,
      mulliganIndices: [0, 2],
    });
    expect((simOut.initialHand as Array<unknown>).length).toBe(7);
    expect((simOut.handAfterMulligan as Array<unknown>).length).toBe(7);

    const delOut = await callTool('deck_delete', { deckId });
    expect(delOut.ok).toBe(true);
    expect(fsState.decks.size).toBe(0);
  });

  it('performs 0 PATCH writes in patchFamilyCardsDelta when hashes match', async () => {
    const prevCards = {
      '1-42': { cardId: '1-42', variants: { normal: 2 }, updatedAt: 100 },
    };
    let fetchCalls = 0;
    const wrote = await patchFamilyCardsDelta(
      {
        projectId: 'p',
        uid: 'u',
        idToken: 'tok',
        fetchFn: async () => {
          fetchCalls++;
          return new Response('{}', { status: 200 });
        },
      },
      'fam-1',
      prevCards,
      { '1-42': { updatedAt: 100, variants: { normal: 2 }, cardId: '1-42' } },
      ['1-42']
    );
    expect(wrote).toBe(false);
    expect(fetchCalls).toBe(0);
  });
});
