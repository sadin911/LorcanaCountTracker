import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: [
        'favicon.svg',
        'logo.jpeg',
        'card-placeholder.svg',
      ],
      manifest: {
        id: '/',
        name: 'Disney Lorcana Card Collection Tracker',
        short_name: 'Lorcana Tracker',
        description: 'Disney Lorcana TCG Card Collection Tracker, Deck Builder, and Inventory Manager',
        theme_color: '#131627',
        background_color: '#131627',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
          },
          {
            src: '/logo.jpeg',
            sizes: '192x192',
            type: 'image/jpeg',
            purpose: 'any maskable',
          },
          {
            src: '/logo.jpeg',
            sizes: '512x512',
            type: 'image/jpeg',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 15 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,json}'],
        globIgnores: ['**/card-images/**', '**/card-images-lg/**'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [
          /^\/api/,
          /^\/mcp/,
          /^\/\.well-known/,
          /^\/oauth\/(register|token)/,
        ],
        runtimeCaching: [
          {
            // Cloudflare R2 Card Images & Set Boosters (custom CDN + legacy r2.dev fallback)
            urlPattern: /^https:\/\/(?:lore-cdn\.tcgcount\.com|pub-106d2a10ead74810a7ea0e381ff1f0e1\.r2\.dev)\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'r2-card-images',
              expiration: {
                maxEntries: 4000,
                maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
              },
              cacheableResponse: {
                statuses: [200],
              },
            },
          },
        ],
      },
    }),
  ],
  base: '/',
  build: {
    chunkSizeWarningLimit: 2500,
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/firebase/')) {
            return 'vendor-firebase';
          }
          if (id.includes('src/data/market_prices.json')) {
            return 'market-prices';
          }
          if (
            id.includes('src/data/catalogue.ts') ||
            id.includes('src/data/lorcanaCards.json') ||
            id.includes('src/data/lorcanaSets.json') ||
            id.includes('src/data/lorcanaStories.json')
          ) {
            return 'lorcana-catalogue';
          }
        },
      },
    },
  },
})

