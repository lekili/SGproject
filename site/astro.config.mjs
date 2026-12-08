import { defineConfig } from 'astro/config';
import react from '@astrojs/react';

const rawBase = process.env.BASE_PATH || '/';
const base = rawBase.startsWith('/') ? rawBase : `/${rawBase}`;
const site = process.env.SITE_URL || 'https://lekili.github.io';

export default defineConfig({
  site,
  base,
  integrations: [react()],
  vite: {
    optimizeDeps: {
      include: ['three', 'katex', 'lucide-react'],
    },
  },
});
