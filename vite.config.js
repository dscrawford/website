import process from 'node:process'
import { randomUUID } from 'node:crypto'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import wasm from 'vite-plugin-wasm'

// The flake passes the git rev; local builds get a fresh id each time
const BUILD_ID = process.env.BUILD_ID || randomUUID()

// The installed sports app polls /version.json and reloads when it no
// longer matches the id baked into its bundle
function buildVersion() {
  return {
    name: 'build-version',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD_ID }) })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), wasm(), buildVersion()],
  define: {
    __BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  server: {
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
  test: {
    exclude: ['e2e/**', 'node_modules/**', 'server/**', '**/.direnv/**'],
  },
})
