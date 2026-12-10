<script setup lang="ts">
  // Every record in editable tables: add, edit and remove projects, students and partners, with
  // their contacts, enrollments, choices and teams. This owns the semester filter and the active
  // tab, and gates both: a tab holding staged changes is asked before either moves. Switching tabs
  // matters as much as switching semester — UTabs unmounts the inactive panel, which would take its
  // staged work with it silently (§2.3.2). The Database page asks through `confirmDiscard` before
  // leaving this tab, for the same reason.

  const props = defineProps<{ initialTab?: string; initialSemesterId?: string }>()

  const { semesterId, request, confirmDiscard } = provideSemesterFilter(props.initialSemesterId)

  const items = [
    { label: 'Projects', value: 'projects', slot: 'projects' as const },
    { label: 'Students', value: 'students', slot: 'students' as const },
    { label: 'Partners', value: 'partners', slot: 'partners' as const },
  ]

  const activeTab = ref(props.initialTab ?? 'projects')

  async function setTab(next: any) {
    const value = String(next)
    if (value === activeTab.value) return
    if (await confirmDiscard('Switching tabs will discard everything you have staged here.')) {
      activeTab.value = value
    }
  }

  defineExpose({ confirmDiscard })
</script>

<template>
  <UContainer class="space-y-6 py-8">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h1 class="text-xl font-bold">All records</h1>
      <SemesterFilter :model-value="semesterId" @update:model-value="request" />
    </div>

    <UTabs :items="items" :model-value="activeTab" class="w-full" @update:model-value="setTab">
      <template #projects><ProjectsTab /></template>
      <template #students><StudentsTab /></template>
      <template #partners><PartnersTab /></template>
    </UTabs>
  </UContainer>
</template>
