<script setup lang="ts">
  // Every signed-in page has the ESA menu down the left (AppSidebar). Sign-in and
  // the inactive-account page don't. Below lg the menu hides behind ≡; Team
  // Formation has its own ≡ in its step rail, so it skips the small top bar.
  const route = useRoute()
  const showMenu = computed(() => !['/auth', '/inactive', '/database-redesign'].includes(route.path))
  const showTopBar = computed(() => showMenu.value && route.path !== '/team-formation')
  const menuOpen = useNavMenu()
</script>

<template>
  <UApp>
    <div
      class="flex min-h-screen bg-white text-gray-900 transition-colors duration-300 dark:bg-gray-900 dark:text-gray-100"
    >
      <AppSidebar v-if="showMenu" />

      <div class="flex min-w-0 flex-1 flex-col">
        <header
          v-if="showTopBar"
          class="sticky top-0 z-40 flex h-14 items-center gap-2 border-b border-gray-200 bg-white/75 px-3 backdrop-blur-md lg:hidden dark:border-gray-800 dark:bg-gray-900/75"
        >
          <UButton
            icon="i-heroicons-bars-3"
            color="neutral"
            variant="ghost"
            aria-label="Open menu"
            @click="menuOpen = true"
          />
          <NuxtLink to="/" class="flex items-center gap-2 text-lg font-bold">
            <UIcon name="i-heroicons-cube-transparent" class="size-7 text-primary-500" />
            <span>ESA</span>
          </NuxtLink>
        </header>

        <main class="flex-1">
          <NuxtPage />
        </main>
      </div>
    </div>
  </UApp>
</template>
