<script setup lang="ts">
  import { partners, projects, students } from '../data'
  import StatusBadge from './StatusBadge.vue'

  function partnerProjects(partnerId: string) {
    return projects.filter((p) => p.partnerId === partnerId)
  }

  function partnerStudentCount(partnerId: string) {
    const prs = partnerProjects(partnerId)
    return new Set(
      prs.flatMap((pr) => students.filter((s) => s.projects.includes(pr.id)).map((s) => s.id))
    ).size
  }

  const emit = defineEmits<{ openProject: [projectId: string]; editRecords: [] }>()
</script>

<template>
  <div style="padding: 28px 32px">
    <div class="section-title-row">
      <h1
        class="font-display"
        style="font-size: 20px; font-weight: 700; color: var(--ui-text-highlighted)"
      >
        Project Partners
      </h1>
      <button class="primary-button" @click="emit('editRecords')">Add or edit partners</button>
    </div>
    <div
      style="display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 16px"
    >
      <div v-for="partner in partners" :key="partner.id" class="stat-card">
        <div
          style="
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            margin-bottom: 12px;
          "
        >
          <div>
            <div
              style="
                font-weight: 700;
                font-size: 15px;
                color: var(--ui-text-highlighted);
                margin-bottom: 2px;
              "
            >
              {{ partner.name }}
            </div>
            <div style="font-size: 12.5px; color: var(--ui-text-muted)">
              Primary Contact: {{ partner.contact || 'Not provided' }}
            </div>
          </div>
          <span
            class="badge"
            style="
              background: color-mix(in srgb, var(--ui-success) 14%, transparent);
              color: var(--ui-text-highlighted);
            "
            >{{ partner.activeProjects }} active</span
          >
        </div>
        <div style="font-size: 12px; color: var(--ui-text-muted); margin-bottom: 12px">
          <div>{{ partner.email }}</div>
          <div>{{ partner.phone }}</div>
        </div>
        <div style="border-top: 1px solid var(--ui-border); padding-top: 12px">
          <div
            style="
              font-size: 10.5px;
              font-weight: 700;
              text-transform: uppercase;
              letter-spacing: 0.06em;
              color: var(--ui-text-muted);
              margin-bottom: 8px;
            "
          >
            Projects
          </div>
          <div
            v-for="pr in partnerProjects(partner.id)"
            :key="pr.id"
            style="
              display: flex;
              align-items: center;
              justify-content: space-between;
              margin-bottom: 6px;
            "
          >
            <button class="record-link" @click="emit('openProject', pr.id)">{{ pr.name }}</button>
            <StatusBadge :status="pr.status" />
          </div>
        </div>
        <div
          style="
            border-top: 1px solid var(--ui-border);
            margin-top: 10px;
            padding-top: 10px;
            display: flex;
            gap: 20px;
          "
        >
          <div>
            <div class="mono" style="font-weight: 700; font-size: 16px; color: var(--ui-text-highlighted)">
              {{ partnerProjects(partner.id).length }}
            </div>
            <div style="font-size: 11px; color: var(--ui-text-muted)">total projects</div>
          </div>
          <div>
            <div class="mono" style="font-weight: 700; font-size: 16px; color: var(--ui-text-highlighted)">
              {{ partnerStudentCount(partner.id) }}
            </div>
            <div style="font-size: 11px; color: var(--ui-text-muted)">total students</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
