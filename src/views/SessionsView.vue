<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import SkiLoader from '@/components/SkiLoader.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import AppIcon from '@/components/AppIcon.vue'
import { RouterLink, useRoute } from 'vue-router'
import { api } from '@/api/client'
import { useAuth } from '@/stores/auth'
import { useI18n } from '@/i18n'
import { buildFisSeasonOptions, getCurrentFisSeason, getFisSeasonRangeLabel } from '@/utils/season'
import {
  resolveResultsStatus,
  getLastCheckedRaw,
  formatSessionTimestamp,
  type NormalizedResultsStatus,
} from '@/utils/sessionStatus'

const auth = useAuth()
const { t, bcp47Locale, formatCategory, formatSessionsCount } = useI18n()

const resultsStatusLabel = (status: NormalizedResultsStatus): string => {
  if (status === 'OFFICIAL') return t('sessions.resultsStatusOfficial')
  if (status === 'PROVISIONAL') return t('sessions.resultsStatusProvisional')
  if (status === 'CANCELLED') return t('sessions.resultsStatusCancelled')
  return t('sessions.resultsStatusPending')
}

const resultsStatusClass = (status: NormalizedResultsStatus): string => {
  if (status === 'OFFICIAL') return 'official'
  if (status === 'PROVISIONAL') return 'provisional'
  if (status === 'CANCELLED') return 'cancelled'
  return 'pending'
}

const resultsStatusTooltip = (s: SessionLight): string => {
  const status = resolveResultsStatus(s)
  const parts: string[] = []
  if (status === 'PROVISIONAL') {
    parts.push(t('sessions.resultsStatusProvisionalHint'))
  }
  const formatted = formatSessionTimestamp(getLastCheckedRaw(s), bcp47Locale.value)
  if (formatted) {
    parts.push(t('sessions.lastCheckedAt', { date: formatted }))
  }
  return parts.join(' • ')
}

interface SessionLight {
  _id: string
  title?: string
  date?: string
  time?: string
  event_place?: string
  event_country?: string
  category_code?: string
  session_type?: string
  hillType?: string
  hillSize?: number
  season?: string
  event_id?: string
  is_cancelled?: boolean
  has_results?: boolean
  awaiting_results?: boolean
  results_status?: string | null
  last_checked?: string | null
  results_verified_at?: string | null
  results_first_seen_at?: string | null
}

interface Country {
  code: string
  name: string
}

const sessions = ref<SessionLight[]>([])
const countries = ref<Record<string, string>>({}) // Słownik { "POL": "Polska" }
const loading = ref(true)
const loadingMore = ref(false)
const errorMessage = ref<string | null>(null)

// Zakładka: Baza sesji vs Kalendarz PŚ/FIS
const activeViewTab = ref<'sessions' | 'calendar'>('sessions')
const calendarSeasonOptions = buildFisSeasonOptions(3)
const calendarSeason = ref(getCurrentFisSeason())
const calendarCategory = ref('WC')
const calendarEvents = ref<any[]>([])
const loadingCalendar = ref(false)
const calendarError = ref<string | null>(null)
const expandedCalendarKeys = ref<Record<string, boolean>>({})

const getCalendarEventKey = (ev: any): string =>
  String(ev?.event_id || `${ev?.place || ''}_${ev?.date_label || ''}`)

const isCalendarEventExpanded = (ev: any): boolean =>
  Boolean(expandedCalendarKeys.value[getCalendarEventKey(ev)])

const toggleCalendarEvent = (ev: any) => {
  if (!ev?.sessions || ev.sessions.length === 0) return
  const key = getCalendarEventKey(ev)
  expandedCalendarKeys.value[key] = !expandedCalendarKeys.value[key]
}

const fetchCalendar = async () => {
  loadingCalendar.value = true
  calendarError.value = null
  expandedCalendarKeys.value = {}
  try {
    const data = await api.get<any>(
      `/stats/calendar?season=${encodeURIComponent(calendarSeason.value)}&category=${encodeURIComponent(calendarCategory.value)}`
    )
    calendarEvents.value = data.events || []
  } catch (e: any) {
    calendarError.value = e.message || t('sessions.errCalendar')
  } finally {
    loadingCalendar.value = false
  }
}

const openCalendarTab = () => {
  activeViewTab.value = 'calendar'
  if (calendarEvents.value.length === 0) {
    fetchCalendar()
  }
}

const tournamentBadgeLabel = (tag?: string | null) => {
  if (tag === 'TCS') return t('sessions.tournamentTcs')
  if (tag === 'RAW_AIR') return t('sessions.tournamentRawAir')
  if (tag === 'PLANICA_7') return t('sessions.tournamentPlanica7')
  return ''
}

interface TcsKoJumper {
  qua_rank: number
  fis_code: number | null
  name: string
  country: string
  qua_points: number | null
  qua_distance: number | null
  price: number | null
  recent_ranks: Array<number | string | null>
}

interface TcsKoPair {
  pair_no: number
  seed_no: number
  challenger: TcsKoJumper
  favorite: TcsKoJumper
  qua_pts_gap: number | null
  is_close_duel: boolean
  lucky_loser_watch: boolean
}

interface TcsKoResponse {
  ready: boolean
  place: string
  country?: string
  qua_session_id?: string
  qua_date?: string
  message?: string
  pairs: TcsKoPair[]
}

const koModalOpen = ref(false)
const koModalLoading = ref(false)
const koModalError = ref<string | null>(null)
const koModalEvent = ref<any>(null)
const koModalData = ref<TcsKoResponse | null>(null)
const koSortMode = ref<'jump_order' | 'seed_order'>('jump_order')
const koOnlyClose = ref(false)
const koSearch = ref('')

const openTcsKoModal = async (ev: any) => {
  koModalEvent.value = ev
  koModalOpen.value = true
  koModalLoading.value = true
  koModalError.value = null
  koModalData.value = null
  koOnlyClose.value = false
  koSearch.value = ''
  try {
    const params = new URLSearchParams()
    if (ev?.place) params.set('place', String(ev.place))
    if (ev?.end_date) params.set('date', String(ev.end_date))
    if (ev?.season) params.set('season', String(ev.season))
    if (ev?.event_id) params.set('event_id', String(ev.event_id))
    const data = await api.get<TcsKoResponse>(`/stats/tcs-ko-pairings?${params.toString()}`)
    koModalData.value = data
  } catch (e: any) {
    koModalError.value = e?.message || t('sessions.koErrLoad')
  } finally {
    koModalLoading.value = false
  }
}

const closeTcsKoModal = () => {
  koModalOpen.value = false
}

const filteredKoPairs = computed<TcsKoPair[]>(() => {
  const list = [...(koModalData.value?.pairs || [])]
  if (koSortMode.value === 'seed_order') {
    list.sort((a, b) => a.seed_no - b.seed_no)
  } else {
    list.sort((a, b) => a.pair_no - b.pair_no)
  }
  const q = koSearch.value.trim().toLowerCase()
  return list.filter((p) => {
    if (koOnlyClose.value && !p.is_close_duel) return false
    if (!q) return true
    const hay = `${p.challenger.name} ${p.challenger.country} ${p.favorite.name} ${p.favorite.country}`.toLowerCase()
    return hay.includes(q)
  })
})

// Filtry
const filters = ref({
  date_from: '',
  date_to: '',
  session_type: '',
  category: '',
  limit: 20,
  skip: 0,
})

const sessionTypeMap: Record<string, string> = {
  COMPETITION: 'Konkurs Główny',
  QUA: 'Kwalifikacje',
  QUALIFICATION: 'Kwalifikacje',
  TRAINING: 'Trening',
  TRIAL: 'Seria próbna',
}

const formatSessionType = (raw?: string | null) => {
  const code = String(raw || '').toUpperCase()
  const key = `session.${code}`
  const translated = t(key)
  if (translated !== key) return translated
  return sessionTypeMap[code] || raw || t('sessions.unknown')
}

const fetchCountries = async () => {
  try {
    const data: Country[] = await api.get('/athletes/countries', { cacheTtlMs: 300000 })
    countries.value = data.reduce(
      (acc, curr) => {
        acc[curr.code] = curr.name
        return acc
      },
      {} as Record<string, string>,
    )
  } catch (e) {
    console.error('Błąd pobierania krajów:', e)
  }
}

const fetchSessions = async (append = false) => {
  if (append) {
    loadingMore.value = true
  } else {
    loading.value = true
    filters.value.skip = 0
    errorMessage.value = null
  }

  try {
    const data: SessionLight[] = await api.post('/stats/sessions', filters.value)
    if (append) {
      sessions.value = [...sessions.value, ...data]
    } else {
      sessions.value = data
    }
  } catch (e: any) {
    console.error('Błąd pobierania sesji:', e)
    errorMessage.value = e.message || t('common.networkError')
  } finally {
    loading.value = false
    loadingMore.value = false
  }
}

const loadMore = () => {
  filters.value.skip += filters.value.limit
  fetchSessions(true)
}

const applyFilters = () => {
  fetchSessions(false)
}

const clearFilters = () => {
  filters.value = { date_from: '', date_to: '', session_type: '', category: '', limit: 20, skip: 0 }
  fetchSessions(false)
}

const sessionListMode = ref<'grouped' | 'flat'>('grouped')
const expandedWeekendKeys = ref<Record<string, boolean>>({})
const refreshingWeekendKey = ref<string | null>(null)
const weekendFeedback = ref<{ type: 'ok' | 'err'; text: string } | null>(null)

const stripArrow = (label: string): string => label.replace(/\s*↗+$/g, '').trim()

const canRefreshWeekend = (group: {
  eventId: string
  minDate: string
  maxDate: string
}): boolean =>
  Boolean(auth.isAdmin.value && group.eventId && isWithinOneMonth(group.maxDate || group.minDate))

const isWithinOneMonth = (dateStr?: string | null): boolean => {
  if (!dateStr) return true
  const parsed = Date.parse(String(dateStr).slice(0, 10))
  if (!Number.isFinite(parsed)) return true
  const diffDays = Math.abs(Date.now() - parsed) / 86400000
  return diffDays <= 31
}

const groupedSessionWeekends = computed(() => {
  interface WeekendBucket {
    key: string
    eventId: string
    place: string
    country: string
    category_code: string
    season: string
    minDate: string
    maxDate: string
    sessions: SessionLight[]
  }
  const buckets: WeekendBucket[] = []
  const byEventId = new Map<string, WeekendBucket>()

  for (const s of sessions.value) {
    const evId = String(s.event_id || '').trim()
    const place = String(s.event_place || t('common.noPlace')).trim()
    const country = String(s.event_country || '').trim()
    const cat = String(s.category_code || '').trim()
    const season = String(s.season || '').trim()
    const dStr = String(s.date || '').slice(0, 10)

    let target: WeekendBucket | undefined
    if (evId && byEventId.has(evId)) {
      target = byEventId.get(evId)
    } else {
      target = buckets.find((b) => {
        if (b.place.toLowerCase() !== place.toLowerCase() || b.category_code !== cat) return false
        if (!dStr || !b.minDate) return true
        const t1 = Date.parse(dStr)
        const t2 = Date.parse(b.minDate)
        return Number.isFinite(t1) && Number.isFinite(t2) && Math.abs(t1 - t2) <= 5 * 86400000
      })
    }

    if (!target) {
      const key = evId ? `ev_${evId}` : `pl_${place.toLowerCase()}_${cat}_${dStr || buckets.length}`
      target = {
        key,
        eventId: evId,
        place,
        country,
        category_code: cat,
        season,
        minDate: dStr,
        maxDate: dStr,
        sessions: [],
      }
      buckets.push(target)
    }
    if (evId) {
      if (!target.eventId) target.eventId = evId
      if (!byEventId.has(evId)) byEventId.set(evId, target)
    }

    target.sessions.push(s)
    if (dStr) {
      if (!target.minDate || dStr < target.minDate) target.minDate = dStr
      if (!target.maxDate || dStr > target.maxDate) target.maxDate = dStr
    }
    if (!target.country && country) target.country = country
    if (!target.season && season) target.season = season
  }

  for (const b of buckets) {
    b.sessions.sort((a, bItem) => {
      const da = `${a.date || ''} ${a.time || ''}`
      const db = `${bItem.date || ''} ${bItem.time || ''}`
      return da.localeCompare(db)
    })
  }

  buckets.sort((a, b) => {
    const aLatestRes = a.sessions
      .filter((s) => s.has_results)
      .reduce((max, s) => ((s.date || '') > max ? s.date || '' : max), '')
    const bLatestRes = b.sessions
      .filter((s) => s.has_results)
      .reduce((max, s) => ((s.date || '') > max ? s.date || '' : max), '')
    const aHas = aLatestRes ? 1 : 0
    const bHas = bLatestRes ? 1 : 0
    if (aHas !== bHas) return bHas - aHas
    if (aHas === 1 && aLatestRes !== bLatestRes) return bLatestRes.localeCompare(aLatestRes)
    return (b.maxDate || '').localeCompare(a.maxDate || '')
  })
  return buckets
})

const isWeekendExpanded = (key: string, idx: number): boolean => {
  if (key in expandedWeekendKeys.value) return Boolean(expandedWeekendKeys.value[key])
  return idx === 0
}

const isTrainingOrTrialType = (raw?: string | null): boolean => {
  const st = String(raw || '').trim().toUpperCase()
  return st === 'TRAINING' || st === 'TRIAL'
}

const hasGroupTrainingResults = (group: { sessions: SessionLight[] }): boolean =>
  group.sessions.some((s) => isTrainingOrTrialType(s.session_type) && Boolean(s.has_results))

const hasGroupCompetitionResults = (group: { sessions: SessionLight[] }): boolean =>
  group.sessions.some(
    (s) => String(s.session_type || '').trim().toUpperCase() === 'COMPETITION' && Boolean(s.has_results),
  )

const toggleWeekendGroup = (key: string, idx: number) => {
  const curr = isWeekendExpanded(key, idx)
  expandedWeekendKeys.value[key] = !curr
}

const getWeekendSummaryLink = (group: {
  eventId: string
  place: string
  category_code: string
  minDate: string
  maxDate: string
}): string => {
  if (group.eventId) {
    return `/sessions/weekend/${encodeURIComponent(group.eventId)}`
  }
  const refDate = group.minDate || group.maxDate || ''
  const fallbackKey = `${group.place.trim().toLowerCase()}__${refDate}`
  const qs = group.category_code ? `?category=${encodeURIComponent(group.category_code)}` : ''
  return `/sessions/weekend/${encodeURIComponent(fallbackKey)}${qs}`
}

const refreshWeekendGroup = async (group: {
  key: string
  eventId: string
  place: string
  country: string
  category_code: string
  season: string
}) => {
  if (!group.eventId || refreshingWeekendKey.value) return
  refreshingWeekendKey.value = group.key
  weekendFeedback.value = null
  try {
    const res = await api.post<any>(`/stats/weekend/${encodeURIComponent(group.eventId)}/refresh`, {
      season: group.season || '2027',
      category_code: group.category_code || 'WC',
      place: group.place,
      country: group.country,
    })
    weekendFeedback.value = {
      type: 'ok',
      text: t('sessions.weekendRefreshOk', { count: res?.sessions_count ?? 0 }),
    }
    await fetchSessions(false)
    expandedWeekendKeys.value[group.key] = true
  } catch (e: any) {
    weekendFeedback.value = {
      type: 'err',
      text: e?.message || t('sessions.weekendRefreshErr'),
    }
  } finally {
    refreshingWeekendKey.value = null
  }
}

const route = useRoute()

onMounted(() => {
  fetchCountries()
  fetchSessions()
  if (route.query.tab === 'calendar') {
    openCalendarTab()
  }
})
</script>

<template>
  <div class="page">
    <div class="view-header">
      <div class="title-cluster">
        <h2>{{ t('nav.sessions') }}</h2>
        <span class="sub-counter" v-if="activeViewTab === 'sessions' && sessions.length > 0">
          {{ t('sessions.shownCount', { count: sessions.length }) }}
        </span>
        <span class="sub-counter" v-else-if="activeViewTab === 'calendar' && calendarEvents.length > 0">
          {{ t('sessions.calCount', { count: calendarEvents.length }) }}
        </span>
      </div>
      <div class="view-mode-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          :aria-selected="activeViewTab === 'sessions'"
          class="view-tab-btn"
          :class="{ active: activeViewTab === 'sessions' }"
          @click="activeViewTab = 'sessions'"
        >
          <AppIcon name="table" :size="14" />
          <span>{{ t('sessions.tabSessions') }}</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeViewTab === 'calendar'"
          class="view-tab-btn"
          :class="{ active: activeViewTab === 'calendar' }"
          @click="openCalendarTab"
        >
          <AppIcon name="calendar" :size="14" />
          <span>{{ t('sessions.tabCalendar') }}</span>
        </button>
      </div>
    </div>

    <!-- ZAKŁADKA KALENDARZ PUCHARU ŚWIATA I CYKLI FIS -->
    <div v-if="activeViewTab === 'calendar'" class="calendar-section">
      <div class="filters-toolbar">
        <div class="filter-item">
          <label>{{ t('common.season') }}:</label>
          <select v-model="calendarSeason" class="filter-input-sm" @change="fetchCalendar">
            <option v-for="seasonOpt in calendarSeasonOptions" :key="seasonOpt" :value="seasonOpt">
              {{ t('sessions.seasonOpt', { range: getFisSeasonRangeLabel(seasonOpt), season: seasonOpt }) }}
            </option>
            <option value="2025">{{ t('sessions.seasonOpt', { range: '2024/2025', season: '2025' }) }}</option>
          </select>
        </div>
        <div class="filter-item">
          <label>{{ t('sessions.cycleLabel') }}</label>
          <select v-model="calendarCategory" class="filter-input-sm" @change="fetchCalendar">
            <option value="WC">{{ formatCategory('WC') }} (WC)</option>
            <option value="GP">{{ formatCategory('GP') }} (GP)</option>
            <option value="COC">{{ formatCategory('COC') }} (COC)</option>
            <option value="FC">{{ formatCategory('FC') }} (FC)</option>
            <option value="WSC">{{ formatCategory('WSC') }} (WSC)</option>
            <option value="OWG">{{ formatCategory('OWG') }} (OWG)</option>
            <option value="SFWC">{{ formatCategory('SFWC') }} (SFWC)</option>
          </select>
        </div>
        <div class="filter-item filter-actions">
          <button type="button" class="btn-clear-sm" @click="fetchCalendar" :disabled="loadingCalendar">
            <AppIcon name="refresh" :size="14" />
            <span>{{ t('sessions.refreshCalendar') }}</span>
          </button>
        </div>
      </div>

      <SkiLoader v-if="loadingCalendar">{{ t('sessions.loadingCalendar') }}</SkiLoader>
      <div v-else-if="calendarError" class="error-container">
        <p class="error-text">⚠️ {{ calendarError }}</p>
        <button @click="fetchCalendar" class="btn-retry">{{ t('common.retry') }}</button>
      </div>
      <div v-else-if="calendarEvents.length > 0">
        <div class="table-responsive desktop-only">
          <table class="sessions-table">
            <thead>
              <tr>
                <th style="width: 170px">{{ t('sessions.calThDate') }}</th>
                <th>{{ t('sessions.calThPlace') }}</th>
                <th style="width: 160px">{{ t('sessions.calThStatus') }}</th>
                <th style="width: 240px; text-align: right">{{ t('sessions.calThActions') }}</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="ev in calendarEvents" :key="getCalendarEventKey(ev)">
                <tr
                  :class="{
                    'cal-row-expandable': ev.sessions && ev.sessions.length > 0,
                    'cal-row-expanded': isCalendarEventExpanded(ev),
                  }"
                  @click="toggleCalendarEvent(ev)"
                >
                  <td>
                    <strong>{{ ev.date_label }}</strong>
                  </td>
                  <td>
                    <div class="location-row">
                      <CountryFlag
                        v-if="ev.country && ev.country !== 'FIS'"
                        :code="ev.country"
                        size="sm"
                        :title="countries[ev.country] || ev.country"
                      />
                      <span class="place-name">{{ ev.place }}</span>
                      <span v-if="ev.tournament_tag" class="cal-tourney-badge">
                        {{ tournamentBadgeLabel(ev.tournament_tag) }}
                      </span>
                    </div>
                  </td>
                  <td>
                    <span v-if="ev.status === 'COMPLETED'" class="cal-status-pill done">
                      {{ t('sessions.calStatusDone', { count: ev.sessions_count }) }}
                    </span>
                    <span v-else-if="ev.status === 'IN_PROGRESS'" class="cal-status-pill progress">
                      {{ t('sessions.calStatusProgress', { count: ev.sessions_count }) }}
                    </span>
                    <span v-else-if="ev.status === 'CANCELLED'" class="cal-status-pill cancelled">
                      {{ t('sessions.calStatusCancelled') }}
                    </span>
                    <span v-else-if="ev.status === 'AWAITING_RESULTS' || ev.status === 'PAST'" class="cal-status-pill awaiting">
                      {{ t('sessions.calStatusAwaiting') }}
                    </span>
                    <span v-else class="cal-status-pill upcoming">
                      {{ t('sessions.calStatusUpcoming') }}
                    </span>
                  </td>
                  <td style="text-align: right">
                    <div class="cal-actions">
                      <button
                        v-if="ev.tournament_tag === 'TCS'"
                        type="button"
                        class="btn-cal-ko"
                        :title="t('sessions.koBtnTitle')"
                        @click.stop="openTcsKoModal(ev)"
                      >
                        ⚔️ {{ t('sessions.koBtnLabel') }}
                      </button>
                      <button
                        v-if="ev.sessions && ev.sessions.length > 0"
                        type="button"
                        class="btn-cal-expand"
                        :class="{ active: isCalendarEventExpanded(ev) }"
                        :aria-expanded="isCalendarEventExpanded(ev)"
                        :title="isCalendarEventExpanded(ev) ? t('sessions.collapseCalTitle') : t('sessions.expandCalTitle')"
                        @click.stop="toggleCalendarEvent(ev)"
                      >
                        <span>{{ t('sessions.calDrawerListBtn', { count: ev.sessions.length }) }}</span>
                        <span class="cal-arrow">{{ isCalendarEventExpanded(ev) ? '▲' : '▼' }}</span>
                      </button>
                      <a
                        v-if="ev.url"
                        :href="ev.url"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="cal-fis-link"
                        @click.stop
                      >
                        FIS ↗
                      </a>
                    </div>
                  </td>
                </tr>

                <!-- Rozwinięta lista wszystkich rozegranych sesji dla weekendu -->
                <tr
                  v-if="isCalendarEventExpanded(ev) && ev.sessions && ev.sessions.length > 0"
                  class="cal-sessions-drawer-row"
                >
                  <td colspan="4">
                    <div class="cal-sessions-panel">
                      <div class="cal-sessions-panel-head">
                        <span>{{ t('sessions.calSessionsHead') }} <strong>{{ ev.place }}</strong> ({{ ev.date_label }})</span>
                        <small>{{ formatSessionsCount(ev.sessions.length) }}</small>
                      </div>
                      <div class="cal-sessions-list">
                        <div
                          v-for="s in ev.sessions"
                          :key="s.id"
                          class="cal-session-item"
                        >
                          <div class="cal-session-main">
                            <span class="cal-session-date">
                              {{ s.date }}<template v-if="s.time"> · {{ s.time }}</template>
                            </span>
                            <span
                              class="cal-session-type-pill"
                              :class="(s.session_type || '').toLowerCase()"
                            >
                              {{ formatSessionType(s.session_type) }}
                            </span>
                            <span class="cal-session-title">
                              {{ s.title || ev.place }}
                            </span>
                            <span v-if="s.hillSize" class="cal-session-hill">
                              HS {{ s.hillSize }}
                            </span>
                            <span v-if="s.is_cancelled" class="cal-session-cancelled">
                              {{ t('sessions.cancelledSingle') }}
                            </span>
                          </div>
                          <RouterLink
                            :to="`/sessions/${s.id}`"
                            class="btn-details-sm"
                          >
                            <span>{{ stripArrow(t('common.results')) }}</span>
                            <AppIcon name="chevron-right" :size="14" />
                          </RouterLink>
                        </div>
                      </div>
                    </div>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>

        <!-- KARTY MOBILNE KALENDARZA (<= 768px) -->
        <div class="mobile-cards-list mobile-only">
          <div
            v-for="ev in calendarEvents"
            :key="'m_' + getCalendarEventKey(ev)"
            class="session-m-card"
            :class="{ 'cal-card-expanded': isCalendarEventExpanded(ev) }"
            @click="toggleCalendarEvent(ev)"
          >
            <div class="smc-top">
              <strong class="smc-date">{{ ev.date_label }}</strong>
              <span v-if="ev.status === 'COMPLETED'" class="cal-status-pill done">
                {{ t('sessions.calStatusDone', { count: ev.sessions_count }) }}
              </span>
              <span v-else-if="ev.status === 'IN_PROGRESS'" class="cal-status-pill progress">
                {{ t('sessions.calStatusProgress', { count: ev.sessions_count }) }}
              </span>
              <span v-else-if="ev.status === 'CANCELLED'" class="cal-status-pill cancelled">
                {{ t('sessions.calStatusCancelled') }}
              </span>
              <span v-else-if="ev.status === 'AWAITING_RESULTS' || ev.status === 'PAST'" class="cal-status-pill awaiting">
                {{ t('sessions.calStatusAwaiting') }}
              </span>
              <span v-else class="cal-status-pill upcoming">
                {{ t('sessions.calStatusUpcoming') }}
              </span>
            </div>

            <div class="smc-location">
              <CountryFlag
                v-if="ev.country && ev.country !== 'FIS'"
                :code="ev.country"
                size="sm"
                :title="countries[ev.country] || ev.country"
              />
              <span class="place-name">{{ ev.place }}</span>
              <span v-if="ev.tournament_tag" class="cal-tourney-badge">
                {{ tournamentBadgeLabel(ev.tournament_tag) }}
              </span>
            </div>

            <div class="smc-actions">
              <button
                v-if="ev.tournament_tag === 'TCS'"
                type="button"
                class="btn-cal-ko smc-ko-btn"
                :title="t('sessions.koBtnTitle')"
                @click.stop="openTcsKoModal(ev)"
              >
                ⚔️ {{ t('sessions.koBtnLabel') }}
              </button>
              <button
                v-if="ev.sessions && ev.sessions.length > 0"
                type="button"
                class="btn-cal-expand smc-expand-btn"
                :class="{ active: isCalendarEventExpanded(ev) }"
                @click.stop="toggleCalendarEvent(ev)"
              >
                <span>📋 {{ t('sessions.calSessionsLabel', { count: ev.sessions.length }) }}</span>
                <span class="cal-arrow">{{ isCalendarEventExpanded(ev) ? '▲' : '▼' }}</span>
              </button>
              <a
                v-if="ev.url"
                :href="ev.url"
                target="_blank"
                rel="noopener noreferrer"
                class="cal-fis-link smc-fis-btn"
                @click.stop
              >
                FIS ↗
              </a>
            </div>

            <div
              v-if="isCalendarEventExpanded(ev) && ev.sessions && ev.sessions.length > 0"
              class="cal-sessions-panel smc-sessions-panel"
              @click.stop
            >
              <div class="cal-sessions-list">
                <div
                  v-for="s in ev.sessions"
                  :key="'ms_' + s.id"
                  class="cal-session-item smc-session-item"
                >
                  <div class="cal-session-main">
                    <span class="cal-session-date">
                      {{ s.date }}<template v-if="s.time"> · {{ s.time }}</template>
                    </span>
                    <span
                      class="cal-session-type-pill"
                      :class="(s.session_type || '').toLowerCase()"
                    >
                      {{ formatSessionType(s.session_type) }}
                    </span>
                    <span class="cal-session-title">{{ s.title || ev.place }}</span>
                    <span v-if="s.hillSize" class="cal-session-hill">HS {{ s.hillSize }}</span>
                    <span v-if="s.is_cancelled" class="cal-session-cancelled">{{ t('sessions.cancelledSingle') }}</span>
                  </div>
                  <RouterLink :to="`/sessions/${s.id}`" class="btn-details-sm smc-session-link">
                    <span>{{ stripArrow(t('common.results')) }}</span>
                    <AppIcon name="chevron-right" :size="14" />
                  </RouterLink>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div v-else class="no-results">
        {{ t('sessions.calEmpty') }}
      </div>
    </div>

    <template v-if="activeViewTab === 'sessions'">
    <!-- KOMPAKTOWY PASEK FILTRÓW -->
    <div class="filters-toolbar">
      <div class="filter-item">
        <label>{{ t('sessions.dateFrom') }}</label>
        <input
          type="date"
          v-model="filters.date_from"
          class="filter-input-sm"
          @change="applyFilters"
        />
      </div>

      <div class="filter-item">
        <label>{{ t('sessions.dateTo') }}</label>
        <input
          type="date"
          v-model="filters.date_to"
          class="filter-input-sm"
          @change="applyFilters"
        />
      </div>

      <div class="filter-item">
        <label>{{ t('sessions.sessionType') }}</label>
        <select v-model="filters.session_type" class="filter-input-sm" @change="applyFilters">
          <option value="">{{ t('sessions.allTypes') }}</option>
          <option value="COMPETITION">🏆 {{ formatSessionType('COMPETITION') }}</option>
          <option value="QUA">🎯 {{ formatSessionType('QUA') }}</option>
          <option value="TRAINING">⏱️ {{ formatSessionType('TRAINING') }}</option>
          <option value="TRIAL">🔄 {{ formatSessionType('TRIAL') }}</option>
        </select>
      </div>

      <div class="filter-item">
        <label>{{ t('sessions.rankLabel') }}</label>
        <select v-model="filters.category" class="filter-input-sm" @change="applyFilters">
          <option value="">{{ t('sessions.allRanks') }}</option>
          <option value="WC">{{ formatCategory('WC') }} (WC)</option>
          <option value="GP">{{ formatCategory('GP') }} (GP)</option>
          <option value="COC">{{ formatCategory('COC') }} (COC)</option>
          <option value="FC">{{ formatCategory('FC') }} (FC)</option>
          <option value="OWG">{{ formatCategory('OWG') }} (OWG)</option>
          <option value="WSC">{{ formatCategory('WSC') }} (WSC)</option>
          <option value="SFWC">{{ formatCategory('SFWC') }} (SFWC)</option>
        </select>
      </div>

      <div class="filter-item filter-actions">
        <div class="view-split-pills">
          <button
            type="button"
            class="split-pill-btn"
            :class="{ active: sessionListMode === 'grouped' }"
            @click="sessionListMode = 'grouped'"
          >
            {{ t('sessions.weekendView') }}
          </button>
          <button
            type="button"
            class="split-pill-btn"
            :class="{ active: sessionListMode === 'flat' }"
            @click="sessionListMode = 'flat'"
          >
            {{ t('sessions.flatView') }}
          </button>
        </div>
        <button @click="clearFilters" class="btn-clear-sm" :title="t('sessions.resetFiltersTitle')">
          <AppIcon name="x" :size="13" />
          <span>{{ t('common.clear') }}</span>
        </button>
      </div>
    </div>

    <p v-if="weekendFeedback" :class="weekendFeedback.type === 'ok' ? 'weekend-fb-ok' : 'weekend-fb-err'">
      {{ weekendFeedback.text }}
    </p>

    <SkiLoader v-if="loading">{{ t('sessions.loadingSessions') }}</SkiLoader>

    <div v-else>
      <div v-if="errorMessage" class="error-container">
        <p class="error-text">⚠️ {{ errorMessage }}</p>
        <button @click="fetchSessions(false)" class="btn-retry">{{ t('common.retry') }}</button>
      </div>

      <div v-else-if="sessions.length > 0">
        <!-- WIDOK GRUPOWANY WEEKENDAMI (SPÓJNY Z KALENDARZEM) -->
        <div v-if="sessionListMode === 'grouped'" class="weekend-groups-list">
          <div
            v-for="(grp, gIdx) in groupedSessionWeekends"
            :key="grp.key"
            class="weekend-group-card"
          >
            <div class="wg-header" @click="toggleWeekendGroup(grp.key, gIdx)">
              <div class="wg-left">
                <span class="cal-chevron" :class="{ open: isWeekendExpanded(grp.key, gIdx) }">▸</span>
                <CountryFlag
                  v-if="grp.country"
                  :code="grp.country"
                  size="sm"
                  :title="countries[grp.country] || grp.country"
                />
                <div class="wg-title-col">
                  <div class="wg-title-line">
                    <strong class="place-name">{{ grp.place }}</strong>
                    <span v-if="grp.category_code" class="cat-chip">{{ grp.category_code }}</span>
                    <span
                      v-if="hasGroupTrainingResults(grp) && !hasGroupCompetitionResults(grp)"
                      class="wg-training-badge"
                    >
                      {{ t('sessions.trainingAvailable') }}
                    </span>
                  </div>
                  <small class="wg-date-range">
                    {{ grp.minDate }}<template v-if="grp.maxDate && grp.maxDate !== grp.minDate"> – {{ grp.maxDate }}</template>
                    · {{ formatSessionsCount(grp.sessions.length) }}
                  </small>
                </div>
              </div>
              <div class="wg-actions" :class="{ 'is-single': !canRefreshWeekend(grp) }" @click.stop>
                <RouterLink
                  :to="getWeekendSummaryLink(grp)"
                  class="btn-weekend-summary"
                >
                  <AppIcon name="table" :size="14" />
                  <span>{{ t('sessions.weekendTableBtn') }}</span>
                </RouterLink>
                <button
                  v-if="canRefreshWeekend(grp)"
                  type="button"
                  class="btn-weekend-refresh"
                  :disabled="refreshingWeekendKey === grp.key"
                  @click="refreshWeekendGroup(grp)"
                >
                  <AppIcon :name="refreshingWeekendKey === grp.key ? 'clock' : 'refresh'" :size="13" />
                  <span>{{ refreshingWeekendKey === grp.key ? t('sessions.refreshingWeekend') : t('sessions.refreshWeekend') }}</span>
                </button>
              </div>
            </div>

            <div v-if="isWeekendExpanded(grp.key, gIdx)" class="wg-sessions-body">
              <div
                v-for="s in grp.sessions"
                :key="s._id"
                class="cal-session-item"
              >
                <div class="cal-session-main">
                  <span class="cal-session-date">
                    {{ s.date || t('common.noDate') }}<template v-if="s.time"> · {{ s.time }}</template>
                  </span>
                  <span
                    class="cal-session-type-pill"
                    :class="(s.session_type || '').toLowerCase()"
                  >
                    {{ formatSessionType(s.session_type) }}
                  </span>
                  <span class="cal-session-title">
                    {{ s.title || grp.place }}
                  </span>
                  <span v-if="s.hillSize" class="cal-session-hill">
                    HS {{ s.hillSize }}
                  </span>
                  <span
                    class="sess-status-pill"
                    :class="resultsStatusClass(resolveResultsStatus(s))"
                    :title="resultsStatusTooltip(s) || undefined"
                  >
                    {{ resultsStatusLabel(resolveResultsStatus(s)) }}
                  </span>
                  <span
                    v-if="getLastCheckedRaw(s)"
                    class="sess-checked-meta"
                    :title="resultsStatusTooltip(s) || undefined"
                  >
                    {{ t('sessions.lastCheckedAt', { date: formatSessionTimestamp(getLastCheckedRaw(s), bcp47Locale) }) }}
                  </span>
                </div>
                <RouterLink :to="`/sessions/${s._id}`" class="btn-details-sm wg-details-btn">
                  <span>{{ stripArrow(t('common.details')) }}</span>
                  <AppIcon name="chevron-right" :size="14" />
                </RouterLink>
              </div>
            </div>
          </div>
        </div>

        <template v-else>
        <div class="table-responsive desktop-only">
          <table class="sessions-table">
            <thead>
              <tr>
                <th style="width: 140px">{{ t('common.term') }}</th>
                <th style="width: 80px; text-align: center">{{ t('sessions.thRank') }}</th>
                <th>{{ t('sessions.thPlaceEvent') }}</th>
                <th style="width: 160px">{{ t('sessions.thType') }}</th>
                <th style="width: 110px; text-align: right">{{ t('common.action') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="s in sessions" :key="s._id">
                <td>
                  <div class="date-block">
                    <span class="date-main">{{ s.date || t('common.noDate') }}</span>
                    <span v-if="s.time" class="time-tag">{{ s.time }}</span>
                  </div>
                </td>
                <td style="text-align: center">
                  <span class="cat-chip">{{ s.category_code || '-' }}</span>
                </td>
                <td>
                  <div class="location-row">
                    <CountryFlag
                      v-if="s.event_country"
                      :code="s.event_country"
                      size="sm"
                      :title="countries[s.event_country] || s.event_country"
                    />
                    <span class="place-name">{{ s.event_place || t('common.noPlace') }}</span>
                  </div>
                  <small v-if="s.title" class="session-sub-title">{{ s.title }}</small>
                </td>
                <td>
                  <span
                    :class="[
                      'session-type-chip',
                      (s.session_type || '').includes('COMPETITION') ? 'comp' : (s.session_type || '').includes('QUA') ? 'qua' : 'other',
                    ]"
                  >
                    {{ formatSessionType(s.session_type) }}
                  </span>
                  <span
                    class="sess-status-pill"
                    style="margin-left: 6px"
                    :class="resultsStatusClass(resolveResultsStatus(s))"
                    :title="resultsStatusTooltip(s) || undefined"
                  >
                    {{ resultsStatusLabel(resolveResultsStatus(s)) }}
                  </span>
                  <div v-if="getLastCheckedRaw(s)" class="sess-checked-meta" style="margin-top: 3px">
                    {{ t('sessions.lastCheckedAt', { date: formatSessionTimestamp(getLastCheckedRaw(s), bcp47Locale) }) }}
                  </div>
                </td>
                <td style="text-align: right">
                  <RouterLink :to="`/sessions/${s._id}`" class="btn-details-sm">
                    <span>{{ stripArrow(t('common.details')) }}</span>
                    <AppIcon name="chevron-right" :size="14" />
                  </RouterLink>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- KARTY MOBILNE SESJI (<= 768px) -->
        <div class="mobile-cards-list mobile-only">
          <div v-for="s in sessions" :key="'m_' + s._id" class="session-m-card">
            <div class="smc-top">
              <div class="smc-date-wrap">
                <strong class="smc-date">{{ s.date || t('common.noDate') }}</strong>
                <span v-if="s.time" class="time-tag">{{ s.time }}</span>
              </div>
              <div class="smc-badges">
                <span class="cat-chip">{{ s.category_code || '-' }}</span>
                <span
                  :class="[
                    'session-type-chip',
                    (s.session_type || '').includes('COMPETITION') ? 'comp' : (s.session_type || '').includes('QUA') ? 'qua' : 'other',
                  ]"
                >
                  {{ formatSessionType(s.session_type) }}
                </span>
              </div>
            </div>

            <div class="smc-location">
              <CountryFlag
                v-if="s.event_country"
                :code="s.event_country"
                size="sm"
                :title="countries[s.event_country] || s.event_country"
              />
              <span class="place-name">{{ s.event_place || t('common.noPlace') }}</span>
            </div>
            <small v-if="s.title" class="session-sub-title smc-subtitle">{{ s.title }}</small>
            <div class="smc-status-row">
              <span
                class="sess-status-pill"
                :class="resultsStatusClass(resolveResultsStatus(s))"
                :title="resultsStatusTooltip(s) || undefined"
              >
                {{ resultsStatusLabel(resolveResultsStatus(s)) }}
              </span>
              <span v-if="getLastCheckedRaw(s)" class="sess-checked-meta">
                {{ t('sessions.lastCheckedAt', { date: formatSessionTimestamp(getLastCheckedRaw(s), bcp47Locale) }) }}
              </span>
            </div>

            <div class="smc-actions">
              <RouterLink :to="`/sessions/${s._id}`" class="btn-details-sm smc-full-btn">
                {{ t('sessions.viewMobileResults') }}
              </RouterLink>
            </div>
          </div>
        </div>
        </template>
      </div>

      <div v-if="!errorMessage && sessions.length >= filters.limit" class="load-more-container">
        <button @click="loadMore" :disabled="loadingMore" class="btn-load-more">
          {{ loadingMore ? t('common.loading') : t('sessions.loadOlder') }}
        </button>
      </div>

      <div v-if="!errorMessage && sessions.length === 0" class="no-results">
        {{ t('sessions.empty') }}
      </div>
    </div>
    </template>

    <!-- Modal: Pary systemu KO (Turniej Czterech Skoczni) -->
    <div v-if="koModalOpen" class="ko-modal-backdrop" @click.self="closeTcsKoModal">
      <div class="ko-modal" role="dialog" aria-modal="true">
        <div class="ko-modal-header">
          <div class="ko-modal-title-wrap">
            <CountryFlag
              v-if="koModalData?.country || (koModalEvent?.country && koModalEvent.country !== 'FIS')"
              :code="koModalData?.country || koModalEvent?.country"
              size="sm"
            />
            <div>
              <h3>{{ t('sessions.koModalTitle') }}</h3>
              <p class="ko-modal-sub">
                {{ koModalData?.place || koModalEvent?.place }}
                <template v-if="koModalData?.qua_date">
                  · {{ t('sessions.koQuaRef', { date: koModalData.qua_date }) }}
                </template>
              </p>
            </div>
          </div>
          <button type="button" class="ko-modal-close" @click="closeTcsKoModal" aria-label="Zamknij">
            ✕
          </button>
        </div>

        <div class="ko-rules-banner">
          {{ t('sessions.koRulesBanner') }}
        </div>

        <div v-if="koModalLoading" class="ko-modal-state">
          <SkiLoader size="md" :text="t('common.loading')" />
        </div>

        <div v-else-if="koModalError" class="ko-modal-state ko-modal-err">
          {{ koModalError }}
        </div>

        <div v-else-if="koModalData && !koModalData.ready" class="ko-modal-state ko-modal-not-ready">
          <span class="ko-pending-icon">⏳</span>
          <p>{{ koModalData.message }}</p>
        </div>

        <div v-else-if="koModalData?.ready" class="ko-modal-body">
          <div class="ko-controls-bar">
            <div class="ko-sort-pills">
              <button
                type="button"
                class="ko-sort-btn"
                :class="{ active: koSortMode === 'jump_order' }"
                @click="koSortMode = 'jump_order'"
              >
                {{ t('sessions.koSortJumpOrder') }}
              </button>
              <button
                type="button"
                class="ko-sort-btn"
                :class="{ active: koSortMode === 'seed_order' }"
                @click="koSortMode = 'seed_order'"
              >
                {{ t('sessions.koSortSeedOrder') }}
              </button>
            </div>

            <div class="ko-filter-right">
              <label class="ko-close-toggle">
                <input v-model="koOnlyClose" type="checkbox" />
                <span>{{ t('sessions.koFilterClose') }}</span>
              </label>
              <input
                v-model="koSearch"
                type="search"
                class="ko-search-input"
                :placeholder="t('sessions.koSearchPlaceholder')"
              />
            </div>
          </div>

          <div v-if="filteredKoPairs.length === 0" class="ko-modal-state">
            {{ t('sessions.koEmptyFiltered') }}
          </div>

          <div v-else class="ko-pairs-list">
            <div
              v-for="pair in filteredKoPairs"
              :key="pair.pair_no"
              class="ko-pair-card"
              :class="{ 'is-close': pair.is_close_duel }"
            >
              <div class="ko-pair-head">
                <div class="ko-pair-tags">
                  <span class="ko-pair-num">{{ t('sessions.koPairLabel', { num: pair.pair_no }) }}</span>
                  <span class="ko-seed-num">{{ t('sessions.koSeedLabel', { seed: pair.seed_no }) }}</span>
                </div>
                <div class="ko-pair-hints">
                  <span v-if="pair.is_close_duel" class="ko-hint-badge close">
                    ⚖️ {{ t('sessions.koCloseDuelBadge') }}
                  </span>
                  <span v-if="pair.lucky_loser_watch" class="ko-hint-badge ll">
                    🍀 {{ t('sessions.koLuckyLoserHint') }}
                  </span>
                  <span v-if="pair.qua_pts_gap != null" class="ko-gap-chip">
                    {{ t('sessions.koGapLabel', { gap: Math.abs(pair.qua_pts_gap).toFixed(1) }) }}
                  </span>
                </div>
              </div>

              <div class="ko-duel-grid">
                <!-- Challenger (#26..#50 - 1. na belce) -->
                <div class="ko-jumper-box challenger">
                  <div class="ko-jumper-top">
                    <span class="ko-qua-rank">#{{ pair.challenger.qua_rank }}</span>
                    <CountryFlag
                      v-if="pair.challenger.country"
                      :code="pair.challenger.country"
                      size="sm"
                      :title="countries[pair.challenger.country] || pair.challenger.country"
                    />
                    <RouterLink
                      v-if="pair.challenger.fis_code"
                      :to="`/athletes/${pair.challenger.fis_code}`"
                      class="ko-jumper-name"
                      @click="closeTcsKoModal"
                    >
                      {{ pair.challenger.name }}
                    </RouterLink>
                    <span v-else class="ko-jumper-name">{{ pair.challenger.name }}</span>
                    <span class="ko-order-tag">{{ t('sessions.koFirstInPair') }}</span>
                  </div>
                  <div class="ko-jumper-stats">
                    <span v-if="pair.challenger.qua_distance != null" class="ko-stat-pill">
                      {{ pair.challenger.qua_distance.toFixed(1) }} m
                    </span>
                    <span v-if="pair.challenger.qua_points != null" class="ko-stat-pill pts">
                      {{ pair.challenger.qua_points.toFixed(1) }} pkt
                    </span>
                    <span v-if="pair.challenger.price != null" class="ko-stat-pill price">
                      ESM {{ Number(pair.challenger.price).toFixed(1) }}
                    </span>
                    <span
                      v-if="pair.challenger.recent_ranks && pair.challenger.recent_ranks.length"
                      class="ko-form-mini"
                    >
                      <span
                        v-for="(rk, rIdx) in pair.challenger.recent_ranks"
                        :key="rIdx"
                        class="ko-form-dot"
                      >{{ rk }}</span>
                    </span>
                  </div>
                </div>

                <div class="ko-vs-divider">VS</div>

                <!-- Favorite (#25..#1 - 2. na belce) -->
                <div class="ko-jumper-box favorite">
                  <div class="ko-jumper-top">
                    <span class="ko-qua-rank fav">#{{ pair.favorite.qua_rank }}</span>
                    <CountryFlag
                      v-if="pair.favorite.country"
                      :code="pair.favorite.country"
                      size="sm"
                      :title="countries[pair.favorite.country] || pair.favorite.country"
                    />
                    <RouterLink
                      v-if="pair.favorite.fis_code"
                      :to="`/athletes/${pair.favorite.fis_code}`"
                      class="ko-jumper-name"
                      @click="closeTcsKoModal"
                    >
                      {{ pair.favorite.name }}
                    </RouterLink>
                    <span v-else class="ko-jumper-name">{{ pair.favorite.name }}</span>
                  </div>
                  <div class="ko-jumper-stats">
                    <span v-if="pair.favorite.qua_distance != null" class="ko-stat-pill">
                      {{ pair.favorite.qua_distance.toFixed(1) }} m
                    </span>
                    <span v-if="pair.favorite.qua_points != null" class="ko-stat-pill pts">
                      {{ pair.favorite.qua_points.toFixed(1) }} pkt
                    </span>
                    <span v-if="pair.favorite.price != null" class="ko-stat-pill price">
                      ESM {{ Number(pair.favorite.price).toFixed(1) }}
                    </span>
                    <span
                      v-if="pair.favorite.recent_ranks && pair.favorite.recent_ranks.length"
                      class="ko-form-mini"
                    >
                      <span
                        v-for="(rk, rIdx) in pair.favorite.recent_ranks"
                        :key="rIdx"
                        class="ko-form-dot"
                      >{{ rk }}</span>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.page {
  background: var(--color-surface);
  padding: 20px 24px;
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-card);
  border: none;
}

.view-header {
  margin-bottom: 14px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--color-border-subtle);
}
.title-cluster {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.title-cluster h2 {
  margin: 0;
  color: var(--color-text);
  font-size: 1.45em;
  font-weight: 800;
}
.sub-counter {
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
  font-size: 0.78em;
  font-weight: 600;
  padding: 3px 9px;
  border-radius: 999px;
}

/* PASEK FILTRÓW */
.filters-toolbar {
  display: flex;
  gap: 10px;
  background: var(--color-surface-subtle);
  padding: 12px 14px;
  border-radius: var(--radius-md);
  margin-bottom: 18px;
  border: none;
  flex-wrap: wrap;
  align-items: flex-end;
}
.filter-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1 1 150px;
  min-width: 130px;
}
.filter-item label {
  font-size: 0.72em;
  color: var(--color-text-muted);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  height: 16px;
  line-height: 16px;
}
.filter-input-sm {
  padding: 6px 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
  font-size: 0.85em;
  color: var(--color-text);
  width: 100%;
  min-height: 36px;
  box-sizing: border-box;
}
select.filter-input-sm {
  padding-right: 26px;
  text-overflow: ellipsis;
}
.filter-input-sm:focus {
  outline: none;
  border-color: var(--color-primary);
}

.filter-actions {
  flex: 0 0 auto;
  min-width: auto;
  justify-content: flex-end;
  flex-direction: row;
  align-items: center;
  gap: 8px;
}
.btn-clear-sm {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: 0.82em;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  white-space: nowrap;
  transition: all 0.2s;
  height: 33px;
}
.btn-clear-sm:hover:not(:disabled) {
  border-color: var(--color-border-strong);
  color: var(--color-text);
  background: var(--color-surface-subtle);
}
.btn-clear-sm:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

/* TABELA SESJI */
.sessions-table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
  font-size: 0.88em;
}
.sessions-table th,
.sessions-table td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--color-border-subtle);
  color: var(--color-text-secondary);
}
.sessions-table th {
  background-color: var(--color-surface-subtle);
  color: var(--color-text-muted);
  font-size: 0.72em;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  font-weight: 700;
  border-bottom: 1px solid var(--color-border);
}
.sessions-table tbody tr {
  transition: background-color 0.12s ease;
}
.sessions-table tbody tr:hover {
  background-color: var(--color-surface-subtle);
}

.date-block {
  display: flex;
  flex-direction: column;
  line-height: 1.25;
}
.date-main {
  color: var(--color-text);
  font-size: 0.95em;
  font-variant-numeric: tabular-nums;
}
.time-tag {
  color: var(--color-text-muted);
  font-size: 0.78em;
  font-variant-numeric: tabular-nums;
}

.cat-chip {
  background: var(--color-primary-soft);
  color: var(--color-primary);
  padding: 2px 7px;
  border-radius: 5px;
  font-weight: 700;
  font-size: 0.78em;
  font-family: var(--font-mono);
}

.location-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.place-name {
  color: var(--color-text);
  font-size: 0.95em;
  font-weight: 600;
}
.flag-img {
  width: 22px;
  height: auto;
  border-radius: 2px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.15);
  cursor: help;
}
.country-fallback {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  padding: 2px 5px;
  border-radius: 3px;
  font-size: 0.72em;
  font-weight: 700;
}
.session-sub-title {
  color: var(--color-text-muted);
  font-size: 0.8em;
  display: block;
  margin-top: 2px;
}

.session-type-chip {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.75em;
  font-weight: 700;
}
.session-type-chip.comp {
  background: var(--color-success-soft);
  color: var(--color-success-text);
}
.session-type-chip.qua {
  background: var(--color-info-soft);
  color: var(--color-info-text);
}
.session-type-chip.other {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.btn-details-sm {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  white-space: nowrap;
  background: var(--color-primary);
  color: #ffffff;
  padding: 5px 12px;
  border-radius: var(--radius-sm);
  text-decoration: none;
  font-weight: 600;
  font-size: 0.82em;
  transition: background 0.2s;
}
.btn-details-sm:hover {
  background: var(--color-primary-hover);
}

.load-more-container {
  text-align: center;
  margin-top: 18px;
}
.btn-load-more {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  padding: 8px 20px;
  border-radius: 999px;
  font-weight: 600;
  font-size: 0.85em;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  white-space: nowrap;
  transition: all 0.2s;
}
.btn-load-more:hover {
  background: var(--color-border-subtle);
  color: var(--color-text);
}

.error-container {
  padding: 20px;
  background: var(--color-danger-soft);
  border: 1px solid var(--color-danger-border);
  border-radius: var(--radius-md);
  text-align: center;
  margin: 15px 0;
}
.error-text {
  color: var(--color-danger-text);
  font-weight: 700;
  font-size: 0.95em;
  margin-bottom: 10px;
}
.btn-retry {
  background: var(--color-danger);
  color: #ffffff;
  border: none;
  padding: 6px 14px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-weight: 600;
  font-size: 0.85em;
}

.no-results {
  text-align: center;
  color: var(--color-text-muted);
  padding: 30px;
  font-style: italic;
  font-size: 0.9em;
  background: var(--color-surface-subtle);
  border-radius: var(--radius-md);
}

.mobile-only {
  display: none;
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
  .view-header {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }
  .view-mode-tabs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 3px;
    width: 100%;
  }
  .view-tab-btn {
    padding: 6px 8px;
    font-size: 0.78rem;
    text-align: center;
    white-space: nowrap;
    line-height: 1.2;
    min-height: 36px;
    min-width: 0;
  }
  .filters-toolbar {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    padding: 10px;
    align-items: end;
  }
  .filter-item {
    flex: none;
    min-width: 0;
    width: 100%;
  }
  .filter-input-sm {
    font-size: 0.82rem;
    min-height: 36px;
  }
  select.filter-input-sm {
    padding-right: 26px;
  }
  .filter-actions {
    grid-column: 1 / -1;
    width: 100%;
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 8px;
  }
  .view-split-pills {
    flex: 1 1 auto;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    min-height: 36px;
    align-items: stretch;
  }
  .split-pill-btn {
    min-height: 32px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    white-space: nowrap;
    padding: 4px 8px;
    font-size: 0.78rem;
  }
  .btn-clear-sm {
    flex: 0 0 auto;
    height: 36px;
    min-height: 36px;
    padding: 0 12px;
    font-size: 0.78rem;
  }
  .wg-header {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
    padding: 12px;
  }
  .wg-left {
    width: 100%;
    align-items: flex-start;
  }
  .wg-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    width: 100%;
  }
  .wg-actions.is-single {
    grid-template-columns: minmax(0, 1fr);
  }
  .btn-weekend-summary,
  .btn-weekend-refresh {
    width: 100%;
    min-width: 0;
    height: 36px;
    min-height: 36px;
    padding: 0 10px;
    font-size: 0.78rem;
    justify-content: center;
    box-sizing: border-box;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .wg-sessions-body .cal-session-item {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    padding: 10px 0;
  }
  .wg-sessions-body .wg-details-btn {
    width: 100%;
    min-height: 36px;
    flex-shrink: 0;
  }
  .mobile-cards-list {
    flex-direction: column;
    gap: 0;
  }
  .session-m-card {
    background: transparent;
    border: none;
    border-bottom: 1px solid var(--color-border-subtle);
    border-radius: 0;
    padding: 12px 4px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .session-m-card:last-child {
    border-bottom: none;
  }
  .session-m-card.cal-card-expanded {
    background: var(--color-surface-subtle);
    border-radius: var(--radius-md);
    padding: 12px;
    margin: 4px 0;
  }
  .smc-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .smc-date-wrap {
    display: flex;
    align-items: baseline;
    gap: 5px;
  }
  .smc-date {
    font-size: 0.8rem;
    color: var(--color-text);
  }
  .smc-badges {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
    font-size: 0.78rem;
  }
  .smc-location {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
    font-size: 0.86rem;
  }
  .smc-subtitle {
    margin-top: -2px;
    font-size: 0.74rem;
  }
  .smc-actions {
    display: flex;
    gap: 8px;
    align-items: center;
    margin-top: 2px;
  }
  .smc-expand-btn {
    flex: 1;
    justify-content: space-between;
    min-height: 38px;
    padding: 6px 12px;
  }
  .smc-fis-btn {
    min-height: 38px;
    padding: 6px 12px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .smc-full-btn {
    width: 100%;
    min-height: 38px;
    padding: 8px 12px;
  }
  .smc-sessions-panel {
    margin-top: 4px;
  }
  .smc-session-item {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }
  .smc-session-link {
    width: 100%;
    min-height: 36px;
  }
}

.view-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.view-mode-tabs {
  display: inline-grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 3px;
  padding: 3px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
}

.view-tab-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: none;
  background: transparent;
  color: var(--color-text-secondary);
  padding: 6px 14px;
  border-radius: var(--radius-sm);
  font-size: 0.84em;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  min-height: 34px;
  transition: background 0.15s, color 0.15s, box-shadow 0.15s;
}

.view-tab-btn.active {
  background: var(--color-primary);
  color: #ffffff;
  box-shadow: var(--shadow-sm);
}

.cal-aggregate-row {
  background: var(--color-primary-soft);
}

.cal-tourney-badge {
  display: inline-block;
  font-size: 0.72em;
  font-weight: 800;
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  padding: 2px 8px;
  border-radius: 999px;
}

.cal-status-pill {
  display: inline-flex;
  align-items: center;
  font-size: 0.74em;
  font-weight: 700;
  padding: 3px 9px;
  border-radius: 999px;
  white-space: nowrap;
}

.cal-status-pill.done {
  background: var(--color-success-soft);
  color: var(--color-success-text);
}

.cal-status-pill.progress {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.cal-status-pill.upcoming {
  background: var(--color-info-soft);
  color: var(--color-info-text);
}

.cal-status-pill.past,
.cal-status-pill.awaiting {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
}

.cal-status-pill.cancelled {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
}

.cal-session-cancelled {
  font-size: 0.72em;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  white-space: nowrap;
}

.cal-actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}

.cal-row-expandable {
  cursor: pointer;
}

.cal-row-expandable:hover {
  background: var(--color-surface-subtle);
}

.cal-row-expanded {
  background: var(--color-primary-soft);
}

.btn-cal-expand {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--color-info-border);
  background: var(--color-info-soft);
  color: var(--color-info-text);
  padding: 4px 10px;
  border-radius: var(--radius-sm);
  font-size: 0.78em;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}

.btn-cal-expand:hover,
.btn-cal-expand.active {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: #ffffff;
}

.cal-arrow {
  font-size: 0.72em;
  line-height: 1;
}

.cal-sessions-drawer-row > td {
  background: var(--color-surface-subtle);
  padding: 10px 14px 14px;
  border-bottom: 1px solid var(--color-border);
}

.cal-sessions-panel {
  background: var(--color-surface);
  border: none;
  border-radius: var(--radius-md);
  overflow: hidden;
  box-shadow: var(--shadow-card);
}

.cal-sessions-panel-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  background: var(--color-surface-subtle);
  border-bottom: 1px solid var(--color-border-subtle);
  font-size: 0.82em;
  color: var(--color-text-secondary);
}

.cal-sessions-list {
  display: flex;
  flex-direction: column;
}

.cal-session-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border-bottom: 1px solid var(--color-border-subtle);
}

.cal-session-item:last-child {
  border-bottom: none;
}

.cal-session-main {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.cal-session-date {
  font-size: 0.8em;
  font-weight: 700;
  color: var(--color-text-secondary);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.cal-session-type-pill {
  font-size: 0.72em;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  white-space: nowrap;
}

.cal-session-type-pill.competition {
  background: var(--color-success-soft);
  color: var(--color-success-text);
}

.cal-session-type-pill.qualification {
  background: var(--color-info-soft);
  color: var(--color-info-text);
}

.cal-session-type-pill.training {
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
}

.cal-session-type-pill.trial {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.cal-session-title {
  font-size: 0.85em;
  color: var(--color-text);
  font-weight: 600;
}

.cal-session-hill {
  font-size: 0.75em;
  color: var(--color-text-muted);
  font-weight: 700;
}

.cal-fis-link {
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text-secondary);
  text-decoration: none;
  padding: 4px 8px;
  border-radius: var(--radius-sm);
  font-size: 0.78em;
  font-weight: 600;
}

.cal-fis-link:hover {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.view-split-pills {
  display: inline-flex;
  background: var(--color-surface);
  border-radius: var(--radius-md);
  padding: 2px;
  gap: 2px;
}
.split-pill-btn {
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  padding: 5px 10px;
  border-radius: var(--radius-sm);
  font-size: 0.78em;
  font-weight: 700;
  cursor: pointer;
}
.split-pill-btn.active {
  background: var(--color-primary);
  color: #ffffff;
}
.weekend-groups-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.weekend-group-card {
  border: none;
  border-radius: var(--radius-lg);
  background: var(--color-surface-subtle);
  overflow: hidden;
}
.wg-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  background: transparent;
  cursor: pointer;
  flex-wrap: wrap;
  transition: background 0.15s ease;
}
.wg-header:hover {
  background: var(--color-border-subtle);
}
.wg-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.cal-chevron {
  color: var(--color-text-muted);
  transition: transform 0.15s ease;
  display: inline-block;
}
.cal-chevron.open {
  transform: rotate(90deg);
}
.wg-title-col {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.wg-title-line {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}
.wg-training-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.72em;
  font-weight: 700;
  background: var(--color-info-soft);
  color: var(--color-info-text);
  white-space: nowrap;
}
.wg-date-range {
  font-size: 0.78em;
  color: var(--color-text-muted);
  font-weight: 600;
}
.wg-sessions-body {
  padding: 4px 14px 10px;
  display: flex;
  flex-direction: column;
  gap: 0;
  border-top: 1px solid var(--color-border-subtle);
  background: var(--color-surface);
}
.wg-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.btn-weekend-summary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  background: var(--color-primary);
  color: #ffffff;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-sm);
  padding: 5px 11px;
  font-size: 0.78em;
  font-weight: 700;
  text-decoration: none;
  white-space: nowrap;
  min-height: 30px;
  transition: background 0.15s, border-color 0.15s;
}
.btn-weekend-summary:hover {
  background: var(--color-primary-hover);
  border-color: var(--color-primary-hover);
}
.btn-weekend-refresh {
  background: var(--color-primary-soft);
  color: var(--color-primary);
  border: 1px solid var(--color-info-border);
  border-radius: var(--radius-sm);
  padding: 5px 10px;
  font-size: 0.78em;
  font-weight: 700;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 30px;
}
.btn-weekend-refresh:hover:not(:disabled) {
  filter: brightness(0.95);
}
.btn-weekend-refresh:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.sess-status-pill {
  font-size: 0.72em;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
.sess-status-pill.done,
.sess-status-pill.official {
  background: var(--color-success-soft);
  color: var(--color-success-text);
}
.sess-status-pill.provisional {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}
.sess-status-pill.awaiting,
.sess-status-pill.pending {
  background: var(--color-info-soft);
  color: var(--color-info-text);
}
.sess-status-pill.cancelled {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
}
.sess-checked-meta {
  font-size: 0.72em;
  color: var(--color-text-muted);
  white-space: nowrap;
}
.smc-status-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
}
.weekend-fb-ok {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border-radius: var(--radius-sm);
  padding: 8px 12px;
  font-size: 0.85em;
  font-weight: 700;
  margin-bottom: 12px;
}
.weekend-fb-err {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border-radius: var(--radius-sm);
  padding: 8px 12px;
  font-size: 0.85em;
  font-weight: 700;
  margin-bottom: 12px;
}

:global([data-theme="dark"]) .view-tab-btn.active,
:global([data-theme="dark"]) .split-pill-btn.active,
:global([data-theme="dark"]) .btn-weekend-summary,
:global([data-theme="dark"]) .btn-details-sm,
:global([data-theme="dark"]) .btn-cal-expand.active {
  color: var(--color-bg);
}

/* TCS KO Pairings Button & Modal */
.btn-cal-ko {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-warning);
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  font-size: 0.78rem;
  font-weight: 800;
  cursor: pointer;
  white-space: nowrap;
  transition: transform 0.12s ease, opacity 0.15s ease;
}

.btn-cal-ko:hover {
  transform: translateY(-1px);
  opacity: 0.92;
}

.ko-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1100;
  background: rgba(8, 13, 24, 0.72);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.ko-modal {
  width: min(920px, 100%);
  max-height: 90vh;
  background: var(--color-surface);
  color: var(--color-text);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  box-shadow: 0 22px 54px rgba(0, 0, 0, 0.45);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.ko-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 18px;
  border-bottom: 1px solid var(--color-border-subtle);
  background: var(--color-surface-subtle);
}

.ko-modal-title-wrap {
  display: flex;
  align-items: center;
  gap: 10px;
}

.ko-modal-title-wrap h3 {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 800;
}

.ko-modal-sub {
  margin: 2px 0 0;
  font-size: 0.8rem;
  color: var(--color-text-muted);
}

.ko-modal-close {
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text);
  width: 32px;
  height: 32px;
  border-radius: var(--radius-sm);
  font-size: 0.95rem;
  font-weight: 700;
  cursor: pointer;
}

.ko-rules-banner {
  padding: 10px 18px;
  font-size: 0.8rem;
  line-height: 1.45;
  background: var(--color-info-soft);
  color: var(--color-info-text);
  border-bottom: 1px solid var(--color-border-subtle);
}

.ko-modal-state {
  padding: 36px 20px;
  text-align: center;
  color: var(--color-text-muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.ko-modal-err {
  color: var(--color-danger-text);
}

.ko-pending-icon {
  font-size: 1.7rem;
}

.ko-modal-body {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  flex: 1;
}

.ko-controls-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 18px;
  border-bottom: 1px solid var(--color-border-subtle);
  background: var(--color-surface);
}

.ko-sort-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ko-sort-btn {
  padding: 5px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.76rem;
  font-weight: 700;
  cursor: pointer;
}

.ko-sort-btn.active {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: #fff;
}

:global([data-theme="dark"]) .ko-sort-btn.active {
  color: var(--color-bg);
}

.ko-filter-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.ko-close-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--color-text-secondary);
  cursor: pointer;
}

.ko-search-input {
  padding: 5px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text);
  font-size: 0.8rem;
  min-width: 185px;
}

.ko-pairs-list {
  overflow-y: auto;
  padding: 12px 18px 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ko-pair-card {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
  padding: 10px 12px;
}

.ko-pair-card.is-close {
  border-color: var(--color-warning);
}

.ko-pair-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.ko-pair-tags,
.ko-pair-hints {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.ko-pair-num {
  font-size: 0.76rem;
  font-weight: 800;
  padding: 2px 8px;
  border-radius: 6px;
  background: var(--color-primary-soft);
  color: var(--color-primary);
}

.ko-seed-num {
  font-size: 0.74rem;
  font-weight: 700;
  color: var(--color-text-muted);
}

.ko-hint-badge {
  font-size: 0.72rem;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 999px;
}

.ko-hint-badge.close {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.ko-hint-badge.ll {
  background: var(--color-success-soft);
  color: var(--color-success-text);
}

.ko-gap-chip {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--color-text-muted);
}

.ko-duel-grid {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  gap: 10px;
  align-items: stretch;
}

.ko-vs-divider {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.72rem;
  font-weight: 900;
  letter-spacing: 0.06em;
  color: var(--color-text-muted);
}

.ko-jumper-box {
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ko-jumper-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.ko-qua-rank {
  font-size: 0.75rem;
  font-weight: 800;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--color-border);
  color: var(--color-text);
}

.ko-qua-rank.fav {
  background: var(--color-info-soft);
  color: var(--color-info-text);
}

.ko-jumper-name {
  font-size: 0.86rem;
  font-weight: 700;
  color: var(--color-text);
  text-decoration: none;
}

.ko-jumper-name:hover {
  color: var(--color-primary);
  text-decoration: underline;
}

.ko-order-tag {
  margin-left: auto;
  font-size: 0.68rem;
  font-weight: 700;
  color: var(--color-text-muted);
}

.ko-jumper-stats {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}

.ko-stat-pill {
  font-size: 0.72rem;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
}

.ko-stat-pill.pts {
  color: var(--color-text);
}

.ko-stat-pill.price {
  background: var(--color-primary-soft);
  color: var(--color-primary);
}

.ko-form-mini {
  margin-left: auto;
  display: inline-flex;
  gap: 3px;
}

.ko-form-dot {
  font-size: 0.68rem;
  font-weight: 700;
  min-width: 18px;
  text-align: center;
  padding: 1px 3px;
  border-radius: 4px;
  background: var(--color-border-subtle);
  color: var(--color-text-muted);
}

@media (max-width: 720px) {
  .ko-duel-grid {
    grid-template-columns: 1fr;
    gap: 6px;
  }
  .ko-vs-divider {
    padding: 0;
    justify-content: flex-start;
  }
  .ko-search-input {
    width: 100%;
  }
}
</style>
