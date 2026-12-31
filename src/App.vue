<script setup lang="ts">
import {
  RouterLink,
  RouterView,
  useRoute,
  useRouter,
  type RouteLocationNormalizedLoaded,
} from 'vue-router'
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useAuth } from '@/stores/auth'
import { useNotice } from '@/stores/notice'
import { useFeedback } from '@/composables/useFeedback'
import { useNotifications } from '@/stores/notifications'
import { useI18n, type LocaleCode } from '@/i18n'
import { useTheme } from '@/composables/useTheme'
import { useFantasyPkConfig } from '@/composables/useFantasyPkConfig'
import AppIcon from '@/components/AppIcon.vue'
import { api, clearApiCache } from '@/api/client'

const auth = useAuth()
const notice = useNotice()
const feedback = useFeedback()
const route = useRoute()
const router = useRouter()
const { locale, currentOption, locales, setLocale, t } = useI18n()
const { isDark, toggleTheme } = useTheme()
const { isEnabled: isFantasyPkEnabled, ensureFantasyPkConfig } = useFantasyPkConfig()
const isLangDropdownOpen = ref<boolean>(false)
const {
  unreadCount,
  unreadNotifications,
  activeToast,
  dismissToast,
  fetchNotifications,
  startEventStream,
  stopEventStream,
  markAsRead,
  markAllAsRead,
} = useNotifications()
const envName = (
  import.meta.env.VITE_ENV_NAME || (import.meta.env.MODE === 'test' ? 'TEST' : '')
).toUpperCase()
const showDevLogin =
  import.meta.env.MODE !== 'production' || import.meta.env.VITE_ENABLE_DEV_LOGIN === 'true'

const isMenuOpen = ref<boolean>(false)
type NavDropdownKey = 'live' | 'base' | 'statsResults' | 'fantasy'
type LiveChannelKey = 'WC' | 'COC'
const openNavDropdown = ref<NavDropdownKey | null>(null)
const isUserDropdownOpen = ref<boolean>(false)
const isNotifDropdownOpen = ref<boolean>(false)

const toggleNavDropdown = (key: NavDropdownKey) => {
  openNavDropdown.value = openNavDropdown.value === key ? null : key
}

const isLiveActive = computed(() => route.path.startsWith('/live'))
const isBaseActive = computed(() =>
  ['/athletes', '/hills', '/calendar'].some((p) => route.path.startsWith(p)),
)
const isStatsResultsActive = computed(() =>
  ['/standings', '/sessions', '/weekend', '/stats'].some((p) => route.path.startsWith(p)),
)
const isFantasyActive = computed(() =>
  ['/my-squad', '/draft', '/predictions', '/fantasy-pk'].some((p) => route.path.startsWith(p)),
)

const LAST_LIVE_CATEGORY_STORAGE_KEY = 'fantaski_live_category'

const readPreferredLiveCategory = (): LiveChannelKey => {
  try {
    const raw =
      typeof window !== 'undefined'
        ? window.localStorage.getItem(LAST_LIVE_CATEGORY_STORAGE_KEY)
        : null
    return String(raw || '').toUpperCase() === 'COC' ? 'COC' : 'WC'
  } catch {
    return 'WC'
  }
}

const writePreferredLiveCategory = (cat: LiveChannelKey) => {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LAST_LIVE_CATEGORY_STORAGE_KEY, cat)
    }
  } catch {
    // ignore storage errors
  }
}

const preferredLiveCategory = ref<LiveChannelKey>(readPreferredLiveCategory())

const currentLiveNavCategory = computed<LiveChannelKey>(() => {
  const q = String(route.query.category || '').trim().toUpperCase()
  if (q === 'COC' || q === 'PK') return 'COC'
  if (q === 'WC') return 'WC'
  return preferredLiveCategory.value
})

const selectLiveChannel = (cat: LiveChannelKey) => {
  preferredLiveCategory.value = cat
  writePreferredLiveCategory(cat)
  closeNavigation()
}

const LAST_SEEN_RESULTS_STORAGE_KEY = 'fantaski_last_seen_results_at'

const readLastSeenResultsAt = (): string => {
  try {
    return typeof window !== 'undefined'
      ? window.localStorage.getItem(LAST_SEEN_RESULTS_STORAGE_KEY) || ''
      : ''
  } catch {
    return ''
  }
}

const writeLastSeenResultsAt = (value: string) => {
  try {
    if (typeof window !== 'undefined' && value) {
      window.localStorage.setItem(LAST_SEEN_RESULTS_STORAGE_KEY, value)
    }
  } catch {
    // ignore storage errors (e.g. incognito/restricted mode)
  }
}

const lastSeenResultsAt = ref<string>(readLastSeenResultsAt())
const isSessionsRoute = (path: string) => path === '/sessions' || path.startsWith('/sessions/')
const deferredInstallPrompt = ref<any>(null)
const isAppInstalled = ref<boolean>(false)
const showInstallGuideModal = ref<boolean>(false)
const isIosDevice = ref<boolean>(false)
const showSupportModal = ref<boolean>(false)
const supportContext = ref<string>('')
const supportMessageText = ref<string>('')
const isSendingSupport = ref<boolean>(false)
const supportSendError = ref<string>('')
const supportSendSuccess = ref<boolean>(false)
let notifPollTimer: any = null
let liveStatusPollTimer: ReturnType<typeof setInterval> | null = null
interface LiveChannelStatus {
  state: 'LIVE' | 'STARTING_SOON' | 'IDLE'
  pulse_level: 'strong' | 'soft' | 'none'
  label?: string | null
}

const liveStatus = ref<{
  enabled: boolean
  state: 'LIVE' | 'STARTING_SOON' | 'IDLE'
  pulse_level: 'strong' | 'soft' | 'none'
  active_session?: { event_place?: string | null; title?: string | null } | null
  next_session?: { event_place?: string | null; title?: string | null } | null
  channels?: {
    WC?: LiveChannelStatus
    COC?: LiveChannelStatus
  } | null
  latest_results_at?: string | null
  latest_results_session_id?: string | null
  latest_results_label?: string | null
}>({
  enabled: false,
  state: 'IDLE',
  pulse_level: 'none',
  channels: null,
  latest_results_at: null,
  latest_results_session_id: null,
  latest_results_label: null,
})

const wcChannelStatus = computed<LiveChannelStatus>(
  () => liveStatus.value.channels?.WC || { state: 'IDLE', pulse_level: 'none', label: null },
)

const cocChannelStatus = computed<LiveChannelStatus>(
  () => liveStatus.value.channels?.COC || { state: 'IDLE', pulse_level: 'none', label: null },
)

const navLivePulseLevel = computed<'strong' | 'soft' | 'none'>(() => {
  const levels = [
    liveStatus.value.pulse_level,
    wcChannelStatus.value.pulse_level,
    cocChannelStatus.value.pulse_level,
  ]
  if (levels.includes('strong')) return 'strong'
  if (levels.includes('soft')) return 'soft'
  return 'none'
})

const bottomLiveCategory = computed<LiveChannelKey>(() => {
  const wc = wcChannelStatus.value
  const coc = cocChannelStatus.value
  if (coc.state === 'LIVE' && wc.state !== 'LIVE') return 'COC'
  if (wc.state === 'LIVE' && coc.state !== 'LIVE') return 'WC'
  if (coc.state === 'STARTING_SOON' && wc.state === 'IDLE') return 'COC'
  if (wc.state === 'STARTING_SOON' && coc.state === 'IDLE') return 'WC'
  return preferredLiveCategory.value
})

const markResultsSeen = () => {
  const latest = liveStatus.value.latest_results_at
  if (!latest) return
  if (lastSeenResultsAt.value !== latest) {
    lastSeenResultsAt.value = latest
    writeLastSeenResultsAt(latest)
  }
}

const hasNewResults = computed(() => {
  const latest = liveStatus.value.latest_results_at
  const seen = lastSeenResultsAt.value
  if (!latest || !seen) return false
  const lt = Date.parse(latest)
  const st = Date.parse(seen)
  if (!Number.isNaN(lt) && !Number.isNaN(st)) {
    return lt > st
  }
  return latest > seen
})

const newResultsTooltip = computed(() => {
  const label = liveStatus.value.latest_results_label
  return label ? t('nav.newResultsDotLabel', { label }) : t('nav.newResultsDot')
})

watch(
  [() => route.path, () => route.query.category],
  ([path, cat]) => {
    if (isSessionsRoute(path)) {
      markResultsSeen()
    }
    if (path.startsWith('/live')) {
      const norm = String(cat || '').trim().toUpperCase()
      if (norm === 'COC' || norm === 'PK') {
        preferredLiveCategory.value = 'COC'
        writePreferredLiveCategory('COC')
      } else if (norm === 'WC') {
        preferredLiveCategory.value = 'WC'
        writePreferredLiveCategory('WC')
      }
    }
  },
)

const fetchLiveStatus = async () => {
  if (!auth.isAuthenticated.value) {
    liveStatus.value = {
      enabled: false,
      state: 'IDLE',
      pulse_level: 'none',
      channels: null,
      latest_results_at: null,
      latest_results_session_id: null,
      latest_results_label: null,
    }
    return
  }
  try {
    const res = await api.get<any>('/stats/live-status')
    if (res && typeof res.enabled === 'boolean') {
      const latestAt =
        typeof res.latest_results_at === 'string' && res.latest_results_at
          ? res.latest_results_at
          : null
      liveStatus.value = {
        enabled: res.enabled,
        state: res.state || 'IDLE',
        pulse_level: res.pulse_level || 'none',
        active_session: res.active_session || null,
        next_session: res.next_session || null,
        channels: res.channels || null,
        latest_results_at: latestAt,
        latest_results_session_id:
          typeof res.latest_results_session_id === 'string' ? res.latest_results_session_id : null,
        latest_results_label:
          typeof res.latest_results_label === 'string' ? res.latest_results_label : null,
      }
      if (latestAt) {
        if (!lastSeenResultsAt.value || isSessionsRoute(route.path)) {
          lastSeenResultsAt.value = latestAt
          writeLastSeenResultsAt(latestAt)
        }
      }
    }
  } catch {
    // nie ukrywamy błędów sieciowo dla całego app shella
  }
}

const handleLiveVisibility = () => {
  if (
    typeof document !== 'undefined' &&
    document.visibilityState === 'visible' &&
    auth.isAuthenticated.value
  ) {
    fetchLiveStatus()
  }
}
const devEmail = ref<string>('')
const devName = ref<string>('')
const devError = ref<string>('')

const getRoleBadgeLabel = (role?: string) => {
  if (role === 'ADMIN') return 'ADMIN'
  if (role === 'USER_PRO') return t('auth.roleProShort')
  return t('auth.roleBasicShort')
}

const getRoleFullLabel = (role?: string) => {
  if (role === 'ADMIN') return 'Administrator'
  if (role === 'USER_PRO') return t('auth.roleProFull')
  return t('auth.roleBasicFull')
}

// Zamykanie dropdownów po kliknięciu gdziekolwiek indziej na ekranie
const closeDropdown = (e: Event) => {
  const target = e.target as HTMLElement
  if (!target.closest('.dropdown-container')) {
    openNavDropdown.value = null
  }
  if (!target.closest('.user-menu-container')) {
    isUserDropdownOpen.value = false
  }
  if (!target.closest('.notif-menu-container')) {
    isNotifDropdownOpen.value = false
  }
  if (!target.closest('.lang-menu-container')) {
    isLangDropdownOpen.value = false
  }
}

const closeNavigation = () => {
  isMenuOpen.value = false
  openNavDropdown.value = null
  isUserDropdownOpen.value = false
  isNotifDropdownOpen.value = false
  isLangDropdownOpen.value = false
}

const openLoginModal = () => {
  auth.isAuthModalOpen.value = true
  closeNavigation()
}

const toggleNotifDropdown = () => {
  isNotifDropdownOpen.value = !isNotifDropdownOpen.value
  if (isNotifDropdownOpen.value) fetchNotifications()
}

const openLoginFromNotice = () => {
  notice.closeNotice()
  auth.isAuthModalOpen.value = true
}

const goToSupportMessages = () => {
  showSupportModal.value = false
  router.push('/profile?tab=messages')
}


const selectLanguage = (code: LocaleCode) => {
  setLocale(code)
  isLangDropdownOpen.value = false
}

const openNotification = async (notif: any) => {
  dismissToast()
  await markAsRead(notif.id)
  closeNavigation()
  router.push(notif.link || '/draft')
}

const syncBodyOverflow = () => {
  if (typeof document !== 'undefined') {
    document.body.style.overflow =
      isMenuOpen.value || feedback.confirmState.value.isOpen ? 'hidden' : ''
  }
}

watch(isMenuOpen, syncBodyOverflow)
watch(() => feedback.confirmState.value.isOpen, syncBodyOverflow)
watch(isDark, () => {
  if (auth.isAuthModalOpen.value) {
    initGoogleSignIn()
  }
})

const handleGlobalKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && feedback.confirmState.value.isOpen) {
    e.preventDefault()
    feedback.resolveConfirm(false)
  }
}

const isProtectedRoute = (r: RouteLocationNormalizedLoaded) =>
  Boolean(
    r.meta?.requiresAuth || r.meta?.requiresSearch || r.meta?.requiresPro || r.meta?.requiresAdmin,
  )

const handleAutoExpiredRedirect = () => {
  closeNavigation()
  auth.isAuthModalOpen.value = false
  notice.closeNotice()
  stopEventStream()
  liveStatus.value = { enabled: false, state: 'IDLE', pulse_level: 'none', channels: null }
  clearApiCache()

  const cur = router.currentRoute.value
  if (cur.path !== '/login') {
    const query: Record<string, string> = { expired: '1' }
    if (isProtectedRoute(cur)) {
      query.redirect = cur.fullPath
    }
    router.replace({ path: '/login', query })
  }
}

watch([() => auth.isAuthenticated.value, () => router.currentRoute.value.fullPath], ([isAuth]) => {
  const cur = router.currentRoute.value
  if (!isAuth && isProtectedRoute(cur)) {
    closeNavigation()
    if (auth.sessionExpiredReason.value === 'expired') {
      router.replace({ path: '/login', query: { expired: '1', redirect: cur.fullPath } })
    } else {
      router.replace('/')
    }
  }
})

const handleLogout = () => {
  auth.logout()
  stopEventStream()
  liveStatus.value = { enabled: false, state: 'IDLE', pulse_level: 'none', channels: null }
  notice.closeNotice()
  closeNavigation()
  router.replace('/')
}

const detectStandaloneMode = () => {
  if (typeof window === 'undefined') return false
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as any)?.standalone === true,
  )
}

const handleBeforeInstallPrompt = (e: Event) => {
  e.preventDefault()
  deferredInstallPrompt.value = e
}

const handleAppInstalled = () => {
  deferredInstallPrompt.value = null
  isAppInstalled.value = true
  showInstallGuideModal.value = false
}

const triggerPwaInstall = async () => {
  if (deferredInstallPrompt.value) {
    try {
      await deferredInstallPrompt.value.prompt()
      const choice = await deferredInstallPrompt.value.userChoice
      if (choice?.outcome === 'accepted') {
        isAppInstalled.value = true
      }
      deferredInstallPrompt.value = null
    } catch {
      showInstallGuideModal.value = true
    }
    closeNavigation()
    return
  }
  closeNavigation()
  showInstallGuideModal.value = true
}

const openSupportComposer = (contextTitle?: string) => {
  notice.closeNotice()
  if (!auth.isAuthenticated.value) {
    auth.isAuthModalOpen.value = true
    return
  }
  supportContext.value = contextTitle ? `${t('support.ctxPrefix')}: ${contextTitle}` : ''
  supportMessageText.value = ''
  supportSendError.value = ''
  supportSendSuccess.value = false
  showSupportModal.value = true
}

const submitSupportMessage = async () => {
  const clean = supportMessageText.value.trim()
  if (!clean) {
    supportSendError.value = t('support.emptyErr')
    return
  }
  isSendingSupport.value = true
  supportSendError.value = ''
  try {
    await api.post('/support/messages', {
      message: clean,
      context: supportContext.value || undefined,
    })
    supportSendSuccess.value = true
    supportMessageText.value = ''
  } catch (e: any) {
    supportSendError.value = e?.message || t('support.sendErr')
  } finally {
    isSendingSupport.value = false
  }
}

// Inicjalizacja Google One Tap / Button
const initGoogleSignIn = () => {
  if (typeof window === 'undefined') return
  const google = (window as any).google
  if (!google?.accounts?.id) return

  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID
  if (!clientId) {
    console.error(
      'BŁĄD: Brak zmiennej VITE_GOOGLE_CLIENT_ID w pliku .env frontendu! Zrestartuj "npm run dev".',
    )
    return
  }

  try {
    google.accounts.id.initialize({
      client_id: clientId,
      callback: async (response: any) => {
        if (response?.credential) {
          try {
            await auth.loginWithGoogle(response.credential)
          } catch (err: any) {
            alert(`${t('auth.googleError')}: ` + (err.message || ''))
          }
        }
      },
    })

    const btnEl = document.getElementById('google-btn-container')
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
    console.warn('Google GSI initialization notice:', e)
  }
}

watch(
  () => auth.isAuthModalOpen.value,
  (open) => {
    if (open) {
      setTimeout(initGoogleSignIn, 150)
    }
  },
)

const handleDevLogin = async () => {
  devError.value = ''
  try {
    await auth.devLogin(devEmail.value, devName.value)
  } catch (e: any) {
    devError.value = e.message || t('auth.loginError')
  }
}

watch(
  () => auth.isAuthenticated.value,
  (isAuth) => {
    if (isAuth) {
      fetchNotifications()
      startEventStream()
      fetchLiveStatus()
    } else {
      stopEventStream()
      liveStatus.value = { enabled: false, state: 'IDLE', pulse_level: 'none', channels: null }
    }
  },
)

onMounted(async () => {
  document.addEventListener('click', closeDropdown)
  document.addEventListener('visibilitychange', handleLiveVisibility)
  window.addEventListener('keydown', handleGlobalKeydown)
  window.addEventListener('auth:expired', handleAutoExpiredRedirect)
  window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
  window.addEventListener('appinstalled', handleAppInstalled)
  isAppInstalled.value = detectStandaloneMode()
  isIosDevice.value = /iphone|ipad|ipod/i.test(navigator.userAgent || '')
  ensureFantasyPkConfig()
  if (
    auth.sessionExpiredReason.value === 'expired' &&
    isProtectedRoute(router.currentRoute.value)
  ) {
    handleAutoExpiredRedirect()
    return
  }
  if (auth.token.value) {
    await auth.fetchMe()
    if (auth.isAuthenticated.value) {
      await fetchNotifications()
      startEventStream()
      fetchLiveStatus()
    }
  }
  notifPollTimer = setInterval(() => {
    if (auth.isAuthenticated.value) {
      fetchNotifications()
    }
  }, 45000)
  liveStatusPollTimer = setInterval(() => {
    if (
      auth.isAuthenticated.value &&
      (typeof document === 'undefined' || document.visibilityState === 'visible')
    ) {
      fetchLiveStatus()
    }
  }, 30000)
})

onUnmounted(() => {
  document.removeEventListener('click', closeDropdown)
  document.removeEventListener('visibilitychange', handleLiveVisibility)
  window.removeEventListener('keydown', handleGlobalKeydown)
  window.removeEventListener('auth:expired', handleAutoExpiredRedirect)
  if (typeof document !== 'undefined') {
    document.body.style.overflow = ''
  }
  window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
  window.removeEventListener('appinstalled', handleAppInstalled)
  stopEventStream()
  if (notifPollTimer) clearInterval(notifPollTimer)
  if (liveStatusPollTimer) clearInterval(liveStatusPollTimer)
})
</script>

<template>
  <div class="app-layout">
    <header class="app-header">
      <div class="header-container">
        <RouterLink
          :to="auth.isAuthenticated.value ? '/dashboard' : '/'"
          @click="closeNavigation"
          class="brand-link"
          :aria-label="t('nav.homeTitle')"
          :title="t('nav.homeTitle')"
        >
          <div class="logo">
            <img src="/logo.png" alt="FantaSKI Logo" class="brand-logo-img" />
            <span class="logo-text">Fanta<strong>SKI</strong></span>
            <span v-if="envName === 'TEST'" class="env-pill-test" :title="t('nav.envTestTitle')"
              >TEST</span
            >
          </div>
        </RouterLink>

        <nav class="nav-links" :class="{ open: isMenuOpen }">
          <div class="drawer-header-mobile">
            <div class="drawer-logo">
              <img src="/logo.png" alt="FantaSKI" class="drawer-logo-img" />
              <span>Fanta<strong>SKI</strong></span>
            </div>
            <button
              class="drawer-close-btn"
              @click="closeNavigation"
              :aria-label="t('nav.closeMenu')"
            >
              &times;
            </button>
          </div>

          <div v-if="auth.isAuthenticated.value" class="drawer-user-card-mobile">
            <img
              v-if="auth.user.value?.picture"
              :src="auth.user.value.picture"
              class="user-avatar"
              alt="Avatar"
            />
            <span v-else class="user-avatar-fallback">👤</span>
            <div class="drawer-user-meta">
              <div class="drawer-user-name">{{ auth.user.value?.name }}</div>
              <div class="drawer-user-plan">
                {{ t('nav.planLabel') }}:
                <strong>{{ getRoleBadgeLabel(auth.user.value?.role) }}</strong>
              </div>
            </div>
          </div>
          <div v-else class="drawer-guest-card-mobile">
            <button class="drawer-login-btn" @click="openLoginModal">
            {{ t('nav.loginMobile') }}
            </button>
          </div>

          <div v-if="auth.isAuthenticated.value && liveStatus.enabled" class="drawer-section-label">
            {{ t('nav.live') }}
          </div>
          <div v-if="auth.isAuthenticated.value && liveStatus.enabled" class="dropdown-container">
            <button
              type="button"
              class="dropdown-btn nav-live-link"
              :class="[`live-${navLivePulseLevel}`, { active: isLiveActive }]"
              :aria-expanded="openNavDropdown === 'live'"
              :title="
                navLivePulseLevel === 'strong'
                  ? t('nav.titleLiveActive')
                  : navLivePulseLevel === 'soft'
                    ? t('nav.titleLiveSoon')
                    : t('nav.titleLive')
              "
              @click.stop="toggleNavDropdown('live')"
            >
              <span class="live-nav-dot" aria-hidden="true"></span>
              <span>{{ t('nav.live') }}</span>
              <span class="arrow" :class="{ up: openNavDropdown === 'live' }">▾</span>
            </button>
            <div
              class="dropdown-menu live-dropdown-menu"
              :class="{ 'is-open': openNavDropdown === 'live' }"
            >
              <RouterLink
                :to="{ path: '/live', query: { category: 'WC' } }"
                :class="{ 'is-channel-active': isLiveActive && currentLiveNavCategory === 'WC' }"
                @click="selectLiveChannel('WC')"
              >
                <span
                  class="live-nav-dot live-channel-dot"
                  :class="`live-${wcChannelStatus.pulse_level}`"
                  aria-hidden="true"
                ></span>
                <span class="live-channel-copy">
                  <span class="live-channel-title">{{ t('nav.liveWc') }}</span>
                  <small
                    v-if="wcChannelStatus.state !== 'IDLE' && wcChannelStatus.label"
                    class="live-channel-sub"
                  >
                    {{ wcChannelStatus.label }}
                  </small>
                </span>
              </RouterLink>
              <RouterLink
                :to="{ path: '/live', query: { category: 'COC' } }"
                :class="{ 'is-channel-active': isLiveActive && currentLiveNavCategory === 'COC' }"
                @click="selectLiveChannel('COC')"
              >
                <span
                  class="live-nav-dot live-channel-dot"
                  :class="`live-${cocChannelStatus.pulse_level}`"
                  aria-hidden="true"
                ></span>
                <span class="live-channel-copy">
                  <span class="live-channel-title">{{ t('nav.liveCoc') }}</span>
                  <small
                    v-if="cocChannelStatus.state !== 'IDLE' && cocChannelStatus.label"
                    class="live-channel-sub"
                  >
                    {{ cocChannelStatus.label }}
                  </small>
                </span>
              </RouterLink>
            </div>
          </div>

          <div class="drawer-section-label">{{ t('nav.dbSection') }}</div>
          <div class="dropdown-container">
            <button
              type="button"
              class="dropdown-btn"
              :class="{ active: isBaseActive }"
              :aria-expanded="openNavDropdown === 'base'"
              @click.stop="toggleNavDropdown('base')"
            >
              <AppIcon name="users" :size="15" />
              <span>{{ t('nav.base') }}</span>
              <span class="arrow" :class="{ up: openNavDropdown === 'base' }">▾</span>
            </button>
            <div class="dropdown-menu" :class="{ 'is-open': openNavDropdown === 'base' }">
              <RouterLink to="/athletes" @click="closeNavigation">
                <AppIcon name="users" :size="15" />
                <span>{{ t('nav.athletes') }}</span>
              </RouterLink>
              <RouterLink to="/hills" @click="closeNavigation">
                <AppIcon name="mountain" :size="15" />
                <span>{{ t('nav.hills') }}</span>
              </RouterLink>
              <RouterLink to="/calendar" @click="closeNavigation">
                <AppIcon name="calendar" :size="15" />
                <span>{{ t('nav.calendar') }}</span>
              </RouterLink>
            </div>
          </div>

          <div class="drawer-section-label">{{ t('nav.statsResultsSection') }}</div>
          <div class="dropdown-container">
            <button
              type="button"
              class="dropdown-btn"
              :class="{ active: isStatsResultsActive }"
              :aria-expanded="openNavDropdown === 'statsResults'"
              :title="hasNewResults ? newResultsTooltip : undefined"
              @click.stop="toggleNavDropdown('statsResults')"
            >
              <AppIcon name="bar-chart" :size="15" />
              <span>{{ t('nav.statsResults') }}</span>
              <span
                v-if="hasNewResults"
                class="new-results-dot"
                :title="newResultsTooltip"
                :aria-label="newResultsTooltip"
              ></span>
              <span class="arrow" :class="{ up: openNavDropdown === 'statsResults' }">▾</span>
            </button>
            <div class="dropdown-menu" :class="{ 'is-open': openNavDropdown === 'statsResults' }">
              <RouterLink to="/standings" @click="closeNavigation" :title="t('nav.titleStandings')">
                <AppIcon name="trophy" :size="15" />
                <span>{{ t('nav.standings') }}</span>
              </RouterLink>
              <RouterLink
                to="/sessions"
                @click="closeNavigation"
                :title="hasNewResults ? newResultsTooltip : undefined"
                :aria-label="
                  hasNewResults ? `${t('nav.sessions')} — ${newResultsTooltip}` : undefined
                "
              >
                <AppIcon name="calendar" :size="15" />
                <span>{{ t('nav.sessions') }}</span>
                <span
                  v-if="hasNewResults"
                  class="new-results-dot new-results-dot-menu"
                  aria-hidden="true"
                ></span>
              </RouterLink>
              <RouterLink
                to="/stats"
                @click="closeNavigation"
                :class="{ 'nav-locked': !auth.isAuthenticated.value }"
                :title="
                  !auth.isAuthenticated.value ? t('nav.titleStatsLocked') : t('nav.titleStats')
                "
              >
                <AppIcon name="bar-chart" :size="15" />
                <span>{{ t('nav.statsShort') }}</span>
                <span v-if="!auth.isAuthenticated.value" class="lock-icon">🔒</span>
              </RouterLink>
            </div>
          </div>

          <div class="drawer-section-label">{{ t('nav.fantasySection') }}</div>
          <div class="dropdown-container">
            <button
              type="button"
              class="dropdown-btn"
              :class="{ active: isFantasyActive }"
              :aria-expanded="openNavDropdown === 'fantasy'"
              @click.stop="toggleNavDropdown('fantasy')"
            >
              <AppIcon name="trophy" :size="15" />
              <span>{{ t('nav.fantasy') }}</span>
              <span class="arrow" :class="{ up: openNavDropdown === 'fantasy' }">▾</span>
            </button>
            <div class="dropdown-menu" :class="{ 'is-open': openNavDropdown === 'fantasy' }">
              <RouterLink
                v-if="auth.hasEsm.value"
                to="/my-squad"
                @click="closeNavigation"
                :title="t('nav.titleMySquad')"
              >
                <AppIcon name="users" :size="15" />
                <span>{{ t('nav.mySquad') }}</span>
              </RouterLink>
              <RouterLink
                to="/draft"
                @click="closeNavigation"
                :class="{ 'nav-locked': !auth.isAuthenticated.value }"
                :title="
                  !auth.isAuthenticated.value ? t('nav.titleStatsLocked') : t('nav.titleDraft')
                "
              >
                <AppIcon name="table" :size="15" />
                <span>{{ t('nav.draft') }}</span>
                <span v-if="!auth.isAuthenticated.value" class="lock-icon">🔒</span>
              </RouterLink>
              <RouterLink
                v-if="isFantasyPkEnabled"
                to="/fantasy-pk"
                @click="closeNavigation"
                :class="{ 'nav-locked': !auth.isAuthenticated.value }"
                :title="
                  !auth.isAuthenticated.value ? t('nav.titleStatsLocked') : t('nav.titleFantasyPk')
                "
              >
                <AppIcon name="mountain" :size="15" />
                <span>{{ t('nav.fantasyPk') }}</span>
                <span v-if="!auth.isAuthenticated.value" class="lock-icon">🔒</span>
                <span class="badge-beta-mini">{{ t('nav.betaBadge') }}</span>
              </RouterLink>
              <RouterLink
                to="/predictions"
                @click="closeNavigation"
                :class="{ 'nav-locked': !auth.isPro.value }"
                :title="!auth.isPro.value ? t('nav.titlePredLocked') : t('nav.predictions')"
              >
                <AppIcon name="sparkles" :size="15" />
                <span>{{ t('nav.predictions') }}</span>
                <span v-if="!auth.isPro.value" class="lock-icon">🔒</span>
              </RouterLink>
            </div>
          </div>

          <!-- Widoczne tylko dla ADMINA (mobile drawer; na desktopie w menu użytkownika) -->
          <div v-if="auth.isAdmin.value" class="mobile-only-admin">
            <div class="drawer-section-label">{{ t('nav.adminSection') }}</div>
            <RouterLink to="/admin" class="admin-link" @click="closeNavigation">
              <AppIcon name="sliders" :size="15" />
              <span>{{ t('nav.admin') }}</span>
            </RouterLink>
          </div>

          <!-- Użytkownik zalogowany (widok mobilny wewnątrz szuflady) -->
          <div v-if="auth.isAuthenticated.value" class="mobile-only-account">
            <div class="drawer-section-label">{{ t('nav.accountSection') }}</div>
            <RouterLink to="/profile" @click="closeNavigation">
              <AppIcon name="users" :size="15" />
              <span>{{ t('nav.profile') }}</span>
            </RouterLink>
            <button class="logout-menu-btn" @click="handleLogout">
              <AppIcon name="external-link" :size="15" />
              <span>{{ t('nav.logout') }}</span>
            </button>
          </div>

          <div class="drawer-lang-section">
            <div class="drawer-section-label">{{ t('nav.language') }}</div>
            <div class="drawer-lang-pills">
              <button
                v-for="loc in locales"
                :key="'dl_' + loc.code"
                type="button"
                class="drawer-lang-pill"
                :class="{ active: locale === loc.code }"
                @click="selectLanguage(loc.code)"
              >
                {{ loc.flag }} {{ loc.code.toUpperCase() }}
              </button>
            </div>
          </div>

          <div v-if="!isAppInstalled" class="pwa-install-drawer-wrap">
            <div class="drawer-section-label">{{ t('nav.appSection') }}</div>
            <button type="button" class="pwa-install-drawer-btn" @click="triggerPwaInstall">
              {{ t('nav.installApp') }}
            </button>
          </div>
        </nav>

        <!-- Stały pasek po prawej stronie nagłówka: Profil / Logowanie (desktop) + dzwoneczek powiadomień + hamburger (mobile/tablet) -->
        <div class="header-right-bar">
          <div v-if="auth.isAuthenticated.value" class="user-menu-container desktop-only">
            <button class="user-btn" @click.stop="isUserDropdownOpen = !isUserDropdownOpen">
              <img
                v-if="auth.user.value?.picture"
                :src="auth.user.value.picture"
                class="user-avatar"
                alt="Avatar"
              />
              <span v-else class="user-avatar-fallback">👤</span>
              <span class="user-name">{{ auth.user.value?.name }}</span>
              <span
                v-if="auth.user.value?.role !== 'USER'"
                class="role-badge"
                :class="{
                  'role-admin': auth.user.value?.role === 'ADMIN',
                  'role-pro': auth.user.value?.role === 'USER_PRO',
                }"
              >
                {{ getRoleBadgeLabel(auth.user.value?.role) }}
              </span>
              <span class="arrow" :class="{ up: isUserDropdownOpen }">▼</span>
            </button>

            <div class="dropdown-menu user-dropdown" v-if="isUserDropdownOpen">
              <div class="user-info-box">
                <div class="user-info-email">{{ auth.user.value?.email }}</div>
                <div class="user-info-role">
                  Plan: <strong>{{ getRoleFullLabel(auth.user.value?.role) }}</strong>
                </div>
              </div>
              <RouterLink to="/profile" @click="closeNavigation">
                <AppIcon name="users" :size="15" />
                <span>{{ t('nav.profile') }}</span>
              </RouterLink>
              <RouterLink v-if="auth.isAdmin.value" to="/admin" @click="closeNavigation">
                <AppIcon name="sliders" :size="15" />
                <span>{{ t('nav.admin') }}</span>
              </RouterLink>
              <button class="logout-menu-btn" @click="handleLogout">
                <AppIcon name="external-link" :size="15" />
                <span>{{ t('nav.logout') }}</span>
              </button>
            </div>
          </div>

          <button
            v-else-if="route.path !== '/' && route.path !== '/login'"
            class="login-btn desktop-only"
            @click="openLoginModal"
          >
          {{ t('nav.login') }}
          </button>

          <!-- PRZEŁĄCZNIK MOTYWU (JASNY / CIEMNY) -->
          <button
            type="button"
            class="theme-toggle-btn"
            :title="isDark ? t('nav.themeToLight') : t('nav.themeToDark')"
            :aria-label="isDark ? t('nav.themeToLight') : t('nav.themeToDark')"
            @click="toggleTheme"
          >
            <AppIcon :name="isDark ? 'sun' : 'moon'" :size="17" />
          </button>

          <!-- WYBÓR JĘZYKA (DESKTOP) -->
          <div class="lang-menu-container desktop-only">
            <button
              type="button"
              class="lang-btn"
              @click.stop="isLangDropdownOpen = !isLangDropdownOpen"
              :title="`${t('nav.language')}: ${currentOption.nativeName}`"
            >
              <span aria-hidden="true">🌐</span>
              <span class="lang-code">{{ currentOption.code.toUpperCase() }}</span>
            </button>
            <div v-if="isLangDropdownOpen" class="dropdown-menu lang-dropdown">
              <button
                v-for="loc in locales"
                :key="loc.code"
                type="button"
                class="lang-option-btn"
                :class="{ active: locale === loc.code }"
                @click="selectLanguage(loc.code)"
              >
                <span>{{ loc.flag }} {{ loc.nativeName }}</span>
                <span v-if="locale === loc.code">✓</span>
              </button>
            </div>
          </div>

          <div v-if="auth.isAuthenticated.value" class="notif-menu-container">
            <button
              type="button"
              class="notif-bell-btn"
              @click.stop="toggleNotifDropdown"
              :title="t('nav.notificationsTooltip')"
            >
            🔔
              <span v-if="unreadCount > 0" class="notif-badge">{{ unreadCount }}</span>
            </button>
            <div v-if="isNotifDropdownOpen" class="notif-popover">
              <div class="notif-dropdown-header">
                <strong>{{ t('nav.notifications') }} ({{ unreadCount }})</strong>
                <button
                  v-if="unreadCount > 0"
                  type="button"
                  class="notif-read-all-btn"
                  @click.stop="markAllAsRead"
                >
                  {{ t('nav.markAllRead') }}
                </button>
              </div>
              <div v-if="unreadNotifications.length === 0" class="notif-empty">
                {{ t('nav.noUnread') }}
              </div>
              <div v-else class="notif-items-scroll">
                <button
                  v-for="n in unreadNotifications"
                  :key="n.id"
                  type="button"
                  class="notif-item unread"
                  @click="openNotification(n)"
                >
                  <div class="notif-item-head">
                    <span class="notif-item-dot"></span>
                    <strong class="notif-item-title">{{ n.title }}</strong>
                  </div>
                  <span class="notif-item-msg">{{ n.message }}</span>
                </button>
              </div>
              <RouterLink
                to="/profile?tab=notifications"
                class="notif-history-link"
                @click="closeNavigation"
              >
                {{ t('nav.notifHistory') }}
              </RouterLink>
            </div>
          </div>

          <button
            class="menu-toggle"
            @click.stop="isMenuOpen = !isMenuOpen"
            aria-label="Menu"
            :class="{ active: isMenuOpen }"
          >
            <span></span><span></span><span></span>
          </button>
        </div>
      </div>
    </header>

    <!-- POWIADOMIENIE NA ŻYWO (SSE TOAST) -->
    <div v-if="activeToast" class="live-toast" @click="openNotification(activeToast)">
      <div class="live-toast-body">
        <strong>🔔 {{ activeToast.title }}</strong>
        <span>{{ activeToast.message }}</span>
        <small>{{ t('nav.toastHint') }}</small>
      </div>
      <button type="button" class="live-toast-close" @click.stop="dismissToast">&times;</button>
    </div>

    <div v-if="isMenuOpen" class="menu-overlay" @click="isMenuOpen = false"></div>

    <main class="app-content">
      <RouterView />
    </main>

    <!-- DOLNY PASEK NAWIGACJI (TYLKO MOBILE <= 768px) -->
    <nav class="bottom-tab-bar" :aria-label="t('nav.bottomNavAria')">
      <RouterLink
        to="/"
        class="bottom-tab-item"
        :class="{ active: route.path === '/' || route.path === '/dashboard' }"
        @click="closeNavigation"
      >
        <AppIcon name="home" :size="20" />
        <span class="bottom-tab-label">{{ t('nav.tab.home') }}</span>
      </RouterLink>

      <RouterLink
        v-if="auth.isAuthenticated.value && liveStatus.enabled"
        :to="{ path: '/live', query: { category: bottomLiveCategory } }"
        class="bottom-tab-item bottom-tab-live"
        :class="[`live-${navLivePulseLevel}`, { active: route.path.startsWith('/live') }]"
        @click="closeNavigation"
      >
        <span class="bottom-tab-icon-wrap">
          <AppIcon name="radio" :size="20" />
          <span class="live-nav-dot bottom-live-dot" aria-hidden="true"></span>
        </span>
        <span class="bottom-tab-label">{{ t('nav.tab.live') }}</span>
      </RouterLink>
      <RouterLink
        v-else
        to="/athletes"
        class="bottom-tab-item"
        :class="{ active: route.path.startsWith('/athletes') }"
        @click="closeNavigation"
      >
        <AppIcon name="users" :size="20" />
        <span class="bottom-tab-label">{{ t('nav.tab.athletes') }}</span>
      </RouterLink>

      <RouterLink
        to="/sessions"
        class="bottom-tab-item"
        :class="{ active: route.path.startsWith('/sessions') || route.path.startsWith('/weekend') }"
        :title="hasNewResults ? newResultsTooltip : undefined"
        @click="closeNavigation"
      >
        <span class="bottom-tab-icon-wrap">
          <AppIcon name="calendar" :size="20" />
          <span
            v-if="hasNewResults"
            class="new-results-dot bottom-new-results-dot"
            aria-hidden="true"
          ></span>
        </span>
        <span class="bottom-tab-label">{{ t('nav.tab.sessions') }}</span>
      </RouterLink>

      <RouterLink
        to="/stats"
        class="bottom-tab-item"
        :class="{ active: route.path.startsWith('/stats') }"
        @click="closeNavigation"
      >
        <AppIcon name="bar-chart" :size="20" />
        <span class="bottom-tab-label">{{ t('nav.tab.stats') }}</span>
      </RouterLink>

      <RouterLink
        v-if="auth.hasEsm.value"
        to="/my-squad"
        class="bottom-tab-item"
        :class="{ active: route.path.startsWith('/my-squad') || route.path.startsWith('/draft') }"
        @click="closeNavigation"
      >
        <AppIcon name="trophy" :size="20" />
        <span class="bottom-tab-label">{{ t('nav.tab.squad') }}</span>
      </RouterLink>
    </nav>

    <!-- MODAL LOGOWANIA GOOGLE & DEV -->
    <div
      v-if="auth.isAuthModalOpen.value"
      class="auth-modal-overlay"
      @click.self="auth.isAuthModalOpen.value = false"
    >
      <div class="auth-modal">
        <button class="auth-close-btn" @click="auth.isAuthModalOpen.value = false">&times;</button>
        <div class="auth-modal-header">
          <img src="/logo.png" alt="FantaSKI" class="auth-modal-logo" />
          <h3>{{ t('auth.modalTitle') }}</h3>
          <p>{{ t('auth.modalSub') }}</p>
        </div>

        <div class="auth-modal-body">
          <!-- Google Sign-In -->
          <div class="google-login-section">
            <label class="section-label">{{ t('auth.googleLabel') }}</label>
            <div id="google-btn-container" class="google-btn-wrapper"></div>
            <p class="gsi-hint">{{ t('auth.googleHint') }}</p>
          </div>

          <template v-if="showDevLogin">
            <div class="auth-separator">
              <span>{{ t('auth.emailSep') }}</span>
            </div>

            <!-- Dev / Quick Login -->
            <div class="dev-login-section">
              <div class="form-group">
                <label>{{ t('auth.emailLabel') }}</label>
                <input
                  type="email"
                  v-model="devEmail"
                  :placeholder="t('auth.emailPh')"
                  class="auth-input"
                />
              </div>
              <div class="form-group">
                <label>{{ t('auth.nameLabel') }}</label>
                <input
                  type="text"
                  v-model="devName"
                  :placeholder="t('auth.namePh')"
                  class="auth-input"
                />
              </div>
              <button
                class="dev-login-btn"
                :disabled="auth.isLoading.value"
                @click="handleDevLogin"
              >
                {{ auth.isLoading.value ? t('auth.loggingIn') : t('auth.submitBtn') }}
              </button>
              <div v-if="devError" class="auth-error-msg">{{ devError }}</div>
            </div>
          </template>

          <!-- Informacja o korzyściach z logowania -->
          <div class="roles-explanation">
            <h4>{{ t('login.afterLoginTitle') }}</h4>
            <ul>
              <li>{{ t('login.afterLoginItem1') }}</li>
              <li>{{ t('login.afterLoginItem2') }}</li>
              <li>{{ t('login.afterLoginItem3') }}</li>
            </ul>
          </div>
        </div>
      </div>
    </div>

    <!-- CUSTOMOWY MODAL BRAKU DOSTĘPU / POWIADOMIENIA -->
    <div v-if="notice.isOpen.value" class="auth-modal-overlay" @click.self="notice.closeNotice()">
      <div class="auth-modal notice-modal">
        <button class="auth-close-btn" @click="notice.closeNotice()">&times;</button>
        <div class="notice-modal-header">
          <div class="notice-icon-box">
            <span>🔒</span>
          </div>
          <span v-if="notice.noticeData.value.badge" class="notice-badge">
            {{ notice.noticeData.value.badge }}
          </span>
          <h3>{{ notice.noticeData.value.title }}</h3>
          <p class="notice-desc">{{ notice.noticeData.value.message }}</p>
        </div>

        <div class="notice-modal-actions">
          <button
            v-if="notice.noticeData.value.requiresLogin"
            class="btn-notice-action"
            @click="openLoginFromNotice"
          >
            {{ t('notice.loginCta') }}
          </button>
          <button
            v-else
            class="btn-notice-action"
            @click="openSupportComposer(notice.noticeData.value.title)"
          >
            {{ t('notice.contactAdmin') }}
          </button>
          <button class="btn-notice-close" @click="notice.closeNotice()">
            {{ t('common.close') }}
          </button>
        </div>
      </div>
    </div>

    <!-- KOMUNIKATOR: WIADOMOŚĆ DO ADMINISTRATORA -->
    <div v-if="showSupportModal" class="auth-modal-overlay" @click.self="showSupportModal = false">
      <div class="auth-modal notice-modal">
        <button class="auth-close-btn" @click="showSupportModal = false">&times;</button>
        <div class="notice-modal-header">
          <div class="notice-icon-box">
            <span>💬</span>
          </div>
          <span class="notice-badge">{{ t('support.badge') }}</span>
          <h3>{{ t('support.title') }}</h3>
          <p class="notice-desc">
            {{ t('support.desc') }}
          </p>
        </div>

        <div v-if="supportContext" class="support-ctx-pill">{{ supportContext }}</div>

        <div v-if="supportSendSuccess" class="support-success-box">
          <p>{{ t('support.sent') }}</p>
          <div class="notice-modal-actions" style="margin-top: 10px">
            <button
              type="button"
              class="btn-notice-action"
              @click="goToSupportMessages"
            >
              {{ t('support.goMessages') }}
            </button>
            <button type="button" class="btn-notice-close" @click="showSupportModal = false">
              {{ t('common.close') }}
            </button>
          </div>
        </div>

        <form v-else @submit.prevent="submitSupportMessage" class="support-compose-form">
          <textarea
            v-model="supportMessageText"
            rows="4"
            maxlength="1500"
            class="support-textarea"
            :placeholder="t('support.ph')"
          ></textarea>
          <div v-if="supportSendError" class="auth-error-msg">{{ supportSendError }}</div>
          <div class="notice-modal-actions" style="margin-top: 10px">
            <button type="submit" class="btn-notice-action" :disabled="isSendingSupport">
              {{ isSendingSupport ? t('common.sending') : t('support.sendBtn') }}
            </button>
            <button type="button" class="btn-notice-close" @click="showSupportModal = false">
              {{ t('common.cancel') }}
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- INSTRUKCJA INSTALACJI PWA -->
    <div
      v-if="showInstallGuideModal"
      class="auth-modal-overlay"
      @click.self="showInstallGuideModal = false"
    >
      <div class="auth-modal notice-modal">
        <button class="auth-close-btn" @click="showInstallGuideModal = false">&times;</button>
        <div class="notice-modal-header">
          <div class="notice-icon-box">
            <img
              src="/pwa-192x192.png"
              alt="FantaSKI"
              style="width: 34px; height: 34px; object-fit: contain"
            />
          </div>
          <span class="notice-badge">{{ t('pwa.badge') }}</span>
          <h3>{{ t('pwa.title') }}</h3>
          <p class="notice-desc">
            <template v-if="isIosDevice">{{ t('pwa.iosIntro') }}</template>
            <template v-else>{{ t('pwa.otherIntro') }}</template>
          </p>
        </div>

        <ol class="install-steps-list">
          <template v-if="isIosDevice">
            <li>{{ t('pwa.iosStep1') }}</li>
            <li>{{ t('pwa.iosStep2') }}</li>
          </template>
          <template v-else>
            <li>{{ t('pwa.otherStep1') }}</li>
            <li>{{ t('pwa.otherStep2') }}</li>
          </template>
        </ol>

        <div class="notice-modal-actions">
          <button class="btn-notice-close" @click="showInstallGuideModal = false">
            {{ t('pwa.gotIt') }}
          </button>
        </div>
      </div>
    </div>

    <!-- GLOBALNY DIALOG POTWIERDZENIA (useFeedback) -->
    <div
      v-if="feedback.confirmState.value.isOpen"
      class="auth-modal-overlay feedback-confirm-overlay"
      role="dialog"
      aria-modal="true"
      @click.self="feedback.resolveConfirm(false)"
    >
      <div class="auth-modal feedback-confirm-modal">
        <button
          type="button"
          class="auth-close-btn"
          :aria-label="t('common.close')"
          @click="feedback.resolveConfirm(false)"
        >
          &times;
        </button>
        <div class="feedback-confirm-header">
          <div
            class="feedback-confirm-icon"
            :class="{ danger: feedback.confirmState.value.danger }"
          >
            <span>{{ feedback.confirmState.value.danger ? '⚠️' : '❓' }}</span>
          </div>
          <h3>{{ feedback.confirmState.value.title }}</h3>
          <p class="feedback-confirm-msg">{{ feedback.confirmState.value.message }}</p>
        </div>
        <div class="feedback-confirm-actions">
          <button type="button" class="btn-fb-cancel" @click="feedback.resolveConfirm(false)">
            {{ feedback.confirmState.value.cancelText || t('common.cancel') }}
          </button>
          <button
            type="button"
            class="btn-fb-confirm"
            :class="{ danger: feedback.confirmState.value.danger }"
            @click="feedback.resolveConfirm(true)"
          >
            {{ feedback.confirmState.value.confirmText || t('feedback.confirmBtn') }}
          </button>
        </div>
      </div>
    </div>

    <!-- GLOBALNE TOASTY (useFeedback) -->
    <div v-if="feedback.toasts.value.length > 0" class="feedback-toast-stack" aria-live="polite">
      <div
        v-for="item in feedback.toasts.value"
        :key="item.id"
        class="feedback-toast"
        :class="`toast-${item.type}`"
        role="status"
      >
        <span class="feedback-toast-icon" aria-hidden="true">
          {{ item.type === 'success' ? '✓' : item.type === 'error' ? '!' : 'i' }}
        </span>
        <span class="feedback-toast-text">{{ item.message }}</span>
        <button
          type="button"
          class="feedback-toast-close"
          :aria-label="t('common.close')"
          @click="feedback.dismissToast(item.id)"
        >
          &times;
        </button>
      </div>
    </div>

    <footer class="app-footer">
      <p>{{ t('footer.copy') }}</p>
    </footer>
  </div>
</template>

<style scoped>
.app-layout {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  max-width: 100%;
  overflow-x: clip;
  font-family:
    'Inter',
    -apple-system,
    BlinkMacSystemFont,
    'Segoe UI',
    Roboto,
    'Helvetica Neue',
    Arial,
    sans-serif;
  background-color: var(--color-bg);
  color: var(--color-text);
  transition:
    background-color 0.2s ease,
    color 0.2s ease;
}

/* --- STICKY HEADER (ALPINE TELEMETRY) --- */
.app-header {
  position: sticky;
  top: 0;
  z-index: 10000;
  background-color: var(--color-header-bg);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--color-border);
  color: var(--color-text);
  padding: 10px 0;
  width: 100%;
  max-width: 100%;
  transition:
    background-color 0.2s ease,
    border-color 0.2s ease,
    color 0.2s ease;
}

.header-container {
  max-width: 1420px;
  width: 100%;
  box-sizing: border-box;
  margin: 0 auto;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  padding: 0 18px;
}

.header-right-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.brand-link {
  text-decoration: none;
  color: var(--color-text);
  flex-shrink: 0;
  margin-right: 4px;
}

.logo {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 1.25em;
  letter-spacing: 0.5px;
}

.env-pill-test {
  background: #f59e0b;
  color: #0f172a;
  font-size: 0.58em;
  font-weight: 800;
  padding: 2px 7px;
  border-radius: 999px;
  letter-spacing: 0.5px;
  box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.35);
}

.brand-logo-img {
  width: 36px;
  height: 36px;
  object-fit: contain;
  border-radius: 50%;
  display: block;
}

.auth-modal-logo {
  width: 60px;
  height: 60px;
  object-fit: contain;
  margin: 0 auto 10px;
  display: block;
}

.logo-text strong {
  color: var(--color-primary);
}

.nav-links {
  display: flex;
  gap: 6px;
  align-items: center;
  margin-left: 0;
  flex: 1 1 auto;
  justify-content: flex-start;
  min-width: 0;
}

.nav-links a {
  position: relative;
  color: var(--color-text-secondary);
  text-decoration: none;
  font-size: 0.82em;
  font-weight: 500;
  padding: 6px 9px;
  border-radius: 7px;
  transition:
    color 0.18s ease,
    background-color 0.18s ease;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.nav-links a:hover {
  color: var(--color-text);
  background-color: var(--color-surface-subtle);
}

.nav-links a.router-link-active {
  color: var(--color-primary);
  background-color: var(--color-primary-soft);
  font-weight: 600;
}

.nav-links a.router-link-active::after {
  content: '';
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: -2px;
  height: 2px;
  border-radius: 999px;
  background-color: var(--color-primary);
}

/* --- ZAKŁADKA LIVE W MENU --- */
.nav-live-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 700 !important;
  letter-spacing: 0.03em;
}

.live-nav-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--color-text-muted);
  flex-shrink: 0;
}

.new-results-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--color-warning, #f59e0b);
  box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.22);
  flex-shrink: 0;
  display: inline-block;
}

.new-results-dot-menu {
  margin-left: auto;
}

.bottom-new-results-dot {
  position: absolute;
  top: -2px;
  right: -5px;
  width: 7px;
  height: 7px;
}

.nav-live-link.live-strong {
  color: var(--color-live) !important;
  background-color: rgba(225, 29, 72, 0.1);
  border: 1px solid rgba(225, 29, 72, 0.35);
}

.nav-live-link.live-strong .live-nav-dot {
  background: var(--color-live);
  animation: navLivePulseStrong 1.35s ease-in-out infinite;
}

.nav-live-link.live-soft {
  color: var(--color-warning) !important;
  background-color: rgba(217, 119, 6, 0.08);
}

.nav-live-link.live-soft .live-nav-dot {
  background: var(--color-warning);
  box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.25);
}

.nav-live-link.live-none .live-nav-dot {
  background: var(--color-text-muted);
  opacity: 0.7;
}

.live-dropdown-menu {
  min-width: 245px;
}

.live-dropdown-menu a.router-link-active {
  color: var(--color-text-secondary);
  background-color: transparent;
  font-weight: 500;
}

.live-dropdown-menu a.router-link-active:hover {
  color: var(--color-primary);
  background-color: var(--color-surface-subtle);
}

.live-dropdown-menu a.is-channel-active {
  color: var(--color-primary) !important;
  background-color: var(--color-primary-soft) !important;
  font-weight: 600 !important;
}

.live-channel-dot.live-strong {
  background: var(--color-live);
  animation: navLivePulseStrong 1.35s ease-in-out infinite;
}

.live-channel-dot.live-soft {
  background: var(--color-warning);
  box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.25);
}

.live-channel-dot.live-none {
  background: var(--color-text-muted);
  opacity: 0.35;
}

.live-channel-copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 1px;
}

.live-channel-title {
  line-height: 1.25;
}

.live-channel-sub {
  font-size: 0.74rem;
  color: var(--color-text-muted);
  font-weight: 600;
  line-height: 1.15;
}

@keyframes navLivePulseStrong {
  0%,
  100% {
    transform: scale(1);
    box-shadow: 0 0 0 0 rgba(225, 29, 72, 0.65);
  }
  50% {
    transform: scale(1.18);
    box-shadow: 0 0 0 6px rgba(225, 29, 72, 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .nav-live-link.live-strong .live-nav-dot,
  .live-channel-dot.live-strong,
  .bottom-tab-live.live-strong .bottom-live-dot {
    animation: none !important;
    box-shadow: 0 0 0 2px rgba(225, 29, 72, 0.35);
  }
}

.badge-pro {
  background: #f59e0b;
  color: #0f172a;
  font-size: 0.62em;
  font-weight: 800;
  padding: 1px 5px;
  border-radius: 3px;
  margin-left: 3px;
  letter-spacing: 0.5px;
}

.badge-pro-mini {
  background: #f59e0b;
  color: #0f172a;
  font-size: 0.62em;
  font-weight: 700;
  padding: 1px 4px;
  border-radius: 3px;
  margin-left: auto;
}

.badge-beta-mini {
  background: rgba(14, 165, 233, 0.2);
  color: #0284c7;
  border: 1px solid rgba(14, 165, 233, 0.45);
  font-size: 0.58em;
  font-weight: 800;
  padding: 1px 5px;
  border-radius: 4px;
  margin-left: auto;
  letter-spacing: 0.04em;
}

:root[data-theme='dark'] .badge-beta-mini {
  background: rgba(56, 189, 248, 0.2);
  color: #7dd3fc;
  border-color: rgba(56, 189, 248, 0.45);
}

.badge-lite-mini {
  background: #3b82f6;
  color: white;
  font-size: 0.62em;
  font-weight: 700;
  padding: 1px 4px;
  border-radius: 3px;
  margin-left: auto;
}

.nav-locked {
  opacity: 0.82;
  color: var(--color-text-muted) !important;
  transition:
    opacity 0.2s,
    filter 0.2s;
}

.nav-locked:hover {
  opacity: 1;
}

.lock-icon {
  font-size: 0.8em;
  margin-left: 3px;
}

.admin-link {
  color: var(--color-text-secondary) !important;
}

.login-btn {
  background: #0284c7;
  color: white !important;
  font-weight: 600;
  padding: 6px 14px !important;
  border-radius: 6px;
  border: none;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
  font-size: 0.88em;
  transition: background 0.2s;
}
.login-btn:hover {
  background: #0369a1 !important;
}

/* User Menu */
.user-menu-container {
  position: relative;
}

.user-btn {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text);
  padding: 4px 10px;
  border-radius: 20px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 0.85em;
  transition:
    border-color 0.2s,
    background-color 0.2s;
}

.user-btn:hover {
  border-color: var(--color-border-strong);
}

.user-avatar {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  object-fit: cover;
}

.user-avatar-fallback {
  font-size: 1.1em;
}

.user-name {
  font-weight: 600;
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.role-badge {
  font-size: 0.65em;
  font-weight: 800;
  padding: 2px 6px;
  border-radius: 4px;
  letter-spacing: 0.5px;
}

.role-admin {
  background: #ef4444;
  color: white;
}

.role-pro {
  background: #f59e0b;
  color: #0f172a;
}

.role-lite {
  background: #3b82f6;
  color: white;
}

.role-user {
  background: #475569;
  color: white;
}

.user-dropdown {
  min-width: 220px;
  right: 0;
  left: auto;
}

.user-info-box {
  padding: 8px 14px;
  border-bottom: 1px solid var(--color-border-subtle);
  font-size: 0.8em;
}

.user-info-email {
  color: var(--color-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-info-role {
  margin-top: 4px;
  color: var(--color-text-secondary);
}

.logout-menu-btn {
  width: 100%;
  text-align: left;
  justify-content: flex-start;
  background: none;
  border: none;
  color: var(--color-danger);
  padding: 8px 14px;
  font-size: 0.85em;
  cursor: pointer;
  transition: background 0.2s;
}

.logout-menu-btn:hover {
  background-color: var(--color-surface-subtle);
}

.notif-menu-container {
  position: relative;
}

.notif-bell-btn {
  position: relative;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text);
  border-radius: 999px;
  padding: 5px 10px;
  cursor: pointer;
  font-size: 0.95em;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: border-color 0.2s;
}

.notif-bell-btn:hover {
  border-color: var(--color-border-strong);
}

.notif-badge {
  position: absolute;
  top: -5px;
  right: -5px;
  background: #ef4444;
  color: #ffffff;
  font-size: 0.68rem;
  font-weight: 800;
  min-width: 17px;
  height: 17px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0 4px;
}

.notif-popover {
  position: absolute;
  top: calc(100% + 10px);
  right: 0;
  width: 350px;
  max-width: calc(100vw - 24px);
  background-color: #0f172a;
  border: 1px solid #334155;
  border-radius: 12px;
  box-shadow: 0 18px 36px rgba(0, 0, 0, 0.55);
  z-index: 10500;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.notif-history-link {
  display: block;
  text-align: center;
  padding: 10px 14px;
  background: #1e293b;
  color: #38bdf8;
  text-decoration: none;
  font-size: 0.78rem;
  font-weight: 700;
  border-top: 1px solid #334155;
}

.notif-history-link:hover {
  background: #0b1329;
}

.notif-dropdown-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 11px 14px;
  border-bottom: 1px solid #334155;
  color: #ffffff;
  font-size: 0.85rem;
}

.notif-read-all-btn {
  background: none;
  border: none;
  color: #38bdf8;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  padding: 2px 4px;
}

.notif-empty {
  padding: 20px 14px;
  color: #94a3b8;
  font-size: 0.82rem;
  text-align: center;
}

.notif-items-scroll {
  max-height: 320px;
  overflow-y: auto;
  overflow-x: hidden;
  display: flex;
  flex-direction: column;
}

.notif-item {
  width: 100%;
  text-align: left;
  background: transparent;
  border: none;
  border-bottom: 1px solid #1e293b;
  padding: 11px 14px;
  color: #cbd5e1;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: flex-start;
  gap: 4px;
  white-space: normal;
  word-break: break-word;
  line-height: 1.4;
  box-sizing: border-box;
}

.notif-item-head {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
}

.notif-item-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #38bdf8;
  flex-shrink: 0;
}

.notif-item-title {
  font-size: 0.82rem;
  font-weight: 700;
  color: #f8fafc;
  text-align: left;
}

.notif-item-msg {
  font-size: 0.77rem;
  font-weight: 400;
  color: #cbd5e1;
  text-align: left;
  line-height: 1.42;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.notif-item.unread {
  background: rgba(56, 189, 248, 0.1);
}

.notif-item:hover {
  background: #1e293b;
}

.live-toast {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 21000;
  max-width: min(380px, calc(100vw - 24px));
  background: #0f172a;
  color: #ffffff;
  border: 1px solid #38bdf8;
  border-radius: 12px;
  padding: 12px 14px;
  box-shadow: 0 14px 30px rgba(0, 0, 0, 0.35);
  display: flex;
  align-items: flex-start;
  gap: 12px;
  cursor: pointer;
  animation: modalIn 0.2s ease-out;
}

.live-toast-body {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 0.85em;
}

.live-toast-body small {
  color: #38bdf8;
  font-weight: 700;
}

.live-toast-close {
  background: none;
  border: none;
  color: #94a3b8;
  font-size: 1.3em;
  line-height: 1;
  cursor: pointer;
}

/* --- DROPDOWN MENU --- */
.dropdown-container {
  position: relative;
}

.dropdown-btn {
  position: relative;
  background: none;
  border: none;
  color: var(--color-text-secondary);
  font-size: 0.85em;
  font-weight: 500;
  cursor: pointer;
  padding: 6px 11px;
  border-radius: 7px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  transition:
    color 0.18s ease,
    background-color 0.18s ease;
}

.dropdown-btn:hover {
  color: var(--color-text);
  background-color: var(--color-surface-subtle);
}

.dropdown-btn.active {
  color: var(--color-primary);
  background-color: var(--color-primary-soft);
  font-weight: 600;
}

.dropdown-btn.active::after {
  content: '';
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: -2px;
  height: 2px;
  border-radius: 999px;
  background-color: var(--color-primary);
}

.arrow {
  font-size: 0.78em;
  line-height: 1;
  transition: transform 0.2s;
}
.arrow.up {
  transform: rotate(180deg);
}

.dropdown-menu {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  background-color: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 10px;
  padding: 6px;
  display: none;
  flex-direction: column;
  gap: 2px;
  min-width: 220px;
  box-shadow: var(--shadow-elevated);
  z-index: 10001;
}

.dropdown-menu.is-open {
  display: flex;
}

.user-dropdown {
  display: flex;
}

.lang-dropdown {
  display: flex;
}

.dropdown-menu a {
  padding: 8px 14px;
  color: var(--color-text-secondary);
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.85em;
}

.dropdown-menu a:hover {
  background-color: var(--color-surface-subtle);
  color: var(--color-primary);
}

.dropdown-menu a.router-link-active::after {
  display: none;
}

/* --- KONTENER GŁÓWNY --- */
.app-content {
  flex: 1;
  width: 100%;
  max-width: 1350px;
  margin: 0 auto;
  padding: 16px 20px;
  box-sizing: border-box;
}

.app-footer {
  background-color: #0f172a;
  border-top: 1px solid #1e293b;
  color: #64748b;
  text-align: center;
  padding: 14px 20px;
  font-size: 0.8em;
  width: 100%;
}

.menu-toggle {
  display: none;
  flex-direction: column;
  justify-content: space-around;
  width: 24px;
  height: 20px;
  background: none;
  border: none;
  cursor: pointer;
  padding: 0;
}

.menu-toggle span {
  display: block;
  width: 100%;
  height: 2px;
  background-color: var(--color-text-secondary);
  border-radius: 2px;
  transition: all 0.2s;
}

/* --- BOTTOM TAB BAR (ONLY MOBILE <= 768px) --- */
.bottom-tab-bar {
  display: none;
}

@media (max-width: 768px) {
  .bottom-tab-bar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 900;
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    align-items: stretch;
    background: var(--color-bottom-nav-bg);
    backdrop-filter: blur(16px);
    -webkit-backdrop-filter: blur(16px);
    border-top: 1px solid var(--color-border);
    padding-bottom: env(safe-area-inset-bottom, 0px);
    box-shadow: 0 -2px 12px rgba(15, 23, 42, 0.06);
  }

  .bottom-tab-item {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    height: var(--bottom-tab-height);
    padding: 6px 4px;
    color: var(--color-text-muted);
    text-decoration: none;
    transition: color 0.16s ease;
    -webkit-tap-highlight-color: transparent;
  }

  .bottom-tab-item::before {
    content: '';
    position: absolute;
    top: 0;
    left: 20%;
    right: 20%;
    height: 2.5px;
    border-radius: 0 0 999px 999px;
    background: var(--color-primary);
    opacity: 0;
    transform: scaleX(0.4);
    transition:
      opacity 0.18s ease,
      transform 0.18s ease;
  }

  .bottom-tab-item.active {
    color: var(--color-primary);
    font-weight: 600;
  }

  .bottom-tab-item.active::before {
    opacity: 1;
    transform: scaleX(1);
  }

  .bottom-tab-label {
    font-size: 10.5px;
    line-height: 1.1;
    letter-spacing: 0.01em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }

  .bottom-tab-icon-wrap {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .bottom-live-dot {
    position: absolute;
    top: -2px;
    right: -5px;
    width: 7px;
    height: 7px;
  }

  .bottom-tab-live.live-strong {
    color: var(--color-live);
  }

  .bottom-tab-live.live-strong::before {
    background: var(--color-live);
  }

  .bottom-tab-live.live-strong .bottom-live-dot {
    background: var(--color-live);
    animation: navLivePulseStrong 1.35s ease-in-out infinite;
  }

  .bottom-tab-live.live-soft {
    color: var(--color-warning);
  }

  .bottom-tab-live.live-soft::before {
    background: var(--color-warning);
  }

  .bottom-tab-live.live-soft .bottom-live-dot {
    background: var(--color-warning);
    box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.25);
  }

  .bottom-tab-live.live-none .bottom-live-dot {
    background: var(--color-text-muted);
    opacity: 0.7;
  }

  .app-content {
    padding-bottom: calc(
      var(--bottom-tab-height) + env(safe-area-inset-bottom, 0px) + 16px
    ) !important;
  }

  .app-footer {
    padding-bottom: calc(var(--bottom-tab-height) + env(safe-area-inset-bottom, 0px) + 14px);
  }

  .live-toast {
    bottom: calc(var(--bottom-tab-height) + env(safe-area-inset-bottom, 0px) + 12px);
  }
}

.menu-overlay {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  background: rgba(15, 23, 42, 0.55);
  z-index: 9998;
}

/* --- AUTH MODAL --- */
.auth-modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  background: rgba(15, 23, 42, 0.75);
  backdrop-filter: blur(4px);
  z-index: 20000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.auth-modal {
  background: var(--color-surface);
  color: var(--color-text);
  border: 1px solid var(--color-border);
  border-radius: 12px;
  max-width: 440px;
  width: 100%;
  padding: 28px;
  box-shadow: var(--shadow-elevated);
  position: relative;
  animation: modalIn 0.2s ease-out;
}

@keyframes modalIn {
  from {
    opacity: 0;
    transform: scale(0.95);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

.notice-modal {
  text-align: center;
  max-width: 420px;
}

.notice-icon-box {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: #fef3c7;
  color: #d97706;
  font-size: 1.8em;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0 auto 12px;
}

.notice-badge {
  display: inline-block;
  background: #f59e0b;
  color: #0f172a;
  font-size: 0.7em;
  font-weight: 800;
  padding: 2px 8px;
  border-radius: 4px;
  margin-bottom: 8px;
  letter-spacing: 0.5px;
}

.notice-desc {
  color: var(--color-text-secondary);
  font-size: 0.9em;
  line-height: 1.5;
  margin: 8px 0 20px;
}

.notice-modal-actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.btn-notice-action {
  width: 100%;
  padding: 10px 16px;
  background: #0284c7;
  color: white;
  border: none;
  border-radius: 6px;
  font-weight: 600;
  font-size: 0.92em;
  cursor: pointer;
  transition: background 0.2s;
}
.btn-notice-action:hover {
  background: #0369a1;
}

.btn-notice-close {
  width: 100%;
  padding: 8px;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border-strong);
  border-radius: 6px;
  font-weight: 500;
  font-size: 0.88em;
  cursor: pointer;
  transition: background 0.2s;
}
.btn-notice-close:hover {
  background: var(--color-border);
}

.auth-close-btn {
  position: absolute;
  top: 16px;
  right: 18px;
  background: none;
  border: none;
  font-size: 1.6em;
  line-height: 1;
  color: var(--color-text-muted);
  cursor: pointer;
}
.auth-close-btn:hover {
  color: var(--color-text);
}

.auth-modal-header {
  text-align: center;
  margin-bottom: 20px;
}

.auth-logo-icon {
  font-size: 2em;
}

.auth-modal-header h3 {
  margin: 6px 0 4px;
  font-size: 1.3em;
  font-weight: 700;
  color: var(--color-text);
}

.auth-modal-header p {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 0.85em;
}

.section-label {
  display: block;
  font-size: 0.85em;
  font-weight: 600;
  color: var(--color-text-secondary);
  margin-bottom: 8px;
}

.google-login-section {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.google-btn-wrapper {
  min-height: 44px;
  display: flex;
  justify-content: center;
  width: 100%;
  color-scheme: light;
}

.gsi-hint {
  font-size: 0.72em;
  color: #94a3b8;
  margin-top: 6px;
}

.auth-separator {
  position: relative;
  text-align: center;
  margin: 18px 0;
}
.auth-separator::before {
  content: '';
  position: absolute;
  top: 50%;
  left: 0;
  right: 0;
  border-top: 1px solid var(--color-border);
}
.auth-separator span {
  position: relative;
  background: var(--color-surface);
  padding: 0 10px;
  font-size: 0.75em;
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.dev-login-section .form-group {
  margin-bottom: 12px;
}

.dev-login-section label {
  display: block;
  font-size: 0.8em;
  font-weight: 600;
  color: var(--color-text-secondary);
  margin-bottom: 4px;
}

.auth-input {
  width: 100%;
  padding: 8px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: 6px;
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 0.9em;
  box-sizing: border-box;
  transition: border-color 0.2s;
}
.auth-input:focus {
  outline: none;
  border-color: var(--color-primary);
}

.dev-login-btn {
  width: 100%;
  padding: 10px;
  background: #0284c7;
  color: white;
  border: none;
  border-radius: 6px;
  font-weight: 600;
  font-size: 0.9em;
  cursor: pointer;
  transition: background 0.2s;
  margin-top: 6px;
}
.dev-login-btn:hover {
  background: #0369a1;
}
.dev-login-btn:disabled {
  background: #94a3b8;
  cursor: not-allowed;
}

.auth-error-msg {
  color: #dc2626;
  font-size: 0.8em;
  margin-top: 8px;
  text-align: center;
}

.roles-explanation {
  margin-top: 20px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 12px;
}

.roles-explanation h4 {
  margin: 0 0 6px;
  font-size: 0.8em;
  color: var(--color-text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.roles-explanation ul {
  margin: 0;
  padding-left: 18px;
  font-size: 0.78em;
  color: var(--color-text-muted);
  line-height: 1.4;
}

.roles-explanation li {
  margin-bottom: 4px;
}

.drawer-header-mobile,
.drawer-user-card-mobile,
.drawer-guest-card-mobile,
.drawer-section-label,
.mobile-only-account,
.mobile-only-admin,
.pwa-install-drawer-wrap {
  display: none;
}

.install-steps-list {
  margin: 0 0 1rem;
  padding-left: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  color: var(--color-text-secondary);
  font-size: 0.88rem;
  line-height: 1.45;
}

.support-ctx-pill {
  background: var(--color-primary-soft);
  border: 1px solid rgba(56, 189, 248, 0.35);
  color: var(--color-primary-hover);
  font-size: 0.78rem;
  font-weight: 700;
  padding: 5px 10px;
  border-radius: 7px;
  margin-bottom: 10px;
}

.support-compose-form {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.support-textarea {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--color-border-strong);
  border-radius: 9px;
  padding: 10px 12px;
  font-family: inherit;
  font-size: 0.9rem;
  background: var(--color-surface);
  color: var(--color-text);
  resize: vertical;
}

.support-textarea:focus {
  outline: none;
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.2);
}

.support-success-box {
  background: #f0fdf4;
  border: 1px solid #bbf7d0;
  color: #166534;
  border-radius: 10px;
  padding: 12px;
  font-size: 0.88rem;
  font-weight: 600;
}

.support-success-box p {
  margin: 0;
}

@media (max-width: 1023px) {
  .desktop-only {
    display: none !important;
  }

  .mobile-only-account,
  .mobile-only-admin {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .menu-toggle {
    display: flex;
  }

  .notif-popover {
    position: fixed;
    top: 60px;
    left: 12px;
    right: 12px;
    width: auto;
    max-width: none;
  }

  /* --- SLIDE-IN MOBILE DRAWER --- */
  .nav-links {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(320px, 86vw);
    height: 100vh;
    background-color: var(--color-surface);
    border-left: 1px solid var(--color-border);
    box-shadow: -12px 0 35px rgba(15, 23, 42, 0.2);
    padding: 14px 16px 28px;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 4px;
    align-items: stretch;
    transform: translateX(100%);
    transition: transform 0.28s cubic-bezier(0.16, 1, 0.3, 1);
    z-index: 10005;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
  }

  .nav-links.open {
    transform: translateX(0);
  }

  /* Overlay musi pozostać pod .app-header (z-index: 10000), żeby nie wyszarzał otwartego menu! */
  .menu-overlay {
    position: fixed;
    inset: 0;
    background: rgba(15, 23, 42, 0.55);
    backdrop-filter: blur(4px);
    -webkit-backdrop-filter: blur(4px);
    z-index: 9998;
  }

  .drawer-header-mobile {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 12px;
    margin-bottom: 10px;
    border-bottom: 1px solid var(--color-border-subtle);
  }

  .drawer-logo {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 1.15em;
    color: var(--color-text);
  }

  .drawer-logo-img {
    width: 28px;
    height: 28px;
    object-fit: contain;
    border-radius: 50%;
  }

  .drawer-close-btn {
    background: none;
    border: none;
    color: var(--color-text-muted);
    font-size: 1.8rem;
    line-height: 1;
    padding: 6px 10px;
    cursor: pointer;
  }
  .drawer-close-btn:hover {
    color: var(--color-text);
  }

  .drawer-user-card-mobile {
    display: flex;
    align-items: center;
    gap: 10px;
    background: var(--color-surface-subtle);
    padding: 10px 12px;
    border-radius: 8px;
    margin-bottom: 10px;
  }

  .drawer-user-meta {
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .drawer-user-name {
    color: var(--color-text);
    font-weight: 600;
    font-size: 0.9em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .drawer-user-plan {
    font-size: 0.75em;
    color: var(--color-text-muted);
  }

  .drawer-guest-card-mobile {
    display: block;
    margin-bottom: 12px;
  }

  .drawer-login-btn {
    width: 100%;
    padding: 12px;
    background: var(--color-primary);
    color: white;
    border: none;
    border-radius: 8px;
    font-weight: 600;
    font-size: 0.92em;
    cursor: pointer;
  }

  .drawer-section-label {
    display: block;
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--color-text-muted);
    font-weight: 700;
    padding: 10px 8px 4px;
  }

  .nav-links a {
    min-height: 44px;
    padding: 10px 14px;
    font-size: 0.95em;
    border-radius: 8px;
    color: var(--color-text-secondary);
    gap: 10px;
  }

  .nav-links a:hover,
  .nav-links a.router-link-active {
    background-color: var(--color-primary-soft);
    color: var(--color-primary);
  }

  .nav-links a.router-link-active::after {
    display: none;
  }

  .dropdown-btn {
    display: none;
  }

  .dropdown-menu {
    position: static;
    transform: none;
    display: flex;
    flex-direction: column;
    gap: 2px;
    background-color: transparent;
    border: none;
    box-shadow: none;
    margin-top: 0;
    padding: 0;
    min-width: 0;
  }

  .dropdown-menu a {
    min-height: 44px;
    padding: 10px 14px;
    font-size: 0.95em;
  }

  .user-dropdown {
    position: static;
    transform: none;
    width: 100%;
    background-color: var(--color-surface-subtle);
    box-shadow: none;
    margin-top: 6px;
  }

  .logout-menu-btn {
    width: 100%;
    min-height: 44px;
    padding: 10px 14px;
    text-align: left;
    justify-content: flex-start;
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.95em;
  }

  .app-content {
    padding: 10px 12px;
  }

  .pwa-install-drawer-wrap {
    display: block;
    margin-top: 6px;
    padding-top: 6px;
    border-top: 1px solid #1e293b;
  }

  .pwa-install-drawer-btn {
    width: 100%;
    min-height: 44px;
    padding: 10px 14px;
    border-radius: 8px;
    border: 1px solid rgba(56, 189, 248, 0.4);
    background: rgba(2, 132, 199, 0.18);
    color: #bae6fd;
    font-weight: 700;
    font-size: 0.9em;
    text-align: left;
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }

  .drawer-lang-section {
    display: block;
    margin-top: 6px;
  }

  .drawer-lang-pills {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 5px;
    padding: 4px 2px;
  }

  .drawer-lang-pill {
    border: 1px solid #334155;
    background: #1e293b;
    color: #cbd5e1;
    border-radius: 6px;
    padding: 6px 4px;
    font-size: 0.72rem;
    font-weight: 700;
    cursor: pointer;
    text-align: center;
  }

  .drawer-lang-pill.active {
    background: #0284c7;
    border-color: #38bdf8;
    color: #ffffff;
  }
}

.drawer-lang-section {
  display: none;
}

.theme-toggle-btn {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  width: 34px;
  height: 32px;
  padding: 0;
  border-radius: 999px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition:
    border-color 0.2s,
    color 0.2s,
    background-color 0.2s;
}

.theme-toggle-btn:hover {
  border-color: var(--color-border-strong);
  color: var(--color-primary);
}

.lang-menu-container {
  position: relative;
}

.lang-btn {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  padding: 5px 9px;
  border-radius: 999px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.78em;
  font-weight: 700;
  transition: border-color 0.2s;
}

.lang-btn:hover {
  border-color: var(--color-border-strong);
}

.lang-dropdown {
  min-width: 170px;
  right: 0;
  left: auto;
  transform: none;
  padding: 6px;
}

.lang-option-btn {
  width: 100%;
  border: none;
  background: transparent;
  color: var(--color-text-secondary);
  padding: 7px 10px;
  border-radius: 6px;
  font-size: 0.84em;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  cursor: pointer;
  text-align: left;
}

.lang-option-btn:hover,
.lang-option-btn.active {
  background: var(--color-primary-soft);
  color: var(--color-primary);
}

/* Globalny Confirm Dialog i Toasty (useFeedback) */
.feedback-confirm-overlay {
  z-index: 12000;
}
.feedback-confirm-modal {
  max-width: 440px;
  padding: 24px 22px 20px;
}
.feedback-confirm-header {
  text-align: center;
  margin-bottom: 18px;
}
.feedback-confirm-icon {
  width: 48px;
  height: 48px;
  margin: 0 auto 12px;
  border-radius: 999px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.4rem;
  background: #e0f2fe;
  border: 1px solid #bae6fd;
}
.feedback-confirm-icon.danger {
  background: #fee2e2;
  border-color: #fca5a5;
}
.feedback-confirm-header h3 {
  margin: 0 0 8px;
  font-size: 1.15rem;
  color: var(--color-text);
}
.feedback-confirm-msg {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 0.92rem;
  line-height: 1.5;
  white-space: pre-line;
}
.feedback-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  flex-wrap: wrap;
}
.btn-fb-cancel,
.btn-fb-confirm {
  min-height: 40px;
  padding: 8px 16px;
  border-radius: 8px;
  font-weight: 700;
  font-size: 0.9rem;
  cursor: pointer;
  border: 1px solid transparent;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease;
}
.btn-fb-cancel {
  background: var(--color-surface-subtle);
  border-color: var(--color-border-strong);
  color: var(--color-text-secondary);
}
.btn-fb-cancel:hover {
  background: var(--color-border);
}
.btn-fb-confirm {
  background: #0284c7;
  color: #ffffff;
}
.btn-fb-confirm:hover {
  background: #0369a1;
}
.btn-fb-confirm.danger {
  background: #dc2626;
  color: #ffffff;
}
.btn-fb-confirm.danger:hover {
  background: #b91c1c;
}
.feedback-toast-stack {
  position: fixed;
  right: 18px;
  bottom: 18px;
  z-index: 12500;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-width: min(380px, calc(100vw - 24px));
  pointer-events: none;
}
.feedback-toast {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 14px;
  border-radius: 10px;
  color: #f8fafc;
  background: #0f172a;
  border: 1px solid #334155;
  box-shadow: 0 10px 25px -5px rgba(15, 23, 42, 0.35);
  font-size: 0.88rem;
  font-weight: 600;
  line-height: 1.35;
}
.feedback-toast.toast-success {
  background: #064e3b;
  border-color: #10b981;
}
.feedback-toast.toast-error {
  background: #7f1d1d;
  border-color: #ef4444;
}
.feedback-toast.toast-info {
  background: #0c4a6e;
  border-color: #38bdf8;
}
.feedback-toast-icon {
  width: 22px;
  height: 22px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  font-size: 0.8rem;
  font-weight: 800;
  background: rgba(255, 255, 255, 0.18);
}
.feedback-toast-text {
  flex: 1 1 auto;
  min-width: 0;
  word-break: break-word;
}
.feedback-toast-close {
  background: transparent;
  border: none;
  color: inherit;
  opacity: 0.8;
  font-size: 1.2rem;
  line-height: 1;
  cursor: pointer;
  padding: 0 2px;
}
.feedback-toast-close:hover {
  opacity: 1;
}
@media (max-width: 640px) {
  .feedback-confirm-actions {
    flex-direction: column-reverse;
  }
  .btn-fb-cancel,
  .btn-fb-confirm {
    width: 100%;
    min-height: 44px;
  }
  .feedback-toast-stack {
    left: 12px;
    right: 12px;
    bottom: calc(var(--bottom-tab-height) + env(safe-area-inset-bottom, 0px) + 12px);
    max-width: none;
  }
}
</style>
