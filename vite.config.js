import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// The production security headers live in vercel.json. `vite preview` serves
// the same site-wide ones, so the CSP is tested locally before deploying.
// (The dev server is left alone: Vite injects inline scripts for hot reload.)
const vercel = JSON.parse(readFileSync(resolve(import.meta.dirname, 'vercel.json'), 'utf8'));
const siteHeaders = Object.fromEntries(
  vercel.headers.find((h) => h.source === '/(.*)').headers.map(({ key, value }) => [key, value])
);
// HSTS and upgrade-insecure-requests would break plain-http localhost
delete siteHeaders['Strict-Transport-Security'];
siteHeaders['Content-Security-Policy'] = siteHeaders['Content-Security-Policy'].replace('; upgrade-insecure-requests', '');

export default defineConfig({
  build: {
    target: 'es2022',
    sourcemap: false, // don't publish readable source maps
    chunkSizeWarningLimit: 900, // three.js is one big chunk; that is expected
    rollupOptions: {
      // two pages: the scroll story and the 360° showroom
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        showroom: resolve(import.meta.dirname, 'showroom.html'),
      },
    },
  },
  preview: { headers: siteHeaders },
});
