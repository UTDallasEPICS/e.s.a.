import { spawn, spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { startFakeSsoBroker } from './fakeSsoBroker'
import { createDatabase, ROOT, TMP } from './testDatabase'

// Builds the app and serves it on a throwaway database (see playwright.config.ts). No
// real keys reach it: email goes nowhere and the bots and AI have no tokens. Set
// ESA_SKIP_BUILD=1 to reuse the last build.
const build = join(TMP, 'build')
const env: NodeJS.ProcessEnv = {
  ...process.env,
  ESA_TEST_BUILD: build,
  DATABASE_URL: createDatabase('e2e'),
  BETTER_AUTH_SECRET: 'only-for-tests-only-for-tests-only',
  BETTER_AUTH_URL: process.env.E2E_URL,
  EMAIL_HOST: '127.0.0.1',
  EMAIL_USER: 'none',
  EMAIL_PASS: 'none',
  EMAIL_FROM: 'none@example.com',
  UPLOAD_STORAGE_PATH: join(TMP, 'uploads'),
  ESA_RECOVERY_FILE: join(TMP, 'recovery.json'),
  DISCORD_BOT_TOKEN: '',
  TOKEN: '',
  GITHUB_TOKEN: '',
  GEMINI_API_KEY: '',
  NUXT_OPENROUTER_API_KEY: '',
  UTD_SSO_URL: 'http://localhost:3101',
  UTD_SSO_INTERNAL_URL: 'http://127.0.0.1:3101',
  UTD_SSO_CLIENT_ID: 'esa',
  PORT: new URL(process.env.E2E_URL!).port,
}
// Every run starts with an empty Recovery list.
rmSync(env.ESA_RECOVERY_FILE!, { force: true })
if (!process.env.ESA_SKIP_BUILD) {
  const result = spawnSync(join(ROOT, 'node_modules/.bin/nuxt'), ['build'], {
    cwd: ROOT,
    env,
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  if (result.status) process.exit(result.status)
}
const broker = startFakeSsoBroker(3101)
const server = spawn(process.execPath, [join(build, 'output/server/index.mjs')], {
  cwd: ROOT,
  env,
  stdio: 'inherit',
})
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => server.kill(signal))
server.on('exit', (code) => {
  broker.close()
  process.exit(code ?? 0)
})
