import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

export default defineConfig(({ command }) => ({
  base: './',
  publicDir: command === 'build' ? false : 'public',
  assetsInclude: ['**/src/vault/*'],
  plugins: [react(), tailwindcss(), {
    name: 'zonyx-vault-dev-binary',
    configureServer(server) {
      server.middlewares.use('/src/vault/', (req, res, next) => {
        if (req.url?.includes('?import') || req.url?.includes('?url')) {
          next();
          return;
        }
        const id = (req.url ?? '').split('?')[0].replace(/^\/+/, '');
        if (!/^[a-z0-9]+$/i.test(id)) {
          next();
          return;
        }
        const file = path.resolve(__dirname, 'src', 'vault', id);
        if (!existsSync(file)) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'application/octet-stream');
        res.end(readFileSync(file));
      });
    },
  }, {
    name: 'audio-toolz-runtime-icons',
    apply: 'build',
    writeBundle(options) {
      const output = options.dir ?? 'dist';
      mkdirSync(output, { recursive: true });
      for (const icon of ['icon.png']) {
        copyFileSync(path.resolve(__dirname, 'public', icon), path.join(output, icon));
      }
    },
  }],
  resolve: { alias: { '@': path.resolve(__dirname, '.') } },
  build: {
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        assetFileNames(assetInfo) {
          const name = assetInfo.names?.[0] ?? assetInfo.name ?? '';
          const ext = path.extname(name);
          if (!ext) {
            return 'assets/[name]-[hash].bin';
          }
          return 'assets/[name]-[hash][extname]';
        },
      },
    },
  },
  server: {
    hmr: process.env.DISABLE_HMR !== 'true',
    watch: process.env.DISABLE_HMR === 'true' ? null : {},
  },
}));
