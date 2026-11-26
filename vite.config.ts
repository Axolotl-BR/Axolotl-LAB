import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  base: '/',
  // dev: o back (FastAPI, porta 8000) fica atrás do mesmo endereço, então o cookie é do mesmo site
  server: {
    port: 5174,
    open: true,
    proxy: { '/auth': 'http://localhost:8000', '/api': 'http://localhost:8000', '/hooks': 'http://localhost:8000' },
  },
  preview: { open: false },
  build: { chunkSizeWarningLimit: 800 },
})
