<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import SkiLoader from '@/components/SkiLoader.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import AppIcon from '@/components/AppIcon.vue'
import LiveSessionBoard from '@/components/LiveSessionBoard.vue'
import TcsKoModal, { type TcsKoTarget } from '@/components/TcsKoModal.vue'
import TcsKoPairPopover, {
  type TcsKoPopoverAnchor,
  type TcsKoSessionJumperResult,
} from '@/components/TcsKoPairPopover.vue'
import MediaStatsModal from '@/components/MediaStatsModal.vue'
import SquadComparatorFloating from '@/components/SquadComparatorFloating.vue'
import { api } from '@/api/client'
import { useAuth } from '@/stores/auth'
import { useI18n } from '@/i18n'
import {
  useTcsKoPairings,
  normalizeFisCode,
  normalizeKoName,
  type TcsKoContext,
  type TcsKoJumper,
  type TcsKoPairLookup,
} from '@/composables/useTcsKoPairings'
import {
  useAthletePackages,
  type AthletePackage,
  type EsmPlayer,
  type EsmTeam,
  type EsmFriendTeam,
  type EsmStatusResponse,
} from '@/composables/useAthletePackages'
import {
  resolveResultsStatus,
  getLastCheckedRaw,
  formatSessionTimestamp,
} from '@/utils/sessionStatus'

export type { AthletePackage, EsmPlayer, EsmTeam, EsmFriendTeam, EsmStatusResponse }

const route = useRoute()
const router = useRouter()
const auth = useAuth()
const {
  t,
  bcp47Locale,
  formatSessionType,
  formatHillType,
  formatJumpersCount,
  formatCompetitionTitle,
  formatTournamentLabel,
} = useI18n()

const sessionResultsStatus = computed(() => resolveResultsStatus(session.value))
const sessionResultsStatusLabel = computed(() => {
  const st = sessionResultsStatus.value
  if (st === 'OFFICIAL') return t('sessions.resultsStatusOfficial')
  if (st === 'PROVISIONAL') return t('sessions.resultsStatusProvisional')
  if (st === 'CANCELLED') return t('sessions.resultsStatusCancelled')
  return t('sessions.resultsStatusPending')
})
const sessionLastCheckedFormatted = computed(() =>
  formatSessionTimestamp(getLastCheckedRaw(session.value), bcp47Locale.value),
)
const sessionId = computed(() => String(route.params.id || ''))

const session = ref<any>(null)
const loading = ref(true)
const koTarget = ref<TcsKoTarget | null>(null)
const mediaStatsOpen = ref(false)
const mediaStatsFallbackUrl = ref<string | null>(null)

const isMediaStatsDoc = (doc: any): boolean =>
  Boolean(doc && /media/i.test(String(doc.type || doc.name || '')))

const openMediaStats = (doc: any) => {
  mediaStatsFallbackUrl.value = doc?.url || null
  mediaStatsOpen.value = true
}

const sessionNonMediaDocs = computed(() => {
  const docs = Array.isArray(session.value?.documents) ? session.value.documents : []
  return docs.filter((d: any) => d && d.url && !isMediaStatsDoc(d))
})

const sessionMediaStatsDoc = computed(() => {
  const docs = Array.isArray(session.value?.documents) ? session.value.documents : []
  return docs.find((d: any) => isMediaStatsDoc(d)) || null
})

const hasResults = computed(() => Boolean(session.value?.results_data?.results?.length))
const isCancelled = computed(() =>
  Boolean(session.value?.is_cancelled || session.value?.results_data?.is_cancelled),
)
const showEmbeddedLive = computed(() =>
  Boolean(session.value && !hasResults.value && !isCancelled.value && auth.isAuthenticated.value),
)
const sessionTournamentLabel = computed(() =>
  session.value
    ? formatTournamentLabel(
        session.value.tournament_tag,
        session.value.tournament_season,
        session.value.category_code,
      )
    : '',
)
const sessionSubtitleLabel = computed(() =>
  session.value
    ? formatCompetitionTitle({
        sessionType: session.value.session_type,
        title: session.value.title,
        type: session.value.type,
        hillSize: session.value.hillSize,
        hillType: session.value.hillType,
      }) || session.value.title || ''
    : '',
)

const openKoModal = () => {
  if (!session.value) return
  koTarget.value = {
    place: session.value.event_place || null,
    country: session.value.event_country || null,
    date: session.value.date ? String(session.value.date).slice(0, 10) : null,
    season: session.value.season || null,
    event_id: session.value.event_id || null,
  }
}

const tcsKoContext = computed<TcsKoContext | null>(() => {
  const s = session.value
  if (!s || !hasResults.value) return null
  return {
    place: s.event_place || null,
    country: s.event_country || null,
    date: s.date ? String(s.date).slice(0, 10) : null,
    season: s.season || null,
    eventId: s.event_id || null,
    categoryCode: s.category_code || null,
    sessionType: s.session_type || null,
    compType: s.type || null,
    title: s.title || null,
    gender: s.gender || null,
    isTcsKo: Boolean(s.is_tcs_ko),
    tournamentTag: s.tournament_tag || null,
  }
})

const { findPairForAthlete: findKoPairForAthlete } = useTcsKoPairings(tcsKoContext)

const koPopoverState = ref<{
  open: boolean
  lookup: TcsKoPairLookup | null
  anchor: TcsKoPopoverAnchor | null
  athleteKey: string
}>({
  open: false,
  lookup: null,
  anchor: null,
  athleteKey: '',
})

const getKoAthleteKey = (athlete: any): string =>
  normalizeFisCode(athlete?.fis_code) || normalizeKoName(athlete?.name)

const isActiveKoPopoverAthlete = (athlete: any): boolean =>
  koPopoverState.value.open && koPopoverState.value.athleteKey === getKoAthleteKey(athlete)

const closeKoPairPopover = () => {
  koPopoverState.value = { open: false, lookup: null, anchor: null, athleteKey: '' }
}

const openKoPairPopover = (athlete: any, event: MouseEvent) => {
  const lookup = findKoPairForAthlete(athlete)
  if (!lookup) return
  const key = getKoAthleteKey(athlete)
  if (koPopoverState.value.open && koPopoverState.value.athleteKey === key) {
    closeKoPairPopover()
    return
  }
  const el = event.currentTarget as HTMLElement | null
  const rect = el?.getBoundingClientRect()
  koPopoverState.value = {
    open: true,
    lookup,
    anchor: rect
      ? {
          top: rect.top,
          left: rect.left,
          bottom: rect.bottom,
          right: rect.right,
          width: rect.width,
          height: rect.height,
        }
      : null,
    athleteKey: key,
  }
}

const openFullKoModalFromPopover = () => {
  closeKoPairPopover()
  openKoModal()
}

const koPopoverContextLabel = computed(() => {
  const st = String(session.value?.session_type || '').toUpperCase()
  if (st === 'TRIAL') return t('sessions.koPairTrialContext')
  if (st === 'TRAINING') return t('sessions.koPairTrainingContext')
  return t('sessions.koPairCompContext')
})

const koPopoverDuelRoundLabel = computed(() => {
  const st = String(session.value?.session_type || '').toUpperCase()
  if (st === 'TRIAL') return t('sessions.koPairTrialContext')
  if (st === 'TRAINING') return t('sessions.koPairTrainingContext')
  return t('sessions.koPairRound1Context')
})

// ========================================================
// --- SYSTEM PAKIETÓW ZAWODNIKÓW (WSPÓŁDZIELONY) ---
// ========================================================
const sessionResultsList = computed<any[]>(() => session.value?.results_data?.results || [])
const {
  selectedAthletes,
  newPackageName,
  editingPackageId,
  editingPackageName,
  showPackageDrawer,
  justSavedPackageId,
  esmStatus,
  esmSquadScope,
  showEsmHighlight,
  isSyncingEsmInline,
  esmActionMessage,
  currentSelectionPrice,
  currentSelectionPoints,
  bestPackagePoints,
  hasEsmTeams,
  allComparisonSquads,
  getAthletePrice,
  getAthletePriceByName,
  calcPackagePrice,
  getAthletePts,
  calcPackagePoints,
  toggleAthlete,
  isAthleteSelected,
  clearSelection,
  saveCurrentPackage,
  applyPackageToSelection,
  removeSquadFromSelection,
  startEditPackage,
  cancelEditPackage,
  saveEditedPackage,
  deletePackage,
  isEsmStarter,
  isEsmBench,
  toggleEsmHighlight,
  setEsmSquadScope,
  syncEsmInline,
  initPackages,
  cleanupPackages,
} = useAthletePackages({
  results: sessionResultsList,
})

const fetchDetails = async () => {
  if (!sessionId.value) return
  loading.value = !session.value || String(session.value._id || '') !== sessionId.value
  try {
    session.value = await api.get(`/stats/sessions/${encodeURIComponent(sessionId.value)}`)
  } catch (e) {
    console.error('Błąd:', e)
    alert(t('sessionDetail.notFoundAlert'))
    router.push('/sessions')
  } finally {
    loading.value = false
  }
}

const maxRoundsCount = computed(() => {
  const res = session.value?.results_data?.results || []
  let maxR = session.value?.session_type === 'TRAINING' || session.value?.session_type === 'TRIAL' ? 1 : 2
  for (const ath of res) {
    if (Array.isArray(ath.jumps) && ath.jumps.length > maxR) {
      maxR = ath.jumps.length
    }
  }
  return maxR
})

const mobileViewMode = ref<'cards' | 'table'>('cards')
const expandedSessionRow = ref<string | null>(null)
const isTableFullScreen = ref(false)
const isRefreshingSession = ref(false)
const sessionRefreshNotice = ref('')
const sessionRefreshError = ref('')

const isWithinOneMonth = (dateStr?: string | null): boolean => {
  if (!dateStr) return true
  const parsed = Date.parse(String(dateStr).slice(0, 10))
  if (!Number.isFinite(parsed)) return true
  const diffDays = Math.abs(Date.now() - parsed) / 86400000
  return diffDays <= 31
}

const canRefreshSession = computed(() => auth.isAdmin.value && isWithinOneMonth(session.value?.date))

const refreshSessionFromFis = async () => {
  if (!session.value?._id || isRefreshingSession.value) return
  isRefreshingSession.value = true
  sessionRefreshNotice.value = ''
  sessionRefreshError.value = ''
  try {
    const updated = await api.post<any>(`/stats/sessions/${encodeURIComponent(session.value._id)}/refresh`, {})
    session.value = updated
    sessionRefreshNotice.value = t('sessionDetail.refreshSessionOk')
    setTimeout(() => {
      sessionRefreshNotice.value = ''
    }, 3500)
  } catch (e: any) {
    sessionRefreshError.value = e?.message || t('sessionDetail.refreshSessionErr')
  } finally {
    isRefreshingSession.value = false
  }
}

const formatSessionTypeLabel = (raw?: string | null) => formatSessionType(raw)

const formatHillTypeLabel = (raw?: string | null, size?: number | null) => formatHillType(raw, size)

const getResultsHeading = (raw?: string | null) => {
  const code = String(raw || '').toUpperCase()
  if (code === 'TRAINING') return t('sessionDetail.headingTraining')
  if (code === 'QUA' || code === 'QUALIFICATION') return t('sessionDetail.headingQuali')
  if (code === 'TRIAL') return t('sessionDetail.headingTrial')
  return t('sessionDetail.headingCompetition')
}

const showCompetitionPointsCol = computed(() => {
  const st = String(session.value?.session_type || '').toUpperCase()
  if (st === 'COMPETITION' || !st) return true
  const res = session.value?.results_data?.results || []
  return res.some((r: any) => Number(r?.competition_points || 0) > 0)
})

const sessionResultsIndex = computed(() => {
  const byFis = new Map<string, any>()
  const byName = new Map<string, any>()
  for (const r of sessionResultsList.value) {
    const fc = normalizeFisCode(r?.fis_code)
    if (fc && !byFis.has(fc)) byFis.set(fc, r)
    const norm = normalizeKoName(r?.name)
    if (norm && !byName.has(norm)) byName.set(norm, r)
  }
  return { byFis, byName }
})

const resolveSessionKoJumperResult = (jumper: TcsKoJumper): TcsKoSessionJumperResult => {
  const { byFis, byName } = sessionResultsIndex.value
  const fc = normalizeFisCode(jumper.fis_code)
  const row = (fc ? byFis.get(fc) : null) || byName.get(normalizeKoName(jumper.name))
  if (!row) return { state: 'none' }

  const statusStr = String(row.status || '').trim()
  const statusUp = statusStr.toUpperCase()
  const isNonOkStatus = Boolean(
    statusUp && !['CLASSIFIED', 'OK', 'FIN', 'Q', 'QUALIFIED'].includes(statusUp),
  )

  const jumps = Array.isArray(row.jumps) ? row.jumps : []
  const j0 = jumps[0] || null
  const st = String(session.value?.session_type || '').toUpperCase()
  const isComp = st === 'COMPETITION' || !st

  const duelPoints =
    j0?.points != null
      ? Number(j0.points)
      : jumps.length <= 1 && row.total_points != null
        ? Number(row.total_points)
        : null
  const distance = j0?.distance != null ? Number(j0.distance) : null
  const rank =
    row.rank != null && Number(row.rank) > 0
      ? Number(row.rank)
      : j0?.rank != null && Number(j0.rank) > 0
        ? Number(j0.rank)
        : null
  const totalPoints = row.total_points != null ? Number(row.total_points) : null

  if (distance == null && duelPoints == null && totalPoints == null) {
    if (isNonOkStatus) {
      return { state: 'status', statusLabel: statusStr }
    }
    if (j0?.status) {
      return { state: 'status', statusLabel: String(j0.status) }
    }
    return { state: 'none' }
  }

  return {
    state: 'jumped',
    rank,
    distance,
    duelPoints,
    totalPoints,
    eliminated: isComp && jumps.length === 1 && maxRoundsCount.value >= 2,
  }
}

const toggleExpandedRow = (key: string) => {
  expandedSessionRow.value = expandedSessionRow.value === key ? null : key
}

watch(sessionId, (nextId, prevId) => {
  if (nextId && nextId !== prevId) {
    closeKoPairPopover()
    session.value = null
    fetchDetails()
  }
})

onMounted(() => {
  initPackages()
  fetchDetails()
})

onUnmounted(() => {
  cleanupPackages()
})
</script>

<template>
  <div class="page">
    <SkiLoader v-if="loading">{{ t('sessionDetail.loading') }}</SkiLoader>

    <div v-else-if="session" class="session-container">
      <!-- HEADER ZAWODÓW -->
      <div class="header">
        <button @click="router.back()" class="btn-back">{{ t('common.back') }}</button>
        <div class="title-section">
          <span v-if="sessionTournamentLabel" class="session-tour-eyebrow">
            {{ sessionTournamentLabel }}
          </span>
          <div class="place-row">
            <h2>{{ session.event_place }}</h2>
            <CountryFlag v-if="session.event_country" :code="session.event_country" size="md" :show-code="true" />
          </div>
          <h3 v-if="sessionSubtitleLabel" class="session-sub">{{ sessionSubtitleLabel }}</h3>
        </div>
        <div class="badges">
          <span class="badge blue">{{ session.category_code }}</span>
          <span class="badge gray">{{ formatSessionTypeLabel(session.session_type) }}</span>
          <span
            class="results-status-badge"
            :class="sessionResultsStatus.toLowerCase()"
            :title="
              sessionResultsStatus === 'PROVISIONAL'
                ? t('sessions.resultsStatusProvisionalHint')
                : undefined
            "
          >
            {{ sessionResultsStatusLabel }}
          </span>
          <span v-if="sessionLastCheckedFormatted" class="results-checked-pill">
            {{ t('sessions.lastCheckedAt', { date: sessionLastCheckedFormatted }) }}
          </span>
          <button
            v-if="session.is_tcs_ko"
            type="button"
            class="btn-ko-session"
            :title="t('sessions.koBtnTitle')"
            @click="openKoModal"
          >
            ⚔️ {{ t('sessions.koBtnLabel') }}
          </button>
          <button
            v-if="canRefreshSession"
            type="button"
            class="btn-refresh-session"
            :disabled="isRefreshingSession"
            @click="refreshSessionFromFis"
          >
            {{ isRefreshingSession ? `⏳ ${t('common.refreshing')}` : `🔄 ${t('sessionDetail.refreshSession')}` }}
          </button>
          <a v-if="session.raceUrl" :href="session.raceUrl" target="_blank" rel="noopener noreferrer" class="btn-fis" :title="t('sessionDetail.fisProtocolTitle')">
            {{ t('sessionDetail.fisProtocol') }}
          </a>
        </div>
      </div>

      <p v-if="sessionRefreshNotice" class="refresh-feedback-ok">{{ sessionRefreshNotice }}</p>
      <p v-if="sessionRefreshError" class="refresh-feedback-err">{{ sessionRefreshError }}</p>

      <!-- ZINTEGROWANY WIDOK LIVE DLA NADCHODZĄCEJ / TRWAJĄCEJ SESJI -->
      <template v-if="showEmbeddedLive">
        <div v-if="session.documents && session.documents.length > 0" class="embedded-docs-bar">
          <span class="embedded-docs-label">📄 {{ t('sessionDetail.pdfs') }}:</span>
          <div class="doc-links">
            <button
              v-if="sessionMediaStatsDoc"
              type="button"
              class="doc-trivia-btn"
              @click="openMediaStats(sessionMediaStatsDoc)"
            >
              ✨ {{ t('mediaStats.btnLabel') }}
            </button>
            <a
              v-for="doc in sessionNonMediaDocs.slice(0, 4)"
              :key="doc.url"
              :href="doc.url"
              target="_blank"
              rel="noopener noreferrer"
              class="doc-link"
            >
              {{ doc.type }} ↗
            </a>
          </div>
        </div>
        <LiveSessionBoard
          :session-id="String(session._id)"
          :initial-session="session"
          :embedded="true"
          @session-finished="fetchDetails"
        />
      </template>

      <template v-else>
      <!-- KARTY INFORMACYJNE O SKOCZNI I SESJI -->
      <div class="info-grid">
        <div class="info-card">
          <div class="card-icon">📅</div>
          <div class="card-text">
            <span class="card-label">{{ t('common.term') }}</span>
            <strong>{{ session.date }}</strong>
            <small class="time-dim">{{ session.time || t('common.noTime') }}</small>
          </div>
        </div>
        <div class="info-card">
          <div class="card-icon">🏔️</div>
          <div class="card-text">
            <span class="card-label">{{ t('common.hill') }}</span>
            <strong>{{ formatHillTypeLabel(session.hillType, session.hillSize) }}</strong>
            <small class="time-dim">HS: {{ session.hillSize || t('common.noData') }}</small>
          </div>
        </div>
        <div class="info-card" v-if="session.documents && session.documents.length > 0">
          <div class="card-icon">📄</div>
          <div class="card-text">
            <span class="card-label">{{ t('sessionDetail.pdfs') }}</span>
            <div class="doc-links">
              <button
                v-if="sessionMediaStatsDoc"
                type="button"
                class="doc-trivia-btn"
                @click="openMediaStats(sessionMediaStatsDoc)"
              >
                ✨ {{ t('mediaStats.btnLabel') }}
              </button>
              <a v-for="doc in sessionNonMediaDocs.slice(0, 3)" :key="doc.url" :href="doc.url" target="_blank" rel="noopener noreferrer" class="doc-link">
                {{ doc.type }} ↗
              </a>
            </div>
          </div>
        </div>
      </div>

      <!-- ======================================================== -->
      <!-- TABELA WYNIKÓW ZAWODÓW (FIS LIVE FEEL, PODIUM, RESPONSYWNA) -->
      <!-- ======================================================== -->
      <div class="results-section">
        <div class="results-toolbar">
          <div class="toolbar-left">
            <h3>{{ getResultsHeading(session.session_type) }}</h3>
            <span class="results-count" v-if="session.results_data?.results">
              {{ formatJumpersCount(session.results_data.results.length) }}
            </span>
          </div>
          <div class="toolbar-right-mobile">
            <span class="table-tip">
              {{ t('sessionDetail.tableTip') }}
            </span>
            <div class="s-view-switch mobile-only">
              <button
                type="button"
                class="s-switch-btn"
                :class="{ active: mobileViewMode === 'cards' }"
                @click="mobileViewMode = 'cards'"
              >
                {{ t('sessionDetail.modeCards') }}
              </button>
              <button
                type="button"
                class="s-switch-btn"
                :class="{ active: mobileViewMode === 'table' }"
                @click="mobileViewMode = 'table'"
              >
                {{ t('sessionDetail.modeTable') }}
              </button>
            </div>
          </div>
        </div>

        <div class="mobile-desktop-hint mobile-only">
          {{ t('common.desktopHint') }}
        </div>

        <p v-if="session.is_cancelled || session.results_data?.is_cancelled" class="cancelled-alert">
          {{ t('sessionDetail.cancelledBanner') }}
        </p>
        <p v-else-if="sessionResultsStatus === 'PROVISIONAL'" class="provisional-alert">
          {{ t('sessions.resultsStatusProvisionalHint') }}
          <span v-if="sessionLastCheckedFormatted" class="provisional-alert-time">
            · {{ t('sessions.lastCheckedAt', { date: sessionLastCheckedFormatted }) }}
          </span>
        </p>
        <p v-else-if="!session.results_data?.results?.length" class="awaiting-alert">
          {{ t('sessionDetail.awaitingBanner') }}
        </p>
        <div
          v-if="!hasResults && !isCancelled && !auth.isAuthenticated.value"
          class="login-live-box"
        >
          <span>{{ t('sessionDetail.loginForLive') }}</span>
          <RouterLink
            :to="{ path: '/login', query: { redirect: route.fullPath } }"
            class="btn-login-live"
          >
            {{ t('sessionDetail.loginForLiveBtn') }}
          </RouterLink>
        </div>

        <!-- CZYTELNE KARTY MOBILNE WYNIKÓW SESJI (<= 768px) -->
        <div
          v-if="mobileViewMode === 'cards' && session.results_data?.results?.length > 0"
          class="session-mobile-list mobile-only"
        >
          <div
            v-for="(athlete, aIdx) in session.results_data.results"
            :key="'m_' + (athlete.fis_code || `${athlete.name}_${aIdx}`)"
            class="session-m-res-card"
            :class="{
              'row-selected': isAthleteSelected(athlete.name),
              'row-esm-starter': isEsmStarter(athlete),
              'row-esm-bench': isEsmBench(athlete),
              'podium-gold': athlete.rank === 1,
              'podium-silver': athlete.rank === 2,
              'podium-bronze': athlete.rank === 3,
            }"
            @click="toggleAthlete(athlete.name)"
          >
            <div class="smr-top">
              <div class="smr-left">
                <input
                  type="checkbox"
                  :checked="isAthleteSelected(athlete.name)"
                  @change="toggleAthlete(athlete.name)"
                  @click.stop
                  :disabled="!isAthleteSelected(athlete.name) && selectedAthletes.length >= 8"
                  class="smart-checkbox"
                  :aria-label="t('sessionDetail.pickAria', { name: athlete.name })"
                />
                <span v-if="athlete.rank === 1" class="rank-badge gold">🥇 1</span>
                <span v-else-if="athlete.rank === 2" class="rank-badge silver">🥈 2</span>
                <span v-else-if="athlete.rank === 3" class="rank-badge bronze">🥉 3</span>
                <strong v-else class="rank-normal smr-rank">#{{ athlete.rank || '-' }}</strong>

                <CountryFlag v-if="athlete.country" :code="athlete.country" size="sm" />
                <div class="smr-name-wrap">
                  <div class="smr-name-row">
                    <RouterLink
                      v-if="athlete.fis_code"
                      :to="`/athletes/${athlete.fis_code}`"
                      class="athlete-link smr-name"
                      @click.stop
                    >
                      {{ athlete.name }}
                    </RouterLink>
                    <span v-else class="athlete-name-plain smr-name">{{ athlete.name }}</span>
                    <button
                      v-if="findKoPairForAthlete(athlete)"
                      type="button"
                      class="ko-pair-btn compact"
                      :class="{ active: isActiveKoPopoverAthlete(athlete) }"
                      data-ko-pair-trigger="true"
                      :title="t('sessions.koShowPairTitle')"
                      :aria-label="t('sessions.koShowPairAria', { name: athlete.name })"
                      @click.stop="openKoPairPopover(athlete, $event)"
                    >
                      <AppIcon name="swords" :size="12" />
                    </button>
                  </div>
                  <div class="smr-tags">
                    <span v-if="athlete.bib" class="bib-tag">{{ t('sessionDetail.thBib') }} {{ athlete.bib }}</span>
                    <span v-if="athlete.status && athlete.status !== 'Classified'" class="status-dns">
                      {{ athlete.status }}
                    </span>
                    <span v-if="isEsmStarter(athlete)" class="esm-badge esm-starter">{{ t('sessionDetail.esmShort') }}</span>
                    <span v-else-if="isEsmBench(athlete)" class="esm-badge esm-bench">{{ t('sessionDetail.esmBenchShort') }}</span>
                  </div>
                </div>
              </div>

              <div class="smr-right">
                <span v-if="getAthletePrice(athlete) != null" class="price-chip" :title="t('common.priceEsmHint')">
                  ESM {{ getAthletePrice(athlete)!.toFixed(1) }}
                </span>
                <span
                  v-if="athlete.competition_points > 0"
                  class="comp-pts-chip active"
                >
                  +{{ athlete.competition_points }} {{ t('sessionDetail.thWcPts') }}
                </span>
              </div>
            </div>

            <div class="smr-jumps-row">
              <div
                v-for="rNum in maxRoundsCount"
                :key="'mr_' + rNum"
                class="smr-jump-box"
              >
                <span class="smr-j-label">
                  {{ (session.session_type === 'TRAINING' || session.session_type === 'TRIAL') ? `${t('common.jump')} ${rNum}` : `${t('common.round')} ${rNum}` }}
                </span>
                <template v-if="athlete.jumps && athlete.jumps[rNum - 1] && athlete.jumps[rNum - 1].distance">
                  <strong class="distance-main font-mono">{{ athlete.jumps[rNum - 1].distance }} m</strong>
                  <small class="jump-sub">
                    <template v-if="athlete.jumps[rNum - 1].points != null">{{ athlete.jumps[rNum - 1].points }} {{ t('common.pts') }}</template>
                    <template v-if="athlete.jumps[rNum - 1].rank != null"> ({{ athlete.jumps[rNum - 1].rank }}.)</template>
                  </small>
                </template>
                <span v-else-if="athlete.jumps && athlete.jumps[rNum - 1] && athlete.jumps[rNum - 1].status" class="status-dns">
                  {{ athlete.jumps[rNum - 1].status }}
                </span>
                <span v-else class="dim-dash">-</span>
              </div>

              <div class="smr-jump-box smr-total-box">
                <span class="smr-j-label">{{ t('sessionDetail.thTotalNote') }}</span>
                <strong class="font-mono smr-total-val">
                  {{ athlete.total_points != null ? athlete.total_points : '-' }}
                </strong>
              </div>
            </div>
          </div>
        </div>

        <div
          class="table-responsive sj-table-wrap"
          :class="{ 'desktop-only': mobileViewMode === 'cards' }"
          v-if="session.results_data?.results?.length > 0"
        >
          <table class="results-table sj-table">
            <thead>
              <tr>
                <th class="th-pkg" :title="t('sessionDetail.thPkgTitle')">📦</th>
                <th class="th-rank">{{ t('sessionDetail.thRank') }}</th>
                <th class="th-bib">{{ t('sessionDetail.thBib') }}</th>
                <th class="th-name">{{ t('sessionDetail.thName') }}</th>
                <th class="th-price sj-num" :title="t('common.priceEsmHint')">{{ t('common.priceEsm') }}</th>
                <th class="th-country">{{ t('common.country') }}</th>
                <th v-for="rNum in maxRoundsCount" :key="rNum" class="th-jump">
                  {{ (session.session_type === 'TRAINING' || session.session_type === 'TRIAL') ? `${t('common.jump')} ${rNum}` : `${t('common.round')} ${rNum}` }}
                </th>
                <th class="th-total">{{ t('sessionDetail.thTotalNote') }}</th>
                <th v-if="showCompetitionPointsCol" class="th-points">{{ t('sessionDetail.thWcPts') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(athlete, aIdx) in session.results_data.results"
                :key="athlete.fis_code || `${athlete.name}_${aIdx}`"
                :class="{
                  'row-selected': isAthleteSelected(athlete.name),
                  'row-esm-starter': isEsmStarter(athlete),
                  'row-esm-bench': isEsmBench(athlete),
                  'sj-podium-1': athlete.rank === 1,
                  'sj-podium-2': athlete.rank === 2,
                  'sj-podium-3': athlete.rank === 3,
                }"
                @click="toggleAthlete(athlete.name)"
              >
                <!-- Checkbox dodania do pakietu -->
                <td class="td-pkg" @click.stop>
                  <input
                    type="checkbox"
                    :checked="isAthleteSelected(athlete.name)"
                    @change="toggleAthlete(athlete.name)"
                    :disabled="!isAthleteSelected(athlete.name) && selectedAthletes.length >= 8"
                    class="smart-checkbox"
                    :aria-label="t('sessionDetail.pickAria', { name: athlete.name })"
                  />
                </td>

                <!-- Pozycja -->
                <td class="td-rank">
                  <span v-if="athlete.rank === 1" class="sj-rank-num gold" :title="t('sessionDetail.rankTopTitle', { n: 1 })">1.</span>
                  <span v-else-if="athlete.rank === 2" class="sj-rank-num silver" :title="t('sessionDetail.rankTopTitle', { n: 2 })">2.</span>
                  <span v-else-if="athlete.rank === 3" class="sj-rank-num bronze" :title="t('sessionDetail.rankTopTitle', { n: 3 })">3.</span>
                  <span v-else class="sj-rank-num">{{ athlete.rank ? `${athlete.rank}.` : '-' }}</span>
                </td>

                <!-- Numer startowy bib -->
                <td class="td-bib">
                  <span class="bib-tag">{{ athlete.bib || '-' }}</span>
                </td>

                <!-- Imię i Nazwisko -->
                <td class="td-name">
                  <div class="td-name-inner">
                    <RouterLink
                      v-if="athlete.fis_code"
                      :to="`/athletes/${athlete.fis_code}`"
                      class="athlete-link"
                      @click.stop
                    >
                      {{ athlete.name }}
                    </RouterLink>
                    <span v-else class="athlete-name-plain">{{ athlete.name }}</span>
                    <button
                      v-if="findKoPairForAthlete(athlete)"
                      type="button"
                      class="ko-pair-btn"
                      :class="{ active: isActiveKoPopoverAthlete(athlete) }"
                      data-ko-pair-trigger="true"
                      :title="t('sessions.koShowPairTitle')"
                      :aria-label="t('sessions.koShowPairAria', { name: athlete.name })"
                      @click.stop="openKoPairPopover(athlete, $event)"
                    >
                      <AppIcon name="swords" :size="13" />
                    </button>
                    <span v-if="athlete.status && athlete.status !== 'Classified'" class="status-dns">
                      {{ athlete.status }}
                    </span>
                    <span
                      v-if="isEsmStarter(athlete)"
                      class="sj-micro-tag esm-tag-inline"
                      :title="t('sessionDetail.esmStarterTitle')"
                    >
                      {{ t('sessionDetail.esmShort') }}
                    </span>
                    <span
                      v-else-if="isEsmBench(athlete)"
                      class="sj-micro-tag esm-tag-inline muted"
                      :title="t('sessionDetail.esmBenchTitle')"
                    >
                      {{ t('sessionDetail.esmBenchShort') }}
                    </span>
                  </div>
                </td>

                <!-- Cena ESM -->
                <td class="td-price sj-num">
                  <span v-if="getAthletePrice(athlete) != null" class="price-text-clean">
                    {{ getAthletePrice(athlete)!.toFixed(1) }}
                  </span>
                  <span v-else class="dim-dash">-</span>
                </td>

                <!-- Kraj -->
                <td class="td-country">
                  <CountryFlag v-if="athlete.country" :code="athlete.country" size="sm" />
                  <span v-else class="dim-dash">-</span>
                </td>

                <!-- Skoki dynamiczne (1..maxRoundsCount) -->
                <td v-for="rNum in maxRoundsCount" :key="rNum" class="td-jump">
                  <div v-if="athlete.jumps && athlete.jumps[rNum - 1] && athlete.jumps[rNum - 1].distance" class="jump-block">
                    <span class="distance-main font-mono">{{ athlete.jumps[rNum - 1].distance }} m</span>
                    <span class="jump-sub">
                      <template v-if="athlete.jumps[rNum - 1].points != null">{{ athlete.jumps[rNum - 1].points }} {{ t('common.pts') }}</template>
                      <template v-if="athlete.jumps[rNum - 1].rank != null"> ({{ athlete.jumps[rNum - 1].rank }}.)</template>
                    </span>
                  </div>
                  <span v-else-if="athlete.jumps && athlete.jumps[rNum - 1] && athlete.jumps[rNum - 1].status" class="status-dns">
                    {{ athlete.jumps[rNum - 1].status }}
                  </span>
                  <span v-else class="dim-dash">-</span>
                </td>

                <!-- Punkty łączne -->
                <td class="td-total font-mono">
                  <strong>{{ athlete.total_points != null ? athlete.total_points : '-' }}</strong>
                </td>

                <!-- Punkty Pucharu Świata -->
                <td v-if="showCompetitionPointsCol" class="td-points font-mono">
                  <span
                    class="comp-pts-chip"
                    :class="{ active: athlete.competition_points > 0 }"
                  >
                    {{ athlete.competition_points > 0 ? `+${athlete.competition_points}` : '-' }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <SquadComparatorFloating
        v-model:open="showPackageDrawer"
        v-model:new-package-name="newPackageName"
        v-model:editing-package-name="editingPackageName"
        :visible="Boolean(session.results_data?.results?.length)"
        :selected-athletes="selectedAthletes"
        :editing-package-id="editingPackageId"
        :just-saved-package-id="justSavedPackageId"
        :esm-status="esmStatus"
        :esm-squad-scope="esmSquadScope"
        :show-esm-highlight="showEsmHighlight"
        :is-syncing-esm-inline="isSyncingEsmInline"
        :esm-action-message="esmActionMessage"
        :current-selection-price="currentSelectionPrice"
        :current-selection-points="currentSelectionPoints"
        :best-package-points="bestPackagePoints"
        :has-esm-teams="hasEsmTeams"
        :all-comparison-squads="allComparisonSquads"
        :get-athlete-price-by-name="getAthletePriceByName"
        :calc-package-price="calcPackagePrice"
        :get-athlete-pts="getAthletePts"
        :calc-package-points="calcPackagePoints"
        :score-unit="t('common.ptsWc')"
        :drawer-title="t('sessionDetail.drawerTitle', { place: session.event_place || '' })"
        :drawer-subtitle="auth.hasEsm.value ? t('sessionDetail.drawerSub') : t('sessionDetail.drawerSubNoEsm')"
        @toggle-athlete="toggleAthlete"
        @clear-selection="clearSelection"
        @save-package="saveCurrentPackage"
        @apply-squad="applyPackageToSelection"
        @unselect-squad="removeSquadFromSelection"
        @toggle-esm-highlight="toggleEsmHighlight"
        @start-edit="startEditPackage"
        @cancel-edit="cancelEditPackage"
        @save-edit="saveEditedPackage"
        @delete-squad="deletePackage"
        @set-scope="setEsmSquadScope"
        @sync-esm="syncEsmInline"
      />
      </template>

      <TcsKoModal
        :open="Boolean(koTarget)"
        :target="koTarget"
        @close="koTarget = null"
      />

      <TcsKoPairPopover
        :open="koPopoverState.open"
        :pair-lookup="koPopoverState.lookup"
        :anchor-rect="koPopoverState.anchor"
        :session-context-label="koPopoverContextLabel"
        :duel-round-label="koPopoverDuelRoundLabel"
        :resolve-jumper-result="resolveSessionKoJumperResult"
        @close="closeKoPairPopover"
        @open-full-modal="openFullKoModalFromPopover"
      />

      <MediaStatsModal
        :open="mediaStatsOpen"
        :session-id="session?._id ? String(session._id) : null"
        :place="session?.event_place || null"
        :fallback-doc-url="mediaStatsFallbackUrl"
        @close="mediaStatsOpen = false"
      />
    </div>
  </div>
</template>

<style scoped>
.page {
  background: var(--color-surface);
  padding: 20px 24px 76px;
  border-radius: 8px;
  box-shadow: var(--shadow-sm);
}

/* HEADER SESJI */
.header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid var(--color-border);
  padding-bottom: 14px;
  margin-bottom: 16px;
  gap: 15px;
  flex-wrap: wrap;
}
.btn-back {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-strong);
  padding: 6px 14px;
  border-radius: 6px;
  cursor: pointer;
  color: var(--color-text-secondary);
  font-weight: 600;
  font-size: 0.85em;
  transition: all 0.2s;
}
.btn-back:hover {
  background: var(--color-border);
  color: var(--color-text);
}
.title-section {
  flex: 1;
  min-width: 220px;
}
.place-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.place-row h2 {
  margin: 0;
  color: var(--color-text);
  font-size: 1.5em;
  font-weight: 800;
}
.country-badge {
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-size: 0.8em;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 4px;
}
.session-tour-eyebrow {
  display: inline-block;
  font-size: 0.72em;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--color-primary);
  margin-bottom: 2px;
}
.session-sub {
  margin: 2px 0 0 0;
  color: var(--color-text-muted);
  font-weight: 500;
  font-size: 0.95em;
}
.btn-ko-session {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 0.8em;
  font-weight: 700;
  cursor: pointer;
  transition: filter 0.2s;
}
.btn-ko-session:hover {
  filter: brightness(0.95);
}
.embedded-docs-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  margin-bottom: 12px;
  border-radius: 8px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
}
.embedded-docs-label {
  font-size: 0.78em;
  font-weight: 700;
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.login-live-box {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 0 0 16px;
  padding: 12px 14px;
  border-radius: 8px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.86em;
}
.btn-login-live {
  display: inline-flex;
  align-items: center;
  padding: 6px 12px;
  border-radius: 6px;
  background: var(--color-primary);
  color: #fff;
  font-weight: 700;
  font-size: 0.84em;
  text-decoration: none;
  white-space: nowrap;
}
:global([data-theme="dark"]) .btn-login-live {
  color: var(--color-bg);
}

.badges {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.badge {
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 0.8em;
  font-weight: 700;
  text-transform: uppercase;
}
.badge.blue {
  background: var(--color-primary-soft);
  color: var(--color-primary);
}
.badge.gray {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
}
.btn-fis {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 0.8em;
  font-weight: 700;
  text-decoration: none;
  transition: filter 0.2s;
}
.btn-fis:hover {
  filter: brightness(0.95);
}

/* KARTY INFORMACYJNE O SKOCZNI */
.info-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 12px;
  margin-bottom: 18px;
}
.info-card {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  padding: 10px 14px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  gap: 12px;
}
.card-icon {
  font-size: 1.4em;
}
.card-text {
  display: flex;
  flex-direction: column;
}
.card-label {
  font-size: 0.72em;
  color: var(--color-text-muted);
  text-transform: uppercase;
  font-weight: 700;
  letter-spacing: 0.5px;
}
.info-card strong {
  font-size: 0.92em;
  color: var(--color-text);
}
.time-dim {
  color: var(--color-text-muted);
  font-size: 0.8em;
}
.doc-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
}
.doc-trivia-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-size: 0.8em;
  font-weight: 700;
  cursor: pointer;
}
.doc-trivia-btn:hover {
  border-color: var(--color-primary);
}
.doc-link {
  color: var(--color-primary);
  font-size: 0.82em;
  font-weight: 600;
  text-decoration: none;
}
.doc-link:hover {
  text-decoration: underline;
}
.btn-refresh-session {
  background: var(--color-primary);
  color: #ffffff;
  border: none;
  border-radius: 6px;
  padding: 5px 11px;
  font-size: 0.78em;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.14s;
}
.btn-refresh-session:hover:not(:disabled) {
  background: var(--color-primary-hover);
}
.btn-refresh-session:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.refresh-feedback-ok {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
  border-radius: 6px;
  padding: 8px 12px;
  font-size: 0.85em;
  font-weight: 700;
  margin-bottom: 12px;
}
.refresh-feedback-err {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border: 1px solid var(--color-danger-border);
  border-radius: 6px;
  padding: 8px 12px;
  font-size: 0.85em;
  font-weight: 700;
  margin-bottom: 12px;
}
.awaiting-alert {
  background: var(--color-info-soft);
  color: var(--color-info-text);
  border: 1px solid var(--color-info-border);
  border-radius: 6px;
  padding: 10px 14px;
  font-size: 0.88em;
  font-weight: 600;
  margin: 10px 0 14px;
}

/* ======================================================== */
/* TABELA WYNIKÓW (SPORTOWY STANDARD, PODIUM) */
/* ======================================================== */
.results-section {
  margin-top: 8px;
}
.results-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
  flex-wrap: wrap;
  gap: 10px;
}
.toolbar-left {
  display: flex;
  align-items: center;
  gap: 8px;
}
.toolbar-left h3 {
  margin: 0;
  color: var(--color-text);
  font-size: 1.15em;
  font-weight: 700;
}
.results-count {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.75em;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 12px;
}
.table-tip {
  color: var(--color-text-muted);
  font-size: 0.8em;
}

.results-status-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 700;
  white-space: nowrap;
}
.results-status-badge.official {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
}
.results-status-badge.provisional {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}
.results-status-badge.pending {
  background: var(--color-info-soft);
  color: var(--color-info-text);
  border: 1px solid var(--color-info-border);
}
.results-status-badge.cancelled {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border: 1px solid var(--color-danger-border);
}
.results-checked-pill {
  font-size: 0.76rem;
  color: var(--color-text-muted);
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  padding: 3px 9px;
  border-radius: 999px;
  white-space: nowrap;
}
.provisional-alert {
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  color: var(--color-warning-text);
  border-radius: 8px;
  padding: 10px 14px;
  font-size: 0.88rem;
  font-weight: 600;
  margin-bottom: 12px;
}
.provisional-alert-time {
  font-weight: 500;
  opacity: 0.9;
}
.cancelled-alert {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border: 1px solid var(--color-danger-border);
  padding: 8px 12px;
  border-radius: 6px;
  font-size: 0.85em;
  font-weight: 600;
  margin-bottom: 10px;
}

.results-table tbody tr {
  cursor: pointer;
}

/* Wiersz wybrany */
.results-table tbody tr.row-selected {
  background-color: var(--color-primary-soft) !important;
}

.esm-tag-inline {
  margin-left: 6px;
}
.esm-tag-inline.muted {
  opacity: 0.72;
}
.price-text-clean {
  font-weight: 600;
  color: var(--color-text-secondary);
}

/* Podium highlights (używane w kartach mobilnych) */
.podium-gold {
  background-color: rgba(245, 158, 11, 0.12);
}
.podium-silver {
  background-color: rgba(148, 163, 184, 0.14);
}
.podium-bronze {
  background-color: rgba(234, 88, 12, 0.1);
}

.rank-badge {
  display: inline-block;
  padding: 2px 6px;
  border-radius: 4px;
  font-weight: 800;
  font-size: 0.85em;
}
.rank-badge.gold {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}
.rank-badge.silver {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
}
.rank-badge.bronze {
  background: rgba(234, 88, 12, 0.16);
  color: #c2410c;
  border: 1px solid rgba(234, 88, 12, 0.35);
}
:global(:root[data-theme='dark']) .rank-badge.bronze {
  color: #fdba74;
}
.rank-normal {
  color: var(--color-text);
}

.smart-checkbox {
  width: 16px;
  height: 16px;
  cursor: pointer;
  accent-color: var(--color-primary);
}

.th-pkg, .td-pkg { width: 34px; text-align: center; }
.th-rank, .td-rank { width: 48px; text-align: center; }
.th-bib, .td-bib { width: 42px; text-align: center; }
.th-price, .td-price { width: 68px; text-align: right; }
.th-country, .td-country { width: 58px; text-align: center; }
.th-jump, .td-jump { width: 104px; text-align: center; }
.th-total, .td-total { width: 92px; text-align: right; }
.th-points, .td-points { width: 76px; text-align: right; }

.price-chip {
  display: inline-block;
  background: var(--color-success-soft);
  color: var(--color-success-text);
  font-weight: 700;
  font-size: 0.82em;
  padding: 2px 6px;
  border-radius: 10px;
  border: 1px solid var(--color-success-border);
  font-family: monospace;
}
.score-price {
  font-size: 0.82em;
  color: var(--color-success-text);
  font-weight: 600;
  margin-left: 6px;
}
.chip-price {
  font-size: 0.75em;
  color: var(--color-success-text);
  background: var(--color-success-soft);
  padding: 1px 5px;
  border-radius: 4px;
  font-weight: 700;
  margin-right: 2px;
  border: 1px solid var(--color-success-border);
}
.ath-pill-price {
  font-size: 0.72em;
  color: var(--color-success-text);
  background: var(--color-success-soft);
  padding: 1px 4px;
  border-radius: 3px;
  font-weight: 700;
  margin-right: 2px;
  border: 1px solid var(--color-success-border);
}
.price-tag {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  font-size: 0.72em;
  padding: 2px 6px;
  border-radius: 4px;
  font-weight: 700;
  border: 1px solid var(--color-success-border);
}

.bib-tag {
  color: var(--color-text-muted);
  font-family: monospace;
  font-size: 0.9em;
}
.athlete-link {
  color: var(--color-text);
  text-decoration: none;
  font-weight: 600;
}
.athlete-link:hover {
  color: var(--color-primary);
  text-decoration: underline;
}
.td-name-inner {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.ko-pair-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.ko-pair-btn.compact {
  width: 20px;
  height: 20px;
}
.ko-pair-btn:hover,
.ko-pair-btn.active {
  background: var(--color-primary-soft);
  border-color: var(--color-border);
  color: var(--color-primary);
}
.smr-name-row {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.status-dns {
  margin-left: 6px;
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  padding: 1px 5px;
  border-radius: 3px;
  font-size: 0.72em;
  font-weight: 700;
}
.country-pill {
  background: var(--color-surface-subtle);
  padding: 2px 5px;
  border-radius: 3px;
  font-family: monospace;
  font-size: 0.82em;
  color: var(--color-text-secondary);
}

.jump-block {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}
.distance-main {
  font-weight: 700;
  color: var(--color-text);
}
.jump-sub {
  font-size: 0.75em;
  color: var(--color-text-muted);
}
.dim-dash {
  color: var(--color-text-muted);
  opacity: 0.55;
}

.comp-pts-chip {
  font-size: 0.85em;
  font-weight: 600;
  color: var(--color-text-muted);
}
.comp-pts-chip.active {
  color: var(--color-primary);
  font-weight: 700;
}

/* RESPONSYWNOŚĆ */
.athlete-name-plain {
  font-weight: 600;
  color: var(--color-text-secondary);
}

.mobile-only {
  display: none;
}

.toolbar-right-mobile {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

@media (max-width: 768px), (max-width: 960px) and (max-height: 520px) {
  .desktop-only {
    display: none !important;
  }
  .mobile-only {
    display: flex;
  }
  .page {
    padding: 12px;
  }
  .header {
    flex-direction: column;
    align-items: flex-start;
  }
  .info-grid {
    grid-template-columns: 1fr;
  }
  .toolbar-right-mobile {
    width: 100%;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }
  .s-view-switch {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
    background: var(--color-surface-subtle);
    padding: 3px;
    border-radius: 8px;
    width: 100%;
  }
  .s-switch-btn {
    border: none;
    background: transparent;
    color: var(--color-text-secondary);
    padding: 5px 8px;
    border-radius: 6px;
    font-size: 0.75rem;
    font-weight: 700;
    min-height: 32px;
    cursor: pointer;
  }
  .s-switch-btn.active {
    background: var(--color-surface);
    color: var(--color-primary);
    box-shadow: var(--shadow-sm);
  }
  .session-mobile-list {
    flex-direction: column;
    gap: 7px;
  }
  .session-m-res-card {
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: 9px;
    padding: 9px 10px;
    display: flex;
    flex-direction: column;
    gap: 7px;
    cursor: pointer;
    box-shadow: var(--shadow-card);
  }
  .session-m-res-card.podium-gold {
    background: rgba(245, 158, 11, 0.14);
    border-color: var(--color-warning-border);
  }
  .session-m-res-card.podium-silver {
    background: rgba(148, 163, 184, 0.16);
    border-color: var(--color-border-strong);
  }
  .session-m-res-card.podium-bronze {
    background: rgba(234, 88, 12, 0.12);
    border-color: rgba(234, 88, 12, 0.35);
  }
  .session-m-res-card.row-esm-starter:not(.row-selected) {
    background-color: var(--color-warning-soft);
  }
  .session-m-res-card.row-esm-bench:not(.row-selected) {
    background-color: var(--color-surface-subtle);
  }
  .session-m-res-card.row-selected {
    background: var(--color-primary-soft) !important;
    border-color: var(--color-primary);
    box-shadow: 0 0 0 1px var(--color-primary);
  }
  .smr-top {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 8px;
  }
  .smr-left {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    min-width: 0;
    flex: 1;
  }
  .smr-rank {
    font-size: 0.85rem;
    min-width: 24px;
  }
  .smr-name-wrap {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .smr-name {
    font-size: 0.85rem;
    line-height: 1.2;
  }
  .smr-tags {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
  }
  .smr-tags .esm-badge {
    margin-left: 0;
  }
  .smr-right {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 4px;
    flex-shrink: 0;
  }
  .smr-jumps-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(82px, 1fr));
    gap: 6px;
    background: var(--color-surface-subtle);
    border: 1px solid var(--color-border);
    border-radius: 8px;
    padding: 7px 8px;
  }
  .smr-jump-box {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .smr-j-label {
    font-size: 0.65rem;
    font-weight: 700;
    text-transform: uppercase;
    color: var(--color-text-muted);
  }
  .smr-total-box {
    align-items: flex-end;
    text-align: right;
  }
  .smr-total-val {
    font-size: 0.86rem;
    color: var(--color-text);
  }

  /* Poprawione zamrożone kolumny w tabeli sesji (nieprzezroczyste tła w light/dark) */
  .results-table th.th-pkg,
  .results-table td.td-pkg {
    position: sticky;
    left: 0;
    z-index: 9;
    background-color: var(--table-sticky-bg);
    width: 34px;
    min-width: 34px;
    padding: 6px 4px;
  }
  .results-table th.th-pkg {
    z-index: 12;
    background-color: var(--table-head-bg);
  }
  .results-table th.th-rank,
  .results-table td.td-rank {
    position: sticky;
    left: 34px;
    z-index: 8;
    background-color: var(--table-sticky-bg);
    min-width: 40px;
    padding: 6px 4px;
  }
  .results-table th.th-rank {
    z-index: 12;
    background-color: var(--table-head-bg);
  }
  .results-table th.th-name,
  .results-table td.td-name {
    position: sticky;
    left: 74px;
    z-index: 8;
    background-color: var(--table-sticky-bg);
    min-width: 132px;
    max-width: 154px;
    white-space: normal;
    box-shadow: var(--table-sticky-shadow);
  }
  .results-table th.th-name {
    z-index: 12;
    background-color: var(--table-head-bg);
  }
  .results-table tbody tr:nth-child(even) td.td-pkg,
  .results-table tbody tr:nth-child(even) td.td-rank,
  .results-table tbody tr:nth-child(even) td.td-name {
    background-color: var(--table-sticky-zebra-bg);
  }
  .results-table tbody tr.row-selected td.td-pkg,
  .results-table tbody tr.row-selected td.td-rank,
  .results-table tbody tr.row-selected td.td-name {
    background-color: var(--color-primary-soft);
  }
}

/* ======================================================== */
/* --- ESM MANAGER INTEGRATION (SESJA + PAKIETY)        --- */
/* ======================================================== */
.esm-scope-switch {
  display: inline-flex;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-strong);
  border-radius: 8px;
  padding: 2px;
  gap: 2px;
}

.scope-btn {
  border: none;
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 0.78rem;
  font-weight: 700;
  padding: 4px 8px;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.scope-btn.active {
  background: var(--color-primary);
  color: #ffffff;
}

.btn-esm-action,
.btn-esm-import,
.btn-esm-connect-link {
  border: 1px solid var(--color-info-border);
  background: var(--color-info-soft);
  color: var(--color-info-text);
  font-size: 0.82rem;
  font-weight: 700;
  padding: 6px 10px;
  border-radius: 8px;
  cursor: pointer;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  transition: all 0.15s ease;
}

.btn-esm-action:hover,
.btn-esm-import:hover,
.btn-esm-connect-link:hover,
.btn-esm-import.open {
  filter: brightness(0.95);
}

.esm-import-panel {
  border-top: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  padding: 12px 16px;
}

.esm-panel-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 10px;
}

.esm-panel-title-wrap {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  color: var(--color-text);
}

.esm-panel-sub {
  font-size: 0.82rem;
  color: var(--color-text-secondary);
}

.esm-panel-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.btn-esm-panel-sync,
.btn-esm-import-all {
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 0.8rem;
  font-weight: 700;
  padding: 6px 10px;
  border-radius: 8px;
  cursor: pointer;
}

.btn-esm-import-all {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: #ffffff;
}

.btn-esm-import-all:hover {
  background: var(--color-primary-hover);
}

.esm-action-msg {
  margin: 0 0 10px 0;
  font-size: 0.84rem;
  font-weight: 600;
  color: var(--color-info-text);
  background: var(--color-info-soft);
  padding: 6px 10px;
  border-radius: 6px;
}

.esm-teams-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 10px;
}

.esm-team-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 10px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.esm-my-card {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
}

.esm-team-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
}

.esm-team-badge {
  display: inline-block;
  font-size: 0.72rem;
  font-weight: 700;
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  padding: 2px 6px;
  border-radius: 6px;
  margin-right: 6px;
}

.esm-team-badge.friend {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
}

.esm-team-name {
  font-size: 0.92rem;
  color: var(--color-text);
}

.esm-team-meta {
  font-size: 0.76rem;
  color: var(--color-text-muted);
  white-space: nowrap;
}

.esm-team-btns {
  display: flex;
  gap: 6px;
}

.btn-esm-card-select,
.btn-esm-card-pkg {
  flex: 1;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 0.78rem;
  font-weight: 700;
  padding: 5px 8px;
  border-radius: 7px;
  cursor: pointer;
}

.btn-esm-card-pkg {
  background: var(--color-info-soft);
  border-color: var(--color-info-border);
  color: var(--color-info-text);
}

.btn-esm-card-select:hover {
  background: var(--color-surface-subtle);
}

.btn-esm-card-pkg:hover {
  filter: brightness(0.96);
}

.esm-badge {
  display: inline-flex;
  align-items: center;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 700;
  vertical-align: middle;
}

.esm-badge.esm-starter {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}

.esm-badge.esm-bench {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
}

.results-table tr.row-esm-starter:not(.row-selected) {
  background-color: var(--color-warning-soft);
}

.results-table tr.row-esm-bench:not(.row-selected) {
  background-color: var(--color-surface-subtle);
}

.drawer-header-flex {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.drawer-esm-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}

.s-fs-btn {
  width: 100%;
  border: 1px solid var(--color-info-border);
  background: var(--color-info-soft);
  color: var(--color-info-text);
  font-size: 0.74rem;
  font-weight: 700;
  padding: 6px 10px;
  border-radius: 7px;
  cursor: pointer;
}

.sml-col-head {
  display: grid;
  grid-template-columns: 24px 32px minmax(0, 1fr) 76px 50px;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  font-size: 0.65rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--color-text-muted);
}

.sml-h-jumps,
.sml-h-total {
  text-align: right;
}

.sml-compact-row {
  display: grid;
  grid-template-columns: 24px 32px minmax(0, 1fr) 76px 50px;
  align-items: center;
  gap: 6px;
}

.sml-chk {
  display: flex;
  align-items: center;
  justify-content: center;
}

.sml-rank {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.78rem;
}

.sml-identity {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.sml-name {
  font-size: 0.8rem;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.esm-dot {
  font-size: 0.72rem;
  flex-shrink: 0;
}

.sml-jumps {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  font-size: 0.72rem;
  color: var(--color-text-secondary);
  line-height: 1.25;
}

.sml-total {
  text-align: right;
  font-size: 0.8rem;
  color: var(--color-text);
}

.sml-expanded-details {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 7px;
  border-top: 1px dashed var(--color-border-strong);
}

.sml-exp-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.session-table-fullscreen {
  position: fixed;
  inset: 0;
  z-index: 10500;
  background: var(--color-surface);
  overflow: auto;
}

.session-fs-bar {
  position: sticky;
  top: 0;
  left: 0;
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  background: #0f172a;
  color: #ffffff;
  font-size: 0.8rem;
}

.btn-session-fs-close {
  border: 1px solid rgba(255, 255, 255, 0.35);
  background: rgba(255, 255, 255, 0.14);
  color: #ffffff;
  border-radius: 6px;
  padding: 4px 10px;
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
}

.squad-origin-tag {
  font-size: 0.7rem;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 5px;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  white-space: nowrap;
}

@media (max-width: 768px), (max-width: 960px) and (max-height: 520px) {
  .mobile-desktop-hint {
    display: block;
    background: var(--color-info-soft);
    color: var(--color-info-text);
    border: 1px solid var(--color-info-border);
    border-radius: 8px;
    padding: 8px 11px;
    margin-bottom: 10px;
    font-size: 0.76rem;
    font-weight: 600;
    line-height: 1.35;
  }
}
</style>
