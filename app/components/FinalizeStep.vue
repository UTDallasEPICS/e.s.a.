<script setup lang="ts">
  import { downloadCsv } from '~/utils/csvExport'

  // Step 4. The sign-off for one meeting day. It doesn't repeat Manage Teams (the cards and the
  // Workbench already show every team); it answers one question: what still needs a decision
  // before these teams go out? Each check names the students or teams it is about, and "Show"
  // opens that team on the Workbench. Data comes from GET /api/team-formation/finalize-summary.
  // Make final / Not final go through the page's version logic (the events below), so nothing
  // here can disagree with Manage Teams.

  type MeetingDay = 'WEDNESDAY' | 'THURSDAY'
  type CheckStatus = 'pass' | 'warn' | 'fail' | 'info'
  interface CheckItem {
    label: string
    note: string
    /** The student's team, then (for someone off their picks) the team they wanted. */
    teamIds?: string[]
  }
  interface Check {
    id: string
    label: string
    status: CheckStatus
    detail: string
    items: CheckItem[]
  }

  interface Summary {
    day: MeetingDay
    totals: {
      students: number
      placed: number
      unplaced: number
      teams: number
      avgTeamSize: number
      with3200: number
      mentored: number
    }
    distribution: {
      first: number
      second: number
      third: number
      fourthOrLower: number
      noBid: number
      bidders: number
      firstPct: number
      topTwoPct: number
      topThreePct: number
    }
    checks: Check[]
    teams: {
      teamId: string
      projectName: string
      partnerName: string
      size: number
      count3200: number
      mentors: string[]
      firstPicks: number
      gotTop3: number
      locked: boolean
      warnings: string[]
    }[]
  }

  const props = defineProps<{
    semesterId?: string | null
    semesterName: string
    minTeamSize: number
    maxTeamSize: number
    min3200: number
    boardVersion: number
    boardIsSaved: boolean
    boardIsFinal: boolean
    busy?: boolean
    versionError?: string | null
  }>()
  const day = defineModel<MeetingDay>('day', { default: 'WEDNESDAY' })
  const emit = defineEmits<{
    'make-final': []
    'undo-final': []
    'export-teams': []
    'go-manage': []
    'open-teams': [teamIds: string[]]
  }>()

  const toast = useToast()
  const dayLabel = computed(() => (day.value === 'WEDNESDAY' ? 'Wednesday' : 'Thursday'))

  const { data, status, error, refresh } = useFetch<Summary>('/api/team-formation/finalize-summary', {
    query: computed(() => ({
      semesterId: props.semesterId,
      day: day.value,
      minTeamSize: props.minTeamSize,
      maxTeamSize: props.maxTeamSize,
      min3200: props.min3200,
    })),
    server: false,
    default: () => null as unknown as Summary,
  })
  // The board changes when a version is made final or undone, so read it again.
  watch(() => [props.boardIsFinal, props.boardVersion], () => refresh())

  const loading = computed(() => status.value === 'pending' && !data.value)

  // ── Checks, grouped by what they ask of staff ────────────────────────────────
  const checks = computed(() => data.value?.checks ?? [])
  const blockers = computed(() => checks.value.filter((c) => c.status === 'fail'))
  const toReview = computed(() => checks.value.filter((c) => c.status === 'warn'))
  const passed = computed(() => checks.value.filter((c) => c.status === 'pass'))
  const later = computed(() => checks.value.filter((c) => c.status === 'info'))

  // Each check shows its first few items; the rest open on request.
  const SHOWN = 5
  const expanded = ref<Record<string, boolean>>({})
  watch(day, () => (expanded.value = {}))
  const visibleItems = (c: Check) => (expanded.value[c.id] ? c.items : c.items.slice(0, SHOWN))
  const teamIdsOf = (c: Check) => [...new Set(c.items.flatMap((i) => i.teamIds ?? []))]

  // Things staff ticked off as reviewed on this screen. Not saved: it's a working list for
  // the sign-off, and it starts fresh for the other day or after a reload.
  const reviewed = ref<Record<string, boolean>>({})
  watch(day, () => (reviewed.value = {}))
  const openReviews = computed(() => toReview.value.filter((c) => !reviewed.value[c.id]).length)

  const banner = computed(() => {
    const d = data.value
    if (props.boardIsFinal && !blockers.value.length)
      return {
        tone: 'green',
        icon: 'i-heroicons-check-badge',
        title: `${dayLabel.value} is final: Version ${props.boardVersion}`,
        text: 'The teams are locked. Export them below, or use Not final to make changes.',
      }
    if (blockers.value.length)
      return {
        tone: 'red',
        icon: 'i-heroicons-exclamation-triangle',
        title: `${blockers.value.length} ${blockers.value.length === 1 ? 'thing' : 'things'} to fix before this can be final`,
        text: 'Use Show to open the team on the Workbench, fix it there, then come back.',
      }
    return {
      tone: 'amber',
      icon: 'i-heroicons-flag',
      title: openReviews.value
        ? `Ready once you've looked at ${openReviews.value} ${openReviews.value === 1 ? 'item' : 'items'}`
        : 'Ready to make final',
      text: d
        ? openReviews.value
          ? 'No blockers. Tick each item below once you have checked it, then make it final.'
          : 'No blockers and nothing left to review.'
        : '',
    }
  })

  const toneClasses: Record<string, string> = {
    green: 'border-green-500/40 bg-green-500/10 text-success',
    amber: 'border-amber-500/40 bg-amber-500/10 text-warning',
    red: 'border-red-500/40 bg-red-500/10 text-error',
  }
  const statusIcon: Record<CheckStatus, { name: string; cls: string }> = {
    pass: { name: 'i-heroicons-check-circle', cls: 'text-success' },
    warn: { name: 'i-heroicons-exclamation-circle', cls: 'text-warning' },
    fail: { name: 'i-heroicons-x-circle', cls: 'text-error' },
    info: { name: 'i-heroicons-information-circle', cls: 'text-dimmed' },
  }

  // ── Pick distribution bar ────────────────────────────────────────────────────
  const segments = computed(() => {
    const d = data.value?.distribution
    if (!d) return []
    const total = d.first + d.second + d.third + d.fourthOrLower + d.noBid
    const seg = (label: string, n: number, cls: string) => ({
      label,
      n,
      cls,
      width: total ? (n / total) * 100 : 0,
    })
    return [
      seg('1st pick', d.first, 'bg-green-500'),
      seg('2nd pick', d.second, 'bg-sky-500'),
      seg('3rd pick', d.third, 'bg-amber-400'),
      seg('4th or lower', d.fourthOrLower, 'bg-red-400'),
      seg('No bid', d.noBid, 'bg-gray-400'),
    ]
  })

  // ── Exports ──────────────────────────────────────────────────────────────────
  function summaryText() {
    const d = data.value
    if (!d) return ''
    const lines = [
      `${props.semesterName} · ${dayLabel.value} teams · Version ${props.boardVersion}${props.boardIsFinal ? ' (final)' : ' (draft)'}`,
      '',
      `${d.totals.placed} of ${d.totals.students} students placed on ${d.totals.teams} teams.`,
      `${d.distribution.topThreePct}% of students with a bid got one of their top three picks (${d.distribution.firstPct}% got their first).`,
      `${d.totals.with3200} of ${d.totals.teams} teams have a 3200 student; ${d.totals.mentored} have a mentor.`,
      '',
      'Checks:',
    ]
    for (const c of checks.value) {
      const mark = c.status === 'pass' ? '[x]' : c.status === 'fail' ? '[ ]' : '[~]'
      lines.push(`${mark} ${c.label}: ${c.detail}`)
      for (const i of c.items) lines.push(`    - ${i.label}: ${i.note}`)
    }
    return lines.join('\n')
  }

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(summaryText())
      toast.add({ title: 'Summary copied', description: 'Paste it into an email or message.', color: 'success' })
    } catch {
      toast.add({ title: "Couldn't copy", description: 'Your browser blocked clipboard access.', color: 'error' })
    }
  }

  function downloadSummaryCsv() {
    const d = data.value
    if (!d) return
    const rows: string[][] = [
      ['Project', 'Partner', 'Students', '3200 students', 'Got top-3 pick', 'Got 1st pick', 'Mentors', 'Locked', 'Warnings'],
      ...d.teams
        .filter((t) => t.size > 0)
        .map((t) => [
          t.projectName,
          t.partnerName,
          String(t.size),
          String(t.count3200),
          String(t.gotTop3),
          String(t.firstPicks),
          t.mentors.join('; '),
          t.locked ? 'Yes' : 'No',
          t.warnings.join('; '),
        ]),
    ]
    downloadCsv(`${dayLabel.value} Team Summary - ${props.semesterName}${props.boardIsFinal ? '' : ' (draft)'}.csv`, rows)
  }

  function printPage() {
    window.print()
  }
</script>

<template>
  <section class="space-y-5">
    <!-- Title + day switch -->
    <div class="flex flex-wrap items-center gap-3">
      <h2 class="flex items-center gap-1.5 text-lg font-semibold">
        4. Finalize
        <InfoTip
          text="The sign-off before teams go out: what must be fixed, what is worth a second look, and what already checks out. Nothing here changes a team except Make final."
        />
      </h2>
      <span class="text-sm text-gray-500">{{ semesterName }}</span>
      <div class="ms-auto flex items-center gap-1 rounded-lg bg-gray-100 p-1 print:hidden dark:bg-gray-800/60">
        <UButton
          v-for="opt in [
            { label: 'Wednesday', value: 'WEDNESDAY' },
            { label: 'Thursday', value: 'THURSDAY' },
          ]"
          :key="opt.value"
          :label="opt.label"
          size="sm"
          :color="day === opt.value ? 'primary' : 'neutral'"
          :variant="day === opt.value ? 'solid' : 'ghost'"
          :aria-pressed="day === opt.value"
          @click="day = opt.value as MeetingDay"
        />
      </div>
    </div>

    <div v-if="loading" class="py-16 text-center text-sm text-gray-500">Reading the board…</div>
    <div v-else-if="error" class="rounded-lg border border-red-500/40 p-4 text-sm text-error">
      {{ error.data?.message ?? error.message ?? 'Could not load the summary.' }}
    </div>
    <div
      v-else-if="data && !data.totals.students"
      class="rounded-xl border border-dashed border-gray-300 p-10 text-center text-sm text-gray-500 dark:border-gray-700"
    >
      No students are enrolled on {{ dayLabel }} for this semester. Try the other day, or upload that day's bid file.
    </div>

    <template v-else-if="data">
      <!-- Where things stand -->
      <div :class="['flex flex-wrap items-center gap-4 rounded-xl border p-5', toneClasses[banner.tone]]">
        <UIcon :name="banner.icon" class="size-10 shrink-0" />
        <div class="min-w-0 flex-1">
          <p class="text-lg font-semibold leading-tight">{{ banner.title }}</p>
          <p class="text-sm opacity-90">{{ banner.text }}</p>
        </div>
      </div>

      <!-- Headline numbers -->
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div class="rounded-xl border border-gray-200 bg-default p-4 dark:border-gray-800">
          <p class="text-xs font-medium uppercase tracking-wide text-gray-500">Students placed</p>
          <p class="mt-1 text-3xl font-bold">
            {{ data.totals.placed }}<span class="text-lg font-normal text-dimmed"> / {{ data.totals.students }}</span>
          </p>
          <p class="text-xs text-gray-500">
            {{ data.totals.unplaced ? `${data.totals.unplaced} without a team` : 'everyone has a team' }}
          </p>
        </div>
        <div class="rounded-xl border border-gray-200 bg-default p-4 dark:border-gray-800">
          <p class="text-xs font-medium uppercase tracking-wide text-gray-500">Got a top-3 pick</p>
          <p class="mt-1 text-3xl font-bold">{{ data.distribution.topThreePct }}%</p>
          <p class="text-xs text-gray-500">of {{ data.distribution.bidders }} students who bid</p>
        </div>
        <div class="rounded-xl border border-gray-200 bg-default p-4 dark:border-gray-800">
          <p class="text-xs font-medium uppercase tracking-wide text-gray-500">Got their 1st pick</p>
          <p class="mt-1 text-3xl font-bold">{{ data.distribution.firstPct }}%</p>
          <p class="text-xs text-gray-500">{{ data.distribution.topTwoPct }}% got a top-2 pick</p>
        </div>
        <div class="rounded-xl border border-gray-200 bg-default p-4 dark:border-gray-800">
          <p class="text-xs font-medium uppercase tracking-wide text-gray-500">Teams</p>
          <p class="mt-1 text-3xl font-bold">{{ data.totals.teams }}</p>
          <p class="text-xs text-gray-500">
            {{ data.totals.avgTeamSize }} students each on average · {{ data.totals.with3200 }} with a 3200
          </p>
        </div>
      </div>

      <!-- How students did on their picks -->
      <div class="rounded-xl border border-gray-200 bg-default p-4 dark:border-gray-800">
        <h3 class="mb-3 text-sm font-semibold">How students did on their picks</h3>
        <div
          class="flex h-6 w-full overflow-hidden rounded-md bg-gray-100 dark:bg-gray-800"
          role="img"
          :aria-label="segments.map((seg) => `${seg.label}: ${seg.n}`).join(', ')"
        >
          <div
            v-for="seg in segments"
            :key="seg.label"
            :class="[seg.cls, 'h-full transition-all duration-500']"
            :style="{ width: `${seg.width}%` }"
            :title="`${seg.label}: ${seg.n}`"
          />
        </div>
        <ul class="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
          <li v-for="seg in segments" :key="seg.label" class="flex items-center gap-1.5">
            <span :class="['size-3 rounded-sm', seg.cls]" />
            <span>{{ seg.label }}</span>
            <span class="font-medium tabular-nums">{{ seg.n }}</span>
            <span class="text-xs tabular-nums text-gray-500">({{ Math.round(seg.width) }}%)</span>
          </li>
        </ul>
        <p class="mt-2 text-xs text-gray-500">
          "No bid" students didn't submit picks and were placed by the importer, so the percentages in the cards above
          leave them out.
        </p>
      </div>

      <!-- One card per check that needs something from staff -->
      <template v-for="group in [
        { key: 'fail', title: 'Fix before making it final', list: blockers },
        { key: 'warn', title: 'Worth a look', list: toReview },
      ]" :key="group.key">
        <div v-if="group.list.length" class="space-y-3">
          <h3 class="text-sm font-semibold">
            {{ group.title }}
            <span class="font-normal text-gray-500">· {{ group.list.length }}</span>
          </h3>
          <div
            v-for="c in group.list"
            :key="c.id"
            :class="[
              'rounded-xl border bg-default dark:border-gray-800',
              group.key === 'fail' ? 'border-red-500/40' : 'border-gray-200',
              reviewed[c.id] ? 'opacity-60' : '',
            ]"
            :data-check="c.id"
          >
            <div class="flex flex-wrap items-start gap-3 px-4 py-3">
              <UIcon :name="statusIcon[c.status].name" :class="['mt-0.5 size-5 shrink-0', statusIcon[c.status].cls]" />
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium">{{ c.label }}</p>
                <p class="text-xs text-gray-500">{{ c.detail }}</p>
              </div>
              <div class="flex flex-wrap items-center gap-2 print:hidden">
                <UButton
                  v-if="teamIdsOf(c).length"
                  :label="teamIdsOf(c).length === 1 ? 'Open team' : `Open ${Math.min(teamIdsOf(c).length, 4)} teams`"
                  icon="i-heroicons-squares-2x2"
                  size="xs"
                  color="neutral"
                  variant="soft"
                  @click="emit('open-teams', teamIdsOf(c).slice(0, 4))"
                />
                <UButton
                  v-else-if="c.id === 'placed'"
                  label="Go to Manage Teams"
                  icon="i-heroicons-squares-2x2"
                  size="xs"
                  color="neutral"
                  variant="soft"
                  @click="emit('go-manage')"
                />
                <UCheckbox
                  v-if="group.key === 'warn'"
                  v-model="reviewed[c.id]"
                  label="Reviewed"
                  size="sm"
                />
              </div>
            </div>
            <ul class="divide-y divide-gray-100 border-t border-gray-100 dark:divide-gray-800 dark:border-gray-800">
              <li
                v-for="(item, i) in visibleItems(c)"
                :key="`${c.id}-${i}`"
                class="flex items-center gap-3 px-4 py-2 text-sm"
              >
                <span class="min-w-0 flex-1">
                  <span class="font-medium">{{ item.label }}</span>
                  <span class="text-gray-500"> · {{ item.note }}</span>
                </span>
                <UButton
                  v-if="item.teamIds?.length"
                  :label="item.teamIds.length > 1 ? 'Compare teams' : 'Show'"
                  :title="item.teamIds.length > 1 ? 'Opens their team and the one they wanted side by side' : 'Opens this team on the Workbench'"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  trailing-icon="i-heroicons-arrow-right"
                  class="shrink-0 print:hidden"
                  @click="emit('open-teams', item.teamIds)"
                />
              </li>
              <li v-if="c.items.length > SHOWN" class="px-4 py-1.5 print:hidden">
                <UButton
                  :label="expanded[c.id] ? 'Show fewer' : `Show all ${c.items.length}`"
                  size="xs"
                  color="neutral"
                  variant="link"
                  @click="expanded[c.id] = !expanded[c.id]"
                />
              </li>
            </ul>
          </div>
        </div>
      </template>

      <!-- What already checks out, and what can wait -->
      <div class="grid gap-3 lg:grid-cols-2">
        <div v-if="passed.length" class="rounded-xl border border-gray-200 bg-default p-4 dark:border-gray-800">
          <h3 class="mb-2 text-sm font-semibold">Checks out</h3>
          <ul class="space-y-1.5">
            <li v-for="c in passed" :key="c.id" class="flex items-start gap-2 text-sm">
              <UIcon :name="statusIcon.pass.name" :class="['mt-0.5 size-4 shrink-0', statusIcon.pass.cls]" />
              <span>{{ c.label }}</span>
            </li>
          </ul>
        </div>
        <div v-if="later.length" class="rounded-xl border border-gray-200 bg-default p-4 dark:border-gray-800">
          <h3 class="mb-2 text-sm font-semibold">After teams are final</h3>
          <ul class="space-y-1.5">
            <li v-for="c in later" :key="c.id" class="flex items-start gap-2 text-sm">
              <UIcon :name="statusIcon.info.name" :class="['mt-0.5 size-4 shrink-0', statusIcon.info.cls]" />
              <span>
                <span class="font-medium">{{ c.label }}:</span>&nbsp;<span class="text-gray-500">{{ c.detail }}</span>
              </span>
            </li>
          </ul>
        </div>
      </div>

      <!-- Make final, then share -->
      <div class="space-y-3 rounded-xl border border-gray-200 bg-default p-4 print:hidden dark:border-gray-800">
        <div class="flex flex-wrap items-center gap-2">
          <UButton
            v-if="!boardIsFinal"
            :label="`Make Version ${boardVersion} final`"
            icon="i-heroicons-check-badge"
            color="success"
            size="lg"
            :loading="busy"
            :disabled="busy || !data.totals.placed"
            @click="emit('make-final')"
          />
          <UButton
            v-else
            label="Not final"
            icon="i-heroicons-arrow-uturn-left"
            color="neutral"
            variant="soft"
            size="lg"
            :loading="busy"
            @click="emit('undo-final')"
          />
          <UButton
            label="Back to Manage Teams"
            icon="i-heroicons-arrow-left"
            color="neutral"
            variant="ghost"
            @click="emit('go-manage')"
          />
          <span class="ms-auto text-xs text-gray-500">
            <template v-if="boardIsFinal">Final teams are locked. Not final puts the earlier locks back.</template>
            <template v-else-if="blockers.length">
              {{ blockers.length }} {{ blockers.length === 1 ? 'check' : 'checks' }} above still {{ blockers.length === 1 ? 'fails' : 'fail' }}.
            </template>
            <template v-else-if="boardIsSaved">Locks every team.</template>
            <template v-else>Saves the board as Version {{ boardVersion }}, then locks every team.</template>
          </span>
        </div>
        <p v-if="versionError" class="text-sm text-error">{{ versionError }}</p>
        <div class="flex flex-wrap items-center gap-2 border-t border-gray-200 pt-3 dark:border-gray-800">
          <span class="me-2 text-xs font-medium uppercase tracking-wide text-gray-500">Share</span>
          <UButton
            :label="boardIsFinal ? 'Export teams (CSV)' : 'Export draft (CSV)'"
            icon="i-heroicons-arrow-down-tray"
            color="neutral"
            variant="soft"
            @click="emit('export-teams')"
          />
          <UButton
            label="Team summary (CSV)"
            icon="i-heroicons-table-cells"
            color="neutral"
            variant="soft"
            @click="downloadSummaryCsv"
          />
          <UButton
            label="Copy summary"
            icon="i-heroicons-clipboard-document"
            color="neutral"
            variant="soft"
            @click="copySummary"
          />
          <UButton
            label="Print"
            icon="i-heroicons-printer"
            color="neutral"
            variant="soft"
            @click="printPage"
          />
        </div>
      </div>
    </template>
  </section>
</template>
