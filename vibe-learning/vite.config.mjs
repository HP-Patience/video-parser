import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const file = (name) => fileURLToPath(new URL(name, import.meta.url));

export default defineConfig({
  plugins: [react()],
  root: file('./frontend/'),
  base: '/_frontend/',
  publicDir: false,
  server: { fs: { allow: [file('./frontend/')] } },
  build: {
    outDir: file('./frontend-build/'),
    emptyOutDir: true,
    manifest: 'manifest.json',
    rollupOptions: {
      input: ['home.css', 'template.css', 'settings.css', 'settings.jsx', 'learning-theme.js'].map((name) => file(`./frontend/${name}`)),
    },
  },
});
