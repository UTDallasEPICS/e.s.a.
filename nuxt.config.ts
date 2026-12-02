// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  modules: ['@nuxt/ui', '@nuxt/image'],
  css: ['./assets/css/main.css'],

  runtimeConfig: {
    openrouterApiKey: '',
  },

  // The browser tests build into their own folder, so a running `pnpm dev` is left alone.
  ...(process.env.ESA_TEST_BUILD && {
    buildDir: `${process.env.ESA_TEST_BUILD}/nuxt`,
    nitro: { output: { dir: `${process.env.ESA_TEST_BUILD}/output` } },
  }),
})
