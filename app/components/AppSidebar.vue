<script setup lang="ts">
  import type { NavigationMenuItem } from '@nuxt/ui'
  import { authClient } from '../utils/auth-client'

  // The ESA menu down the left of every signed-in page. « folds it to icons only
  // (remembered in a cookie). Below lg it's hidden and ≡ (see useNavMenu) slides
  // it out instead.

  const { data: session } = await authClient.useSession(useFetch)
  const menuOpen = useNavMenu()
  const colorMode = useColorMode()
  const isDark = computed(() => colorMode.value === 'dark')

  const items = computed<NavigationMenuItem[]>(() => [
    // Database is Shivani's redesign (re-themed to match). The old table view stays
    // reachable until the new one covers everything it does.
    { label: 'Database', icon: 'i-heroicons-circle-stack', to: '/database-redesign' },
    { label: 'Old database', icon: 'i-heroicons-table-cells', to: '/database' },
    { label: 'Team Formation', icon: 'i-heroicons-user-group', to: '/team-formation' },
    { label: 'Automation', icon: 'i-heroicons-bolt', to: '/automation' },
    ...(session.value?.user.role === 'ADMIN'
      ? [{ label: 'User Management', icon: 'i-heroicons-shield-check', to: '/users' }]
      : []),
  ])

  function toggleTheme() {
    colorMode.preference = isDark.value ? 'light' : 'dark'
  }

  async function logout() {
    await authClient.signOut()
    await navigateTo('/auth', { external: true })
  }
</script>

<template>
  <UDashboardSidebar
    id="esa"
    v-model:open="menuOpen"
    collapsible
    :toggle="false"
    class="bg-default sticky top-0 h-svh"
    :ui="{ footer: 'flex-col items-stretch gap-1 border-t border-default' }"
  >
    <template #header="{ collapsed, collapse }">
      <NuxtLink
        v-if="!collapsed"
        to="/"
        class="flex min-w-0 flex-1 items-center gap-2 text-lg font-bold"
      >
        <UIcon name="i-heroicons-cube-transparent" class="text-primary-500 size-7 shrink-0" />
        <span>ESA</span>
      </NuxtLink>
      <UButton
        v-if="collapse"
        :icon="collapsed ? 'i-heroicons-bars-3' : 'i-heroicons-chevron-double-left'"
        color="neutral"
        variant="ghost"
        :class="collapsed ? 'mx-auto' : ''"
        :aria-label="collapsed ? 'Open menu' : 'Collapse menu'"
        :title="collapsed ? 'Open menu' : 'Collapse menu'"
        @click="collapse(!collapsed)"
      />
    </template>

    <template #default="{ collapsed }">
      <UNavigationMenu :items="items" orientation="vertical" :collapsed="collapsed" tooltip />
    </template>

    <template #footer="{ collapsed }">
      <!-- The server can't know the theme, so this button waits for the browser. -->
      <ClientOnly>
        <UButton
          :icon="isDark ? 'i-heroicons-moon-20-solid' : 'i-heroicons-sun-20-solid'"
          :label="collapsed ? undefined : isDark ? 'Dark mode' : 'Light mode'"
          :title="isDark ? 'Dark mode' : 'Light mode'"
          color="neutral"
          variant="ghost"
          :square="collapsed"
          :class="collapsed ? 'mx-auto' : ''"
          @click="toggleTheme"
        />
        <template #fallback><div class="h-8" /></template>
      </ClientOnly>
      <UButton
        icon="i-heroicons-arrow-right-on-rectangle"
        :label="collapsed ? undefined : 'Logout'"
        title="Logout"
        color="neutral"
        variant="ghost"
        :square="collapsed"
        :class="collapsed ? 'mx-auto' : ''"
        @click="logout"
      />
    </template>
  </UDashboardSidebar>
</template>
