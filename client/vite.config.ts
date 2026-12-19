import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// In development the browser calls /api/... on the Vite origin and Vite
// forwards it to Django. This avoids CORS friction locally; in production the
// client calls the deployed API URL from VITE_API_BASE_URL instead.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:8000',
    },
  },
  test: {
    // jsdom gives hooks and components a browser-like document; pure logic tests run fine in it too.
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
})
