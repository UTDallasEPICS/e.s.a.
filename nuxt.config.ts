import { fileURLToPath } from 'node:url'

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  modules: ['@nuxt/ui', '@nuxt/image'],
  css: ['./assets/css/main.css'],
  nitro: {
    serverAssets: [
      {
        baseName: 'project-pdf',
        dir: fileURLToPath(new URL('./server/services/project-pdf', import.meta.url)),
      },
    ],
  },
})
