import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Shown in Settings so it is easy to tell which version a phone runs.
const sha = (process.env.GITHUB_SHA ?? '').slice(0, 7);
const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(`${stamp}${sha ? ' · ' + sha : ''}`) },
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/apple-touch-icon.png', 'icons/favicon-32.png', 'icons/badge-96.png', 'brand/logo-128.webp', 'brand/logo-256.webp', 'brand/logo-512.webp'],
      manifest: {
        id: './',
        name: 'נדנדב',
        short_name: 'נדנדב',
        description: 'בית אחד. שני אנשים. אחריות משותפת. קניות, מלאי, מטלות, הוצאות ולוח שנה זוגי.',
        lang: 'he',
        dir: 'rtl',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#F2E7FC', // Android builds its opening screen from this colour + the icon + the name
        theme_color: '#FAF7F2',
        categories: ['lifestyle', 'productivity'],
        icons: [
          { src: 'icons/android/icon-48.png', sizes: '48x48', type: 'image/png' },
          { src: 'icons/android/icon-72.png', sizes: '72x72', type: 'image/png' },
          { src: 'icons/android/icon-96.png', sizes: '96x96', type: 'image/png' },
          { src: 'icons/android/icon-144.png', sizes: '144x144', type: 'image/png' },
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ],
        shortcuts: [
          { name: 'משהו נגמר', url: './#/inventory?filter=missing' },
          { name: 'רשימת קניות', url: './#/shop' },
          { name: 'מטלות', url: './#/tasks' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webp,woff2}'],
        // Store-size icons and iPhone launch images are fetched by the OS, not needed offline.
        globIgnores: ['icons/ios/**', 'splash/**', 'brand/logo-512.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'],
        navigateFallback: 'index.html',
        importScripts: ['push-sw.js']
      }
    })
  ]
});
