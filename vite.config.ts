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
        name: 'Auto Bulgarian',
        short_name: 'Auto Bulgarian',
        description:
          'A deterministic, local-first powerlifting progression tracker.',
        start_url: base,
        scope: base,
        display: 'standalone',
        background_color: '#0b0d0c',
        theme_color: '#0b0d0c',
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
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,webmanifest,woff2}'],
        cleanupOutdatedCaches: true,
        navigateFallback: 'index.html',
      },
    }),
  ],
})
