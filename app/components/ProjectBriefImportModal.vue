<script setup lang="ts">
  import ProjectPdfImport from './ProjectPdfImport.vue'
  defineProps<{ pdfFiles?: File[]; expectedDay?: string; semesterId?: string }>()
  const open = defineModel<boolean>('open', { default: false })
  const emit = defineEmits<{ saved: [count: number] }>()
  const busy = ref(false)
</script>
<template>
  <UModal
    v-model:open="open"
    title="Review project briefs"
    description="Review PDF descriptions and requested skills before saving them for team formation."
    :dismissible="!busy"
    :close="!busy"
    :ui="{ content: 'sm:max-w-3xl' }"
  >
    <template #body>
      <ProjectPdfImport
        :files="pdfFiles"
        :expected-day="expectedDay"
        :semester-id="semesterId"
        @busy="busy = $event"
        @saved="emit('saved', $event)"
      />
    </template>
    <template #footer>
      <UButton
        label="Close"
        color="neutral"
        variant="ghost"
        :disabled="busy"
        @click="open = false"
      />
    </template>
  </UModal>
</template>
