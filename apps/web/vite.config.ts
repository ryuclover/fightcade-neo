import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error função da Vercel em JS puro, sem tipos
import raspar from '../../api/raspar.js';

// Em produção a Vercel serve /api/raspar; localmente quem responde é o próprio Vite.
const apiLocal = {
  name: 'api-raspar',
  configureServer: (s: any) => void s.middlewares.use('/api/raspar', raspar),
  configurePreviewServer: (s: any) => void s.middlewares.use('/api/raspar', raspar),
};

export default defineConfig({
  plugins: [react(), apiLocal],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/nostalgist')) return 'vendor-wasm';
          if (id.includes('node_modules/@supabase')) return 'vendor-supabase';
          if (id.includes('node_modules/trystero') || id.includes('node_modules/@trystero-p2p')) return 'vendor-p2p';
          if (id.includes('node_modules/lucide-react')) return 'vendor-icons';
          if (id.includes('node_modules/react')) return 'vendor-react';
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
  preview: {
    port: 4173,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
});
