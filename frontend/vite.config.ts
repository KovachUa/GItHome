import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    host: '127.0.0.1', // Bind strictly to localhost loopback
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
      },
      // Proxy Git Smart HTTP protocol requests
      '/git': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
      }
    }
  }
})
