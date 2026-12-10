import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const root = fileURLToPath(new URL('.', import.meta.url))

// Unit tests: plain functions, and services against a throwaway database (never dev.db).
export default defineConfig({
  resolve: {
    alias: { '#server': `${root}server`, '#shared': `${root}shared`, '@@': root.replace(/\/$/, ''), '~': `${root}app` },
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    globalSetup: 'tests/support/unitDatabase.ts',
    // The service tests share one database file.
    fileParallelism: false,
  },
})
