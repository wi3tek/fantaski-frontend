<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '@/api/client'
import { useAuth } from '@/stores/auth'
import { useNotifications } from '@/stores/notifications'
import { useI18n } from '@/i18n'
import { PICKS_COUNT_OPTIONS, SEASON_OPTIONS, useDraftUiHelpers } from '@/utils/draftUi'
import { getCurrentFisSeason } from '@/utils/season'
import SkiLoader from '@/components/SkiLoader.vue'
import AppSelect, { type AppSelectOption } from '@/components/AppSelect.vue'

const auth = useAuth()
const route = useRoute()
const router = useRouter()
const { t, formatJumpersCount } = useI18n()
const { fetchNotifications, lastDraftEvent } = useNotifications()
const {
  tournamentOptions,
  categoryLabels,
  statusLabels,
  formatCutoffOptionLabel,
  getSelectedCutoffCompLabel,
} = useDraftUiHelpers()

const myUserId = computed(() => auth.user.value?.id || '')

const isLoadingList = ref(true)
const isBusy = ref(false)
const errorMsg = ref('')
const successMsg = ref('')
const hubFilter = ref<'all' | 'active' | 'lobby' | 'invites'>('all')

const eligibility = ref<{ eligible: boolean; reason: string; active_leagues_count: number; role: string }>({
  eligible: true,
  reason: '',
  active_leagues_count: 0,
  role: 'USER',
})
const leagues = ref<any[]>([])

// Modale tworzenia i dołączania (odseparowane od listy lig)
const showCreateModal = ref(false)
const showJoinModal = ref(false)
const joinCodeInput = ref('')
const createForm = ref({
  name: '',
  category_code: 'WC',
  season: getCurrentFisSeason(),
  picks_per_player: 6,
  order_mode: 'CUSTOM',
  scoring_from_date: '',
  scoring_to_date: '',
})
const createCutoffPreview = ref<{
  finished_competitions: any[]
  upcoming_competitions: any[]
  competition_options: any[]
  recommended_scoring_from_date: string
  recommended_scoring_to_date: string
}>({
  finished_competitions: [],
  upcoming_competitions: [],
  competition_options: [],
  recommended_scoring_from_date: '',
  recommended_scoring_to_date: '',
})
const createShowCustomDates = ref(false)

const getParticipantStatus = (lg: any) =>
  (lg.participants || []).find((p: any) => p.user_id === myUserId.value)?.status || ''

const acceptedCount = (lg: any) =>
  (lg.participants || []).filter((p: any) => p.status === 'ACCEPTED').length

const pendingInvites = computed(() =>
  leagues.value.filter((lg) => lg.status === 'LOBBY' && getParticipantStatus(lg) === 'INVITED')
)

const activeLeagues = computed(() =>
  leagues.value.filter((lg) => lg.status !== 'LOBBY' && getParticipantStatus(lg) === 'ACCEPTED')
)

const lobbyLeagues = computed(() =>
  leagues.value.filter((lg) => lg.status === 'LOBBY' && getParticipantStatus(lg) === 'ACCEPTED')
)

const filteredLeagues = computed(() => {
  if (hubFilter.value === 'invites') return pendingInvites.value
  if (hubFilter.value === 'active') return activeLeagues.value
  if (hubFilter.value === 'lobby') return lobbyLeagues.value
  return leagues.value
})

const formatPts = (val: number | string | null | undefined): string => {
  const num = Number(val || 0)
  const r = Math.round(num * 10) / 10
  if (Math.abs(r) < 1e-9) return '0'
  return Number.isInteger(r) ? String(r) : r.toFixed(1)
}

const myStandingRow = (lg: any) => {
  const row = (lg.standings || []).find((r: any) => r.user_id === myUserId.value)
  if (row) return row
  if (lg.my_rank != null && lg.my_points != null) {
    return { rank: lg.my_rank, total_points: lg.my_points }
  }
  return null
}

const currentTurnPlayerName = (lg: any) => {
  if (!lg?.current_turn_user_id) return ''
  const p = (lg.participants || []).find((x: any) => x.user_id === lg.current_turn_user_id)
  return p?.name || t('draft.playerFallback')
}

const loadCutoffPreview = async (season: string, categoryCode: string) => {
  try {
    const data = await api.get<any>(
      `/draft/cutoff-preview?season=${encodeURIComponent(season)}&category_code=${encodeURIComponent(categoryCode)}`
    )
    createCutoffPreview.value = {
      finished_competitions: data.finished_competitions || [],
      upcoming_competitions: data.upcoming_competitions || [],
      competition_options: data.competition_options || [],
      recommended_scoring_from_date: data.recommended_scoring_from_date || '',
      recommended_scoring_to_date: data.recommended_scoring_to_date || '',
    }
    createForm.value.scoring_from_date = createCutoffPreview.value.recommended_scoring_from_date
    createForm.value.scoring_to_date = createCutoffPreview.value.recommended_scoring_to_date
  } catch {
    // ignore
  }
}

watch(
  () => [createForm.value.season, createForm.value.category_code],
  ([s, c]) => {
    if (showCreateModal.value && s && c) {
      loadCutoffPreview(String(s), String(c))
    }
  }
)

const onCutoffCompetitionChange = (nextVal: string | number) => {
  const val = String(nextVal)
  if (val === '__CUSTOM__') {
    createShowCustomDates.value = true
    return
  }
  createForm.value.scoring_from_date = val
}

const tournamentSelectOptions = computed<AppSelectOption[]>(() =>
  tournamentOptions.value.map((tOpt) => ({
    value: tOpt.code,
    label: tOpt.label,
  })),
)

const seasonSelectOptions = computed<AppSelectOption[]>(() =>
  SEASON_OPTIONS.map((yr, idx) => ({
    value: yr,
    label: idx === 0 ? t('draft.seasonCurrent', { y: yr }) : t('draft.seasonBack', { y: yr }),
  })),
)

const picksCountSelectOptions = computed<AppSelectOption[]>(() =>
  PICKS_COUNT_OPTIONS.map((cnt) => ({
    value: cnt,
    label: cnt === 6 ? t('draft.picksDefault', { n: cnt }) : t('draft.picksOpt', { n: cnt }),
  })),
)

const orderModeSelectOptions = computed<AppSelectOption[]>(() => [
  { value: 'CUSTOM', label: t('draft.orderCustom') },
  { value: 'RANDOM', label: t('draft.orderRandom') },
])

const createCutoffSelectOptions = computed<AppSelectOption[]>(() => [
  { value: '', label: t('draft.allTournaments') },
  ...createCutoffPreview.value.competition_options.map((opt) => ({
    value: opt.date,
    label: formatCutoffOptionLabel(opt),
  })),
  { value: '__CUSTOM__', label: t('draft.customDateOpt') },
])

const openCreateModal = async () => {
  errorMsg.value = ''
  successMsg.value = ''
  showJoinModal.value = false
  showCreateModal.value = true
  await loadCutoffPreview(createForm.value.season, createForm.value.category_code)
}

const openJoinModal = () => {
  errorMsg.value = ''
  successMsg.value = ''
  showCreateModal.value = false
  showJoinModal.value = true
}

const onJoinCodeInput = () => {
  joinCodeInput.value = joinCodeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
}

const refreshSingleLeague = async (leagueId: string) => {
  try {
    const detail = await api.get<any>(`/draft/leagues/${encodeURIComponent(leagueId)}`)
    if (!detail?.id) return
    const idx = leagues.value.findIndex((lg) => lg.id === detail.id)
    if (idx >= 0) {
      const next = leagues.value.slice()
      next[idx] = detail
      leagues.value = next
    } else {
      await fetchLeaguesList(true)
    }
  } catch {
    await fetchLeaguesList(true)
  }
}

const fetchLeaguesList = async (silent = false) => {
  if (!silent) isLoadingList.value = true
  try {
    const data = await api.get<any>('/draft/leagues')
    eligibility.value = data.eligibility || eligibility.value
    leagues.value = data.leagues || []
  } catch (e: any) {
    if (!silent) errorMsg.value = e.message || t('draft.errLoadLeagues')
  } finally {
    if (!silent) isLoadingList.value = false
  }
}

const createLeague = async () => {
  errorMsg.value = ''
  if (!createForm.value.name.trim()) {
    errorMsg.value = t('draft.errLeagueName')
    return
  }
  isBusy.value = true
  try {
    const created = await api.post<any>('/draft/leagues', {
      name: createForm.value.name.trim(),
      category_code: createForm.value.category_code,
      season: createForm.value.season,
      picks_per_player: Number(createForm.value.picks_per_player || 6),
      order_mode: createForm.value.order_mode,
      scoring_from_date: createForm.value.scoring_from_date || '',
      scoring_to_date: createForm.value.scoring_to_date || '',
    })
    showCreateModal.value = false
    createForm.value.name = ''
    await fetchNotifications()
    router.push(`/draft/league/${created.id}`)
  } catch (e: any) {
    errorMsg.value = e.message || t('draft.errCreate')
  } finally {
    isBusy.value = false
  }
}

const joinByCode = async () => {
  errorMsg.value = ''
  const code = joinCodeInput.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (code.length < 6) {
    errorMsg.value = t('draft.errBadCode')
    return
  }
  isBusy.value = true
  try {
    const joined = await api.post<any>('/draft/leagues/join-by-code', { code })
    showJoinModal.value = false
    joinCodeInput.value = ''
    await fetchNotifications()
    router.push(`/draft/league/${joined.id}`)
  } catch (e: any) {
    errorMsg.value = e.message || t('draft.errJoin')
  } finally {
    isBusy.value = false
  }
}

const respondInviteFromHub = async (leagueId: string, action: 'accept' | 'decline') => {
  errorMsg.value = ''
  successMsg.value = ''
  isBusy.value = true
  try {
    await api.post<any>(`/draft/leagues/${encodeURIComponent(leagueId)}/respond`, { action })
    await fetchNotifications()
    if (action === 'accept') {
      router.push(`/draft/league/${leagueId}`)
    } else {
      successMsg.value = t('draft.okDeclined')
      await fetchLeaguesList(true)
    }
  } catch (e: any) {
    errorMsg.value = e.message || t('draft.errRespond')
  } finally {
    isBusy.value = false
  }
}

// Pełna kompatybilność wsteczna ze starymi linkami /draft?league=<id>
const redirectIfLegacyLeagueQuery = () => {
  const qLid = route.query.league
  if (typeof qLid === 'string' && qLid.trim()) {
    router.replace(`/draft/league/${encodeURIComponent(qLid.trim())}`)
    return true
  }
  return false
}

watch(
  () => route.query.league,
  () => {
    redirectIfLegacyLeagueQuery()
  }
)

watch(lastDraftEvent, (ev) => {
  if (!ev) return
  if (ev.league_id && ev.event !== 'league_deleted' && leagues.value.some((lg) => lg.id === ev.league_id)) {
    refreshSingleLeague(ev.league_id)
    return
  }
  fetchLeaguesList(true)
})

const isAnyModalOpen = computed(() => Boolean(showCreateModal.value || showJoinModal.value))
let savedBodyOverflow: string | null = null

const syncBodyScrollLock = (locked: boolean) => {
  if (typeof document === 'undefined') return
  if (locked) {
    if (savedBodyOverflow === null) {
      savedBodyOverflow = document.body.style.overflow
    }
    document.body.style.overflow = 'hidden'
  } else if (savedBodyOverflow !== null) {
    document.body.style.overflow = savedBodyOverflow
    savedBodyOverflow = null
  }
}

watch(isAnyModalOpen, (open) => {
  syncBodyScrollLock(open)
})

onMounted(async () => {
  if (redirectIfLegacyLeagueQuery()) return
  await fetchLeaguesList(false)
})

onUnmounted(() => {
  syncBodyScrollLock(false)
})
</script>

<template>
  <div class="draft-hub-page">
    <div class="draft-hub-container">
      <!-- HERO HUB (FPL DRAFT STYLE W KOLORYSTYCE FANTASKI) -->
      <header class="hub-hero">
        <div class="hub-hero-copy">
          <div class="hub-eyebrow-row">
            <span class="hub-eyebrow">FantaSKI DRAFT</span>
            <span class="plan-pill">
              {{ auth.isPro.value ? t('draft.proPill') : t('draft.freePill', { count: eligibility.active_leagues_count }) }}
            </span>
          </div>
          <h1>{{ t('nav.draft') }} {{ t('draft.heroSuffix') }}</h1>
          <p class="hero-sub">{{ t('draft.subtitle') }}</p>
        </div>

        <div class="hub-hero-actions">
          <button
            type="button"
            class="btn-hero-join"
            :disabled="!eligibility.eligible"
            :title="!eligibility.eligible ? eligibility.reason : t('draft.joinTooltip')"
            @click="openJoinModal"
          >
            {{ t('draft.joinBtn') }}
          </button>
          <button
            type="button"
            class="btn-hero-create"
            :disabled="!eligibility.eligible"
            :title="!eligibility.eligible ? eligibility.reason : t('draft.createTooltip')"
            @click="openCreateModal"
          >
            {{ t('draft.createBtn') }}
          </button>
        </div>
      </header>

      <div v-if="!eligibility.eligible" class="alert-box warn"><span>⚠️</span> {{ eligibility.reason }}</div>
      <div v-if="errorMsg" class="alert-box error"><span>❌</span> {{ errorMsg }}</div>
      <div v-if="successMsg" class="alert-box success"><span>✅</span> {{ successMsg }}</div>

      <!-- SEKCJA ZAPROSZEŃ (WYSUNIĘTA NA PIERWSZY PLAN) -->
      <section v-if="pendingInvites.length > 0" class="invites-spotlight">
        <div class="section-heading">
          <h2>{{ t('draft.invitesSectionTitle', { count: pendingInvites.length }) }}</h2>
        </div>
        <div class="invites-cards-grid">
          <div v-for="inv in pendingInvites" :key="inv.id" class="invite-spotlight-card">
            <div class="inv-card-info">
              <div class="inv-badges">
                <span class="cat-chip">{{ categoryLabels[inv.category_code] || inv.category_code }}</span>
                <span class="season-chip">{{ inv.season }}</span>
              </div>
              <h3>{{ inv.name }}</h3>
              <p>
                {{ t('draft.creatorLabel') }} <strong>{{ inv.creator_name }}</strong>
                • {{ formatJumpersCount(inv.picks_per_player) }}
                • {{ t('draft.fromLabel') }} <strong>{{ inv.scoring_from_date || t('draft.allFeminine') }}</strong>
              </p>
            </div>
            <div class="inv-card-actions">
              <button
                type="button"
                class="btn-accept"
                :disabled="isBusy"
                @click="respondInviteFromHub(inv.id, 'accept')"
              >
                {{ t('draft.acceptInvite') }}
              </button>
              <button
                type="button"
                class="btn-decline"
                :disabled="isBusy"
                @click="respondInviteFromHub(inv.id, 'decline')"
              >
                {{ t('draft.declineInvite') }}
              </button>
              <RouterLink :to="`/draft/league/${inv.id}`" class="btn-outline-dark">
                {{ t('draft.openRoomBtn') }}
              </RouterLink>
            </div>
          </div>
        </div>
      </section>

      <SkiLoader v-if="isLoadingList" :text="t('draft.loadingLeagues')" />

      <!-- TWOJE LIGI DRAFTA -->
      <section v-else class="hub-leagues-section">
        <div class="hub-bar">
          <h2>{{ t('draft.myLeaguesCount', { count: leagues.length }) }}</h2>
          <div v-if="leagues.length > 0" class="hub-filter-pills">
            <button
              type="button"
              class="hub-pill"
              :class="{ active: hubFilter === 'all' }"
              @click="hubFilter = 'all'"
            >
              {{ t('draft.hubFilterAll', { count: leagues.length }) }}
            </button>
            <button
              type="button"
              class="hub-pill"
              :class="{ active: hubFilter === 'active' }"
              @click="hubFilter = 'active'"
            >
              {{ t('draft.hubFilterActive', { count: activeLeagues.length }) }}
            </button>
            <button
              type="button"
              class="hub-pill"
              :class="{ active: hubFilter === 'lobby' }"
              @click="hubFilter = 'lobby'"
            >
              {{ t('draft.hubFilterLobby', { count: lobbyLeagues.length }) }}
            </button>
            <button
              v-if="pendingInvites.length > 0"
              type="button"
              class="hub-pill pill-warn"
              :class="{ active: hubFilter === 'invites' }"
              @click="hubFilter = 'invites'"
            >
              {{ t('draft.hubFilterInvites', { count: pendingInvites.length }) }}
            </button>
          </div>
        </div>

        <div v-if="leagues.length === 0" class="hub-empty-card">
          <div class="hub-empty-icon">🏆</div>
          <h3>{{ t('draft.noLeagues') }}</h3>
          <p>{{ t('draft.hubNoLeaguesSub') }}</p>
          <div class="hub-empty-actions">
            <button type="button" class="btn-primary" @click="openCreateModal">{{ t('draft.createBtn') }}</button>
            <button type="button" class="btn-secondary" @click="openJoinModal">{{ t('draft.joinBtn') }}</button>
          </div>
        </div>

        <div v-else class="hub-cards-grid">
          <RouterLink
            v-for="lg in filteredLeagues"
            :key="lg.id"
            :to="`/draft/league/${lg.id}`"
            class="league-hub-card"
            :class="[
              `status-${String(lg.status || '').toLowerCase()}`,
              {
                'is-my-turn': lg.status === 'ACTIVE_DRAFT' && lg.current_turn_user_id === myUserId,
                'is-invited': lg.status === 'LOBBY' && getParticipantStatus(lg) === 'INVITED',
              },
            ]"
          >
            <div class="lhc-accent-bar"></div>

            <div class="lhc-inner">
              <div class="lhc-top">
                <div class="lhc-chips">
                  <span class="cat-chip">{{ lg.category_code }}</span>
                  <span class="season-chip">{{ lg.season }}</span>
                </div>
                <span class="status-pill" :class="String(lg.status || '').toLowerCase()">
                  <span class="status-dot" :class="String(lg.status || '').toLowerCase()"></span>
                  {{ statusLabels[lg.status] || lg.status }}
                </span>
              </div>

              <div class="lhc-title-block">
                <h3>{{ lg.name }}</h3>
                <small>{{ t('draft.hostLabel') }} <strong>{{ lg.creator_name }}</strong></small>
              </div>

              <div class="lhc-stats-strip">
                <div class="lhc-stat">
                  <span class="lhc-stat-label">{{ t('draft.ruleSquadSize') }}</span>
                  <strong>{{ formatJumpersCount(lg.picks_per_player) }}</strong>
                </div>
                <div class="lhc-stat">
                  <span class="lhc-stat-label">{{ t('draft.thPlayer') }}</span>
                  <strong>{{ t('draft.hubPlayersCount', { count: acceptedCount(lg) }) }}</strong>
                </div>
                <div class="lhc-stat">
                  <span class="lhc-stat-label">{{ t('draft.ruleScoringFrom') }}</span>
                  <strong>{{ lg.scoring_from_date || t('draft.allFeminine') }}</strong>
                </div>
              </div>

              <!-- Live status strip wewnątrz karty -->
              <div class="lhc-live-area">
                <template v-if="lg.status === 'LOBBY' && getParticipantStatus(lg) === 'INVITED'">
                  <span class="mini-alert invite">{{ t('draft.miniInvite') }}</span>
                </template>
                <template v-else-if="lg.status === 'ACTIVE_DRAFT'">
                  <div class="lhc-draft-progress">
                    <div class="lhc-dp-top">
                      <span v-if="lg.current_turn_user_id === myUserId" class="mini-alert turn">{{ t('draft.miniMyTurn') }}</span>
                      <span v-else class="lhc-turn-other">{{ t('draft.hubCurrentTurn') }} <strong>{{ currentTurnPlayerName(lg) }}</strong></span>
                      <small>{{ t('draft.hubDraftProgress', { pick: (lg.current_pick_index ?? 0) + 1, total: lg.total_picks ?? 0, round: lg.current_round || 1 }) }}</small>
                    </div>
                    <div class="lhc-progress-track">
                      <div
                        class="lhc-progress-fill"
                        :style="{ width: `${Math.round(((lg.current_pick_index || 0) / Math.max(1, lg.total_picks || 1)) * 100)}%` }"
                      ></div>
                    </div>
                  </div>
                </template>
                <template v-else-if="lg.status === 'DRAFT_FINISHED'">
                  <span v-if="lg.creator_id === myUserId" class="mini-alert launch">{{ t('draft.miniLaunch') }}</span>
                  <span v-else class="lhc-turn-other">{{ t('draft.statusFinished') }}</span>
                </template>
                <template v-else-if="(lg.status === 'LEAGUE_ACTIVE' || lg.status === 'COMPLETED') && myStandingRow(lg)">
                  <div class="lhc-standing-row" :class="{ 'is-leader': Number(myStandingRow(lg).rank) === 1 }">
                    <span class="lhc-rank-badge">
                      {{ t('draft.hubYourRank') }}: <strong>#{{ myStandingRow(lg).rank }} / {{ acceptedCount(lg) }}</strong>
                    </span>
                    <span class="lhc-pts-badge">
                      <strong>{{ formatPts(myStandingRow(lg).total_points) }}</strong> {{ t('common.pts') }}
                    </span>
                  </div>
                </template>
              </div>

              <div class="lhc-footer">
                <span class="lhc-cta">{{ t('draft.openRoomBtn') }} →</span>
              </div>
            </div>
          </RouterLink>
        </div>
      </section>
    </div>

    <!-- MODAL: DOŁĄCZ DO LIGI PO KODZIE -->
    <div v-if="showJoinModal" class="draft-modal-overlay" @click.self="showJoinModal = false">
      <div class="draft-modal-card compact">
        <div class="dm-header">
          <div>
            <h3>{{ t('draft.joinTitle') }}</h3>
            <p class="subtitle">{{ t('draft.joinSub') }}</p>
          </div>
          <button type="button" class="dm-close" @click="showJoinModal = false" :aria-label="t('common.close')">&times;</button>
        </div>
        <div class="dm-body">
          <div v-if="errorMsg" class="alert-box error mb-2"><span>❌</span> {{ errorMsg }}</div>
          <div class="join-code-row">
            <input
              v-model="joinCodeInput"
              type="text"
              class="form-input invite-code-input"
              maxlength="12"
              :placeholder="t('draft.joinPh')"
              @input="onJoinCodeInput"
              @keyup.enter="joinByCode"
            />
            <button
              type="button"
              class="btn-primary"
              :disabled="isBusy || joinCodeInput.trim().length < 6"
              @click="joinByCode"
            >
              {{ t('draft.joinConfirm') }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- MODAL: KREATOR NOWEJ LIGI -->
    <div v-if="showCreateModal" class="draft-modal-overlay" @click.self="showCreateModal = false">
      <div class="draft-modal-card wide">
        <div class="dm-header">
          <div>
            <h3>{{ t('draft.createTitle') }}</h3>
            <p class="subtitle">{{ t('draft.createSub') }}</p>
          </div>
          <button type="button" class="dm-close" @click="showCreateModal = false" :aria-label="t('common.close')">&times;</button>
        </div>
        <div class="dm-body">
          <div v-if="errorMsg" class="alert-box error mb-2"><span>❌</span> {{ errorMsg }}</div>
          <div class="create-grid">
            <div class="form-group">
              <label>{{ t('draft.leagueName') }}</label>
              <input v-model="createForm.name" type="text" class="form-input" :placeholder="t('draft.leagueNamePh')" />
            </div>
            <div class="form-group">
              <label>{{ t('draft.tournament') }}</label>
              <AppSelect
                v-model="createForm.category_code"
                :title="t('draft.tournament')"
                :options="tournamentSelectOptions"
              />
            </div>
            <div class="form-group">
              <label>{{ t('common.season') }}</label>
              <AppSelect
                v-model="createForm.season"
                :title="t('common.season')"
                :options="seasonSelectOptions"
              />
            </div>
            <div class="form-group">
              <label>{{ t('draft.picksCount') }}</label>
              <AppSelect
                v-model="createForm.picks_per_player"
                :title="t('draft.picksCount')"
                :options="picksCountSelectOptions"
              />
            </div>
            <div class="form-group">
              <label>{{ t('draft.snakeOrder') }}</label>
              <AppSelect
                v-model="createForm.order_mode"
                :title="t('draft.snakeOrder')"
                :options="orderModeSelectOptions"
              />
            </div>
            <div class="form-group">
              <label>{{ t('draft.countFrom') }}</label>
              <AppSelect
                :model-value="createCutoffPreview.competition_options.some((o) => o.date === createForm.scoring_from_date) ? createForm.scoring_from_date : '__CUSTOM__'"
                :title="t('draft.countFrom')"
                :options="createCutoffSelectOptions"
                @update:model-value="onCutoffCompetitionChange"
              />
            </div>
            <template v-if="createShowCustomDates || !createCutoffPreview.competition_options.length">
              <div class="form-group">
                <label>{{ t('draft.dateFromExact') }}</label>
                <input v-model="createForm.scoring_from_date" type="date" class="form-input" />
              </div>
              <div class="form-group">
                <label>{{ t('draft.dateToExact') }}</label>
                <input v-model="createForm.scoring_to_date" type="date" class="form-input" />
              </div>
            </template>
            <div class="form-group checkbox-group">
              <div class="cutoff-toggle-line">
                <small class="hint-text">
                  {{ t('draft.chosenStart') }} <strong>{{ getSelectedCutoffCompLabel(createForm.scoring_from_date, createCutoffPreview.competition_options) }}</strong>
                  <template v-if="createForm.scoring_to_date"> • {{ t('draft.toPrefix') }} {{ createForm.scoring_to_date }}</template>.
                </small>
                <button type="button" class="btn-link-xs" @click="createShowCustomDates = !createShowCustomDates">
                  {{ createShowCustomDates ? t('draft.hideManualDates') : t('draft.adjustManualDates') }}
                </button>
              </div>
            </div>
          </div>
        </div>
        <div class="dm-footer">
          <button type="button" class="btn-secondary" @click="showCreateModal = false">{{ t('common.cancel') }}</button>
          <button type="button" class="btn-primary" :disabled="isBusy" @click="createLeague">
            {{ isBusy ? t('draft.creating') : t('draft.createSubmit') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.draft-hub-page {
  padding: 20px 16px 48px;
  background: var(--color-bg);
  min-height: calc(100vh - 70px);
}

.draft-hub-container {
  max-width: 1320px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 20px;
  min-width: 0;
}

/* HERO */
.hub-hero {
  background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%);
  color: #ffffff;
  border-radius: 16px;
  padding: 24px 26px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 18px;
  box-shadow: 0 12px 28px rgba(15, 23, 42, 0.14);
  border: 1px solid rgba(56, 189, 248, 0.22);
}

.hub-hero-copy {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.hub-eyebrow-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.hub-eyebrow {
  display: inline-block;
  font-size: 0.72rem;
  font-weight: 800;
  letter-spacing: 0.12em;
  color: #38bdf8;
  text-transform: uppercase;
}

.plan-pill {
  background: rgba(15, 23, 42, 0.48);
  border: 1px solid rgba(148, 163, 184, 0.35);
  color: #e2e8f0;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 700;
}

.hub-hero h1 {
  margin: 0;
  font-size: 1.65rem;
  line-height: 1.2;
}

.hero-sub {
  margin: 0;
  color: #cbd5e1;
  font-size: 0.9rem;
  max-width: 660px;
  line-height: 1.45;
}

.hub-hero-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.btn-hero-join {
  background: rgba(255, 255, 255, 0.14);
  color: #ffffff;
  border: 1px solid rgba(255, 255, 255, 0.35);
  border-radius: 10px;
  padding: 10px 16px;
  min-height: 42px;
  font-weight: 700;
  font-size: 0.88rem;
  cursor: pointer;
  transition: background 0.14s;
}

.btn-hero-join:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.24);
}

.btn-hero-create {
  background: linear-gradient(135deg, #0284c7, #0ea5e9);
  color: #ffffff;
  border: none;
  border-radius: 10px;
  padding: 10px 18px;
  min-height: 42px;
  font-weight: 800;
  font-size: 0.88rem;
  cursor: pointer;
  box-shadow: 0 6px 14px rgba(2, 132, 199, 0.35);
  transition: filter 0.14s, transform 0.14s;
}

.btn-hero-create:hover:not(:disabled) {
  filter: brightness(1.07);
  transform: translateY(-1px);
}

.btn-hero-join:disabled,
.btn-hero-create:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.alert-box {
  padding: 11px 14px;
  border-radius: 10px;
  font-size: 0.88rem;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 8px;
}
.alert-box.error { background: var(--color-danger-soft); border: 1px solid #fecaca; color: var(--color-danger-text); }
.alert-box.success { background: var(--color-success-soft); border: 1px solid #bbf7d0; color: var(--color-success-text); }
.alert-box.warn { background: var(--color-warning-soft); border: 1px solid #fde68a; color: var(--color-warning-text); }
.mb-2 { margin-bottom: 12px; }

/* Zaproszenia */
.invites-spotlight {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.section-heading h2 {
  margin: 0;
  font-size: 1.05rem;
  color: #1e3a8a;
}

.invites-cards-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(310px, 1fr));
  gap: 12px;
}

.invite-spotlight-card {
  background: linear-gradient(135deg, #eff6ff 0%, #f0f9ff 100%);
  border: 1.5px solid #93c5fd;
  border-radius: 14px;
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 12px;
}

.inv-badges {
  display: flex;
  gap: 6px;
  margin-bottom: 6px;
}

.inv-card-info h3 {
  margin: 0 0 4px;
  color: var(--color-text);
  font-size: 1.08rem;
}

.inv-card-info p {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 0.84rem;
}

.inv-card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.btn-accept {
  background: #16a34a;
  color: #ffffff;
  border: none;
  border-radius: 8px;
  padding: 8px 13px;
  font-weight: 700;
  font-size: 0.84rem;
  cursor: pointer;
}

.btn-decline {
  background: var(--color-surface);
  color: var(--color-danger-text);
  border: 1px solid #fecaca;
  border-radius: 8px;
  padding: 8px 12px;
  font-weight: 700;
  font-size: 0.84rem;
  cursor: pointer;
}

.btn-outline-dark {
  background: #0f172a;
  color: #ffffff;
  text-decoration: none;
  border-radius: 8px;
  padding: 8px 12px;
  font-weight: 700;
  font-size: 0.82rem;
}

/* Główny pasek lig */
.hub-leagues-section {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.hub-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.hub-bar h2 {
  margin: 0;
  font-size: 1.15rem;
  color: var(--color-text);
}

.hub-filter-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.hub-pill {
  background: var(--color-surface);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
  border-radius: 999px;
  padding: 6px 13px;
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.14s, color 0.14s, border-color 0.14s;
}

.hub-pill:hover {
  border-color: var(--color-border-strong);
  color: var(--color-text);
}

.hub-pill.active {
  background: var(--color-primary);
  color: #ffffff;
  border-color: var(--color-primary);
}

.hub-pill.pill-warn.active {
  background: #d97706;
  border-color: #d97706;
}

.hub-empty-card {
  background: var(--color-surface);
  border: 1px dashed var(--color-border);
  border-radius: 16px;
  padding: 40px 24px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.hub-empty-icon {
  font-size: 2.5rem;
}

.hub-empty-card h3 {
  margin: 0;
  color: var(--color-text);
}

.hub-empty-card p {
  margin: 0;
  max-width: 480px;
  color: var(--color-text-muted);
  font-size: 0.9rem;
}

.hub-empty-actions {
  display: flex;
  gap: 10px;
  margin-top: 8px;
  flex-wrap: wrap;
  justify-content: center;
}

/* Siatka Kart Lig (Desktop: 3 kolumny) */
.hub-cards-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
}

.league-hub-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: 14px;
  text-decoration: none;
  color: inherit;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: 0 3px 10px rgba(15, 23, 42, 0.04);
  transition: transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease;
  min-width: 0;
}

.league-hub-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 12px 26px rgba(15, 23, 42, 0.09);
  border-color: #38bdf8;
}

.lhc-accent-bar {
  height: 4px;
  width: 100%;
  background: #cbd5e1;
}

.league-hub-card.status-lobby .lhc-accent-bar {
  background: linear-gradient(90deg, #f59e0b, #fbbf24);
}
.league-hub-card.status-active_draft .lhc-accent-bar {
  background: linear-gradient(90deg, #0284c7, #38bdf8);
}
.league-hub-card.status-draft_finished .lhc-accent-bar {
  background: linear-gradient(90deg, #7c3aed, #a855f7);
}
.league-hub-card.status-league_active .lhc-accent-bar,
.league-hub-card.status-completed .lhc-accent-bar {
  background: linear-gradient(90deg, #16a34a, #34d399);
}

.league-hub-card.is-my-turn {
  border-color: #16a34a;
  box-shadow: 0 6px 20px rgba(22, 163, 74, 0.16);
}
.league-hub-card.is-my-turn .lhc-accent-bar {
  background: linear-gradient(90deg, #16a34a, #22c55e);
}

.league-hub-card.is-invited {
  border-color: #60a5fa;
}

.lhc-inner {
  padding: 16px 18px 14px;
  display: flex;
  flex-direction: column;
  gap: 13px;
  flex: 1;
}

.lhc-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}

.lhc-chips {
  display: flex;
  gap: 6px;
}

.cat-chip {
  background: var(--color-info-soft);
  color: var(--color-info-text);
  font-size: 0.72rem;
  font-weight: 800;
  padding: 3px 8px;
  border-radius: 6px;
}

.season-chip {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.72rem;
  font-weight: 800;
  padding: 3px 8px;
  border-radius: 6px;
}

.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.73rem;
  font-weight: 800;
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  white-space: nowrap;
}

.status-pill.lobby { background: var(--color-warning-soft); color: var(--color-warning-text); }
.status-pill.active_draft { background: var(--color-info-soft); color: var(--color-info-text); }
.status-pill.draft_finished { background: #f3e8ff; color: #6b21a8; }
.status-pill.league_active,
.status-pill.completed { background: var(--color-success-soft); color: var(--color-success-text); }

.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #94a3b8;
}
.status-dot.lobby { background: #f59e0b; }
.status-dot.active_draft { background: #2563eb; }
.status-dot.draft_finished { background: #9333ea; }
.status-dot.league_active,
.status-dot.completed { background: #16a34a; }

.lhc-title-block h3 {
  margin: 0 0 3px;
  font-size: 1.1rem;
  color: var(--color-text);
  line-height: 1.25;
  word-break: break-word;
}

.lhc-title-block small {
  color: var(--color-text-muted);
  font-size: 0.8rem;
}

.lhc-stats-strip {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: 10px;
  padding: 9px 10px;
}

.lhc-stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.lhc-stat-label {
  font-size: 0.67rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-muted);
  font-weight: 700;
}

.lhc-stat strong {
  font-size: 0.82rem;
  color: var(--color-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.lhc-live-area {
  min-height: 36px;
  display: flex;
  align-items: center;
  margin-top: auto;
}

.mini-alert {
  font-size: 0.76rem;
  font-weight: 800;
  padding: 4px 10px;
  border-radius: 999px;
}
.mini-alert.turn { background: var(--color-success-soft); color: var(--color-success-text); border: 1px solid #86efac; }
.mini-alert.invite { background: var(--color-warning-soft); color: var(--color-warning-text); }
.mini-alert.launch { background: #f3e8ff; color: #6b21a8; }

.lhc-draft-progress {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.lhc-dp-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 0.78rem;
}

.lhc-turn-other {
  font-size: 0.8rem;
  color: var(--color-text-muted);
}

.lhc-progress-track {
  height: 7px;
  background: var(--color-border);
  border-radius: 999px;
  overflow: hidden;
}

.lhc-progress-fill {
  height: 100%;
  background: linear-gradient(90deg, #0284c7, #16a34a);
  border-radius: 999px;
}

.lhc-standing-row {
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: linear-gradient(135deg, #0f172a 0%, #172554 100%);
  color: #f8fafc;
  padding: 9px 12px;
  border-radius: 10px;
  font-size: 0.82rem;
  font-variant-numeric: tabular-nums;
}

.lhc-standing-row.is-leader {
  background: linear-gradient(135deg, #064e3b 0%, #0f172a 100%);
  border: 1px solid rgba(52, 211, 153, 0.4);
}

.lhc-standing-row.is-leader .lhc-pts-badge strong {
  color: #86efac;
}

.lhc-pts-badge strong {
  color: #38bdf8;
  font-size: 0.96rem;
}

.lhc-footer {
  border-top: 1px solid var(--color-border-subtle);
  padding-top: 10px;
  display: flex;
  justify-content: flex-end;
}

.lhc-cta {
  font-size: 0.84rem;
  font-weight: 800;
  color: #0284c7;
}

/* Modale Tworzenia / Dołączania */
.draft-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.58);
  backdrop-filter: blur(3px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  z-index: 1200;
}

.draft-modal-card {
  background: var(--color-surface);
  border-radius: 16px;
  width: 100%;
  max-height: 90vh;
  max-height: 90dvh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 24px 48px rgba(15, 23, 42, 0.28);
  overflow: hidden;
}
.draft-modal-card.compact { max-width: 480px; }
.draft-modal-card.wide { max-width: 820px; }

.dm-header {
  padding: 16px 20px;
  background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%);
  color: #ffffff;
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  flex-shrink: 0;
}

.dm-header h3 { margin: 0 0 4px; font-size: 1.12rem; }
.dm-header .subtitle { margin: 0; font-size: 0.82rem; color: #cbd5e1; }

.dm-close {
  background: rgba(255, 255, 255, 0.14);
  border: none;
  color: #ffffff;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  font-size: 1.2rem;
  cursor: pointer;
  flex-shrink: 0;
}

.dm-body {
  padding: 18px 20px;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
}

.dm-footer {
  padding: 12px 20px;
  border-top: 1px solid var(--color-border-subtle);
  background: var(--color-surface-subtle);
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  flex-shrink: 0;
}

.btn-primary {
  background: #0284c7;
  color: #ffffff;
  border: none;
  border-radius: 8px;
  padding: 9px 15px;
  font-weight: 700;
  font-size: 0.88rem;
  cursor: pointer;
}
.btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }

.btn-secondary {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 9px 14px;
  font-weight: 700;
  font-size: 0.86rem;
  cursor: pointer;
}

.join-code-row {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
}

.invite-code-input {
  flex: 1;
  min-width: 180px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 1.05rem;
  font-weight: 800;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.create-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}

.checkbox-group { grid-column: 1 / -1; }

.form-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.form-group label {
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--color-text-secondary);
}
.form-input, .form-select {
  width: 100%;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 9px 10px;
  font-size: 0.88rem;
  background: var(--color-surface);
  box-sizing: border-box;
}

.cutoff-toggle-line {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.hint-text { font-size: 0.78rem; color: var(--color-text-muted); }
.btn-link-xs {
  background: none;
  border: none;
  color: #0284c7;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
  padding: 0;
}

/* Tablet (Lenovo 11": 641px - 1099px) */
@media (min-width: 641px) and (max-width: 1099px) {
  .hub-cards-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .create-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

/* Mobile (Samsung S24: <= 640px) */
@media (max-width: 640px) {
  .draft-hub-page { padding: 12px 10px 36px; overflow-x: clip; }
  .draft-hub-container, .league-hub-card, .invite-spotlight-card, .hub-empty-card, .draft-modal-card {
    min-width: 0;
    width: 100%;
    box-sizing: border-box;
  }

  .hub-hero {
    flex-direction: column;
    align-items: stretch;
    padding: 18px 15px;
    gap: 14px;
  }

  .hub-hero h1 { font-size: 1.35rem; }
  .hero-sub { font-size: 0.84rem; }

  .hub-hero-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    width: 100%;
  }

  .btn-hero-join,
  .btn-hero-create {
    width: 100%;
    padding: 10px 10px;
    font-size: 0.82rem;
    text-align: center;
  }

  .hub-bar {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .hub-filter-pills {
    flex-wrap: nowrap;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    padding-bottom: 2px;
  }

  .hub-pill {
    white-space: nowrap;
    flex-shrink: 0;
  }

  .hub-cards-grid {
    grid-template-columns: 1fr;
    gap: 12px;
  }

  .invites-cards-grid {
    grid-template-columns: 1fr;
  }

  .lhc-inner {
    padding: 14px 14px 12px;
  }

  .draft-modal-overlay {
    padding: 10px;
  }

  .dm-body {
    padding: 14px;
  }

  .join-code-row {
    flex-direction: column;
    align-items: stretch;
  }

  .invite-code-input {
    min-width: 0;
    width: 100%;
  }

  .create-grid {
    grid-template-columns: 1fr;
    gap: 12px;
  }
}
</style>
