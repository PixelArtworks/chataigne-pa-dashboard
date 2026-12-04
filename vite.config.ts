import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: {
    proxy: {
      '/fileData': 'http://localhost:9999',
      '/data':     'http://localhost:9999',
    },
  },
  build: {
    outDir: 'dist',
    // Keep the deployed CSS readable — easier to spot-tune brand colours on-site
    // without re-running the build. JS stays minified (size + perf matter more).
    cssMinify: false,
  },
})
