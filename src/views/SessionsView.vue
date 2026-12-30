<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import SkiLoader from '@/components/SkiLoader.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import AppIcon from '@/components/AppIcon.vue'
import TcsKoModal, { type TcsKoTarget } from '@/components/TcsKoModal.vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { api } from '@/api/client'
import { useAuth } from '@/stores/auth'
import { useI18n } from '@/i18n'
import {
  resolveResultsStatus,
  getLastCheckedRaw,
  formatSessionTimestamp,
  type NormalizedResultsStatus,
} from '@/utils/sessionStatus'

const auth = useAuth()
const route = useRoute()
const router = useRouter()
const { t, bcp47Locale, formatCategory, formatSessionsCount, formatCompetitionTitle } = useI18n()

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
  type?: string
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
  has_ko?: boolean
}

interface Country {
  code: string
  name: string
}

const sessions = ref<SessionLight[]>([])
const countries = ref<Record<string, string>>({})
const loading = ref(true)
const loadingMore = ref(false)
const errorMessage = ref<string | null>(null)

// Filtry
const filtersExpanded = ref(false)
const filters = ref({
  date_from: '',
  date_to: '',
  session_type: '',
  category: '',
  limit: 30,
  skip: 0,
})
const hasMoreSessions = ref(false)

const activeFiltersCount = computed(() => {
  let count = 0
  if (filters.value.date_from) count++
  if (filters.value.date_to) count++
  if (filters.value.session_type) count++
  if (filters.value.category) count++
  return count
})

const hasActiveFilters = computed(() => activeFiltersCount.value > 0)

const isEmptyTournamentAggregate = (s: SessionLight): boolean => {
  if (s.has_results) return false
  const placeLow = String(s.event_place || '').trim().toLowerCase()
  const countryUp = String(s.event_country || '').trim().toUpperCase()
  if (
    placeLow.includes('four hills') ||
    placeLow.includes('czterech skoczni') ||
    placeLow.includes('vierschanzentournee')
  ) {
    return true
  }
  return countryUp === 'FIS' && !placeLow
}

const getWarsawOffsetIso = (deltaDays: number): string => {
  try {
    const now = new Date()
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Warsaw',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now)
    const y = Number(parts.find((p) => p.type === 'year')?.value)
    const m = Number(parts.find((p) => p.type === 'month')?.value)
    const d = Number(parts.find((p) => p.type === 'day')?.value)
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays))
    return dt.toISOString().slice(0, 10)
  } catch {
    const dt = new Date(Date.now() + deltaDays * 86400000)
    return dt.toISOString().slice(0, 10)
  }
}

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
    const payload = hasActiveFilters.value
      ? { ...filters.value }
      : { ...filters.value, date_to: getWarsawOffsetIso(7) }
    const rawData: SessionLight[] = await api.post('/stats/sessions', payload)
    hasMoreSessions.value = Array.isArray(rawData) && rawData.length >= filters.value.limit
    const data = Array.isArray(rawData)
      ? rawData.filter((s) => !isEmptyTournamentAggregate(s))
      : []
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
  filters.value = { date_from: '', date_to: '', session_type: '', category: '', limit: 30, skip: 0 }
  fetchSessions(false)
}

const sessionListMode = ref<'grouped' | 'flat'>('grouped')
const expandedWeekendKeys = ref<Record<string, boolean>>({})
const refreshingWeekendKey = ref<string | null>(null)
const weekendFeedback = ref<{ type: 'ok' | 'err'; text: string } | null>(null)
const koModalOpen = ref(false)
const koModalTarget = ref<TcsKoTarget | null>(null)

const TCS_VENUES = new Set([
  'oberstdorf',
  'garmisch-partenkirchen',
  'garmisch partenkirchen',
  'innsbruck',
  'bischofshofen',
])

const isKoSession = (s: SessionLight): boolean => {
  if (typeof s.has_ko === 'boolean') return s.has_ko
  if (String(s.session_type || '').trim().toUpperCase() !== 'COMPETITION') return false
  if (String(s.category_code || '').trim().toUpperCase() !== 'WC') return false
  const compType = String(s.type || '').trim().toUpperCase()
  const titleLow = String(s.title || '').trim().toLowerCase()
  if (['TEAM', 'MIXED', 'MIXED_TEAM', 'SUPER_TEAM'].includes(compType)) return false
  if (/team|mixed|duet|drużyn/.test(titleLow)) return false
  const placeNorm = String(s.event_place || '').trim().toLowerCase()
  if (!TCS_VENUES.has(placeNorm)) return false
  const dateIso = String(s.date || '').trim().slice(0, 10)
  if (dateIso.length !== 10) return false
  let seasonYr = Number(s.season)
  if (!Number.isFinite(seasonYr) || seasonYr <= 0) {
    const parts = dateIso.split('-')
    const y = Number(parts[0])
    const m = Number(parts[1])
    if (!Number.isFinite(y) || !Number.isFinite(m) || y <= 0 || m <= 0) return false
    seasonYr = m >= 7 ? y + 1 : y
  }
  return dateIso >= `${seasonYr - 1}-12-27` && dateIso <= `${seasonYr}-01-08`
}

const openTcsKoModal = (s: SessionLight) => {
  koModalTarget.value = {
    place: s.event_place,
    country: s.event_country,
    date: s.date,
    season: s.season,
    event_id: s.event_id,
  }
  koModalOpen.value = true
}

const closeTcsKoModal = () => {
  koModalOpen.value = false
}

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

const groupedSessionWeekends = computed<WeekendBucket[]>(() => {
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

  const todayIso = getWarsawOffsetIso(0)
  const todayMinus2Iso = getWarsawOffsetIso(-2)
  const todayPlus7Iso = getWarsawOffsetIso(7)

  const isImminentBucket = (b: WeekendBucket): boolean => {
    const minD = b.minDate || ''
    const maxD = b.maxDate || minD
    if (!minD || !maxD) return false
    if (minD > todayPlus7Iso || maxD < todayMinus2Iso) return false
    // Jeśli weekend zakończył się przed dzisiejszym dniem i ma już wyniki konkursu, trafia do Rozegranych
    if (maxD < todayIso && hasGroupCompetitionResults(b)) return false
    return true
  }

  const currentGroups: WeekendBucket[] = []
  const playedGroups: WeekendBucket[] = []

  for (const b of buckets) {
    if (!hasActiveFilters.value && isImminentBucket(b)) {
      currentGroups.push(b)
    } else {
      playedGroups.push(b)
    }
  }

  // Bieżący / najbliższy weekend: trwający dzisiaj lub najbliższy chronologicznie
  currentGroups.sort((a, b) => {
    const aActive = a.minDate <= todayIso && a.maxDate >= todayIso ? 0 : 1
    const bActive = b.minDate <= todayIso && b.maxDate >= todayIso ? 0 : 1
    if (aActive !== bActive) return aActive - bActive
    return (a.minDate || '').localeCompare(b.minDate || '')
  })

  // Rozegrane: od najnowszych
  playedGroups.sort((a, b) => {
    const maxCmp = (b.maxDate || '').localeCompare(a.maxDate || '')
    if (maxCmp !== 0) return maxCmp
    return (b.minDate || '').localeCompare(a.minDate || '')
  })

  return [...currentGroups, ...playedGroups]
})

const sessionSections = computed(() => {
  if (hasActiveFilters.value) {
    return [
      {
        id: 'filtered',
        title: '',
        groups: groupedSessionWeekends.value,
        defaultExpandFirst: true,
      },
    ]
  }
  const todayIso = getWarsawOffsetIso(0)
  const todayMinus2Iso = getWarsawOffsetIso(-2)
  const todayPlus7Iso = getWarsawOffsetIso(7)

  const currentGroups: WeekendBucket[] = []
  const playedGroups: WeekendBucket[] = []

  for (const grp of groupedSessionWeekends.value) {
    const minD = grp.minDate || ''
    const maxD = grp.maxDate || minD
    const inWindow = Boolean(minD && maxD && minD <= todayPlus7Iso && maxD >= todayMinus2Iso)
    const finishedInPast = Boolean(maxD && maxD < todayIso && hasGroupCompetitionResults(grp))
    if (inWindow && !finishedInPast) {
      currentGroups.push(grp)
    } else {
      playedGroups.push(grp)
    }
  }

  const out: Array<{
    id: 'current' | 'played'
    title: string
    groups: WeekendBucket[]
    defaultExpandFirst: boolean
  }> = []

  if (currentGroups.length > 0) {
    out.push({
      id: 'current',
      title: t('sessions.sectionCurrentUpcoming'),
      groups: currentGroups,
      defaultExpandFirst: true,
    })
  }
  if (playedGroups.length > 0) {
    out.push({
      id: 'played',
      title: t('sessions.sectionPlayed'),
      groups: playedGroups,
      defaultExpandFirst: false,
    })
  }
  return out
})

const isWeekendExpanded = (key: string, idx: number, defaultExpandFirst = false): boolean => {
  if (key in expandedWeekendKeys.value) return Boolean(expandedWeekendKeys.value[key])
  return defaultExpandFirst && idx === 0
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

const toggleWeekendGroup = (key: string, idx: number, defaultExpandFirst = false) => {
  const curr = isWeekendExpanded(key, idx, defaultExpandFirst)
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

onMounted(() => {
  if (route.query.tab === 'calendar') {
    router.replace('/calendar')
    return
  }
  fetchCountries()
  fetchSessions()
})
</script>

<template>
  <div class="page">
    <div class="view-header">
      <div class="title-cluster">
        <h2>{{ t('nav.sessions') }}</h2>
        <span class="sub-counter" v-if="sessions.length > 0">
          {{ t('sessions.shownCount', { count: sessions.length }) }}
        </span>
      </div>
      <RouterLink to="/calendar" class="header-calendar-link">
        <AppIcon name="calendar" :size="14" />
        <span>{{ t('nav.calendar') }}</span>
        <span aria-hidden="true">→</span>
      </RouterLink>
    </div>

    <!-- KOMPAKTOWY PASEK STEROWANIA + ZWIJANE FILTRY -->
    <div class="sessions-controls-bar">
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

      <div class="controls-right-actions">
        <button
          v-if="hasActiveFilters"
          type="button"
          class="btn-clear-sm"
          :title="t('sessions.resetFiltersTitle')"
          @click="clearFilters"
        >
          <AppIcon name="x" :size="13" />
          <span>{{ t('common.clear') }}</span>
        </button>
        <button
          type="button"
          class="btn-filters-toggle"
          :class="{ active: filtersExpanded || hasActiveFilters }"
          :aria-expanded="filtersExpanded"
          @click="filtersExpanded = !filtersExpanded"
        >
          <AppIcon name="sliders" :size="14" />
          <span>{{ t('sessions.filtersBtn') }}</span>
          <span v-if="activeFiltersCount > 0" class="filters-count-badge">
            {{ activeFiltersCount }}
          </span>
        </button>
      </div>
    </div>

    <div v-if="filtersExpanded" class="filters-toolbar">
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
          <option value="COMPETITION">{{ formatSessionType('COMPETITION') }}</option>
          <option value="QUA">{{ formatSessionType('QUA') }}</option>
          <option value="TRAINING">{{ formatSessionType('TRAINING') }}</option>
          <option value="TRIAL">{{ formatSessionType('TRIAL') }}</option>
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
    </div>

    <p v-if="weekendFeedback" :class="weekendFeedback.type === 'ok' ? 'weekend-fb-ok' : 'weekend-fb-err'">
      {{ weekendFeedback.text }}
    </p>

    <SkiLoader v-if="loading">{{ t('sessions.loadingSessions') }}</SkiLoader>

    <div v-else>
      <div v-if="errorMessage" class="error-container">
        <p class="error-text">{{ errorMessage }}</p>
        <button @click="fetchSessions(false)" class="btn-retry">{{ t('common.retry') }}</button>
      </div>

      <div v-else-if="sessions.length > 0">
        <!-- WIDOK GRUPOWANY WEEKENDAMI (Flashscore / skijumping) -->
        <div v-if="sessionListMode === 'grouped'" class="weekend-sections-wrap">
          <div
            v-for="sec in sessionSections"
            :key="sec.id"
            class="weekend-section-block"
          >
            <div v-if="sec.title" class="weekend-section-head">
              <span class="ws-eyebrow" :class="{ 'is-current': sec.id === 'current' }">
                {{ sec.title }}
              </span>
              <span class="ws-count tabular-nums">{{ sec.groups.length }}</span>
            </div>

            <div class="weekend-groups-list">
              <div
                v-for="(grp, gIdx) in sec.groups"
                :key="grp.key"
                class="weekend-group-card"
                :class="{ 'is-current-card': sec.id === 'current' && gIdx === 0 }"
              >
                <div class="wg-header" @click="toggleWeekendGroup(grp.key, gIdx, sec.defaultExpandFirst)">
                  <div class="wg-left">
                    <span
                      class="cal-chevron"
                      :class="{ open: isWeekendExpanded(grp.key, gIdx, sec.defaultExpandFirst) }"
                    >▸</span>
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
                          class="wg-training-note"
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
                    <button
                      v-if="canRefreshWeekend(grp)"
                      type="button"
                      class="btn-weekend-refresh"
                      :disabled="refreshingWeekendKey === grp.key"
                      :title="t('sessions.refreshWeekend')"
                      @click="refreshWeekendGroup(grp)"
                    >
                      <AppIcon :name="refreshingWeekendKey === grp.key ? 'clock' : 'refresh'" :size="13" />
                      <span>{{ refreshingWeekendKey === grp.key ? t('sessions.refreshingWeekend') : t('sessions.refreshWeekend') }}</span>
                    </button>
                    <RouterLink
                      :to="getWeekendSummaryLink(grp)"
                      class="btn-weekend-summary"
                    >
                      <AppIcon name="table" :size="13" />
                      <span>{{ t('sessions.weekendTableBtn') }}</span>
                    </RouterLink>
                  </div>
                </div>

                <div v-if="isWeekendExpanded(grp.key, gIdx, sec.defaultExpandFirst)" class="wg-sessions-body">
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
                        class="cal-session-title session-type-text"
                        :class="(s.session_type || '').toLowerCase()"
                      >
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
                      <span
                        class="sess-status-text"
                        :class="resultsStatusClass(resolveResultsStatus(s))"
                        :title="resultsStatusTooltip(s) || undefined"
                      >
                        {{ resultsStatusLabel(resolveResultsStatus(s)) }}
                      </span>
                      <button
                        v-if="isKoSession(s)"
                        type="button"
                        class="sess-ko-btn"
                        :title="t('sessions.koBtnTitle')"
                        @click.stop="openTcsKoModal(s)"
                      >
                        <AppIcon name="swords" :size="13" />
                        <span>{{ t('sessions.koBtnLabel') }}</span>
                      </button>
                    </div>
                    <RouterLink :to="`/sessions/${s._id}`" class="row-action-link wg-details-btn">
                      <span>{{ stripArrow(t('common.details')) }}</span>
                      <AppIcon name="chevron-right" :size="14" />
                    </RouterLink>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <template v-else>
          <div class="table-responsive sj-table-wrap desktop-only">
            <table class="sessions-table sj-table">
              <thead>
                <tr>
                  <th style="width: 140px">{{ t('common.term') }}</th>
                  <th style="width: 72px; text-align: center">{{ t('sessions.thRank') }}</th>
                  <th>{{ t('sessions.thPlaceEvent') }}</th>
                  <th style="width: 210px">{{ t('sessions.thType') }}</th>
                  <th style="width: 105px; text-align: right">{{ t('common.action') }}</th>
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
                      <RouterLink :to="`/sessions/${s._id}`" class="place-link">
                        {{ s.event_place || t('common.noPlace') }}
                      </RouterLink>
                    </div>
                    <small class="session-sub-title">
                      {{
                        formatCompetitionTitle({
                          sessionType: s.session_type,
                          title: s.title,
                          type: s.type,
                          hillSize: s.hillSize,
                          hillType: s.hillType,
                        })
                      }}
                    </small>
                  </td>
                  <td>
                    <div class="type-status-inline">
                      <span
                        class="session-type-text"
                        :class="(s.session_type || '').toLowerCase()"
                      >
                        {{ formatSessionType(s.session_type) }}
                      </span>
                      <span
                        class="sess-status-text"
                        :class="resultsStatusClass(resolveResultsStatus(s))"
                        :title="resultsStatusTooltip(s) || undefined"
                      >
                        {{ resultsStatusLabel(resolveResultsStatus(s)) }}
                      </span>
                      <button
                        v-if="isKoSession(s)"
                        type="button"
                        class="sess-ko-btn"
                        :title="t('sessions.koBtnTitle')"
                        @click.stop="openTcsKoModal(s)"
                      >
                        <AppIcon name="swords" :size="13" />
                        <span>{{ t('sessions.koBtnLabel') }}</span>
                      </button>
                    </div>
                  </td>
                  <td style="text-align: right">
                    <RouterLink :to="`/sessions/${s._id}`" class="row-action-link">
                      <span>{{ stripArrow(t('common.details')) }}</span>
                      <AppIcon name="chevron-right" :size="14" />
                    </RouterLink>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- KARTY MOBILNE SESJI -->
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
                    class="session-type-text"
                    :class="(s.session_type || '').toLowerCase()"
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
              <small class="session-sub-title smc-subtitle">
                {{
                  formatCompetitionTitle({
                    sessionType: s.session_type,
                    title: s.title,
                    type: s.type,
                    hillSize: s.hillSize,
                    hillType: s.hillType,
                  })
                }}
              </small>
              <div class="smc-bottom-row">
                <div class="smc-status-group">
                  <span
                    class="sess-status-text"
                    :class="resultsStatusClass(resolveResultsStatus(s))"
                    :title="resultsStatusTooltip(s) || undefined"
                  >
                    {{ resultsStatusLabel(resolveResultsStatus(s)) }}
                  </span>
                  <button
                    v-if="isKoSession(s)"
                    type="button"
                    class="sess-ko-btn"
                    :title="t('sessions.koBtnTitle')"
                    @click.stop="openTcsKoModal(s)"
                  >
                    <AppIcon name="swords" :size="13" />
                    <span>{{ t('sessions.koBtnLabel') }}</span>
                  </button>
                </div>
                <RouterLink :to="`/sessions/${s._id}`" class="row-action-link">
                  <span>{{ stripArrow(t('common.results')) }}</span>
                  <AppIcon name="chevron-right" :size="14" />
                </RouterLink>
              </div>
            </div>
          </div>
        </template>
      </div>

      <div v-if="!errorMessage && hasMoreSessions" class="load-more-container">
        <button @click="loadMore" :disabled="loadingMore" class="btn-load-more">
          {{ loadingMore ? t('common.loading') : t('sessions.loadOlder') }}
        </button>
      </div>

      <div v-if="!errorMessage && sessions.length === 0" class="no-results">
        {{ t('sessions.empty') }}
      </div>
    </div>

    <TcsKoModal
      :open="koModalOpen"
      :target="koModalTarget"
      :countries="countries"
      @close="closeTcsKoModal"
    />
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
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 14px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--color-border-subtle);
}

.title-cluster {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.title-cluster h2 {
  margin: 0;
  color: var(--color-text);
  font-size: 1.45em;
  font-weight: 800;
}

.sub-counter {
  color: var(--color-text-muted);
  font-size: 0.8em;
  font-weight: 600;
}

.header-calendar-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--color-text-secondary);
  text-decoration: none;
  font-size: 0.84em;
  font-weight: 600;
  padding: 5px 8px;
  border-radius: var(--radius-sm);
  transition: color 0.15s, background-color 0.15s;
}

.header-calendar-link:hover {
  color: var(--color-primary);
  background: var(--color-primary-soft);
}

/* Pasek sterowania i zwijane filtry */
.sessions-controls-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}

.controls-right-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.btn-filters-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.82em;
  font-weight: 700;
  cursor: pointer;
  min-height: 33px;
  transition: all 0.15s ease;
}

.btn-filters-toggle:hover {
  border-color: var(--color-border-strong);
  color: var(--color-text);
  background: var(--color-surface);
}

.btn-filters-toggle.active {
  border-color: var(--color-primary);
  color: var(--color-primary);
  background: var(--color-primary-soft);
}

.filters-count-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--color-primary);
  color: #ffffff;
  font-size: 0.78em;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

:global([data-theme="dark"]) .filters-count-badge {
  color: var(--color-bg);
}

.filters-toolbar {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  background: var(--color-surface-subtle);
  padding: 12px 14px;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  margin-bottom: 14px;
  align-items: flex-end;
}

.filter-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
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
  background: transparent;
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: 0.82em;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  white-space: nowrap;
  transition: all 0.15s;
  height: 33px;
}

.btn-clear-sm:hover {
  border-color: var(--color-border-strong);
  color: var(--color-text);
  background: var(--color-surface);
}

/* Tabela płaska sesji */
.sessions-table {
  table-layout: auto;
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
  color: var(--color-primary);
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

.place-link {
  color: var(--color-text);
  font-size: 0.95em;
  font-weight: 600;
  text-decoration: none;
}

.place-link:hover {
  color: var(--color-primary);
  text-decoration: underline;
}

.session-sub-title {
  color: var(--color-text-muted);
  font-size: 0.8em;
  display: block;
  margin-top: 2px;
}

.type-status-inline {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.session-type-text {
  font-size: 0.78em;
  font-weight: 700;
  color: var(--color-text-secondary);
  white-space: nowrap;
}

.session-type-text.competition {
  color: var(--color-success-text);
}

.session-type-text.qua,
.session-type-text.qualification {
  color: var(--color-info-text);
}

.session-type-text.trial {
  color: var(--color-warning-text);
}

.session-type-text.training {
  color: var(--color-text-muted);
}

.sess-status-text {
  display: inline-flex;
  align-items: center;
  font-size: 0.74em;
  font-weight: 600;
  white-space: nowrap;
  color: var(--color-text-muted);
}

.sess-status-text::before {
  content: '';
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  margin-right: 5px;
  background: currentColor;
  opacity: 0.8;
}

.sess-status-text.official {
  color: var(--color-success-text);
}

.sess-status-text.provisional {
  color: var(--color-warning-text);
}

.sess-status-text.pending {
  color: var(--color-info-text);
}

.sess-status-text.cancelled {
  color: var(--color-danger-text);
}

.sess-ko-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 1px solid var(--color-warning-border);
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  font-size: 0.74em;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  white-space: nowrap;
  line-height: 1.3;
  transition: filter 0.15s, background-color 0.15s;
}

.sess-ko-btn:hover {
  filter: brightness(1.06);
}

.smc-status-group {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.row-action-link {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: var(--color-primary);
  text-decoration: none;
  font-size: 0.82em;
  font-weight: 700;
  white-space: nowrap;
  padding: 3px 6px;
  border-radius: var(--radius-sm);
  transition: background-color 0.15s;
}

.row-action-link:hover {
  background: var(--color-primary-soft);
}

/* Przełącznik weekendy / lista */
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

/* Grupy weekendowe (Flashscore / skijumping) */
.weekend-sections-wrap {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.weekend-section-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.weekend-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 2px;
}

.ws-eyebrow {
  font-size: 0.72rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}

.ws-eyebrow.is-current {
  color: var(--color-primary);
}

.ws-count {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--color-text-muted);
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--color-surface-subtle);
}

.weekend-groups-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.weekend-group-card {
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-lg);
  background: var(--color-surface-subtle);
  overflow: hidden;
}

.weekend-group-card.is-current-card {
  border-color: var(--color-info-border);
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

.wg-training-note {
  font-size: 0.74em;
  font-weight: 600;
  color: var(--color-info-text);
  white-space: nowrap;
}

.wg-date-range {
  font-size: 0.78em;
  color: var(--color-text-muted);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.wg-sessions-body {
  padding: 2px 14px 6px;
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--color-border-subtle);
  background: var(--color-surface);
}

.cal-session-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 8px 4px;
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

.cal-session-title {
  font-size: 0.85em;
  font-weight: 700;
}

.wg-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: nowrap;
  flex-shrink: 0;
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
  padding: 5px 10px;
  font-size: 0.76em;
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
  background: var(--color-surface);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 5px 9px;
  font-size: 0.76em;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 30px;
  transition: color 0.15s, background-color 0.15s, border-color 0.15s;
}

.btn-weekend-refresh:hover:not(:disabled) {
  color: var(--color-primary);
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
}

.btn-weekend-refresh:disabled {
  opacity: 0.55;
  cursor: not-allowed;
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

:global([data-theme="dark"]) .split-pill-btn.active,
:global([data-theme="dark"]) .btn-weekend-summary {
  color: var(--color-bg);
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
  .sessions-controls-bar {
    gap: 8px;
    margin-bottom: 10px;
  }
  .view-split-pills {
    flex: 1 1 auto;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    min-height: 34px;
  }
  .split-pill-btn {
    min-height: 30px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    white-space: nowrap;
    padding: 4px 8px;
    font-size: 0.78rem;
  }
  .btn-filters-toggle,
  .btn-clear-sm {
    height: 34px;
    padding: 0 10px;
    font-size: 0.78rem;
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
  .wg-header {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    padding: 11px 12px;
  }
  .wg-actions {
    flex-direction: row;
    flex-wrap: nowrap;
    justify-content: flex-end;
    align-items: center;
    gap: 6px;
    width: 100%;
  }
  .wg-actions .btn-weekend-refresh,
  .wg-actions .btn-weekend-summary {
    white-space: nowrap;
    flex: 0 0 auto;
    padding: 5px 10px;
    font-size: 0.76rem;
    min-height: 30px;
  }
  .wg-actions.is-single {
    justify-content: stretch;
  }
  .wg-actions.is-single .btn-weekend-summary {
    width: 100%;
  }
  .wg-sessions-body .cal-session-item {
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
    padding: 9px 0;
  }
  .wg-sessions-body .wg-details-btn {
    align-self: flex-end;
  }
  .mobile-cards-list {
    flex-direction: column;
    gap: 0;
  }
  .session-m-card {
    border-bottom: 1px solid var(--color-border-subtle);
    padding: 11px 4px;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .session-m-card:last-child {
    border-bottom: none;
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
    font-size: 0.82rem;
    color: var(--color-text);
    font-variant-numeric: tabular-nums;
  }
  .smc-badges {
    display: inline-flex;
    align-items: center;
    gap: 7px;
  }
  .smc-location {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 0.88rem;
  }
  .smc-subtitle {
    margin-top: -1px;
    font-size: 0.74rem;
  }
  .smc-bottom-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    margin-top: 2px;
  }
}
</style>
