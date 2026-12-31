<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuth } from '@/stores/auth'
import { useNotifications } from '@/stores/notifications'
import { useI18n } from '@/i18n'
import CountryFlag from '@/components/CountryFlag.vue'
import { api } from '@/api/client'
import { SKI_AVATAR_PRESETS } from '@/utils/skiAvatars'

const auth = useAuth()
const route = useRoute()
const router = useRouter()
const { locale, locales, setLocale, t, bcp47Locale, formatLocaleDate } = useI18n()
const {
  notifications: notifHistory,
  unreadCount: notifUnreadCount,
  lastDraftEvent,
  isLoadingNotifs,
  fetchNotifications,
  markAsRead,
  markAllAsRead,
} = useNotifications()

type ProfileTab = 'edit' | 'esm' | 'plan' | 'notifications' | 'messages'
const validTabs: ProfileTab[] = ['edit', 'esm', 'plan', 'notifications', 'messages']
const normalizeProfileTab = (raw: unknown): ProfileTab => {
  if (raw === 'package') return 'plan'
  if (raw === 'esm' && !auth.hasEsm.value) return 'edit'
  if (typeof raw === 'string' && validTabs.includes(raw as ProfileTab)) return raw as ProfileTab
  return 'edit'
}
const activeProfileTab = ref<ProfileTab>(normalizeProfileTab(route.query.tab))

const setProfileTab = (tab: ProfileTab) => {
  activeProfileTab.value = tab
  router.replace({ path: '/profile', query: tab === 'edit' ? {} : { tab } })
}

watch(
  () => route.query.tab,
  (newTab) => {
    activeProfileTab.value = normalizeProfileTab(newTab)
  }
)

// Stan edycji formularza
const nameInput = ref('')
const avatarInput = ref('')
const activeAvatarTab = ref<'presets' | 'url' | 'upload'>('presets')

const isSaving = ref(false)
const successMsg = ref('')
const errorMsg = ref('')

// Predefiniowane style awatarów
const avatarStyles = [
  { id: 'bottts', name: 'Roboty' },
  { id: 'avataaars', name: 'Postacie' },
  { id: 'identicon', name: 'Wzory' },
  { id: 'thumbs', name: 'Emotikony' },
  { id: 'lorelei', name: 'Ilustracje' }
]
const selectedStyle = ref('bottts')
const randomSeed = ref('')

const avatarPreviewSeeds = ['s1', 's2', 's3', 's4', 's5', 's6']

const getAvatarUrl = (styleId: string, seed: string) =>
  `https://api.dicebear.com/7.x/${styleId}/svg?seed=${encodeURIComponent(seed)}`

const rollRandomSeed = () => {
  randomSeed.value = Math.random().toString(36).substring(2, 9)
  avatarInput.value = getAvatarUrl(selectedStyle.value, randomSeed.value)
}

const selectAvatarSeed = (seed: string) => {
  randomSeed.value = seed
  avatarInput.value = getAvatarUrl(selectedStyle.value, seed)
}

const selectSkiAvatar = (src: string) => {
  avatarInput.value = src
}

const selectStyle = (styleId: string) => {
  selectedStyle.value = styleId
  const seed = randomSeed.value || auth.user.value?.email || 'skijump'
  avatarInput.value = getAvatarUrl(styleId, seed)
}

// Obsługa wgrywania pliku
const handleFileUpload = (event: Event) => {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return

  if (!file.type.startsWith('image/')) {
    errorMsg.value = t('profile.errInvalidImg')
    return
  }

  if (file.size > 1024 * 1024) {
    errorMsg.value = t('profile.errMaxSize')
    return
  }

  errorMsg.value = ''
  const reader = new FileReader()
  reader.onload = (e) => {
    avatarInput.value = e.target?.result as string
  }
  reader.readAsDataURL(file)
}

const resetToDefault = () => {
  const defaultSeed = auth.user.value?.email || 'default'
  avatarInput.value = `https://api.dicebear.com/7.x/identicon/svg?seed=${defaultSeed}`
}

// Inicjalizacja danych z aktualnego profilu
const initProfileData = () => {
  if (auth.user.value) {
    nameInput.value = auth.user.value.name || ''
    avatarInput.value = auth.user.value.picture || ''
  }
}

onMounted(() => {
  initProfileData()
  if (!randomSeed.value) {
    const emailPrefix = auth.user.value?.email ? auth.user.value.email.split('@')[0] : ''
    randomSeed.value = emailPrefix || 'skijump'
  }
  if (auth.hasEsm.value) {
    loadEsmStatus()
  }
  fetchNotifications(100)
  loadSupportThread(activeProfileTab.value === 'messages')
})

watch(activeProfileTab, (tab) => {
  if (tab === 'messages') {
    loadSupportThread(true)
  }
})

watch(lastDraftEvent, (ev) => {
  if (ev && ev.event === 'notification') {
    loadSupportThread(activeProfileTab.value === 'messages')
  }
})

// --- KOMUNIKATOR Z ADMINISTRATOREM ---
const supportThread = ref<any>(null)
const supportMessages = computed(() => supportThread.value?.messages || [])
const supportUnreadUser = computed(() => Number(supportThread.value?.unread_by_user || 0))
const isLoadingSupport = ref(false)
const isSendingSupportMsg = ref(false)
const supportReplyText = ref('')
const supportReplyError = ref('')

const loadSupportThread = async (markRead = false) => {
  if (!auth.isAuthenticated.value) return
  isLoadingSupport.value = true
  try {
    supportThread.value = await api.get<any>(`/support/my-thread?mark_read=${markRead ? 'true' : 'false'}`)
  } catch {
    // cichy fallback
  } finally {
    isLoadingSupport.value = false
  }
}

const sendSupportReply = async () => {
  const clean = supportReplyText.value.trim()
  if (!clean || isSendingSupportMsg.value) return
  isSendingSupportMsg.value = true
  supportReplyError.value = ''
  try {
    supportThread.value = await api.post<any>('/support/messages', { message: clean })
    supportReplyText.value = ''
  } catch (e: any) {
    supportReplyError.value = e?.message || t('profile.errSendMsg')
  } finally {
    isSendingSupportMsg.value = false
  }
}

const openHistoryNotification = async (n: any) => {
  if (!n.is_read) {
    await markAsRead(n.id)
  }
  router.push(n.link || '/draft')
}

// --- INTEGRACJA ESM MANAGER + ZNAJOMI FANTASKI ---
const esmStatus = ref<any>(null)
const isLoadingEsm = ref(false)
const isSyncingEsm = ref(false)
const esmSuccessMsg = ref('')
const esmErrorMsg = ref('')

const directoryQuery = ref('')
const directoryResults = ref<any[]>([])
const directorySearched = ref(false)
const isLoadingDirectory = ref(false)
const friendActionUserId = ref<string | null>(null)

const loadEsmStatus = async () => {
  if (!auth.isAuthenticated.value) return
  isLoadingEsm.value = true
  try {
    esmStatus.value = await api.get<any>('/esm/status')
  } catch (e: any) {
    console.warn('Nie udało się pobrać statusu ESM:', e)
  } finally {
    isLoadingEsm.value = false
  }
}

const syncEsmNow = async () => {
  esmErrorMsg.value = ''
  esmSuccessMsg.value = ''
  isSyncingEsm.value = true
  try {
    const data = await api.post<any>('/esm/sync', {})
    esmStatus.value = data
    esmSuccessMsg.value = data.message || t('profile.okSync')
    if (directoryQuery.value.trim().length >= 2) {
      await searchDirectory()
    }
  } catch (e: any) {
    esmErrorMsg.value = e.message || t('profile.errSync')
  } finally {
    isSyncingEsm.value = false
  }
}

const searchDirectory = async () => {
  if (!auth.isAuthenticated.value) return
  const clean = directoryQuery.value.trim()
  if (clean.length < 2) {
    directoryResults.value = []
    directorySearched.value = false
    return
  }
  isLoadingDirectory.value = true
  directorySearched.value = true
  try {
    const q = encodeURIComponent(clean)
    directoryResults.value = await api.get<any[]>(`/esm/friends/directory?q=${q}`)
  } catch (e: any) {
    console.warn('Błąd wyszukiwania graczy:', e)
  } finally {
    isLoadingDirectory.value = false
  }
}

const sendFriendRequest = async (targetUserId: string) => {
  esmErrorMsg.value = ''
  esmSuccessMsg.value = ''
  friendActionUserId.value = targetUserId
  try {
    const data = await api.post<any>(`/esm/friends/request/${encodeURIComponent(targetUserId)}`, {})
    esmStatus.value = data
    esmSuccessMsg.value = data.message || t('profile.okInviteSent')
    if (directoryQuery.value.trim().length >= 2) await searchDirectory()
  } catch (e: any) {
    esmErrorMsg.value = e.message || t('profile.errInviteSent')
  } finally {
    friendActionUserId.value = null
  }
}

const acceptFriendRequest = async (requesterUserId: string) => {
  esmErrorMsg.value = ''
  esmSuccessMsg.value = ''
  friendActionUserId.value = requesterUserId
  try {
    const data = await api.post<any>(`/esm/friends/accept/${encodeURIComponent(requesterUserId)}`, {})
    esmStatus.value = data
    esmSuccessMsg.value = data.message || t('profile.okInviteAccepted')
    if (directoryQuery.value.trim().length >= 2) await searchDirectory()
  } catch (e: any) {
    esmErrorMsg.value = e.message || t('profile.errInviteAccepted')
  } finally {
    friendActionUserId.value = null
  }
}

const rejectFriendRequest = async (requesterUserId: string) => {
  esmErrorMsg.value = ''
  friendActionUserId.value = requesterUserId
  try {
    const data = await api.post<any>(`/esm/friends/reject/${encodeURIComponent(requesterUserId)}`, {})
    esmStatus.value = data
    if (directoryQuery.value.trim().length >= 2) await searchDirectory()
  } catch (e: any) {
    esmErrorMsg.value = e.message || t('profile.errInviteRejected')
  } finally {
    friendActionUserId.value = null
  }
}

const cancelFriendRequest = async (targetUserId: string) => {
  esmErrorMsg.value = ''
  friendActionUserId.value = targetUserId
  try {
    const data = await api.delete<any>(`/esm/friends/request/${encodeURIComponent(targetUserId)}`)
    esmStatus.value = data
    if (directoryQuery.value.trim().length >= 2) await searchDirectory()
  } catch (e: any) {
    esmErrorMsg.value = e.message || t('profile.errInviteCanceled')
  } finally {
    friendActionUserId.value = null
  }
}

const removeFantaskiFriend = async (friendUserId: string) => {
  if (!confirm(t('profile.confirmRemoveFriend'))) return
  esmErrorMsg.value = ''
  friendActionUserId.value = friendUserId
  try {
    const data = await api.delete<any>(`/esm/friends/${encodeURIComponent(friendUserId)}`)
    esmStatus.value = data
    esmSuccessMsg.value = data.message || t('profile.okFriendRemoved')
    if (directoryQuery.value.trim().length >= 2) await searchDirectory()
  } catch (e: any) {
    esmErrorMsg.value = e.message || t('profile.errFriendRemoved')
  } finally {
    friendActionUserId.value = null
  }
}

// Wykrywanie zmian
const hasChanges = computed(() => {
  const currentName = auth.user.value?.name || ''
  const currentPic = auth.user.value?.picture || ''
  return nameInput.value.trim() !== currentName || avatarInput.value.trim() !== currentPic
})

// Zapisanie zmian
const handleSave = async () => {
  errorMsg.value = ''
  successMsg.value = ''

  const trimmedName = nameInput.value.trim()
  if (trimmedName.length < 2 || trimmedName.length > 60) {
    errorMsg.value = t('profile.errNameLen')
    return
  }

  isSaving.value = true
  try {
    await auth.updateProfile({
      name: trimmedName,
      picture: avatarInput.value.trim()
    })
    successMsg.value = t('profile.okSaved')
    setTimeout(() => {
      successMsg.value = ''
    }, 4000)
  } catch (err: any) {
    errorMsg.value = err.message || t('profile.errSave')
  } finally {
    isSaving.value = false
  }
}

const getRoleBadgeLabel = (role?: string) => {
  if (role === 'ADMIN') return t('profile.roleAdmin')
  if (role === 'USER_PRO') return t('auth.roleProFull')
  return t('auth.roleBasicFull')
}

const getRoleClass = (role?: string) => {
  if (role === 'ADMIN') return 'role-admin'
  if (role === 'USER_PRO') return 'role-pro'
  return 'role-free'
}

const formatDate = (isoString?: string) => {
  if (!isoString) return t('common.noData')
  try {
    const d = new Date(isoString)
    return d.toLocaleDateString(bcp47Locale.value, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    })
  } catch {
    return isoString
  }
}
</script>

<template>
  <div class="profile-page">
    <div class="profile-container">
      <!-- HEADER PROFILU (HERO CARD) -->
      <div class="profile-hero-card">
        <div class="hero-left">
          <div class="avatar-wrapper">
            <img
              v-if="avatarInput || auth.user.value?.picture"
              :src="avatarInput || auth.user.value?.picture"
              class="profile-avatar-large"
              alt="Avatar"
              @error="avatarInput = ''"
            />
            <div v-else class="avatar-fallback-large">👤</div>
          </div>
          <div class="hero-details">
            <div class="hero-title-row">
              <h1 class="user-display-name">{{ nameInput || auth.user.value?.name }}</h1>
              <span class="role-pill" :class="getRoleClass(auth.user.value?.role)">
                {{ getRoleBadgeLabel(auth.user.value?.role) }}
              </span>
            </div>
            <p class="user-email">✉️ {{ auth.user.value?.email }}</p>
            <div class="hero-meta-row">
              <span>{{ t('profile.memberSince') }} <strong>{{ formatDate(auth.user.value?.created_at) }}</strong></span>
              <span class="meta-dot">&bull;</span>
              <span>{{ t('profile.lastLoginLabel') }} <strong>{{ formatDate(auth.user.value?.last_login) }}</strong></span>
            </div>
          </div>
        </div>
      </div>

      <!-- KOMUNIKATY O BŁĘDACH I SUKCESIE -->
      <div v-if="successMsg" class="alert-box success">
        <span>✅</span> {{ successMsg }}
      </div>
      <div v-if="errorMsg" class="alert-box error">
        <span>⚠️</span> {{ errorMsg }}
      </div>

      <!-- ZAKŁADKI PROFILU -->
      <div class="profile-tabs-bar" role="tablist" :aria-label="t('profile.tabsAria')">
        <button
          type="button"
          role="tab"
          :aria-selected="activeProfileTab === 'edit'"
          class="profile-tab-btn"
          :class="{ active: activeProfileTab === 'edit' }"
          @click="setProfileTab('edit')"
        >
          <span>{{ t('profile.tabEdit') }}</span>
        </button>
        <button
          v-if="auth.hasEsm.value"
          type="button"
          role="tab"
          :aria-selected="activeProfileTab === 'esm'"
          class="profile-tab-btn"
          :class="{ active: activeProfileTab === 'esm' }"
          @click="setProfileTab('esm')"
        >
          <span>{{ t('profile.tabEsm') }}</span>
          <span v-if="esmStatus?.incoming_requests?.length" class="profile-tab-badge">
            {{ esmStatus.incoming_requests.length }}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeProfileTab === 'plan'"
          class="profile-tab-btn"
          :class="{ active: activeProfileTab === 'plan' }"
          @click="setProfileTab('plan')"
        >
          <span>{{ t('profile.tabPlan') }}</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeProfileTab === 'notifications'"
          class="profile-tab-btn"
          :class="{ active: activeProfileTab === 'notifications' }"
          @click="setProfileTab('notifications')"
        >
          <span>{{ t('profile.tabNotifications') }}</span>
          <span v-if="notifUnreadCount > 0" class="profile-tab-badge">{{ notifUnreadCount }}</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeProfileTab === 'messages'"
          class="profile-tab-btn"
          :class="{ active: activeProfileTab === 'messages' }"
          @click="setProfileTab('messages')"
        >
          <span>{{ t('profile.tabMessages') }}</span>
          <span v-if="supportUnreadUser > 0" class="profile-tab-badge">{{ supportUnreadUser }}</span>
        </button>
      </div>

      <!-- ZAKŁADKA 1: EDYCJA PROFILU -->
      <div v-if="activeProfileTab === 'edit'" class="profile-tab-panel">
        <div class="card edit-card">
          <div class="card-header">
            <h3>{{ t('profile.editHeaderTitle') }}</h3>
            <p class="subtitle">{{ t('profile.editSub') }}</p>
          </div>

          <div class="card-body">
            <!-- 1. IMIĘ / PSEUDONIM -->
            <div class="form-group">
              <label for="displayName" class="field-label">{{ t('profile.displayNameLabel') }}</label>
              <input
                id="displayName"
                v-model="nameInput"
                type="text"
                class="form-input"
                :placeholder="t('profile.displayNamePh')"
                maxlength="60"
              />
              <span class="field-hint">{{ t('profile.displayNameHint') }}</span>
            </div>

            <!-- WYBÓR JĘZYKA INTERFEJSU -->
            <div class="form-group">
              <label class="field-label">{{ t('profile.langLabel') }}</label>
              <div class="profile-lang-grid">
                <button
                  v-for="loc in locales"
                  :key="'plang_' + loc.code"
                  type="button"
                  class="profile-lang-btn"
                  :class="{ active: locale === loc.code }"
                  @click="setLocale(loc.code)"
                >
                  <span>{{ loc.flag }}</span>
                  <span>{{ loc.nativeName }}</span>
                </button>
              </div>
            </div>

            <!-- 2. ZARZĄDZANIE AWATAREM -->
            <div class="avatar-section">
              <label class="field-label">{{ t('profile.avatarSection') }}</label>
              
              <!-- Zakładki wyboru avatara -->
              <div class="avatar-tabs">
                <button
                  type="button"
                  class="avatar-tab-btn"
                  :class="{ active: activeAvatarTab === 'presets' }"
                  @click="activeAvatarTab = 'presets'"
                >
                  {{ t('profile.avatarGen') }}
                </button>
                <button
                  type="button"
                  class="avatar-tab-btn"
                  :class="{ active: activeAvatarTab === 'upload' }"
                  @click="activeAvatarTab = 'upload'"
                >
                  {{ t('profile.avatarUpload') }}
                </button>
                <button
                  type="button"
                  class="avatar-tab-btn"
                  :class="{ active: activeAvatarTab === 'url' }"
                  @click="activeAvatarTab = 'url'"
                >
                  {{ t('profile.avatarUrl') }}
                </button>
              </div>

              <!-- OPCJA 1: GENERATOR -->
              <div v-if="activeAvatarTab === 'presets'" class="tab-pane">
                <div class="avatar-preview-strip">
                  <img
                    v-if="avatarInput || auth.user.value?.picture"
                    :src="avatarInput || auth.user.value?.picture"
                    class="avatar-preview-crisp"
                    :alt="t('profile.avatarPreviewAlt')"
                  />
                  <div v-else class="avatar-preview-fallback">👤</div>
                  <div class="avatar-preview-actions">
                    <button type="button" class="btn-secondary" @click="rollRandomSeed">
                      {{ t('profile.avatarRandom') }}
                    </button>
                    <button type="button" class="btn-secondary" @click="resetToDefault">
                      {{ t('profile.avatarDefault') }}
                    </button>
                  </div>
                </div>

                <div class="themes-selector">
                  <div class="avatar-group-label">{{ t('profile.avatarGroupSki') }}</div>
                  <div class="avatar-thumbs-grid">
                    <button
                      v-for="av in SKI_AVATAR_PRESETS"
                      :key="av.id"
                      type="button"
                      class="avatar-thumb-btn avatar-thumb-ski"
                      :class="{ active: avatarInput === av.src }"
                      :title="t(av.labelKey)"
                      :aria-label="t(av.labelKey)"
                      @click="selectSkiAvatar(av.src)"
                    >
                      <img :src="av.src" :alt="t(av.labelKey)" class="avatar-thumb-img" />
                    </button>
                  </div>

                  <div class="avatar-group-label">{{ t('profile.avatarGroupClassic') }}</div>
                  <div class="avatar-thumbs-grid">
                    <button
                      v-for="seed in avatarPreviewSeeds"
                      :key="seed"
                      type="button"
                      class="avatar-thumb-btn"
                      :class="{ active: avatarInput === getAvatarUrl(selectedStyle, seed) }"
                      @click="selectAvatarSeed(seed)"
                    >
                      <img :src="getAvatarUrl(selectedStyle, seed)" :alt="t('profile.avatarPreviewAlt')" class="avatar-thumb-img" />
                    </button>
                  </div>
                </div>
              </div>

              <!-- OPCJA 2: UPLOAD Z DYSKU -->
              <div v-if="activeAvatarTab === 'upload'" class="tab-pane">
                <div class="upload-dropzone">
                  <label for="avatarUploadInput" class="upload-label">
                    <span class="upload-icon">📤</span>
                    <strong>{{ t('profile.uploadClick') }}</strong>
                    <small>{{ t('profile.uploadTypes') }}</small>
                  </label>
                  <input
                    id="avatarUploadInput"
                    type="file"
                    accept="image/*"
                    class="file-input-hidden"
                    @change="handleFileUpload"
                  />
                </div>
              </div>

              <!-- OPCJA 3: WŁASNY URL -->
              <div v-if="activeAvatarTab === 'url'" class="tab-pane">
                <input
                  v-model="avatarInput"
                  type="url"
                  class="form-input"
                  :placeholder="t('profile.urlPh')"
                />
                <span class="field-hint">{{ t('profile.urlHint') }}</span>
              </div>
            </div>

            <!-- PRZYCISKI AKCJI -->
            <div class="form-actions">
              <button
                type="button"
                class="btn-primary"
                :disabled="isSaving || !hasChanges"
                @click="handleSave"
              >
                <span v-if="isSaving">{{ t('profile.savingBtn') }}</span>
                <span v-else>{{ t('profile.saveBtn') }}</span>
              </button>
              <button
                type="button"
                class="btn-cancel"
                :disabled="isSaving || !hasChanges"
                @click="initProfileData"
              >
                {{ t('profile.resetChanges') }}
              </button>
            </div>
          </div>
        </div>

      </div>

      <!-- ZAKŁADKA 3: KARTA INFORMACJI O PLANIE I PAKIETACH -->
      <div v-if="activeProfileTab === 'plan'" class="profile-tab-panel">
        <div class="card info-card">
          <div class="card-header">
            <h3>{{ t('profile.planTitle') }}</h3>
            <p class="subtitle">{{ t('profile.planSub') }}</p>
          </div>

          <div class="card-body">
            <div class="plan-summary-box" :class="getRoleClass(auth.user.value?.role)">
              <div class="plan-badge-large">{{ getRoleBadgeLabel(auth.user.value?.role) }}</div>
              <h4>{{ auth.user.value?.role === 'ADMIN' ? t('profile.roleAdmin') : auth.user.value?.role === 'USER_PRO' ? t('auth.roleProFull') : t('auth.roleBasicFull') }}</h4>
              <p class="plan-desc">
                {{ auth.user.value?.role === 'ADMIN' ? t('profile.roleAdminDesc') : auth.user.value?.role === 'USER_PRO' ? t('profile.roleProDesc') : t('profile.roleFreeDesc') }}
              </p>
            </div>

            <div class="features-checklist">
              <h5>{{ t('profile.modulesTitle') }}</h5>
              <ul>
                <li class="feature-active">{{ t('profile.modDb') }}</li>
                <li :class="auth.isAuthenticated.value ? 'feature-active' : 'feature-inactive'">
                  {{ auth.isAuthenticated.value ? '✓' : '🔒' }} {{ t('nav.draft') }}
                  <span v-if="!auth.isPro.value" class="tag-sm">(max 1)</span>
                </li>
                <li :class="auth.isAuthenticated.value ? 'feature-active' : 'feature-inactive'">
                  {{ auth.isAuthenticated.value ? '✓' : '🔒' }} {{ t('profile.modStats') }}
                  <span v-if="!auth.isPro.value" class="tag-sm">{{ t('profile.modFreeLimit') }}</span>
                </li>
                <li :class="auth.isPro.value ? 'feature-active' : 'feature-inactive'">
                  {{ auth.isPro.value ? '✓' : '🔒' }} {{ t('profile.modPred') }}
                </li>
                <li v-if="auth.isAdmin.value" class="feature-active">
                  {{ t('profile.modAdmin') }}
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>

      <!-- ZAKŁADKA 2: KARTA INTEGRACJI Z ESM MANAGER I ZNAJOMYCH FANTASKI -->
      <div v-if="auth.hasEsm.value && activeProfileTab === 'esm'" class="card esm-card">
        <div class="card-header esm-header-row">
          <div>
            <h3>{{ t('profile.esmTitle') }}</h3>
            <p class="subtitle">
              {{ t('profile.esmSub') }}
            </p>
          </div>
          <div class="esm-header-actions">
            <span v-if="esmStatus?.connected" class="esm-connected-pill">✅ esmManager</span>
            <span v-else class="esm-pending-pill">⏳ Admin</span>
            <button
              v-if="esmStatus?.connected || esmStatus?.friends?.length"
              type="button"
              class="btn-esm-sync"
              :disabled="isSyncingEsm"
              @click="syncEsmNow"
            >
              {{ isSyncingEsm ? t('profile.esmSyncing') : t('profile.esmSyncBtn') }}
            </button>
          </div>
        </div>

        <div class="card-body">
          <div v-if="esmSuccessMsg" class="alert-box success"><span>✅</span> {{ esmSuccessMsg }}</div>
          <div v-if="esmErrorMsg" class="alert-box error"><span>⚠️</span> {{ esmErrorMsg }}</div>

          <!-- Informacja gdy admin jeszcze nie przypisał ESM Team ID -->
          <div v-if="!esmStatus?.connected" class="esm-unlinked-box">
            <div class="esm-unlinked-text">
              <strong>{{ t('profile.esmNotLinked') }}</strong>
              <p>
                {{ t('profile.esmNotLinkedP1') }}
                {{ t('profile.esmNotLinkedP2') }}
              </p>
            </div>
            <RouterLink v-if="auth.isAdmin.value" to="/admin" class="btn-esm-sync">
              🛠️ {{ t('nav.admin') }} →
            </RouterLink>
          </div>

          <!-- Podgląd zsynchronizowanego składu użytkownika -->
          <div v-if="esmStatus?.my_team" class="esm-team-preview">
            <div class="esm-team-meta">
              <div>
                <h4>{{ t('profile.esmMyTeam') }}: {{ esmStatus.my_team.team_name }}</h4>
                <small class="field-hint">
                  {{ t('profile.esmTeamId') }}: <code>{{ esmStatus.team_id }}</code> • {{ t('profile.esmLastSync') }}: {{ formatDate(esmStatus.last_synced_at) }}
                </small>
              </div>
              <div class="esm-team-pills">
                <span v-if="esmStatus.my_team.value != null" class="esm-stat-chip">{{ t('profile.esmValueChip') }}: {{ esmStatus.my_team.value }}</span>
                <span class="esm-stat-chip">ESM: {{ esmStatus.my_team.total_points }} {{ t('common.pts') }}</span>
              </div>
            </div>

            <div class="esm-squad-columns">
              <div class="esm-squad-group">
                <h5>{{ t('profile.esmStartersHeading', { count: esmStatus.my_team.starters?.length || 0 }) }}</h5>
                <div class="esm-player-list">
                  <div v-for="p in esmStatus.my_team.starters" :key="p.esm_id || p.esm_fullname" class="esm-player-chip">
                    <CountryFlag :code="p.country" size="xs" />
                    <span class="esm-p-name">{{ p.fis_name || p.esm_fullname }}</span>
                    <span v-if="p.price != null" class="esm-p-price">{{ Number(p.price).toFixed(1) }}</span>
                  </div>
                </div>
              </div>
              <div class="esm-squad-group">
                <h5>{{ t('profile.esmBenchHeading', { count: esmStatus.my_team.bench?.length || 0 }) }}</h5>
                <div class="esm-player-list">
                  <div v-for="p in esmStatus.my_team.bench" :key="p.esm_id || p.esm_fullname" class="esm-player-chip bench">
                    <CountryFlag :code="p.country" size="xs" />
                    <span class="esm-p-name">{{ p.fis_name || p.esm_fullname }}</span>
                    <span v-if="p.price != null" class="esm-p-price">{{ Number(p.price).toFixed(1) }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- SEKCJA ZNAJOMYCH WEWNĄTRZ FANTASKI -->
          <div class="esm-friends-section">
            <div class="esm-friends-header">
              <h5>{{ t('profile.esmFriendsTitle') }} ({{ esmStatus?.friends?.length || 0 }})</h5>
              <small class="field-hint">
                {{ t('profile.esmFriendsSub') }}
              </small>
            </div>

            <!-- Otrzymane zaproszenia -->
            <div v-if="esmStatus?.incoming_requests?.length" class="esm-req-block">
              <h6 class="esm-sub-heading">{{ t('profile.esmIncoming', { count: esmStatus.incoming_requests.length }) }}</h6>
              <div class="esm-req-list">
                <div v-for="req in esmStatus.incoming_requests" :key="req.user_id" class="esm-req-card incoming">
                  <div class="esm-user-ident">
                    <img v-if="req.picture" :src="req.picture" class="esm-mini-avatar" alt="Avatar" />
                    <div>
                      <strong>{{ req.name }}</strong>
                      <small class="field-hint">{{ t('profile.esmTeamLabel') }}: {{ req.team_name }}</small>
                    </div>
                  </div>
                  <div class="esm-req-actions">
                    <button
                      type="button"
                      class="btn-req-accept"
                      :disabled="friendActionUserId === req.user_id"
                      @click="acceptFriendRequest(req.user_id)"
                    >
                      {{ t('profile.esmAccept') }}
                    </button>
                    <button
                      type="button"
                      class="btn-req-reject"
                      :disabled="friendActionUserId === req.user_id"
                      @click="rejectFriendRequest(req.user_id)"
                    >
                      {{ t('profile.esmReject') }}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <!-- Wysłane zaproszenia -->
            <div v-if="esmStatus?.outgoing_requests?.length" class="esm-req-block">
              <h6 class="esm-sub-heading">{{ t('profile.esmOutgoing', { count: esmStatus.outgoing_requests.length }) }}</h6>
              <div class="esm-req-list">
                <div v-for="req in esmStatus.outgoing_requests" :key="req.user_id" class="esm-req-card">
                  <div class="esm-user-ident">
                    <img v-if="req.picture" :src="req.picture" class="esm-mini-avatar" alt="Avatar" />
                    <div>
                      <strong>{{ req.name }}</strong>
                      <small class="field-hint">{{ t('profile.esmTeamLabel') }}: {{ req.team_name }}</small>
                    </div>
                  </div>
                  <button
                    type="button"
                    class="btn-req-reject"
                    :disabled="friendActionUserId === req.user_id"
                    @click="cancelFriendRequest(req.user_id)"
                  >
                    {{ t('profile.esmCancelInv') }}
                  </button>
                </div>
              </div>
            </div>

            <!-- Zaakceptowani znajomi + składy -->
            <div v-if="esmStatus?.friends?.length" class="esm-friends-grid">
              <div v-for="fr in esmStatus.friends" :key="fr.user_id || fr.id" class="esm-friend-card">
                <div class="esm-friend-top">
                  <div class="esm-user-ident">
                    <img v-if="fr.picture" :src="fr.picture" class="esm-mini-avatar" alt="Avatar" />
                    <div>
                      <strong>{{ fr.display_name }}</strong>
                      <small v-if="fr.team_name" class="field-hint"> ({{ fr.team_name }})</small>
                    </div>
                  </div>
                  <button
                    type="button"
                    class="btn-text"
                    :disabled="friendActionUserId === (fr.user_id || fr.id)"
                    @click="removeFantaskiFriend(fr.user_id || fr.id)"
                    :title="t('profile.esmRemoveFriendTitle')"
                  >
                    ✕
                  </button>
                </div>
                <div class="esm-friend-players" v-if="fr.starters?.length">
                  <span v-for="p in fr.starters" :key="p.esm_id || p.esm_fullname" class="esm-mini-tag">
                    ⭐ {{ p.fis_name || p.esm_fullname }}
                  </span>
                </div>
                <small v-else class="field-hint">{{ t('profile.esmNoSyncFriend') }}</small>
              </div>
            </div>

            <!-- Wyszukiwarka graczy FantaSKI -->
            <div class="esm-directory-box">
              <h6 class="esm-sub-heading">{{ t('profile.esmFindTitle') }}</h6>
              <div class="esm-directory-search">
                <input
                  v-model="directoryQuery"
                  type="text"
                  class="form-input"
                  :placeholder="t('profile.esmFindPh')"
                  @keyup.enter="searchDirectory"
                />
                <button
                  type="button"
                  class="btn-esm-sync"
                  :disabled="isLoadingDirectory || directoryQuery.trim().length < 2"
                  @click="searchDirectory"
                >
                  {{ isLoadingDirectory ? t('common.loading') : t('profile.esmFindBtn') }}
                </button>
              </div>

              <div v-if="directoryResults.length" class="esm-directory-list">
                <div v-for="player in directoryResults" :key="player.user_id" class="esm-dir-item">
                  <div class="esm-user-ident">
                    <img v-if="player.picture" :src="player.picture" class="esm-mini-avatar" alt="Avatar" />
                    <div>
                      <strong>{{ player.name }}</strong>
                      <small class="field-hint">
                        {{ t('profile.esmTeamLabel') }}: {{ player.team_name }}
                        <template v-if="player.value != null"> • {{ player.value }} {{ t('common.mln') }}</template>
                      </small>
                    </div>
                  </div>
                  <div>
                    <span v-if="player.relation === 'friend'" class="esm-rel-pill friend">{{ t('profile.esmFriendPill') }}</span>
                    <button
                      v-else-if="player.relation === 'incoming'"
                      type="button"
                      class="btn-req-accept"
                      :disabled="friendActionUserId === player.user_id"
                      @click="acceptFriendRequest(player.user_id)"
                    >
                      {{ t('profile.esmAccept') }}
                    </button>
                    <button
                      v-else-if="player.relation === 'outgoing'"
                      type="button"
                      class="btn-req-reject"
                      :disabled="friendActionUserId === player.user_id"
                      @click="cancelFriendRequest(player.user_id)"
                    >
                      {{ t('profile.esmSentPill') }}
                    </button>
                    <button
                      v-else
                      type="button"
                      class="btn-esm-sync"
                      :disabled="friendActionUserId === player.user_id"
                      @click="sendFriendRequest(player.user_id)"
                    >
                      {{ t('profile.esmSendInvite') }}
                    </button>
                  </div>
                </div>
              </div>
              <small v-else-if="directorySearched && !isLoadingDirectory" class="field-hint">
                {{ t('profile.esmSearchEmpty') }}
              </small>
              <small v-else-if="!isLoadingDirectory" class="field-hint">
                {{ t('profile.esmSearchHint') }}
              </small>
            </div>
          </div>
        </div>
      </div>

      <!-- ZAKŁADKA 4: KARTA HISTORII POWIADOMIEŃ -->
      <div v-if="activeProfileTab === 'notifications'" class="card notif-history-card">
        <div class="card-header esm-header-row">
          <div>
            <h3>{{ t('profile.notifTitle', { count: notifHistory.length }) }}</h3>
            <p class="subtitle">
              {{ t('profile.notifSub') }}
            </p>
          </div>
          <div class="esm-header-actions">
            <button
              v-if="notifUnreadCount > 0"
              type="button"
              class="btn-esm-sync"
              @click="markAllAsRead"
            >
              ✓ {{ t('nav.markAllRead') }}
            </button>
            <button type="button" class="btn-secondary" :disabled="isLoadingNotifs" @click="fetchNotifications(100)">
              🔄 {{ t('common.refresh') }}
            </button>
          </div>
        </div>
        <div class="card-body">
          <div v-if="notifHistory.length === 0" class="field-hint">
            {{ t('profile.notifEmpty') }}
          </div>
          <div v-else class="notif-history-list">
            <div
              v-for="n in notifHistory"
              :key="n.id"
              class="notif-history-item"
              :class="{ unread: !n.is_read }"
            >
              <div class="notif-hist-main">
                <div class="notif-hist-top">
                  <span class="notif-hist-badge" :class="n.is_read ? 'read' : 'new'">
                    {{ n.is_read ? '✓' : '●' }}
                  </span>
                  <strong>{{ n.title }}</strong>
                  <small class="field-hint">{{ n.created_at ? new Date(n.created_at).toLocaleString(bcp47Locale) : '' }}</small>
                </div>
                <p class="notif-hist-msg">{{ n.message }}</p>
              </div>
              <button type="button" class="btn-esm-sync" @click="openHistoryNotification(n)">
                {{ t('profile.notifOpen') }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- ZAKŁADKA 5: WIADOMOŚCI DO ADMINISTRATORA -->
      <div v-if="activeProfileTab === 'messages'" class="card support-chat-card">
        <div class="card-header esm-header-row">
          <div>
            <h3>{{ t('profile.msgTitle') }}</h3>
            <p class="subtitle">{{ t('profile.msgSub') }}</p>
          </div>
          <button type="button" class="btn-secondary" :disabled="isLoadingSupport" @click="loadSupportThread(true)">
            🔄 {{ t('common.refresh') }}
          </button>
        </div>

        <div class="card-body">
          <div v-if="isLoadingSupport && supportMessages.length === 0" class="field-hint">
            {{ t('profile.msgLoading') }}
          </div>
          <div v-else-if="supportMessages.length === 0" class="field-hint">
            {{ t('profile.msgEmpty') }}
          </div>
          <div v-else class="support-messages-list">
            <div
              v-for="m in supportMessages"
              :key="m.id"
              class="support-bubble"
              :class="m.sender_role === 'ADMIN' ? 'bubble-admin' : 'bubble-user'"
            >
              <div class="sb-meta">
                <strong>{{ m.sender_role === 'ADMIN' ? t('profile.msgSenderAdmin') : t('profile.msgSenderYou') }}</strong>
                <span>{{ m.created_at ? new Date(m.created_at).toLocaleString(bcp47Locale, { dateStyle: 'short', timeStyle: 'short' }) : '' }}</span>
              </div>
              <div v-if="m.context" class="sb-ctx">{{ m.context }}</div>
              <p class="sb-text">{{ m.text }}</p>
            </div>
          </div>

          <form @submit.prevent="sendSupportReply" class="support-reply-form">
            <textarea
              v-model="supportReplyText"
              rows="3"
              maxlength="1500"
              class="form-input"
              :placeholder="t('profile.msgPh')"
            ></textarea>
            <div v-if="supportReplyError" class="alert-box error">{{ supportReplyError }}</div>
            <button type="submit" class="btn-primary" :disabled="isSendingSupportMsg || !supportReplyText.trim()">
              {{ isSendingSupportMsg ? t('common.sending') : t('profile.msgSend') }}
            </button>
          </form>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.profile-page {
  padding: 16px 16px 32px;
  min-height: calc(100vh - 70px);
}

.profile-container {
  max-width: 980px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* HERO HEADER (LEKKI, CZYSTY) */
.profile-hero-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  padding: 16px 20px;
}

.hero-left {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}

.avatar-wrapper {
  flex-shrink: 0;
}

.profile-avatar-large {
  width: 68px;
  height: 68px;
  border-radius: 50%;
  object-fit: cover;
  border: 2px solid var(--color-border-strong);
  background: var(--color-surface-subtle);
}

.avatar-fallback-large {
  width: 68px;
  height: 68px;
  border-radius: 50%;
  background: var(--color-surface-subtle);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 2rem;
  color: var(--color-text-muted);
  border: 2px solid var(--color-border);
}

.hero-details {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.hero-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.user-display-name {
  margin: 0;
  font-size: 1.35rem;
  font-weight: 700;
  color: var(--color-text);
  letter-spacing: -0.015em;
}

.role-pill {
  font-size: 0.7rem;
  font-weight: 700;
  padding: 2px 9px;
  border-radius: 999px;
  letter-spacing: 0.04em;
}

.role-admin {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border: 1px solid var(--color-danger-border);
}

.role-pro {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}

.role-lite {
  background: var(--color-info-soft);
  color: var(--color-info-text);
  border: 1px solid var(--color-info-border);
}

.role-free {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
}

.user-email {
  margin: 0;
  font-size: 0.86rem;
  color: var(--color-text-muted);
}

.hero-meta-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.76rem;
  color: var(--color-text-muted);
  margin-top: 2px;
  flex-wrap: wrap;
}

.hero-meta-row strong {
  color: var(--color-text-secondary);
  font-weight: 600;
}

.meta-dot {
  color: var(--color-border-strong);
}

/* ZAKŁADKI PROFILU (CZYSTE PODKREŚLENIE) */
.profile-tabs-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 8px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  overflow-x: auto;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}

.profile-tabs-bar::-webkit-scrollbar {
  display: none;
}

.profile-tab-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 12px 14px;
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  transition: color 0.15s ease;
}

.profile-tab-btn:hover {
  color: var(--color-text);
}

.profile-tab-btn.active {
  color: var(--color-primary);
}

.profile-tab-btn.active::after {
  content: '';
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: 0;
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--color-primary);
}

.profile-tab-badge {
  background: var(--color-danger);
  color: #ffffff;
  font-size: 0.7rem;
  font-weight: 700;
  min-width: 17px;
  height: 17px;
  padding: 0 5px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.profile-tab-panel {
  width: 100%;
}

/* ALERTY */
.alert-box {
  padding: 10px 14px;
  border-radius: var(--radius-md);
  font-size: 0.86rem;
  display: flex;
  align-items: center;
  gap: 8px;
}

.alert-box.success {
  background: var(--color-success-soft);
  border: 1px solid var(--color-success-border);
  color: var(--color-success-text);
}

.alert-box.error {
  background: var(--color-danger-soft);
  border: 1px solid var(--color-danger-border);
  color: var(--color-danger-text);
}

/* KARTY (LEKKIE, BEZ CIĘŻKICH CIENI I RAMEK) */
.card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  box-shadow: none;
  overflow: hidden;
}

.card-header {
  padding: 16px 20px 12px;
  border-bottom: 1px solid var(--color-border-subtle);
}

.card-header h3 {
  margin: 0 0 3px 0;
  font-size: 1.06rem;
  font-weight: 700;
  color: var(--color-text);
}

.subtitle {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 0.82rem;
  line-height: 1.4;
}

.card-body {
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

/* FORMULARZE */
.form-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.field-label {
  font-size: 0.74rem;
  font-weight: 700;
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.form-input {
  width: 100%;
  padding: 9px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  font-size: 0.9rem;
  color: var(--color-text);
  background: var(--color-surface-subtle);
  box-sizing: border-box;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.form-input:focus {
  outline: none;
  border-color: var(--color-primary);
  background: var(--color-surface);
}

.field-hint {
  font-size: 0.76rem;
  color: var(--color-text-muted);
}

/* JĘZYK */
.profile-lang-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.profile-lang-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
}

.profile-lang-btn:hover {
  border-color: var(--color-border-strong);
  color: var(--color-text);
}

.profile-lang-btn.active {
  background: var(--color-primary-soft);
  border-color: var(--color-primary);
  color: var(--color-primary);
}

/* AVATAR TABS */
.avatar-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 14px;
  border-top: 1px solid var(--color-border-subtle);
}

.avatar-tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.avatar-tab-btn {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  padding: 7px 10px;
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--color-text-secondary);
  cursor: pointer;
  border-radius: var(--radius-md);
  text-align: center;
  white-space: nowrap;
  transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.themes-selector {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.avatar-group-label {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  margin-top: 2px;
}

.avatar-tab-btn:hover {
  color: var(--color-text);
  border-color: var(--color-border);
}

.avatar-tab-btn.active {
  background: var(--color-primary-soft);
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.tab-pane {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px 14px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
}

.avatar-preview-strip {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.avatar-preview-crisp {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  object-fit: cover;
  background: var(--color-surface);
  border: 2px solid var(--color-primary);
  flex-shrink: 0;
}

.avatar-preview-fallback {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  background: var(--color-border);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.4rem;
  flex-shrink: 0;
}

.avatar-preview-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.avatar-thumbs-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 8px;
}

.avatar-thumb-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 6px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.avatar-thumb-btn:hover {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
}

.avatar-thumb-btn.active {
  border: 2px solid var(--color-primary);
  background: var(--color-primary-soft);
}

.avatar-thumb-img {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  object-fit: cover;
  display: block;
}

.upload-dropzone {
  border: 1px dashed var(--color-border-strong);
  border-radius: var(--radius-md);
  padding: 20px 14px;
  text-align: center;
  background: var(--color-surface);
  cursor: pointer;
  transition: border-color 0.15s ease;
}

.upload-dropzone:hover {
  border-color: var(--color-primary);
}

.upload-label {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  cursor: pointer;
}

.upload-icon {
  font-size: 1.75rem;
}

.upload-label strong {
  font-size: 0.86rem;
  color: var(--color-text);
}

.upload-label small {
  font-size: 0.75rem;
  color: var(--color-text-muted);
}

.file-input-hidden {
  display: none;
}

/* PRZYCISKI */
.form-actions {
  display: flex;
  gap: 10px;
  padding-top: 8px;
  flex-wrap: wrap;
}

.btn-primary {
  background: var(--color-primary);
  color: #ffffff;
  border: none;
  padding: 9px 16px;
  border-radius: var(--radius-md);
  font-size: 0.86rem;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.btn-primary:hover:not(:disabled) {
  background: var(--color-primary-hover);
}

.btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-secondary {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.btn-secondary:hover:not(:disabled) {
  background: var(--color-surface-subtle);
  border-color: var(--color-border-strong);
}

.btn-cancel {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  padding: 9px 14px;
  border-radius: var(--radius-md);
  font-size: 0.84rem;
  font-weight: 600;
  cursor: pointer;
}

.btn-cancel:hover:not(:disabled) {
  background: var(--color-border);
}

.btn-cancel:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-text {
  background: none;
  border: none;
  color: var(--color-text-muted);
  font-size: 0.8rem;
  cursor: pointer;
  padding: 2px 6px;
}

.btn-text:hover {
  color: var(--color-danger);
}

/* PLAN BOX */
.plan-summary-box {
  border-radius: var(--radius-md);
  padding: 14px 16px;
  border: 1px solid var(--color-border-subtle);
  background: var(--color-surface-subtle);
}

.plan-summary-box h4 {
  margin: 4px 0;
  font-size: 1rem;
  font-weight: 700;
  color: var(--color-text);
}

.plan-desc {
  margin: 0;
  font-size: 0.82rem;
  line-height: 1.45;
  color: var(--color-text-secondary);
}

.plan-badge-large {
  display: inline-block;
  font-size: 0.7rem;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 4px;
  margin-bottom: 4px;
}

.features-checklist h5 {
  margin: 0 0 8px 0;
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--color-text-secondary);
}

.features-checklist ul {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 7px;
  font-size: 0.84rem;
}

.feature-active {
  color: var(--color-success-text);
  font-weight: 500;
}

.feature-inactive {
  color: var(--color-text-muted);
}

.tag-sm {
  font-size: 0.75rem;
  color: var(--color-text-muted);
  margin-left: 4px;
}

/* ESM MANAGER */
.esm-card {
  width: 100%;
}

.esm-header-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  flex-wrap: wrap;
}

.esm-header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.esm-connected-pill {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 700;
}

.esm-pending-pill {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
  border-radius: 999px;
  padding: 3px 9px;
  font-size: 0.75rem;
  font-weight: 700;
}

.btn-esm-sync {
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-info-border);
  background: var(--color-info-soft);
  color: var(--color-info-text);
  font-weight: 600;
  font-size: 0.8rem;
  cursor: pointer;
  white-space: nowrap;
  transition: filter 0.15s ease;
}

.btn-esm-sync:hover:not(:disabled) {
  filter: brightness(0.95);
}

.btn-esm-sync:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.esm-unlinked-box {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  background: var(--color-surface-subtle);
  border: 1px dashed var(--color-border-strong);
  border-radius: var(--radius-md);
  padding: 14px 16px;
}

.esm-unlinked-text strong {
  color: var(--color-text);
}

.esm-unlinked-text p {
  margin: 4px 0 0 0;
  font-size: 0.84rem;
  color: var(--color-text-muted);
  max-width: 720px;
}

.esm-team-preview {
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  border-radius: var(--radius-md);
  padding: 14px 16px;
}

.esm-team-meta {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}

.esm-team-meta h4 {
  margin: 0 0 2px 0;
  color: var(--color-text);
  font-size: 0.96rem;
}

.esm-team-pills {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.esm-stat-chip {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  color: var(--color-info-text);
  padding: 3px 9px;
  border-radius: var(--radius-sm);
  font-size: 0.78rem;
  font-weight: 700;
}

.esm-squad-columns {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}

.esm-squad-group h5 {
  margin: 0 0 7px 0;
  font-size: 0.8rem;
  color: var(--color-text-secondary);
}

.esm-player-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.esm-player-chip {
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  padding: 6px 10px;
  font-size: 0.82rem;
}

.esm-player-chip.bench {
  opacity: 0.88;
}

.esm-p-name {
  flex: 1;
  font-weight: 600;
  color: var(--color-text);
}

.esm-p-price {
  font-family: var(--font-mono);
  font-weight: 700;
  color: var(--color-primary);
}

.esm-friends-section {
  border-top: 1px solid var(--color-border-subtle);
  padding-top: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.esm-friends-header h5 {
  margin: 0 0 2px 0;
  font-size: 0.92rem;
  color: var(--color-text);
}

.esm-friends-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 10px;
}

.esm-friend-card {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  padding: 10px 12px;
}

.esm-friend-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
}

.esm-friend-players {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.esm-mini-tag {
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: 4px;
  padding: 2px 6px;
  font-size: 0.72rem;
  color: var(--color-text-secondary);
}

.esm-req-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.esm-sub-heading {
  margin: 0;
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--color-text-secondary);
}

.esm-req-list,
.esm-directory-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.esm-req-card,
.esm-dir-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  padding: 8px 12px;
}

.esm-req-card.incoming {
  border-color: var(--color-info-border);
  background: var(--color-info-soft);
}

.esm-user-ident {
  display: flex;
  align-items: center;
  gap: 10px;
}

.esm-user-ident > div {
  display: flex;
  flex-direction: column;
}

.esm-user-ident strong {
  color: var(--color-text);
  font-size: 0.86rem;
}

.esm-mini-avatar {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  object-fit: cover;
  border: 1px solid var(--color-border);
}

.esm-req-actions {
  display: flex;
  gap: 6px;
}

.btn-req-accept {
  border: 1px solid var(--color-success);
  background: var(--color-success);
  color: #ffffff;
  border-radius: var(--radius-sm);
  padding: 5px 10px;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
}

.btn-req-reject {
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text-secondary);
  border-radius: var(--radius-sm);
  padding: 5px 10px;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
}

.esm-directory-box {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.esm-directory-search {
  display: flex;
  gap: 8px;
}

.esm-rel-pill.friend {
  display: inline-block;
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 0.76rem;
  font-weight: 700;
}

/* POWIADOMIENIA */
.notif-history-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.notif-history-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border-subtle);
  background: var(--color-surface-subtle);
}

.notif-history-item.unread {
  border-color: var(--color-info-border);
  background: var(--color-info-soft);
}

.notif-hist-main {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.notif-hist-top {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.notif-hist-top strong {
  color: var(--color-text);
  font-size: 0.88rem;
}

.notif-hist-badge {
  font-size: 0.68rem;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 999px;
}

.notif-hist-badge.new {
  background: var(--color-primary);
  color: #ffffff;
}

.notif-hist-badge.read {
  background: var(--color-border);
  color: var(--color-text-muted);
}

.notif-hist-msg {
  margin: 0;
  font-size: 0.83rem;
  color: var(--color-text-secondary);
}

/* WIADOMOŚCI DO ADMINA */
.support-messages-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 420px;
  overflow-y: auto;
  padding: 10px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
}

.support-bubble {
  max-width: 85%;
  padding: 9px 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-surface);
}

.bubble-user {
  align-self: flex-end;
  background: var(--color-info-soft);
  border-color: var(--color-info-border);
}

.bubble-admin {
  align-self: flex-start;
  background: var(--color-surface);
  border-color: var(--color-border);
}

.sb-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 0.72rem;
  color: var(--color-text-muted);
  margin-bottom: 3px;
}

.sb-ctx {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--color-info-text);
  margin-bottom: 3px;
}

.sb-text {
  margin: 0;
  font-size: 0.88rem;
  color: var(--color-text);
  white-space: pre-wrap;
  line-height: 1.4;
}

.support-reply-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 4px;
}

@media (max-width: 768px) {
  .profile-page {
    padding: 10px 8px calc(var(--bottom-tab-height, 60px) + env(safe-area-inset-bottom, 0px) + 20px);
  }
  .profile-container {
    gap: 10px;
  }
  .profile-hero-card {
    padding: 14px;
  }
  .hero-left {
    gap: 12px;
    flex-wrap: nowrap;
    align-items: flex-start;
  }
  .profile-avatar-large,
  .avatar-fallback-large {
    width: 56px;
    height: 56px;
    font-size: 1.6rem;
  }
  .user-display-name {
    font-size: 1.15rem;
  }
  .user-email {
    font-size: 0.82rem;
    word-break: break-all;
  }
  .hero-meta-row {
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    font-size: 0.72rem;
  }
  .meta-dot {
    display: none;
  }
  .profile-tabs-bar {
    padding: 0 4px;
  }
  .profile-tab-btn {
    padding: 10px 11px;
    font-size: 0.8rem;
  }
  .card-header {
    padding: 14px 14px 10px;
  }
  .card-body {
    padding: 14px;
    gap: 14px;
  }
  .avatar-tabs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 5px;
  }
  .avatar-tab-btn {
    font-size: 0.76rem;
    padding: 8px 4px;
    text-align: center;
    white-space: nowrap;
    min-width: 0;
  }
  .avatar-thumbs-grid {
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 6px;
  }
  .avatar-thumb-btn {
    padding: 4px;
  }
  .avatar-thumb-img {
    width: 34px;
    height: 34px;
  }
  .form-actions {
    flex-direction: column;
    gap: 8px;
  }
  .form-actions .btn-primary,
  .form-actions .btn-cancel {
    width: 100%;
    min-height: 44px;
  }
  .esm-header-actions {
    width: 100%;
    justify-content: space-between;
  }
  .esm-header-actions .btn-esm-sync {
    width: 100%;
    justify-content: center;
    min-height: 40px;
  }
  .esm-squad-columns,
  .esm-directory-search,
  .esm-friends-grid {
    grid-template-columns: 1fr;
    flex-direction: column;
  }
  .esm-directory-search .btn-esm-sync {
    width: 100%;
    min-height: 40px;
  }
  .esm-req-card,
  .esm-dir-item,
  .notif-history-item {
    flex-direction: column;
    align-items: stretch;
  }
  .esm-req-actions {
    width: 100%;
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .esm-dir-item > div:last-child,
  .notif-history-item > .btn-esm-sync {
    width: 100%;
  }
  .esm-dir-item > div:last-child button,
  .notif-history-item > .btn-esm-sync {
    width: 100%;
    justify-content: center;
    min-height: 40px;
  }
}
</style>
