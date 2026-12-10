<script setup lang="ts">
  import type { ProjectRead } from '#server/services/projectService'
  import type { ProjectPdfResult } from '#server/services/projectPdfService'
  import { preparePdfRows, previewPdfUpdates, type PdfImportRow } from '~/utils/projectPdfImport'

  const props = defineProps<{ files?: File[]; expectedDay?: string; semesterId?: string }>()
  const emit = defineEmits<{ busy: [value: boolean]; saved: [count: number] }>()
  const rawProjects = ref<ProjectRead[]>([])
  async function refresh() {
    rawProjects.value = await $fetch<ProjectRead[]>('/api/projects', {
      query: { semesterId: props.semesterId },
    })
  }
  const projects = computed(() =>
    rawProjects.value.filter(
      (p) =>
        !props.semesterId ||
        p.Teams.some(
          (team) =>
            team.semesterId === props.semesterId &&
            (!props.expectedDay || team.meetingDay === props.expectedDay)
        )
    )
  )
  const rows = ref<PdfImportRow[]>([])
  const pdfFiles = ref<File[]>([])
  const loading = ref(false),
    saving = ref(false),
    error = ref(''),
    success = ref('')
  const acknowledgeReplace = ref(false)
  const busy = computed(() => loading.value || saving.value)
  watch(busy, (value) => emit('busy', value))
  const preview = computed(() => previewPdfUpdates(rows.value, projects.value))
  const briefCount = computed(
    () => new Set(rows.value.map((r) => `${r.sourceFile}:${r.pageStart}`)).size
  )
  const items = computed(() => [
    { label: 'Choose a database project', value: '' },
    ...projects.value.map((p) => ({ label: `${p.name} — ${p.Partner.name}`, value: p.id })),
  ])
  watch(
    rows,
    () => {
      acknowledgeReplace.value = false
    },
    { deep: true }
  )

  async function loadPdfs(value: File[] | null | undefined) {
    const files = value ?? []
    pdfFiles.value = files
    if (!files.length) return
    loading.value = true
    try {
      await refresh()
      await loadFiles(files)
    } catch {
      error.value = 'Projects could not refresh. Try selecting the PDFs again.'
    } finally {
      loading.value = false
    }
  }

  watch(
    () => props.files,
    async (files) => {
      if (!files?.length) return
      loading.value = true
      try {
        // Combined upload imports bids first; reload identities before matching their PDFs.
        await refresh()
        await loadFiles(files)
      } catch {
        error.value =
          'Bids were imported, but projects could not refresh. Reopen the PDF import and try again.'
      } finally {
        loading.value = false
      }
    },
    { immediate: true }
  )

  async function loadFiles(files: File[]) {
    error.value = ''
    success.value = ''
    if (!files.length) return
    if (
      files.length > 5 ||
      files.some((f) => f.size > 10_000_000 || !f.name.toLowerCase().endsWith('.pdf'))
    ) {
      error.value = 'Choose up to five PDFs, each smaller than 10 MB.'
      return
    }
    loading.value = true
    try {
      const extracted: PdfImportRow[] = []
      for (const file of files) {
        const body = new FormData()
        body.append('file', file)
        const result = await $fetch<ProjectPdfResult>('/api/projects/pdf-preview', {
          method: 'POST',
          body,
        })
        if (
          props.expectedDay &&
          result.projects.some((p) => p.day && p.day.toUpperCase() !== props.expectedDay)
        )
          throw new Error('This PDF is for a different lab day. Choose the PDF for this bid file.')
        extracted.push(...preparePdfRows(result.projects, file.name, projects.value))
      }
      rows.value = extracted
    } catch (e: any) {
      error.value = `${e?.data?.message ?? e?.message ?? 'Could not read the selected PDFs.'} This PDF selection was not loaded. No descriptions were saved.`
    } finally {
      loading.value = false
    }
  }

  async function save() {
    if (
      busy.value ||
      preview.value.errors.length ||
      !preview.value.updates.length ||
      (preview.value.replacing && !acknowledgeReplace.value)
    )
      return
    saving.value = true
    error.value = ''
    success.value = ''
    try {
      const result = await $fetch<{ updated: number }>('/api/projects/descriptions', {
        method: 'POST',
        body: { projects: preview.value.updates },
      })
      // Clear committed edits before refreshing: a failed refresh must never invite a repeat write.
      rows.value = []
      success.value = `Saved descriptions and requested skills for ${result.updated} projects.`
      emit('saved', result.updated)
      try {
        await refresh()
        await refreshNuxtData('projects')
      } catch {
        error.value = 'The save succeeded, but the project list could not refresh. Reload the page.'
      }
    } catch (e: any) {
      error.value = e?.data?.message ?? 'Import failed. Nothing was saved.'
    } finally {
      saving.value = false
    }
  }
</script>

<template>
  <div class="space-y-4">
    <p>
      Upload student bids first so their projects exist, then choose the Wednesday and Thursday
      project PDFs. Review the extracted text and project matches before saving. Uploading alone
      does not change records.
    </p>
    <UFormField
      label="Project PDFs"
      help="EPICS project slides with selectable text. Up to five files, 10 MB each. Scanned PDFs need OCR first."
    >
      <UFileUpload
        :model-value="pdfFiles"
        accept=".pdf,application/pdf"
        multiple
        layout="list"
        icon="i-heroicons-arrow-up-tray"
        label="Drop project PDFs here or click to browse"
        :disabled="busy"
        class="w-full"
        :ui="{ base: 'min-h-0 border-dashed py-3', label: 'mt-1 text-sm' }"
        @update:model-value="loadPdfs"
      />
    </UFormField>
    <p v-if="loading" role="status">Reading project descriptions and requested skills…</p>
    <UAlert v-if="error" color="error" :description="error" />
    <UAlert v-if="success" color="success" :description="success" />
    <template v-if="rows.length">
      <p>
        {{ briefCount }} briefs found · {{ rows.filter((r) => !r.projectId).length }} need a project
        match · {{ preview.updates.length }} selected to save
      </p>
      <p class="text-sm">
        Unique exact names and verified aliases are matched automatically. Choose a project for
        unmatched briefs, or leave them unchecked. Matches are limited to this semester and lab day.
        Check the PDF term and partner before saving: descriptions belong to the project and are
        shared across semesters.
      </p>
      <div class="flex gap-2">
        <UButton
          label="Select matched briefs"
          variant="soft"
          :disabled="busy"
          @click="rows.forEach((r) => (r.selected = !!r.projectId && !r.warnings.length))"
        />
        <UButton
          label="Uncheck all"
          variant="ghost"
          :disabled="busy"
          @click="rows.forEach((r) => (r.selected = false))"
        />
      </div>
      <div class="max-h-[50vh] space-y-4 overflow-auto pr-2">
        <section
          v-for="(row, index) in rows"
          :key="`${row.sourceFile}-${index}`"
          class="space-y-2 border-b border-gray-200 pb-4"
        >
          <UCheckbox v-model="row.selected" :label="row.targetName || row.name" :disabled="busy" />
          <p v-if="row.aliasMatched" class="text-sm">
            Matched using a verified project-name alias.
          </p>
          <p v-if="row.targetName" class="text-sm">
            Shared PDF brief: {{ row.name }}. The source covers both hardware and software; review
            the text for this team before saving.
          </p>
          <p class="text-sm">
            {{ row.sourceFile }} · pages {{ row.pageStart }}–{{ row.pageEnd }} ·
            {{ row.term || 'Term not found' }} · {{ row.day || 'Day not found' }}
          </p>
          <p v-if="row.partner" class="text-sm">
            Organization from PDF: {{ row.partner }}. Verify the selected partner.
          </p>
          <UFormField label="Save to project">
            <USelect v-model="row.projectId" :items="items" class="w-full" :disabled="busy" />
          </UFormField>
          <UAlert
            v-for="warning in row.warnings"
            :key="warning"
            color="warning"
            :description="warning"
          />
          <details>
            <summary class="cursor-pointer text-sm font-medium">
              Review and edit description and skills
            </summary>
            <div class="mt-3 space-y-3">
              <UFormField label="Project objectives and description">
                <UTextarea v-model="row.description" :rows="6" class="w-full" :disabled="busy" />
              </UFormField>
              <UFormField
                label="Requested skills and qualifications"
                help="These are saved separately and included in the description used for skill matching."
              >
                <UTextarea v-model="row.skills" :rows="4" class="w-full" :disabled="busy" />
              </UFormField>
            </div>
          </details>
        </section>
      </div>
      <UAlert v-if="preview.errors.length" color="error" :description="preview.errors.join(' ')" />
      <UCheckbox
        v-if="preview.replacing"
        v-model="acknowledgeReplace"
        :disabled="busy"
        :label="`Replace existing descriptions or skills on ${preview.replacing} selected projects. These changes apply across semesters.`"
      />
      <UButton
        :label="`Save ${preview.updates.length} project briefs`"
        :loading="saving"
        :disabled="
          busy ||
          !preview.updates.length ||
          !!preview.errors.length ||
          (!!preview.replacing && !acknowledgeReplace)
        "
        @click="save"
      />
    </template>
  </div>
</template>
