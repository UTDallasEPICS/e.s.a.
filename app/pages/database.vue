<script setup lang="ts">
  import { computed, ref, watch, onMounted, nextTick } from 'vue'
  import Dashboard from '~/components/database-redesign/Dashboard.vue'
  import StudentsPage from '~/components/database-redesign/StudentsPage.vue'
  import ProjectsPage from '~/components/database-redesign/ProjectsPage.vue'
  import InsightsPage from '~/components/database-redesign/InsightsPage.vue'
  import RecordsPage from '~/components/database-redesign/RecordsPage.vue'
  import SettingsPage from '~/components/database-redesign/SettingsPage.vue'
  import PartnersPage from '~/components/database-redesign/PartnersPage.vue'
  import IntakePage from '~/components/database-redesign/IntakePage.vue'
  import {
    latestSemesterId,
    loadDatabase,
    semesters,
    students,
    projects,
    partners,
  } from '~/components/data'
  import { applyHidden, loadRecovery, recoveryError } from '~/components/contentStore'
  import { errorMessage } from '~/utils/errors'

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
    | 'intake'
    | 'records'
    | 'settings'
  const route = useRoute()
  const router = useRouter()
  const PAGES: Page[] = [
    'dashboard',
    'students',
    'projects',
    'partners',
    'insights',
    'intake',
    'records',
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

  // The redesign's own palettes (Settings → Customize Appearance can change them).
  const defaultPalettes: ThemePalettes = {
    light: {
      background: '#f2f0eb',
      card: '#ffffff',
      foreground: '#2b3a27',
      primary: '#1a3a1a',
      secondary: '#e8ede4',
      mutedForeground: '#5a6b52',
      accent: '#a84a10',
      border: '#cdd8c5',
      navigationBackground: '#122612',
      navigationText: '#ffffff',
      navigationActive: '#c45c1a',
      chartText: '#1a3a1a',
      chartGrid: '#d5dfd0',
      classChart: '#0f766e',
      majorChart: '#c45c1a',
      genderChart: '#2d6a2d',
      genderChartSecondary: '#e47a35',
      raceChart: '#6366f1',
    },
    dark: {
      background: '#0f1710',
      card: '#18251a',
      foreground: '#dce6d7',
      primary: '#edf4e9',
      secondary: '#223225',
      mutedForeground: '#a9bca4',
      accent: '#e47a35',
      border: '#344a36',
      navigationBackground: '#09150b',
      navigationText: '#edf4e9',
      navigationActive: '#e47a35',
      chartText: '#f1f7ee',
      chartGrid: '#49624c',
      classChart: '#5eead4',
      majorChart: '#fb923c',
      genderChart: '#86efac',
      genderChartSecondary: '#fdba74',
      raceChart: '#a5b4fc',
    },
  }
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
      if (import.meta.client) saveLocally('epics-pinned-items', items)
    },
    { deep: true }
  )

  watch(
    graphDisplay,
    (value) => {
      if (import.meta.client) saveLocally('epics-graph-display', value)
    },
    { deep: true }
  )

  // Every palette colour becomes a CSS variable on the page (see figma-redesign.css).
  const paletteStyle = computed(() => {
    const palette = colorPalettes.value[theme.value]
    return {
      '--background': palette.background,
      '--card': palette.card,
      '--foreground': palette.foreground,
      '--primary': palette.primary,
      '--secondary': palette.secondary,
      '--muted-foreground': palette.mutedForeground,
      '--accent': palette.accent,
      '--border': palette.border,
      '--navigation-background': palette.navigationBackground,
      '--navigation-text': palette.navigationText,
      '--navigation-active': palette.navigationActive,
      '--chart-text': palette.chartText,
      '--chart-grid': palette.chartGrid,
      '--class-chart': palette.classChart,
      '--major-chart': palette.majorChart,
      '--gender-chart': palette.genderChart,
      '--gender-chart-secondary': palette.genderChartSecondary,
      '--race-chart': palette.raceChart,
    }
  })
  watch(
    colorPalettes,
    (palettes) => {
      if (import.meta.client) saveLocally('epics-color-palettes', palettes)
    },
    { deep: true }
  )

  // Remembering settings is a convenience: a private window or blocked storage just skips it.
  function saveLocally(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {}
  }

  // Fonts and sizes chosen under Settings → Typography.
  type Typography = Partial<{
    title: string
    heading: string
    body: string
    titleSize: number
    headingSize: number
    bodySize: number
  }>
  const typography = ref<Typography>({})
  const typographyKey = 'esa-app-typography'
  watch(
    typography,
    (value) => {
      if (import.meta.client) localStorage.setItem(typographyKey, JSON.stringify(value))
    },
    { deep: true }
  )
  const fontValue = (font?: string) => (font ? JSON.stringify(font) : undefined)
  const typographyStyle = computed(() => ({
    '--esa-title-font': fontValue(typography.value.title),
    '--esa-heading-font': fontValue(typography.value.heading),
    '--esa-body-font': fontValue(typography.value.body),
    '--esa-title-size': typography.value.titleSize ? typography.value.titleSize + 'px' : undefined,
    '--esa-heading-size': typography.value.headingSize
      ? typography.value.headingSize + 'px'
      : undefined,
    '--esa-body-size': typography.value.bodySize ? typography.value.bodySize + 'px' : undefined,
  }))

  // The semester every tab opens on; the newest one with students once records load.
  const selectedSemester = useState<string>('epics-selected-semester', () => latestSemesterId.value)
  let semesterChosen = false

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

  const recordsPage = ref<InstanceType<typeof RecordsPage> | null>(null)
  const recordsTab = ref('projects')

  // The read-only tabs show a copy of the database, loaded in the browser when the page
  // opens and again after the All records tab, where anything may have changed.
  const loaded = ref(false)
  const loadError = ref('')
  const latestSemesterRecordId = computed(
    () => semesters.find((semester) => semester.id === latestSemesterId.value)?.recordId
  )
  async function load() {
    loadError.value = ''
    try {
      await Promise.all([
        loadDatabase(),
        // Recovery failing to load shouldn't block the tabs; the page shows why instead.
        loadRecovery().catch(() => {
          recoveryError.value =
            "The Recovery list couldn't be loaded, so removed records may show. Reload the page."
        }),
      ])
      applyHidden()
      // The first load picks the newest semester; later loads keep what was chosen.
      if (
        !semesterChosen ||
        (selectedSemester.value !== 'all' &&
          !semesters.some((semester) => semester.id === selectedSemester.value))
      )
        selectedSemester.value = latestSemesterId.value
      semesterChosen = true
      loaded.value = true
    } catch (e) {
      loaded.value = false
      loadError.value = errorMessage(e)
    }
  }

  async function goToPage(nextPage: string) {
    if (!(await leaveRecords(nextPage))) return
    if (nextPage === 'projects') {
      selectedProjectId.value = null
      selectedProjectSemester.value = null
    }
    if (nextPage === 'students') selectedStudentId.value = null
    if (nextPage === 'insights') selectedInsightId.value = null
    page.value = nextPage as Page
  }

  async function leaveRecords(nextPage: string) {
    if (page.value !== 'records' || nextPage === 'records') return true
    const ok = await recordsPage.value?.confirmDiscard(
      'Leaving All records will discard everything you have staged here.'
    )
    if (ok === false) return false
    loaded.value = false
    load()
    return true
  }

  function openProject(projectId: string, semesterId?: string) {
    selectedProjectId.value = projectId
    selectedProjectSemester.value = semesterId ?? null
    page.value = 'projects'
  }

  function openStudent(studentId: string, semesterId?: string) {
    const student = students.find((record) => record.id === studentId)
    if (semesterId) selectedSemester.value = semesterId
    else if (student && !student.semesters.includes(selectedSemester.value))
      selectedSemester.value = 'all'
    selectedStudentId.value = studentId
    page.value = 'students'
  }

  const selectedPartnerId = ref<string | null>(null)
  // Links from AI answers: /database?student=…, ?project=…&semester=…, ?partner=….
  function openFromQuery() {
    const query = route.query
    const one = (value: unknown) => (typeof value === 'string' ? value : undefined)
    const semesterId = one(query.semester)
    if (semesterId && semesters.some((s) => s.id === semesterId)) selectedSemester.value = semesterId
    const studentId = one(query.student)
    const projectId = one(query.project)
    const partnerId = one(query.partner)
    if (studentId && students.some((s) => s.id === studentId)) openStudent(studentId, semesterId)
    else if (projectId && projects.some((p) => p.id === projectId)) openProject(projectId, semesterId)
    else if (partnerId && partners.some((p) => p.id === partnerId)) {
      selectedPartnerId.value = partnerId
      page.value = 'partners'
    }
  }

  function openInsight(insightId: string) {
    selectedInsightId.value = insightId
    page.value = 'insights'
  }

  const NAV: { value: Page; label: string; icon: string }[] = [
    { value: 'dashboard', label: 'Dashboard', icon: 'i-heroicons-squares-2x2' },
    { value: 'students', label: 'Students', icon: 'i-heroicons-academic-cap' },
    { value: 'projects', label: 'Projects', icon: 'i-heroicons-folder' },
    { value: 'partners', label: 'Partners', icon: 'i-heroicons-building-office-2' },
    { value: 'insights', label: 'Insights', icon: 'i-heroicons-chart-bar' },
    { value: 'records', label: 'All records', icon: 'i-heroicons-table-cells' },
    { value: 'settings', label: 'Settings', icon: 'i-heroicons-cog-6-tooth' },
  ]
  // Clicking the tab you're already on still resets it (back to the list).
  const tab = computed({
    get: () => page.value,
    set: (value) => goToPage(value as string),
  })
  onMounted(() => {
    load().then(() => loaded.value && openFromQuery())
    try {
      const saved = JSON.parse(
        localStorage.getItem('epics-color-palettes') ?? '{}'
      ) as Partial<ThemePalettes>
      colorPalettes.value = {
        light: { ...defaultPalettes.light, ...saved.light },
        dark: { ...defaultPalettes.dark, ...saved.dark },
      }
    } catch {
      colorPalettes.value = {
        light: { ...defaultPalettes.light },
        dark: { ...defaultPalettes.dark },
      }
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
      ).filter(
        (item) =>
          item.type === 'project' ||
          item.type === 'insight' ||
          (item.type === 'ai' && item.snapshot?.result)
      )
    } catch {
      pinnedItems.value = []
    }

    try {
      const saved = JSON.parse(localStorage.getItem(typographyKey) ?? '{}')
      for (const role of ['title', 'heading', 'body'] as const) {
        if (typeof saved?.[role] === 'string' && saved[role].length < 80)
          typography.value[role] = saved[role]
      }
      for (const [key, min, max] of [
        ['titleSize', 18, 42],
        ['headingSize', 12, 30],
        ['bodySize', 11, 22],
      ] as const) {
        const size = saved?.[key]
        if (Number.isInteger(size) && size >= min && size <= max) typography.value[key] = size
      }
    } catch {
      typography.value = {}
    }
  })
</script>

<template>
  <div
    class="db-redesign esa-redesign min-h-screen"
    :class="{
      'custom-title-size': typography.titleSize,
      'custom-heading-size': typography.headingSize,
      'custom-body-size': typography.bodySize,
    }"
    :style="[paletteStyle, typographyStyle]"
  >
    <header
      class="border-default bg-default/90 sticky top-0 z-30 flex flex-wrap items-center gap-x-6 gap-y-2 border-b px-4 py-2 backdrop-blur sm:px-6"
    >
      <h1 class="text-highlighted text-base font-semibold">Database</h1>
      <div class="max-w-full overflow-x-auto">
        <UTabs v-model="tab" :items="NAV" :content="false" variant="link" size="sm" />
      </div>
    </header>

    <main class="main-content">
      <UAlert
        v-if="recoveryError"
        class="mx-4 mt-4 sm:mx-6"
        color="warning"
        variant="subtle"
        title="Recovery"
        :description="recoveryError"
        :actions="[{ label: 'Reload', onClick: () => reloadNuxtApp() }]"
      />
      <Dashboard
        v-if="loaded && page !== 'dashboard' && page !== 'records'"
        :assistant-only="true"
        :pinned-items="pinnedItems"
        :chart-text="colorPalettes[theme].chartText"
        :chart-grid="colorPalettes[theme].chartGrid"
        @navigate="goToPage"
        @open-project="openProject"
        @open-student="openStudent"
        @open-insight="openInsight"
        @toggle-pin="togglePin"
      />
      <RecordsPage
        v-if="page === 'records' && (loaded || loadError)"
        ref="recordsPage"
        :initial-tab="recordsTab"
        :initial-semester-id="latestSemesterRecordId"
      />
      <div v-else-if="loadError" class="p-8">
        <UAlert
          color="error"
          variant="subtle"
          title="Couldn't load the database"
          :description="loadError"
          :actions="[{ label: 'Try again', onClick: () => load() }]"
        />
      </div>
      <div v-else-if="!loaded" class="text-muted flex items-center gap-2 p-8 text-sm">
        <UIcon name="i-heroicons-arrow-path" class="size-4 animate-spin" /> Loading records
      </div>
      <Dashboard
        v-else-if="page === 'dashboard'"
        :pinned-items="pinnedItems"
        :chart-text="colorPalettes[theme].chartText"
        :chart-grid="colorPalettes[theme].chartGrid"
        @navigate="goToPage"
        @open-project="openProject"
        @open-student="openStudent"
        @open-insight="openInsight"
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
        @reset-graphs="resetGraphDisplay"
        @open-student="openStudent"
        @toggle-pin="togglePin"
      />
      <PartnersPage v-else-if="page === 'partners'" :initial-partner-id="selectedPartnerId" />
      <IntakePage v-else-if="page === 'intake'" />
      <SettingsPage
        v-else-if="page === 'settings'"
        :theme="theme"
        :typography="typography"
        :palette="colorPalettes[theme]"
        :graph-display="graphDisplay"
        @update-typography="typography = $event"
        @set-theme="theme = $event"
        @update-color="updateColor"
        @update-graph-setting="updateGraphSetting"
        @reset-graphs="resetGraphDisplay"
        @reset="resetCurrentPalette"
      />
    </main>
  </div>
</template>
