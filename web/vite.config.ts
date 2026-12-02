import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const api = process.env.SERIAL_SEEDATA_API ?? 'http://127.0.0.1:8799'
const webPort = Number(process.env.SERIAL_SEEDATA_WEB_PORT ?? 5173)

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: webPort,
    strictPort: true,
    proxy: {
      '/api': {
        target: api,
        changeOrigin: true,
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
  },
})
