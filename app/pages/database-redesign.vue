<script setup lang="ts">
  import { computed, ref, watch, onMounted } from 'vue'
  import Dashboard from '~/components/database-redesign/Dashboard.vue'
  import StudentsPage from '~/components/database-redesign/StudentsPage.vue'
  import ProjectsPage from '~/components/database-redesign/ProjectsPage.vue'
  import InsightsPage from '~/components/database-redesign/InsightsPage.vue'
  import ChatPage from '~/components/database-redesign/ChatPage.vue'
  import SettingsPage from '~/components/database-redesign/SettingsPage.vue'
  import PartnersPage from '~/components/database-redesign/PartnersPage.vue'
  import IntakePage from '~/components/database-redesign/IntakePage.vue'

  import type {
    ColorPalette,
    GraphDisplaySettings,
    PinnedItem,
    ThemePalettes,
  } from '~/components/types'

  import '~/components/database-redesign/figma-redesign.css'

  type Page =
    | 'dashboard'
    | 'students'
    | 'projects'
    | 'partners'
    | 'insights'
    | 'chat'
    | 'intake'
    | 'settings'
  const route = useRoute()
  const router = useRouter()
  const PAGES: Page[] = [
    'dashboard',
    'students',
    'projects',
    'partners',
    'insights',
    'chat',
    'intake',
    'settings',
  ]
  const page = ref<Page>(
    PAGES.includes(route.query.section as Page) ? (route.query.section as Page) : 'dashboard'
  )
  watch(page, (section) => {
    router.replace({
      query: { ...route.query, section: section === 'dashboard' ? undefined : section },
    })
  })
  // Light/dark follows the app's colour mode (the sidebar's Dark mode button).
  const colorMode = useColorMode()
  const theme = computed<'light' | 'dark'>({
    get: () => (colorMode.value === 'dark' ? 'dark' : 'light'),
    set: (value) => {
      colorMode.preference = value
    },
  })

  const defaultPalettes: ThemePalettes = {
    light: {
      background: '#f2f0eb',
      card: '#ffffff',
      foreground: '#1a1200',
      primary: '#1a3a1a',
      secondary: '#e8ede4',
      mutedForeground: '#5a6b52',
      accent: '#c45c1a',
      border: '#cdd8c5',
      navigationBackground: '#122612',
      navigationText: '#ffffff',
      navigationActive: '#c45c1a',
      chartText: '#6b7280',
      chartGrid: '#e5e7eb',
      classChart: '#0f766e',
      majorChart: '#16a34a',
      genderChart: '#2563eb',
      genderChartSecondary: '#db2777',
      raceChart: '#6366f1',
    },
    dark: {
      background: '#0f1710',
      card: '#18251a',
      foreground: '#edf4e9',
      primary: '#9fc49b',
      secondary: '#223225',
      mutedForeground: '#a9bca4',
      accent: '#e47a35',
      border: '#344a36',
      navigationBackground: '#09150b',
      navigationText: '#edf4e9',
      navigationActive: '#e47a35',
      chartText: '#9ca3af',
      chartGrid: '#374151',
      classChart: '#5eead4',
      majorChart: '#4ade80',
      genderChart: '#93c5fd',
      genderChartSecondary: '#f9a8d4',
      raceChart: '#a5b4fc',
    },
  }
  let savedPalettes: Partial<ThemePalettes> = {}
  const colorPalettes = ref<ThemePalettes>({
    light: { ...defaultPalettes.light },
    dark: { ...defaultPalettes.dark },
  })
  const defaultGraphDisplay: GraphDisplaySettings = {
    fontFamily: 'Inter',
    fontSize: 13,
    valueFontSize: 13,
    barThickness: 8,
    classChartHeight: 260,
    genderChartHeight: 270,
  }
  let savedGraphDisplay: Partial<GraphDisplaySettings> = {}
  const graphDisplay = ref<GraphDisplaySettings>({ ...defaultGraphDisplay, ...savedGraphDisplay })
  const selectedProjectId = ref<string | null>(null)
  const selectedProjectSemester = ref<string | null>(null)
  const selectedStudentId = ref<string | null>(null)
  const selectedInsightId = ref<string | null>(null)
  const pinnedItems = ref<PinnedItem[]>([])

  watch(
    pinnedItems,
    (items) => {
      if (import.meta.client) {
        localStorage.setItem('epics-pinned-items', JSON.stringify(items))
      }
    },
    { deep: true }
  )

  watch(
    graphDisplay,
    (value) => {
      if (import.meta.client) {
        localStorage.setItem('epics-graph-display', JSON.stringify(value))
      }
    },
    { deep: true }
  )

  watch(
    [theme, colorPalettes],
    ([activeTheme, palettes]) => {
      if (!import.meta.client) return

      const palette = palettes[activeTheme]
      const root = document.documentElement.style
      root.setProperty('--chart-text', palette.chartText)
      root.setProperty('--chart-grid', palette.chartGrid)
      root.setProperty('--class-chart', palette.classChart)
      root.setProperty('--major-chart', palette.majorChart)
      root.setProperty('--gender-chart', palette.genderChart)
      root.setProperty('--gender-chart-secondary', palette.genderChartSecondary)
      root.setProperty('--race-chart', palette.raceChart)
      localStorage.setItem('epics-color-palettes', JSON.stringify(palettes))
    },
    { deep: true }
  )

  function updateColor(key: keyof ColorPalette, value: string) {
    colorPalettes.value[theme.value][key] = value
  }

  function resetCurrentPalette() {
    colorPalettes.value[theme.value] = { ...defaultPalettes[theme.value] }
  }

  function updateGraphSetting<K extends keyof GraphDisplaySettings>(
    key: K,
    value: GraphDisplaySettings[K]
  ) {
    graphDisplay.value[key] = value
  }

  function resetGraphDisplay() {
    graphDisplay.value = { ...defaultGraphDisplay }
  }

  function togglePin(item: PinnedItem) {
    const index = pinnedItems.value.findIndex((pin) => pin.key === item.key)
    if (index >= 0) pinnedItems.value.splice(index, 1)
    else pinnedItems.value.push(item)
  }

  function goToPage(nextPage: string) {
    page.value = nextPage as Page
    if (nextPage === 'projects') {
      selectedProjectId.value = null
      selectedProjectSemester.value = null
    }
    if (nextPage === 'students') selectedStudentId.value = null
    if (nextPage === 'insights') selectedInsightId.value = null
  }

  function openProject(projectId: string, semesterId?: string) {
    selectedProjectId.value = projectId
    selectedProjectSemester.value = semesterId ?? null
    page.value = 'projects'
  }

  function openStudent(studentId: string) {
    selectedStudentId.value = studentId
    page.value = 'students'
  }

  function openInsight(insightId: string) {
    selectedInsightId.value = insightId
    page.value = 'insights'
  }

  const NAV: { value: Page; label: string; icon: string }[] = [
    { value: 'dashboard', label: 'Dashboard', icon: 'i-heroicons-squares-2x2' },
    { value: 'students', label: 'Students', icon: 'i-heroicons-academic-cap' },
    { value: 'projects', label: 'Projects', icon: 'i-heroicons-folder' },
    { value: 'insights', label: 'Insights', icon: 'i-heroicons-chart-bar' },
    { value: 'settings', label: 'Settings', icon: 'i-heroicons-cog-6-tooth' },
  ]
  // Clicking the tab you're already on still resets it (back to the list).
  const tab = computed({
    get: () => page.value,
    set: (value) => goToPage(value as string),
  })
  onMounted(() => {
    colorPalettes.value = {
      light: { ...defaultPalettes.light },
      dark: { ...defaultPalettes.dark },
    }

    try {
      const savedGraphs = JSON.parse(
        localStorage.getItem('epics-graph-display') ?? '{}'
      ) as Partial<GraphDisplaySettings>

      graphDisplay.value = { ...defaultGraphDisplay, ...savedGraphs }
    } catch {
      graphDisplay.value = { ...defaultGraphDisplay }
    }

    try {
      pinnedItems.value = (
        JSON.parse(localStorage.getItem('epics-pinned-items') ?? '[]') as PinnedItem[]
      ).filter((item) => item.type === 'project' || item.type === 'insight')
    } catch {
      pinnedItems.value = []
    }
  })
</script>

<template>
  <div class="db-redesign min-h-screen">
    <header
      class="border-default bg-default/90 sticky top-0 z-30 flex flex-wrap items-center gap-x-6 gap-y-2 border-b px-4 py-2 backdrop-blur sm:px-6"
    >
      <h1 class="text-highlighted text-base font-semibold">Database</h1>
      <UTabs v-model="tab" :items="NAV" :content="false" variant="link" size="sm" />
    </header>

    <main class="main-content">
      <Dashboard
        v-if="page === 'dashboard'"
        @navigate="goToPage"
        @open-project="openProject"
        @open-student="openStudent"
        @open-insight="openInsight"
        :pinned-items="pinnedItems"
        @toggle-pin="togglePin"
      />
      <StudentsPage
        v-else-if="page === 'students'"
        :initial-student-id="selectedStudentId"
        @open-project="openProject"
      />
      <ProjectsPage
        v-else-if="page === 'projects'"
        :initial-project-id="selectedProjectId"
        :initial-semester-id="selectedProjectSemester"
        :pinned-items="pinnedItems"
        @open-student="openStudent"
        @toggle-pin="togglePin"
      />
      <InsightsPage
        v-else-if="page === 'insights'"
        :pinned-items="pinnedItems"
        :initial-insight-id="selectedInsightId"
        :theme="theme"
        :palette="colorPalettes[theme]"
        :graph-display="graphDisplay"
        @update-color="updateColor"
        @update-graph-setting="updateGraphSetting"
        @toggle-pin="togglePin"
      />
      <ChatPage v-else-if="page === 'chat'" />
      <PartnersPage v-else-if="page === 'partners'" />
      <IntakePage v-else-if="page === 'intake'" />
      <SettingsPage
        v-else-if="page === 'settings'"
        :theme="theme"
        :palette="colorPalettes[theme]"
        :graph-display="graphDisplay"
        @set-theme="theme = $event"
        @update-color="updateColor"
        @update-graph-setting="updateGraphSetting"
        @reset-graphs="resetGraphDisplay"
        @reset="resetCurrentPalette"
      />
    </main>
  </div>
</template>
