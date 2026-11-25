<script setup lang="ts">
  import ModalFooter from '~/components/modals/ModalFooter.vue'

  // Confirms one Workbench move: who, from which project to which, what it does to
  // their pick, and any rule the move would break. Warnings never block; the call
  // is staff's.
  const props = defineProps<{
    studentName: string
    fromName: string
    toName: string
    /** Tailwind classes for each project's colour dot. */
    fromDot: string
    toDot: string
    before: string
    after: string
    direction: 'better' | 'worse' | 'same'
    warnings: string[]
  }>()
  const emit = defineEmits<{ close: [confirmed: boolean] }>()

  const DIRECTION = {
    better: { color: 'success', icon: 'i-heroicons-arrow-up', text: 'A higher pick for them' },
    worse: { color: 'error', icon: 'i-heroicons-arrow-down', text: 'A lower pick for them' },
    same: { color: 'neutral', icon: 'i-heroicons-minus', text: 'The same pick either way' },
  } as const
  const direction = computed(() => DIRECTION[props.direction])
</script>

<template>
  <UModal
    :title="`Move ${props.studentName}?`"
    description="Moves them now. You can move them back the same way."
    :ui="{ footer: 'justify-end', description: 'sr-only' }"
    @close="emit('close', false)"
  >
    <template #body>
      <div class="space-y-4 text-sm">
        <div class="flex flex-wrap items-center gap-2">
          <span class="flex items-center gap-1.5">
            <span :class="['size-2.5 shrink-0 rounded-full', props.fromDot]" />
            {{ props.fromName }}
          </span>
          <UIcon name="i-heroicons-arrow-right" class="text-gray-400" />
          <span class="flex items-center gap-1.5 font-medium">
            <span :class="['size-2.5 shrink-0 rounded-full', props.toDot]" />
            {{ props.toName }}
          </span>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <span class="text-gray-500">Their pick:</span>
          <span>{{ props.before }}</span>
          <UIcon name="i-heroicons-arrow-right" class="text-gray-400" />
          <UBadge
            :color="direction.color"
            :trailing-icon="direction.icon"
            variant="subtle"
          >
            {{ props.after }}
          </UBadge>
          <span class="text-xs text-gray-500">{{ direction.text }}</span>
        </div>

        <ul v-if="props.warnings.length" class="space-y-1 text-amber-600 dark:text-amber-400">
          <li v-for="w in props.warnings" :key="w" class="flex items-start gap-1.5">
            <UIcon name="i-heroicons-exclamation-triangle" class="mt-0.5 shrink-0" />
            {{ w }}
          </li>
        </ul>
        <p v-else class="flex items-center gap-1.5 text-gray-500">
          <UIcon name="i-heroicons-check-circle" class="text-green-500" />
          No rules broken by this move.
        </p>
      </div>
    </template>

    <template #footer>
      <ModalFooter
        :confirm-label="`Move to ${props.toName}`"
        :confirm-color="props.warnings.length ? 'neutral' : 'primary'"
        @cancel="emit('close', false)"
        @confirm="emit('close', true)"
      />
    </template>
  </UModal>
</template>
