<script setup lang="ts">
  import { computed } from 'vue'

  const props = defineProps<{ status: string }>()

  // A faint tint with text of the same colour; both follow light/dark.
  const colors: Record<string, string> = {
    Active: 'var(--ui-success)',
    New: 'var(--ui-info)',
    'In Progress': 'var(--ui-success)',
    Paused: 'var(--ui-warning)',
    Completed: 'var(--ui-text-muted)',
    Dropped: 'var(--ui-error)',
  }

  const style = computed(() => {
    const color = colors[props.status] ?? 'var(--ui-text-muted)'
    return { color, background: `color-mix(in srgb, ${color} 12%, transparent)` }
  })
</script>

<template>
  <span class="badge" :style="style">{{ status === 'Dropped' ? 'Withdraw' : status }}</span>
</template>
