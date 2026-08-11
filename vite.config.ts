import { env } from 'node:process'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

function normalizeBasePath(pathname: string | undefined): string {
  const trimmedPath = pathname?.trim()

  if (!trimmedPath || trimmedPath === '/') {
    return '/'
  }

  return `/${trimmedPath.replace(/^\/+|\/+$/g, '')}/`
}

const base = normalizeBasePath(env.BASE_PATH)

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon-180.png'],
      manifest: {
        id: base,
        name: 'Bulgarian Powerlifting 2.0 Lite',
        short_name: 'BP 2.0 Lite',
        description:
          'A private, offline weekly Bulgarian-inspired powerlifting planner.',
        start_url: base,
        scope: base,
        display: 'standalone',
        background_color: '#080b0e',
        theme_color: '#080b0e',
        categories: ['fitness', 'sports'],
        icons: [
          {
            src: `${base}icons/icon-192.png`,
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `${base}icons/icon-512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `${base}icons/icon-maskable-512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,woff2}'],
        cleanupOutdatedCaches: true,
        navigateFallback: 'index.html',
      },
    }),
  ],
})
