import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Synthetic people, the role switch and the in-memory stores belong to the demo build only. */
const DEMO_ONLY = /\/src\/(demo|RolePicker|shared\/DemoTools|(director|manager|teacher|student)\/)/;

const demoEntry: Plugin = {
  name: 'demo-entry',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) =>
      html
        .replace('/src/main.tsx', '/src/demo.tsx')
        .replace('<title>2K Academy — кабинеты', '<title>Демо — 2K Academy'),
  },
};
const noDemoInside: Plugin = {
  name: 'no-demo-inside',
  apply: 'build',
  generateBundle() {
    const found = [...this.getModuleIds()].filter((id) => DEMO_ONLY.test(id.replace(/\\/g, '/')));
    if (found.length) this.error(`Demo code in the working build: ${found.join(', ')}`);
  },
};

export default defineConfig(({ mode }) => {
  const demo = mode === 'demo';
  const api = { '/api': process.env.API_ORIGIN ?? 'http://127.0.0.1:3000' };
  return {
    plugins: [react(), demo ? demoEntry : noDemoInside],
    build: { outDir: demo ? 'dist-demo' : 'dist' },
    server: { port: 5174, strictPort: true, proxy: api },
    preview: { strictPort: true, proxy: api },
    test: { environment: 'node' },
  };
});
