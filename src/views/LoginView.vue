<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuth } from '@/stores/auth'
import { useI18n } from '@/i18n'
import { useTheme } from '@/composables/useTheme'

const { isDark } = useTheme()
const auth = useAuth()
const route = useRoute()
const router = useRouter()
const { t } = useI18n()

const showDevLogin =
  import.meta.env.MODE !== 'production' || import.meta.env.VITE_ENABLE_DEV_LOGIN === 'true'

const devEmail = ref('')
const devName = ref('')
const devError = ref('')
const gsiError = ref('')

const isExpired = computed(
  () => route.query.expired === '1' || auth.sessionExpiredReason.value === 'expired',
)

const safeRedirectTarget = computed(() => {
  const raw = typeof route.query.redirect === 'string' ? route.query.redirect : ''
  if (raw && raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith('/login')) {
    return raw
  }
  return '/dashboard'
})

const redirectAfterLogin = () => {
  auth.clearExpiredReason()
  router.replace(safeRedirectTarget.value)
}

watch(
  () => auth.isAuthenticated.value,
  (isAuth) => {
    if (isAuth) {
      redirectAfterLogin()
    }
  },
  { immediate: true },
)

watch(isDark, () => {
  initPageGoogleSignIn()
})

const initPageGoogleSignIn = () => {
  if (typeof window === 'undefined') return
  const google = (window as any).google
  if (!google?.accounts?.id) return

  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID
  if (!clientId) {
    gsiError.value = 'Brak konfiguracji VITE_GOOGLE_CLIENT_ID.'
    return
  }

  try {
    google.accounts.id.initialize({
      client_id: clientId,
      callback: async (response: any) => {
        if (response?.credential) {
          try {
            await auth.loginWithGoogle(response.credential)
            redirectAfterLogin()
          } catch (err: any) {
            gsiError.value = err?.message || t('auth.googleError')
          }
        }
      },
    })

    const btnEl = document.getElementById('login-page-google-btn')
    if (btnEl) {
      btnEl.innerHTML = ''
      google.accounts.id.renderButton(btnEl, {
        theme: isDark.value ? 'filled_black' : 'filled_blue',
        size: 'large',
        text: 'signin_with',
        shape: 'pill',
        width: 280,
      })
    }
  } catch (e) {
    console.warn('Google GSI login page notice:', e)
  }
}

const handleDevLogin = async () => {
  devError.value = ''
  try {
    await auth.devLogin(devEmail.value, devName.value)
    redirectAfterLogin()
  } catch (e: any) {
    devError.value = e?.message || t('auth.loginError')
  }
}

onMounted(() => {
  setTimeout(initPageGoogleSignIn, 120)
})
</script>

<template>
  <div class="welcome-login-page">
    <div class="welcome-grid">
      <!-- LEWA STRONA: PREZENTACJA PLATFORMY I DLACZEGO WARTO DOŁĄCZYĆ -->
      <section class="showcase-panel">
        <div class="showcase-badge">🎿 {{ t('login.badge') }}</div>
        <h1>Fanta<span>SKI</span></h1>
        <p class="showcase-lead">
          {{ t('login.subtitle') }}
        </p>

        <div class="features-grid">
          <div class="feature-card">
            <div class="f-icon">⚡</div>
            <div>
              <h3>{{ t('login.featDraftTitle') }}</h3>
              <p>{{ t('login.featDraftDesc') }}</p>
            </div>
          </div>
          <div class="feature-card">
            <div class="f-icon">⚖️</div>
            <div>
              <h3>{{ t('login.featStatsTitle') }}</h3>
              <p>{{ t('login.featStatsDesc') }}</p>
            </div>
          </div>
          <div class="feature-card">
            <div class="f-icon">📅</div>
            <div>
              <h3>{{ t('login.featDbTitle') }}</h3>
              <p>{{ t('login.featDbDesc') }}</p>
            </div>
          </div>
          <div class="feature-card">
            <div class="f-icon">🔮</div>
            <div>
              <h3>{{ t('login.featAiTitle') }}</h3>
              <p>{{ t('login.featAiDesc') }}</p>
            </div>
          </div>
        </div>

        <div class="public-shortcuts">
          <span class="shortcuts-label">{{ t('login.guestHint') }}</span>
          <div class="shortcut-links">
            <RouterLink to="/athletes" class="shortcut-pill">{{ t('nav.athletes') }}</RouterLink>
            <RouterLink to="/sessions" class="shortcut-pill">{{ t('nav.sessions') }}</RouterLink>
            <RouterLink to="/hills" class="shortcut-pill">{{ t('nav.hills') }}</RouterLink>
            <RouterLink to="/standings" class="shortcut-pill">{{ t('nav.standings') }}</RouterLink>
          </div>
        </div>
      </section>

      <!-- PRAWA STRONA: LOGOWANIE -->
      <section class="login-card">
        <div class="login-header">
          <img src="/logo.png" alt="FantaSKI" class="login-logo" />
          <h2>{{ t('login.cardTitle') }}</h2>
          <p>{{ t('login.cardSub') }}</p>
        </div>

        <div v-if="isExpired" class="expired-banner">
          <span class="expired-icon">⏱️</span>
          <div>
            <strong>{{ t('login.expiredTitle') }}</strong>
            <p>{{ t('login.expiredDesc') }}</p>
          </div>
        </div>

        <div class="google-section">
          <div id="login-page-google-btn" class="google-btn-wrap"></div>
          <p v-if="gsiError" class="login-error">{{ gsiError }}</p>
        </div>

        <template v-if="showDevLogin">
          <div class="login-separator">
            <span>{{ t('auth.devSep') }}</span>
          </div>

          <form class="dev-form" @submit.prevent="handleDevLogin">
            <div class="form-group">
              <label>{{ t('auth.emailLabel') }}</label>
              <input
                v-model="devEmail"
                type="email"
                class="login-input"
                :placeholder="t('auth.emailPh')"
                required
              />
            </div>
            <div class="form-group">
              <label>{{ t('auth.nameLabel') }}</label>
              <input
                v-model="devName"
                type="text"
                class="login-input"
                :placeholder="t('auth.namePh')"
              />
            </div>
            <button type="submit" class="login-submit-btn" :disabled="auth.isLoading.value">
              {{ auth.isLoading.value ? t('auth.loggingIn') : t('login.devBtn') }}
            </button>
            <p v-if="devError" class="login-error">{{ devError }}</p>
          </form>
        </template>

        <div class="login-benefits-box">
          <div class="lb-title">{{ t('login.afterLoginTitle') }}</div>
          <ul class="lb-list">
            <li>{{ t('login.afterLoginItem1') }}</li>
            <li>{{ t('login.afterLoginItem2') }}</li>
            <li>{{ t('login.afterLoginItem3') }}</li>
          </ul>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.welcome-login-page {
  min-height: calc(100vh - 150px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px 8px;
  box-sizing: border-box;
}

.welcome-grid {
  width: 100%;
  max-width: 1120px;
  display: grid;
  grid-template-columns: 1.25fr 0.95fr;
  gap: 24px;
  align-items: stretch;
}

.showcase-panel {
  background: var(--color-hero-bg);
  color: var(--color-hero-text);
  border-radius: 18px;
  padding: 30px 28px;
  border: 1px solid var(--color-hero-border);
  box-shadow: var(--shadow-elevated);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 20px;
}

.showcase-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  align-self: flex-start;
  background: rgba(56, 189, 248, 0.16);
  border: 1px solid rgba(56, 189, 248, 0.4);
  color: #7dd3fc;
  font-size: 0.72rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  padding: 5px 11px;
  border-radius: 999px;
  white-space: nowrap;
}

.showcase-panel h1 {
  margin: 4px 0 8px;
  font-size: clamp(1.75rem, 3.5vw, 2.3rem);
  line-height: 1.15;
  color: #ffffff;
}

.showcase-panel h1 span {
  color: #38bdf8;
}

.showcase-lead {
  margin: 0;
  color: #cbd5e1;
  font-size: 0.95rem;
  line-height: 1.55;
}

.features-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  align-items: stretch;
}

.feature-card {
  background: rgba(15, 23, 42, 0.55);
  border: 1px solid rgba(148, 163, 184, 0.22);
  border-radius: 12px;
  padding: 14px;
  display: flex;
  gap: 10px;
  align-items: flex-start;
  height: 100%;
  box-sizing: border-box;
}

.f-icon {
  font-size: 1.35rem;
  line-height: 1;
  flex-shrink: 0;
}

.feature-card h3 {
  margin: 0 0 4px;
  font-size: 0.9rem;
  color: #ffffff;
}

.feature-card p {
  margin: 0;
  font-size: 0.78rem;
  color: #cbd5e1;
  line-height: 1.4;
}

.public-shortcuts {
  border-top: 1px solid rgba(148, 163, 184, 0.22);
  padding-top: 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.shortcuts-label {
  font-size: 0.76rem;
  font-weight: 700;
  color: #94a3b8;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.shortcut-links {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.shortcut-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.2);
  color: #e2e8f0;
  padding: 7px 12px;
  border-radius: 999px;
  font-size: 0.8rem;
  font-weight: 600;
  white-space: nowrap;
  transition: background 0.15s;
}

.shortcut-pill:hover {
  background: rgba(56, 189, 248, 0.24);
  color: #ffffff;
}

.login-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 18px;
  padding: 28px 26px;
  box-shadow: var(--shadow-elevated);
  display: flex;
  flex-direction: column;
  justify-content: center;
}

.login-header {
  text-align: center;
  margin-bottom: 18px;
}

.login-logo {
  width: 56px;
  height: 56px;
  object-fit: contain;
  margin: 0 auto 10px;
  display: block;
}

.login-header h2 {
  margin: 0 0 6px;
  font-size: 1.35rem;
  color: var(--color-text);
}

.login-header p {
  margin: 0;
  font-size: 0.85rem;
  color: var(--color-text-muted);
  line-height: 1.45;
}

.expired-banner {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  color: var(--color-warning-text);
  border-radius: 10px;
  padding: 12px 14px;
  margin-bottom: 18px;
  font-size: 0.84rem;
}

.expired-icon {
  font-size: 1.25rem;
  line-height: 1;
}

.expired-banner strong {
  display: block;
  margin-bottom: 2px;
}

.expired-banner p {
  margin: 0;
  line-height: 1.4;
}

.google-section {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.section-label {
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--color-text-secondary);
  margin-bottom: 10px;
}

.google-btn-wrap {
  min-height: 44px;
  display: flex;
  justify-content: center;
  width: 100%;
  color-scheme: light;
}

.login-separator {
  position: relative;
  text-align: center;
  margin: 18px 0;
}

.login-separator::before {
  content: '';
  position: absolute;
  top: 50%;
  left: 0;
  right: 0;
  border-top: 1px solid var(--color-border);
}

.login-separator span {
  position: relative;
  background: var(--color-surface);
  padding: 0 10px;
  font-size: 0.74rem;
  color: var(--color-text-muted);
  text-transform: uppercase;
}

.dev-form .form-group {
  margin-bottom: 10px;
}

.dev-form label {
  display: block;
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--color-text-secondary);
  margin-bottom: 4px;
}

.login-input {
  width: 100%;
  padding: 9px 12px;
  background: var(--color-surface-subtle);
  color: var(--color-text);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  font-size: 0.9rem;
  box-sizing: border-box;
}

.login-input::placeholder {
  color: var(--color-text-muted);
  opacity: 0.85;
}

.login-submit-btn {
  width: 100%;
  padding: 10px;
  background: var(--color-primary);
  color: #ffffff;
  border: none;
  border-radius: 8px;
  font-weight: 700;
  font-size: 0.9rem;
  cursor: pointer;
}

.login-submit-btn:disabled {
  background: var(--color-text-muted);
  cursor: not-allowed;
}

.login-error {
  margin: 8px 0 0;
  color: var(--color-danger);
  font-size: 0.8rem;
  text-align: center;
}

.login-benefits-box {
  margin-top: 20px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: 10px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.lb-title {
  font-size: 0.78rem;
  font-weight: 800;
  color: var(--color-text);
  letter-spacing: 0.01em;
}

.lb-list {
  margin: 0;
  padding-left: 17px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--color-text-secondary);
  font-size: 0.78rem;
  line-height: 1.4;
}

@media (max-width: 900px) {
  .welcome-login-page {
    min-height: auto;
    align-items: stretch;
    padding: 8px 0 12px;
  }
  .welcome-grid {
    grid-template-columns: 1fr;
    gap: 16px;
  }
  .showcase-panel,
  .login-card {
    padding: 20px 18px;
  }
}

@media (max-width: 560px) {
  .features-grid {
    grid-template-columns: 1fr;
  }
  .shortcut-links {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .login-card {
    margin-bottom: 8px;
  }
}
</style>
