import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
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
      },
    },
  }
})
