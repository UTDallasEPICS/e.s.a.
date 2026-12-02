import { defineConfig } from '@playwright/test'

// Browser tests (pnpm test:e2e): the built app on a throwaway database, port 3100.
const url = 'http://localhost:3100'
process.env.E2E_URL = url

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'tests/.tmp/results',
  // One database, so one test at a time.
  workers: 1,
  use: { baseURL: url, channel: 'chrome', colorScheme: 'light', screenshot: 'only-on-failure' },
  webServer: {
    stderr: 'ignore',
    command: 'tsx tests/support/e2eServer.ts',
    url: `${url}/auth`,
    timeout: 300_000,
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
})
