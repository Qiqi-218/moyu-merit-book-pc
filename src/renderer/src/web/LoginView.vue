<script setup lang="ts">
import { reactive, ref } from 'vue'
import BrandMark from '@/components/layout/BrandMark.vue'
import brandHero from '@/assets/brand-hero.jpg'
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
    <div class="login-shell">
      <aside class="login-art">
        <div class="login-art__bg" :style="{ backgroundImage: `url(${brandHero})` }"></div>
        <div class="login-art__inner">
          <div class="login-art__brand">
            <BrandMark :size="44" />
            <span>摸鱼功德簿</span>
          </div>
          <p class="login-art__quote serif">心随境转是凡夫<br />境随心转是圣贤</p>
          <p class="login-art__sub">纸墨之间，安放片刻心神</p>
        </div>
      </aside>

      <section class="login-card">
        <header class="login-head">
          <div class="login-head__brand">
            <BrandMark :size="40" />
            <span>摸鱼功德簿</span>
          </div>
          <h1 class="login-head__title serif">{{ mode === 'login' ? '道友，请入座' : '结缘入道' }}</h1>
          <p class="login-head__sub">{{ mode === 'login' ? '以道号与口令，回到你的修行簿' : '请凭邀请码开启一册新的修行簿' }}</p>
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

          <AppButton type="submit" size="lg" block :loading="submitting">
            {{ mode === 'login' ? '入座' : '结缘入道' }}
          </AppButton>
        </form>

        <button type="button" class="login-switch" @click="toggleMode">
          {{ mode === 'login' ? '持邀请码入道' : '已有账号，去登录' }}
        </button>

        <p class="login-foot">一纸一笔，安放片刻心神</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.login-page {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--sp-5);
  background: var(--bg);
}

.login-shell {
  width: 100%;
  max-width: 1000px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  border-radius: var(--r-lg);
  overflow: hidden;
  border: 1px solid var(--line);
  box-shadow: var(--shadow-2);
  background: var(--surface);
}

.login-art {
  position: relative;
  min-height: 520px;
  background: var(--green-soft);
  overflow: hidden;
}

.login-art__mountain {
  position: absolute;
  inset: 0;
  color: var(--green);
  opacity: 0.9;
}

.login-art__inner {
  position: relative;
  z-index: 1;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: var(--sp-3);
  padding: var(--sp-8) var(--sp-7);
}

.login-art__brand {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  font-family: var(--font-serif);
  font-size: var(--fs-lg);
  color: var(--ink);
  letter-spacing: 0.06em;
}

.login-art__quote {
  font-size: var(--fs-2xl);
  line-height: var(--lh-snug);
  color: var(--ink);
  letter-spacing: 0.04em;
}

.login-art__sub {
  font-size: var(--fs-sm);
  color: var(--muted);
  letter-spacing: 0.12em;
}

.login-card {
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
  padding: var(--sp-8) var(--sp-7);
}

.login-head {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
}

.login-head__brand {
  display: none;
  align-items: center;
  gap: var(--sp-2);
  font-family: var(--font-serif);
  font-size: var(--fs-md);
  color: var(--ink);
}

.login-head__title {
  font-size: var(--fs-2xl);
  color: var(--ink);
  letter-spacing: 0.04em;
}

.login-head__sub {
  font-size: var(--fs-sm);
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
  font-size: var(--fs-sm);
  line-height: var(--lh-normal);
}

.login-switch {
  align-self: center;
  padding: var(--sp-2) var(--sp-3);
  font-size: var(--fs-sm);
  color: var(--green-deep);
}

.login-switch:hover {
  color: var(--green);
  text-decoration: underline;
}

.login-foot {
  margin: 0;
  text-align: center;
  font-size: var(--fs-2xs);
  letter-spacing: 0.08em;
  color: var(--muted-2);
}

@media (max-width: 768px) {
  .login-page {
    padding: var(--sp-3);
  }

  .login-shell {
    grid-template-columns: 1fr;
    max-width: 440px;
  }

  .login-art {
    display: none;
  }

  .login-card {
    padding: var(--sp-6) var(--sp-5);
  }

  .login-head__brand {
    display: inline-flex;
  }
}

.login-art__bg {
  position: absolute;
  inset: 0;
  background-size: cover;
  background-position: center;
}
.login-art::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 1;
  background: linear-gradient(0deg, rgba(245, 241, 231, 0.82), rgba(232, 239, 233, 0.32));
}
.login-art__inner {
  z-index: 2;
}
</style>