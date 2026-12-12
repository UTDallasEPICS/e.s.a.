<template>
<!--
Purpose
Render the inactive part of the ESA interface.

Inputs
- The component’s props, shared state, and any user actions it handles.

Outputs
- Rendered controls or content, plus events exposed to the parent where applicable.

Pseudocode
Read the inputs → prepare values for display → render the template → respond to user actions.
-->

  <UContainer class="flex min-h-[70vh] items-center justify-center py-12">
    <UCard class="max-w-md text-center">
      <div class="flex flex-col items-center gap-4">
        <UIcon name="i-heroicons-lock-closed" class="h-10 w-10 text-dimmed" />
        <h1 class="text-xl font-semibold text-highlighted">Account Inactive</h1>
        <p class="text-gray-500 dark:text-gray-400">
          Your account has not been activated yet. Please contact an administrator for approval.
        </p>
        <UButton
          icon="i-heroicons-arrow-right-on-rectangle"
          color="neutral"
          variant="outline"
          :loading="signingOut"
          @click="signOut"
        >
          Sign out and use another email
        </UButton>
      </div>
    </UCard>
  </UContainer>
</template>

<script setup lang="ts">
  import { authClient } from '../utils/auth-client'

  // The menu is hidden on this page, so this is the only way out for someone who signed in
  // with an email that isn't approved yet.
  const signingOut = ref(false)
  async function signOut() {
    signingOut.value = true
    try {
      await authClient.signOut()
    } finally {
      await navigateTo('/auth', { external: true })
    }
  }
</script>
