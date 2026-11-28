import { defineConfig } from 'astro/config';
import { rm } from 'node:fs/promises';
import tailwind from '@astrojs/tailwind';
import sitemap from '@astrojs/sitemap';
import cloudflare from '@astrojs/cloudflare';

const site =
  process.env.SITE_URL ??
  process.env.CF_PAGES_URL ??
  'http://localhost:4321';

const redirectPaths = new Set([
  '/consultation/',
  '/dr-sirine-soussi-profil/',
  '/dr-sirine-soussi-profil-3/',
]);

export default defineConfig({
  site,
  output: 'server',
  adapter: cloudflare({ imageService: 'compile' }),
  session: { driver: 'memory' },
  integrations: [
    tailwind(),
    {
      name: 'exclude-review-media',
      hooks: {
        'astro:build:done': async ({ dir }) => {
          await Promise.all([
            rm(new URL('preview/', dir), { recursive: true, force: true }),
            rm(new URL('images/beforeandafter/', dir), { recursive: true, force: true }),
          ]);
        },
      },
    },
    sitemap({
      filter: (page) => {
        const pathname = new URL(page).pathname;
        return !pathname.startsWith('/cms/') && !redirectPaths.has(pathname);
      },
    }),
  ],
});
