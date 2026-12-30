<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { api } from '@/api/client'
import { useAuth } from '@/stores/auth'
import { useI18n } from '@/i18n'
import { getCurrentFisSeason } from '@/utils/season'
import SkiLoader from '@/components/SkiLoader.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import AppIcon from '@/components/AppIcon.vue'
import StatCard from '@/components/StatCard.vue'

interface NextCompetition {
  found: boolean
  place?: string
  country?: string
  country_code?: string
  hill_size?: number
  hill_type?: string
  date?: string
  time?: string
  competition_type?: string
  session_type?: string
  type?: string
  season?: string
  tournament_tag?: string | null
  tournament_season?: string | null
  session_title?: string
  qualification?: {
    date?: string | null
    time?: string | null
    title?: string | null
  } | null
}

interface LiveStatusPayload {
  enabled: boolean
  state: 'LIVE' | 'STARTING_SOON' | 'IDLE'
  pulse_level?: 'strong' | 'soft' | 'none'
  active_session?: { event_place?: string | null; title?: string | null } | null
  next_session?: { event_place?: string | null; title?: string | null } | null
}

interface PodiumEntry {
  rank: number
  fis_code?: string | number | null
  name: string
  country: string
  total_points?: number | null
  distances?: number[]
}

interface RecentSessionItem {
  id: string
  title: string
  date: string
  time: string
  event_id?: string | null
  eventId?: string | null
  weekend_key?: string | null
  event_place: string
  event_country: string
  category_code: string
  session_type: string
  type?: string
  hillSize?: number | null
  hillType?: string
  season?: string
  podium: PodiumEntry[]
}

interface StandingsEntry {
  rank: number
  fis_code: string | number
  name: string
  country: string
  starts: number
  total_points: number
  flag?: string
}

interface DashboardStatsPayload {
  next_competition?: NextCompetition
  latest_competition_id?: string | null
  latest_sessions?: RecentSessionItem[]
  standings?: {
    season?: string
    category?: string
    total_events?: number
    top5?: StandingsEntry[]
  }
}

interface DraftStandingRow {
  user_id: string
  name: string
  rank: number
  total_points: number
}

interface DraftLeagueSummary {
  id: string
  name: string
  status: string
  category_code?: string
  season?: string
  creator_id?: string
  current_turn_user_id?: string | null
  current_pick_index?: number
  total_picks?: number
  current_round?: number | null
  participants?: Array<{
    user_id: string
    name: string
    status: string
  }>
  standings?: DraftStandingRow[]
}

interface EsmStarter {
  fis_code?: string | number | null
  name?: string | null
  fis_name?: string | null
  esm_fullname?: string | null
  country?: string
  flag?: string | null
  price?: number | null
  points?: number | null
}

interface EsmStatusPayload {
  connected: boolean
  team_id?: string | null
  last_synced_at?: string | null
  my_team?: {
    team_name?: string
    value?: number | null
    squad_value?: number | null
    total_points?: number | null
    starters?: EsmStarter[]
    bench?: EsmStarter[]
  } | null
}

const auth = useAuth()
const { t, bcp47Locale, formatSessionType, formatHillType, formatCompetitionTitle, formatTournamentLabel, formatStarts } = useI18n()

const isLoading = ref(true)
const dashboardData = ref<DashboardStatsPayload | null>(null)
const draftLeagues = ref<DraftLeagueSummary[]>([])
const esmStatus = ref<EsmStatusPayload | null>(null)
const liveStatus = ref<LiveStatusPayload>({ enabled: false, state: 'IDLE' })
const statsError = ref<string | null>(null)

// Countdown timer state (cleaned up in onUnmounted)
const nowMs = ref(Date.now())
let countdownTimer: ReturnType<typeof setInterval> | null = null

const myUserId = computed(() => String(auth.user.value?.id || ''))
const firstName = computed(() => {
  const full = (auth.user.value?.name || '').trim()
  if (!full) return 'Skoczku'
  return full.split(/\s+/)[0]
})

const todayLabel = computed(() => {
  try {
    return new Intl.DateTimeFormat(bcp47Locale.value, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }).format(new Date())
  } catch {
    return ''
  }
})

const nextComp = computed(() => dashboardData.value?.next_competition || { found: false })
const nextCompTournamentLabel = computed(() =>
  nextComp.value.found
    ? formatTournamentLabel(
        nextComp.value.tournament_tag,
        nextComp.value.tournament_season,
        nextComp.value.competition_type,
      )
    : '',
)
const nextCompLocalizedTitle = computed(() =>
  nextComp.value.found
    ? formatCompetitionTitle({
        sessionType: nextComp.value.session_type || 'COMPETITION',
        title: nextComp.value.session_title,
        type: nextComp.value.type,
        hillSize: nextComp.value.hill_size,
        hillType: nextComp.value.hill_type,
      })
    : '',
)
const latestSessions = computed(() => dashboardData.value?.latest_sessions || [])
const topStandings = computed(() => dashboardData.value?.standings?.top5 || [])
const standingsSeason = computed(() => dashboardData.value?.standings?.season || getCurrentFisSeason())
const standingsTotalEvents = computed(() => dashboardData.value?.standings?.total_events || 0)
const latestCompId = computed(() => dashboardData.value?.latest_competition_id || null)

const isLiveNow = computed(() => Boolean(liveStatus.value.enabled && liveStatus.value.state === 'LIVE'))

const primaryCta = computed(() => {
  if (isLiveNow.value) {
    return { to: '/live', label: t('dash.ctaLive'), icon: 'radio' as const }
  }
  if (auth.isPro.value) {
    return { to: '/predictions', label: t('dash.ctaPredictions'), icon: 'sparkles' as const }
  }
  return { to: '/sessions', label: t('dash.ctaSessions'), icon: 'calendar' as const }
})

const parseCompStartMs = (dateStr?: string | null, timeStr?: string | null): number | null => {
  if (!dateStr) return null
  const cleanDate = String(dateStr).slice(0, 10)
  const parts = cleanDate.split('-').map(Number)
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null
  const y = parts[0]
  const m = parts[1]
  const d = parts[2]
  if (y === undefined || m === undefined || d === undefined) return null
  if (timeStr) {
    const tMatch = String(timeStr).match(/(\d{1,2}):(\d{2})/)
    if (tMatch) {
      return new Date(y, m - 1, d, Number(tMatch[1]), Number(tMatch[2]), 0).getTime()
    }
  }
  return new Date(y, m - 1, d, 12, 0, 0).getTime()
}

const countdownInfo = computed(() => {
  if (isLiveNow.value || !nextComp.value.found || !nextComp.value.date) return null
  const targetMs = parseCompStartMs(nextComp.value.date, nextComp.value.time)
  if (!targetMs) return null
  const diff = targetMs - nowMs.value
  const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000
  if (diff <= 0 || diff > fourteenDaysMs) return null

  const totalSec = Math.floor(diff / 1000)
  const days = Math.floor(totalSec / 86400)
  const hours = Math.floor((totalSec % 86400) / 3600)
  const minutes = Math.floor((totalSec % 3600) / 60)
  const seconds = totalSec % 60
  const pad = (n: number) => String(n).padStart(2, '0')

  const hasExactTime = Boolean(nextComp.value.time)
  return {
    days,
    hours: pad(hours),
    minutes: pad(minutes),
    seconds: pad(seconds),
    hasExactTime,
  }
})

const getWeekendKey = (s: RecentSessionItem): string | null => {
  const key = s.weekend_key || s.event_id || s.eventId
  return key ? String(key) : null
}

const sessionTypeLabel = (type?: string) => formatSessionType(type)
const hillTypeLabel = (type?: string) => (type ? formatHillType(type) : '')

const formatSeasonLabel = (season?: string) => {
  const yr = Number(season)
  if (!Number.isFinite(yr) || yr < 2000) return season || ''
  return `${yr - 1}/${yr}`
}

const formatShortDate = (iso?: string | null) => {
  if (!iso) return ''
  const clean = String(iso).slice(0, 10)
  const parts = clean.split('-')
  if (parts.length !== 3) return clean
  return `${parts[2]}.${parts[1]}.${parts[0]}`
}

const formatPoints = (val?: number | null) => {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—'
  return Number(val).toFixed(1).replace(/\.0$/, '')
}

const formatMln = (val?: number | null) => {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—'
  return `${Number(val).toFixed(2).replace(/\.?0+$/, '')} ${t('common.mln')}`
}

const getStarterName = (p: EsmStarter) =>
  p.fis_name || p.esm_fullname || p.name || (p.fis_code ? `#${p.fis_code}` : '')

const formatStartsLabel = (count?: number | null) => formatStarts(Number(count || 0))

const getParticipantStatus = (lg: DraftLeagueSummary) => {
  const p = (lg.participants || []).find((item) => item.user_id === myUserId.value)
  return p?.status || ''
}

const draftActionAlerts = computed(() => {
  const uid = myUserId.value
  const alerts: Array<{
    leagueId: string
    leagueName: string
    kind: 'turn' | 'invite' | 'launch'
    icon: 'clock' | 'users' | 'sparkles'
    message: string
    ctaLabel: string
  }> = []

  for (const lg of draftLeagues.value) {
    const pStatus = getParticipantStatus(lg)
    if (lg.status === 'ACTIVE_DRAFT' && lg.current_turn_user_id === uid) {
      alerts.push({
        leagueId: lg.id,
        leagueName: lg.name,
        kind: 'turn',
        icon: 'clock',
        message: t('dash.alertTurnMsg', { name: lg.name, round: lg.current_round || 1 }),
        ctaLabel: t('dash.alertTurnCta'),
      })
    } else if (pStatus === 'INVITED' && lg.status === 'LOBBY') {
      alerts.push({
        leagueId: lg.id,
        leagueName: lg.name,
        kind: 'invite',
        icon: 'users',
        message: t('dash.alertInviteMsg', { name: lg.name, cat: lg.category_code || 'WC' }),
        ctaLabel: t('dash.alertInviteCta'),
      })
    } else if (lg.status === 'DRAFT_FINISHED' && lg.creator_id === uid) {
      alerts.push({
        leagueId: lg.id,
        leagueName: lg.name,
        kind: 'launch',
        icon: 'sparkles',
        message: t('dash.alertStartMsg', { name: lg.name }),
        ctaLabel: t('dash.alertStartCta'),
      })
    }
  }
  return alerts
})

const draftStatusInfo = (status: string) => {
  switch (status) {
    case 'ACTIVE_DRAFT':
      return { label: t('dash.statusActiveDraft'), cls: 'pill-amber' }
    case 'LEAGUE_ACTIVE':
      return { label: t('dash.statusLeagueActive'), cls: 'pill-green' }
    case 'DRAFT_FINISHED':
      return { label: t('dash.statusDraftDone'), cls: 'pill-blue' }
    case 'LOBBY':
      return { label: t('dash.statusLobby'), cls: 'pill-slate' }
    case 'COMPLETED':
      return { label: t('dash.statusCompleted'), cls: 'pill-slate' }
    default:
      return { label: status, cls: 'pill-slate' }
  }
}

const getMyDraftStanding = (lg: DraftLeagueSummary): DraftStandingRow | null => {
  if (!lg.standings || lg.standings.length === 0) return null
  return lg.standings.find((row) => row.user_id === myUserId.value) || null
}

const displayedDraftLeagues = computed(() => {
  const rankWeight = (lg: DraftLeagueSummary) => {
    if (lg.status === 'ACTIVE_DRAFT' && lg.current_turn_user_id === myUserId.value) return 0
    if (getParticipantStatus(lg) === 'INVITED') return 1
    if (lg.status === 'ACTIVE_DRAFT') return 2
    if (lg.status === 'LEAGUE_ACTIVE') return 3
    if (lg.status === 'DRAFT_FINISHED') return 4
    return 5
  }
  return [...draftLeagues.value].sort((a, b) => rankWeight(a) - rankWeight(b)).slice(0, 4)
})

const hasEsmTeam = computed(() => Boolean(esmStatus.value?.connected && esmStatus.value?.my_team))
const esmTeam = computed(() => esmStatus.value?.my_team || null)
const esmStarters = computed(() => esmTeam.value?.starters || [])
const esmDisplayValue = computed(() => {
  if (!esmTeam.value) return null
  return esmTeam.value.squad_value ?? esmTeam.value.value ?? null
})

const hydrateActiveLeagueStandings = async (leagues: DraftLeagueSummary[]) => {
  const activeIds = leagues
    .filter((lg) => lg.status === 'LEAGUE_ACTIVE' && (!lg.standings || lg.standings.length === 0))
    .slice(0, 3)
    .map((lg) => lg.id)

  if (activeIds.length === 0) return

  const details = await Promise.all(
    activeIds.map((id) =>
      api.get<DraftLeagueSummary>(`/draft/leagues/${encodeURIComponent(id)}`).catch(() => null),
    ),
  )

  const byId = new Map<string, DraftLeagueSummary>()
  for (const d of details) {
    if (d && d.id) byId.set(d.id, d)
  }

  draftLeagues.value = draftLeagues.value.map((lg) => byId.get(lg.id) || lg)
}

const loadDashboard = async () => {
  isLoading.value = true
  statsError.value = null

  const [statsRes, draftRes, esmRes, liveRes] = await Promise.allSettled([
    api.get<DashboardStatsPayload>('/stats/dashboard'),
    api.get<{ leagues?: DraftLeagueSummary[] }>('/draft/leagues'),
    auth.hasEsm.value ? api.get<EsmStatusPayload>('/esm/status') : Promise.resolve(null),
    api.get<LiveStatusPayload>('/stats/live-status'),
  ])

  if (statsRes.status === 'fulfilled') {
    dashboardData.value = statsRes.value
  } else {
    statsError.value = statsRes.reason?.message || t('dash.errLoadStartData')
  }

  if (draftRes.status === 'fulfilled') {
    draftLeagues.value = draftRes.value?.leagues || []
    hydrateActiveLeagueStandings(draftLeagues.value)
  }

  if (esmRes.status === 'fulfilled') {
    esmStatus.value = esmRes.value
  }

  if (liveRes.status === 'fulfilled' && liveRes.value) {
    liveStatus.value = {
      enabled: Boolean(liveRes.value.enabled),
      state: liveRes.value.state || 'IDLE',
      pulse_level: liveRes.value.pulse_level || 'none',
      active_session: liveRes.value.active_session || null,
      next_session: liveRes.value.next_session || null,
    }
  }

  isLoading.value = false
}

onMounted(() => {
  loadDashboard()
  countdownTimer = setInterval(() => {
    nowMs.value = Date.now()
  }, 1000)
})

onUnmounted(() => {
  if (countdownTimer) {
    clearInterval(countdownTimer)
    countdownTimer = null
  }
})
</script>

<template>
  <div class="dashboard-page">
    <SkiLoader v-if="isLoading">{{ t('dash.loading') }}</SkiLoader>

    <template v-else>
      <!-- POWITANIE -->
      <header class="dash-welcome">
        <div class="dash-welcome-copy">
          <span v-if="todayLabel" class="dash-date-eyebrow">{{ todayLabel }}</span>
          <h1>{{ t('dash.greeting') }}, {{ firstName }}</h1>
          <p class="dash-subtitle">{{ t('dash.subtitle') }}</p>
        </div>
        <div class="dash-quick-links">
          <RouterLink to="/athletes" class="quick-chip">
            <AppIcon name="users" :size="15" />
            <span>{{ t('nav.athletes') }}</span>
          </RouterLink>
          <RouterLink to="/stats" class="quick-chip">
            <AppIcon name="bar-chart" :size="15" />
            <span>{{ t('dash.statsChip') }}</span>
          </RouterLink>
          <RouterLink to="/standings" class="quick-chip">
            <AppIcon name="trophy" :size="15" />
            <span>{{ t('nav.standings') }}</span>
          </RouterLink>
        </div>
      </header>

      <div v-if="statsError" class="dash-error-banner">
        <span class="error-copy">
          <AppIcon name="info" :size="16" />
          <span>{{ statsError }}</span>
        </span>
        <button type="button" class="btn-retry-sm" @click="loadDashboard">
          <AppIcon name="refresh" :size="14" />
          <span>{{ t('common.refresh') }}</span>
        </button>
      </div>

      <!-- 1. JEDYNA CIEMNA KARTA HERO „MATCHDAY” -->
      <section class="matchday-hero" :aria-label="t('dash.ariaNextComp')">
        <div class="hero-top-row">
          <div class="hero-badges">
            <span v-if="isLiveNow" class="hero-live-pill">
              <span class="live-dot" aria-hidden="true"></span>
              {{ t('dash.liveNow') }}
            </span>
            <span v-else class="hero-eyebrow">{{ t('dash.nextCompEyebrow') }}</span>
          </div>

          <span v-if="nextComp.found && nextComp.hill_size" class="hero-hill-pill tabular-nums">
            <AppIcon name="mountain" :size="14" />
            <span>
              HS {{ nextComp.hill_size }}
              <template v-if="hillTypeLabel(nextComp.hill_type)"> · {{ hillTypeLabel(nextComp.hill_type) }}</template>
            </span>
          </span>
        </div>

        <div v-if="nextComp.found" class="hero-grid">
          <div class="hero-main">
            <div v-if="nextCompTournamentLabel" class="hero-tour-row">
              <span class="hero-tour-label">{{ nextCompTournamentLabel }}</span>
            </div>
            <div class="hero-place-row">
              <CountryFlag :code="nextComp.country_code || nextComp.country" size="lg" />
              <div class="hero-place-copy">
                <h2 class="hero-title">{{ nextComp.place }}</h2>
                <p class="hero-sub">
                  {{ nextCompLocalizedTitle || t('dash.mainComp') }}
                </p>
              </div>
            </div>

            <div class="hero-datetime tabular-nums">
              <AppIcon name="calendar" :size="18" />
              <span class="hero-date-val">{{ formatShortDate(nextComp.date) }}</span>
              <span v-if="nextComp.time" class="hero-time-val">{{ nextComp.time }}</span>
            </div>

            <div v-if="nextComp.qualification?.date" class="hero-qual-row tabular-nums">
              <AppIcon name="clock" :size="14" />
              <span class="hero-qual-label">{{ t('dash.qualifications') }}:</span>
              <span class="hero-qual-val">
                {{ formatShortDate(nextComp.qualification.date) }}
                <template v-if="nextComp.qualification.time"> · {{ nextComp.qualification.time }}</template>
              </span>
            </div>
          </div>

          <div class="hero-side">
            <div v-if="countdownInfo" class="hero-countdown" role="timer" :aria-label="t('dash.countdownLabel')">
              <span class="countdown-eyebrow">{{ t('dash.countdownLabel') }}</span>
              <div class="countdown-units tabular-nums">
                <div v-if="countdownInfo.days > 0" class="cd-unit">
                  <span class="cd-num">{{ countdownInfo.days }}</span>
                  <span class="cd-lbl">{{ t('dash.countdownDays') }}</span>
                </div>
                <template v-if="countdownInfo.hasExactTime">
                  <div class="cd-unit">
                    <span class="cd-num">{{ countdownInfo.hours }}</span>
                    <span class="cd-lbl">{{ t('dash.unitH') }}</span>
                  </div>
                  <div class="cd-unit">
                    <span class="cd-num">{{ countdownInfo.minutes }}</span>
                    <span class="cd-lbl">{{ t('dash.unitM') }}</span>
                  </div>
                  <div v-if="countdownInfo.days === 0" class="cd-unit">
                    <span class="cd-num">{{ countdownInfo.seconds }}</span>
                    <span class="cd-lbl">{{ t('dash.unitS') }}</span>
                  </div>
                </template>
              </div>
            </div>

            <div class="hero-cta-wrap">
              <RouterLink
                :to="primaryCta.to"
                class="btn-hero-primary"
                :class="{ 'is-live': isLiveNow }"
              >
                <AppIcon :name="primaryCta.icon" :size="17" />
                <span>{{ primaryCta.label }}</span>
                <AppIcon name="chevron-right" :size="16" />
              </RouterLink>
            </div>
          </div>
        </div>

        <div v-else class="hero-empty">
          <p>{{ t('dash.noUpcoming') }}</p>
          <RouterLink :to="primaryCta.to" class="btn-hero-primary" :class="{ 'is-live': isLiveNow }">
            <AppIcon :name="primaryCta.icon" :size="17" />
            <span>{{ primaryCta.label }}</span>
            <AppIcon name="chevron-right" :size="16" />
          </RouterLink>
        </div>
      </section>

      <!-- 2. PODIUM OSTATNICH ZAWODÓW + TOP 5 PUCHARU ŚWIATA -->
      <section class="dash-two-col" :aria-label="t('dash.ariaRecentAndStandings')">
        <!-- LEWA: PODIUM OSTATNICH ZAWODÓW -->
        <div class="dash-surface">
          <div class="panel-header">
            <div>
              <h2>{{ t('dash.recentTitle') }}</h2>
              <p class="panel-desc">{{ t('dash.recentDesc') }}</p>
            </div>
            <RouterLink to="/sessions" class="panel-link">
              <span>{{ t('dash.allSessions') }}</span>
              <AppIcon name="chevron-right" :size="15" />
            </RouterLink>
          </div>

          <div v-if="latestSessions.length > 0" class="recent-sessions-list">
            <article v-for="s in latestSessions" :key="s.id" class="session-block">
              <div class="session-head">
                <div class="session-place-wrap">
                  <CountryFlag :code="s.event_country" size="sm" />
                  <RouterLink :to="`/sessions/${s.id}`" class="session-place-link">
                    {{ s.event_place || s.title }}
                  </RouterLink>
                  <span v-if="s.hillSize" class="meta-pill tabular-nums">HS{{ s.hillSize }}</span>
                </div>
                <span class="session-date tabular-nums">{{ formatShortDate(s.date) }}</span>
              </div>

              <div class="session-submeta">
                <span class="type-pill" :class="{ 'type-pill-comp': s.session_type === 'COMPETITION' }">
                  {{ sessionTypeLabel(s.session_type) }}
                </span>
                <span v-if="s.category_code" class="cat-label">{{ s.category_code }}</span>
                <span class="sub-title">
                  {{
                    formatCompetitionTitle({
                      sessionType: s.session_type,
                      title: s.title,
                      type: s.type,
                      hillSize: s.hillSize,
                      hillType: s.hillType,
                    })
                  }}
                </span>
              </div>

              <div v-if="s.podium && s.podium.length > 0" class="podium-rows">
                <div
                  v-for="p in s.podium"
                  :key="`${s.id}-${p.rank}`"
                  class="podium-row"
                  :class="`podium-rank-${p.rank}`"
                >
                  <span class="podium-pos tabular-nums">{{ p.rank }}</span>
                  <CountryFlag :code="p.country" size="xs" />
                  <RouterLink
                    v-if="p.fis_code"
                    :to="`/athletes/${p.fis_code}`"
                    class="podium-name"
                  >
                    {{ p.name }}
                  </RouterLink>
                  <span v-else class="podium-name">{{ p.name }}</span>
                  <span class="podium-pts tabular-nums">
                    <strong>{{ formatPoints(p.total_points) }}</strong>
                    <span class="pts-unit">{{ t('common.pts') }}</span>
                  </span>
                </div>
              </div>

              <div class="session-actions">
                <RouterLink
                  v-if="getWeekendKey(s)"
                  :to="`/sessions/weekend/${encodeURIComponent(getWeekendKey(s) as string)}`"
                  class="text-action-link"
                >
                  <AppIcon name="table" :size="14" />
                  <span>{{ t('dash.weekendTable') }}</span>
                </RouterLink>
                <RouterLink :to="`/sessions/${s.id}`" class="btn-weekend-sm">
                  <span>{{ t('dash.fullResults') }}</span>
                  <AppIcon name="chevron-right" :size="14" />
                </RouterLink>
              </div>
            </article>
          </div>
          <div v-else class="dash-empty-box">
            <p>{{ t('dash.noSessions') }}</p>
          </div>
        </div>

        <!-- PRAWA: TOP 5 KLASYFIKACJI GENERALNEJ -->
        <div class="dash-surface">
          <div class="panel-header">
            <div>
              <h2>{{ t('dash.top5Title') }}</h2>
              <p class="panel-desc">
                {{ t('common.season') }} {{ formatSeasonLabel(standingsSeason) }}
                <template v-if="standingsTotalEvents > 0">
                  · {{ t('dash.afterComps', { count: standingsTotalEvents }) }}
                </template>
              </p>
            </div>
            <RouterLink to="/standings" class="panel-link">
              <span>{{ t('dash.fullStandings') }}</span>
              <AppIcon name="chevron-right" :size="15" />
            </RouterLink>
          </div>

          <div v-if="topStandings.length > 0" class="top5-sheet">
            <div v-for="a in topStandings" :key="`${a.rank}-${a.fis_code}`" class="sheet-row">
              <div class="sheet-left">
                <span class="rank-num tabular-nums" :class="a.rank <= 3 ? `rank-accent-${a.rank}` : ''">
                  {{ a.rank }}
                </span>
                <CountryFlag :code="a.country" size="sm" />
                <div class="sheet-name-col">
                  <RouterLink
                    v-if="a.fis_code"
                    :to="`/athletes/${a.fis_code}`"
                    class="sheet-athlete-link"
                  >
                    {{ a.name }}
                  </RouterLink>
                  <span v-else class="sheet-athlete-link">{{ a.name }}</span>
                  <span class="sheet-meta">{{ a.country }} · {{ formatStartsLabel(a.starts) }}</span>
                </div>
              </div>
              <div class="sheet-points tabular-nums">
                <strong>{{ formatPoints(a.total_points) }}</strong>
                <span class="pts-unit">{{ t('common.pts') }}</span>
              </div>
            </div>
          </div>
          <div v-else class="dash-empty-box">
            <p>{{ t('dash.noStandings') }}</p>
          </div>
        </div>
      </section>

      <!-- 3. TWOJE LIGI DRAFTA (TYLKO GDY UŻYTKOWNIK MA LIGĘ) -->
      <section v-if="draftLeagues.length > 0" class="dash-surface" :aria-label="t('dash.ariaDraftLeagues')">
        <div class="panel-header">
          <div>
            <h2>{{ t('dash.draftTitle') }}</h2>
            <p class="panel-desc">{{ t('dash.draftDesc') }}</p>
          </div>
          <RouterLink to="/draft" class="panel-link">
            <span>{{ t('dash.openDraft') }}</span>
            <AppIcon name="chevron-right" :size="15" />
          </RouterLink>
        </div>

        <div v-if="draftActionAlerts.length > 0" class="draft-alerts-stack">
          <div
            v-for="alert in draftActionAlerts"
            :key="`${alert.leagueId}-${alert.kind}`"
            class="draft-alert-bar"
            :class="`alert-${alert.kind}`"
          >
            <div class="draft-alert-copy">
              <AppIcon :name="alert.icon" :size="16" />
              <span>{{ alert.message }}</span>
            </div>
            <RouterLink :to="`/draft/league/${alert.leagueId}`" class="btn-alert-cta">
              <span>{{ alert.ctaLabel }}</span>
              <AppIcon name="chevron-right" :size="14" />
            </RouterLink>
          </div>
        </div>

        <div class="draft-sheet">
          <RouterLink
            v-for="lg in displayedDraftLeagues"
            :key="lg.id"
            :to="`/draft/league/${lg.id}`"
            class="draft-row"
          >
            <div class="draft-row-main">
              <div class="draft-row-title-wrap">
                <strong class="draft-name">{{ lg.name }}</strong>
                <span class="status-pill" :class="draftStatusInfo(lg.status).cls">
                  {{ draftStatusInfo(lg.status).label }}
                </span>
              </div>
              <span class="draft-meta tabular-nums">
                {{ lg.category_code || 'WC' }} · {{ formatSeasonLabel(lg.season) }} ·
                {{ (lg.participants || []).filter((p) => p.status === 'ACCEPTED').length }} {{ t('common.player5') }}
              </span>
            </div>

            <div class="draft-row-right tabular-nums">
              <template v-if="lg.status === 'ACTIVE_DRAFT'">
                <span v-if="lg.current_turn_user_id === myUserId" class="turn-highlight">
                  {{ t('dash.yourTurnRound', { round: lg.current_round || 1 }) }}
                </span>
                <span v-else class="row-muted">
                  {{ t('dash.draftProgress', { current: lg.current_pick_index ?? 0, total: lg.total_picks ?? '?' }) }}
                </span>
              </template>
              <template v-else-if="getMyDraftStanding(lg)">
                <span class="draft-standing">
                  {{ t('dash.standingPos') }} <strong>#{{ getMyDraftStanding(lg)?.rank }}</strong>
                </span>
                <span class="draft-points">
                  <strong>{{ formatPoints(getMyDraftStanding(lg)?.total_points) }}</strong> {{ t('common.pts') }}
                </span>
              </template>
              <template v-else-if="getParticipantStatus(lg) === 'INVITED'">
                <span class="invite-highlight">{{ t('dash.awaitingAccept') }}</span>
              </template>
              <template v-else>
                <span class="row-muted">{{ t('dash.clickToOpen') }}</span>
              </template>
              <AppIcon name="chevron-right" :size="15" class="row-chevron" />
            </div>
          </RouterLink>
        </div>
      </section>

      <!-- 4. MÓJ SKŁAD ESM (JEŚLI PODŁĄCZONY) -->
      <section v-if="auth.hasEsm.value && hasEsmTeam && esmTeam" class="dash-surface" :aria-label="t('dash.ariaEsmLineup')">
        <div class="panel-header">
          <div>
            <h2>{{ t('dash.esmPanelTitle') }} {{ esmTeam.team_name || t('dash.esmTeamFallback') }}</h2>
            <p class="panel-desc">{{ t('dash.esmDesc') }}</p>
          </div>
          <div class="esm-header-actions">
            <RouterLink
              v-if="latestCompId"
              :to="`/sessions/${latestCompId}`"
              class="panel-link"
            >
              <span>{{ t('dash.esmCompareLabel') }}</span>
            </RouterLink>
            <RouterLink to="/profile?tab=esm" class="panel-link">
              <span>{{ t('dash.manage') }}</span>
              <AppIcon name="chevron-right" :size="15" />
            </RouterLink>
          </div>
        </div>

        <div class="esm-kpi-grid">
          <StatCard :label="t('dash.esmValue')" :value="formatMln(esmDisplayValue)" />
          <StatCard :label="t('dash.esmPoints')" :value="`${formatPoints(esmTeam.total_points)} ${t('common.pts')}`" />
          <StatCard :label="t('dash.esmStarters')" :value="`${esmStarters.length} ${t('dash.jumpersCount')}`" />
        </div>

        <div v-if="esmStarters.length > 0" class="esm-starters-grid">
          <component
            :is="p.fis_code ? RouterLink : 'div'"
            v-for="(p, idx) in esmStarters"
            :key="`${p.fis_code || getStarterName(p)}-${idx}`"
            :to="p.fis_code ? `/athletes/${p.fis_code}` : undefined"
            class="esm-player-chip"
          >
            <CountryFlag :code="p.country" :src="p.flag" size="xs" />
            <span class="esm-player-name">{{ getStarterName(p) }}</span>
            <span v-if="p.price !== null && p.price !== undefined" class="esm-player-price tabular-nums">
              {{ Number(p.price).toFixed(2).replace(/\.?0+$/, '') }}M
            </span>
          </component>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.dashboard-page {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  width: 100%;
}

/* Header / Welcome */
.dash-welcome {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}

.dash-date-eyebrow {
  display: block;
  font-size: 0.7rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--color-primary);
  margin-bottom: 0.2rem;
}

.dash-welcome h1 {
  margin: 0;
  font-size: clamp(1.35rem, 3vw, 1.7rem);
  font-weight: 800;
  letter-spacing: -0.025em;
  color: var(--color-text);
  line-height: 1.15;
}

.dash-subtitle {
  margin: 0.25rem 0 0;
  color: var(--color-text-muted);
  font-size: 0.9rem;
}

.dash-quick-links {
  display: flex;
  gap: 0.45rem;
  flex-wrap: wrap;
}

.quick-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  min-height: 34px;
  padding: 0.4rem 0.78rem;
  border-radius: 999px;
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  color: var(--color-text-secondary);
  font-size: 0.8rem;
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
  box-shadow: var(--shadow-card);
  transition: border-color 0.15s ease, color 0.15s ease, background-color 0.15s ease;
}

.quick-chip:hover {
  border-color: var(--color-primary);
  color: var(--color-primary);
  background: var(--color-primary-soft);
}

/* Error banner */
.dash-error-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
  border-radius: var(--radius-lg);
  background: rgba(220, 38, 38, 0.08);
  border: 1px solid rgba(220, 38, 38, 0.22);
  color: var(--color-danger);
  font-size: 0.86rem;
}

.error-copy {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
}

.btn-retry-sm {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  border: 1px solid rgba(220, 38, 38, 0.35);
  background: var(--color-surface);
  color: var(--color-danger);
  border-radius: var(--radius-sm);
  padding: 0.35rem 0.65rem;
  font-weight: 600;
  font-size: 0.78rem;
  cursor: pointer;
}

/* 1. MATCHDAY HERO (jedyna ciemna karta gradientowa) */
.matchday-hero {
  background: var(--color-hero-bg);
  color: var(--color-hero-text);
  border: 1px solid var(--color-hero-border);
  border-radius: 16px;
  padding: 1.4rem 1.5rem;
  box-shadow: var(--shadow-elevated);
}

.hero-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.65rem;
  flex-wrap: wrap;
  margin-bottom: 1.15rem;
}

.hero-eyebrow {
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-hero-muted);
  white-space: nowrap;
}

.hero-live-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.25rem 0.7rem;
  border-radius: 999px;
  background: rgba(225, 29, 72, 0.18);
  border: 1px solid rgba(244, 63, 94, 0.45);
  color: #fecdd3;
  font-size: 0.7rem;
  font-weight: 800;
  letter-spacing: 0.07em;
  white-space: nowrap;
  flex-shrink: 0;
}

.live-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--color-live);
  animation: heroLivePulse 1.5s ease-in-out infinite;
}

@keyframes heroLivePulse {
  0%, 100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.45;
    transform: scale(0.82);
  }
}

.hero-hill-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.28rem 0.72rem;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid var(--color-hero-border);
  color: var(--color-hero-text);
  font-size: 0.76rem;
  font-weight: 600;
  white-space: nowrap;
  flex-shrink: 0;
}

.hero-grid {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 1.5rem;
  flex-wrap: wrap;
}

.hero-main {
  display: flex;
  flex-direction: column;
  gap: 0.7rem;
  min-width: 0;
  flex: 1 1 320px;
}

.hero-place-row {
  display: flex;
  align-items: center;
  gap: 0.85rem;
}

.hero-tour-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.hero-tour-label {
  display: inline-flex;
  align-items: center;
  font-size: 0.74rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--color-cyan);
}

.hero-place-copy {
  min-width: 0;
}

.hero-title {
  margin: 0;
  font-size: clamp(1.45rem, 3.4vw, 2.05rem);
  font-weight: 800;
  letter-spacing: -0.03em;
  line-height: 1.1;
  color: var(--color-hero-text);
}

.hero-sub {
  margin: 0.2rem 0 0;
  font-size: 0.88rem;
  color: var(--color-hero-muted);
}

.hero-datetime {
  display: inline-flex;
  align-items: baseline;
  gap: 0.55rem;
  flex-wrap: wrap;
  color: var(--color-hero-text);
  margin-top: 0.15rem;
}

.hero-datetime :deep(.app-icon) {
  align-self: center;
  color: var(--color-cyan);
}

.hero-date-val {
  font-size: clamp(1.15rem, 2.4vw, 1.45rem);
  font-weight: 700;
  letter-spacing: -0.02em;
}

.hero-time-val {
  font-size: clamp(1.05rem, 2.2vw, 1.3rem);
  font-weight: 600;
  color: var(--color-cyan);
}

.hero-qual-row {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.82rem;
  color: var(--color-hero-muted);
}

.hero-qual-label {
  font-weight: 500;
}

.hero-qual-val {
  color: #cbd5e1;
  font-weight: 600;
}

.hero-side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1rem;
  flex: 0 0 auto;
}

.hero-countdown {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.35rem;
}

.countdown-eyebrow {
  font-size: 0.68rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.07em;
  color: var(--color-hero-muted);
}

.countdown-units {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

.cd-unit {
  display: inline-flex;
  align-items: baseline;
  gap: 0.18rem;
  padding: 0.35rem 0.6rem;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.07);
  border: 1px solid var(--color-hero-border);
}

.cd-num {
  font-size: 1.08rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--color-hero-text);
}

.cd-lbl {
  font-size: 0.68rem;
  font-weight: 600;
  color: var(--color-hero-muted);
}

.hero-cta-wrap {
  display: flex;
}

.btn-hero-primary {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.72rem 1.25rem;
  border-radius: 10px;
  background: var(--color-cyan);
  color: #061322;
  font-size: 0.9rem;
  font-weight: 700;
  text-decoration: none;
  transition: transform 0.15s ease, filter 0.15s ease;
}

.btn-hero-primary:hover {
  filter: brightness(1.08);
  transform: translateY(-1px);
}

.btn-hero-primary.is-live {
  background: var(--color-live);
  color: #ffffff;
}

.hero-empty {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}

.hero-empty p {
  margin: 0;
  color: var(--color-hero-muted);
  font-size: 0.92rem;
}

/* Surface Panels (czysta powierzchnia danych, zero ciężkich ramek wewnętrznych) */
.dash-surface {
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: 14px;
  padding: 1.2rem 1.3rem;
  box-shadow: var(--shadow-card);
  min-width: 0;
}

.dash-two-col {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
  gap: 1.25rem;
  align-items: start;
}

.panel-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
  padding-bottom: 0.85rem;
  border-bottom: 1px solid var(--color-border-subtle);
  margin-bottom: 0.5rem;
}

.panel-header h2 {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 700;
  letter-spacing: -0.015em;
  color: var(--color-text);
}

.panel-desc {
  margin: 0.2rem 0 0;
  font-size: 0.8rem;
  color: var(--color-text-muted);
}

.panel-link {
  display: inline-flex;
  align-items: center;
  gap: 0.15rem;
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--color-primary);
  text-decoration: none;
  white-space: nowrap;
}

.panel-link:hover {
  color: var(--color-primary-hover);
}

/* 2. Podium ostatnich zawodów */
.recent-sessions-list {
  display: flex;
  flex-direction: column;
}

.session-block {
  padding: 0.95rem 0;
  border-bottom: 1px solid var(--color-border-subtle);
}

.session-block:last-child {
  border-bottom: none;
  padding-bottom: 0.15rem;
}

.session-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.65rem;
  flex-wrap: wrap;
}

.session-place-wrap {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
}

.session-place-link {
  font-size: 0.95rem;
  font-weight: 700;
  color: var(--color-text);
  text-decoration: none;
}

.session-place-link:hover {
  color: var(--color-primary);
}

.meta-pill {
  font-size: 0.7rem;
  font-weight: 600;
  padding: 0.15rem 0.45rem;
  border-radius: 6px;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  white-space: nowrap;
  flex-shrink: 0;
}

.session-date {
  font-size: 0.78rem;
  font-weight: 500;
  color: var(--color-text-muted);
  white-space: nowrap;
}

.session-submeta {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
  margin-top: 0.35rem;
}

.type-pill {
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 0.16rem 0.5rem;
  border-radius: 999px;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  white-space: nowrap;
  flex-shrink: 0;
}

.type-pill-comp {
  background: var(--color-primary-soft);
  color: var(--color-primary);
}

.cat-label,
.sub-title {
  font-size: 0.76rem;
  color: var(--color-text-muted);
}

.podium-rows {
  display: flex;
  flex-direction: column;
  margin-top: 0.65rem;
}

.podium-row {
  display: grid;
  grid-template-columns: 24px auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 0.6rem;
  padding: 0.48rem 0.55rem 0.48rem 0.6rem;
  border-bottom: 1px solid var(--color-border-subtle);
  border-left: 3px solid transparent;
  transition: background-color 0.14s ease;
}

.podium-row:last-child {
  border-bottom: none;
}

.podium-row:hover {
  background: var(--color-surface-subtle);
}

.podium-rank-1 {
  border-left-color: var(--color-gold);
}

.podium-rank-2 {
  border-left-color: #94a3b8;
}

.podium-rank-3 {
  border-left-color: #b45309;
}

.podium-pos {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 0.75rem;
  font-weight: 800;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
}

.podium-rank-1 .podium-pos {
  background: rgba(217, 119, 6, 0.16);
  color: var(--color-gold);
}

.podium-rank-2 .podium-pos {
  background: rgba(148, 163, 184, 0.22);
  color: var(--color-text-secondary);
}

.podium-rank-3 .podium-pos {
  background: rgba(180, 83, 9, 0.16);
  color: #b45309;
}

:root[data-theme="dark"] .podium-rank-3 .podium-pos {
  color: #fdba74;
}

.podium-name {
  font-size: 0.88rem;
  font-weight: 600;
  color: var(--color-text);
  text-decoration: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

a.podium-name:hover {
  color: var(--color-primary);
}

.podium-pts {
  font-size: 0.85rem;
  color: var(--color-text);
  white-space: nowrap;
}

.pts-unit {
  font-size: 0.72rem;
  color: var(--color-text-muted);
  margin-left: 0.2rem;
  font-weight: 500;
}

.session-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
  margin-top: 0.65rem;
}

.text-action-link {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--color-primary);
  text-decoration: none;
}

.text-action-link:hover {
  color: var(--color-primary-hover);
}

.btn-weekend-sm {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.32rem 0.68rem;
  border-radius: var(--radius-sm);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.76rem;
  font-weight: 600;
  text-decoration: none;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.btn-weekend-sm:hover {
  background: var(--color-primary-soft);
  color: var(--color-primary);
}

/* 3. Top 5 klasyfikacji generalnej (czysty arkusz statystyk) */
.top5-sheet {
  display: flex;
  flex-direction: column;
}

.sheet-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.72rem 0.35rem;
  border-bottom: 1px solid var(--color-border-subtle);
  transition: background-color 0.14s ease;
}

.sheet-row:last-child {
  border-bottom: none;
  padding-bottom: 0.2rem;
}

.sheet-row:hover {
  background: var(--color-surface-subtle);
}

.sheet-left {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  min-width: 0;
}

.rank-num {
  width: 24px;
  text-align: center;
  font-size: 0.86rem;
  font-weight: 800;
  color: var(--color-text-muted);
  flex-shrink: 0;
}

.rank-accent-1 {
  color: var(--color-gold);
}

.rank-accent-2 {
  color: var(--color-text-secondary);
}

.rank-accent-3 {
  color: #b45309;
}

:root[data-theme="dark"] .rank-accent-3 {
  color: #fdba74;
}

.sheet-name-col {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.sheet-athlete-link {
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--color-text);
  text-decoration: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

a.sheet-athlete-link:hover {
  color: var(--color-primary);
}

.sheet-meta {
  font-size: 0.74rem;
  color: var(--color-text-muted);
}

.sheet-points {
  display: flex;
  align-items: baseline;
  white-space: nowrap;
  font-size: 0.95rem;
  color: var(--color-text);
}

/* 4. Draft section */
.draft-alerts-stack {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin-bottom: 0.75rem;
}

.draft-alert-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
  padding: 0.65rem 0.85rem;
  border-radius: 10px;
  background: var(--color-primary-soft);
  color: var(--color-text);
  font-size: 0.84rem;
}

.draft-alert-bar.alert-turn {
  background: rgba(217, 119, 6, 0.14);
}

.draft-alert-copy {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  font-weight: 500;
}

.btn-alert-cta {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--color-primary);
  text-decoration: none;
}

.draft-sheet {
  display: flex;
  flex-direction: column;
}

.draft-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.78rem 0.35rem;
  border-bottom: 1px solid var(--color-border-subtle);
  text-decoration: none;
  color: inherit;
  transition: background-color 0.14s ease;
}

.draft-row:last-child {
  border-bottom: none;
  padding-bottom: 0.15rem;
}

.draft-row:hover {
  background: var(--color-surface-subtle);
}

.draft-row-main {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  min-width: 0;
}

.draft-row-title-wrap {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.draft-name {
  font-size: 0.92rem;
  font-weight: 700;
  color: var(--color-text);
}

.draft-meta {
  font-size: 0.76rem;
  color: var(--color-text-muted);
}

.draft-row-right {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  font-size: 0.84rem;
  white-space: nowrap;
}

.row-muted {
  color: var(--color-text-muted);
  font-size: 0.8rem;
}

.row-chevron {
  color: var(--color-text-muted);
}

.turn-highlight {
  color: var(--color-warning);
  font-weight: 700;
  font-size: 0.82rem;
}

.invite-highlight {
  color: var(--color-primary);
  font-weight: 600;
  font-size: 0.82rem;
}

.draft-standing,
.draft-points {
  color: var(--color-text-secondary);
}

.status-pill {
  display: inline-flex;
  align-items: center;
  font-size: 0.67rem;
  font-weight: 700;
  padding: 0.18rem 0.52rem;
  border-radius: 999px;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  white-space: nowrap;
  flex-shrink: 0;
}

.pill-amber {
  background: rgba(217, 119, 6, 0.15);
  color: var(--color-warning);
}

.pill-green {
  background: rgba(22, 163, 74, 0.14);
  color: var(--color-success);
}

.pill-blue {
  background: var(--color-primary-soft);
  color: var(--color-primary);
}

.pill-slate {
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
}

/* 5. ESM section */
.esm-header-actions {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.esm-kpi-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.75rem;
  margin-top: 0.75rem;
  align-items: stretch;
}

.esm-starters-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 0.9rem;
}

.esm-player-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.4rem 0.7rem;
  border-radius: 999px;
  background: var(--color-surface-subtle);
  color: var(--color-text);
  font-size: 0.82rem;
  font-weight: 600;
  text-decoration: none;
  transition: background-color 0.14s ease, color 0.14s ease;
}

a.esm-player-chip:hover {
  background: var(--color-primary-soft);
  color: var(--color-primary);
}

.esm-player-price {
  font-size: 0.75rem;
  font-weight: 700;
  color: var(--color-primary);
}

.dash-empty-box {
  padding: 1.25rem 0.5rem;
  text-align: center;
  color: var(--color-text-muted);
  font-size: 0.88rem;
}

.dash-empty-box p {
  margin: 0;
}

/* Responsive: 768px & 390px */
@media (max-width: 960px) {
  .dash-two-col {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 768px) {
  .dash-quick-links {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    width: 100%;
  }

  .quick-chip {
    justify-content: center;
    padding: 0.42rem 0.45rem;
    gap: 0.25rem;
    font-size: 0.76rem;
    white-space: nowrap;
    min-width: 0;
  }

  .quick-chip span {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .matchday-hero {
    padding: 1.15rem 1.15rem;
    border-radius: 14px;
  }

  .hero-grid {
    flex-direction: column;
    align-items: stretch;
    gap: 1.1rem;
  }

  .hero-main {
    flex: 0 0 auto;
    width: 100%;
    gap: 0.55rem;
  }

  .hero-top-row {
    align-items: center;
    margin-bottom: 0.85rem;
  }

  .hero-datetime,
  .hero-qual-row {
    width: 100%;
  }

  .hero-side {
    align-items: stretch;
    width: 100%;
  }

  .hero-countdown {
    align-items: flex-start;
  }

  .countdown-units {
    width: 100%;
    flex-wrap: nowrap;
  }

  .cd-unit {
    flex: 1 1 0;
    justify-content: center;
  }

  .hero-cta-wrap,
  .btn-hero-primary {
    width: 100%;
    justify-content: center;
  }

  .draft-row {
    flex-direction: column;
    align-items: flex-start;
    gap: 0.45rem;
  }

  .draft-row-right {
    width: 100%;
    justify-content: space-between;
  }

  .esm-kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 480px) {
  .dashboard-page {
    gap: 1rem;
  }

  .dash-surface {
    padding: 1rem;
  }

  .esm-kpi-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
