import { devApiProxyTarget, windowsDependencyResolver } from './scripts/devVite.mjs';
import { defineConfig } from 'astro/config';
import vue from '@astrojs/vue';

export default defineConfig({
  integrations: [vue()],
  server: {
    host: '127.0.0.1',
    port: 18826,
  },
  vite: {
    define: {
      global: 'globalThis',
    },
    resolve: {
      alias: {
        events: 'events',
      },
    },
    server: {
      proxy: {
        '/api': {
          target: await devApiProxyTarget(),
          changeOrigin: true,
        },
      },
    },
    optimizeDeps: {
      // Astro loads islands separately. Publish their shared dependencies before
      // the full editor graph has finished crawling on a cold development start.
      include: [
        'events', 'js-tiktoken', 'nanostores', '@nanostores/vue',
        '@tanstack/virtual-core', 'marked', '@antv/g6',
      ],
      holdUntilCrawlEnd: false,
      esbuildOptions: {
        plugins: process.platform === 'win32' ? [windowsDependencyResolver] : [],
      },
    },
  },
});
