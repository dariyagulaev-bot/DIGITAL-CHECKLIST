import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Shown in the app ("עוד") so it is easy to tell which version a phone runs.
const sha = (process.env.GITHUB_SHA ?? '').slice(0, 7);
const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(`${stamp}${sha ? ' · ' + sha : ''}`) },
  // Relative base: the build works from any sub-path (GitHub Pages, /balance/, a local server).
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/apple-touch-icon.png', 'icons/icon.svg'],
      manifest: {
        id: './',
        name: 'BALANCE · בדרך שלי',
        short_name: 'BALANCE',
        description: 'ליווי עדין לירידה הדרגתית במשקל, אכילה מאוזנת והתמדה. הנתונים נשמרים רק במכשיר.',
        lang: 'he',
        dir: 'rtl',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#F7F2EC',
        theme_color: '#F7F2EC',
        categories: ['health', 'fitness', 'lifestyle'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ],
        shortcuts: [
          { name: 'מה אכלתי?', url: './#/add' },
          { name: 'בא לי מתוק', url: './#/sweet' },
          { name: 'מים', url: './#/water' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: 'index.html',
        // Lock-screen notifications: push + notification click handlers.
        importScripts: ['push-sw.js']
      }
    })
  ],
  test: {
    environment: 'node'
  }
});
