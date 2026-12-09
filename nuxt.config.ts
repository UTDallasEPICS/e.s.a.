import { fileURLToPath } from 'node:url'

/**
 * Purpose
 * Provide the nuxt.config logic used by other parts of ESA.
 *
 * Inputs
 * - Values passed by callers and any configuration or records imported here.
 *
 * Outputs
 * - The values, types, or functions exported by this file.
 *
 * Pseudocode
 * Load the dependencies → define the file’s rules or helpers → expose them for other files to use.
 */
// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  modules: ['@nuxt/ui', '@nuxt/image'],
  css: ['./assets/css/main.css'],

  runtimeConfig: {
    openrouterApiKey: '',
    openrouterModel: 'deepseek/deepseek-v4-flash-0731',
  },

  nitro: {
    serverAssets: [
      {
        baseName: 'project-pdf',
        dir: fileURLToPath(new URL('./server/services/project-pdf', import.meta.url)),
      },
    ],
    // The browser tests build into their own folder, so a running `pnpm dev` is left alone.
    ...(process.env.ESA_TEST_BUILD && { output: { dir: `${process.env.ESA_TEST_BUILD}/output` } }),
  },
  ...(process.env.ESA_TEST_BUILD && { buildDir: `${process.env.ESA_TEST_BUILD}/nuxt` }),
})
