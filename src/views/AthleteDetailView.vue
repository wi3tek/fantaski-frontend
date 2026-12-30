<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import SkiLoader from '@/components/SkiLoader.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import AppIcon from '@/components/AppIcon.vue'
import StatCard from '@/components/StatCard.vue'
import FormStrip, { type FormStripItem } from '@/components/FormStrip.vue'
import AthletePkPriceHistoryChart from '@/components/AthletePkPriceHistoryChart.vue'
import { API_BASE_URL } from '@/api/client'
import { useAuth } from '@/stores/auth'
import { useI18n } from '@/i18n'

type TabId = 'overview' | 'results' | 'prices'
type HillKey = 'NORMAL' | 'LARGE' | 'FLYING'

interface AthleteCareer {
  total_competitions: number
  wins: number
  podiums: number
  top10: number
  top30: number
}

interface HillStat {
  label?: string
  starts: number
  best_rank: number | null
  avg_distance: number | null
  avg_points: number | null
}

interface JumpEntry {
  distance?: number | string | null
  points?: number | string | null
}

interface RecentPerformance {
  date?: string | null
  place?: string | null
  hill_size?: number | string | null
  hill_type?: string | null
  rank?: number | string | null
  total_points?: number | string | null
  jumps?: JumpEntry[]
}

interface AthleteStatsResponse {
  career?: AthleteCareer
  hill_type_breakdown?: Record<string, HillStat>
  recent_performances?: RecentPerformance[]
}

const auth = useAuth()
const { t, formatLocaleDate } = useI18n()
const route = useRoute()
const router = useRouter()

type EngineTier = 'WC' | 'COC' | 'FC'
type PriceSeriesTab = EngineTier | 'ESM'

const athlete = ref<any>(null)
const stats = ref<AthleteStatsResponse | null>(null)
const enginePriceData = ref<any>(null)
const selectedPriceTab = ref<PriceSeriesTab | null>(null)
const statsError = ref(false)
const loading = ref(true)
const photoFailed = ref(false)

const resolveTabFromQuery = (raw: unknown): TabId => {
  const val = typeof raw === 'string' ? raw : ''
  if (val === 'results') return 'results'
  if (val === 'prices' && auth.isAuthenticated.value) return 'prices'
  return 'overview'
}

const activeTab = ref<TabId>(resolveTabFromQuery(route.query.tab))

watch(
  () => route.query.tab,
  (val) => {
    activeTab.value = resolveTabFromQuery(val)
  }
)

watch(
  () => auth.isAuthenticated.value,
  (allowed) => {
    if (!allowed && activeTab.value === 'prices') {
      activeTab.value = 'overview'
    }
  }
)

const setTab = (tab: TabId) => {
  if (tab === 'prices' && !auth.isAuthenticated.value) return
  activeTab.value = tab
  router.replace({
    query: {
      ...route.query,
      tab,
    },
  })
}

const goBack = () => {
  if (typeof window !== 'undefined' && window.history.length > 1) {
    router.back()
  } else {
    router.push('/athletes')
  }
}

const loadAthleteData = async (fisCodeRaw: string | string[] | undefined) => {
  const fisCode = Array.isArray(fisCodeRaw) ? fisCodeRaw[0] : fisCodeRaw
  if (!fisCode) {
    athlete.value = null
    stats.value = null
    loading.value = false
    return
  }

  loading.value = true
  photoFailed.value = false
  statsError.value = false
  athlete.value = null
  stats.value = null
  enginePriceData.value = null
  selectedPriceTab.value = null

  const token = localStorage.getItem('token')
  const headers: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {}

  try {
    const engineReq = token
      ? fetch(`${API_BASE_URL}/athletes/${encodeURIComponent(fisCode)}/engine-price-history`, { headers })
      : Promise.resolve(null)

    const [detailRes, statsRes, engineRes] = await Promise.allSettled([
      fetch(`${API_BASE_URL}/athletes/find?fis_code=${encodeURIComponent(fisCode)}`, { headers }),
      fetch(`${API_BASE_URL}/athletes/${encodeURIComponent(fisCode)}/stats`, { headers }),
      engineReq,
    ])

    if (detailRes.status === 'fulfilled' && detailRes.value.ok) {
      athlete.value = await detailRes.value.json()
    }

    if (statsRes.status === 'fulfilled' && statsRes.value.ok) {
      stats.value = await statsRes.value.json()
    } else {
      statsError.value = true
    }

    if (engineRes.status === 'fulfilled' && engineRes.value && engineRes.value.ok) {
      enginePriceData.value = await engineRes.value.json()
      selectedPriceTab.value =
        auth.hasEsm.value && athlete.value?.price != null
          ? 'ESM'
          : (enginePriceData.value?.default_tier ?? null)
    } else if (auth.hasEsm.value && athlete.value?.price != null) {
      selectedPriceTab.value = 'ESM'
    }
  } catch (e) {
    console.error('Error loading athlete detail:', e)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  loadAthleteData(route.params.fis_code)
})

watch(
  () => route.params.fis_code,
  (nextCode, prevCode) => {
    if (nextCode !== prevCode) {
      loadAthleteData(nextCode)
    }
  }
)

const photoUrl = computed(() => {
  const id = athlete.value?.competitor_id_from_url
  if (!id || photoFailed.value) return ''
  return `https://data.fis-ski.com/general/load-competitor-picture/${id}.html`
})

const initials = computed(() => {
  const name = String(athlete.value?.full_name ?? '').trim()
  if (!name) return '?'
  const parts = name.split(/\s+/).filter(Boolean)
  const first = parts[0]?.[0] ?? ''
  const last = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? '' : ''
  return `${first}${last}`.toUpperCase() || '?'
})

const isActive = computed(() => athlete.value?.status === 'Active')

const activeEngineTierForKpi = computed<EngineTier | null>(() => {
  const series = enginePriceData.value?.series
  if (!series) return null
  if (selectedPriceTab.value && selectedPriceTab.value !== 'ESM' && series[selectedPriceTab.value]?.summary) {
    return selectedPriceTab.value
  }
  const defTier = enginePriceData.value?.default_tier as EngineTier | undefined
  if (defTier && series[defTier]?.summary) return defTier
  for (const cand of ['WC', 'COC', 'FC'] as EngineTier[]) {
    if (series[cand]?.summary) return cand
  }
  return null
})

const enginePriceRef = computed<{ tier: EngineTier; value: number } | null>(() => {
  const tier = activeEngineTierForKpi.value
  if (!tier) return null
  const curr = enginePriceData.value?.series?.[tier]?.summary?.current_price
  if (curr == null || !Number.isFinite(Number(curr))) return null
  return { tier, value: Number(curr) }
})

const headerPriceInfo = computed<{
  label: string
  value: number
  delta: number | null
  source: 'ESM' | EngineTier
  hint: string
  engineRef: { tier: EngineTier; value: number } | null
} | null>(() => {
  // Dla kont z podpiętym ESM głównym KPI jest zawsze cena ESM (jeśli istnieje dla skoczka),
  // a obok/poniżej pokazujemy jawną wycenę FantaSKI WC/COC/FC (jeśli jest w engine-price-history).
  if (auth.hasEsm.value && athlete.value?.price != null) {
    const esmDelta =
      typeof athlete.value.price_delta === 'number' && Number.isFinite(athlete.value.price_delta)
        ? athlete.value.price_delta
        : athlete.value.previous_price != null
          ? Number((Number(athlete.value.price) - Number(athlete.value.previous_price)).toFixed(1))
          : null
    return {
      label: t('athleteDetail.kpi.priceEsmLabel'),
      value: Number(athlete.value.price),
      delta: esmDelta,
      source: 'ESM',
      hint: t('athleteDetail.kpi.priceHintEsm'),
      engineRef: enginePriceRef.value,
    }
  }

  const tier = activeEngineTierForKpi.value
  if (tier) {
    const tierSeries = enginePriceData.value?.series?.[tier]
    const curr = tierSeries?.summary?.current_price
    if (curr != null && Number.isFinite(Number(curr))) {
      const pts = Array.isArray(tierSeries?.points) ? tierSeries.points : []
      const lastDeltaRaw = pts.length ? pts[pts.length - 1]?.delta : null
      const lastDelta =
        typeof lastDeltaRaw === 'number' && Number.isFinite(lastDeltaRaw) ? lastDeltaRaw : null
      const tierLabel =
        tier === 'WC'
          ? t('athleteDetail.enginePriceHistory.tierWc')
          : tier === 'FC'
            ? t('athleteDetail.enginePriceHistory.tierFc')
            : t('athleteDetail.enginePriceHistory.tierCoc')
      return {
        label: t('athleteDetail.kpi.priceEngineLabel', { tier }),
        value: Number(curr),
        delta: lastDelta,
        source: tier,
        hint: t('athleteDetail.kpi.priceHintTier', { tier: tierLabel }),
        engineRef: null,
      }
    }
  }

  return null
})

const showPrice = computed(() => headerPriceInfo.value !== null)

const formattedPriceDelta = computed<string | null>(() => {
  const d = headerPriceInfo.value?.delta ?? null
  if (d === null || d === 0) return null
  return d > 0 ? `+${d.toFixed(1)}` : d.toFixed(1)
})

const career = computed<AthleteCareer>(() => ({
  total_competitions: stats.value?.career?.total_competitions ?? 0,
  wins: stats.value?.career?.wins ?? 0,
  podiums: stats.value?.career?.podiums ?? 0,
  top10: stats.value?.career?.top10 ?? 0,
  top30: stats.value?.career?.top30 ?? 0,
}))

const recentPerformances = computed<RecentPerformance[]>(
  () => stats.value?.recent_performances ?? []
)

const formItems = computed<FormStripItem[]>(() =>
  recentPerformances.value.slice(0, 5).map((p) => ({
    rank: p.rank ?? null,
    label: p.place || undefined,
    date: p.date ? formatLocaleDate(p.date) : undefined,
  }))
)

const hillOrder: HillKey[] = ['NORMAL', 'LARGE', 'FLYING']

const hillBreakdown = computed(() => {
  const raw = stats.value?.hill_type_breakdown
  if (!raw) return []
  return hillOrder
    .map((key) => {
      const entry = raw[key]
      if (!entry || !entry.starts) return null
      return {
        key,
        label: t(`athleteDetail.hill.${key}`),
        starts: entry.starts,
        bestRank: entry.best_rank,
        avgDistance: entry.avg_distance,
        avgPoints: entry.avg_points,
      }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
})

const bestHillSummary = computed(() => {
  const list = hillBreakdown.value
  if (!list.length) return null
  const sorted = [...list].sort((a, b) => {
    const rankA = a.bestRank ?? 999
    const rankB = b.bestRank ?? 999
    if (rankA !== rankB) return rankA - rankB
    return b.starts - a.starts
  })
  return sorted[0] ?? null
})

const averageRecentRank = computed(() => {
  const ranks = recentPerformances.value
    .map((p) => Number(p.rank))
    .filter((r) => Number.isFinite(r) && r > 0)
  if (!ranks.length) return null
  const sum = ranks.reduce((acc, r) => acc + r, 0)
  return {
    avg: (sum / ranks.length).toFixed(1),
    count: ranks.length,
  }
})

const thirdKpi = computed(() => {
  if (bestHillSummary.value) {
    return {
      label: t('athleteDetail.kpi.bestHill'),
      value: bestHillSummary.value.label,
      footer:
        bestHillSummary.value.avgDistance != null
          ? t('athleteDetail.kpi.avgDistHint', { dist: bestHillSummary.value.avgDistance.toFixed(1) })
          : '',
    }
  }
  if (averageRecentRank.value) {
    return {
      label: t('athleteDetail.kpi.avgRank'),
      value: `#${averageRecentRank.value.avg}`,
      footer: t('athleteDetail.kpi.avgRankHint', { count: averageRecentRank.value.count }),
    }
  }
  return {
    label: t('athleteDetail.kpi.avgRank'),
    value: '—',
    footer: '',
  }
})

const tabs = computed(() => {
  const items: Array<{ id: TabId; label: string }> = [
    { id: 'overview', label: t('athleteDetail.tabs.overview') },
    { id: 'results', label: t('athleteDetail.tabs.results') },
  ]
  if (auth.isAuthenticated.value) {
    items.push({ id: 'prices', label: t('athleteDetail.tabs.prices') })
  }
  return items
})

const rankToneClass = (rank: number | string | null | undefined): string => {
  const num = Number(rank)
  if (!Number.isFinite(num) || num <= 0) return 'rank-muted'
  if (num <= 3) return 'rank-gold'
  if (num <= 10) return 'rank-top10'
  if (num <= 30) return 'rank-points'
  return 'rank-muted'
}

const formatJumps = (jumps: JumpEntry[] | undefined): string => {
  if (!jumps || !jumps.length) return '—'
  const parts = jumps
    .map((j) => (j.distance != null && j.distance !== '' ? `${Number(j.distance).toFixed(1)} m` : null))
    .filter((v): v is string => v !== null)
  return parts.length ? parts.join(' / ') : '—'
}

const formatPoints = (val: number | string | null | undefined): string => {
  if (val == null || val === '') return '—'
  const num = Number(val)
  return Number.isFinite(num) ? num.toFixed(1) : '—'
}
</script>

<template>
  <div class="athlete-page">
    <SkiLoader v-if="loading">{{ t('athleteDetail.loading') }}</SkiLoader>
    <div v-else-if="!athlete" class="empty-state">
      <p>{{ t('athleteDetail.notFound') }}</p>
      <button type="button" class="btn-outline" @click="goBack">
        {{ t('common.back') }}
      </button>
    </div>

    <div v-else class="sheet-stack">
      <!-- 1. Hero Header -->
      <section class="athlete-hero">
        <div class="hero-topbar">
          <button type="button" class="hero-action-btn" @click="goBack">
            {{ t('common.back') }}
          </button>

          <RouterLink
            :to="{ path: '/stats', query: { fis_code: athlete.fis_code, name: athlete.full_name } }"
            class="hero-action-btn hero-action-primary"
          >
            <AppIcon name="bar-chart" :size="15" />
            <span>{{ t('athleteDetail.historyBtn') }}</span>
          </RouterLink>
        </div>

        <div class="hero-main">
          <div class="avatar-frame">
            <img
              v-if="photoUrl"
              :src="photoUrl"
              :alt="t('athleteDetail.photoAlt')"
              class="hero-avatar"
              @error="photoFailed = true"
            />
            <div v-else class="hero-avatar-fallback" aria-hidden="true">
              {{ initials }}
            </div>
          </div>

          <div class="hero-identity">
            <div class="hero-name-row">
              <CountryFlag :code="athlete.country_code" :src="athlete.flag" size="lg" />
              <h1 class="hero-name">{{ athlete.full_name }}</h1>
            </div>

            <div class="hero-meta-row">
              <span v-if="athlete.club" class="hero-club">{{ athlete.club }}</span>
              <span v-if="athlete.country_code" class="hero-code tabular-nums">
                {{ athlete.country_code }}
              </span>
              <span class="status-pill" :class="isActive ? 'status-active' : 'status-inactive'">
                {{ isActive ? t('athleteDetail.statusActive') : t('athleteDetail.statusRetired') }}
              </span>
            </div>

            <a
              v-if="athlete.profile_url"
              :href="athlete.profile_url"
              target="_blank"
              rel="noopener noreferrer"
              class="hero-fis-link"
            >
              <span>{{ t('athleteDetail.openFis') }}</span>
              <AppIcon name="external-link" :size="14" />
            </a>
          </div>
        </div>
      </section>

      <!-- 2. KPI Strip + Form Strip -->
      <section class="kpi-section">
        <div class="kpi-grid" :class="{ 'kpi-grid-4': showPrice }">
          <StatCard
            :label="t('athleteDetail.kpi.starts')"
            :value="stats ? career.total_competitions : '—'"
          >
            <template v-if="stats" #footer>
              {{ t('athleteDetail.kpi.top10Hint', { count: career.top10 }) }}
            </template>
          </StatCard>

          <StatCard
            :label="t('athleteDetail.kpi.podiumsWins')"
            :value="stats ? `${career.podiums} / ${career.wins}` : '—'"
          >
            <template v-if="stats" #footer>
              {{ t('athleteDetail.kpi.winsHint', { count: career.wins }) }}
            </template>
          </StatCard>

          <StatCard :label="thirdKpi.label" :value="thirdKpi.value">
            <template v-if="thirdKpi.footer" #footer>
              {{ thirdKpi.footer }}
            </template>
          </StatCard>

          <StatCard
            v-if="showPrice && headerPriceInfo"
            :label="headerPriceInfo.label"
            :value="headerPriceInfo.value.toFixed(1)"
            :delta="formattedPriceDelta"
          >
            <template #footer>
              <div class="kpi-price-footer">
                <span
                  class="kpi-source-tag"
                  :class="headerPriceInfo.source === 'ESM' ? 'is-esm' : 'is-engine'"
                >
                  {{ headerPriceInfo.source === 'ESM' ? 'ESM' : `FantaSKI ${headerPriceInfo.source}` }}
                </span>
                <span v-if="headerPriceInfo.engineRef" class="kpi-engine-ref tabular-nums">
                  <span class="kpi-engine-ref-label">
                    {{ t('athleteDetail.kpi.priceEngineRef', { tier: headerPriceInfo.engineRef.tier }) }}
                  </span>
                  <strong>{{ headerPriceInfo.engineRef.value.toFixed(1) }}</strong>
                </span>
                <span v-else>{{ headerPriceInfo.hint }}</span>
              </div>
            </template>
          </StatCard>
        </div>

        <div v-if="formItems.length" class="form-row">
          <span class="form-label">{{ t('athleteDetail.formLabel') }}</span>
          <FormStrip :items="formItems" :max="5" />
        </div>
        <p v-else-if="statsError" class="stats-hint">
          {{ t('athleteDetail.statsUnavailable') }}
        </p>
      </section>

      <!-- 3. Light Tabs + Panels -->
      <section class="tabs-shell">
        <nav class="tabs-bar" :aria-label="t('athleteDetail.tabs.aria')" role="tablist">
          <button
            v-for="tab in tabs"
            :key="tab.id"
            type="button"
            role="tab"
            class="tab-btn"
            :class="{ active: activeTab === tab.id }"
            :aria-selected="activeTab === tab.id"
            @click="setTab(tab.id)"
          >
            {{ tab.label }}
          </button>
        </nav>

        <div class="tab-panel" role="tabpanel">
          <!-- Tab: Overview -->
          <div v-if="activeTab === 'overview'" class="overview-grid">
            <div class="panel-block">
              <h2 class="section-heading">{{ t('athleteDetail.overview.bioTitle') }}</h2>
              <dl class="bio-list">
                <div class="bio-row">
                  <dt>{{ t('athleteDetail.fisCode') }}</dt>
                  <dd class="tabular-nums font-mono">{{ athlete.fis_code }}</dd>
                </div>
                <div class="bio-row">
                  <dt>{{ t('athleteDetail.birthdate') }}</dt>
                  <dd class="tabular-nums">
                    {{ athlete.birthdate ? formatLocaleDate(athlete.birthdate) : t('common.noData') }}
                  </dd>
                </div>
                <div class="bio-row">
                  <dt>{{ t('common.country') }}</dt>
                  <dd class="bio-country">
                    <CountryFlag
                      :code="athlete.country_code"
                      :src="athlete.flag"
                      size="sm"
                      :show-code="true"
                    />
                  </dd>
                </div>
                <div class="bio-row">
                  <dt>{{ t('athleteDetail.club') }}</dt>
                  <dd>{{ athlete.club || '—' }}</dd>
                </div>
              </dl>
            </div>

            <div class="panel-block">
              <h2 class="section-heading">{{ t('athleteDetail.overview.hillsTitle') }}</h2>
              <div v-if="hillBreakdown.length" class="hill-list">
                <div v-for="hill in hillBreakdown" :key="hill.key" class="hill-row">
                  <div class="hill-name-col">
                    <AppIcon name="mountain" :size="15" />
                    <span class="hill-name">{{ hill.label }}</span>
                  </div>
                  <div class="hill-metrics tabular-nums">
                    <span class="hill-metric">
                      <small>{{ t('athleteDetail.hill.starts') }}</small>
                      <strong>{{ hill.starts }}</strong>
                    </span>
                    <span class="hill-metric">
                      <small>{{ t('athleteDetail.hill.bestRank') }}</small>
                      <strong>{{ hill.bestRank != null ? `#${hill.bestRank}` : '—' }}</strong>
                    </span>
                    <span class="hill-metric">
                      <small>{{ t('athleteDetail.hill.avgDist') }}</small>
                      <strong>{{ hill.avgDistance != null ? `${hill.avgDistance.toFixed(1)} m` : '—' }}</strong>
                    </span>
                  </div>
                </div>
              </div>
              <p v-else class="panel-empty">{{ t('athleteDetail.overview.hillsEmpty') }}</p>
            </div>
          </div>

          <!-- Tab: Recent Results -->
          <div v-else-if="activeTab === 'results'" class="results-panel">
            <div v-if="recentPerformances.length" class="results-list">
              <div class="results-head">
                <span>{{ t('athleteDetail.results.colDate') }}</span>
                <span>{{ t('athleteDetail.results.colEvent') }}</span>
                <span class="col-center">{{ t('athleteDetail.results.colRank') }}</span>
                <span class="col-right">{{ t('athleteDetail.results.colJumps') }}</span>
                <span class="col-right">{{ t('athleteDetail.results.colPoints') }}</span>
              </div>

              <div
                v-for="(perf, idx) in recentPerformances"
                :key="`${perf.date ?? ''}-${perf.place ?? ''}-${idx}`"
                class="result-row"
              >
                <span class="res-date tabular-nums">
                  {{ perf.date ? formatLocaleDate(perf.date) : '—' }}
                </span>

                <RouterLink :to="{ path: '/sessions' }" class="res-event">
                  <span class="res-place">{{ perf.place || '—' }}</span>
                  <span v-if="perf.hill_size" class="res-hs tabular-nums">
                    HS {{ perf.hill_size }}
                  </span>
                </RouterLink>

                <span class="col-center">
                  <span class="rank-pill tabular-nums" :class="rankToneClass(perf.rank)">
                    {{ perf.rank ?? '—' }}
                  </span>
                </span>

                <span class="res-jumps col-right tabular-nums">
                  {{ formatJumps(perf.jumps) }}
                </span>

                <span class="res-points col-right tabular-nums">
                  {{ formatPoints(perf.total_points) }}
                </span>
              </div>

              <div class="results-footer">
                <RouterLink :to="{ path: '/sessions' }" class="footer-link">
                  <span>{{ t('athleteDetail.results.browseSessions') }}</span>
                  <AppIcon name="chevron-right" :size="15" />
                </RouterLink>
              </div>
            </div>
            <p v-else class="panel-empty">{{ t('athleteDetail.results.empty') }}</p>
          </div>

          <!-- Tab: Price History -->
          <div v-else-if="activeTab === 'prices' && auth.isAuthenticated.value">
            <AthletePkPriceHistoryChart
              :fis-code="athlete.fis_code"
              :show-empty-note="true"
              :initial-engine-data="enginePriceData"
              @active-tab-change="selectedPriceTab = $event"
            />
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.athlete-page {
  width: 100%;
  max-width: 1040px;
  margin: 0 auto;
  padding: 4px 0 24px;
}

.sheet-stack {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.empty-state {
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-lg);
  padding: 36px 20px;
  text-align: center;
  color: var(--color-text-muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}

.btn-outline {
  padding: 8px 14px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text);
  cursor: pointer;
}

/* 1. Hero */
.athlete-hero {
  background: var(--color-hero-bg);
  color: var(--color-hero-text);
  border-radius: var(--radius-lg);
  padding: 18px 22px 22px;
  box-shadow: var(--shadow-elevated);
  border: 1px solid var(--color-hero-border);
}

.hero-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 18px;
  flex-wrap: wrap;
}

.hero-action-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border-radius: 999px;
  border: 1px solid var(--color-hero-border);
  background: rgba(255, 255, 255, 0.06);
  color: var(--color-hero-text);
  font-size: 0.82rem;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.hero-action-btn:hover {
  background: rgba(255, 255, 255, 0.14);
}

.hero-action-primary {
  background: rgba(14, 165, 233, 0.22);
  border-color: rgba(56, 189, 248, 0.45);
  color: #e0f2fe;
}

.hero-action-primary:hover {
  background: rgba(14, 165, 233, 0.34);
}

.hero-main {
  display: flex;
  align-items: center;
  gap: 20px;
}

.avatar-frame {
  flex-shrink: 0;
  width: 88px;
  height: 88px;
  border-radius: 50%;
  overflow: hidden;
  border: 2px solid rgba(148, 163, 184, 0.35);
  background: rgba(15, 23, 42, 0.65);
  display: flex;
  align-items: center;
  justify-content: center;
}

.hero-avatar {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.hero-avatar-fallback {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.75rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  color: #bae6fd;
  background: linear-gradient(135deg, rgba(14, 165, 233, 0.28), rgba(30, 58, 138, 0.5));
}

.hero-identity {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.hero-name-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.hero-name {
  margin: 0;
  font-size: clamp(1.3rem, 2.8vw, 1.8rem);
  font-weight: 700;
  line-height: 1.15;
  letter-spacing: -0.02em;
  color: var(--color-hero-text);
}

.hero-meta-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  font-size: 0.85rem;
  color: var(--color-hero-muted);
}

.hero-club {
  color: #e2e8f0;
  font-weight: 500;
}

.hero-code {
  font-family: var(--font-mono);
  font-size: 0.78rem;
  color: var(--color-hero-muted);
}

.status-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.status-active {
  background: rgba(34, 197, 94, 0.18);
  color: #86efac;
  border: 1px solid rgba(34, 197, 94, 0.35);
}

.status-inactive {
  background: rgba(148, 163, 184, 0.16);
  color: #cbd5e1;
  border: 1px solid rgba(148, 163, 184, 0.28);
}

.hero-fis-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  width: fit-content;
  font-size: 0.8rem;
  font-weight: 500;
  color: #7dd3fc;
  transition: opacity 0.15s ease;
}

.hero-fis-link:hover {
  text-decoration: underline;
  opacity: 0.9;
}

/* 2. KPI + Form */
.kpi-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.kpi-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.kpi-grid-4 {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.kpi-price-footer {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.kpi-source-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 0.65rem;
  font-weight: 800;
  letter-spacing: 0.03em;
  line-height: 1.4;
}

.kpi-source-tag.is-esm {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}

.kpi-source-tag.is-engine {
  background: var(--color-primary-soft);
  color: var(--color-primary);
  border: 1px solid var(--color-info-border);
}

.kpi-engine-ref {
  display: inline-flex;
  align-items: baseline;
  gap: 3px;
  font-size: 0.74rem;
  color: var(--color-text-secondary);
}

.kpi-engine-ref strong {
  color: var(--color-text);
  font-weight: 700;
}

.form-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding: 10px 14px;
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
}

.form-label {
  font-size: 0.72rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--color-text-muted);
}

.stats-hint {
  margin: 0;
  font-size: 0.8rem;
  color: var(--color-text-muted);
}

/* 3. Tabs */
.tabs-shell {
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-card);
  overflow: hidden;
}

.tabs-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 12px;
  border-bottom: 1px solid var(--color-border-subtle);
  overflow-x: auto;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}

.tabs-bar::-webkit-scrollbar {
  display: none;
}

.tab-btn {
  position: relative;
  padding: 13px 14px;
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  font-size: 0.88rem;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: color 0.15s ease;
}

.tab-btn:hover {
  color: var(--color-text);
}

.tab-btn.active {
  color: var(--color-primary);
}

.tab-btn.active::after {
  content: '';
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: 0;
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--color-primary);
}

.tab-panel {
  padding: 18px 20px;
}

/* Overview */
.overview-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 24px;
}

.section-heading {
  margin: 0 0 10px 0;
  font-size: 0.76rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--color-text-muted);
}

.bio-list {
  margin: 0;
}

.bio-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--color-border-subtle);
}

.bio-row:last-child {
  border-bottom: none;
}

.bio-row dt {
  font-size: 0.85rem;
  color: var(--color-text-muted);
}

.bio-row dd {
  margin: 0;
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--color-text);
  text-align: right;
}

.bio-country {
  display: inline-flex;
  align-items: center;
}

.hill-list {
  display: flex;
  flex-direction: column;
}

.hill-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--color-border-subtle);
}

.hill-row:last-child {
  border-bottom: none;
}

.hill-name-col {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--color-text);
  font-weight: 600;
  font-size: 0.88rem;
}

.hill-metrics {
  display: flex;
  align-items: center;
  gap: 14px;
}

.hill-metric {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  line-height: 1.2;
}

.hill-metric small {
  font-size: 0.68rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-muted);
}

.hill-metric strong {
  font-size: 0.88rem;
  color: var(--color-text);
}

.panel-empty {
  margin: 0;
  padding: 18px 0;
  color: var(--color-text-muted);
  font-size: 0.88rem;
}

/* Results */
.results-list {
  display: flex;
  flex-direction: column;
}

.results-head,
.result-row {
  display: grid;
  grid-template-columns: 96px minmax(140px, 1.4fr) 56px minmax(110px, 1fr) 74px;
  align-items: center;
  gap: 10px;
}

.results-head {
  padding: 0 4px 8px;
  border-bottom: 1px solid var(--color-border);
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--color-text-muted);
}

.result-row {
  padding: 11px 4px;
  border-bottom: 1px solid var(--color-border-subtle);
  font-size: 0.88rem;
}

.result-row:last-of-type {
  border-bottom: none;
}

.res-date {
  font-size: 0.82rem;
  color: var(--color-text-muted);
}

.res-event {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  color: var(--color-text);
}

.res-event:hover .res-place {
  color: var(--color-primary);
  text-decoration: underline;
}

.res-place {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.res-hs {
  font-size: 0.72rem;
  color: var(--color-text-muted);
  background: var(--color-surface-subtle);
  padding: 1px 6px;
  border-radius: 999px;
  white-space: nowrap;
}

.res-jumps {
  font-size: 0.82rem;
  color: var(--color-text-secondary);
}

.res-points {
  font-weight: 700;
  color: var(--color-text);
}

.col-center {
  text-align: center;
}

.col-right {
  text-align: right;
}

.rank-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 24px;
  padding: 0 7px;
  border-radius: 6px;
  font-size: 0.78rem;
  font-weight: 700;
}

.rank-gold {
  background: rgba(217, 119, 6, 0.14);
  color: #b45309;
}

.rank-top10 {
  background: var(--color-primary-soft);
  color: var(--color-primary-hover);
}

.rank-points {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
}

.rank-muted {
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
}

:global(:root[data-theme="dark"]) .rank-gold {
  background: rgba(245, 158, 11, 0.2);
  color: #fbbf24;
}

:global(:root[data-theme="dark"]) .rank-top10 {
  background: rgba(56, 189, 248, 0.16);
  color: #7dd3fc;
}

.results-footer {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--color-border-subtle);
  display: flex;
  justify-content: flex-end;
}

.footer-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.84rem;
  font-weight: 600;
  color: var(--color-primary);
}

.footer-link:hover {
  text-decoration: underline;
}

/* Responsive */
@media (max-width: 768px) {
  .athlete-hero {
    padding: 16px;
  }

  .hero-main {
    gap: 14px;
  }

  .avatar-frame {
    width: 70px;
    height: 70px;
  }

  .kpi-grid,
  .kpi-grid-4 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .overview-grid {
    grid-template-columns: 1fr;
    gap: 18px;
  }

  .tab-panel {
    padding: 14px;
  }

  .results-head {
    display: none;
  }

  .result-row {
    grid-template-columns: 1fr auto;
    gap: 6px 10px;
    padding: 12px 2px;
  }

  .res-date {
    order: 1;
  }

  .result-row > .col-center {
    order: 2;
    text-align: right;
  }

  .res-event {
    order: 3;
    grid-column: 1 / -1;
  }

  .res-jumps {
    order: 4;
    text-align: left;
  }

  .res-points {
    order: 5;
  }
}

@media (max-width: 480px) {
  .hero-main {
    flex-direction: column;
    align-items: flex-start;
  }

  .hill-row {
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }

  .hill-metrics {
    width: 100%;
    justify-content: space-between;
  }

  .hill-metric {
    align-items: flex-start;
  }
}
</style>
