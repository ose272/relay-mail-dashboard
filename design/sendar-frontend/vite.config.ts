import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({mode}) => ({
  base: mode === 'production-ui' ? '/approved-ui/' : mode === 'hosted-public' ? '/approved-assets/' : mode === 'hosted' ? '/approved-auth/' : '/',
  plugins: [react()],
  server: {
    fs: {
      allow: [
        fileURLToPath(new URL('.', import.meta.url)),
        fileURLToPath(new URL('../../public/fonts/', import.meta.url)),
        fileURLToPath(new URL('../../src/domain.mjs', import.meta.url)),
        fileURLToPath(new URL('../../src/mail-personalization.mjs', import.meta.url))
      ]
    }
  },
  build: mode === 'hosted' ? {
    rollupOptions: { input: 'hosted-login.html' }
  } : mode === 'hosted-public' ? {
    rollupOptions: { input: 'hosted-public.html' }
  } : undefined
}));
