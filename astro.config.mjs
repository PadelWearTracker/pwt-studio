import { defineConfig } from 'astro/config';

export default defineConfig({
  trailingSlash: 'always',
  vite: { build: { license: { fileName: 'third-party-licenses.txt' } } },
});
