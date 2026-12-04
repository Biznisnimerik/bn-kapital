import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { svelteTesting } from '@testing-library/svelte/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';

const version: string = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [
    svelte(),
    process.env.VITEST ? svelteTesting() : undefined,
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png', 'logo.png'],
      manifest: {
        name: 'Biznis Nimerik Kapital', short_name: 'BN Kapital', description: 'Jesyon Ti Kanè ak Sabotay',
        lang: 'ht', start_url: '/', scope: '/', display: 'standalone', background_color: '#06301d', theme_color: '#0a4a2c',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        navigateFallback: '/index.html',
        importScripts: ['push-sw.js'],
        globPatterns: ['**/*.{js,css,html,png,jpg,svg,woff2}'],
        // PDF tooling (~780 KB) is loaded only when someone exports a PDF: never pre-download it on mobile data
        globIgnores: ['**/assets/pdfkit-*.js', '**/assets/jsQR-*.js'],
        runtimeCaching: [
          { urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i, handler: 'StaleWhileRevalidate', options: { cacheName: 'fonts' } },
          { urlPattern: /\/assets\/(pdfkit-|jsQR-).*\.js$/, handler: 'CacheFirst', options: { cacheName: 'on-demand-tools', expiration: { maxEntries: 12 } } }
        ]
      }
    })
  ],
  build: {
    rollupOptions: {
      output: {
        // stable, recognisable names for the lazy PDF chunks (excluded from the offline precache above)
        chunkFileNames: (c) => (c.moduleIds.some((id) => /node_modules[\\/](jspdf|jspdf-autotable|html2canvas|canvg|dompurify|core-js|raf|rgbcolor|stackblur-canvas|svg-pathdata)[\\/]/.test(id)) ? 'assets/pdfkit-[name]-[hash].js' : 'assets/[name]-[hash].js')
      }
    }
  },
  test: { testTimeout: 15000, environment: 'jsdom', setupFiles: ['./src/test/setup.ts'], include: ['src/**/*.test.ts'] }
});
