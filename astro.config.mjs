// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import react from '@astrojs/react';
import vercel from '@astrojs/vercel';
import sitemap from '@astrojs/sitemap';

// https://astro.build/config
export default defineConfig({
  site: 'https://www.primesuplementos.com.ar',
  output: 'server',
  adapter: vercel(),

  server: {
    host: '0.0.0.0',
    port: process.env.PORT ? Number(process.env.PORT) : 4321
  },

  vite: {
    plugins: [tailwindcss()]
  },

  integrations: [
    react(),
    sitemap({
      filter: (page) => {
        const pathname = new URL(page).pathname;
        return !/^\/(dashboard(?:\/|$)|login(?:\/|$)|carrito(?:\/|$)|pago\/resultado(?:\/|$)|sesion-cerrada(?:\/|$)|dejar-resena(?:\/|$))/.test(pathname);
      }
    })
  ]
});
