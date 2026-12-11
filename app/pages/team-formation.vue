<script setup lang="ts">
  import { downloadCsv } from '~/utils/csvExport'
  import { formatSemester, semesterOrder, titleCase } from '~/utils/labels'
  import CreateSemesterModal from '~/components/modals/CreateSemesterModal.vue'
  import WorkbenchMoveModal from '~/components/modals/WorkbenchMoveModal.vue'
  import type { CommandPaletteGroup, CommandPaletteItem, TableColumn } from '@nuxt/ui'
  import { MEETING_DAY_OPTIONS } from '~/utils/options'
  import type { ProjectRead } from '#server/services/projectService'
  import type { StudentRead } from '#server/services/studentService'
  import type { TeamVersionList, TeamVersionRead } from '#server/services/teamVersionService'

  type MeetingDay = 'WEDNESDAY' | 'THURSDAY'

  // ── Semester & meeting day ───────────────────────────────────────────────────

  // Where staff are on the page (semester, step, day) is kept in the URL, e.g.
  // ?semester=…&step=teams&day=thursday, so a refresh reopens the same view. The
  // initial values are read from it here; see "Keep your place" for the write side.
  const route = useRoute()
  const router = useRouter()
  const queryText = (value: unknown) => (typeof value === 'string' && value ? value : undefined)

  const semesterId = ref<string | undefined>(queryText(route.query.semester))
  const meetingDay = ref<MeetingDay>(route.query.day === 'thursday' ? 'THURSDAY' : 'WEDNESDAY')

  const { semesters, createSemester } = useSemesters()
  const semesterName = computed(() => {
    const semester = semesters.value.find((s) => s.id === semesterId.value)
    return semester ? formatSemester(semester) : ''
  })
  const selectedSemesterLabel = computed(() => {
    const semester = semesters.value.find((s) => s.id === semesterId.value)
    if (!semester) return 'semester'
    const season = semester.season[0] + semester.season.slice(1).toLowerCase()
    return `${season}-${semester.year}`
  })

  const {
    data: projectsForSemester,
    status: projectsStatus,
    refresh: refreshProjectsForSemester,
  } = useFetch<ProjectRead[]>('/api/projects', {
    query: computed(() => ({ semesterId: semesterId.value })),
    watch: [semesterId],
    default: () => [],
  })

  function teamsFor(day: MeetingDay) {
    return projectsForSemester.value.flatMap((project) =>
      project.Teams.filter(
        (t) => t.semesterId === semesterId.value && t.meetingDay === day
      ).map((team) => ({
        id: team.id,
        projectId: project.id,
        projectName: project.name,
        partnerName: project.Partner.name,
        memberCount: team.Memberships.length,
      }))
    )
  }
  const teamsForDay = computed(() => teamsFor(meetingDay.value))

  // Single source of truth for "is this team locked" — reads straight off
  // projectsForSemester (always loaded, not dependent on having clicked Generate
  // Teams this page load) so lock status and the Lock/Unlock button are visible
  // everywhere, not just inside a freshly-generated results view.
  function membershipsForTeam(teamId: string) {
    for (const project of projectsForSemester.value) {
      const team = project.Teams.find((t) => t.id === teamId)
      if (team) return team.Memberships.filter((m) => !m.isMentor)
    }
    return []
  }

  function isTeamLocked(teamId: string) {
    const memberships = membershipsForTeam(teamId)
    return memberships.length > 0 && memberships.every((m) => m.locked)
  }

  const lockingTeamKey = ref<string | null>(null)
  const teamLockError = ref<string | null>(null)

  async function toggleTeamLock(teamId: string, locked: boolean) {
    await boardIdle()
    lockingTeamKey.value = teamId
    // No moves until the page has caught up with the lock.
    boardBusy.value = true
    teamLockError.value = null
    try {
      await $fetch('/api/team-formation/lock-team', { method: 'POST', body: { teamId, locked } })
      await Promise.all([refreshProjectsForSemester(), refreshStudentsForSemester()])
    } catch (e: any) {
      teamLockError.value = e?.data?.message ?? e?.message ?? 'Failed to update team lock.'
    } finally {
      lockingTeamKey.value = null
      boardBusy.value = false
    }
  }

  const {
    data: studentsForSemester,
    status: studentsStatus,
    refresh: refreshStudentsForSemester,
  } = useFetch<
    StudentRead[]
  >('/api/students', {
    query: computed(() => ({ semesterId: semesterId.value })),
    watch: [semesterId],
    default: () => [],
  })

  const { data: allProjects, refresh: refreshAllProjects } = useFetch<ProjectRead[]>(
    '/api/projects',
    {
      default: () => [],
    }
  )

  function seasonCode(season: string) {
    if (season === 'SPRING') return 'S'
    if (season === 'SUMMER') return 'U'
    if (season === 'FALL') return 'F'
    return season[0]
  }

  const CHOICE_COLUMN_COUNT = 6

  // Export works at any point, so a draft can be shared on purpose. Until the
  // day's board is a final version it asks first and names the file "(draft)",
  // and every row says whether that student is locked, so a draft can't be
  // mistaken for the final teams.
  async function exportTeams(day: MeetingDay) {
    const semester = semesters.value.find((s) => s.id === semesterId.value)
    if (!semester) return

    const isFinal = day === meetingDay.value && boardIsFinal.value
    if (
      !isFinal &&
      !(await confirm({
        title: `Version ${boardVersion.value} isn't final`,
        description:
          'These teams can still change. The file will be marked as a draft. Make a version final first to export the final teams.',
        confirmLabel: 'Export draft',
        confirmColor: 'primary',
      }))
    )
      return

    const term = `${seasonCode(semester.season)}${String(semester.year).slice(-2)}`
    const projectLabelById = new Map(
      allProjects.value.map((p) => [p.id, `${term} - ${p.Partner.name}: ${p.name}`])
    )
    const studentById = new Map(studentsForSemester.value.map((s) => [s.id, s]))

    const rows: string[][] = [
      [
        'Team',
        'Student',
        ...Array.from({ length: CHOICE_COLUMN_COUNT }, (_, i) => `Choice ${i + 1}`),
        'Student Major',
        'Student Classification',
        'Gender',
        'Skills',
        'Comments',
        'Locked',
      ],
    ]

    for (const project of projectsForSemester.value) {
      const teamLabel =
        projectLabelById.get(project.id) ?? `${term} - ${project.Partner.name}: ${project.name}`

      for (const team of project.Teams) {
        // A project can run in several semesters; only this semester's team counts.
        if (team.semesterId !== semesterId.value || team.meetingDay !== day) continue

        for (const membership of team.Memberships) {
          const student = studentById.get(membership.studentId)
          const enrollment = student?.Enrollments.find((e) => e.semesterId === semesterId.value)

          const choices = (student?.Choices ?? [])
            .filter((c) => c.semesterId === semesterId.value)
            .sort((a, b) => a.rank - b.rank)
            .map((c) => projectLabelById.get(c.projectId) ?? '')
          const choiceCells = Array.from(
            { length: CHOICE_COLUMN_COUNT },
            (_, i) => choices[i] ?? ''
          )

          rows.push([
            teamLabel,
            `${membership.Student.lastName}, ${membership.Student.firstName}`,
            ...choiceCells,
            enrollment?.major ?? '',
            enrollment ? titleCase(enrollment.year) : '',
            enrollment ? titleCase(enrollment.gender) : '',
            enrollment?.skills.join('; ') ?? '',
            [enrollment?.noBid ? '[No bid]' : '', enrollment?.comments ?? '']
              .filter(Boolean)
              .join(' '),
            membership.locked ? 'Yes' : 'No',
          ])
        }
      }
    }

    const dayLabel = day === 'WEDNESDAY' ? 'Wed' : 'Thu'
    const draft = isFinal ? '' : ' (draft)'
    downloadCsv(`${dayLabel} Teams - ${selectedSemesterLabel.value}${draft}.csv`, rows)
  }

  const missingDescriptionProjectCount = computed(() => projectsForSemester.value.filter(p => !p.description?.trim()).length)

  // ── Bid file upload ──────────────────────────────────────────────────────────

  // Each day's bid file is uploaded in its own BidDayUpload card (Bid Files step), so
  // both days can be imported without switching the meeting day.
  async function refreshAfterBidImport() {
    await Promise.all([
      refreshProjectsForSemester(),
      refreshAllProjects(),
      refreshStudentsForSemester(),
    ])
  }

  // ── Step-by-step page layout ─────────────────────────────────────────────────

  // One step on screen at a time — the others aren't rendered at all. The steps
  // run down the left rail and Next/Back sit on the right rail. Staff can always
  // go back to any step they've reached, but can only move forward with Next, and
  // Next waits until the data that step exists for is actually there (not until
  // a particular button was clicked): bids already imported on an earlier visit
  // count. Steps 1 and 2 cover both meeting days; Manage Teams (lock 3200s,
  // generate, arrange) works on one day at a time, picked with the "Working on"
  // toggle. Picking a semester jumps ahead (see selectSemester).
  const STEP_KEYS = ['semester', 'bids', 'teams', 'finalize'] as const
  const STEP_COUNT = STEP_KEYS.length
  const MANAGE_STEP = 3
  const FINALIZE_STEP = 4
  const stepFromQuery = semesterId.value
    ? Math.max(1, STEP_KEYS.indexOf(route.query.step as (typeof STEP_KEYS)[number]) + 1)
    : 1
  const activeSection = ref(stepFromQuery)
  const furthestStep = ref(stepFromQuery)
  const steps = computed(() =>
    [
      { title: 'Semester', icon: 'i-heroicons-calendar' },
      { title: 'Bid Files', icon: 'i-heroicons-arrow-up-tray' },
      { title: 'Manage Teams', icon: 'i-heroicons-squares-2x2' },
      { title: 'Finalize', icon: 'i-heroicons-flag' },
    ].map((step, i) => ({ ...step, disabled: i + 1 > furthestStep.value }))
  )

  // ── Step 1: semester table ───────────────────────────────────────────────────

  // Where each semester stands on a day, read off its teams: bid import creates
  // the (empty) teams, Generate fills them, and locking finalizes them. Staff call
  // a finalized (fully locked) team a "project" and one still being worked on a
  // "team", so the counts use those words.
  function semesterDayStatus(id: string, day: MeetingDay) {
    const teams = allProjects.value.flatMap((p) =>
      p.Teams.filter((t) => t.semesterId === id && t.meetingDay === day)
    )
    if (!teams.length) return { label: 'No bids yet', ready: false, final: false }
    const members = teams.map((t) => t.Memberships.filter((m) => !m.isMentor))
    const students = members.reduce((sum, m) => sum + m.length, 0)
    if (!students) return { label: 'Bids in, teams not built', ready: true, final: false }
    const projects = members.filter((m) => m.length && m.every((x) => x.locked)).length
    const inProgress = teams.length - projects
    const parts = [
      projects && `${projects} project${projects === 1 ? '' : 's'}`,
      inProgress && `${inProgress} team${inProgress === 1 ? '' : 's'}`,
      `${students} students`,
    ].filter(Boolean)
    return { label: parts.join(' · '), ready: true, final: !inProgress }
  }

  const semesterRows = computed(() =>
    [...semesters.value]
      .sort((a, b) => semesterOrder(b) - semesterOrder(a))
      .map((s) => ({
        id: s.id,
        name: formatSemester(s),
        WEDNESDAY: semesterDayStatus(s.id, 'WEDNESDAY'),
        THURSDAY: semesterDayStatus(s.id, 'THURSDAY'),
      }))
  )
  type SemesterRow = (typeof semesterRows.value)[number]

  const semesterColumns: TableColumn<SemesterRow>[] = [
    { accessorKey: 'name', header: 'Semester' },
    { id: 'WEDNESDAY', header: 'Wednesday' },
    { id: 'THURSDAY', header: 'Thursday' },
    { id: 'select', header: '' },
  ]

  // Picking a semester opens Bid Files so staff can check the files first. When
  // bids are already in, Manage Teams is unlocked too, one click away.
  function selectSemester(row: SemesterRow) {
    semesterId.value = row.id
    furthestStep.value = row.WEDNESDAY.ready || row.THURSDAY.ready ? MANAGE_STEP : 2
    activeSection.value = 2
  }

  // Coming back to the table, refresh it: Generate and bid imports elsewhere
  // change the counts.
  watch(activeSection, (step) => {
    if (step === 1) refreshAllProjects()
  })

  const overlay = useOverlay()
  const createSemesterModal = overlay.create(CreateSemesterModal)
  async function addSemester() {
    const semester = await createSemesterModal.open().result
    if (semester) await createSemester(semester)
  }

  // On small screens the ESA menu (AppSidebar) is hidden; ≡ in the rail slides it out.
  const navOpen = useNavMenu()

  function bidCountFor(day: MeetingDay) {
    return studentsForSemester.value.filter(
      (s) =>
        s.Enrollments.some((e) => e.semesterId === semesterId.value && e.meetingDay === day) &&
        s.Choices.some((c) => c.semesterId === semesterId.value)
    ).length
  }
  const bidCountForDay = computed(() => bidCountFor(meetingDay.value))
  // The board's headline: of the placed students who turned in a bid, how many are on one of
  // their top three picks. No-bid students were placed by major, so they don't count either way.
  const topThreeForDay = computed(() => {
    const ranks = teamsForDay.value.flatMap((t) =>
      membershipsForTeam(t.id)
        .filter((m) => bidChoicesFor(studentById.value.get(m.studentId)).length > 0)
        .map((m) => boardRank(m.studentId, t.projectId))
    )
    return { placed: ranks.length, topThree: ranks.filter((r) => r && r <= 3).length }
  })

  // Manage Teams' day switch: each day with its bid count.
  const dayTabs = computed(() =>
    MEETING_DAY_OPTIONS.map((d) => ({
      label: d.label,
      value: d.value,
      badge: { label: String(bidCountFor(d.value)), color: 'neutral' as const, variant: 'subtle' as const },
    }))
  )

  // Bid Files rows: a day still waiting for its file goes on top; otherwise
  // Wednesday, then Thursday.
  const bidDayOrder = computed(() =>
    [...MEETING_DAY_OPTIONS].sort(
      (a, b) => Number(bidCountFor(a.value) > 0) - Number(bidCountFor(b.value) > 0)
    )
  )

  // Start steps 3–5 on a day that actually has bids, so a Thursday-only semester
  // doesn't open on an empty Wednesday.
  watch(
    () => [semesterId.value, bidCountFor('WEDNESDAY'), bidCountFor('THURSDAY')] as const,
    ([, wed, thu]) => {
      if (!bidCountForDay.value && (wed || thu)) meetingDay.value = wed ? 'WEDNESDAY' : 'THURSDAY'
    }
  )
  const teamsHaveMembers = computed(() => teamsForDay.value.some((t) => t.memberCount > 0))

  // True once any team on either day has a student on it, so Finalize has something to review.
  const anyTeamBuilt = computed(() =>
    projectsForSemester.value.some((p) =>
      p.Teams.some((t) => t.semesterId === semesterId.value && t.Memberships.some((m) => !m.isMentor))
    )
  )

  // Why Next is blocked on the current step, or null when it's free to go.
  const nextBlocker = computed(() => {
    if (activeSection.value === 1 && !semesterId.value) return 'Pick a semester first.'
    if (activeSection.value === 2 && !bidCountFor('WEDNESDAY') && !bidCountFor('THURSDAY'))
      return 'Upload a bid file first.'
    if (activeSection.value === MANAGE_STEP && !anyTeamBuilt.value) return 'Build teams first.'
    return null
  })

  function goNext() {
    if (nextBlocker.value || activeSection.value >= STEP_COUNT) return
    activeSection.value++
    furthestStep.value = Math.max(furthestStep.value, activeSection.value)
  }

  // A link to a semester that's gone (deleted, or another database) falls back to
  // the semester table instead of an empty page. Checked once mounted, so the
  // server's render and the browser's first render still match.
  onMounted(() =>
    watch(
      semesters,
      (list) => {
        if (list?.length && semesterId.value && !list.some((s) => s.id === semesterId.value)) {
          semesterId.value = undefined
          activeSection.value = furthestStep.value = 1
        }
      },
      { immediate: true }
    )
  )

  // ── 3200 lock-in ──────────────────────────────────────────────────────────────

  const students3200ForDay = computed(() =>
    studentsForSemester.value.filter((s) => {
      const enrollment = s.Enrollments.find((e) => e.semesterId === semesterId.value)
      return enrollment?.class === 'EPCS_3200' && enrollment.meetingDay === meetingDay.value
    })
  )

  function lockedMembershipFor(student: StudentRead) {
    return student.Memberships.find(
      (m) =>
        m.locked &&
        m.Team.semesterId === semesterId.value &&
        m.Team.meetingDay === meetingDay.value
    )
  }

  // A student with no bid gets one project written in as their Choice 1 at import
  // (server/utils/noBid.ts), so the solver places them by major. That's a placement,
  // not a preference, so everywhere on this page they read as having no choices.
  function isNoBid(student: StudentRead | undefined) {
    return !!student?.Enrollments.find((e) => e.semesterId === semesterId.value)?.noBid
  }

  function bidChoicesFor(student: StudentRead | undefined) {
    if (!student || isNoBid(student)) return []
    return student.Choices.filter((c) => c.semesterId === semesterId.value)
  }

  function choiceLabelsFor(student: StudentRead) {
    return bidChoicesFor(student)
      .sort((a, b) => a.rank - b.rank)
      .map((c) => allProjects.value.find((p) => p.id === c.projectId)?.name ?? '')
      .filter(Boolean)
  }

  const SEASON_ORDER: Record<string, number> = { SPRING: 0, SUMMER: 1, FALL: 2 }

  // The project a student most recently worked on in an earlier semester, if any —
  // mirrors the "returning student" logic the solver itself uses, computed here from
  // data already on the student object so the dropdown/labels can show it live.
  function previousProjectFor(student: StudentRead): string | undefined {
    const currentSemester = semesters.value.find((s) => s.id === semesterId.value)
    if (!currentSemester) return undefined
    const currentRank = currentSemester.year * 10 + SEASON_ORDER[currentSemester.season]!

    let best: { rank: number; name: string } | undefined
    for (const m of student.Memberships) {
      if (m.isMentor) continue
      const sem = m.Team.Semester
      const rank = sem.year * 10 + SEASON_ORDER[sem.season]!
      if (rank >= currentRank) continue
      if (!best || rank > best.rank) {
        best = { rank, name: m.Team.Project.name }
      }
    }
    return best?.name
  }


  // Team dropdown options for one student, ordered by THEIR ranking (1st choice on
  // top) and labeled with the rank number, so staff can pick straight off the list
  // instead of cross-referencing the Choices line above. Teams they didn't rank at
  // all sort to the bottom, prefixed with "—" instead of a number. Their returning
  // project (if any) is flagged regardless of where it falls in their ranking.
  function teamOptionsFor(student: StudentRead) {
    const rankByProjectName = new Map(choiceLabelsFor(student).map((name, i) => [name, i + 1]))
    const prevProject = previousProjectFor(student)
    return teamsForDay.value
      .map((t) => ({ team: t, rank: rankByProjectName.get(t.projectName) }))
      .sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity))
      .map(({ team, rank }) => {
        const base = rank ? `${rank}. ${team.projectName}` : `Not ranked: ${team.projectName}`
        return {
          label: team.projectName === prevProject ? `${base} ⟲ returning` : base,
          value: team.id,
        }
      })
  }

  // Live label for whatever team is CURRENTLY picked in the dropdown — recomputes as
  // staff changes the selection, whether it started from a suggestion or a manual pick.
  function selectionLabel(student: StudentRead) {
    const teamId = lockSelections[student.id]
    if (!teamId) return null

    const suggestion = suggestions[student.id]
    if (suggestion && suggestion.teamId === teamId) {
      return `Suggested: ${suggestion.reason}`
    }

    const projectName = teamsForDay.value.find((t) => t.id === teamId)?.projectName
    if (!projectName) return null
    const isReturning = projectName === previousProjectFor(student)
    const idx = choiceLabelsFor(student).indexOf(projectName)
    const rankPart = idx === -1 ? 'not one of their ranked choices' : `their ${ordinal(idx + 1)} choice`
    return isReturning ? `This is their returning project, and ${rankPart}` : `This is ${rankPart}`
  }

  const locked3200Count = computed(
    () => students3200ForDay.value.filter((s) => lockedMembershipFor(s)).length
  )

  const lockSelections = reactive<Record<string, string>>({})

  // ── Lock all / Unlock all 3200s ──────────────────────────────────────────────
  // Lock all locks every unlocked 3200 into the team picked in their dropdown, or
  // failing that the team they're on now; anyone with neither is skipped. Unlock
  // all keeps every locked 3200 on their current team and only clears the lock, so
  // it's safe to undo with Lock all. Both ask first, since real semesters have real locks.

  const confirm = useConfirm()
  const bulkLocking = ref(false)

  function currentMembershipFor(student: StudentRead) {
    return student.Memberships.find(
      (m) =>
        !m.isMentor &&
        m.Team.semesterId === semesterId.value &&
        m.Team.meetingDay === meetingDay.value
    )
  }

  const unlocked3200 = computed(() => students3200ForDay.value.filter((s) => !lockedMembershipFor(s)))
  const lockAllTargets = computed(() =>
    unlocked3200.value.flatMap((s) => {
      const teamId = lockSelections[s.id] ?? currentMembershipFor(s)?.teamId
      return teamId ? [{ studentId: s.id, teamId }] : []
    })
  )

  async function lockAll3200() {
    const targets = lockAllTargets.value
    const skipped = unlocked3200.value.length - targets.length
    if (!targets.length) return
    const ok = await confirm({
      title: `Lock ${targets.length} 3200 student(s)?`,
      description:
        "Each one is locked into the team picked in their dropdown, or the team they're on now. " +
        (skipped ? `${skipped} with no team picked or assigned will be skipped. ` : '') +
        'Regenerate will leave them where they are.',
      confirmLabel: 'Lock all',
    })
    if (!ok) return
    bulkLocking.value = true
    lockError.value = null
    try {
      for (const { studentId, teamId } of targets) {
        await $fetch('/api/team-formation/lock', {
          method: 'POST',
          body: { teamId, studentId, locked: true },
        })
        delete suggestions[studentId]
      }
    } catch (e: any) {
      lockError.value = e?.data?.message ?? e?.message ?? 'Failed to lock all 3200 students.'
    } finally {
      await Promise.all([refreshProjectsForSemester(), refreshStudentsForSemester()])
      bulkLocking.value = false
    }
  }

  async function unlockAll3200() {
    const locked = students3200ForDay.value.flatMap((s) => {
      const m = lockedMembershipFor(s)
      return m ? [{ studentId: s.id, teamId: m.teamId }] : []
    })
    if (!locked.length) return
    const ok = await confirm({
      title: `Unlock ${locked.length} 3200 student(s)?`,
      description:
        "They stay on the team they're on now, just no longer locked, so Regenerate can " +
        'move them. A whole team that was locked will count as unlocked afterwards.',
      confirmLabel: 'Unlock all',
    })
    if (!ok) return
    bulkLocking.value = true
    lockError.value = null
    try {
      for (const { studentId, teamId } of locked) {
        await $fetch('/api/team-formation/lock', {
          method: 'POST',
          body: { teamId, studentId, locked: false, replaceLocked: true },
        })
      }
    } catch (e: any) {
      lockError.value = e?.data?.message ?? e?.message ?? 'Failed to unlock all 3200 students.'
    } finally {
      await Promise.all([refreshProjectsForSemester(), refreshStudentsForSemester()])
      bulkLocking.value = false
    }
  }
  const lockingKey = ref<string | null>(null)
  const lockError = ref<string | null>(null)

  async function lockStudent(studentId: string) {
    const teamId = lockSelections[studentId]
    if (!teamId) return
    lockingKey.value = studentId
    lockError.value = null
    try {
      await $fetch('/api/team-formation/lock', { method: 'POST', body: { teamId, studentId } })
      await Promise.all([refreshProjectsForSemester(), refreshStudentsForSemester()])
    } catch (e: any) {
      lockError.value = e?.data?.message ?? e?.message ?? 'Failed to lock student.'
    } finally {
      lockingKey.value = null
    }
  }

  async function unlockMembership(membershipId: string) {
    lockingKey.value = membershipId
    lockError.value = null
    try {
      await $fetch('/api/team-formation/lock', { method: 'DELETE', body: { membershipId } })
      await Promise.all([refreshProjectsForSemester(), refreshStudentsForSemester()])
    } catch (e: any) {
      lockError.value = e?.data?.message ?? e?.message ?? 'Failed to unlock student.'
    } finally {
      lockingKey.value = null
    }
  }

  // Algorithm-suggested placements for unlocked 3200 students, shown as a pre-filled
  // team choice + a reason staff can review before locking anything in.
  interface Suggestion {
    teamId: string
    reason: string
  }
  const suggestions = reactive<Record<string, Suggestion>>({})
  const noChoiceStudentIds = ref<Set<string>>(new Set())
  const suggesting = ref(false)
  const suggestError = ref<string | null>(null)
  const usedFallbackThirdChoice = ref(false)
  const lockingAllSuggested = ref(false)
  // How many 3200 students a single project can absorb before the suggestion step
  // starts pushing the rest to their next choice — keeps a popular project from
  // soaking up every available 3200 and leaving another project without one.
  const maxUpperclassPerProject = ref(4)

  function reasonFor(placement: { choiceRank: number; isReturning: boolean }) {
    if (placement.isReturning) return 'Returning to their previous project'
    if (placement.choiceRank === 1) return 'Their 1st choice'
    if (placement.choiceRank === 2) return 'Their 2nd choice'
    return `Their ${placement.choiceRank}rd choice, since 1st and 2nd were full`
  }

  async function suggestPlacements() {
    if (!semesterId.value) return
    suggesting.value = true
    suggestError.value = null
    try {
      const result = await $fetch<{
        placements: { studentId: string; teamId: string; choiceRank: number; isReturning: boolean }[]
        noChoicesStudentIds: string[]
        usedFallbackThirdChoice: boolean
        skillTieBreak?: SkillTieBreakInfo
      }>('/api/team-formation/suggest-locks', {
        method: 'POST',
        body: {
          semesterId: semesterId.value,
          day: meetingDay.value,
          maxTeamSize: config.max_team_size,
          maxUpperclassPerProject: maxUpperclassPerProject.value,
          skillProvider: skillProvider.value,
        },
      })
      for (const key of Object.keys(suggestions)) delete suggestions[key]
      for (const p of result.placements) {
        lockSelections[p.studentId] = p.teamId
        suggestions[p.studentId] = { teamId: p.teamId, reason: reasonFor(p) }
      }
      noChoiceStudentIds.value = new Set(result.noChoicesStudentIds)
      usedFallbackThirdChoice.value = result.usedFallbackThirdChoice
      lastSkillTieBreak.value = result.skillTieBreak ?? null
    } catch (e: any) {
      suggestError.value = e?.data?.message ?? e?.message ?? 'Failed to compute suggestions.'
    } finally {
      suggesting.value = false
    }
  }

  async function lockAllSuggested() {
    const studentIds = Object.keys(suggestions)
    lockingAllSuggested.value = true
    lockError.value = null
    try {
      for (const studentId of studentIds) {
        // Staff may have changed the dropdown after the suggestion pre-filled it.
        const teamId = lockSelections[studentId] ?? suggestions[studentId]!.teamId
        await $fetch('/api/team-formation/lock', { method: 'POST', body: { teamId, studentId } })
        delete suggestions[studentId]
      }
    } catch (e: any) {
      lockError.value = e?.data?.message ?? e?.message ?? 'Failed to lock all suggested students.'
    } finally {
      // Refresh even on partial failure so already-locked students show as locked.
      await Promise.all([refreshProjectsForSemester(), refreshStudentsForSemester()])
      lockingAllSuggested.value = false
    }
  }

  // Suggestions and picks belong to one semester/day. Drop them when either changes so
  // Lock All Suggested can't lock students into the previous selection's teams.
  watch([semesterId, meetingDay], () => {
    for (const key of Object.keys(suggestions)) delete suggestions[key]
    for (const key of Object.keys(lockSelections)) delete lockSelections[key]
    noChoiceStudentIds.value = new Set()
    usedFallbackThirdChoice.value = false
  })

  // ── Team generation ──────────────────────────────────────────────────────────

  const config = reactive({
    min_team_size: 4,
    max_team_size: 6,
    prioritize_returning_students: true,
    prioritize_3200_first_choice: true,
    balance_gender: true,
  })

  // Defaults to 1 (every team needs a 3200) per the solver's own default — set to 0
  // yourself if there genuinely aren't enough 3200 students to go around this semester.
  const minUpperclassPerProject = ref(1)

  // JEV description matching defaults on when configured on the server. Staff can
  // switch it off under ⚙ → Skill tie-break to use local TF-IDF only.
  const liveScoringDisabled = ref(false)
  const jevAvailable = ref(false)
  const jevModelName = ref('')
  const useJev = ref(false)
  // What the last Regenerate / 3200 suggestion actually did with JEV, so a silent fall-back to the
  // built-in score is never a surprise.
  interface SkillTieBreakInfo {
    provider: 'tfidf' | 'jev' | 'gemini'
    model: string | null
    contestedProjects: number
    projectsScored: number
    studentsScored: number
    projectsFellBack: string[]
    error: string | null
    requestedProvider: 'tfidf' | 'jev' | 'gemini'
    missingDescriptionProjects: string[]
  }
  const lastSkillTieBreak = ref<SkillTieBreakInfo | null>(null)
  const jevTest = reactive<{ running: boolean; ok: boolean | null; message: string }>({
    running: false,
    ok: null,
    message: '',
  })
  async function testJev() {
    jevTest.running = true
    jevTest.ok = null
    jevTest.message = ''
    try {
      const r = await $fetch<{ ok: boolean; model: string; message: string; ms?: number }>(
        '/api/team-formation/jev-test',
        { method: 'POST' }
      )
      jevTest.ok = r.ok
      jevTest.message = r.ok ? `${r.message} (${r.model}, ${r.ms} ms)` : `${r.message} (model: ${r.model})`
    } catch (e: any) {
      jevTest.ok = false
      jevTest.message = e?.data?.message ?? e?.message ?? 'Could not reach the server.'
    } finally {
      jevTest.running = false
    }
  }
  const skillTieBreakSummary = computed(() => {
    const i = lastSkillTieBreak.value
    if (!i) return null
    const missing = i.missingDescriptionProjects?.length
      ? ` ${i.missingDescriptionProjects.length} project(s) have no description and cannot use skill matching. Fill them in under Database → Projects.` : ''
    if (i.requestedProvider === 'tfidf') return missing.trim() || null
    if (i.contestedProjects === 0) return `No project had more students than seats, so JEV was not needed.${missing}`
    if (i.projectsScored === 0) return `JEV was on but could not score anyone, so TF-IDF was used where inputs were available.${i.error ? ` ${i.error}` : ''}${missing}`
    const base = `JEV scored ${i.studentsScored} students across ${i.projectsScored} contested project${i.projectsScored === 1 ? '' : 's'}.${missing}`
    return i.projectsFellBack.length
      ? `${base} ${i.projectsFellBack.length} used the built-in score instead (${i.projectsFellBack.join(', ')}).${i.error ? ` ${i.error}` : ''}`
      : base
  })
  const skillProvider = computed(() => (useJev.value && jevAvailable.value ? 'jev' : 'tfidf'))
  onMounted(async () => {
    try {
      const info = await $fetch<{ jevAvailable: boolean; defaultProvider: string; jevModel?: string; liveScoringDisabled?: boolean }>(
        '/api/team-formation/skill-provider'
      )
      liveScoringDisabled.value = !!info.liveScoringDisabled
      jevAvailable.value = info.jevAvailable
      jevModelName.value = info.jevModel ?? ''
      useJev.value = info.jevAvailable && info.defaultProvider === 'jev'
    } catch {
      // Leave it off if the server can't say.
    }
  })

  // Tie-break report (who is competing for each project, and why the order is what it is).
  const tieBreakOpen = ref(false)

  const generating = ref(false)
  const generateError = ref<string | null>(null)
  const generated = ref(false)
  // Where each no-bid student ended up after the last run, and whether the solver
  // kept the project the importer placed them on.
  const noBidResults = ref<
    {
      id: string
      name: string
      netID: string | null
      major: string
      placedProject: string | null
      assignedProject: string | null
    }[]
  >([])
  watch([semesterId, meetingDay], () => (noBidResults.value = []))
  const noBidMovedCount = computed(
    () => noBidResults.value.filter((p) => p.assignedProject !== p.placedProject).length
  )
  const noBidSummary = computed(() => {
    const n = noBidResults.value.length
    const moved = noBidMovedCount.value
    const who = `${n} no-bid student${n === 1 ? '' : 's'}`
    if (!moved) return `${who} · ${n === 1 ? 'kept their' : 'all kept their'} placement`
    return `${who} · ${moved} moved from their placement`
  })

  const canGenerate = computed(() => !!semesterId.value && teamsForDay.value.length > 0)

  async function generateTeams() {
    if (!canGenerate.value || !semesterId.value) return
    generating.value = true
    generateError.value = null
    generated.value = false
    try {
      const result = await $fetch('/api/team-formation/generate', {
        method: 'POST',
        body: {
          semesterId: semesterId.value,
          day: meetingDay.value,
          skillProvider: skillProvider.value,
          config: {
            ...config,
            max_upperclass_per_project: maxUpperclassPerProject.value,
            min_upperclass_per_project: minUpperclassPerProject.value,
          },
        },
      })
      await Promise.all([
        refreshProjectsForSemester(),
        refreshAllProjects(),
        refreshStudentsForSemester(),
        refreshVersions(),
      ])
      noBidResults.value = result.noBidPlacements
      lastSkillTieBreak.value = result.skillTieBreak ?? null
      generated.value = true
    } catch (e: any) {
      generateError.value = e?.data?.message ?? e?.message ?? 'Team generation failed.'
    } finally {
      generating.value = false
    }
  }

  // Opening Manage Teams on a day that has bids but no students on any team yet
  // builds the teams straight away with the settings above. A day that already
  // has students on a team (even just locked 3200s) is left alone, so this never
  // undoes anyone's work. Each semester/day is tried once per visit, so a failed
  // run shows its error instead of retrying in a loop. Waits for both fetches to
  // finish so it never acts on the previous semester's data.
  // ⚙ Team settings popup. Regenerate closes it so the board, and the
  // "Teams generated" notice above it, are in view while the new teams come in.
  const settingsOpen = ref(false)
  function regenerate() {
    settingsOpen.value = false
    generateTeams()
  }

  // ── Versions (the VL button) ─────────────────────────────────────────────────
  // The board is always the version being worked on, and every move saves as it
  // happens. Each Generate saves its teams as a version on its own; "Save as
  // Version N" bookmarks hand edits. Going back with unsaved changes asks whether
  // to save them or throw them away; Regenerate saves the board first.
  const versionList = ref<TeamVersionList | null>(null)
  const versionBusy = ref(false)
  const versionError = ref<string | null>(null)

  // A refresh can open straight on a semester (see "Keep your place"), so this first
  // runs during server rendering — useRequestFetch passes the login cookie along.
  const requestFetch = useRequestFetch()
  // Only the newest request may fill the list, so a slow answer for the day you just
  // left can't show that day's versions on this one.
  let versionsRequest = 0
  async function refreshVersions() {
    const request = ++versionsRequest
    if (!semesterId.value) return (versionList.value = null)
    const list = await requestFetch<TeamVersionList>('/api/team-formation/versions', {
      query: { semesterId: semesterId.value, meetingDay: meetingDay.value },
    })
    if (request === versionsRequest) versionList.value = list
  }
  async function refreshVersionsQuietly() {
    try {
      await refreshVersions()
    } catch (e: any) {
      versionError.value = e?.data?.message ?? e?.message ?? 'Failed to load the versions.'
    }
  }
  watch([semesterId, meetingDay], refreshVersionsQuietly, { immediate: true })
  // Every move, swap and lock reloads the teams, so check again whether the board
  // still matches a saved version; otherwise Save stays off after an edit.
  watch(projectsForSemester, refreshVersionsQuietly)

  async function saveVersion() {
    versionBusy.value = true
    versionError.value = null
    try {
      await $fetch('/api/team-formation/versions', {
        method: 'POST',
        body: {
          semesterId: semesterId.value,
          meetingDay: meetingDay.value,
          note: newVersionNote.value,
        },
      })
      newVersionNote.value = ''
      await refreshVersions()
    } catch (e: any) {
      versionError.value = e?.data?.message ?? e?.message ?? 'Failed to save the version.'
    } finally {
      versionBusy.value = false
    }
  }

  // Going back with unsaved changes asks first: save them as a version, or throw
  // them away. With nothing unsaved, it just goes back.
  const goBackTarget = ref<TeamVersionRead | null>(null)

  async function restoreVersion(version: TeamVersionRead) {
    versionError.value = null
    try {
      await refreshVersions()
    } catch (e: any) {
      versionError.value = e?.data?.message ?? e?.message ?? 'Failed to load the versions.'
      return
    }
    if (!boardIsSaved.value && dayHasStudents.value) {
      goBackTarget.value = version
      return
    }
    await goBack(version, false)
  }

  async function goBack(version: TeamVersionRead, saveFirst: boolean) {
    goBackTarget.value = null
    versionBusy.value = true
    versionError.value = null
    try {
      await $fetch('/api/team-formation/versions/restore', {
        method: 'POST',
        body: { id: version.id, saveFirst },
      })
      generated.value = false
      noBidResults.value = []
      await Promise.all([
        refreshVersions(),
        refreshProjectsForSemester(),
        refreshAllProjects(),
        refreshStudentsForSemester(),
      ])
    } catch (e: any) {
      versionError.value = e?.data?.message ?? e?.message ?? 'Failed to go back to that version.'
    } finally {
      versionBusy.value = false
    }
  }

  // One version per day can be final: making it final puts it on the board with
  // every team locked, so they all become projects. "Not final" puts back the
  // locks that version had (see teamVersionService.markFinal).
  async function setFinal(version: TeamVersionRead, final: boolean) {
    const ok = await confirm(
      final
        ? {
            title: `Make Version ${version.number} final?`,
            description: version.matchesBoard
              ? 'Every team is locked, so they all become projects.'
              : `Version ${version.number} goes on the board and every team is locked, so they all become projects. The board is saved as a version first.`,
            confirmLabel: 'Make final',
            confirmColor: 'success',
          }
        : {
            title: `Version ${version.number} not final?`,
            description: 'Teams go back to the locks they had before it was made final.',
            confirmLabel: 'Not final',
            confirmColor: 'neutral',
          }
    )
    if (!ok) return
    versionBusy.value = true
    versionError.value = null
    try {
      await $fetch('/api/team-formation/versions/final', {
        method: 'POST',
        body: { id: version.id, final },
      })
      generated.value = false
      noBidResults.value = []
      workbenchTeamIds.value = []
      await Promise.all([
        refreshVersions(),
        refreshProjectsForSemester(),
        refreshAllProjects(),
        refreshStudentsForSemester(),
      ])
    } catch (e: any) {
      versionError.value = e?.data?.message ?? e?.message ?? 'Failed to update the final version.'
    } finally {
      versionBusy.value = false
    }
  }

  // Finalize step buttons. Making the board final saves it as a version first when it isn't
  // one yet (so it can always be undone), then reuses setFinal for the confirm + lock.
  async function finalizeBoard() {
    if (!boardIsSaved.value) {
      await saveVersion()
      if (versionError.value) return
    }
    const version = versionList.value?.versions.find((v) => v.matchesBoard)
    if (version) await setFinal(version, true)
  }
  // Finalize's "Show" / "Open teams": go back to Manage Teams with just those teams on the Workbench.
  function openTeamsFromFinalize(teamIds: string[]) {
    workbenchTeamIds.value = teamIds
    activeSection.value = MANAGE_STEP
  }
  async function undoFinalBoard() {
    const version = versionList.value?.versions.find((v) => v.isFinal && v.matchesBoard)
    if (version) await setFinal(version, false)
  }

  // The version history window: save the board with an optional description,
  // rename saved versions, and go back to one.
  const versionsOpen = ref(false)
  const newVersionNote = ref('')
  const editingVersionId = ref<string | null>(null)
  const editingNote = ref('')

  // The version the board is on: a saved one when the board matches it exactly
  // (e.g. right after going back, or a Regenerate that changed nothing), otherwise
  // the unsaved working version.
  const boardVersion = computed(
    () =>
      versionList.value?.versions.find((v) => v.matchesBoard)?.number ??
      versionList.value?.working ??
      1
  )
  const boardIsSaved = computed(() => !!versionList.value?.versions.some((v) => v.matchesBoard))
  const boardIsFinal = computed(
    () => !!versionList.value?.versions.some((v) => v.matchesBoard && v.isFinal)
  )

  // The saved version the board last matched, so after an edit the toolbar can
  // say "Version 3 · edited". Falls back to the newest saved version.
  const baseVersion = ref<number | null>(null)
  watch(versionList, (list) => {
    const match = list?.versions.find((v) => v.matchesBoard)
    if (match) baseVersion.value = match.number
  })
  watch([semesterId, meetingDay], () => (baseVersion.value = null))
  // That version's row: what "moved since Version 3" on the board is measured from.
  const compareVersion = computed(() => {
    const versions = versionList.value?.versions ?? []
    return versions.find((v) => v.number === baseVersion.value) ?? versions[0] ?? null
  })
  const versionButtonLabel = computed(() => {
    if (boardIsFinal.value) return `Version ${boardVersion.value} · Final`
    if (boardIsSaved.value || !versionList.value?.versions.length || !dayHasStudents.value)
      return `Version ${boardVersion.value}`
    return `Version ${baseVersion.value ?? versionList.value.versions[0]!.number} · edited`
  })

  function startDescribe(version: TeamVersionRead) {
    editingVersionId.value = version.id
    editingNote.value = version.note
  }

  async function describeVersion() {
    const id = editingVersionId.value
    const note = editingNote.value.trim()
    editingVersionId.value = null
    if (!id || !note) return
    versionError.value = null
    try {
      await $fetch(`/api/team-formation/versions/${id}`, { method: 'PATCH', body: { note } })
      await refreshVersions()
    } catch (e: any) {
      versionError.value = e?.data?.message ?? e?.message ?? 'Failed to save the description.'
    }
  }

  async function deleteVersion(version: TeamVersionRead) {
    const ok = await confirm({
      title: `Delete Version ${version.number}?`,
      description: version.matchesBoard
        ? 'The board stays as it is. It just stops being saved as this version.'
        : "This can't be undone.",
      confirmLabel: 'Delete',
    })
    if (!ok) return
    versionError.value = null
    try {
      await $fetch(`/api/team-formation/versions/${version.id}`, { method: 'DELETE' })
      await refreshVersions()
    } catch (e: any) {
      versionError.value = e?.data?.message ?? e?.message ?? 'Failed to delete the version.'
    }
  }

  function formatVersionTime(date: string | Date) {
    return new Date(date).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
  }

  const autoGenerated = reactive(new Set<string>())
  const autoGenerating = ref(false)
  const dayHasStudents = computed(() =>
    teamsForDay.value.some((t) => membershipsForTeam(t.id).length > 0)
  )
  watch(
    () =>
      activeSection.value === 3 &&
      projectsStatus.value === 'success' &&
      studentsStatus.value === 'success' &&
      canGenerate.value &&
      bidCountForDay.value > 0 &&
      !dayHasStudents.value &&
      !generating.value &&
      !autoGenerated.has(`${semesterId.value}:${meetingDay.value}`),
    async (shouldRun) => {
      if (!shouldRun) return
      autoGenerated.add(`${semesterId.value}:${meetingDay.value}`)
      autoGenerating.value = true
      await generateTeams()
      autoGenerating.value = false
    },
    { immediate: true }
  )

  // ── Arrange teams (the board) ────────────────────────────────────────────────
  // Every team for the semester/day is a square in one grid. Staff set the teams
  // they want to work on aside into the Workbench above it, where those teams sit
  // side by side at full size and students can be dragged between them. Each
  // student shows their rank for the team they're on, and while one is being
  // dragged every Workbench team shows that student's rank for it, so the best
  // drop is visible before letting go. The Workbench itself is only this page's
  // view — nothing is saved until a student actually moves or a team is locked.
  // Locked teams can't take part in moves, so locking one sends it back to the
  // grid, where locked squares sort last. Reads straight from the database rows,
  // so it works with or without a Generate Teams run this visit.

  type BoardDrag =
    | { kind: 'team'; teamId: string }
    | { kind: 'student'; studentId: string; fromTeamId: string }

  // Restored from the URL (?bench=id,id) so a refresh brings the same teams back up.
  const workbenchTeamIds = ref<string[]>(queryText(route.query.bench)?.split(',') ?? [])
  watch([semesterId, meetingDay], () => (workbenchTeamIds.value = []))

  // ── Keep your place ──────────────────────────────────────────────────────────
  // Board moves already save as they happen; this writes the view itself back to
  // the URL (replace, so Back in the browser isn't filled with every click). The
  // day and the Workbench teams only matter on Manage Teams, so they're left off
  // elsewhere. Together with the saved moves, a refresh mid-edit loses nothing.
  const URL_KEYS = ['semester', 'step', 'day', 'bench']
  watch(
    [semesterId, activeSection, meetingDay, workbenchTeamIds],
    () => {
      const query = { ...route.query }
      for (const k of URL_KEYS) delete query[k]
      if (semesterId.value) {
        query.semester = semesterId.value
        const step = STEP_KEYS[activeSection.value - 1]
        if (step) query.step = step
        if (activeSection.value >= MANAGE_STEP) {
          query.day = meetingDay.value.toLowerCase()
          if (activeSection.value === MANAGE_STEP && workbenchTeamIds.value.length)
            query.bench = workbenchTeamIds.value.join(',')
        }
      }
      const same = URL_KEYS.every((k) => query[k] === route.query[k])
      if (!same) router.replace({ query })
    },
    { immediate: true }
  )

  const boardDrag = ref<BoardDrag | null>(null)
  // 'workbench', 'grid', or the id of the Workbench team under the pointer.
  const boardDropTarget = ref<string | null>(null)
  const boardBusy = ref(false)
  // Clicked while another change is saving: wait for it rather than dropping the click.
  async function boardIdle() {
    while (boardBusy.value) await new Promise((resolve) => setTimeout(resolve, 50))
  }
  const boardError = ref<string | null>(null)

  function onWorkbench(teamId: string) {
    return workbenchTeamIds.value.includes(teamId)
  }

  const workbenchTeams = computed(() =>
    workbenchTeamIds.value.flatMap((id) => teamsForDay.value.filter((t) => t.id === id))
  )
  // Spotlight: with one student clicked, the teams they ranked move to the front
  // of All teams in their order (1st choice first) and the rest fade back.
  const spotlightRanks = computed(() => {
    if (comparePicks.value.length !== 1) return null
    const student = studentById.value.get(comparePicks.value[0]!.studentId)
    return new Map(bidChoicesFor(student).map((c) => [c.projectId, c.rank]))
  })
  const gridTeams = computed(() => {
    const rankOf = (projectId: string) => spotlightRanks.value?.get(projectId) ?? Infinity
    return teamsForDay.value
      .filter((t) => !onWorkbench(t.id))
      .sort(
        (a, b) =>
          rankOf(a.projectId) - rankOf(b.projectId) ||
          Number(isTeamLocked(a.id)) - Number(isTeamLocked(b.id))
      )
  })

  // ── Search (⌘K) ─────────────────────────────────────────────────────────────
  // A quick finder like Obsidian's: fuzzy-match any team or student on this day.
  // Picking a team brings it up to the Workbench; picking a student also selects
  // them, so their preferences bar and spotlight show at once. Locked teams can't
  // go on the Workbench, so their card is scrolled to and flashed instead.
  const searchOpen = ref(false)
  const workbenchEl = ref<HTMLElement | null>(null)
  const flashTeamId = ref<string | null>(null)

  defineShortcuts({
    meta_k: () => {
      if (activeSection.value === 3 && dayHasStudents.value) searchOpen.value = !searchOpen.value
    },
  })

  function showTeam(teamId: string) {
    searchOpen.value = false
    if (isTeamLocked(teamId)) {
      flashTeamId.value = teamId
      nextTick(() =>
        document
          .getElementById(`team-card-${teamId}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      )
      setTimeout(() => flashTeamId.value === teamId && (flashTeamId.value = null), 1600)
      return
    }
    setAside(teamId)
    nextTick(() => workbenchEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  function showStudent(studentId: string, teamId: string) {
    showTeam(teamId)
    if (!isTeamLocked(teamId)) comparePicks.value = [{ studentId, teamId }]
  }

  // Obsidian-style matching: the typed letters must appear in order, gaps allowed
  // ("lthr" finds "Leather"). Hits at the start of a word, and runs of letters in a
  // row, score higher, so the most likely result comes first. Null means no match.
  const searchTerm = ref('')
  watch(searchOpen, (open) => open && (searchTerm.value = ''))
  function fuzzyScore(query: string, text: string): number | null {
    const q = query.toLowerCase().replace(/\s+/g, '')
    const t = text.toLowerCase()
    let from = 0
    let prev = -2
    let score = 0
    for (const ch of q) {
      const i = t.indexOf(ch, from)
      if (i < 0) return null
      score += 1
      if (i === prev + 1) score += 3
      if (i === 0) score += 5
      else if (/[\s\-(.]/.test(t[i - 1]!)) score += 2
      prev = i
      from = i + 1
    }
    return score - t.length * 0.01
  }

  type SearchItem = CommandPaletteItem & { keys: string[] }
  function topMatches(items: SearchItem[], limit: number) {
    const query = searchTerm.value.trim()
    if (!query) return { items: items.slice(0, limit), best: 0 }
    const ranked = items
      .map((item) => ({
        item,
        score: Math.max(...item.keys.map((k) => fuzzyScore(query, k) ?? -Infinity)),
      }))
      .filter((r) => r.score > -Infinity)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
    return { items: ranked.map((r) => r.item), best: ranked[0]?.score ?? -Infinity }
  }

  const searchTeams = computed<SearchItem[]>(() =>
    teamsForDay.value.map((t) => ({
        label: t.projectName,
        suffix: `${isTeamLocked(t.id) ? 'Project · ' : ''}${membershipsForTeam(t.id).length} students`,
        icon: isTeamLocked(t.id) ? 'i-heroicons-lock-closed' : 'i-heroicons-squares-2x2',
        keys: [t.projectName],
        onSelect: () => showTeam(t.id),
      }))
  )
  const searchStudents = computed<SearchItem[]>(() =>
    teamsForDay.value.flatMap((t) =>
      membershipsForTeam(t.id).map((m) => ({
        label: `${m.Student.firstName} ${m.Student.lastName}`,
        suffix: t.projectName,
        icon: 'i-heroicons-user',
        keys: [`${m.Student.firstName} ${m.Student.lastName}`, m.Student.netID ?? ''],
        onSelect: () => showStudent(m.studentId, t.id),
      }))
    )
  )
  // The section holding the best match goes first, so Enter picks the likeliest
  // result. ignoreFilter: the palette's own matching is off; topMatches does it.
  const searchGroups = computed<CommandPaletteGroup<CommandPaletteItem>[]>(() => {
    const teams = topMatches(searchTeams.value, 6)
    const students = searchTerm.value.trim()
      ? topMatches(searchStudents.value, 8)
      : { items: [], best: -Infinity }
    return [
      { id: 'teams', label: 'Teams', ignoreFilter: true, ...teams },
      { id: 'students', label: 'Students', ignoreFilter: true, ...students },
    ]
      .filter((g) => g.items.length)
      .sort((a, b) => b.best - a.best)
  })

  // A pill in the preferences bar brings that choice's team up to the Workbench.
  function bringUpProject(projectId: string) {
    const team = teamsForDay.value.find((t) => t.projectId === projectId)
    if (team) setAside(team.id)
  }

  function setAside(teamId: string) {
    if (isTeamLocked(teamId) || onWorkbench(teamId)) return
    workbenchTeamIds.value = [...workbenchTeamIds.value, teamId]
  }

  function putBack(teamId: string) {
    workbenchTeamIds.value = workbenchTeamIds.value.filter((id) => id !== teamId)
  }

  async function lockFromBoard(teamId: string, locked: boolean) {
    await toggleTeamLock(teamId, locked)
    if (locked && !teamLockError.value) putBack(teamId)
  }

  // One student's padlock on the Workbench, for anyone, 3200 or not. Generate Teams
  // leaves a locked student where they are. Both ways go through the lock route
  // with their current team, so unlocking keeps them on it. Locking the last open student locks the whole team, which then
  // goes back to the grid like the team Lock button.
  const lockingStudentKey = ref<string | null>(null)
  async function toggleStudentLock(studentId: string, fromTeamId: string, locked: boolean) {
    await boardIdle()
    // A move that was saving when the padlock was clicked may have put them elsewhere.
    const teamId = teamsForDay.value.find((t) => membershipOn(studentId, t.id))?.id ?? fromTeamId
    lockingStudentKey.value = studentId
    // No moves until the page has caught up with the lock.
    boardBusy.value = true
    teamLockError.value = null
    try {
      await $fetch('/api/team-formation/lock', {
        method: 'POST',
        body: { teamId, studentId, locked, replaceLocked: true, inPlace: true },
      })
      await Promise.all([refreshProjectsForSemester(), refreshStudentsForSemester()])
      if (isTeamLocked(teamId)) putBack(teamId)
    } catch (e: any) {
      teamLockError.value = e?.data?.message ?? e?.message ?? 'Failed to update student lock.'
    } finally {
      lockingStudentKey.value = null
      boardBusy.value = false
    }
  }

  const studentById = computed(() => new Map(studentsForSemester.value.map((s) => [s.id, s])))

  function boardRank(studentId: string, projectId: string) {
    return bidChoicesFor(studentById.value.get(studentId)).find((c) => c.projectId === projectId)
      ?.rank
  }

  function boardIs3200(studentId: string) {
    const enrollment = studentById.value
      .get(studentId)
      ?.Enrollments.find((e) => e.semesterId === semesterId.value)
    return enrollment?.class === 'EPCS_3200'
  }

  function boardIsNoBid(studentId: string) {
    return isNoBid(studentById.value.get(studentId))
  }

  function boardCount3200(teamId: string) {
    return membershipsForTeam(teamId).filter((m) => boardIs3200(m.studentId)).length
  }

  // 3200 view: the cards in All teams list only their 3200 students, with a count
  // of everyone else, so the whole board can be scanned for 3200 coverage at once.
  // The Workbench keeps full rosters, since that's where students get moved.
  const only3200 = ref(false)
  function cardMembers(teamId: string, projectId: string) {
    const members = membershipsForTeam(teamId)
    if (only3200.value) return members.filter((m) => boardIs3200(m.studentId))
    if (notTop3.value) return members.filter((m) => isOffChoice(m.studentId, projectId))
    return members
  }

  // "Not top 3" view (mentor's idea): the cards list only students who aren't on
  // one of their top three picks (4th or lower, unranked, or no bid), and cards
  // with none of them fade back. Works like the 3200 view; only one is on at a time.
  const notTop3 = ref(false)
  function isOffChoice(studentId: string, projectId: string) {
    const rank = boardRank(studentId, projectId)
    return !rank || rank > 3
  }
  function offChoiceCountFor(team: { id: string; projectId: string }) {
    return membershipsForTeam(team.id).filter((m) => isOffChoice(m.studentId, team.projectId))
      .length
  }
  const offChoiceCount = computed(() =>
    teamsForDay.value.reduce((sum, t) => sum + offChoiceCountFor(t), 0)
  )
  function toggleCardView(view: '3200' | 'top3') {
    only3200.value = view === '3200' && !only3200.value
    notTop3.value = view === 'top3' && !notTop3.value
  }

  // Card warnings (mentor's idea): a team that's too small, too big, or short on
  // 3200s gets a ⚠ with the reasons. An empty team is a project nobody is on, so
  // it isn't flagged.
  function teamWarnings(teamId: string) {
    const size = membershipsForTeam(teamId).length
    if (!size) return []
    const warnings: string[] = []
    if (size < config.min_team_size) warnings.push(`Too small: ${size} of at least ${config.min_team_size}`)
    if (size > config.max_team_size) warnings.push(`Too big: ${size}, max ${config.max_team_size}`)
    const count3200 = boardCount3200(teamId)
    if (!count3200) warnings.push('No 3200 student')
    else if (count3200 < minUpperclassPerProject.value)
      warnings.push(`Only ${count3200} × 3200, needs ${minUpperclassPerProject.value}`)
    return warnings
  }
  function sizeWarn(teamId: string) {
    const size = membershipsForTeam(teamId).length
    return size > 0 && (size < config.min_team_size || size > config.max_team_size)
  }
  function warn3200(teamId: string) {
    return membershipsForTeam(teamId).length > 0 && boardCount3200(teamId) < minUpperclassPerProject.value
  }
  const warnedTeamCount = computed(() => teamsForDay.value.filter((t) => teamWarnings(t.id).length).length)

  function rankText(rank: number | undefined) {
    return rank ? ordinal(rank) : 'not ranked'
  }

  // Rank colour says how good a fit is: blue for 1st/2nd, amber for 3rd, grey for
  // anything lower or unranked. Red and green are kept for lock status (red locked,
  // green unlocked), so the two never read as the same thing.
  // Pick text on the team cards: 1st and 2nd stay quiet, so only the weak fits
  // (3rd in amber, lower or unranked in red) catch the eye.
  function pickTone(rank: number | undefined) {
    if (rank && rank <= 2) return 'text-gray-500 dark:text-gray-400'
    if (rank === 3) return 'text-warning'
    return 'font-medium text-error'
  }

  function rankColor(rank: number | undefined) {
    if (rank && rank <= 2) return 'info'
    if (rank === 3) return 'warning'
    return 'neutral'
  }

  // The student's full ranking, with Workbench teams flagged so staff can see at a
  // glance which of their preferences are actually on the table right now.
  function boardChoiceList(studentId: string) {
    const student = studentById.value.get(studentId)
    if (!student) return []
    const workbenchProjectIds = new Set(workbenchTeams.value.map((t) => t.projectId))
    return bidChoicesFor(student)
      .sort((a, b) => a.rank - b.rank)
      .map((c) => ({
        rank: c.rank,
        name: allProjects.value.find((p) => p.id === c.projectId)?.name ?? 'Unknown project',
        onWorkbench: workbenchProjectIds.has(c.projectId),
      }))
  }

  function onBoardDragStart(event: DragEvent, drag: BoardDrag) {
    if (boardBusy.value) {
      event.preventDefault()
      return
    }
    boardDrag.value = drag
    boardError.value = null
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move'
      // Firefox won't start a drag without some data set.
      event.dataTransfer.setData('text/plain', drag.kind === 'team' ? drag.teamId : drag.studentId)
    }
  }

  function onBoardDragEnd() {
    boardDrag.value = null
    boardDropTarget.value = null
  }

  // A team square can be dropped on the Workbench (set aside) or back on the grid.
  function canDropTeamOn(area: 'workbench' | 'grid') {
    const drag = boardDrag.value
    if (drag?.kind !== 'team') return false
    return area === 'workbench' ? !onWorkbench(drag.teamId) : onWorkbench(drag.teamId)
  }

  function canDropStudentOn(teamId: string) {
    const drag = boardDrag.value
    return (
      drag?.kind === 'student' &&
      drag.fromTeamId !== teamId &&
      onWorkbench(teamId) &&
      !isTeamLocked(teamId)
    )
  }

  function onAreaDragOver(event: DragEvent, area: 'workbench' | 'grid') {
    if (!canDropTeamOn(area)) return
    event.preventDefault()
    boardDropTarget.value = area
  }

  function onAreaDrop(area: 'workbench' | 'grid') {
    const drag = boardDrag.value
    onBoardDragEnd()
    if (drag?.kind !== 'team') return
    if (area === 'workbench') setAside(drag.teamId)
    else putBack(drag.teamId)
  }

  function onTeamDragOver(event: DragEvent, teamId: string) {
    if (!canDropStudentOn(teamId)) return
    event.preventDefault()
    event.stopPropagation()
    boardDropTarget.value = teamId
  }

  async function onTeamDrop(teamId: string) {
    const drag = boardDrag.value
    onBoardDragEnd()
    if (drag?.kind !== 'student' || drag.fromTeamId === teamId) return
    await requestMove(drag.studentId, drag.fromTeamId, teamId)
  }

  // Keeps whatever lock state the student already had — a locked 3200 stays locked,
  // just in the new team; everyone else stays free for the next Generate Teams run.
  function moveStudentOnBoard(studentId: string, toTeamId: string) {
    return saveBoardChange('Failed to move student.', '/api/team-formation/lock', {
      teamId: toTeamId,
      studentId,
      keepLock: true,
      replaceLocked: true,
    })
  }

  // Both students or neither, in one save (swap.post.ts).
  function swapStudentsOnBoard(
    a: { studentId: string; teamId: string },
    b: { studentId: string; teamId: string }
  ) {
    return saveBoardChange('Failed to swap students.', '/api/team-formation/swap', { a, b })
  }

  // Whether it saved. An error stays up until the next change is tried.
  async function saveBoardChange(failed: string, url: string, body: object): Promise<boolean> {
    boardBusy.value = true
    boardError.value = null
    try {
      await $fetch(url, { method: 'POST', body })
      await Promise.all([refreshProjectsForSemester(), refreshStudentsForSemester()])
      return true
    } catch (e: any) {
      boardError.value = e?.data?.message ?? e?.message ?? failed
      return false
    } finally {
      boardBusy.value = false
    }
  }

  function majorOf(studentId: string) {
    return (
      studentById.value
        .get(studentId)
        ?.Enrollments.find((e) => e.semesterId === semesterId.value)?.major || 'Major not listed'
    )
  }

  function studentName(studentId: string) {
    const student = studentById.value.get(studentId)
    return student ? `${student.firstName} ${student.lastName}` : 'Unknown student'
  }

  // ── Compare and swap on the Workbench ────────────────────────────────────────
  // Click a student on a Workbench card to select them: the compare bar shows
  // their major, full ranking, and what moving to each other Workbench team would
  // mean for them. Click a student on a different Workbench team to preview a
  // swap: both students' before → after ranks, majors and rankings side by side.
  // Plain warnings appear when a change puts someone on a lower-ranked team or
  // breaks a size or 3200 rule, but they never block: the decision is staff's,
  // and nothing is saved until they confirm. With exactly two teams on the
  // Workbench, every row also shows the student's rank for the other one.

  interface ComparePick {
    studentId: string
    teamId: string
  }
  const comparePicks = ref<ComparePick[]>([])
  watch([semesterId, meetingDay], () => (comparePicks.value = []))
  // Forget a pick once its team leaves the Workbench or the student leaves it.
  watch([workbenchTeamIds, projectsForSemester], () => {
    comparePicks.value = comparePicks.value.filter(
      (p) =>
        onWorkbench(p.teamId) &&
        membershipsForTeam(p.teamId).some((m) => m.studentId === p.studentId)
    )
  })

  function isPicked(studentId: string) {
    return comparePicks.value.some((p) => p.studentId === studentId)
  }

  function pickForCompare(studentId: string, teamId: string) {
    if (isPicked(studentId)) {
      comparePicks.value = comparePicks.value.filter((p) => p.studentId !== studentId)
      return
    }
    // One pick per team: picking someone else on the same team replaces them.
    const others = comparePicks.value.filter((p) => p.teamId !== teamId)
    comparePicks.value = [...others, { studentId, teamId }].slice(-2)
  }

  function teamById(teamId: string) {
    return teamsForDay.value.find((t) => t.id === teamId)
  }

  // ── Workbench table ──────────────────────────────────────────────────────────
  // The mentor's layout: one column per Workbench project, one row per student,
  // students grouped top to bottom by the project they're on. Each project has its
  // own colour, on its column header and its group of rows. A cell is that student's
  // pick for that column's project, coloured by how much they want it (PICK_LEVELS),
  // with a pin where they are now and ↑ on a project they'd rather have.
  // Clicking a cell, or dragging a row onto a column, moves them (see requestMove).

  // Spelled out in full so Tailwind keeps every class. Left out on purpose: the
  // PICK_LEVELS colours and blue (the app's accent), so a project's colour never reads
  // as one of those. The ones nearest to them come last.
  const TEAM_COLORS = [
    { dot: 'bg-violet-500', bar: 'border-violet-500', tint: 'bg-violet-50 dark:bg-violet-400/10', text: 'text-violet-700 dark:text-violet-300' },
    { dot: 'bg-pink-500', bar: 'border-pink-500', tint: 'bg-pink-50 dark:bg-pink-400/10', text: 'text-pink-700 dark:text-pink-300' },
    { dot: 'bg-stone-500', bar: 'border-stone-500', tint: 'bg-stone-50 dark:bg-stone-400/10', text: 'text-stone-700 dark:text-stone-300' },
    { dot: 'bg-cyan-500', bar: 'border-cyan-500', tint: 'bg-cyan-50 dark:bg-cyan-400/10', text: 'text-cyan-700 dark:text-cyan-300' },
    { dot: 'bg-fuchsia-500', bar: 'border-fuchsia-500', tint: 'bg-fuchsia-50 dark:bg-fuchsia-400/10', text: 'text-fuchsia-700 dark:text-fuchsia-300' },
    { dot: 'bg-teal-500', bar: 'border-teal-500', tint: 'bg-teal-50 dark:bg-teal-400/10', text: 'text-teal-700 dark:text-teal-300' },
    { dot: 'bg-yellow-400', bar: 'border-yellow-400', tint: 'bg-yellow-50 dark:bg-yellow-300/10', text: 'text-yellow-800 dark:text-yellow-200' },
    { dot: 'bg-lime-500', bar: 'border-lime-500', tint: 'bg-lime-50 dark:bg-lime-400/10', text: 'text-lime-700 dark:text-lime-300' },
  ] as const

  // A team keeps its colour while it's on the Workbench, so putting another one
  // back doesn't recolour the rest. A new team takes the first free colour.
  const colorSlots = ref(new Map<string, number>())
  watch(
    workbenchTeamIds,
    (ids) => {
      const slots = new Map([...colorSlots.value].filter(([id]) => ids.includes(id)))
      for (const id of ids) {
        if (slots.has(id)) continue
        const used = new Set(slots.values())
        let slot = 0
        while (used.has(slot % TEAM_COLORS.length) && slot < TEAM_COLORS.length) slot++
        slots.set(id, slot % TEAM_COLORS.length)
      }
      colorSlots.value = slots
    },
    { immediate: true }
  )
  const NO_TEAM_COLOR = {
    dot: 'bg-gray-400',
    bar: 'border-gray-400',
    tint: 'bg-gray-50 dark:bg-gray-800',
    text: 'text-gray-700 dark:text-gray-300',
  } as const
  function teamColor(teamId: string) {
    const slot = colorSlots.value.get(teamId)
    return slot === undefined ? NO_TEAM_COLOR : TEAM_COLORS[slot]!
  }

  // Two ways to read the same rows (staff's choice, remembered): 'projects' is the
  // mentor's table, one column per Workbench project; 'students' is one column per
  // pick, so each row spells out that student's ranking in order.
  const workbenchView = useCookie<'projects' | 'students'>('workbench-view', {
    default: () => 'projects',
    maxAge: 60 * 60 * 24 * 365,
  })
  const WORKBENCH_VIEWS = [
    { label: 'By project', value: 'projects', icon: 'i-heroicons-table-cells' },
    { label: 'By student', value: 'students', icon: 'i-heroicons-list-bullet' },
  ]

  // How much a student wants a project: one colour scale for the whole board, the
  // same as Finalize. The rank is always written out too, never colour alone.
  const PICK_LEVELS = [
    {
      label: '1st pick',
      bar: 'bg-green-500',
      soft: 'bg-green-100 text-green-900 dark:bg-green-400/15 dark:text-green-200',
      solid: 'bg-green-700 text-white',
    },
    {
      label: '2nd pick',
      bar: 'bg-sky-500',
      soft: 'bg-sky-100 text-sky-900 dark:bg-sky-400/15 dark:text-sky-200',
      solid: 'bg-sky-700 text-white',
    },
    {
      label: '3rd pick',
      bar: 'bg-amber-400',
      soft: 'bg-amber-100 text-amber-900 dark:bg-amber-400/15 dark:text-amber-200',
      solid: 'bg-amber-400 text-amber-950 dark:bg-amber-500',
    },
    {
      label: '4th or lower',
      bar: 'bg-red-400',
      // Paler than the rest: half of By student is 4th to 6th picks.
      soft: 'bg-red-50 text-red-900 dark:bg-red-400/8 dark:text-red-200',
      solid: 'bg-red-700 text-white',
    },
    {
      label: 'Not picked',
      bar: 'bg-gray-400',
      soft: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200',
      solid: 'bg-gray-600 text-white',
    },
  ] as const
  function pickLevel(rank: number | undefined) {
    return PICK_LEVELS[pickLevelIndex(rank)]!
  }

  // The legend, with how many Workbench students sit at each level right now.
  const workbenchLevels = computed(() => {
    const ranks = workbenchTeams.value.flatMap((team) =>
      membershipsForTeam(team.id).map((m) => boardRank(m.studentId, team.projectId))
    )
    return PICK_LEVELS.map((level) => ({
      ...level,
      count: ranks.filter((r) => pickLevel(r) === level).length,
    }))
  })

  // By student: the day's team for each of their picks, in order.
  const pickColumns = computed(() =>
    Math.max(
      0,
      ...workbenchTeams.value.flatMap((team) =>
        membershipsForTeam(team.id).flatMap((m) =>
          bidChoicesFor(studentById.value.get(m.studentId)).map((c) => c.rank)
        )
      )
    )
  )
  // The full project name pops up on hover only when its column cuts it off.
  const fullNameTeamId = ref<string | null>(null)
  function showFullName(e: PointerEvent, teamId: string) {
    const el = e.currentTarget as HTMLElement
    fullNameTeamId.value = el.scrollWidth > el.clientWidth ? teamId : null
  }

  const workbenchColspan = computed(
    () => 1 + (workbenchView.value === 'projects' ? workbenchTeams.value.length : pickColumns.value)
  )
  const teamByProject = computed(() => new Map(teamsForDay.value.map((t) => [t.projectId, t])))
  function studentPicks(studentId: string, fromTeamId: string) {
    const choices = bidChoicesFor(studentById.value.get(studentId))
    const from = teamById(fromTeamId)
    return Array.from({ length: pickColumns.value }, (_, i) => {
      const rank = i + 1
      const choice = choices.find((c) => c.rank === rank)
      if (!choice) return { rank, name: null }
      const team = teamByProject.value.get(choice.projectId)
      const name =
        team?.projectName ??
        allProjects.value.find((p) => p.id === choice.projectId)?.name ??
        'Unknown project'
      const here = team?.id === fromTeamId
      const locked = !!team && isTeamLocked(team.id)
      const move = moveStyle(from && boardRank(studentId, from.projectId), rank)
      return {
        rank,
        name,
        team,
        here,
        locked,
        size: team ? membershipsForTeam(team.id).length : 0,
        title: here
          ? `On ${name} now (their ${ordinal(rank)})`
          : !team
            ? `${name} (their ${ordinal(rank)}) has no team this day`
            : locked
              ? `${name} (their ${ordinal(rank)}) is locked`
              : `Move to ${name}: their ${ordinal(rank)}. ${move.label}.`,
      }
    })
  }

  // Who has moved since the version this board came from, so a run of moves can be
  // read back as "this student went from here to there".
  const compareVersionId = computed(() => compareVersion.value?.id)
  const versionPlacements = ref<{ id: string; teams: Record<string, string> } | null>(null)
  watch(
    compareVersionId,
    async (id) => {
      versionPlacements.value = null
      if (!id) return
      const teams = await requestFetch<Record<string, string>>(
        `/api/team-formation/versions/${id}`
      ).catch(() => null)
      if (teams && compareVersionId.value === id) versionPlacements.value = { id, teams }
    },
    { immediate: true }
  )
  const movedFrom = computed(() => {
    const was = versionPlacements.value
    if (!was || was.id !== compareVersionId.value || boardIsSaved.value)
      return new Map<string, { from: DayTeam; to: DayTeam }>()
    const changes = placementChanges(
      was.teams,
      teamsForDay.value.map((t) => ({
        teamId: t.id,
        studentIds: membershipsForTeam(t.id).map((m) => m.studentId),
      }))
    )
    return new Map(
      [...changes].map(([id, { from, to }]) => [id, { from: teamById(from)!, to: teamById(to)! }])
    )
  })
  const boardMoves = computed(() =>
    [...movedFrom.value]
      .map(([studentId, { from, to }]) => {
        const before = boardRank(studentId, from.projectId)
        const after = boardRank(studentId, to.projectId)
        return { studentId, from, to, before, after, direction: moveDirection(before, after) }
      })
      .sort((a, b) => studentName(a.studentId).localeCompare(studentName(b.studentId)))
  )
  const boardMovesSummary = computed(() => {
    const count = (d: string) => boardMoves.value.filter((m) => m.direction === d).length
    return [
      [count('better'), 'on a higher pick'],
      [count('same'), 'no change'],
      [count('worse'), 'on a lower pick'],
    ]
      .filter(([n]) => n)
      .map(([n, text]) => `${n} ${text}`)
      .join(' · ')
  })
  const boardMovesOpen = ref(false)

  // Each Workbench project's students, best pick first, then by name, with one
  // cell per Workbench column.
  const workbenchGroups = computed(() =>
    workbenchTeams.value.map((team) => ({
      team,
      members: [...membershipsForTeam(team.id)]
        .sort(
          (a, b) =>
            (boardRank(a.studentId, team.projectId) ?? Infinity) -
              (boardRank(b.studentId, team.projectId) ?? Infinity) ||
            `${a.Student.firstName} ${a.Student.lastName}`.localeCompare(
              `${b.Student.firstName} ${b.Student.lastName}`
            )
        )
        .map((m) => ({
          m,
          cells: workbenchTeams.value.map((col) => ({
            col,
            ...workbenchCell(m.studentId, team.id, col),
          })),
        })),
    }))
  )

  // The "Proj" bar on each column header: how its students' picks break down.
  function pickMix(team: { id: string; projectId: string }) {
    const ranks = membershipsForTeam(team.id).map((m) => boardRank(m.studentId, team.projectId))
    return PICK_LEVELS.map((level) => ({
      ...level,
      count: ranks.filter((r) => pickLevel(r) === level).length,
    })).filter((level) => level.count)
  }
  function pickMixTitle(team: { id: string; projectId: string }) {
    const mix = pickMix(team)
    return mix.length ? mix.map((p) => `${p.label}: ${p.count}`).join(', ') : 'No students yet'
  }

  // Moves read "1st → 3rd ↓": their pick now, then their pick after the move.
  // Green ↑ when that's a higher pick, red ↓ when it's lower or not picked at all,
  // grey when it's the same.
  function pickText(rank: number | undefined) {
    return rank ? ordinal(rank) : "didn't pick"
  }

  const MOVE_STYLE = {
    better: { color: 'success', icon: 'i-heroicons-arrow-up', label: 'Happier there', text: 'text-success' },
    worse: { color: 'error', icon: 'i-heroicons-arrow-down', label: 'Less happy there', text: 'text-error' },
    same: { color: 'neutral', icon: 'i-heroicons-minus', label: 'Same either way', text: 'text-gray-500' },
  } as const

  function moveStyle(now: number | undefined, after: number | undefined) {
    return MOVE_STYLE[moveDirection(now, after)]
  }

  // One cell of the table: this student, that column's project.
  function workbenchCell(studentId: string, fromTeamId: string, column: DayTeam) {
    const from = teamById(fromTeamId)
    const rank = boardRank(studentId, column.projectId)
    const here = column.id === fromTeamId
    // A project they never picked is just "—": an arrow on every such cell would
    // drown out the moves that mean something.
    const style = rank ? moveStyle(from && boardRank(studentId, from.projectId), rank) : MOVE_STYLE.same
    return {
      here,
      rank,
      now: from && boardRank(studentId, from.projectId),
      text: rank ? ordinal(rank) : '—',
      style,
      title: here
        ? `On ${column.projectName} now (their ${rankText(rank)})`
        : rank
          ? `Move to ${column.projectName}: their ${rankText(rank)}. ${style.label}.`
          : `Move to ${column.projectName}: they didn't pick it.`,
    }
  }

  const moveModal = overlay.create(WorkbenchMoveModal)

  // Every Workbench move, click or drag, comes through here. A move that breaks no
  // rule happens right away with an Undo; one that does asks first. A lower pick
  // isn't a rule: the cell shows the pick, and the notice says what changed.
  async function requestMove(studentId: string, fromTeamId: string, toTeamId: string) {
    if (boardBusy.value || fromTeamId === toTeamId) return
    const from = teamById(fromTeamId)
    const to = teamById(toTeamId)
    if (!from || !to) return
    // A team whose every student is locked is final: adding someone would quietly unlock it.
    if (isTeamLocked(to.id)) {
      toast.add({
        title: `${to.projectName} is locked`,
        description: 'Unlock the team first to add someone to it.',
        color: 'warning',
      })
      return
    }
    if (ruleWarnings(studentId, from, to).length && !(await confirmMove(studentId, from, to))) return
    // A row that's gone from under the dialog (say, the day changed) isn't moved.
    if (boardBusy.value || !membershipOn(studentId, from.id)) return
    await moveWithUndo(studentId, from, to)
  }

  function confirmMove(studentId: string, from: DayTeam, to: DayTeam) {
    const before = boardRank(studentId, from.projectId)
    const after = boardRank(studentId, to.projectId)
    return moveModal.open({
      studentName: studentName(studentId),
      fromName: from.projectName,
      toName: to.projectName,
      fromDot: teamColor(from.id).dot,
      toDot: teamColor(to.id).dot,
      before: pickText(before),
      after: pickText(after),
      direction: moveDirection(before, after),
      warnings: ruleWarnings(studentId, from, to),
    }).result
  }

  function membershipOn(studentId: string, teamId: string) {
    return membershipsForTeam(teamId).find((m) => m.studentId === studentId)
  }

  const toast = useToast()
  // One open Undo notice per student, so an older one can't linger after a newer move.
  const undoToasts = new Map<string, string | number>()
  function closeUndoToast(studentId: string) {
    const id = undoToasts.get(studentId)
    if (id !== undefined) toast.remove(id)
    undoToasts.delete(studentId)
  }
  function closeUndoToasts() {
    for (const studentId of [...undoToasts.keys()]) closeUndoToast(studentId)
  }
  watch([semesterId, meetingDay], closeUndoToasts)
  onBeforeUnmount(closeUndoToasts)

  async function moveWithUndo(studentId: string, from: DayTeam, to: DayTeam) {
    const before = boardRank(studentId, from.projectId)
    const after = boardRank(studentId, to.projectId)
    closeUndoToast(studentId)
    if (!(await moveStudentOnBoard(studentId, to.id))) return
    // Moved off the Workbench (By student): bring that team up too, so they stay in view.
    if (onWorkbench(from.id)) setAside(to.id)
    comparePicks.value = comparePicks.value.filter((p) => p.studentId !== studentId)
    focusWorkbenchRow(studentId)

    // Every placement gets a new membership id, so a match means nothing (another
    // move, a lock, Generate, a restored version) has touched this one since.
    const placed = membershipOn(studentId, to.id)
    if (!placed) return
    const fromWasLocked = isTeamLocked(from.id)
    const style = moveStyle(before, after)
    const { id } = toast.add({
      title: `Moved ${studentName(studentId)} to ${to.projectName}`,
      description: before || after ? `Their pick: ${pickText(before)} → ${pickText(after)}` : undefined,
      icon: style.icon,
      color: 'neutral',
      ui: { icon: style.text },
      duration: 10000,
      actions: [
        {
          label: 'Undo',
          icon: 'i-heroicons-arrow-uturn-left',
          color: 'neutral',
          variant: 'outline',
          onClick: () => undoMove(studentId, from.id, to.id, placed.id, fromWasLocked),
        },
      ],
    })
    undoToasts.set(studentId, id)
  }

  async function undoMove(
    studentId: string,
    fromTeamId: string,
    toTeamId: string,
    placedId: string,
    fromWasLocked: boolean
  ) {
    await boardIdle()
    closeUndoToast(studentId)
    const from = teamById(fromTeamId)
    const to = teamById(toTeamId)
    const now = membershipOn(studentId, toTeamId)
    if (!from || !to || now?.id !== placedId || (isTeamLocked(fromTeamId) && !fromWasLocked)) {
      toast.add({
        title: "Couldn't undo that move",
        description: `The board has changed since ${firstName(studentId)} was moved.`,
        color: 'warning',
      })
      return
    }
    if (!(await moveStudentOnBoard(studentId, fromTeamId))) return
    comparePicks.value = comparePicks.value.filter((p) => p.studentId !== studentId)
    focusWorkbenchRow(studentId)
    toast.add({
      title: `${studentName(studentId)} is back on ${from.projectName}`,
      color: 'neutral',
      duration: 3000,
    })
  }

  // The clicked cell is gone after a move, so keyboard focus would fall back to the
  // top of the page. Keep it on the student, wherever their row went.
  function focusWorkbenchRow(studentId: string) {
    nextTick(() => document.getElementById(`wb-${studentId}`)?.focus({ preventScroll: true }))
  }

  function firstName(studentId: string) {
    return studentById.value.get(studentId)?.firstName ?? 'This student'
  }

  function isLockedOn(studentId: string, teamId: string) {
    return !!membershipsForTeam(teamId).find((m) => m.studentId === studentId)?.locked
  }

  function worseOffWarning(studentId: string, from: DayTeam, to: DayTeam) {
    if (fitCost(studentId, to.projectId) <= fitCost(studentId, from.projectId)) return null
    return `${firstName(studentId)} would go from ${rankText(boardRank(studentId, from.projectId))} to ${rankText(boardRank(studentId, to.projectId))}`
  }

  // Team size, the 3200 range, and moving someone staff locked in place.
  function ruleWarnings(studentId: string, from: DayTeam, to: DayTeam) {
    return moveRuleWarnings(
      movingStudent(studentId, from.id),
      teamCounts(from),
      teamCounts(to),
      teamRules.value
    )
  }

  const teamRules = computed<TeamRules>(() => ({
    minSize: config.min_team_size,
    maxSize: config.max_team_size,
    min3200: minUpperclassPerProject.value,
    max3200: maxUpperclassPerProject.value,
  }))
  function teamCounts(team: DayTeam): TeamCounts {
    return {
      name: team.projectName,
      size: membershipsForTeam(team.id).length,
      count3200: boardCount3200(team.id),
    }
  }
  function movingStudent(studentId: string, teamId: string): MovingStudent {
    return {
      firstName: firstName(studentId),
      is3200: boardIs3200(studentId),
      locked: isLockedOn(studentId, teamId),
    }
  }

  // Two students on different teams picked: the swap, both sides.
  const swapPreview = computed(() => {
    if (comparePicks.value.length !== 2) return null
    const [a, b] = comparePicks.value as [ComparePick, ComparePick]
    const teamA = teamById(a.teamId)
    const teamB = teamById(b.teamId)
    if (!teamA || !teamB) return null

    const warnings: string[] = []
    const worseA = worseOffWarning(a.studentId, teamA, teamB)
    const worseB = worseOffWarning(b.studentId, teamB, teamA)
    if (worseA) warnings.push(worseA)
    if (worseB) warnings.push(worseB)
    warnings.push(
      ...swapRuleWarnings(
        movingStudent(a.studentId, a.teamId),
        movingStudent(b.studentId, b.teamId),
        teamCounts(teamA),
        teamCounts(teamB),
        teamRules.value
      )
    )

    const side = (p: ComparePick, from: DayTeam, to: DayTeam) => ({
      studentId: p.studentId,
      from,
      to,
      before: boardRank(p.studentId, from.projectId),
      after: boardRank(p.studentId, to.projectId),
    })
    return { a: side(a, teamA, teamB), b: side(b, teamB, teamA), warnings }
  })

  // Both a student's own ranking and which of the teams in play each choice is.
  function compareChoices(studentId: string, teamIds: string[]) {
    const projectIds = new Set(teamIds.flatMap((id) => teamById(id)?.projectId ?? []))
    return bidChoicesFor(studentById.value.get(studentId))
      .sort((a, b) => a.rank - b.rank)
      .map((c) => ({
        rank: c.rank,
        projectId: c.projectId,
        name: allProjects.value.find((p) => p.id === c.projectId)?.name ?? 'Unknown project',
        inPlay: projectIds.has(c.projectId),
      }))
  }

  // "Their Pref." from the whiteboard sketch: with exactly one student clicked, their
  // top four choices sit in a bar pinned under the toolbar, the one they're on now
  // marked, so their wishes stay in view while scrolling the board.
  const prefBar = computed(() => {
    if (comparePicks.value.length !== 1) return null
    const pick = comparePicks.value[0]!
    const student = studentById.value.get(pick.studentId)
    if (!student) return null
    const currentProjectId = teamById(pick.teamId)?.projectId
    return {
      name: `${student.firstName} ${student.lastName}`,
      choices: compareChoices(pick.studentId, workbenchTeamIds.value)
        .slice(0, 4)
        .map((c) => ({ ...c, current: c.projectId === currentProjectId })),
    }
  })

  async function confirmSwap() {
    const preview = swapPreview.value
    if (!preview) return
    const { a, b } = preview
    if (
      await swapStudentsOnBoard(
        { studentId: a.studentId, teamId: a.from.id },
        { studentId: b.studentId, teamId: b.from.id }
      )
    )
      comparePicks.value = []
  }

  // ── Improve one team ─────────────────────────────────────────────────────────
  // Staff pick a team ("Improve") and get, for each student on it, the best team
  // they ranked higher that they can actually get onto, across every team for the
  // day (not just the Workbench). The rule is that nobody ends up worse off:
  //   - a straight move when that team has room, this team stays at or above the
  //     minimum size, and the 3200 range holds on both sides;
  //   - otherwise a swap with someone on that team who ranks this team at least as
  //     high as where they are now, preferring whoever gains the most from it.
  // Locked students and locked teams are never touched. Applying a fix sets both
  // teams aside so the result is on the Workbench to look at. Recomputed from live
  // data, so the panel updates after every applied fix.

  type DayTeam = (typeof teamsForDay.value)[number]
  type TeamFix =
    | { kind: 'move'; to: DayTeam; rank: number; full: false }
    | {
        kind: 'swap'
        to: DayTeam
        rank: number
        full: boolean
        withStudentId: string
        // The partner's rank for where they are now, and for this team.
        withBefore: number | undefined
        withAfter: number | undefined
      }
  interface StudentReview {
    membershipId: string
    studentId: string
    locked: boolean
    rank: number | undefined
    fix: TeamFix | null
    // Why each team they ranked higher didn't work, best-ranked first. Only
    // filled in when there's no fix, so staff see the real reason instead of a
    // generic "no better team".
    blocked: { name: string; rank: number; reason: string }[]
  }

  const improveTeamId = ref<string | null>(null)
  const improvePanel = ref<HTMLElement | null>(null)
  watch([semesterId, meetingDay], () => (improveTeamId.value = null))

  const improveTeam = computed(() => teamsForDay.value.find((t) => t.id === improveTeamId.value))

  function openImprove(teamId: string) {
    improveTeamId.value = teamId
    nextTick(() => improvePanel.value?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  // Lower is better; an unranked team counts as one worse than their last choice.
  function fitCost(studentId: string, projectId: string) {
    return boardRank(studentId, projectId) ?? CHOICE_COLUMN_COUNT + 1
  }

  function fixFor(
    studentId: string,
    here: DayTeam
  ): { fix: TeamFix | null; blocked: StudentReview['blocked'] } {
    const hereCost = fitCost(studentId, here.projectId)
    const is3200 = boardIs3200(studentId)
    const size = (teamId: string) => membershipsForTeam(teamId).length
    const minSize = config.min_team_size
    const min3200 = minUpperclassPerProject.value
    const max3200 = maxUpperclassPerProject.value
    const choices = bidChoicesFor(studentById.value.get(studentId))
      .filter((c) => c.rank < hereCost)
      .sort((a, b) => a.rank - b.rank)
    const blocked: StudentReview['blocked'] = []
    const noTrade = 'nobody there would trade without losing out'

    for (const choice of choices) {
      const to = teamsForDay.value.find((t) => t.projectId === choice.projectId)
      const name =
        to?.projectName ??
        allProjects.value.find((p) => p.id === choice.projectId)?.name ??
        'Unknown project'
      if (!to) {
        blocked.push({ name, rank: choice.rank, reason: 'no team for it on this day' })
        continue
      }
      if (to.id === here.id) continue
      if (isTeamLocked(to.id)) {
        blocked.push({ name, rank: choice.rank, reason: 'that team is locked' })
        continue
      }

      // A straight move, unless one of these rules stops it.
      const full = size(to.id) >= config.max_team_size
      let moveBlocker: string | null = null
      if (full) moveBlocker = 'full'
      else if (size(here.id) <= minSize)
        moveBlocker = `this team would drop below ${minSize} members`
      else if (is3200 && boardCount3200(here.id) <= min3200)
        moveBlocker =
          min3200 === 1
            ? "they're this team's only 3200"
            : `this team would drop below ${min3200} 3200s`
      else if (is3200 && boardCount3200(to.id) >= max3200)
        moveBlocker = `that team already has ${max3200} 3200s`
      if (!moveBlocker) {
        return { fix: { kind: 'move', to, rank: choice.rank, full: false }, blocked: [] }
      }

      // Swap: someone on that team who is no worse off on this one.
      let best: { id: string; gain: number } | null = null
      for (const m of membershipsForTeam(to.id)) {
        if (m.locked) continue
        const gain = fitCost(m.studentId, to.projectId) - fitCost(m.studentId, here.projectId)
        if (gain < 0) continue
        const otherIs3200 = boardIs3200(m.studentId)
        if (is3200 !== otherIs3200) {
          const losing = is3200 ? here : to
          const gaining = is3200 ? to : here
          if (boardCount3200(losing.id) <= min3200) continue
          if (boardCount3200(gaining.id) >= max3200) continue
        }
        if (!best || gain > best.gain) best = { id: m.studentId, gain }
      }
      if (best) {
        return {
          fix: {
            kind: 'swap',
            to,
            rank: choice.rank,
            full,
            withStudentId: best.id,
            withBefore: boardRank(best.id, to.projectId),
            withAfter: boardRank(best.id, here.projectId),
          },
          blocked: [],
        }
      }
      blocked.push({ name, rank: choice.rank, reason: `${moveBlocker}, and ${noTrade}` })
    }
    return { fix: null, blocked }
  }

  const improveReview = computed<StudentReview[]>(() => {
    const here = improveTeam.value
    if (!here) return []
    return membershipsForTeam(here.id).map((m) => ({
      membershipId: m.id,
      studentId: m.studentId,
      locked: m.locked,
      rank: boardRank(m.studentId, here.projectId),
      ...(m.locked ? { fix: null, blocked: [] } : fixFor(m.studentId, here)),
    }))
  })

  async function applyFix(review: StudentReview) {
    const here = improveTeam.value
    const fix = review.fix
    if (!here || !fix) return
    setAside(here.id)
    setAside(fix.to.id)
    if (fix.kind === 'swap') {
      await swapStudentsOnBoard(
        { studentId: review.studentId, teamId: here.id },
        { studentId: fix.withStudentId, teamId: fix.to.id }
      )
    } else {
      await moveStudentOnBoard(review.studentId, fix.to.id)
    }
  }
</script>

<template>
  <!-- On phones the two rails turn into a top bar (steps) and a bottom bar (back/next). -->
  <div class="flex min-h-screen flex-col sm:flex-row">
    <nav
      class="sticky top-0 z-30 flex shrink-0 items-center gap-3 print:hidden border-b border-gray-200 bg-default px-3 py-2 sm:h-screen sm:w-24 sm:flex-col sm:gap-6 sm:border-r sm:border-b-0 sm:px-0 sm:py-4 dark:border-gray-800"
      aria-label="Team formation steps"
    >
      <UButton
        icon="i-heroicons-bars-3"
        color="neutral"
        variant="ghost"
        size="lg"
        aria-label="Open menu"
        class="lg:hidden"
        @click="navOpen = true"
      />
      <ol class="flex items-center sm:flex-col">
        <li v-for="(step, i) in steps" :key="step.title" class="flex items-center sm:flex-col">
          <div
            v-if="i > 0"
            :class="[
              'mx-1 h-0.5 w-4 sm:mx-0 sm:my-1 sm:h-10 sm:w-0.5',
              i + 1 <= furthestStep ? 'bg-primary-500' : 'bg-gray-200 dark:bg-gray-800',
            ]"
          />
          <button
            type="button"
            :disabled="step.disabled"
            :aria-current="activeSection === i + 1 ? 'step' : undefined"
            class="group flex flex-col items-center gap-1 rounded-md p-1"
            @click="activeSection = i + 1"
          >
            <span
              :class="[
                'flex size-8 items-center justify-center rounded-full border-2 transition-colors sm:size-10',
                activeSection === i + 1
                  ? 'border-primary-500 bg-primary-500 text-white'
                  : step.disabled
                    ? 'border-gray-200 text-gray-400 dark:border-gray-700 dark:text-gray-500'
                    : 'border-primary-500 text-primary group-hover:bg-primary-50 dark:group-hover:bg-primary-950',
              ]"
            >
              <UIcon :name="step.icon" class="size-4 sm:size-5" />
            </span>
            <span
              :class="[
                'text-center text-xs leading-tight',
                activeSection === i + 1
                  ? 'font-semibold text-primary'
                  : step.disabled
                    ? 'text-dimmed'
                    : 'text-gray-600 dark:text-gray-300',
              ]"
            >
              {{ step.title }}
            </span>
          </button>
        </li>
      </ol>
    </nav>

  <UContainer
    :class="[
      'min-w-0 flex-1',
      activeSection === 3
        ? 'max-w-none space-y-3 py-3'
        : activeSection === 4
          ? 'max-w-6xl space-y-8 py-8'
          : 'max-w-4xl space-y-8 py-8',
    ]"
  >
    <section v-if="activeSection === 1" class="space-y-4">
      <h2 class="flex items-center gap-1.5 text-lg font-semibold">
        1. Semester
        <InfoTip
          text="Click a semester to work on it. A team is still being worked on. Once it's locked, it's a project. A red lock means every team that day is locked."
        />
      </h2>

      <UTable
        :data="semesterRows"
        :columns="semesterColumns"
        :loading="!semesters.length"
        class="bg-default rounded-lg border border-gray-200 dark:border-gray-800"
        :ui="{ tr: 'cursor-pointer' }"
        @select="(_e: Event, row: any) => selectSemester(row.original)"
      >
        <template #name-cell="{ row }">
          <span :class="row.original.id === semesterId ? 'font-semibold text-primary' : 'font-medium'">
            {{ row.original.name }}
          </span>
        </template>
        <template v-for="day in MEETING_DAY_OPTIONS" :key="day.value" #[`${day.value}-cell`]="{ row }">
          <span
            :class="
              row.original[day.value].final
                ? 'font-semibold'
                : row.original[day.value].ready
                  ? ''
                  : 'text-dimmed'
            "
          >
            <UIcon
              v-if="row.original[day.value].final"
              name="i-heroicons-lock-closed"
              class="me-1 align-[-2px] text-error"
            />
            {{ row.original[day.value].label }}
          </span>
        </template>
        <template #select-cell="{ row }">
          <div class="text-right">
            <UButton
              :label="row.original.id === semesterId ? 'Selected' : 'Select'"
              size="sm"
              :variant="row.original.id === semesterId ? 'solid' : 'soft'"
              @click.stop="selectSemester(row.original)"
            />
          </div>
        </template>
      </UTable>

      <UButton
        label="Add semester"
        icon="i-heroicons-plus"
        color="neutral"
        variant="soft"
        @click="addSemester"
      />
    </section>

    <section v-if="activeSection === 2" class="space-y-4">
      <h2 class="flex items-center gap-1.5 text-lg font-semibold">
        2. Bid Files
        <InfoTip text="One file per day. Click a row to see the file, or ↻ to replace it." />
      </h2>

      <p v-if="!semesterId" class="text-sm text-gray-500">Pick a semester first.</p>

      <div class="space-y-3">
        <BidDayUpload
          v-for="day in bidDayOrder"
          :key="`${semesterId}-${day.value}`"
          :semester-id="semesterId"
          :meeting-day="day.value"
          :saved-count="bidCountFor(day.value)"
          @imported="refreshAfterBidImport"
        />
      </div>
      <UAlert v-if="missingDescriptionProjectCount" color="warning" variant="subtle" title="Add project briefs for skill matching" :description="`${missingDescriptionProjectCount} projects need descriptions. Choose project PDFs with each bid CSV, or use Import project PDFs on an uploaded day above. Review and save the briefs before generating teams.`" />
    </section>

    <div v-if="activeSection === 3" class="flex flex-wrap items-center gap-2">
      <h2 class="flex items-center gap-1.5 text-lg font-semibold">
        3. Manage Teams
        <InfoTip
          text="Bring teams up to the Workbench: each one becomes a coloured column, with its students grouped below. Click a cell (or drag a row onto a column) to move a student there. It moves right away and you can undo it; a move that breaks a rule (team size, 3200s, a locked student) asks first. Click two names on different projects to try a swap."
        />
      </h2>
      <!-- Toolbar from the whiteboard sketch: 3200 view, versions, then ⚙. -->
      <div class="ms-auto flex flex-wrap items-center gap-2">
        <UButton
          v-if="dayHasStudents"
          label="Search"
          icon="i-heroicons-magnifying-glass"
          color="neutral"
          variant="soft"
          title="Find a team or student"
          @click="searchOpen = true"
        >
          <template #trailing>
            <UKbd value="meta" size="sm" class="hidden sm:inline-flex" />
            <UKbd value="K" size="sm" class="-ms-1 hidden sm:inline-flex" />
          </template>
        </UButton>
        <UButton
          v-if="dayHasStudents"
          label="3200"
          :icon="only3200 ? 'i-heroicons-eye' : 'i-heroicons-eye-slash'"
          :color="only3200 ? 'primary' : 'neutral'"
          :variant="only3200 ? 'solid' : 'soft'"
          :aria-pressed="only3200"
          title="Show only 3200 students on each card"
          @click="toggleCardView('3200')"
        />
        <UButton
          v-if="dayHasStudents"
          :label="`Not top 3 · ${offChoiceCount}`"
          icon="i-heroicons-funnel"
          :color="notTop3 ? 'primary' : 'neutral'"
          :variant="notTop3 ? 'solid' : 'soft'"
          :aria-pressed="notTop3"
          title="Show only students who aren't on one of their top 3 picks"
          @click="toggleCardView('top3')"
        />
        <UButton
          v-if="dayHasStudents"
          label="Tie-breaks"
          icon="i-heroicons-scale"
          color="neutral"
          variant="soft"
          title="Who is competing for each project, and why the order is what it is"
          @click="tieBreakOpen = true"
        />
        <UButton
          v-if="versionList && (dayHasStudents || versionList.versions.length)"
          :label="versionButtonLabel"
          :icon="boardIsFinal ? 'i-heroicons-check-badge' : 'i-heroicons-clock'"
          :color="boardIsFinal ? 'success' : 'neutral'"
          variant="soft"
          title="Version history"
          :loading="versionBusy"
          @click="versionsOpen = true"
        />
        <UButton
          icon="i-heroicons-cog-6-tooth"
          color="neutral"
          variant="soft"
          aria-label="Team settings"
          title="Team settings"
          @click="settingsOpen = true"
        />
      </div>
    </div>

    <div
      v-if="activeSection === 3 && prefBar"
      class="sticky top-0 z-20 -mx-2 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-primary-500/40 bg-white/90 px-4 py-3 shadow-sm backdrop-blur dark:bg-gray-900/90"
    >
      <div class="min-w-0">
        <p class="text-xs font-medium uppercase tracking-wide text-gray-500">Their preferences</p>
        <p class="truncate font-semibold">{{ prefBar.name }}</p>
      </div>
      <ol v-if="prefBar.choices.length" class="flex flex-wrap items-center gap-2">
        <li
          v-for="choice in prefBar.choices"
          :key="choice.rank"
          :class="[
            'flex max-w-52 items-center gap-2 rounded-full border py-1 ps-1 pe-3 text-sm',
            choice.current
              ? 'border-primary-500 bg-primary-500/10'
              : 'cursor-pointer border-gray-200 hover:border-primary-400 dark:border-gray-700',
          ]"
          :title="choice.current ? `${choice.name} (on this team now)` : `${choice.name}: click to bring up to the Workbench`"
          @click="!choice.current && bringUpProject(choice.projectId)"
        >
          <span
            :class="[
              'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
              choice.current
                ? 'bg-primary-500 text-white'
                : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200',
            ]"
          >
            {{ choice.rank }}
          </span>
          <span class="truncate">{{ choice.name }}</span>
        </li>
      </ol>
      <p v-else class="text-sm text-warning">No ranked choices (no bid).</p>
      <UButton
        icon="i-heroicons-x-mark"
        aria-label="Clear selected student"
        size="xs"
        color="neutral"
        variant="ghost"
        class="ms-auto"
        @click="comparePicks = []"
      />
    </div>

    <div
      v-if="activeSection === 3"
      class="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-gray-200 bg-default px-4 py-2 dark:border-gray-800"
    >
      <div class="flex items-center gap-3">
        <div
          class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-500/10 text-primary"
        >
          <UIcon name="i-heroicons-calendar" class="size-5" />
        </div>
        <div>
          <p class="text-xs font-medium uppercase tracking-wide text-gray-500">Working on</p>
          <p class="font-semibold">{{ semesterName }}</p>
        </div>
      </div>
      <UTabs
        v-model="meetingDay"
        :items="dayTabs"
        :content="false"
        size="sm"
        aria-label="Meeting day"
      />
      <p class="text-sm text-gray-500">
        {{ teamsForDay.length }} teams · {{ bidCountForDay }} bids
        <template v-if="topThreeForDay.placed">
          ·
          <span class="font-medium text-gray-900 tabular-nums dark:text-white">
            {{ topThreeForDay.topThree }} of {{ topThreeForDay.placed }}
          </span>
          students with a bid got a top-3 pick
        </template>
      </p>
      <UButton
        v-if="teamsHaveMembers"
        label="Export"
        icon="i-heroicons-arrow-down-tray"
        size="sm"
        color="neutral"
        variant="outline"
        :title="`Export ${titleCase(meetingDay)} teams as CSV`"
        class="ms-auto"
        @click="exportTeams(meetingDay)"
      />
    </div>

    <div v-if="activeSection === 3" class="space-y-4 empty:hidden">
      <p v-if="!canGenerate" class="text-sm text-gray-500">
        No {{ titleCase(meetingDay) }} teams for this semester. Add them in the Database tab first.
      </p>

      <UAlert
        v-if="versionError"
        color="error"
        variant="subtle"
        title="Version change failed"
        :description="versionError"
      />

      <UAlert
        v-if="generateError"
        color="error"
        variant="subtle"
        title="Team generation failed"
        :description="generateError"
      />

      <UAlert
        v-if="generating && autoGenerating"
        color="neutral"
        variant="subtle"
        icon="i-heroicons-arrow-path"
        title="Building teams…"
        description="Using the default settings (⚙)."
      />

      <UAlert
        v-if="generated"
        color="success"
        variant="subtle"
        title="Teams built"
        description="Locked students stay put when you regenerate. A locked team with spare seats can still receive new students."
      />
      <UAlert
        v-if="generated && skillTieBreakSummary"
        :color="lastSkillTieBreak?.projectsScored ? 'info' : 'warning'"
        variant="subtle"
        icon="i-heroicons-sparkles"
        title="Skill tie-break"
        :description="skillTieBreakSummary"
      />

      <!-- One line after each build; turns yellow if the builder moved anyone. -->
      <UCollapsible v-if="generated && noBidResults.length" class="space-y-2">
        <UButton
          :label="noBidSummary"
          :color="noBidMovedCount ? 'warning' : 'neutral'"
          variant="soft"
          size="sm"
          icon="i-heroicons-user-minus"
          trailing-icon="i-heroicons-chevron-down"
          :ui="{ trailingIcon: 'group-data-[state=open]:rotate-180 transition-transform' }"
        />
        <template #content>
          <ul class="space-y-1 text-sm">
            <li
              v-for="p in noBidResults"
              :key="p.id"
              class="flex flex-wrap items-center justify-between gap-2 rounded border border-gray-200 p-2 dark:border-gray-800"
            >
              <span>{{ p.name }} <span class="text-gray-500">({{ p.major }})</span></span>
              <span class="flex items-center gap-2">
                <span>{{ p.assignedProject ?? 'Unassigned' }}</span>
                <UBadge
                  :color="p.assignedProject === p.placedProject ? 'neutral' : 'warning'"
                  variant="subtle"
                  :label="
                    p.assignedProject === p.placedProject
                      ? 'kept placement'
                      : `moved from ${p.placedProject ?? 'none'}`
                  "
                />
              </span>
            </li>
          </ul>
        </template>
      </UCollapsible>
    </div>

    <UModal v-model:open="searchOpen" :ui="{ content: 'sm:max-w-xl' }">
      <template #content>
        <UCommandPalette
          v-model:search-term="searchTerm"
          :groups="searchGroups"
          placeholder="Find a team or student…"
          close
          class="h-96"
          @update:open="searchOpen = $event"
        />
      </template>
    </UModal>

    <UModal
      v-model:open="settingsOpen"
      description="Changes kick in when you regenerate."
      :ui="{ content: 'sm:max-w-2xl', description: 'sr-only', footer: 'justify-between gap-3' }"
    >
      <template #title>
        <span class="flex items-center gap-1.5">
          Team settings
          <InfoTip text="Changes kick in when you regenerate." />
        </span>
      </template>
      <template #body>
        <UTabs
          :items="[
            { label: 'Rules', icon: 'i-heroicons-adjustments-horizontal', slot: 'rules' },
            {
              label: `Lock 3200s (${students3200ForDay.length})`,
              icon: 'i-heroicons-lock-closed',
              slot: 'lock3200',
            },
          ]"
          class="w-full"
          :ui="{ content: 'pt-4' }"
        >
          <template #rules>
            <div class="space-y-6">
              <section class="space-y-2">
                <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">Teams</h3>
                <div class="divide-y divide-gray-200 rounded-lg border border-gray-200 text-sm dark:divide-gray-800 dark:border-gray-800">
                  <div class="flex items-center justify-between gap-4 px-4 py-3">
                    <span class="flex items-center gap-1.5 font-medium">
                      Team size
                      <InfoTip text="The fewest and most students on one team." />
                    </span>
                    <div class="flex items-center gap-2">
                      <UInputNumber
                        v-model="config.min_team_size"
                        :min="1"
                        size="sm"
                        class="w-24"
                        aria-label="Smallest team size"
                      />
                      <span class="text-gray-500">to</span>
                      <UInputNumber
                        v-model="config.max_team_size"
                        :min="config.min_team_size"
                        size="sm"
                        class="w-24"
                        aria-label="Largest team size"
                      />
                    </div>
                  </div>
                </div>
              </section>

              <section class="space-y-2">
                <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">3200 students</h3>
                <div class="divide-y divide-gray-200 rounded-lg border border-gray-200 text-sm dark:divide-gray-800 dark:border-gray-800">
                  <div class="flex items-center justify-between gap-4 px-4 py-3">
                    <span class="flex items-center gap-1.5 font-medium">
                      3200s per team
                      <InfoTip
                        text="The max keeps one popular project from taking all the 3200s. Set the min to 0 if there aren't enough 3200s to go around."
                      />
                    </span>
                    <div class="flex items-center gap-2">
                      <UInputNumber
                        v-model="minUpperclassPerProject"
                        :min="0"
                        :max="maxUpperclassPerProject"
                        size="sm"
                        class="w-24"
                        aria-label="Fewest 3200s on one team"
                      />
                      <span class="text-gray-500">to</span>
                      <UInputNumber
                        v-model="maxUpperclassPerProject"
                        :min="Math.max(1, minUpperclassPerProject)"
                        size="sm"
                        class="w-24"
                        aria-label="Most 3200s on one team"
                      />
                    </div>
                  </div>
                  <div class="flex items-center justify-between gap-4 px-4 py-3">
                    <span class="flex items-center gap-1.5 font-medium">
                      3200s choose first
                      <InfoTip
                        text="3200s get their top picks first, then everyone else fills in around them. Locked 3200s don't move."
                      />
                    </span>
                    <USwitch
                      v-model="config.prioritize_3200_first_choice"
                      aria-label="3200s choose first"
                    />
                  </div>
                </div>
              </section>

              <section class="space-y-2">
                <h3 class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Light extras
                  <InfoTip text="Small nudges for close calls. They never beat the rules above." />
                </h3>
                <div class="divide-y divide-gray-200 rounded-lg border border-gray-200 text-sm dark:divide-gray-800 dark:border-gray-800">
                  <div class="flex items-center justify-between gap-4 px-4 py-3">
                    <span class="flex items-center gap-1.5 font-medium">
                      Returning students go back
                      <InfoTip
                        text="If a student ranked the project they were on last time, they lean toward it."
                      />
                    </span>
                    <USwitch
                      v-model="config.prioritize_returning_students"
                      aria-label="Returning students go back"
                    />
                  </div>
                  <div class="flex items-center justify-between gap-4 px-4 py-3">
                    <span class="flex items-center gap-1.5 font-medium">
                      No one alone by gender
                      <InfoTip
                        text="Tries not to put just one man or just one woman on a team. It doesn't make teams 50/50."
                      />
                    </span>
                    <USwitch v-model="config.balance_gender" aria-label="No one alone by gender" />
                  </div>
                </div>
              </section>

              <section class="space-y-2">
                <h3 class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Placement and skill tie-break
                  <InfoTip
                    text="Generation requires a ranked team for every bidder and maximizes top-three placements. Weighted preferences and experience follow. Skill fit is the final tie-break. Students without bids can fill open seats."
                  />
                </h3>
                <div class="divide-y divide-gray-200 rounded-lg border border-gray-200 text-sm dark:divide-gray-800 dark:border-gray-800">
                  <div class="flex items-center justify-between gap-4 px-4 py-3">
                    <span class="flex items-center gap-1.5 font-medium">
                      Score skills with JEV
                      <InfoTip
                        :text="jevAvailable
                          ? 'Matches student skills against the staff-entered project description. If JEV fails, every competitor for that project uses TF-IDF.'
                          : liveScoringDisabled
                            ? 'Live model calls are disabled for this local preview. Skill matching uses TF-IDF.'
                            : 'Off. The server has no OPENROUTER_API_KEY, so the built-in score is used.'"
                      />
                    </span>
                    <USwitch
                      v-model="useJev"
                      :disabled="!jevAvailable"
                      aria-label="Score skills with JEV"
                    />
                  </div>
                  <div class="flex flex-wrap items-center gap-3 px-4 py-3">
                    <UButton
                      label="Test JEV"
                      icon="i-heroicons-bolt"
                      color="neutral"
                      variant="soft"
                      size="sm"
                      :loading="jevTest.running"
                      :disabled="!jevAvailable"
                      @click="testJev"
                    />
                    <span v-if="jevTest.ok !== null" class="text-xs" :class="jevTest.ok ? 'text-success' : 'text-error'">
                      {{ jevTest.message }}
                    </span>
                    <span v-else-if="jevAvailable" class="text-xs text-gray-500">
                      Model: {{ jevModelName }}. Checks your key using a small sample request.
                    </span>
                    <span v-else class="text-xs text-gray-500">{{ liveScoringDisabled ? 'Local preview: live model calls are disabled.' : 'Add OPENROUTER_API_KEY to .env and restart to enable.' }}</span>
                  </div>
                </div>
              </section>
            </div>
          </template>

          <template #lock3200>
            <div class="space-y-4">
              <div
                class="flex flex-wrap items-center gap-2 rounded-lg bg-gray-50 p-3 dark:bg-gray-800/50"
              >
                <p class="me-auto flex items-center gap-1.5 text-sm">
                  <span>
                    <span class="font-semibold">{{ students3200ForDay.length }}</span> students
                    <span class="text-gray-500">· {{ locked3200Count }} locked</span>
                  </span>
                  <InfoTip
                    text="Locked 3200s stay on their team when you regenerate. Suggest picks a 1st or 2nd choice for each unlocked 3200, for you to check before locking."
                  />
                </p>
                <UButton
                  label="Suggest"
                  icon="i-heroicons-light-bulb"
                  size="sm"
                  color="neutral"
                  variant="outline"
                  :loading="suggesting"
                  @click="suggestPlacements"
                />
                <UButton
                  v-if="Object.keys(suggestions).length"
                  label="Lock suggested"
                  icon="i-heroicons-lock-closed"
                  size="sm"
                  :loading="lockingAllSuggested"
                  @click="lockAllSuggested"
                />
                <UButton
                  label="Lock all"
                  icon="i-heroicons-lock-closed"
                  size="sm"
                  color="neutral"
                  variant="outline"
                  :disabled="!lockAllTargets.length || bulkLocking"
                  :loading="bulkLocking"
                  @click="lockAll3200"
                />
                <UButton
                  label="Unlock all"
                  icon="i-heroicons-lock-open"
                  size="sm"
                  color="neutral"
                  variant="outline"
                  :disabled="!locked3200Count || bulkLocking"
                  :loading="bulkLocking"
                  @click="unlockAll3200"
                />
              </div>

              <UAlert
                v-if="suggestError"
                color="error"
                variant="subtle"
                title="Couldn't make suggestions"
                :description="suggestError"
              />
              <UAlert
                v-if="usedFallbackThirdChoice"
                color="warning"
                variant="subtle"
                title="Some 3200s only got their 3rd choice"
                description="There wasn't room for everyone's 1st or 2nd. Check them before locking."
              />
              <UAlert
                v-if="lockError"
                color="error"
                variant="subtle"
                title="Couldn't lock or unlock"
                :description="lockError"
              />

              <p v-if="!students3200ForDay.length" class="text-sm text-gray-500">
                No 3200s on this day.
              </p>
              <ul
                v-else
                class="divide-y divide-gray-200 rounded-lg border border-gray-200 dark:divide-gray-800 dark:border-gray-800"
              >
                <li
                  v-for="student in students3200ForDay"
                  :key="student.id"
                  class="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm"
                >
                  <div>
                    <div class="font-medium">
                      {{ student.firstName }} {{ student.lastName }}
                      <span class="font-normal text-gray-500">· {{ student.netID }}</span>
                    </div>
                    <div v-if="!lockedMembershipFor(student) && selectionLabel(student)" class="text-xs text-primary">
                      {{ selectionLabel(student) }}
                    </div>
                    <div
                      v-else-if="!lockedMembershipFor(student) && noChoiceStudentIds.has(student.id)"
                      class="text-xs text-warning"
                    >
                      No bid. Place by hand.
                    </div>
                  </div>

                  <div v-if="lockedMembershipFor(student)" class="flex items-center gap-2">
                    <UBadge color="error" variant="subtle" icon="i-heroicons-lock-closed">
                      Locked: {{ lockedMembershipFor(student)!.Team.Project.name }}
                    </UBadge>
                    <UButton
                      label="Unlock"
                      size="xs"
                      color="neutral"
                      variant="soft"
                      :loading="lockingKey === lockedMembershipFor(student)!.id"
                      @click="unlockMembership(lockedMembershipFor(student)!.id)"
                    />
                  </div>
                  <div v-else class="flex items-center gap-2">
                    <USelect
                      v-model="lockSelections[student.id]"
                      :items="teamOptionsFor(student)"
                      placeholder="Choose team"
                      class="w-56"
                    />
                    <UButton
                      label="Lock"
                      size="xs"
                      :disabled="!lockSelections[student.id]"
                      :loading="lockingKey === student.id"
                      @click="lockStudent(student.id)"
                    />
                  </div>
                </li>
              </ul>
            </div>
          </template>
        </UTabs>
      </template>
      <template #footer>
        <div class="ms-auto flex shrink-0 items-center gap-2">
          <InfoTip text="Locked students stay put. The board is saved as a version first, so you can go back to it." />
          <UButton label="Close" color="neutral" variant="ghost" @click="settingsOpen = false" />
          <UButton
            :label="teamsHaveMembers ? 'Regenerate' : 'Generate'"
            icon="i-heroicons-arrow-path"
            :loading="generating"
            :disabled="!canGenerate || generating"
            @click="regenerate"
          />
        </div>
      </template>
    </UModal>

    <TieBreakModal
      v-model:open="tieBreakOpen"
      :semester-id="semesterId"
      :day="meetingDay"
      :max-team-size="config.max_team_size"
      :day-label="meetingDay === 'WEDNESDAY' ? 'Wednesday' : 'Thursday'"
      :skill-provider="skillProvider"
    />

    <UModal
      v-model:open="versionsOpen"
      description="The board saves as you go, and every Generate is saved as a version. Save one yourself to bookmark your own changes."
      :ui="{ content: 'sm:max-w-xl', description: 'sr-only' }"
    >
      <template #title>
        <span class="flex items-center gap-1.5">
          Versions
          <InfoTip text="The board saves as you go, and every Generate is saved as a version. Save one yourself to bookmark your own changes. Make one final to lock every team as a project." />
        </span>
      </template>
      <template #body>
        <div class="space-y-4">
          <form class="flex gap-2" @submit.prevent="saveVersion">
            <UInput
              v-model="newVersionNote"
              placeholder="Describe this version (optional)"
              maxlength="80"
              class="flex-1"
              :disabled="boardIsSaved || !dayHasStudents"
            />
            <UButton
              type="submit"
              :label="boardIsSaved ? `Saved as Version ${boardVersion}` : `Save as Version ${boardVersion}`"
              :icon="boardIsSaved ? 'i-heroicons-check' : 'i-heroicons-bookmark'"
              :disabled="boardIsSaved || !dayHasStudents || versionBusy"
              :loading="versionBusy"
            />
          </form>

          <p v-if="!versionList?.versions.length" class="py-6 text-center text-sm text-gray-500">
            No saved versions yet.
          </p>
          <ul
            v-else
            class="divide-y divide-gray-200 rounded-lg border border-gray-200 dark:divide-gray-800 dark:border-gray-800"
          >
            <li
              v-for="v in versionList.versions"
              :key="v.id"
              :class="['flex items-center gap-3 px-4 py-3', v.matchesBoard ? 'bg-primary-500/5' : '']"
            >
              <span
                :class="[
                  'flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold',
                  v.matchesBoard
                    ? 'bg-primary-500 text-white'
                    : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200',
                ]"
              >
                {{ v.number }}
              </span>
              <div class="min-w-0 flex-1">
                <form
                  v-if="editingVersionId === v.id"
                  class="flex gap-1"
                  @submit.prevent="describeVersion"
                >
                  <UInput
                    v-model="editingNote"
                    size="sm"
                    maxlength="80"
                    autofocus
                    class="flex-1"
                    aria-label="Version description"
                    @keydown.esc.stop="editingVersionId = null"
                  />
                  <UButton type="submit" icon="i-heroicons-check" size="sm" aria-label="Save description" />
                </form>
                <div v-else class="flex min-w-0 items-center gap-1.5">
                  <span class="truncate text-sm font-medium">{{ v.note }}</span>
                  <UBadge v-if="v.matchesBoard" label="Current" color="primary" variant="subtle" size="sm" />
                  <UBadge
                    v-if="v.isFinal"
                    label="Final"
                    icon="i-heroicons-check-badge"
                    color="success"
                    variant="subtle"
                    size="sm"
                  />
                  <UButton
                    icon="i-heroicons-pencil-square"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    aria-label="Edit description"
                    title="Edit description"
                    @click="startDescribe(v)"
                  />
                </div>
                <p class="text-xs text-gray-500">
                  Version {{ v.number }} · {{ formatVersionTime(v.createdAt) }} ·
                  {{ v.studentCount }} students
                </p>
              </div>
              <UButton
                v-if="!v.matchesBoard"
                label="Go back"
                icon="i-heroicons-arrow-uturn-left"
                size="sm"
                color="neutral"
                variant="outline"
                :disabled="versionBusy"
                @click="restoreVersion(v)"
              />
              <UButton
                :label="v.isFinal ? 'Not final' : 'Make final'"
                :icon="v.isFinal ? 'i-heroicons-lock-open' : 'i-heroicons-check-badge'"
                size="sm"
                :color="v.isFinal ? 'neutral' : 'success'"
                variant="outline"
                :title="v.isFinal ? 'Reopen: put back the locks this version had' : 'Lock every team as a project'"
                :disabled="versionBusy"
                @click="setFinal(v, !v.isFinal)"
              />
              <UButton
                icon="i-heroicons-trash"
                size="sm"
                color="error"
                variant="ghost"
                aria-label="Delete version"
                title="Delete version"
                :disabled="versionBusy"
                @click="deleteVersion(v)"
              />
            </li>
          </ul>
        </div>
      </template>
    </UModal>

    <UModal
      :open="!!goBackTarget"
      title="You have changes that aren't saved"
      :description="`Going back to Version ${goBackTarget?.number} replaces the board. What should happen to your changes?`"
      :ui="{ footer: 'justify-end' }"
      @update:open="(open) => { if (!open) goBackTarget = null }"
    >
      <template #footer>
        <div class="flex flex-wrap justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="soft" @click="() => { goBackTarget = null }" />
          <UButton
            label="Throw them away"
            icon="i-heroicons-trash"
            color="error"
            variant="outline"
            @click="goBack(goBackTarget!, false)"
          />
          <UButton
            :label="`Save as Version ${versionList?.working} and go back`"
            icon="i-heroicons-bookmark"
            color="primary"
            @click="goBack(goBackTarget!, true)"
          />
        </div>
      </template>
    </UModal>

    <section
      v-if="activeSection === 3 && teamsHaveMembers"
      class="space-y-3"
    >

      <div
        v-if="improveTeam"
        ref="improvePanel"
        class="scroll-mt-20 space-y-3 rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
      >
        <div class="flex items-start justify-between gap-2">
          <div>
            <h3 class="flex items-center gap-1.5 font-medium">
              Improve {{ improveTeam.projectName }}
              <InfoTip
                text="Shows a team each student ranked higher and can actually get onto. Nobody is moved somewhere they ranked lower. A fix brings both teams up to the Workbench."
              />
            </h3>
          </div>
          <UButton
            icon="i-heroicons-x-mark"
            aria-label="Close"
            size="xs"
            color="neutral"
            variant="ghost"
            @click="improveTeamId = null"
          />
        </div>

        <p v-if="!improveReview.length" class="text-gray-500">This team has no members yet.</p>
        <ul v-else class="space-y-2">
          <li
            v-for="review in improveReview"
            :key="review.membershipId"
            class="space-y-1 rounded border border-gray-100 p-2 dark:border-gray-800"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="flex items-center gap-1">
                <UIcon v-if="review.locked" name="i-heroicons-lock-closed" class="text-error" />
                <span class="font-medium">{{ studentName(review.studentId) }}</span>
                <span class="text-gray-500">· {{ majorOf(review.studentId) }}</span>
                <UBadge v-if="boardIs3200(review.studentId)" color="neutral" variant="subtle" size="sm">
                  3200
                </UBadge>
                <UBadge v-if="boardIsNoBid(review.studentId)" color="neutral" variant="subtle" size="sm">
                  no bid
                </UBadge>
              </span>
              <span class="flex items-center gap-1 text-xs text-gray-500">
                here
                <UBadge :color="rankColor(review.rank)" variant="subtle" size="sm">
                  {{ rankText(review.rank) }}
                </UBadge>
              </span>
            </div>

            <p v-if="review.locked" class="text-xs text-gray-500">Locked, left as is.</p>
            <p v-else-if="review.rank === 1" class="text-xs text-gray-500">
              Already on their 1st choice.
            </p>
            <div
              v-else-if="review.fix"
              class="flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div class="space-y-0.5">
                <div class="flex flex-wrap items-center gap-1">
                  → {{ review.fix.to.projectName }}
                  <UBadge :color="rankColor(review.fix.rank)" variant="subtle" size="sm">
                    {{ rankText(review.fix.rank) }}
                  </UBadge>
                  <span class="text-gray-500">
                    {{
                      review.fix.kind === 'move'
                        ? 'has room'
                        : review.fix.full
                          ? 'full, so swap'
                          : 'swap, to keep team sizes and the 3200 range'
                    }}
                  </span>
                </div>
                <div v-if="review.fix.kind === 'swap'" class="text-gray-500">
                  with {{ studentName(review.fix.withStudentId) }} ·
                  {{ majorOf(review.fix.withStudentId) }}
                  ({{ rankText(review.fix.withBefore) }} there →
                  {{ rankText(review.fix.withAfter) }} here)
                </div>
              </div>
              <UButton
                :label="review.fix.kind === 'move' ? 'Move' : 'Swap'"
                size="xs"
                :disabled="boardBusy"
                @click="applyFix(review)"
              />
            </div>
            <div v-else-if="review.blocked.length" class="space-y-0.5 text-xs text-gray-500">
              <div>No fix. Teams they ranked higher:</div>
              <ul class="space-y-0.5 pl-3">
                <li v-for="b in review.blocked" :key="b.rank">
                  <span class="text-gray-700 dark:text-gray-300">{{ b.name }}</span>
                  ({{ rankText(b.rank) }}): {{ b.reason }}
                </li>
              </ul>
            </div>
            <p v-else-if="!boardChoiceList(review.studentId).length" class="text-xs text-warning">
              No bid. Place by hand.
            </p>
            <p v-else class="text-xs text-gray-500">
              Nothing better: they didn't rank a team higher.
            </p>
          </li>
        </ul>
      </div>

      <UAlert
        v-if="boardError"
        color="error"
        variant="subtle"
        title="Couldn't move student"
        :description="boardError"
      />
      <UAlert
        v-if="teamLockError"
        color="error"
        variant="subtle"
        title="Couldn't lock or unlock team"
        :description="teamLockError"
      />

      <div
        ref="workbenchEl"
        :class="[
          'scroll-mt-24 space-y-3 rounded-lg border px-3 py-2 transition-colors',
          boardDropTarget === 'workbench'
            ? 'border-primary-500 bg-primary-50 dark:bg-primary-950/40'
            : canDropTeamOn('workbench')
              ? 'border-dashed border-primary-400'
              : 'border-gray-200 dark:border-gray-800',
          boardBusy ? 'opacity-60' : '',
        ]"
        @dragover="onAreaDragOver($event, 'workbench')"
        @dragleave="boardDropTarget === 'workbench' && (boardDropTarget = null)"
        @drop.prevent="onAreaDrop('workbench')"
      >
        <div class="flex items-center justify-between gap-2">
          <h3 class="flex flex-wrap items-center gap-x-1.5 font-medium">
            Workbench
            <span class="font-normal text-gray-500">({{ workbenchTeams.length }})</span>
            <InfoTip text="Students down, grouped by the project they're on. By project: each cell is that student's pick for the column's project. By student: each row is that student's picks in order. The colour is how much they want it, and the pin is where they are now. × puts a project back. A student's padlock keeps them where they are when you regenerate." />
            <span v-if="!workbenchTeams.length" class="text-sm font-normal text-gray-500 sm:ms-2">
              Click or drag a team here.
            </span>
          </h3>
          <div v-if="workbenchTeams.length" class="flex flex-wrap items-center justify-end gap-2">
            <UTabs
              v-model="workbenchView"
              :items="WORKBENCH_VIEWS"
              :content="false"
              color="neutral"
              size="xs"
              aria-label="Workbench view"
            />
            <UButton
              label="Put all back"
              size="xs"
              color="neutral"
              variant="ghost"
              @click="workbenchTeamIds = []"
            />
          </div>
        </div>

        <!-- The key sits above the table: it's what makes the colours readable. -->
        <ul
          v-if="workbenchTeams.length"
          class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500"
          aria-label="What the colours mean, and how many Workbench students are on each"
        >
          <li v-for="level in workbenchLevels" :key="level.label" class="flex items-center gap-1.5">
            <span :class="['size-2.5 rounded-full', level.bar]" aria-hidden="true" />
            {{ level.label }}
            <span class="font-semibold text-default tabular-nums">{{ level.count }}</span>
          </li>
          <li class="flex items-center gap-1">
            <UIcon name="i-heroicons-map-pin-20-solid" class="size-3.5" aria-hidden="true" /> here now
          </li>
          <li v-if="workbenchView === 'projects'" class="flex items-center gap-1">
            <UIcon name="i-heroicons-arrow-up" class="size-3.5 text-success" aria-hidden="true" />
            they'd rather be there
          </li>
          <li v-else>The number is how many students that team has</li>
        </ul>

        <div
          v-if="comparePicks.length"
          class="space-y-3 rounded-lg bg-gray-50 p-3 text-sm dark:bg-gray-900/60"
        >
          <template v-if="swapPreview">
            <div class="flex items-center justify-between gap-2">
              <h4 class="font-medium">Swap preview</h4>
              <UButton label="Cancel" size="xs" color="neutral" variant="ghost" @click="comparePicks = []" />
            </div>
            <div class="grid gap-3 md:grid-cols-2">
              <div
                v-for="side in [swapPreview.a, swapPreview.b]"
                :key="side.studentId"
                class="space-y-2 rounded border border-gray-200 bg-white p-2 dark:border-gray-800 dark:bg-gray-900"
              >
                <div>
                  <span class="font-medium">{{ studentName(side.studentId) }}</span>
                  <span class="text-gray-500"> · {{ majorOf(side.studentId) }}</span>
                  <UBadge v-if="boardIs3200(side.studentId)" color="neutral" variant="subtle" size="sm" class="ml-1">
                    3200
                  </UBadge>
                  <UBadge v-if="boardIsNoBid(side.studentId)" color="neutral" variant="subtle" size="sm" class="ml-1">
                    no bid
                  </UBadge>
                </div>
                <div class="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs">
                  <span class="flex items-center gap-1">
                    <span :class="['size-2 shrink-0 rounded-full', teamColor(side.from.id).dot]" />
                    {{ side.from.projectName }}
                  </span>
                  <UIcon name="i-heroicons-arrow-right" class="text-dimmed" />
                  <span class="flex items-center gap-1 font-medium">
                    <span :class="['size-2 shrink-0 rounded-full', teamColor(side.to.id).dot]" />
                    {{ side.to.projectName }}
                  </span>
                </div>
                <div class="flex flex-wrap items-center gap-1.5 text-xs">
                  <span class="text-gray-500">Their pick:</span>
                  {{ pickText(side.before) }}
                  <UIcon name="i-heroicons-arrow-right" class="text-dimmed" />
                  <UBadge
                    :color="moveStyle(side.before, side.after).color"
                    :trailing-icon="moveStyle(side.before, side.after).icon"
                    variant="subtle"
                    size="sm"
                  >
                    {{ pickText(side.after) }}
                  </UBadge>
                </div>
                <ol class="space-y-0.5 text-xs">
                  <li v-if="!compareChoices(side.studentId, []).length" class="text-warning">
                    No bid submitted.
                  </li>
                  <li
                    v-for="choice in compareChoices(side.studentId, [side.from.id, side.to.id])"
                    :key="choice.rank"
                    :class="choice.inPlay ? 'font-medium' : 'text-gray-500'"
                  >
                    {{ choice.rank }}. {{ choice.name }}
                  </li>
                </ol>
              </div>
            </div>
            <ul v-if="swapPreview.warnings.length" class="space-y-0.5 text-xs text-warning">
              <li v-for="w in swapPreview.warnings" :key="w" class="flex items-start gap-1">
                <UIcon name="i-heroicons-exclamation-triangle" class="mt-0.5 shrink-0" />
                {{ w }}
              </li>
            </ul>
            <p v-else class="text-xs text-gray-500">
              No problems with this swap.
            </p>
            <UButton label="Confirm swap" size="sm" :disabled="boardBusy" @click="confirmSwap" />
          </template>

          <template v-else-if="comparePicks[0]">
            <div class="flex items-start justify-between gap-2">
              <div>
                <span class="font-medium">{{ studentName(comparePicks[0].studentId) }}</span>
                <span class="text-gray-500"> · {{ majorOf(comparePicks[0].studentId) }}</span>
                <UBadge v-if="boardIs3200(comparePicks[0].studentId)" color="neutral" variant="subtle" size="sm" class="ml-1">
                  3200
                </UBadge>
                <UBadge v-if="boardIsNoBid(comparePicks[0].studentId)" color="neutral" variant="subtle" size="sm" class="ml-1">
                  no bid
                </UBadge>
                <p class="text-xs text-gray-500">
                  Click a cell in their row to move them, or click someone on another
                  project to try a swap.
                </p>
              </div>
              <UButton label="Clear" size="xs" color="neutral" variant="ghost" @click="comparePicks = []" />
            </div>
          </template>
        </div>

        <!-- Workbench table: students down, grouped by the project they're on. Across is
             either the Workbench projects or each student's picks (workbenchView). -->
        <div
          v-if="workbenchTeams.length"
          class="relative overflow-x-auto rounded-lg border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900"
        >
          <!-- Fixed layout: every column after Student is the same width, whatever is in it. -->
          <table
            class="w-full min-w-[calc(9rem+var(--columns))] table-fixed border-separate border-spacing-0 text-sm sm:min-w-[calc(14rem+var(--columns))]"
            :style="{
              '--columns':
                workbenchView === 'projects'
                  ? `${workbenchTeams.length * 10}rem`
                  : `${pickColumns * 6.5}rem`,
            }"
          >
            <thead>
              <tr>
                <th
                  scope="col"
                  class="sticky left-0 z-20 w-36 border-b border-gray-200 sm:w-56 bg-white px-3 py-2 text-left align-bottom font-medium dark:border-gray-800 dark:bg-gray-900"
                >
                  Student
                  <span class="block text-xs font-normal text-gray-500 max-sm:hidden">
                    {{
                      workbenchView === 'projects'
                        ? 'Each cell is their pick for that project'
                        : 'Their picks, in order'
                    }}
                  </span>
                </th>
                <template v-if="workbenchView === 'students'">
                  <th
                    v-for="n in pickColumns"
                    :key="n"
                    scope="col"
                    class="border-b border-l border-gray-200 px-2 py-2 text-left align-bottom font-medium dark:border-gray-800"
                  >
                    <span class="flex items-center gap-1.5">
                      <span :class="['size-2.5 rounded-full', pickLevel(n).bar]" aria-hidden="true" />
                      {{ ordinal(n) }} pick
                    </span>
                  </th>
                </template>
                <th
                  v-for="team in workbenchView === 'projects' ? workbenchTeams : []"
                  :key="team.id"
                  scope="col"
                  draggable="true"
                  :class="[
                    'border-b border-l border-gray-200 px-2 py-2 text-left align-top font-normal transition-colors dark:border-gray-800',
                    boardDropTarget === team.id
                      ? 'bg-primary-50 ring-2 ring-inset ring-primary-500 dark:bg-primary-950/40'
                      : teamColor(team.id).tint,
                    boardDrag?.kind === 'team' && boardDrag.teamId === team.id ? 'opacity-40' : '',
                  ]"
                  @dragstart="onBoardDragStart($event, { kind: 'team', teamId: team.id })"
                  @dragend="onBoardDragEnd"
                  @dragover="onTeamDragOver($event, team.id)"
                  @drop.prevent.stop="onTeamDrop(team.id)"
                >
                  <div class="flex items-start justify-between gap-1">
                    <span :class="['flex min-w-0 items-center gap-1.5 font-semibold', teamColor(team.id).text]">
                      <span :class="['size-2.5 shrink-0 rounded-full', teamColor(team.id).dot]" />
                      <UTooltip
                        :text="team.projectName"
                        :open="fullNameTeamId === team.id"
                        :content="{ side: 'top' }"
                        :ui="{ content: 'h-auto max-w-80 py-1.5', text: 'whitespace-normal' }"
                      >
                        <span
                          class="truncate"
                          @pointerenter="showFullName($event, team.id)"
                          @pointerleave="fullNameTeamId = null"
                          @pointerdown="fullNameTeamId = null"
                        >
                          {{ team.projectName }}
                        </span>
                      </UTooltip>
                    </span>
                    <UButton
                      icon="i-heroicons-x-mark"
                      :aria-label="`Put ${team.projectName} back`"
                      title="Put back"
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      class="-me-1 -mt-1 shrink-0"
                      @click="putBack(team.id)"
                    />
                  </div>
                  <div class="mt-0.5 flex items-center gap-1 text-xs text-gray-500">
                    <span :class="sizeWarn(team.id) ? 'text-warning' : ''">
                      {{ team.memberCount }}/{{ config.max_team_size }}
                    </span>
                    ·
                    <span :class="warn3200(team.id) ? 'text-warning' : ''">
                      {{ boardCount3200(team.id) }} × 3200
                    </span>
                    <UIcon
                      v-if="teamWarnings(team.id).length"
                      name="i-heroicons-exclamation-triangle"
                      class="size-4 text-warning"
                      :title="teamWarnings(team.id).join('. ')"
                      :aria-label="teamWarnings(team.id).join('. ')"
                    />
                  </div>
                  <div
                    class="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700"
                    :title="pickMixTitle(team)"
                    role="img"
                    :aria-label="pickMixTitle(team)"
                  >
                    <span
                      v-for="p in pickMix(team)"
                      :key="p.label"
                      :class="p.bar"
                      :style="{ flexGrow: p.count }"
                    />
                  </div>
                  <div class="mt-1.5 flex h-6 items-center gap-1">
                    <UBadge
                      v-if="boardDrag?.kind === 'student' && canDropStudentOn(team.id)"
                      :color="rankColor(boardRank(boardDrag.studentId, team.projectId))"
                      variant="solid"
                      size="sm"
                    >
                      Drop: {{ rankText(boardRank(boardDrag.studentId, team.projectId)) }}
                    </UBadge>
                    <template v-else-if="team.memberCount > 0">
                      <UButton
                        label="Improve"
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        class="-ms-2"
                        @click="openImprove(team.id)"
                      />
                      <UButton
                        label="Lock"
                        icon="i-heroicons-lock-open"
                        title="Unlocked. Click to lock the whole team"
                        size="xs"
                        color="success"
                        variant="ghost"
                        :loading="lockingTeamKey === team.id"
                        @click="lockFromBoard(team.id, true)"
                      />
                    </template>
                  </div>
                </th>
              </tr>
            </thead>

            <tbody v-for="group in workbenchGroups" :key="group.team.id">
              <tr>
                <th
                  scope="colgroup"
                  :colspan="workbenchColspan"
                  :class="[
                    'border-b border-l-4 border-b-gray-200 px-3 py-1 text-left text-xs font-semibold dark:border-b-gray-800',
                    teamColor(group.team.id).bar,
                    teamColor(group.team.id).tint,
                    teamColor(group.team.id).text,
                  ]"
                  @dragover="onTeamDragOver($event, group.team.id)"
                  @drop.prevent.stop="onTeamDrop(group.team.id)"
                >
                  <span class="sticky left-3 inline-flex flex-wrap items-center gap-x-2">
                    <span>
                      {{ group.team.projectName }} · {{ group.members.length }}
                      {{ group.members.length === 1 ? 'student' : 'students' }}
                    </span>
                    <!-- These sit on the column header in By project. -->
                    <template v-if="workbenchView === 'students'">
                      <UIcon
                        v-if="teamWarnings(group.team.id).length"
                        name="i-heroicons-exclamation-triangle"
                        class="size-4 text-warning"
                        :title="teamWarnings(group.team.id).join('. ')"
                        :aria-label="teamWarnings(group.team.id).join('. ')"
                      />
                      <UButton
                        v-if="group.members.length"
                        label="Improve"
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        @click="openImprove(group.team.id)"
                      />
                      <UButton
                        v-if="group.members.length"
                        label="Lock"
                        icon="i-heroicons-lock-open"
                        title="Unlocked. Click to lock the whole team"
                        size="xs"
                        color="success"
                        variant="ghost"
                        :loading="lockingTeamKey === group.team.id"
                        @click="lockFromBoard(group.team.id, true)"
                      />
                      <UButton
                        icon="i-heroicons-x-mark"
                        :aria-label="`Put ${group.team.projectName} back`"
                        title="Put back"
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        @click="putBack(group.team.id)"
                      />
                    </template>
                  </span>
                </th>
              </tr>
              <tr v-if="!group.members.length">
                <td
                  :colspan="workbenchColspan"
                  :class="['border-b border-l-4 border-b-gray-100 px-3 py-2 text-xs text-gray-500 dark:border-b-gray-800', teamColor(group.team.id).bar]"
                >
                  No one here yet. Drag a student here, or click {{ group.team.projectName }} in their row.
                </td>
              </tr>
              <tr
                v-for="row in group.members"
                :key="row.m.id"
                draggable="true"
                :class="[
                  'cursor-grab active:cursor-grabbing',
                  boardDrag?.kind === 'student' && boardDrag.studentId === row.m.studentId ? 'opacity-40' : '',
                ]"
                @dragstart="
                  onBoardDragStart($event, {
                    kind: 'student',
                    studentId: row.m.studentId,
                    fromTeamId: group.team.id,
                  })
                "
                @dragend="onBoardDragEnd"
              >
                <th
                  scope="row"
                  :class="[
                    'sticky left-0 z-10 border-b border-l-4 border-b-gray-100 px-2 py-1 text-left font-normal dark:border-b-gray-800',
                    teamColor(group.team.id).bar,
                    isPicked(row.m.studentId)
                      ? 'bg-primary-50 ring-2 ring-inset ring-primary-500 dark:bg-primary-950'
                      : 'bg-white dark:bg-gray-900',
                  ]"
                >
                  <div :class="['flex items-center gap-1 max-sm:w-36', workbenchView === 'students' ? 'sm:w-46' : '']">
                    <button
                      :id="`wb-${row.m.studentId}`"
                      type="button"
                      class="min-w-0 flex-1 cursor-pointer rounded text-left focus-visible:outline-2 focus-visible:outline-primary-500"
                      :aria-pressed="isPicked(row.m.studentId)"
                      :title="isPicked(row.m.studentId) ? 'Selected. Click to clear' : 'Select to see their picks or try a swap'"
                      @click="pickForCompare(row.m.studentId, group.team.id)"
                    >
                      <span class="block truncate font-medium">
                        {{ row.m.Student.firstName }} {{ row.m.Student.lastName }}
                      </span>
                      <span class="flex flex-wrap items-center gap-1 text-xs text-gray-500">
                        <span class="truncate">{{ majorOf(row.m.studentId) }}</span>
                        <UBadge v-if="boardIs3200(row.m.studentId)" color="neutral" variant="subtle" size="sm">
                          3200
                        </UBadge>
                        <UBadge v-if="boardIsNoBid(row.m.studentId)" color="neutral" variant="subtle" size="sm">
                          no bid
                        </UBadge>
                        <UBadge
                          v-if="
                            workbenchView === 'students' &&
                            !boardIsNoBid(row.m.studentId) &&
                            !boardRank(row.m.studentId, group.team.projectId)
                          "
                          color="neutral"
                          variant="subtle"
                          size="sm"
                        >
                          didn't pick this
                        </UBadge>
                      </span>
                      <span
                        v-if="movedFrom.has(row.m.studentId)"
                        class="flex items-center gap-1 text-xs text-primary"
                      >
                        <UIcon name="i-heroicons-arrow-uturn-right" class="size-3.5 shrink-0" aria-hidden="true" />
                        <span class="truncate">
                          moved from {{ movedFrom.get(row.m.studentId)!.from.projectName }}
                        </span>
                      </span>
                    </button>
                    <UButton
                      :icon="row.m.locked ? 'i-heroicons-lock-closed' : 'i-heroicons-lock-open'"
                      :aria-label="row.m.locked ? 'Unlock student' : 'Lock student'"
                      :title="row.m.locked ? 'Locked. Click to unlock' : 'Unlocked. Click to lock'"
                      size="xs"
                      :color="row.m.locked ? 'error' : 'neutral'"
                      variant="ghost"
                      class="shrink-0"
                      :loading="lockingStudentKey === row.m.studentId"
                      @click="toggleStudentLock(row.m.studentId, group.team.id, !row.m.locked)"
                    />
                  </div>
                </th>
                <template v-if="workbenchView === 'students'">
                  <td
                    v-for="pick in studentPicks(row.m.studentId, group.team.id)"
                    :key="pick.rank"
                    class="border-b border-l border-gray-100 p-1 align-middle dark:border-gray-800"
                  >
                    <div
                      v-if="!pick.name"
                      class="flex min-h-11 items-center justify-center text-xs text-dimmed"
                    >
                      —<span class="sr-only">No {{ ordinal(pick.rank) }} pick</span>
                    </div>
                    <div
                      v-else-if="pick.here"
                      :title="pick.title"
                      :class="[
                        'flex min-h-11 items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold',
                        pickLevel(pick.rank).solid,
                      ]"
                    >
                      <UIcon name="i-heroicons-map-pin-20-solid" class="size-4 shrink-0" aria-hidden="true" />
                      <span class="line-clamp-2">{{ pick.name }}</span>
                      <span class="sr-only">(here now)</span>
                    </div>
                    <button
                      v-else
                      type="button"
                      :disabled="boardBusy || !pick.team || pick.locked"
                      :title="pick.title"
                      :aria-label="pick.title"
                      :class="[
                        'flex min-h-11 w-full items-center justify-between gap-1 rounded-md px-2 py-1 text-left text-xs transition-shadow focus-visible:outline-2 focus-visible:outline-primary-500',
                        pickLevel(pick.rank).soft,
                        pick.team && !pick.locked
                          ? 'cursor-pointer hover:ring-2 hover:ring-primary-500'
                          : 'opacity-70',
                      ]"
                      @click="pick.team && requestMove(row.m.studentId, group.team.id, pick.team.id)"
                    >
                      <span class="line-clamp-2">{{ pick.name }}</span>
                      <UIcon v-if="pick.locked" name="i-heroicons-lock-closed" class="size-3.5 shrink-0" />
                      <span v-else-if="pick.team" class="shrink-0 tabular-nums">
                        {{ pick.size >= config.max_team_size ? 'full' : `${pick.size}/${config.max_team_size}` }}
                      </span>
                    </button>
                  </td>
                </template>
                <td
                  v-for="cell in workbenchView === 'projects' ? row.cells : []"
                  :key="cell.col.id"
                  :class="[
                    'border-b border-l border-gray-100 p-1 text-center dark:border-gray-800',
                    boardDropTarget === cell.col.id ? 'bg-primary-50 dark:bg-primary-950/40' : '',
                  ]"
                  @dragover="onTeamDragOver($event, cell.col.id)"
                  @drop.prevent.stop="onTeamDrop(cell.col.id)"
                >
                  <div
                    v-if="cell.here"
                    :class="[
                      'flex min-h-9 items-center justify-center gap-1 rounded-md px-2 font-semibold',
                      pickLevel(cell.rank).solid,
                    ]"
                    :title="cell.title"
                  >
                    <UIcon name="i-heroicons-map-pin-20-solid" class="size-4" aria-hidden="true" />
                    {{ cell.rank ? cell.text : 'Not picked' }}
                    <span class="sr-only">{{ cell.title }}</span>
                  </div>
                  <button
                    v-else
                    type="button"
                    :disabled="boardBusy"
                    :title="cell.title"
                    :aria-label="cell.title"
                    :class="[
                      'group/cell flex min-h-9 w-full cursor-pointer items-center justify-center gap-1 rounded-md px-2 hover:ring-2 hover:ring-primary-500 focus-visible:outline-2 focus-visible:outline-primary-500 disabled:cursor-wait',
                      cell.rank ? pickLevel(cell.rank).soft : 'text-dimmed',
                    ]"
                    @click="requestMove(row.m.studentId, group.team.id, cell.col.id)"
                  >
                    <!-- Pointing at a cell spells out the move: their pick now → after. -->
                    <span class="flex items-center gap-1 group-hover/cell:hidden">
                      {{ cell.text }}
                      <UIcon
                        v-if="cell.style === MOVE_STYLE.better"
                        name="i-heroicons-arrow-up"
                        class="size-3.5 text-success"
                        aria-hidden="true"
                      />
                    </span>
                    <span class="hidden text-xs whitespace-nowrap group-hover/cell:inline">
                      {{ cell.now ? ordinal(cell.now) : 'none' }} → {{ cell.rank ? cell.text : 'none' }}
                    </span>
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <p v-if="workbenchTeams.length" class="text-xs text-gray-500">
          {{
            workbenchView === 'projects'
              ? 'Click a cell or drag a row to move someone. You can undo it.'
              : "Click one of a student's picks to move them there. You can undo it."
          }}
        </p>
      </div>

      <!-- Who has gone where since the version this board came from. -->
      <section
        v-if="boardMoves.length && compareVersion"
        class="bg-default border-default rounded-lg border text-sm"
      >
        <button
          type="button"
          class="flex w-full cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 rounded-lg px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-primary-500"
          :aria-expanded="boardMovesOpen"
          @click="boardMovesOpen = !boardMovesOpen"
        >
          <UIcon
            name="i-heroicons-chevron-right"
            :class="['size-4 transition-transform', boardMovesOpen ? 'rotate-90' : '']"
          />
          <span class="font-medium">
            {{ boardMoves.length }} {{ boardMoves.length === 1 ? 'student' : 'students' }} moved since
            Version {{ compareVersion.number }}
          </span>
          <span class="text-gray-500">{{ boardMovesSummary }}</span>
        </button>
        <ul v-if="boardMovesOpen" class="divide-default border-default divide-y border-t">
          <li
            v-for="move in boardMoves"
            :key="move.studentId"
            class="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2"
          >
            <span class="w-44 truncate font-medium">{{ studentName(move.studentId) }}</span>
            <span class="flex min-w-0 flex-wrap items-center gap-2">
              <template v-for="(side, i) in [move.from, move.to]" :key="side.id">
                <UIcon v-if="i" name="i-heroicons-arrow-right" class="size-4 text-dimmed" aria-label="to" />
                <span>{{ side.projectName }}</span>
                <span
                  :class="[
                    'rounded px-1.5 py-0.5 text-xs whitespace-nowrap',
                    pickLevel(i ? move.after : move.before).soft,
                  ]"
                >
                  {{ (i ? move.after : move.before) ? ordinal((i ? move.after : move.before)!) : 'Not picked' }}
                </span>
              </template>
            </span>
            <UButton
              label="Put back"
              icon="i-heroicons-arrow-uturn-left"
              size="xs"
              color="neutral"
              variant="ghost"
              class="ms-auto"
              :aria-label="`Put ${studentName(move.studentId)} back on ${move.from.projectName}`"
              :title="
                isTeamLocked(move.from.id) || isTeamLocked(move.to.id)
                  ? 'One of these teams is locked'
                  : undefined
              "
              :disabled="boardBusy || isTeamLocked(move.from.id) || isTeamLocked(move.to.id)"
              @click="requestMove(move.studentId, move.to.id, move.from.id)"
            />
          </li>
        </ul>
      </section>

      <div
        :class="[
          'space-y-2 rounded-lg px-2 py-1 transition-colors',
          boardDropTarget === 'grid'
            ? 'bg-primary-50 ring-1 ring-primary-500 dark:bg-primary-950/40'
            : canDropTeamOn('grid')
              ? 'ring-1 ring-primary-400'
              : '',
        ]"
        @dragover="onAreaDragOver($event, 'grid')"
        @dragleave="boardDropTarget === 'grid' && (boardDropTarget = null)"
        @drop.prevent="onAreaDrop('grid')"
      >
        <h3 class="flex items-center gap-1.5 font-medium">
          All teams <span class="font-normal text-gray-500">({{ gridTeams.length }})</span>
          <InfoTip
            text="Click a team to bring it up. The padlock locks it, which makes it a project. ⚠ means a team is too small, too big, or short on 3200s. Point at it to see why."
          />
          <span v-if="warnedTeamCount" class="ms-2 flex items-center gap-1 text-sm font-normal text-warning">
            <UIcon name="i-heroicons-exclamation-triangle" />
            {{ warnedTeamCount }} {{ warnedTeamCount === 1 ? 'team needs' : 'teams need' }} a look
          </span>
        </h3>
        <p v-if="!gridTeams.length" class="text-sm text-gray-500">
          Every team is on the Workbench.
        </p>
        <TransitionGroup
          tag="div"
          move-class="transition-transform duration-300"
          class="grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]"
        >
          <div
            v-for="team in gridTeams"
            :id="`team-card-${team.id}`"
            :key="team.id"
            :draggable="!isTeamLocked(team.id)"
            :class="[
              'rounded-lg border p-2.5 text-sm',
              isTeamLocked(team.id)
                ? 'border-gray-200 bg-gray-50 dark:border-gray-800 dark:bg-gray-900/60'
                : teamWarnings(team.id).length
                  ? 'cursor-pointer border-amber-300 bg-white hover:border-primary-400 active:cursor-grabbing dark:border-amber-500/40 dark:bg-gray-900 dark:hover:border-primary-500'
                  : 'cursor-pointer border-gray-200 bg-white hover:border-primary-400 active:cursor-grabbing dark:border-gray-800 dark:bg-gray-900 dark:hover:border-primary-500',
              boardDrag?.kind === 'team' && boardDrag.teamId === team.id ? 'opacity-40' : '',
              spotlightRanks
                ? spotlightRanks.has(team.projectId)
                  ? 'ring-2 ring-primary-500'
                  : 'opacity-40'
                : notTop3 && !offChoiceCountFor(team)
                  ? 'opacity-40'
                  : '',
              flashTeamId === team.id ? 'animate-pulse ring-2 ring-primary-500' : '',
            ]"
            :title="isTeamLocked(team.id) ? undefined : 'Click to bring up to the Workbench'"
            @dragstart="onBoardDragStart($event, { kind: 'team', teamId: team.id })"
            @dragend="onBoardDragEnd"
            @click="!isTeamLocked(team.id) && setAside(team.id)"
          >
            <div class="min-w-0 space-y-1">
              <div class="flex items-start justify-between gap-1">
                <div class="min-w-0">
                  <UBadge
                    v-if="spotlightRanks?.has(team.projectId)"
                    :label="`${rankText(spotlightRanks.get(team.projectId))} choice`"
                    color="primary"
                    variant="solid"
                    size="sm"
                    class="mb-1"
                  />
                  <div class="line-clamp-1 font-medium" :title="team.projectName">
                    {{ team.projectName }}
                  </div>
                </div>
                <!-- Padlock: red and closed when locked, green and open when not; one click toggles. -->
                <UButton
                  v-if="team.memberCount > 0"
                  :icon="isTeamLocked(team.id) ? 'i-heroicons-lock-closed' : 'i-heroicons-lock-open'"
                  :color="isTeamLocked(team.id) ? 'error' : 'success'"
                  :aria-label="isTeamLocked(team.id) ? 'Locked. Unlock team' : 'Unlocked. Lock team'"
                  :title="isTeamLocked(team.id) ? 'Locked. Click to unlock' : 'Unlocked. Click to lock'"
                  size="xs"
                  variant="ghost"
                  class="-me-1.5 -mt-1 shrink-0"
                  :loading="lockingTeamKey === team.id"
                  @click.stop="lockFromBoard(team.id, !isTeamLocked(team.id))"
                />
              </div>
              <div class="flex min-h-6 items-center justify-between gap-1 text-xs text-gray-500">
                <span class="flex items-center gap-1">
                  <span :class="sizeWarn(team.id) ? 'text-warning' : ''">
                    {{ team.memberCount }}/{{ config.max_team_size }}
                  </span>
                  ·
                  <span :class="warn3200(team.id) ? 'text-warning' : ''">
                    {{ boardCount3200(team.id) }} × 3200
                  </span>
                  <span
                    v-if="teamWarnings(team.id).length"
                    class="flex text-warning"
                    :title="teamWarnings(team.id).join('. ')"
                    :aria-label="teamWarnings(team.id).join('. ')"
                  >
                    <UIcon name="i-heroicons-exclamation-triangle" class="size-3.5" />
                  </span>
                </span>
                <!-- Staff call a fully locked team a project; one still being worked on is a team. -->
                <template v-if="team.memberCount > 0">
                  <UBadge
                    v-if="isTeamLocked(team.id)"
                    label="Project"
                    icon="i-heroicons-check-badge"
                    color="success"
                    variant="subtle"
                    size="sm"
                  />
                  <UButton
                    v-else
                    label="Improve"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    class="-me-1.5"
                    @click.stop="openImprove(team.id)"
                  />
                </template>
              </div>
              <div
                v-if="team.memberCount > 0"
                class="flex h-1 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700"
                :title="pickMixTitle(team)"
                role="img"
                :aria-label="pickMixTitle(team)"
              >
                <span v-for="p in pickMix(team)" :key="p.label" :class="p.bar" :style="{ flexGrow: p.count }" />
              </div>
              <ul class="space-y-1 pt-0.5 text-xs">
                <li
                  v-for="m in cardMembers(team.id, team.projectId)"
                  :key="m.id"
                  class="flex items-center justify-between gap-1"
                >
                  <span class="flex min-w-0 items-center gap-1">
                    <UIcon
                      v-if="m.locked && !isTeamLocked(team.id)"
                      name="i-heroicons-lock-closed"
                      class="shrink-0 text-error"
                    />
                    <span class="truncate text-gray-800 dark:text-gray-200">
                      {{ m.Student.firstName }} {{ m.Student.lastName[0] }}.
                    </span>
                    <UBadge
                      v-if="boardIs3200(m.studentId)"
                      color="neutral"
                      variant="subtle"
                      size="xs"
                      class="shrink-0"
                    >
                      3200
                    </UBadge>
                    <UBadge
                      v-if="boardIsNoBid(m.studentId)"
                      color="neutral"
                      variant="subtle"
                      size="xs"
                      class="shrink-0"
                    >
                      no bid
                    </UBadge>
                  </span>
                  <span
                    :class="['shrink-0 tabular-nums', pickTone(boardRank(m.studentId, team.projectId))]"
                    :title="`Their ${rankText(boardRank(m.studentId, team.projectId))} pick`"
                  >
                    {{ boardRank(m.studentId, team.projectId) ? ordinal(boardRank(m.studentId, team.projectId)!) : 'none' }}
                  </span>
                </li>
                <li v-if="!team.memberCount" class="text-gray-500">No members yet</li>
                <template v-else-if="only3200">
                  <li v-if="!boardCount3200(team.id)" class="text-warning">No 3200s</li>
                  <li class="text-gray-500">
                    +{{ membershipsForTeam(team.id).length - boardCount3200(team.id) }} others
                  </li>
                </template>
                <template v-else-if="notTop3">
                  <li v-if="!offChoiceCountFor(team)" class="text-gray-500">Everyone got a top 3 pick</li>
                  <li v-else-if="offChoiceCountFor(team) < team.memberCount" class="text-gray-500">
                    +{{ team.memberCount - offChoiceCountFor(team) }} in their top 3
                  </li>
                </template>
              </ul>
            </div>
          </div>
        </TransitionGroup>
      </div>
    </section>

    <FinalizeStep
      v-if="activeSection === FINALIZE_STEP"
      v-model:day="meetingDay"
      :semester-id="semesterId"
      :semester-name="semesterName"
      :min-team-size="config.min_team_size"
      :max-team-size="config.max_team_size"
      :min3200="minUpperclassPerProject"
      :board-version="boardVersion"
      :board-is-saved="boardIsSaved"
      :board-is-final="boardIsFinal"
      :busy="versionBusy"
      :version-error="versionError"
      @make-final="finalizeBoard"
      @undo-final="undoFinalBoard"
      @export-teams="exportTeams(meetingDay)"
      @go-manage="activeSection = MANAGE_STEP"
      @open-teams="openTeamsFromFinalize"
    />

  </UContainer>

    <nav
      class="sticky bottom-0 z-30 flex shrink-0 print:hidden flex-row-reverse items-center justify-between border-t border-gray-200 bg-default px-4 py-2 sm:top-0 sm:bottom-auto sm:h-screen sm:w-24 sm:flex-col sm:border-t-0 sm:border-l sm:px-0 sm:py-8 dark:border-gray-800"
      aria-label="Next and back"
    >
      <div class="flex flex-row-reverse items-center gap-2 px-2 text-center sm:flex-col">
        <template v-if="activeSection < STEP_COUNT">
          <UButton
            icon="i-heroicons-arrow-right"
            size="xl"
            class="rounded-full disabled:opacity-30 aria-disabled:opacity-30"
            :disabled="!!nextBlocker"
            aria-label="Next step"
            @click="goNext"
          />
          <span class="text-xs text-gray-500">{{ nextBlocker ?? 'Next' }}</span>
        </template>
      </div>
      <div v-if="activeSection > 1" class="flex items-center gap-2 sm:flex-col">
        <UButton
          icon="i-heroicons-arrow-left"
          size="xl"
          color="neutral"
          variant="soft"
          class="rounded-full"
          aria-label="Previous step"
          @click="activeSection--"
        />
        <span class="text-xs text-gray-500">Back</span>
      </div>
    </nav>
  </div>
</template>
