import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const here = path.dirname(fileURLToPath(import.meta.url))
const engineEntry = path.resolve(here, '../dist/index.js')

export default defineConfig({
  base: process.env.VITE_BASE ?? '/sim-sandboxes/',
  plugins: [react()],
  resolve: {
    alias: {
      'darkzone-market': engineEntry,
    },
  },
  server: {
    port: 5173,
    fs: {
      allow: [path.resolve(here, '..')],
    },
  },
  preview: {
    port: 4173,
  },
})
