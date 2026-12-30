<script setup lang="ts">
import { ref, shallowRef, computed, onMounted, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import SkiLoader from '@/components/SkiLoader.vue'
import ResultsTable from '@/components/stats/ResultsTable.vue'
import SearchForm from '@/components/stats/SearchForm.vue'
import AnalyticsPanel from '@/components/stats/AnalyticsPanel.vue'
import { api } from '@/api/client'
import { useAuth } from '@/stores/auth'
import { useNotice } from '@/stores/notice'
import { useI18n } from '@/i18n'

const auth = useAuth()
const notice = useNotice()
const { t, formatLocaleDate, formatHillType, formatCategory, formatSessionType } = useI18n()
const route = useRoute()
const router = useRouter()

// --- STAN BAZOWY Z API ---
const availableNames = ref<string[]>([])
const athletesWithPrices = ref<{
  name: string
  fis_code: number
  price: number
  price_delta?: number | null
  price_updated_at?: string | null
  recent_ranks?: (number | string)[]
  recent_form?: { rank: number | string; date?: string; place?: string }[]
}[]>([])
const dictionaries = ref({ places: [], hills: {}, categories: {}, sessions: {} })

// --- STAN FORMULARZA I FILTRÓW ---
const searchForm = ref({
  place: '',
  hill_type: '',
  category: [] as string[],
  session_type: '',
  date_from: '',
  date_to: '',
  limit: 10,
})
const selectedNames = ref<string[]>([])
const priceMode = ref(false)
const priceMin = ref(0.1)
const priceMax = ref(3.0)

const highlightTopN = ref(50)
const hideEmptyAthletes = ref(false)
const onlyCommon = ref(false)

// --- STAN WYNIKÓW BAZY ---
const results = shallowRef<any[]>([])
const searchedNames = ref<string[]>([])
const excludedNames = ref<string[]>([])
const loading = ref(false)
const isFiltersCollapsed = ref(false)
const isCompactViewport = () =>
  typeof window !== 'undefined' &&
  (window.innerWidth <= 768 || (window.innerWidth <= 960 && window.innerHeight <= 520))

const activeResultTab = ref<'ranking' | 'chart' | 'details'>('details')
const isLoadingPrices = ref(false)

const fetchAthletesWithPrices = async () => {
  if (!auth.hasEsm.value || isLoadingPrices.value || athletesWithPrices.value.length > 0) return
  isLoadingPrices.value = true
  try {
    const prices = await api.get('/stats/athletes/with-prices', { cacheTtlMs: 60000 }).catch(() => null)
    if (prices) athletesWithPrices.value = prices
  } finally {
    isLoadingPrices.value = false
  }
}

const latestPriceUpdatedAt = computed(() => {
  let maxMs = 0
  let maxIso = ''
  for (const ath of athletesWithPrices.value) {
    if (!ath.price_updated_at) continue
    const ms = Date.parse(ath.price_updated_at)
    if (!Number.isNaN(ms) && ms > maxMs) {
      maxMs = ms
      maxIso = ath.price_updated_at
    }
  }
  if (!maxIso) return ''
  return formatLocaleDate(maxIso, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
})

const hasPricedResults = computed(
  () =>
    auth.hasEsm.value &&
    results.value.some((d: any) => {
      if (excludedNames.value.includes(d.name)) return false
      const hasJumps = Array.isArray(d.jumps) && d.jumps.length > 0
      const ath = athletesWithPrices.value.find((a) => a.name === d.name)
      return hasJumps && ath != null && ath.price != null
    }),
)

const selectDefaultResultTab = () => {
  if (priceMode.value && auth.hasEsm.value) {
    activeResultTab.value = 'ranking'
  } else {
    activeResultTab.value = 'details'
  }
}

watch(
  () => auth.hasEsm.value,
  (hasEsm) => {
    if (hasEsm) {
      fetchAthletesWithPrices()
    } else {
      athletesWithPrices.value = []
      if (priceMode.value) priceMode.value = false
      if (activeResultTab.value === 'chart') activeResultTab.value = 'details'
    }
  },
)

watch(hasPricedResults, (hasPriced) => {
  if (!hasPriced && activeResultTab.value === 'chart') {
    activeResultTab.value = priceMode.value && auth.hasEsm.value ? 'ranking' : 'details'
  }
})

// --- LOGIKA URL ---
const isSyncingFromUrl = ref(false)

const syncStateFromUrl = async () => {
  isSyncingFromUrl.value = true
  try {
    const q = route.query
    if (q.names) {
      selectedNames.value = Array.isArray(q.names) ? (q.names as string[]) : [q.names as string]
    } else if (q.name) {
      selectedNames.value = [q.name as string]
    } else if (q.fis_code) {
      const code = Number(q.fis_code)
      const found = athletesWithPrices.value.find((a) => a.fis_code === code)
      if (found) {
        selectedNames.value = [found.name]
      } else {
        try {
          const data = await api.get(`/athletes/find?fis_code=${code}`)
          if (data?.full_name) {
            selectedNames.value = [data.full_name]
          }
        } catch (e) {
          console.error('Błąd pobierania danych skoczka po fis_code:', e)
        }
      }
    }
    searchForm.value.place = (q.place as string) || ''
    searchForm.value.hill_type = (q.hill_type as string) || ''
    searchForm.value.category = q.category
      ? Array.isArray(q.category)
        ? (q.category as string[])
        : [q.category as string]
      : []
    searchForm.value.session_type = (q.session_type as string) || ''
    searchForm.value.date_from = (q.date_from as string) || ''
    searchForm.value.date_to = (q.date_to as string) || ''
    searchForm.value.limit = q.limit ? parseInt(q.limit as string) : 10
    if (q.priceMode === 'true' && auth.hasEsm.value) {
      priceMode.value = true
      if (q.priceMin !== undefined && q.priceMin !== '') {
        priceMin.value = parseFloat(q.priceMin as string)
      } else if (athletesWithPrices.value.length > 0) {
        const prices = athletesWithPrices.value
          .map((a) => Number(a.price))
          .filter((p) => Number.isFinite(p) && p > 0)
        if (prices.length > 0) priceMin.value = Math.floor(Math.min(...prices) * 10) / 10
      }
      if (q.priceMax !== undefined && q.priceMax !== '') {
        priceMax.value = parseFloat(q.priceMax as string)
      } else if (athletesWithPrices.value.length > 0) {
        const prices = athletesWithPrices.value
          .map((a) => Number(a.price))
          .filter((p) => Number.isFinite(p) && p > 0)
        if (prices.length > 0) priceMax.value = Math.ceil(Math.max(...prices) * 10) / 10
      }
    }
    if (q.onlyCommon === 'true') onlyCommon.value = true
    if (q.hideEmptyAthletes === 'true') hideEmptyAthletes.value = true
    if (q.highlightTopN) highlightTopN.value = parseInt(q.highlightTopN as string)
  } finally {
    await nextTick()
    isSyncingFromUrl.value = false
  }
}

const updateUrlQueryParams = () => {
  if (isSyncingFromUrl.value) return
  const queryParams: Record<string, any> = { ...searchForm.value }
  Object.keys(queryParams).forEach((key) => {
    if (
      queryParams[key] === '' ||
      queryParams[key] === null ||
      (Array.isArray(queryParams[key]) && queryParams[key].length === 0)
    )
      delete queryParams[key]
  })
  if (selectedNames.value.length > 0) queryParams.names = selectedNames.value
  if (onlyCommon.value) queryParams.onlyCommon = 'true'
  if (hideEmptyAthletes.value) queryParams.hideEmptyAthletes = 'true'
  queryParams.highlightTopN = highlightTopN.value
  if (priceMode.value) {
    queryParams.priceMode = 'true'
    queryParams.priceMin = priceMin.value
    queryParams.priceMax = priceMax.value
  }
  router.replace({ query: queryParams })
}

watch(
  [
    searchForm,
    selectedNames,
    priceMode,
    priceMin,
    priceMax,
    onlyCommon,
    hideEmptyAthletes,
    highlightTopN,
  ],
  updateUrlQueryParams,
  { deep: true },
)

const getNamesInPriceRange = (): string[] => {
  const min = Number(priceMin.value)
  const max = Number(priceMax.value)
  const inRange = athletesWithPrices.value.filter((a) => {
    const p = Number(a.price)
    return Number.isFinite(p) && p >= min && p <= max
  })
  const filtered =
    selectedNames.value.length > 0
      ? inRange.filter((a) => selectedNames.value.includes(a.name))
      : inRange
  const sorted = [...filtered].sort(
    (a, b) => Number(b.price ?? -1) - Number(a.price ?? -1) || a.name.localeCompare(b.name),
  )
  const namesList = sorted.map((a) => a.name)
  if (!auth.isPro.value && namesList.length > 2) {
    return namesList.slice(0, 2)
  }
  return namesList
}

const getTargetNamesForRetry = (): string[] => {
  if (priceMode.value && auth.hasEsm.value) {
    const rangeNames = getNamesInPriceRange()
    if (rangeNames.length > 0) return rangeNames
  }
  if (selectedNames.value.length > 0) return selectedNames.value
  return searchedNames.value
}

// Reagowanie na bezpośrednie nawigacje z parametrami zawodnika (np. z AthleteDetailView lub AthletesView)
watch(
  () => [route.query.fis_code, route.query.name],
  async ([newFis, newName], [oldFis, oldName]) => {
    if (newFis !== oldFis || newName !== oldName) {
      if (newFis || newName) {
        await syncStateFromUrl()
        if (selectedNames.value.length > 0) {
          const payload = Object.fromEntries(
            Object.entries(searchForm.value).filter(([_, v]) =>
              Array.isArray(v) ? v.length > 0 : v !== '' && v !== null,
            ),
          )
          performSearch(payload, selectedNames.value)
        }
      }
    }
  },
)

watch(
  () => route.query.priceMode,
  async (nextMode) => {
    if (isSyncingFromUrl.value) return
    if (nextMode === 'true' && auth.hasEsm.value && !priceMode.value) {
      await fetchAthletesWithPrices()
      await syncStateFromUrl()
      await nextTick()
      const autoNames = getNamesInPriceRange()
      if (autoNames.length > 0) {
        const payload = Object.fromEntries(
          Object.entries(searchForm.value).filter(([_, v]) =>
            Array.isArray(v) ? v.length > 0 : v !== '' && v !== null,
          ),
        )
        performSearch(payload, autoNames)
      }
    }
  },
)

// --- FETCH WYNIKÓW ---
const performSearch = async (payload: any, finalNames: string[]) => {
  if (!auth.isPro.value && finalNames.length > 2) {
    notice.showNotice({
      title: t('search.freeLimitTitle'),
      message: t('search.freeLimitSearchMsg'),
      badge: t('search.freeBadgeMax2'),
    })
    return
  }

  const matchingFisCodes = finalNames
    .map((name) => athletesWithPrices.value.find((a) => a.name === name)?.fis_code)
    .filter((code): code is number => typeof code === 'number' && Number.isFinite(code))

  const basePayload = {
    ...payload,
    names: finalNames,
    ...(matchingFisCodes.length > 0 ? { fis_codes: matchingFisCodes } : {}),
  }

  const safePayload = !auth.isPro.value
    ? { ...basePayload, limit: Math.min(Number(payload.limit || 10), 10) }
    : basePayload

  searchedNames.value = finalNames
  excludedNames.value = []
  loading.value = true
  results.value = []

  try {
    results.value = await api.post('/stats/search', safePayload)
    selectDefaultResultTab()
    if (isCompactViewport() && results.value.length > 0) {
      isFiltersCollapsed.value = true
    }
  } catch (e: any) {
    notice.showNotice({
      title: t('search.fetchErrTitle'),
      message: e.message || t('common.serverError'),
      badge: t('search.fetchErrBadge'),
    })
    console.error('Błąd sieci', e)
  } finally {
    loading.value = false
  }
}

// --- LOGIKA DANYCH (Współdzielona z subkomponentami) ---
const visibleAthletes = computed(() => {
  const active = searchedNames.value.filter((name) => !excludedNames.value.includes(name))
  return active
    .map((name) => {
      const found = athletesWithPrices.value.find((a) => a.name === name)
      return {
        name,
        price: found?.price || null,
        price_delta: found?.price_delta ?? null,
        recent_ranks: found?.recent_ranks ?? [],
        recent_form: found?.recent_form ?? [],
      }
    })
    .sort((a, b) => (b.price ?? -1) - (a.price ?? -1))
})

const filteredVisibleAthletes = computed(() => {
  let list = visibleAthletes.value
  if (hideEmptyAthletes.value) {
    const namesWithData = new Set(
      results.value.filter((d: any) => d.jumps && d.jumps.length > 0).map((d: any) => d.name),
    )
    list = list.filter((a) => namesWithData.has(a.name))
  }
  return list
})

const groupedRows = computed(() => {
  const map: Record<string, any> = {}
  results.value.forEach((data: any) => {
    if (excludedNames.value.includes(data.name)) return
    data.jumps.forEach((jump: any) => {
      const key = `${jump.codex}-${jump.round}`
      if (!map[key]) map[key] = { meta: jump, athletes: {} }
      map[key].athletes[data.name] = jump
    })
  })

  let rows = Object.values(map)
  if (onlyCommon.value && filteredVisibleAthletes.value.length > 0) {
    rows = rows.filter((row) =>
      filteredVisibleAthletes.value.every((a) => row.athletes[a.name] !== undefined),
    )
  }

  rows.forEach((row) => {
    const jumps = Object.values(row.athletes) as any[]
    row.maxDist = Math.max(...jumps.map((j) => j.distance).filter((v) => v != null))
    row.minDist = Math.min(...jumps.map((j) => j.distance).filter((v) => v != null))
    row.maxPoints = Math.max(...jumps.map((j) => j.points).filter((v) => v != null))
    row.minPoints = Math.min(...jumps.map((j) => j.points).filter((v) => v != null))
    row.minRank = Math.min(...jumps.map((j) => j.jump_rank).filter((v) => v != null))
    row.maxRank = Math.max(...jumps.map((j) => j.jump_rank).filter((v) => v != null))
  })
  return rows.sort((a, b) => {
    const dateDiff = String(b.meta.date || '').localeCompare(String(a.meta.date || ''))
    if (dateDiff !== 0) return dateDiff
    const timeDiff = String(b.meta.time || '').localeCompare(String(a.meta.time || ''))
    if (timeDiff !== 0) return timeDiff
    return Number(b.meta.round || 0) - Number(a.meta.round || 0)
  })
})

const activeNarrowFiltersSummary = computed(() => {
  const chips: string[] = []
  if (searchForm.value.place) {
    chips.push(t('searchForm.chipPlace', { place: searchForm.value.place }))
  }
  if (searchForm.value.hill_type) {
    chips.push(
      t('searchForm.chipHill', {
        hill: formatHillType(String(searchForm.value.hill_type), undefined, true),
      }),
    )
  }
  if (searchForm.value.category && searchForm.value.category.length > 0) {
    chips.push(
      t('searchForm.chipCycle', {
        cycle: searchForm.value.category.map((c: string) => formatCategory(String(c))).join(', '),
      }),
    )
  }
  if (searchForm.value.session_type) {
    chips.push(
      t('searchForm.chipSession', {
        session: formatSessionType(String(searchForm.value.session_type)),
      }),
    )
  }
  if (searchForm.value.date_from || searchForm.value.date_to) {
    chips.push(
      t('searchForm.chipDates', {
        from: searchForm.value.date_from || '...',
        to: searchForm.value.date_to || '...',
      }),
    )
  }
  if (searchForm.value.limit) {
    chips.push(t('searchForm.chipLimit', { limit: searchForm.value.limit }))
  }
  return chips
})

// --- AKCJE SZYBKIEGO RESETU / SUGIESTII ---
const widenFiltersAndRetry = () => {
  const targetNames = getTargetNamesForRetry()
  if (targetNames.length === 0) return
  const nextLimit = auth.isPro.value ? Math.max(Number(searchForm.value.limit || 10), 40) : 10
  searchForm.value = {
    place: '',
    hill_type: '',
    category: [],
    session_type: '',
    date_from: '',
    date_to: '',
    limit: nextLimit,
  }
  performSearch({ limit: nextLimit }, targetNames)
}

const resetToWorldCup = () => {
  const targetNames = getTargetNamesForRetry()
  if (targetNames.length === 0) return
  const nextLimit = auth.isPro.value ? 20 : 10
  searchForm.value = {
    place: '',
    hill_type: '',
    category: ['WC'],
    session_type: '',
    date_from: '',
    date_to: '',
    limit: nextLimit,
  }
  performSearch({ category: ['WC'], limit: nextLimit }, targetNames)
}

const clearAllCriteriaAndRetry = () => {
  const targetNames = getTargetNamesForRetry()
  if (targetNames.length === 0) return
  searchForm.value = {
    place: '',
    hill_type: '',
    category: [],
    session_type: '',
    date_from: '',
    date_to: '',
    limit: 10,
  }
  performSearch({ limit: 10 }, targetNames)
}

// --- INICJALIZACJA ---
onMounted(async () => {
  const [data, names] = await Promise.all([
    api.get('/stats/form-data', { cacheTtlMs: 300000 }).catch(() => null),
    api.get('/athletes/names', { cacheTtlMs: 300000 }).catch(() => null),
  ])
  if (auth.hasEsm.value) {
    await fetchAthletesWithPrices()
  }
  if (data) {
    dictionaries.value = {
      places: data.places || [],
      hills: data.hill_types || {},
      categories: data.categories || {},
      sessions: data.sessions || {},
    }
  }
  if (names) availableNames.value = names

  await syncStateFromUrl()
  await nextTick()

  const payload = Object.fromEntries(
    Object.entries(searchForm.value).filter(([_, v]) =>
      Array.isArray(v) ? v.length > 0 : v !== '' && v !== null,
    ),
  )

  if (priceMode.value && auth.hasEsm.value) {
    const autoNames = getNamesInPriceRange()
    if (autoNames.length > 0) {
      performSearch(payload, autoNames)
    }
  } else if (selectedNames.value.length > 0) {
    performSearch(payload, selectedNames.value)
  }
})
</script>

<template>
  <div class="page">
    <h2 class="page-heading">{{ t('nav.stats') }}</h2>

    <div v-if="!auth.isPro.value" class="lite-inline-note">
      <span class="lin-dot" aria-hidden="true">i</span>
      <span>{{ t('search.freeBanner') }}</span>
    </div>

    <SearchForm
      v-model:searchForm="searchForm"
      v-model:selectedNames="selectedNames"
      v-model:priceMode="priceMode"
      v-model:priceMin="priceMin"
      v-model:priceMax="priceMax"
      v-model:collapsed="isFiltersCollapsed"
      :hasResults="results.length > 0"
      :priceUpdatedAt="latestPriceUpdatedAt"
      :availableNames="availableNames"
      :athletesWithPrices="athletesWithPrices"
      :dictionaries="dictionaries"
      :loading="loading"
      @execute-search="performSearch"
    />

    <div v-if="loading" style="margin-top: 40px"><SkiLoader /></div>

    <div v-else-if="results.length > 0" class="results-layout">
      <div class="results-tabs-bar" role="tablist" :aria-label="t('nav.stats')">
        <button
          type="button"
          role="tab"
          :aria-selected="activeResultTab === 'ranking'"
          class="results-tab-btn"
          :class="{ active: activeResultTab === 'ranking' }"
          @click="activeResultTab = 'ranking'"
        >
          {{ t('search.tabRanking') }}
        </button>
        <button
          v-if="hasPricedResults"
          type="button"
          role="tab"
          :aria-selected="activeResultTab === 'chart'"
          class="results-tab-btn"
          :class="{ active: activeResultTab === 'chart' }"
          @click="activeResultTab = 'chart'"
        >
          {{ t('search.tabChart') }}
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeResultTab === 'details'"
          class="results-tab-btn"
          :class="{ active: activeResultTab === 'details' }"
          @click="activeResultTab = 'details'"
        >
          {{ t('search.tabDetails') }}
        </button>
      </div>

      <ResultsTable
        v-show="activeResultTab === 'details'"
        v-model:highlightTopN="highlightTopN"
        v-model:hideEmptyAthletes="hideEmptyAthletes"
        v-model:onlyCommon="onlyCommon"
        v-model:excludedNames="excludedNames"
        :groupedRows="groupedRows"
        :filteredVisibleAthletes="filteredVisibleAthletes"
        :dictionaries="dictionaries"
      />

      <AnalyticsPanel
        v-show="activeResultTab === 'ranking' || activeResultTab === 'chart'"
        :groupedRows="groupedRows"
        :filteredVisibleAthletes="filteredVisibleAthletes"
        :currentHillType="searchForm.hill_type"
        :defaultMinJumps="priceMode && auth.hasEsm.value ? 3 : 1"
        :activeSection="activeResultTab === 'chart' ? 'chart' : 'ranking'"
        @widen-filters="widenFiltersAndRetry"
        @reset-to-wc="resetToWorldCup"
      />
    </div>

    <!-- POMOCNY STAN PUSTY (HELPFUL EMPTY STATE) -->
    <div
      v-else-if="!loading && results.length === 0 && searchedNames.length > 0"
      class="card empty-state-card"
    >
      <div class="empty-icon">🏔️</div>
      <h3>{{ t('search.emptyTitle') }}</h3>
      <p class="empty-desc">
        {{ t('search.emptyDesc') }}
      </p>
      <div v-if="activeNarrowFiltersSummary.length > 0" class="empty-active-filters">
        <span
          v-for="chip in activeNarrowFiltersSummary"
          :key="chip"
          class="empty-filter-chip"
        >
          {{ chip }}
        </span>
      </div>
      <div class="empty-actions">
        <button type="button" class="btn-preset-action" @click="widenFiltersAndRetry">
          {{ auth.isPro.value ? t('search.widenFiltersPro') : t('search.widenFiltersBasic') }}
        </button>
        <button type="button" class="btn-reset-action" @click="resetToWorldCup">
          {{ t('search.resetWc') }}
        </button>
        <button type="button" class="btn-reset-action" @click="clearAllCriteriaAndRetry">
          {{ t('search.resetCriteria') }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.page {
  background: transparent;
  border: none;
  box-shadow: none;
  padding: 16px 22px;
  width: 100%;
  max-width: 1680px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.page-heading {
  margin: 0;
  color: var(--color-text);
  font-size: 1.38rem;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.lite-inline-note {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  border-left: 3px solid var(--color-primary);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.78rem;
  line-height: 1.35;
}

.lin-dot {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--color-info-soft);
  color: var(--color-info-text);
  font-size: 0.68rem;
  font-weight: 800;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.results-layout {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.results-tabs-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  padding: 4px;
}

.results-tab-btn {
  flex: 1 1 auto;
  min-width: 130px;
  padding: 7px 12px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
  white-space: nowrap;
}

.results-tab-btn:hover {
  background: var(--color-surface);
  color: var(--color-text);
}

.results-tab-btn.active {
  background: var(--color-primary);
  color: #ffffff;
  border-color: var(--color-primary);
}

:global(:root[data-theme='dark']) .results-tab-btn.active {
  color: #0b1220;
}

.empty-state-card {
  text-align: center;
  padding: 48px 24px;
  background: var(--color-surface);
  border-radius: 12px;
  box-shadow: var(--shadow-card);
  border-bottom: 1px solid var(--color-border-subtle);
  max-width: 700px;
  margin: 30px auto;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.empty-icon {
  font-size: 3.5rem;
  margin-bottom: 12px;
}

.empty-state-card h3 {
  font-size: 1.3rem;
  color: var(--color-text);
  margin: 0 0 8px 0;
  font-weight: 800;
}

.empty-desc {
  font-size: 0.92rem;
  color: var(--color-text-muted);
  max-width: 500px;
  margin: 0 0 16px 0;
  line-height: 1.5;
}

.empty-active-filters {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px;
  margin-bottom: 20px;
}

.empty-filter-chip {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  font-size: 0.76rem;
  font-weight: 600;
  padding: 3px 9px;
  border-radius: 9999px;
}

.empty-actions {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  justify-content: center;
}

.btn-preset-action {
  background: var(--color-primary);
  color: #ffffff;
  border: none;
  padding: 10px 18px;
  border-radius: 8px;
  font-weight: 700;
  font-size: 0.88rem;
  cursor: pointer;
  transition: background 0.15s ease;
}

:global(:root[data-theme='dark']) .btn-preset-action {
  color: #0b1220;
}

.btn-preset-action:hover {
  background: var(--color-primary-hover);
}

.btn-reset-action {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
  padding: 10px 18px;
  border-radius: 8px;
  font-weight: 700;
  font-size: 0.88rem;
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-reset-action:hover {
  background: var(--color-border);
  color: var(--color-text);
}

/* Responsive Layout */
@media (max-width: 768px) {
  .page {
    padding: 10px 8px;
    gap: 10px;
  }
  .page-heading {
    font-size: 1.2rem;
    text-align: left;
    padding: 0 2px;
  }
  .lite-inline-note {
    font-size: 0.74rem;
    padding: 5px 8px;
  }
  .results-tabs-bar {
    gap: 4px;
    padding: 4px;
  }
  .results-tab-btn {
    min-width: 0;
    padding: 7px 8px;
    font-size: 0.76rem;
  }
}
</style>
