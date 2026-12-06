import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { offlineApp } from './scripts/pwa-build.ts'

// https://vite.dev/config/
export default defineConfig({
  base: '/pizarra/',
  plugins: [react(),offlineApp(), {
    name: 'board-bundle-budgets',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type !== 'chunk') continue;
        // Plotly is a prebuilt single module loaded by GraphPlot on demand.
        // Keep individual budgets instead of exempting every chunk from checks.
        const limit = item.name.startsWith('plotly') ? 4800 : item.name === 'mathRuntime' ? 750 : item.isEntry ? 800 : 500;
        const size = Buffer.byteLength(item.code) / 1000;
        if (size > limit) this.warn(`${item.fileName}: ${size.toFixed(1)} kB exceeds its ${limit} kB budget`);
      }
    },
  }],
  build: {
    chunkSizeWarningLimit: 4800, // Per-chunk budgets above still check the smaller application files.
    rolldownOptions: {
      input: { index: 'index.html', plantuml: 'plantuml.html' },
      // Profiling diagnostics are opt-in; all correctness checks keep their defaults.
      checks: { bundlerTimings: process.env.BUILD_PROFILE === '1' },
    },
  },
  server: { proxy: { '/pizarra/api': { target: process.env.PIZARRA_BACKEND_URL || 'http://127.0.0.1:8765', changeOrigin: true, rewrite: path => path.replace(/^\/pizarra/, '') }, '/pizarra/recognize': { target: process.env.PIZARRA_BACKEND_URL || 'http://127.0.0.1:8765', changeOrigin: true, rewrite: path => path.replace(/^\/pizarra/, '') } } },
})
