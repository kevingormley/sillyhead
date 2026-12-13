// Vite builds the browser client into dist/client, which the Node server
// serves. In development (`npm run dev:client`) Vite serves the client itself
// with instant reloads, and passes /ws through to the game server on 8080.

import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  plugins: [svelte()],
  build: {
    outDir: '../dist/client',
    emptyOutDir: true,
  },
  server: {
    host: true, // reachable from a phone on the same Wi-Fi
    proxy: {
      '/ws': { target: 'ws://localhost:8080', ws: true },
    },
  },
});
