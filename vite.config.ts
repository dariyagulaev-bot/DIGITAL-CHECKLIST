import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Relative base so the build works from any path (GitHub Pages sub-folder, local file server).
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/apple-touch-icon.png', 'icons/icon.svg'],
      manifest: {
        name: 'כיסי',
        short_name: 'כיסי',
        description: 'כיסי: ניהול התקציב האישי והביתי. הכנסות, הוצאות, חסכונות ותכנון חודשי.',
        lang: 'he',
        dir: 'rtl',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#EEF0F2',
        theme_color: '#EEF0F2',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // BALANCE (/balance/) and Nadnadav (/nadnadav/) have their own service workers.
        globIgnores: ['balance/**', 'nadnadav/**'],
        navigateFallbackDenylist: [/\/balance\//, /\/nadnadav\//]
      }
    })
  ],
  test: {
    environment: 'node',
    // balance/ and push-server/ are separate packages with their own tests.
    include: ['src/**/*.test.ts']
  }
});
