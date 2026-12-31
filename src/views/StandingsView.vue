<script setup lang="ts">
import { ref, onMounted, computed, watch } from 'vue'
import SkiLoader from '@/components/SkiLoader.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import AppSelect, { type AppSelectOption } from '@/components/AppSelect.vue'
import { api } from '@/api/client'
import { useI18n } from '@/i18n'
import { buildFisSeasonOptions, getCurrentFisSeason, getFisSeasonRangeLabel } from '@/utils/season'
import { useTableDensity } from '@/composables/useTableDensity'

interface StandingAthlete {
  rank: number
  fis_code: number
  name: string
  country: string
  starts: number
  total_points: number
  flag?: string
}

// --- Stan Komponentu ---
const standings = ref<StandingAthlete[]>([])
const totalEvents = ref(0)
const scoringMode = ref<'cup_points' | 'total_points'>('cup_points')
const isLoading = ref(true)
const searchSearchQuery = ref('') // Filtr tekstowy do szybkiego szukania w tabeli

// --- Stan Filtrów (Wysłany do MongoDB) ---
const selectedSeason = ref(getCurrentFisSeason())
const selectedCategory = ref('WC')

const { t, formatCategory, formatStarts } = useI18n()
const { density, isCompact, setDensity } = useTableDensity()

const CATEGORY_CODES = ['WC', 'TCS', 'COC', 'FC', 'GP', 'OWG', 'WSC', 'SFWC', 'WJC', 'FESA']

const isTcsStandings = computed(
  () => selectedCategory.value === 'TCS' || scoringMode.value === 'total_points',
)

const formatPointsValue = (val: number) => {
  const num = Number(val || 0)
  return isTcsStandings.value ? num.toFixed(1) : String(num)
}

const categoriesMap = computed<Record<string, string>>(() => {
  const out: Record<string, string> = {}
  for (const code of CATEGORY_CODES) {
    out[code] = formatCategory(code)
  }
  return out
})

// Generowanie lat (30 lat wstecz)
const availableSeasons = computed(() => buildFisSeasonOptions(31))

const formatSeasonLabel = (yearStr: string) => {
  const y = Number(yearStr)
  if (!Number.isFinite(y) || y < 1950) return `${t('common.season')} ${yearStr}`
  return `${t('common.season')} ${getFisSeasonRangeLabel(y)}`
}

const seasonSelectOptions = computed<AppSelectOption[]>(() =>
  availableSeasons.value.map((year) => ({
    value: year,
    label: formatSeasonLabel(year),
  })),
)

const categorySelectOptions = computed<AppSelectOption[]>(() =>
  Object.entries(categoriesMap.value).map(([code, name]) => ({
    value: code,
    label: name,
  })),
)

const formatStartsLabel = (count: number) => formatStarts(count)

// --- Pobieranie Danych z MongoDB ---
const loadStandings = async () => {
  isLoading.value = true
  try {
    const data = await api.post('/stats/standings', {
      season: selectedSeason.value,
      category: selectedCategory.value,
    })
    standings.value = data.standings || []
    totalEvents.value = data.total_events || 0
    scoringMode.value = data.scoring_mode === 'total_points' ? 'total_points' : 'cup_points'
  } catch (e) {
    console.error('Błąd pobierania klasyfikacji:', e)
    standings.value = []
    totalEvents.value = 0
    scoringMode.value = selectedCategory.value === 'TCS' ? 'total_points' : 'cup_points'
  } finally {
    isLoading.value = false
  }
}

// Reaguj natychmiast na zmianę sezonu lub kategorii turnieju
watch([selectedSeason, selectedCategory], () => {
  loadStandings()
})

// --- Lokalny Filtr Tabeli ---
const filteredStandings = computed(() => {
  if (!searchSearchQuery.value) return standings.value
  const query = searchSearchQuery.value.toLowerCase()
  return standings.value.filter(
    (athlete) =>
      athlete.name.toLowerCase().includes(query) || athlete.country.toLowerCase().includes(query),
  )
})

onMounted(() => {
  loadStandings()
})
</script>

<template>
  <div class="page">
    <SkiLoader v-if="isLoading">Generowanie klasyfikacji generalnej z bazy danych</SkiLoader>

    <div class="standings-header">
      <h2>{{ t('nav.standings') }}</h2>
      <div class="standings-header-meta">
        <div class="density-toggle" role="group" :aria-label="t('common.densityLabel')">
          <button
            type="button"
            class="density-btn"
            :class="{ active: density === 'comfortable' }"
            @click="setDensity('comfortable')"
          >
            {{ t('common.densityComfortable') }}
          </button>
          <button
            type="button"
            class="density-btn"
            :class="{ active: density === 'compact' }"
            @click="setDensity('compact')"
          >
            {{ t('common.densityCompact') }}
          </button>
        </div>
        <p v-if="!isLoading && totalEvents > 0" class="events-count">
          {{ t('standings.processed') }} <strong>{{ totalEvents }}</strong>
        </p>
      </div>
    </div>

    <div class="filters-container">
      <div class="filter-box">
        <label>{{ t('common.season') }}:</label>
        <AppSelect
          v-model="selectedSeason"
          size="sm"
          :title="t('common.season')"
          :options="seasonSelectOptions"
        />
      </div>

      <div class="filter-box">
        <label>{{ t('common.category') }}:</label>
        <AppSelect
          v-model="selectedCategory"
          size="sm"
          :title="t('common.category')"
          :options="categorySelectOptions"
        />
      </div>

      <div class="filter-box flex-grow filter-search-span">
        <label>{{ t('standings.filterLabel') }}</label>
        <input
          v-model="searchSearchQuery"
          type="text"
          :placeholder="t('standings.filterPh')"
          class="filter-input"
        />
      </div>
    </div>

    <div v-if="!isLoading">
      <div v-if="filteredStandings.length > 0">
        <div class="table-responsive sj-table-wrap desktop-only">
          <table class="results-table sj-table" :class="{ 'density-compact': isCompact }">
            <thead>
              <tr>
                <th class="sj-rank" style="width: 60px">{{ t('common.rank') }}</th>
                <th>{{ t('athletes.thFullName') }}</th>
                <th class="sj-center" style="width: 80px">{{ t('common.country') }}</th>
                <th class="sj-num" style="width: 86px">{{ t('standings.thStarts') }}</th>
                <th class="sj-num" style="width: 118px">
                  {{ isTcsStandings ? t('standings.thTotalNote') : t('common.points') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="athlete in filteredStandings"
                :key="athlete.fis_code"
                :class="{
                  'sj-podium-1': athlete.rank === 1,
                  'sj-podium-2': athlete.rank === 2,
                  'sj-podium-3': athlete.rank === 3,
                }"
              >
                <td class="sj-rank">
                  <span v-if="athlete.rank === 1" class="sj-rank-num gold">1.</span>
                  <span v-else-if="athlete.rank === 2" class="sj-rank-num silver">2.</span>
                  <span v-else-if="athlete.rank === 3" class="sj-rank-num bronze">3.</span>
                  <span v-else class="sj-rank-num">{{ athlete.rank }}.</span>
                </td>
                <td>
                  <RouterLink :to="'/athletes/' + athlete.fis_code" class="sj-link">
                    {{ athlete.name }}
                  </RouterLink>
                </td>
                <td class="sj-center">
                  <CountryFlag :code="athlete.country" :src="athlete.flag" size="sm" />
                </td>
                <td class="sj-num starts-col">{{ athlete.starts }}</td>
                <td class="sj-num points-col">
                  <strong>{{ formatPointsValue(athlete.total_points) }}</strong>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- WIDOK MOBILNY KLASYFIKACJI (<= 768px) -->
        <div class="standings-mobile-list mobile-only">
          <div
            v-for="athlete in filteredStandings"
            :key="'m_' + athlete.fis_code"
            class="standing-m-card"
            :class="{
              'podium-gold': athlete.rank === 1,
              'podium-silver': athlete.rank === 2,
              'podium-bronze': athlete.rank === 3,
            }"
          >
            <div class="st-m-left">
              <span v-if="athlete.rank === 1" class="rank-badge gold">🥇 1</span>
              <span v-else-if="athlete.rank === 2" class="rank-badge silver">🥈 2</span>
              <span v-else-if="athlete.rank === 3" class="rank-badge bronze">🥉 3</span>
              <span v-else class="rank-badge normal st-rank-num">{{ athlete.rank }}</span>

              <CountryFlag :code="athlete.country" :src="athlete.flag" size="sm" />

              <div class="st-m-identity">
                <RouterLink :to="'/athletes/' + athlete.fis_code" class="athlete-link st-m-name">
                  {{ athlete.name }}
                </RouterLink>
                <span class="st-m-meta">{{ athlete.country }} • {{ formatStartsLabel(athlete.starts) }}</span>
              </div>
            </div>

            <div class="st-m-points">
              <strong>{{ formatPointsValue(athlete.total_points) }}</strong>
              <small>{{ t('common.pts') }}</small>
            </div>
          </div>
        </div>
      </div>

      <div v-else class="no-results">
        <span class="icon">🎿</span>
        <p>{{ t('standings.emptyTitle') }}</p>
        <small>{{ t('standings.emptyHint', { cat: categoriesMap[selectedCategory] || selectedCategory, season: formatSeasonLabel(selectedSeason) }) }}</small>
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

.standings-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 14px;
  border-bottom: 1px solid var(--color-border-subtle);
  padding-bottom: 10px;
  flex-wrap: wrap;
  gap: 10px;
}
.standings-header h2 {
  margin: 0;
  color: var(--color-text);
  font-size: 1.45em;
  font-weight: 800;
}
.standings-header-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.events-count {
  margin: 0;
  background: var(--color-primary-soft);
  color: var(--color-primary);
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 0.8em;
  font-weight: 600;
}

/* FILTRY */
.filters-container {
  display: flex;
  gap: 10px;
  background: var(--color-surface-subtle);
  padding: 12px 14px;
  border-radius: var(--radius-md);
  margin-bottom: 16px;
  border: none;
  align-items: flex-end;
  flex-wrap: wrap;
}
.filter-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 140px;
  flex: 1 1 140px;
}
.flex-grow {
  flex: 2 1 200px;
}
.filter-box label {
  font-size: 0.72em;
  color: var(--color-text-muted);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  height: 16px;
  line-height: 16px;
}
.filter-input {
  padding: 6px 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  font-size: 0.88em;
  background: var(--color-surface);
  width: 100%;
  box-sizing: border-box;
  color: var(--color-text);
}
.filter-input:focus {
  outline: none;
  border-color: var(--color-primary);
}

/* TABELA WYNIKÓW */
.results-table .starts-col {
  color: var(--color-text-muted);
}
.results-table .points-col strong {
  color: var(--color-text);
  font-weight: 700;
}

/* Podium Highlights (mobile cards) */
.podium-gold { background-color: var(--color-warning-soft); }
.podium-silver { background-color: var(--color-surface-subtle); }
.podium-bronze { background-color: rgba(234, 88, 12, 0.1); }

.rank-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  flex-shrink: 0;
  white-space: nowrap;
  padding: 2px 7px;
  border-radius: 6px;
  font-weight: 700;
  font-size: 0.84em;
}
.rank-badge.gold {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}
.rank-badge.silver {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
}
.rank-badge.bronze {
  background: rgba(234, 88, 12, 0.14);
  color: #c2410c;
}
:root[data-theme='dark'] .rank-badge.bronze {
  color: #fb923c;
}
.rank-badge.normal {
  color: var(--color-text-muted);
}

.athlete-link {
  color: var(--color-primary);
  text-decoration: none;
  font-weight: 600;
}
.athlete-link:hover {
  text-decoration: underline;
  color: var(--color-primary-hover);
}

.country-chip {
  padding: 2px 6px;
}
.mini-flag {
  width: 24px;
  height: 16px;
  object-fit: contain;
  vertical-align: middle;
  border-radius: 2px;
}

.starts-col {
  color: var(--color-text-muted);
  font-weight: 500;
}
.points-col {
  font-size: 0.95em;
  color: var(--color-text);
}

/* PUSTY STAN */
.no-results {
  text-align: center;
  padding: 35px 20px;
  color: var(--color-text-muted);
  background: var(--color-surface-subtle);
  border-radius: var(--radius-md);
}
.no-results .icon {
  font-size: 2.2em;
  display: block;
  margin-bottom: 8px;
}
.no-results p {
  margin: 0 0 6px 0;
  font-weight: 700;
  font-size: 1em;
  color: var(--color-text-secondary);
}

.starts-col,
.points-col {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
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
  .filters-container {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    padding: 10px;
    align-items: end;
  }
  .filter-box {
    flex: none;
    min-width: 0;
    width: 100%;
  }
  .filter-search-span {
    grid-column: 1 / -1;
  }
  .standings-mobile-list {
    flex-direction: column;
    gap: 0;
  }
  .standing-m-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 6px;
    background: transparent;
    border: none;
    border-bottom: 1px solid var(--color-border-subtle);
    border-radius: 0;
  }
  .standing-m-card:last-child {
    border-bottom: none;
  }
  .standing-m-card.podium-gold {
    background: var(--color-warning-soft);
    border-radius: var(--radius-md);
    padding: 10px;
    margin-bottom: 4px;
    border-bottom: none;
  }
  .standing-m-card.podium-silver {
    background: var(--color-surface-subtle);
    border-radius: var(--radius-md);
    padding: 10px;
    margin-bottom: 4px;
    border-bottom: none;
  }
  .standing-m-card.podium-bronze {
    background: rgba(234, 88, 12, 0.1);
    border-radius: var(--radius-md);
    padding: 10px;
    margin-bottom: 4px;
    border-bottom: none;
  }
  .st-m-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
  }
  .st-rank-num {
    min-width: 26px;
    text-align: center;
    background: var(--color-surface-subtle);
    padding: 2px 5px;
    border-radius: 5px;
    font-weight: 700;
    font-size: 0.76rem;
    color: var(--color-text-secondary);
  }
  .st-m-identity {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .st-m-name {
    font-size: 0.85rem;
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .st-m-meta {
    font-size: 0.7rem;
    color: var(--color-text-muted);
  }
  .st-m-points {
    display: flex;
    align-items: baseline;
    gap: 3px;
    flex-shrink: 0;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    background: var(--color-surface-subtle);
    padding: 3px 8px;
    border-radius: 7px;
  }
  .st-m-points strong {
    font-size: 0.88rem;
    color: var(--color-text);
  }
  .st-m-points small {
    font-size: 0.68rem;
    color: var(--color-text-muted);
  }
}
</style>