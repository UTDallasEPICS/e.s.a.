<script setup lang="ts">
  // Every signed-in page has the ESA menu down the left (AppSidebar). Sign-in and
  // the inactive-account page don't. Below lg the menu hides behind ≡; Team
  // Formation has its own ≡ in its step rail, so it skips the small top bar.
  const route = useRoute()
  const showMenu = computed(() => !['/auth', '/inactive'].includes(route.path))
  const showTopBar = computed(() => showMenu.value && route.path !== '/team-formation')
  const menuOpen = useNavMenu()
</script>

<template>
  <UApp>
    <div
      class="flex min-h-screen bg-muted text-default transition-colors duration-300"
    >
      <AppSidebar v-if="showMenu" />

      <div class="flex min-w-0 flex-1 flex-col">
        <header
          v-if="showTopBar"
          class="sticky top-0 z-40 flex h-14 items-center gap-2 border-b border-default bg-default/75 px-3 backdrop-blur-md lg:hidden"
        >
          <UButton
            icon="i-heroicons-bars-3"
            color="neutral"
            variant="ghost"
            aria-label="Open menu"
            @click="menuOpen = true"
          />
          <NuxtLink to="/" class="flex items-center gap-2 text-lg font-bold">
            <UIcon name="i-heroicons-cube-transparent" class="size-7 text-utd" />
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
