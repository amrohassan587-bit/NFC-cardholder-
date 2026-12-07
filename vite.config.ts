import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    // Cloud previews serve the app through exact preview hostnames supplied at start-up.
    allowedHosts: (process.env.PREVIEW_HOSTS ?? '')
      .split(',')
      .map((host) => host.trim())
      .filter(Boolean),
    // The optional backend in server/ runs on its own port; proxying it keeps
    // the app and the API on one origin, as they are when both are deployed.
    proxy: {
      '/api': process.env.BACKEND_PROXY ?? 'http://127.0.0.1:4100',
      '/webhook': process.env.BACKEND_PROXY ?? 'http://127.0.0.1:4100',
    },
  },
})
