import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf-8'));

// The Vulgr Team package's renderer entry when this build has it (official builds), else the
// locked-state stub. VULGR_DISABLE_TEAM=1 builds the community app from a full checkout.
const teamUi = resolve(import.meta.dirname, 'packages/team/src/ui/index.tsx');
const teamUiEntry =
  process.env.VULGR_DISABLE_TEAM !== '1' && existsSync(teamUi) ? teamUi : resolve(import.meta.dirname, 'ui/src/teamFeatures/stub.tsx');

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The app's version, for "What's new" to know which notes are new.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  resolve: {
    alias: {
      '@vulgr/team-ui': teamUiEntry,
      '@': resolve(import.meta.dirname, 'ui/src'),
    },
  },
  root: 'ui',
  base: './',
  build: {
    outDir: resolve(import.meta.dirname, 'dist/ui'),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Big libraries in their own files, so an app update doesn't re-ship them
        // and no single file has to be parsed in one go.
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('/@xterm/')) return 'xterm';
          // UI kit first: @floating-ui/react-dom must not be mistaken for react-dom,
          // or the two chunks import each other and React is undefined at start.
          if (id.includes('/@base-ui/') || id.includes('/@floating-ui/') || id.includes('/@radix-ui/')) return 'ui-kit';
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
          if (/\/node_modules\/(react-markdown|remark-gfm|micromark|unist|mdast|vfile)/.test(id)) return 'markdown';
          if (id.includes('/lucide-react/')) return 'icons';
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
