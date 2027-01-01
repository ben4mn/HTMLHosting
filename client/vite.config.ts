import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// MOCK=1 answers /api and /:slug/ from mock.ts in `vite` and `vite preview`. It adds server
// middleware only, so nothing from it can reach the build.
export default defineConfig(async () => ({
  plugins: [
    react(),
    tailwindcss(),
    ...(process.env.MOCK === '1' ? [(await import('./mock.ts')).mockApi()] : []),
  ],
  build: {
    assetsDir: '_app',
    // The server's CSP has no data: in font-src, so never inline assets.
    assetsInlineLimit: 0,
  },
  server: {
    proxy: process.env.MOCK === '1' ? undefined : { '/api': 'http://localhost:3000' },
  },
}))
