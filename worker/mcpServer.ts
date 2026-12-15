import { APP_VERSION } from '../src/constants/version.ts';
import { ALL_SETS, ALL_STORIES } from '../src/data/catalogue.ts';
import { MCP_TOOLS, executeMcpTool, type McpToolContext } from './mcpTools.ts';
import {
  CORS_HEADERS,
  type WorkerOAuthEnv,
  authenticateMcpBearer,
  jsonResponse,
} from './oauth.ts';

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

const SUPPORTED_PROTOCOL_VERSIONS = new Set(['2025-06-18', '2025-03-26', '2024-11-05']);

const LORCANA_RULES = {
  game: 'Disney Lorcana TCG',
  minDeckSize: 60,
  maxInkColors: 2,
  maxCopiesPerFullName: 4,
  openingHandSize: 7,
  finishes: ['normal', 'foil'],
  inks: ['Amber', 'Amethyst', 'Emerald', 'Ruby', 'Sapphire', 'Steel'],
};

const MCP_RESOURCES = [
  {
    uri: 'lorcana://sets',
    name: 'Disney Lorcana Sets',
    description: 'All Disney Lorcana TCG sets with release dates and card counts',
    mimeType: 'application/json',
  },
  {
    uri: 'lorcana://stories',
    name: 'Disney Lorcana Stories',
    description: 'Disney franchises/stories represented across the Lorcana catalogue',
    mimeType: 'application/json',
  },
  {
    uri: 'lorcana://rules',
    name: 'Disney Lorcana Deck Rules',
    description: 'Constructed format rules (60+ cards, max 2 inks, max 4 copies/full name, 7-card opening hand)',
    mimeType: 'application/json',
  },
  {
    uri: 'lorcana://collection/targets',
    name: 'User Binders & Family Vaults',
    description: 'Personal binders and Family Mode shared vaults with completion progress',
    mimeType: 'application/json',
  },
];

const MCP_PROMPTS = [
  {
    name: 'analyze-collection-progress',
    description:
      'Summarize Disney Lorcana collection completion %, 4x playset %, USD valuation, and closest sets to completion.',
    arguments: [
      {
        name: 'targetId',
        description: 'Binder ID or Family Vault ID (defaults to primary binder)',
        required: false,
      },
    ],
  },
  {
    name: 'build-deck-from-collection',
    description:
      'Build or optimize a legal 60-card (max 2-Ink) Disney Lorcana deck and check missing cards against your collection.',
    arguments: [
      {
        name: 'archetype',
        description: 'Desired ink pair or archetype (e.g. Amber/Steel Steelsongs, Ruby/Amethyst Control)',
        required: false,
      },
    ],
  },
];

async function handleRpcCall(
  req: JsonRpcRequest,
  toolCtx: McpToolContext
): Promise<JsonRpcResponse | null> {
  if (req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
    return {
      jsonrpc: '2.0',
      id: req.id ?? null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 Request' },
    };
  }

  // Notifications have no id -> no JSON-RPC response body
  if (req.id === undefined || req.method.startsWith('notifications/')) {
    return null;
  }

  const id = req.id;
  const params = req.params ?? {};

  switch (req.method) {
    case 'initialize': {
      const requestedVersion =
        typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requestedVersion)
        ? requestedVersion
        : '2025-03-26';

      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          serverInfo: {
            name: 'lorcanacounttracker-mcp',
            version: APP_VERSION,
          },
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
            prompts: { listChanged: false },
          },
          instructions:
            'Connected to LorcanaCountTracker (Disney Lorcana TCG). You can search cards & USD prices, inspect completion %, manage personal binders & Family Mode shared vaults, and build/validate 60-card decks.',
        },
      };
    }

    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };

    case 'tools/list':
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOLS },
      };

    case 'tools/call': {
      const toolName = typeof params.name === 'string' ? params.name : '';
      const toolArgs =
        params.arguments && typeof params.arguments === 'object'
          ? (params.arguments as Record<string, unknown>)
          : {};

      if (!toolName) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Missing tool name' },
        };
      }

      try {
        const result = await executeMcpTool(toolName, toolArgs, toolCtx);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify(result, null, 2),
              },
            ],
            structuredContent: result,
          },
        };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Tool execution error';
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: msg }],
          },
        };
      }
    }

    case 'resources/list':
      return {
        jsonrpc: '2.0',
        id,
        result: { resources: MCP_RESOURCES },
      };

    case 'resources/read': {
      const uri = typeof params.uri === 'string' ? params.uri : '';
      if (uri === 'lorcana://sets') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            contents: [
              {
                uri,
                mimeType: 'application/json',
                text: JSON.stringify(ALL_SETS, null, 2),
              },
            ],
          },
        };
      }
      if (uri === 'lorcana://stories') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            contents: [
              {
                uri,
                mimeType: 'application/json',
                text: JSON.stringify(ALL_STORIES, null, 2),
              },
            ],
          },
        };
      }
      if (uri === 'lorcana://rules') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            contents: [
              {
                uri,
                mimeType: 'application/json',
                text: JSON.stringify(LORCANA_RULES, null, 2),
              },
            ],
          },
        };
      }
      if (uri === 'lorcana://collection/targets') {
        const data = await executeMcpTool('collection_list_targets', {}, toolCtx);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            contents: [
              {
                uri,
                mimeType: 'application/json',
                text: JSON.stringify(data, null, 2),
              },
            ],
          },
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32002, message: `Resource not found: ${uri}` },
      };
    }

    case 'prompts/list':
      return {
        jsonrpc: '2.0',
        id,
        result: { prompts: MCP_PROMPTS },
      };

    case 'prompts/get': {
      const name = typeof params.name === 'string' ? params.name : '';
      const promptArgs =
        params.arguments && typeof params.arguments === 'object'
          ? (params.arguments as Record<string, string>)
          : {};

      if (name === 'analyze-collection-progress') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            description: 'Analyze Disney Lorcana collection progress',
            messages: [
              {
                role: 'user',
                content: {
                  type: 'text',
                  text: `Call collection_list_targets and collection_get_progress${promptArgs.targetId ? ` for targetId="${promptArgs.targetId}"` : ''}, then summarize overall completion %, 4x playset %, USD valuation, and the sets closest to completion.`,
                },
              },
            ],
          },
        };
      }

      if (name === 'build-deck-from-collection') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            description: 'Build a legal 60-card Disney Lorcana deck from collection',
            messages: [
              {
                role: 'user',
                content: {
                  type: 'text',
                  text: `Inspect my owned cards with collection_get_cards and search cards with lorcana_search_cards to build a legal 60-card (max 2 inks, max 4 copies/name) Lorcana deck${promptArgs.archetype ? ` in archetype "${promptArgs.archetype}"` : ''}, save it via deck_save, and report missing cards via deck_missing_cards.`,
                },
              },
            ],
          },
        };
      }

      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: `Prompt not found: ${name}` },
      };
    }

    default:
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${req.method}` },
      };
  }
}

export async function handleMcpRequest(
  request: Request,
  env: WorkerOAuthEnv,
  fetchFn: typeof fetch = fetch
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const authRes = await authenticateMcpBearer(request, env, fetchFn);
  if (!authRes.ok) {
    return authRes.response;
  }

  if (request.method === 'DELETE') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method === 'GET') {
    return jsonResponse(
      {
        error: 'method_not_allowed',
        error_description: 'Streamable HTTP POST /mcp is active; unsolicited GET SSE is not used.',
      },
      405,
      { Allow: 'POST, DELETE, OPTIONS' }
    );
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'method_not_allowed' }, 405, {
      Allow: 'POST, DELETE, OPTIONS',
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON' },
      },
      400
    );
  }

  const toolCtx: McpToolContext = {
    fsCtx: {
      projectId: authRes.auth.firebaseProjectId,
      uid: authRes.auth.uid,
      idToken: authRes.auth.firebaseIdToken,
      fetchFn,
    },
    userMeta: {
      displayName: authRes.auth.name,
      email: authRes.auth.email,
    },
    defaultTargetId: authRes.auth.defaultTargetId,
  };

  const sessionId = request.headers.get('Mcp-Session-Id') || crypto.randomUUID();
  const extraHeaders = { 'Mcp-Session-Id': sessionId };

  if (Array.isArray(body)) {
    const responses: JsonRpcResponse[] = [];
    for (const item of body) {
      const resp = await handleRpcCall(item as JsonRpcRequest, toolCtx);
      if (resp) responses.push(resp);
    }
    if (responses.length === 0) {
      return new Response(null, { status: 202, headers: { ...CORS_HEADERS, ...extraHeaders } });
    }
    return jsonResponse(responses, 200, extraHeaders);
  }

  const resp = await handleRpcCall(body as JsonRpcRequest, toolCtx);
  if (!resp) {
    return new Response(null, { status: 202, headers: { ...CORS_HEADERS, ...extraHeaders } });
  }
  return jsonResponse(resp, 200, extraHeaders);
}
