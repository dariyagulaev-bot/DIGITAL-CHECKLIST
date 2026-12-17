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
      includeAssets: ['icons/apple-touch-icon.png', 'icons/icon.svg', 'icons/badge-96.png'],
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
        background_color: '#F4F1EA',
        theme_color: '#F4F1EA',
        categories: ['lifestyle', 'productivity'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ],
        shortcuts: [
          { name: 'משהו נגמר', url: './#/inventory?filter=missing' },
          { name: 'רשימת קניות', url: './#/shop' },
          { name: 'מטלות', url: './#/tasks' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: 'index.html',
        importScripts: ['push-sw.js']
      }
    })
  ]
});
