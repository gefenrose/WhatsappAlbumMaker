import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // GitHub Pages serves the app from https://gefenrose.github.io/WhatsappAlbumMaker/,
  // so asset URLs need that subpath there. Vercel (which sets VERCEL=1 during
  // its builds) serves it from the domain root.
  base: process.env.VERCEL ? '/' : '/WhatsappAlbumMaker/',
})
