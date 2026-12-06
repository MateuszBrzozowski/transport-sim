import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3003,
    strictPort: true,
    // Na dysku Z: powiadomienia o zmianach plików bywają gubione, więc odpytujemy.
    watch: { usePolling: true, interval: 300 },
  },
  build: {
    // MapLibre waży ok. 1,3 MB; dla gry ładowanej raz to w porządku.
    chunkSizeWarningLimit: 1600,
  },
  preview: { port: 3003, strictPort: true },
})
