<script setup lang="ts">
import { reactive, ref } from 'vue'
import SealLogo from '@/components/layout/SealLogo.vue'
import Field from '@/components/common/Field.vue'
import TextInput from '@/components/common/TextInput.vue'
import AppButton from '@/components/common/AppButton.vue'

type Mode = 'login' | 'register'

const mode = ref<Mode>('login')
const submitting = ref(false)
const error = ref('')
const form = reactive({ inviteCode: '', username: '', password: '', confirm: '' })

function displayMessage(code: string, message: string): string {
    if (code === 'E_INVALID_CREDENTIALS' || code === 'E_UNAUTHORIZED') return '账号或密码不正确'
    if (code === 'E_INVITE_INVALID') return '邀请码无效或已用完'
    if (message) return message
    return '操作没有完成，请稍后重试'
}

function readError(body: unknown): { code: string; message: string } {
    if (typeof body === 'object' && body !== null) {
        const record = body as { error?: { code?: unknown; message?: unknown } }
        if (record.error) {
            return {
                code: typeof record.error.code === 'string' ? record.error.code : '',
                message: typeof record.error.message === 'string' ? record.error.message : ''
            }
        }
    }
    return { code: '', message: '' }
}

function isOk(body: unknown): boolean {
    return typeof body === 'object' && body !== null && (body as { ok?: unknown }).ok === true
}

function toggleMode(): void {
    mode.value = mode.value === 'login' ? 'register' : 'login'
    error.value = ''
    form.password = ''
    form.confirm = ''
}

async function submit(): Promise<void> {
    if (submitting.value) return
    error.value = ''
    if (mode.value === 'register' && form.confirm !== form.password) {
        error.value = '两次输入的密码不一致，请再看看'
        return
    }
    submitting.value = true
    try {
        const path = mode.value === 'login' ? '/api/auth/login' : '/api/auth/register'
        const payload =
            mode.value === 'login'
                ? { username: form.username.trim(), password: form.password }
                : { inviteCode: form.inviteCode.trim(), username: form.username.trim(), password: form.password }
        const response = await fetch(path, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload)
        })
        let body: unknown = null
        try {
            body = await response.json()
        } catch {
            body = null
        }
        if (response.ok && isOk(body)) {
            location.reload()
            return
        }
        const info = readError(body)
        error.value = displayMessage(info.code, info.message)
    } catch {
        error.value = '网络连接中断，请稍后重试'
    } finally {
        submitting.value = false
    }
}
</script>

<template>
  <div class="login-page">
    <div class="login-card">
      <header class="login-brand">
        <SealLogo :size="42" />
        <h1 class="login-brand__title">摸鱼功德簿</h1>
        <p class="login-brand__sub">道友，请入座</p>
      </header>

      <form class="login-form" @submit.prevent="submit">
        <Field v-if="mode === 'register'" label="邀请码" hint="向道友索要即可">
          <TextInput v-model="form.inviteCode" placeholder="请输入邀请码" :maxlength="32" />
        </Field>
        <Field label="用户名">
          <TextInput v-model="form.username" placeholder="用户名" :maxlength="24" autofocus />
        </Field>
        <Field label="密码" :hint="mode === 'register' ? '8 位以上' : ''">
          <TextInput v-model="form.password" type="password" placeholder="密码" :maxlength="72" />
        </Field>
        <Field v-if="mode === 'register'" label="确认密码">
          <TextInput v-model="form.confirm" type="password" placeholder="再输入一次密码" :maxlength="72" />
        </Field>

        <p v-if="error" class="login-error" role="alert">{{ error }}</p>

        <AppButton type="submit" block :loading="submitting">
          {{ mode === 'login' ? '入座' : '结缘入道' }}
        </AppButton>
      </form>

      <button type="button" class="login-switch" @click="toggleMode">
        {{ mode === 'login' ? '持邀请码入道' : '已有账号，去登录' }}
      </button>

      <p class="login-foot">一纸一笔，安放片刻心神</p>
    </div>
  </div>
</template>

<style scoped>
.login-page {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--sp-4);
  background: var(--bg);
}

.login-card {
  width: 100%;
  max-width: 400px;
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
  padding: var(--sp-6) var(--sp-5);
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--r-card);
  box-shadow: var(--shadow-card);
}

.login-brand {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-1);
  text-align: center;
}

.login-brand__title {
  margin: 0;
  font-family: var(--font-serif);
  font-size: var(--fs-page);
  letter-spacing: 0.08em;
  color: var(--ink);
}

.login-brand__sub {
  margin: 0;
  font-size: var(--fs-note);
  letter-spacing: 0.16em;
  color: var(--muted);
}

.login-form {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
}

.login-error {
  margin: 0;
  padding: var(--sp-2) var(--sp-3);
  border-radius: var(--r-input);
  border: 1px solid var(--danger-line);
  background: var(--danger-soft);
  color: var(--danger);
  font-size: var(--fs-note);
  line-height: 1.6;
}

.login-switch {
  align-self: center;
  padding: var(--sp-1) var(--sp-2);
  font-size: var(--fs-note);
  color: var(--green-deep);
}

.login-switch:hover {
  color: var(--green);
  text-decoration: underline;
}

.login-foot {
  margin: 0;
  text-align: center;
  font-size: var(--fs-micro);
  letter-spacing: 0.08em;
  color: var(--muted-2);
}

@media (max-width: 480px) {
  .login-card {
    padding: var(--sp-5) var(--sp-4);
  }
}
</style>