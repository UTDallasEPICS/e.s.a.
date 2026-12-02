<script setup lang="ts">
  import { ref, computed, watch } from 'vue'
  import {
    projects,
    partners,
    students,
    semesters,
    teams,
    getMentorNames,
    getPartnerById,
    getSemesterLabel,
    latestSemesterId,
  } from '../data'
  import type { Project } from '../data'
  import StatusBadge from './StatusBadge.vue'
  import type { PinnedItem } from '../types'
  import { saveProject, saveProjectSkills } from '../contentStore'
  import type { ProjectEdit } from '../contentStore'
  import { errorMessage } from '~/utils/errors'

  const semFilter = useState<string>('epics-selected-semester', () => latestSemesterId.value)
  const statusFilter = ref('all')
  const partnerFilter = ref('all')
  const projectSearchDraft = ref('')
  const projectSearch = ref('')
  const expanded = ref<string | null>(null)
  const selectedSemester = ref<Record<string, string>>({})
  const editingProjectId = ref<string | null>(null)
  const editingSkillsKey = ref<string | null>(null)
  const skillDraft = ref('')
  const editDraft = ref<ProjectEdit | null>(null)
  const saving = ref(false)
  const toast = useToast()
  const props = defineProps<{
    initialProjectId?: string | null
    initialSemesterId?: string | null
    pinnedItems: PinnedItem[]
  }>()
  const emit = defineEmits<{
    openStudent: [studentId: string]
    togglePin: [item: PinnedItem]
    editRecords: []
  }>()

  watch(
    [() => props.initialProjectId, () => props.initialSemesterId],
    ([projectId, semesterId]) => {
      if (!projectId) return
      expanded.value = projectId
      const project = projects.find((item) => item.id === projectId)
      selectedSemester.value[projectId] =
        semesterId && project?.semesters.includes(semesterId)
          ? semesterId
          : (project?.semesters[project.semesters.length - 1] ?? '')
    },
    { immediate: true }
  )

  const filtered = computed(() =>
    projects.filter((p) => {
      const query = projectSearch.value.trim().toLowerCase()
      const partner = getPartnerById(p.partnerId)
      const searchableText = [
        p.name,
        p.description,
        partner?.name ?? '',
        partner?.contact ?? '',
        partner?.email ?? '',
        ...p.skills,
        ...p.semesters.map((semesterId) => getMentorNames(p.id, semesterId)),
        ...p.semesters.map(getSemesterLabel),
      ]
        .join(' ')
        .toLowerCase()
      if (query && !searchableText.includes(query)) return false
      if (semFilter.value !== 'all' && !p.semesters.includes(semFilter.value)) return false
      if (statusFilter.value !== 'all' && p.status !== statusFilter.value) return false
      if (partnerFilter.value !== 'all' && p.partnerId !== partnerFilter.value) return false
      return true
    })
  )

  const currentPage = ref(1)
  const projectsPerPage = 10

  const totalPages = computed(() => Math.max(1, Math.ceil(filtered.value.length / projectsPerPage)))

  const paginatedProjects = computed(() => {
    const start = (currentPage.value - 1) * projectsPerPage
    return filtered.value.slice(start, start + projectsPerPage)
  })

  watch([projectSearch, semFilter, statusFilter, partnerFilter], () => {
    currentPage.value = 1
  })
  watch(totalPages, (pages) => {
    if (currentPage.value > pages) currentPage.value = pages
  })

  // Opened from another tab: show it whatever the filters say, on the page it's on.
  watch(
    () => props.initialProjectId,
    (projectId) => {
      const project = projects.find((item) => item.id === projectId)
      if (!project) return
      clearProjectSearch()
      statusFilter.value = partnerFilter.value = 'all'
      if (semFilter.value !== 'all' && !project.semesters.includes(semFilter.value))
        semFilter.value = 'all'
      nextTick(() => {
        const index = filtered.value.findIndex((item) => item.id === projectId)
        if (index >= 0) currentPage.value = Math.floor(index / projectsPerPage) + 1
      })
    },
    { immediate: true }
  )

  function closeProjectEdit() {
    editingProjectId.value = null
    editDraft.value = null
  }

  function cancelSkillsEdit() {
    editingSkillsKey.value = null
    skillDraft.value = ''
  }

  function applyProjectSearch() {
    projectSearch.value = projectSearchDraft.value.trim()
  }

  function clearProjectSearch() {
    projectSearchDraft.value = ''
    projectSearch.value = ''
  }

  function projectStudents(projectId: string, semesterId?: string) {
    const memberships = teams.filter(
      (team) => team.projectId === projectId && (!semesterId || team.semesterId === semesterId)
    )
    const studentIds = new Set(memberships.flatMap((team) => team.studentIds))
    return students.filter((student) => studentIds.has(student.id))
  }

  function openProject(projectId: string, projectSemesters: string[]) {
    const isOpening = expanded.value !== projectId
    expanded.value = isOpening ? projectId : null

    if (isOpening) {
      selectedSemester.value[projectId] =
        semFilter.value !== 'all' && projectSemesters.includes(semFilter.value)
          ? semFilter.value
          : (projectSemesters[projectSemesters.length - 1] ?? '')
    }
  }

  function currentSemester(projectId: string, projectSemesters: string[]) {
    return selectedSemester.value[projectId] ?? projectSemesters[projectSemesters.length - 1] ?? ''
  }

  // The database keeps one status per project, which is its latest semester's. Before
  // that it was new in its first semester and in progress after.
  function getProjectSemesterStatus(project: Project, semesterId: string): Project['status'] {
    if (semesterId === (project.semesters.at(-1) ?? '')) return project.status
    return semesterId === project.semesters[0] ? 'New' : 'In Progress'
  }

  function isPinned(projectId: string) {
    return props.pinnedItems.some((item) => item.key === `project:${projectId}`)
  }

  function beginEdit(project: Project) {
    editingProjectId.value = project.id
    editDraft.value = {
      name: project.name,
      partnerId: project.partnerId,
      status: project.status,
      description: project.description,
    }
  }

  async function save(work: () => Promise<void>, done: string) {
    saving.value = true
    try {
      await work()
      toast.add({ title: done, color: 'success' })
      return true
    } catch (e) {
      toast.add({ title: "Couldn't save", description: errorMessage(e), color: 'error' })
      return false
    } finally {
      saving.value = false
    }
  }

  async function confirmSaveProject() {
    const id = editingProjectId.value
    const draft = editDraft.value
    if (!id || !draft || !draft.name.trim()) return
    const edit = { ...draft, name: draft.name.trim(), description: draft.description.trim() }
    if (await save(() => saveProject(id, edit), `Saved ${edit.name}`)) closeProjectEdit()
  }

  function beginSkillEdit(project: Project) {
    editingSkillsKey.value = project.id
    skillDraft.value = project.skills.join(', ')
  }

  async function confirmSaveSkills(project: Project) {
    const skills = Array.from(
      new Set(
        skillDraft.value
          .split(',')
          .map((skill) => skill.trim())
          .filter(Boolean)
      )
    )
    if (await save(() => saveProjectSkills(project.id, skills), `Saved skills for ${project.name}`))
      cancelSkillsEdit()
  }
</script>

<template>
  <div style="padding: 28px 32px">
    <div class="section-title-row">
      <h1
        class="font-display"
        style="font-size: 20px; font-weight: 700; color: var(--ui-text-highlighted)"
      >
        Projects
      </h1>
      <button class="primary-button" @click="emit('editRecords')">Add or remove projects</button>
    </div>

    <div class="filter-bar" style="margin-bottom: 16px">
      <input
        v-model="projectSearchDraft"
        type="search"
        placeholder="Search title, partner, skill, or mentor…"
        style="width: 280px"
        @input="applyProjectSearch"
        @keydown.enter.prevent="applyProjectSearch"
      />
      <button class="primary-button compact-filter-button" @click="applyProjectSearch">
        Search
      </button>
      <button
        v-if="projectSearch"
        class="secondary-button compact-filter-button"
        @click="clearProjectSearch"
      >
        Clear
      </button>
      <select v-model="semFilter">
        <option value="all">All Semesters</option>
        <option v-for="s in semesters" :key="s.id" :value="s.id">{{ s.label }}</option>
      </select>
      <select v-model="statusFilter">
        <option value="all">All Statuses</option>
        <option value="New">New</option>
        <option value="In Progress">In Progress</option>
        <option value="Paused">Paused</option>
        <option value="Completed">Completed</option>
        <option value="Dropped">Dropped</option>
      </select>
      <select v-model="partnerFilter">
        <option value="all">All Partners</option>
        <option v-for="p in partners" :key="p.id" :value="p.id">{{ p.name }}</option>
      </select>
      <span style="color: var(--ui-text-muted); font-size: 12px; margin-left: auto"
        >{{ filtered.length }} projects</span
      >
    </div>

    <div style="display: flex; flex-direction: column; gap: 12px">
      <div
        v-for="pr in paginatedProjects"
        :key="pr.id"
        class="stat-card"
        style="padding: 0; overflow: hidden; cursor: pointer"
        @click="openProject(pr.id, pr.semesters)"
      >
        <div style="padding: 14px 20px; display: flex; align-items: center; gap: 16px">
          <div style="flex: 1">
            <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 4px">
              <span style="font-weight: 700; font-size: 14px; color: var(--ui-text-highlighted)">
                {{ pr.name }}
              </span>
              <StatusBadge
                :status="
                  getProjectSemesterStatus(
                    pr,
                    expanded === pr.id
                      ? currentSemester(pr.id, pr.semesters)
                      : semFilter !== 'all' && pr.semesters.includes(semFilter)
                        ? semFilter
                        : (pr.semesters[pr.semesters.length - 1] ?? '')
                  )
                "
              />
              <button
                class="pin-button"
                :class="{ active: isPinned(pr.id) }"
                @click.stop="
                  emit('togglePin', {
                    key: `project:${pr.id}`,
                    type: 'project',
                    id: pr.id,
                    title: pr.name,
                    subtitle: getPartnerById(pr.partnerId)?.name ?? '',
                  })
                "
              >
                {{ isPinned(pr.id) ? 'Pinned' : 'Pin' }}
              </button>
              <button class="secondary-button compact-button" @click.stop="beginEdit(pr)">
                Edit Project
              </button>
            </div>
            <div style="font-size: 12px; color: var(--ui-text-muted)">
              {{ [getPartnerById(pr.partnerId)?.name, pr.description].filter(Boolean).join(' · ') }}
            </div>
          </div>
          <div style="display: flex; gap: 20px; align-items: center">
            <div style="text-align: center">
              <div class="mono" style="font-weight: 700; font-size: 18px; color: var(--ui-text-highlighted)">
                {{ pr.semesters.length }}
              </div>
              <div style="font-size: 10.5px; color: var(--ui-text-muted)">semesters</div>
            </div>

            <span style="color: var(--ui-text-muted); font-size: 18px">
              {{ expanded === pr.id ? '▲' : '▼' }}
            </span>
          </div>
        </div>
        <form
          v-if="editingProjectId === pr.id && editDraft"
          class="project-edit-panel"
          @click.stop
          @submit.prevent="confirmSaveProject"
        >
          <div class="form-heading edit-heading">
            <div>
              <h2>Edit {{ pr.name }}</h2>
              <p>Contacts and semesters are edited in All records.</p>
            </div>
            <button class="cancel-button" type="button" @click="closeProjectEdit">Close</button>
          </div>
          <div class="form-grid">
            <label
              ><span>Project Title</span><input v-model="editDraft.name" type="text" required
            /></label>
            <label>
              <span>Community Partner</span>
              <select v-model="editDraft.partnerId">
                <option v-for="partner in partners" :key="partner.id" :value="partner.id">
                  {{ partner.name }}
                </option>
              </select>
            </label>
            <label>
              <span>Status</span>
              <select v-model="editDraft.status">
                <option value="New">New</option>
                <option value="In Progress">In Progress</option>
                <option value="Paused">Paused</option>
                <option value="Completed">Completed</option>
                <option value="Dropped">Dropped</option>
              </select>
            </label>
            <label class="form-span-full"
              ><span>Description</span><input v-model="editDraft.description" type="text"
            /></label>
          </div>
          <div class="confirmation-bar">
            <span>Saves to the database for everyone.</span>
            <button class="confirm-button" type="submit" :disabled="saving">Save Changes</button>
          </div>
        </form>
        <div v-if="expanded === pr.id" class="project-detail" @click.stop>
          <div class="semester-tabs" aria-label="Choose project semester">
            <button
              v-for="semesterId in pr.semesters"
              :key="semesterId"
              class="semester-tab"
              :class="{ active: currentSemester(pr.id, pr.semesters) === semesterId }"
              @click="selectedSemester[pr.id] = semesterId"
            >
              {{ getSemesterLabel(semesterId) }}
            </button>
          </div>
          <div class="project-detail-grid">
            <div class="project-roster">
              <div class="roster-heading">
                <div>
                  <div class="detail-label">
                    Student roster · {{ getSemesterLabel(currentSemester(pr.id, pr.semesters)) }}
                  </div>
                </div>
              </div>
              <div
                v-for="student in projectStudents(pr.id, currentSemester(pr.id, pr.semesters))"
                :key="student.id"
                class="roster-row"
              >
                <div>
                  <button class="record-link" @click="emit('openStudent', student.id)">
                    {{ student.name }}
                  </button>
                  <div class="muted-cell">{{ student.major }}</div>
                </div>
              </div>
              <div
                v-if="!projectStudents(pr.id, currentSemester(pr.id, pr.semesters)).length"
                class="empty-cell"
              >
                No student assignments recorded for this semester.
              </div>
            </div>
            <div>
              <div class="detail-label">Community partner contact</div>
              <div class="strong-cell">
                {{ getPartnerById(pr.partnerId)?.contact || 'Not provided' }}
              </div>
              <div class="muted-cell">{{ getPartnerById(pr.partnerId)?.email }}</div>
              <div class="muted-cell">{{ getPartnerById(pr.partnerId)?.phone }}</div>
            </div>
            <div>
              <template v-if="getMentorNames(pr.id, currentSemester(pr.id, pr.semesters))">
                <div class="detail-label">Project mentor</div>
                <div class="strong-cell">
                  {{ getMentorNames(pr.id, currentSemester(pr.id, pr.semesters)) }}
                </div>
              </template>
              <div class="team-skills-section">
                <div class="team-skills-heading">
                  <div class="detail-label">Skills needed</div>
                  <button class="text-button" @click="beginSkillEdit(pr)">
                    {{ pr.skills.length ? 'Edit Skills' : 'Add Skills' }}
                  </button>
                </div>
                <div v-if="editingSkillsKey === pr.id" class="skill-editor">
                  <input
                    v-model="skillDraft"
                    type="text"
                    placeholder="Enter skills separated by commas"
                    @keydown.enter.prevent="confirmSaveSkills(pr)"
                  />
                  <div class="confirm-actions">
                    <button
                      class="confirm-button"
                      :disabled="saving"
                      @click="confirmSaveSkills(pr)"
                    >
                      Save Skills
                    </button>
                    <button class="cancel-button" @click="cancelSkillsEdit">Cancel</button>
                  </div>
                  <span>Example: React, Python, CAD. Team formation uses these to break ties.</span>
                </div>
              </div>
              <div class="skill-list">
                <span v-for="skill in pr.skills" :key="skill" class="badge skill-badge">
                  {{ skill }}
                </span>
                <span v-if="!pr.skills.length" class="muted-cell"> No skills added yet. </span>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div v-if="!filtered.length" class="stat-card project-no-results">
        <strong>No projects found</strong>
        <span>Try a different project title, partner, skill, mentor, or filter selection.</span>
        <button v-if="projectSearch" class="secondary-button" @click="clearProjectSearch">
          Clear Search
        </button>
      </div>
    </div>

    <!-- Projects Pagination -->
    <div
      v-if="filtered.length > 0"
      style="
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-top: 16px;
        padding: 12px 4px;
      "
    >
      <span style="font-size: 13px; color: var(--ui-text-muted)">
        <template v-if="filtered.length === 0"> No projects found </template>
        <template v-else>
          Showing
          {{ (currentPage - 1) * projectsPerPage + 1 }}–{{
            Math.min(currentPage * projectsPerPage, filtered.length)
          }}
          of {{ filtered.length }} projects (Page {{ currentPage }} of {{ totalPages }})
        </template>
      </span>

      <div style="display: flex; gap: 8px">
        <button class="secondary-button" :disabled="currentPage === 1" @click="currentPage--">
          Previous
        </button>

        <button
          class="secondary-button"
          :disabled="currentPage === totalPages"
          @click="currentPage++"
        >
          Next
        </button>
      </div>
    </div>
  </div>
</template>
