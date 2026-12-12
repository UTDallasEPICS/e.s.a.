<script setup lang="ts">
  import { downloadCsv } from '~/utils/csvExport'

  // Step 4. A plain read-out of where one meeting day stands: how many students are placed, how
  // they did on their picks, and who is on every team. It doesn't grade anything; facts like
  // "3 students" or "no 3200" sit next to the team they belong to, and Show opens that team on the
  // Workbench to change it. Data comes from GET /api/team-formation/finalize-summary. Make final /
  // Not final go through the page's version logic (the events below), so nothing here can
  // disagree with Manage Teams.

  type MeetingDay = 'WEDNESDAY' | 'THURSDAY'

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
    teams: {
      teamId: string
      projectName: string
      partnerName: string
      size: number
      roster: { name: string; className: string; pick: string }[]
      count3200: number
      mentors: string[]
      firstPicks: number
      gotTop3: number
      locked: boolean
    }[]
    unplaced: {
      studentId: string
      name: string
      className: string
      firstChoice: string | null
      hasBid: boolean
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

  const { data, status, error, refresh } = useFetch<Summary>(
    '/api/team-formation/finalize-summary',
    {
      query: computed(() => ({
        semesterId: props.semesterId,
        day: day.value,
        minTeamSize: props.minTeamSize,
        maxTeamSize: props.maxTeamSize,
        min3200: props.min3200,
      })),
      server: false,
      default: () => null as unknown as Summary,
    }
  )
  // The board changes when a version is made final or undone, so read it again.
  watch(
    () => [props.boardIsFinal, props.boardVersion],
    () => refresh()
  )

  const loading = computed(() => status.value === 'pending' && !data.value)
  const teams = computed(() => (data.value?.teams ?? []).filter((t) => t.size > 0))

  // One sentence on where the day stands.
  const statusLine = computed(() => {
    const d = data.value
    if (!d) return ''
    const state = props.boardIsFinal
      ? `Final (Version ${props.boardVersion}). Teams are locked.`
      : props.boardIsSaved
        ? `Saved as Version ${props.boardVersion}, not final yet.`
        : 'Draft: not saved or final yet.'
    const placed = d.totals.unplaced
      ? `${d.totals.placed} of ${d.totals.students} students are on a team.`
      : `All ${d.totals.students} students are on a team.`
    return `${state} ${placed}`
  })

  // Plain facts about a team, shown in gray next to its name. Not warnings.
  function teamFacts(t: Summary['teams'][number]) {
    const facts = [`${t.size} ${t.size === 1 ? 'student' : 'students'}`]
    facts.push(t.count3200 ? `${t.count3200} × 3200` : 'no 3200')
    facts.push(`${t.gotTop3} on a top-3 pick`)
    return facts.join(' · ')
  }

  const pickClass = (pick: string) =>
    pick === 'Pick 1'
      ? 'text-success'
      : pick === 'Pick 2' || pick === 'Pick 3'
        ? 'text-default'
        : 'text-dimmed'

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
      seg('4th or lower', d.fourthOrLower, 'bg-gray-500'),
      seg('No bid', d.noBid, 'bg-gray-300 dark:bg-gray-600'),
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
    ]
    for (const t of teams.value) {
      lines.push('', `${t.projectName} (${t.partnerName})`)
      for (const s of t.roster) lines.push(`  - ${s.name}, ${s.className}`)
      if (t.mentors.length) lines.push(`  Mentor: ${t.mentors.join(', ')}`)
    }
    if (d.unplaced.length) {
      lines.push('', 'Not on a team yet:')
      for (const u of d.unplaced) lines.push(`  - ${u.name}, ${u.className}`)
    }
    return lines.join('\n')
  }

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(summaryText())
      toast.add({
        title: 'Summary copied',
        description: 'Paste it into an email or message.',
        color: 'success',
      })
    } catch {
      toast.add({
        title: "Couldn't copy",
        description: 'Your browser blocked clipboard access.',
        color: 'error',
      })
    }
  }

  function downloadSummaryCsv() {
    const rows: string[][] = [
      [
        'Project',
        'Partner',
        'Students',
        'Names',
        '3200 students',
        'Got top-3 pick',
        'Got 1st pick',
        'Mentors',
        'Locked',
      ],
      ...teams.value.map((t) => [
        t.projectName,
        t.partnerName,
        String(t.size),
        t.roster.map((s) => s.name).join('; '),
        String(t.count3200),
        String(t.gotTop3),
        String(t.firstPicks),
        t.mentors.join('; '),
        t.locked ? 'Yes' : 'No',
      ]),
    ]
    downloadCsv(
      `${dayLabel.value} Team Summary - ${props.semesterName}${props.boardIsFinal ? '' : ' (draft)'}.csv`,
      rows
    )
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
          text="What the teams look like for this day: the numbers, how students did on their picks, and who is on each team. Nothing here changes a team except Make final."
        />
      </h2>
      <span class="text-sm text-gray-500">{{ semesterName }}</span>
      <div
        class="ms-auto flex items-center gap-1 rounded-lg bg-gray-100 p-1 dark:bg-gray-800/60 print:hidden"
      >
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
    <div v-else-if="error" class="text-error rounded-lg border border-red-500/40 p-4 text-sm">
      {{ error.data?.message ?? error.message ?? 'Could not load the summary.' }}
    </div>
    <div
      v-else-if="data && !data.totals.students"
      class="rounded-xl border border-dashed border-gray-300 p-10 text-center text-sm text-gray-500 dark:border-gray-700"
    >
      No students are enrolled on {{ dayLabel }} for this semester. Try the other day, or upload
      that day's bid file.
    </div>

    <template v-else-if="data">
      <!-- Where things stand, in one sentence -->
      <p class="text-sm" data-finalize-status>
        <span class="font-semibold">{{ dayLabel }}:</span> {{ statusLine }}
      </p>

      <!-- Headline numbers -->
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div class="bg-default rounded-xl border border-gray-200 p-4 dark:border-gray-800">
          <p class="text-xs font-medium tracking-wide text-gray-500 uppercase">Students placed</p>
          <p class="mt-1 text-3xl font-bold">
            {{ data.totals.placed
            }}<span class="text-dimmed text-lg font-normal"> / {{ data.totals.students }}</span>
          </p>
          <p class="text-xs text-gray-500">
            {{
              data.totals.unplaced
                ? `${data.totals.unplaced} without a team`
                : 'everyone has a team'
            }}
          </p>
        </div>
        <div class="bg-default rounded-xl border border-gray-200 p-4 dark:border-gray-800">
          <p class="text-xs font-medium tracking-wide text-gray-500 uppercase">Got a top-3 pick</p>
          <p class="mt-1 text-3xl font-bold">{{ data.distribution.topThreePct }}%</p>
          <p class="text-xs text-gray-500">of {{ data.distribution.bidders }} students who bid</p>
        </div>
        <div class="bg-default rounded-xl border border-gray-200 p-4 dark:border-gray-800">
          <p class="text-xs font-medium tracking-wide text-gray-500 uppercase">
            Got their 1st pick
          </p>
          <p class="mt-1 text-3xl font-bold">{{ data.distribution.firstPct }}%</p>
          <p class="text-xs text-gray-500">{{ data.distribution.topTwoPct }}% got a top-2 pick</p>
        </div>
        <div class="bg-default rounded-xl border border-gray-200 p-4 dark:border-gray-800">
          <p class="text-xs font-medium tracking-wide text-gray-500 uppercase">Teams</p>
          <p class="mt-1 text-3xl font-bold">{{ data.totals.teams }}</p>
          <p class="text-xs text-gray-500">
            {{ data.totals.avgTeamSize }} students each on average · {{ data.totals.with3200 }} with
            a 3200 · {{ data.totals.mentored }} with a mentor
          </p>
        </div>
      </div>

      <!-- How students did on their picks -->
      <div class="bg-default rounded-xl border border-gray-200 p-4 dark:border-gray-800">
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
            <span class="text-xs text-gray-500 tabular-nums">({{ Math.round(seg.width) }}%)</span>
          </li>
        </ul>
        <p class="mt-2 text-xs text-gray-500">
          "No bid" students didn't submit picks and were placed by major, so the percentages above
          leave them out.
        </p>
      </div>

      <!-- Who is on each team -->
      <div class="space-y-3">
        <h3 class="text-sm font-semibold">
          Teams <span class="font-normal text-gray-500">· {{ teams.length }}</span>
        </h3>
        <div class="grid gap-3 lg:grid-cols-2">
          <div
            v-for="t in teams"
            :key="t.teamId"
            class="bg-default rounded-xl border border-gray-200 dark:border-gray-800"
            :data-team="t.teamId"
          >
            <div class="flex items-start gap-3 px-4 py-3">
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium">{{ t.projectName }}</p>
                <p class="text-xs text-gray-500">{{ t.partnerName }} · {{ teamFacts(t) }}</p>
              </div>
              <UIcon
                v-if="t.locked"
                name="i-heroicons-lock-closed"
                class="text-dimmed mt-0.5 size-4 shrink-0"
                title="Locked"
              />
              <UButton
                label="Show"
                title="Opens this team on the Workbench"
                size="xs"
                color="neutral"
                variant="ghost"
                trailing-icon="i-heroicons-arrow-right"
                class="shrink-0 print:hidden"
                @click="emit('open-teams', [t.teamId])"
              />
            </div>
            <ul class="border-t border-gray-100 px-4 py-2 text-sm dark:border-gray-800">
              <li
                v-for="(s, i) in t.roster"
                :key="`${t.teamId}-${i}`"
                class="flex items-center gap-2 py-0.5"
              >
                <span class="min-w-0 flex-1 truncate">{{ s.name }}</span>
                <span class="text-xs text-gray-500">{{ s.className }}</span>
                <span :class="['w-20 text-right text-xs', pickClass(s.pick)]">{{ s.pick }}</span>
              </li>
              <li class="pt-1 text-xs text-gray-500">
                Mentor: {{ t.mentors.length ? t.mentors.join(', ') : 'none yet' }}
              </li>
            </ul>
          </div>
        </div>
      </div>

      <!-- Students not on a team -->
      <div
        v-if="data.unplaced.length"
        class="bg-default rounded-xl border border-gray-200 p-4 dark:border-gray-800"
        data-finalize-unplaced
      >
        <div class="mb-2 flex items-center gap-2">
          <h3 class="text-sm font-semibold">
            Not on a team yet
            <span class="font-normal text-gray-500">· {{ data.unplaced.length }}</span>
          </h3>
          <UButton
            label="Go to Manage Teams"
            size="xs"
            color="neutral"
            variant="ghost"
            trailing-icon="i-heroicons-arrow-right"
            class="ms-auto print:hidden"
            @click="emit('go-manage')"
          />
        </div>
        <ul class="space-y-0.5 text-sm">
          <li v-for="u in data.unplaced" :key="u.studentId">
            {{ u.name }}
            <span class="text-xs text-gray-500">
              · {{ u.className }} ·
              {{
                u.firstChoice ? `wanted ${u.firstChoice}` : u.hasBid ? 'no usable pick' : 'no bid'
              }}
            </span>
          </li>
        </ul>
      </div>

      <!-- Make final, then share -->
      <div
        class="bg-default space-y-3 rounded-xl border border-gray-200 p-4 dark:border-gray-800 print:hidden"
      >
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
            <template v-if="boardIsFinal"
              >Final teams are locked. Not final puts the earlier locks back.</template
            >
            <template v-else-if="boardIsSaved">Locks every team.</template>
            <template v-else
              >Saves the board as Version {{ boardVersion }}, then locks every team.</template
            >
          </span>
        </div>
        <p v-if="versionError" class="text-error text-sm">{{ versionError }}</p>
        <div
          class="flex flex-wrap items-center gap-2 border-t border-gray-200 pt-3 dark:border-gray-800"
        >
          <span class="me-2 text-xs font-medium tracking-wide text-gray-500 uppercase">Share</span>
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
