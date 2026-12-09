import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import svgr from 'vite-plugin-svgr';

import { designTokens } from './vite.design-tokens';

const pathFromWeb = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: pathFromWeb('./'),
  publicDir: false,
  base: './',
  define: {
    'process.env.NEXT_PUBLIC_I18N_ENABLED': 'undefined',
    'process.env.NEXT_PUBLIC_KOIN_ENVIRONMENT': 'undefined',
  },
  resolve: {
    tsconfigPaths: true,
    alias: {
      'utils/ssr/apiTarget': pathFromWeb('./src/utils/ssr/apiTarget.client.ts'),
      'utils/ssr/cookieForwarding': pathFromWeb('./src/utils/ssr/cookieForwarding.client.ts'),
    },
  },
  css: { preprocessorOptions: { scss: { loadPaths: [pathFromWeb('./'), pathFromWeb('./src/')] } } },
  build: {
    outDir: pathFromWeb('./dist/design-system/'),
    emptyOutDir: true,
    rolldownOptions: { input: pathFromWeb('./design-system/index.html') },
  },
  plugins: [
    designTokens(),
    svgr({
      include: '**/*.svg',
      svgrOptions: { plugins: ['@svgr/plugin-svgo', '@svgr/plugin-jsx'], svgoConfig: { plugins: [] } },
    }),
    react(),
  ],
});
