import path from 'path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Сайт ходит в бэкенд демо (web/backend/server.py, :8100), а тот — в POST /tutor сервиса репетитора.
// Другой адрес бэкенда — переменная ZHOL_API_TARGET.
const target = process.env.ZHOL_API_TARGET ?? 'http://127.0.0.1:8100'
const proxy = { '/api': { target, changeOrigin: true } }

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: { proxy },
  preview: { proxy },
})
