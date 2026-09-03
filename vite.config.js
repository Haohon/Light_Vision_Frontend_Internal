import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { cwd } from 'node:process'

const ignoredDirectiveWarning = (warning) => (
  warning.code === 'MODULE_LEVEL_DIRECTIVE'
  && warning.message?.includes('"use client"')
  && (
    warning.id?.includes('/node_modules/@tanstack/react-query/')
    || warning.id?.includes('/node_modules/lucide-react/')
  )
)

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, cwd(), '')
  const apiProxyTarget = env.VITE_API_PROXY_TARGET || 'http://localhost:8282'
  const devServerHost = env.VITE_DEV_SERVER_HOST || '0.0.0.0'
  const devServerPort = Number(env.VITE_DEV_SERVER_PORT || 4200)
  const hmrClientPort = Number(env.VITE_DEV_SERVER_HMR_CLIENT_PORT || devServerPort)
  const disableHmr = env.VITE_DISABLE_HMR === 'true'

  return {
    base: '/v2/',
    plugins: [react()],
    build: {
      chunkSizeWarningLimit: 2500,
      // The preview container serves this directory while deployments build.
      // Retaining the previous hashed assets and index prevents an interrupted
      // or overlapping build from turning the live `/v2/` route into a 404.
      emptyOutDir: false,
      rollupOptions: {
        onwarn(warning, defaultHandler) {
          if (ignoredDirectiveWarning(warning)) return
          defaultHandler(warning)
        },
      },
    },
    server: {
      host: devServerHost,
      port: devServerPort,
      strictPort: true,
      hmr: disableHmr
        ? false
        : {
            overlay: false,
            clientPort: hmrClientPort,
          },
      proxy: {
        '/api': {
          target: apiProxyTarget,
          changeOrigin: true,
        },
        '/socket.io': {
          target: apiProxyTarget,
          changeOrigin: true,
          ws: true,
        },
      },
    },
  }
})
