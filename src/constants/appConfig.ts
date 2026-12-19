import type { FleetAppConfig } from '../types/appConfig.ts';

export const APP_CONFIG: FleetAppConfig = {
  id: 'lorcana',
  appName: 'Disney Lorcana Card Collection Tracker',
  shortName: 'Lorcana Tracker',
  domain: 'lore.tcgcount.com',
  r2CdnBase: 'https://lore-cdn.tcgcount.com',
  legacyR2DevBase: 'https://pub-106d2a10ead74810a7ea0e381ff1f0e1.r2.dev',
  firebase: {
    projectId: 'lorcanacounttracker',
    publicApiKey: '',
  },
  mcp: {
    realm: 'LorcanaCountTracker MCP',
    resourceName: 'LorcanaCountTracker — Disney Lorcana TCG MCP',
    scopesSupported: ['lorcana:read', 'lorcana:write'],
    defaultScope: 'lorcana:read lorcana:write',
  },
  admin: {
    defaultEmails: ['wingae911@gmail.com'],
    sessionStorageKey: 'lorcanacount_admin_session_auth',
    devFallbackPasskey: 'lorcana911admin',
  },
};
