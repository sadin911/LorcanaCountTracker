import { APP_VERSION } from '../src/constants/version.ts';
import { handleAdminSummaryRequest, type AdminSummaryEnv } from './adminSummary.ts';
import { handleMcpRequest } from './mcpServer.ts';
import { handleOAuthRoute, jsonResponse } from './oauth.ts';

export async function handleWorkerRequest(
  request: Request,
  env: Env,
  fetchFn: typeof fetch = fetch
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;

  try {
    if (path === '/api/admin/summary') {
      return await handleAdminSummaryRequest(request, env as Env & AdminSummaryEnv, () => ({
        version: APP_VERSION,
        catalogue: {
          totalCards: 3511,
          totalSets: 28,
          loreCoveragePct: 100,
          latestSetCode: 'LOR',
        },
        pricing: {
          coveragePct: 96,
          note: 'TCGPlayer / market_prices.json',
        },
      }));
    }

    if (
      path.startsWith('/.well-known/oauth-') ||
      path === '/oauth/register' ||
      path === '/oauth/token' ||
      path.startsWith('/api/oauth/')
    ) {
      const oauthRes = await handleOAuthRoute(request, env, fetchFn);
      if (oauthRes) return oauthRes;
    }

    if (path === '/mcp' || path.startsWith('/mcp/')) {
      console.log(
        JSON.stringify({
          message: 'mcp request',
          method: request.method,
          path,
        })
      );
      return await handleMcpRequest(request, env, fetchFn);
    }

    return await env.ASSETS.fetch(request);
  } catch (err: unknown) {
    console.error(
      JSON.stringify({
        message: 'worker request failed',
        path,
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return jsonResponse({ error: 'internal_error' }, 500);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handleWorkerRequest(request, env);
  },
} satisfies ExportedHandler<Env>;
