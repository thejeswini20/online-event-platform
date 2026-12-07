import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = env.BACKEND_URL || `http://localhost:${Number(env.PORT) || 3001}`

  return {
    server: {
      proxy: { '/api': { target, changeOrigin: true } },
    },
  }
})
