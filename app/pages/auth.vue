<script setup lang="ts">
  import { z } from 'zod'
  import type { FormSubmitEvent } from '@nuxt/ui'
  import { authClient } from '../utils/auth-client'

  const toast = useToast()
  const isEmailSent = ref(false)

  // /api/auth/utd-sso/* sends people back here with ?error= when UTD sign-in does not go through.
  const SSO_ERRORS: Record<string, string> = {
    sso_not_configured: 'UTD sign-in is not set up on this server. Use an email code instead.',
    sso_state: 'Your UTD sign-in expired or was started in another tab. Please try again.',
    sso_no_email: 'UTD did not share an email address for your account.',
    sso_failed: 'UTD sign-in did not go through. Please try again.',
  }
  const ssoError = useRoute().query.error
  onMounted(() => {
    if (typeof ssoError === 'string') {
      toast.add({
        title: 'Error',
        description: SSO_ERRORS[ssoError] ?? SSO_ERRORS.sso_failed,
        color: 'error',
      })
    }
  })

  const schema = computed(() => {
    if (!isEmailSent.value) {
      return z.object({
        email: z.string().email('Invalid email'),
      })
    } else {
      return z.object({
        email: z.string().email('Invalid email'),
        otp: z.array(z.string().regex(/^\d$/)).length(6, 'Enter your six-digit code'),
      })
    }
  })

  const state = reactive({
    email: '',
    otp: [] as string[],
  })

  async function handleSubmit() {
    if (!isEmailSent.value) {
      const { error } = await authClient.emailOtp.sendVerificationOtp({
        email: state.email.trim(),
        type: 'sign-in',
      })

      if (error) {
        toast.add({ title: 'Error', description: error.message, color: 'error' })
      } else {
        isEmailSent.value = true
        toast.add({ title: 'Success', description: 'OTP sent to your email', color: 'success' })
      }
    } else {
      const { error } = await authClient.signIn.emailOtp({
        email: state.email.trim(),
        otp: state.otp.join(''),
      })

      if (error) {
        toast.add({ title: 'Error', description: error.message, color: 'error' })
      } else {
        await navigateTo('/database', { external: true })
      }
    }
  }
</script>

<template>
  <div class="flex h-full w-full items-center justify-center py-12">
    <UCard class="w-full max-w-md">
      <template #header>
        <div class="flex items-center justify-center text-xl font-bold">Sign in to ESA</div>
      </template>

      <UButton to="/api/auth/utd-sso/login" external size="lg" class="w-full justify-center">
        Sign in with UTD SSO
      </UButton>
      <USeparator label="or" class="my-5" />

      <UForm :schema="schema" :state="state" @submit="handleSubmit" class="space-y-5">
        <UFormField name="email" v-if="!isEmailSent">
          <UInput
            v-model="state.email"
            class="w-full"
            type="email"
            autocomplete="email"
            placeholder="ESA email"
          />
        </UFormField>

        <UFormField name="otp" v-if="isEmailSent" label="Six-digit code">
          <UPinInput
            otp
            v-model="state.otp"
            :length="6"
            size="xl"
            class="flex w-full items-center justify-center"
          />
        </UFormField>

        <UButton loading-auto type="submit" variant="outline" class="w-full justify-center">
          {{ isEmailSent ? 'Sign In' : 'Email Me a Code' }}
        </UButton>
      </UForm>
    </UCard>
  </div>
</template>
