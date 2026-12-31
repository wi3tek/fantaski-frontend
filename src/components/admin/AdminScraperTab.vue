<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { API_BASE_URL } from '@/api/client'
import { useI18n } from '@/i18n'
import AppSelect, { type AppSelectOption } from '@/components/AppSelect.vue'
import { buildFisSeasonOptions, getCurrentFisSeason } from '@/utils/season'
import { getAdminHeaders, type AdminTabKey } from './adminShared'
import { useAdminBackgroundJobs } from './useAdminBackgroundJobs'

const emit = defineEmits<{
  (e: 'switch-tab', tab: AdminTabKey): void
}>()

const { t, formatCategory } = useI18n()

const {
  isScraping,
  isStoppingScraper,
  scrapeStatus,
  scrapeMessage,
  scrapeResult,
  loadScrapeStatus,
  startScrapePolling,
  triggerStopScraper,

  weatherStatus,
  isEnrichingWeather,
  isLoadingWeatherStatus,
  weatherMessage,
  loadWeatherStatus,
  startWeatherPolling,
  triggerStopWeatherEnrichment,

  nightlyStatus,
  isNightlyScraping,
  isStoppingNightly,
  isLoadingNightlyStatus,
  nightlyMessage,
  loadNightlyStatus,
  startNightlyPolling,
  triggerStopNightlyScrape,

  seasonsRefreshTick,
} = useAdminBackgroundJobs()

// --- Stan Konfiguracji ---
const availableCategories = ref<Record<string, any>>({})
const currentFisSeason = getCurrentFisSeason()
const currentFisSeasonNum = Number(currentFisSeason)
const availableSeasons = computed(() => buildFisSeasonOptions(31))

// --- Stan Formularza Sesji ---
const selectedCategories = ref<string[]>([])
const selectedSeasons = ref<string[]>([currentFisSeason])
const scrapeMode = ref('IND')

const scrapeModeOptions = computed<AppSelectOption[]>(() => [
  { value: 'IND', label: t('admin.modeInd') },
  { value: 'TEAM', label: t('admin.modeTeamSoon'), disabled: true },
])

const weatherTargetOptions = computed<AppSelectOption[]>(() => [
  { value: 'all', label: t('admin.targetAll') },
  { value: 'dev', label: t('admin.targetDev') },
  { value: 'test', label: t('admin.targetTest') },
])

// --- Stan Wgranych Sezonów w Bazie ---
const seasonsSummary = ref<any[]>([])
const isLoadingSeasonsSummary = ref(false)

const totalMissingAcrossDb = computed(() =>
  seasonsSummary.value.reduce((acc, s) => acc + (s.missing_sessions || 0), 0),
)
const totalFailed429AcrossDb = computed(() =>
  seasonsSummary.value.reduce((acc, s) => acc + (s.failed_429_sessions || 0), 0),
)

const loadConfig = async () => {
  try {
    const res = await fetch(`${API_BASE_URL}/admin/config`, { headers: getAdminHeaders() })
    if (res.ok) {
      const data = await res.json()
      availableCategories.value = data.categories || {}
    }
  } catch (e) {
    console.error('Błąd ładowania configu', e)
  }
}

const loadSeasonsSummary = async () => {
  isLoadingSeasonsSummary.value = true
  try {
    const res = await fetch(`${API_BASE_URL}/admin/seasons-summary`, {
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      const data = await res.json()
      seasonsSummary.value = data.seasons || []
    }
  } catch (e) {
    console.error('Błąd ładowania podsumowania sezonów', e)
  } finally {
    isLoadingSeasonsSummary.value = false
  }
}

const getSeasonStatus = (seasonStr: string) =>
  seasonsSummary.value.find((s) => s.season === seasonStr)

const quickSelectSeason = (seasonStr: string) => {
  if (!selectedSeasons.value.includes(seasonStr)) {
    selectedSeasons.value = [seasonStr]
  }
  const sData = getSeasonStatus(seasonStr)
  if (sData && sData.categories && sData.categories.length > 0) {
    selectedCategories.value = sData.categories.map((c: any) => c.category_code)
  }
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

// --- Stan Optymalizacji i Brakujących Zawodów ---
const onlyMissing = ref(true)
const showMissingModal = ref(false)
const isLoadingMissing = ref(false)
const selectedMissingSeason = ref<string>('')
const missingSeasonData = ref<any>(null)

const openMissingDetails = async (seasonStr: string) => {
  selectedMissingSeason.value = seasonStr
  showMissingModal.value = true
  isLoadingMissing.value = true
  missingSeasonData.value = null
  try {
    const res = await fetch(`${API_BASE_URL}/admin/seasons-summary/${seasonStr}/missing`, {
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      missingSeasonData.value = await res.json()
    }
  } catch (e) {
    console.error('Błąd pobierania szczegółów brakujących zawodów', e)
  } finally {
    isLoadingMissing.value = false
  }
}

const closeMissingDetails = () => {
  showMissingModal.value = false
  missingSeasonData.value = null
}

const scrapeMissingSeason = async (seasonStr: string, only429 = false) => {
  closeMissingDetails()
  window.scrollTo({ top: 0, behavior: 'smooth' })
  await triggerRetryMissing(seasonStr, only429)
}

// Stan Dropdownów
const showCategoryDropdown = ref(false)
const showSeasonDropdown = ref(false)

const closeDropdowns = () => {
  showCategoryDropdown.value = false
  showSeasonDropdown.value = false
}

const selectAllCategories = () => {
  selectedCategories.value = Object.keys(availableCategories.value)
}
const clearCategories = () => {
  selectedCategories.value = []
}
const selectAllSeasons = () => {
  selectedSeasons.value = [...availableSeasons.value]
}
const clearSeasons = () => {
  selectedSeasons.value = []
}

// --- Stan Wzbogacania Pogodą ---
const weatherTarget = ref<'all' | 'dev' | 'test'>('all')
const weatherForce = ref(false)

// --- Stan Nocnego Scrapowania ---
const maxSelectableSeason = currentFisSeasonNum
const nightlyDelaySeconds = ref(1.8)
const nightlySeasonFrom = ref<number>(2020)
const nightlySeasonTo = ref<number>(maxSelectableSeason)
const nightlyCategories = ref<string[]>(['WC', 'GP', 'COC', 'FC'])

const allScraperCatOptions = [
  { code: 'WC' },
  { code: 'OWG' },
  { code: 'WSC' },
  { code: 'SFWC' },
  { code: 'GP' },
  { code: 'COC' },
  { code: 'FC' },
  { code: 'WJC' },
  { code: 'FESA' },
]

const toggleNightlyCategory = (code: string) => {
  const idx = nightlyCategories.value.indexOf(code)
  if (idx > -1) nightlyCategories.value.splice(idx, 1)
  else nightlyCategories.value.push(code)
}

const applyNightlyPreset = (fromYear: number, toYear: number, cats: string[]) => {
  nightlySeasonFrom.value = fromYear
  nightlySeasonTo.value = toYear
  nightlyCategories.value = [...cats]
}

const runScraper = async () => {
  if (selectedCategories.value.length === 0 || selectedSeasons.value.length === 0) {
    return alert(t('admin.alertSelectSeasonCat'))
  }
  scrapeResult.value = null
  scrapeMessage.value = null
  try {
    const res = await fetch(`${API_BASE_URL}/admin/refresh-results/start`, {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify({
        seasons: selectedSeasons.value,
        categories: selectedCategories.value,
        mode: scrapeMode.value,
        only_missing: onlyMissing.value,
      }),
    })
    const data = await res.json()
    if (res.ok) {
      isScraping.value = true
      scrapeMessage.value = data.message || t('admin.msgScrapeStarted')
      await loadScrapeStatus()
      startScrapePolling()
    } else {
      alert(t('admin.errPrefix', { msg: data.detail || t('admin.errScrapeStart') }))
    }
  } catch (e: any) {
    console.error(e)
    alert(t('admin.errNetwork', { msg: e.message }))
  }
}

const triggerRetryMissing = async (seasonStr: string | null = null, only429 = false) => {
  scrapeResult.value = null
  scrapeMessage.value = null
  try {
    const res = await fetch(`${API_BASE_URL}/admin/retry-missing/start`, {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify({
        season: seasonStr,
        only_429: only429,
      }),
    })
    const data = await res.json()
    if (res.ok) {
      isScraping.value = true
      scrapeMessage.value = data.message || t('admin.msgRetryStarted')
      await loadScrapeStatus()
      startScrapePolling()
    } else {
      alert(t('admin.errPrefix', { msg: data.detail || t('admin.errRetryStart') }))
    }
  } catch (e: any) {
    console.error(e)
    alert(t('admin.errNetwork', { msg: e.message }))
  }
}

const triggerStartWeatherEnrichment = async () => {
  weatherMessage.value = null
  try {
    const res = await fetch(`${API_BASE_URL}/admin/enrich-weather/start`, {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify({
        target: weatherTarget.value,
        force: weatherForce.value,
      }),
    })
    const data = await res.json()
    if (res.ok) {
      isEnrichingWeather.value = true
      weatherMessage.value = data.message || t('admin.msgWeatherStarted')
      startWeatherPolling()
    } else {
      alert(t('admin.errPrefix', { msg: data.detail || t('admin.errWeatherStart') }))
    }
  } catch (e: any) {
    alert(t('admin.errNetwork', { msg: e.message }))
  }
}

const triggerStartNightlyScrape = async () => {
  const lo = Math.min(nightlySeasonFrom.value, nightlySeasonTo.value)
  const hi = Math.max(nightlySeasonFrom.value, nightlySeasonTo.value)
  if (nightlyCategories.value.length === 0) {
    return alert(t('admin.alertNightlyNoCat'))
  }
  const seasonsRange: string[] = []
  for (let y = hi; y >= lo; y--) {
    seasonsRange.push(String(y))
  }

  if (
    !confirm(
      t('admin.confirmNightly', {
        lo,
        hi,
        years: seasonsRange.length,
        cats: nightlyCategories.value.join(', '),
      }),
    )
  ) {
    return
  }
  nightlyMessage.value = null
  try {
    const res = await fetch(`${API_BASE_URL}/admin/nightly-scrape/start`, {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify({
        seasons: seasonsRange,
        categories: nightlyCategories.value,
        delay_seconds: Number(nightlyDelaySeconds.value) || 1.8,
        mode: 'IND',
      }),
    })
    const data = await res.json()
    if (res.ok) {
      isNightlyScraping.value = true
      nightlyMessage.value = data.message || t('admin.msgNightlyStarted')
      startNightlyPolling()
    } else {
      alert(t('admin.errPrefix', { msg: data.detail || t('admin.errNightlyStart') }))
    }
  } catch (e: any) {
    alert(t('admin.errNetwork', { msg: e.message }))
  }
}

watch(seasonsRefreshTick, () => {
  loadSeasonsSummary()
})

onMounted(() => {
  loadConfig()
  loadSeasonsSummary()
  loadScrapeStatus()
  loadWeatherStatus()
  loadNightlyStatus()
})
</script>

<template>
  <div class="tab-content">
    <div
      v-if="showCategoryDropdown || showSeasonDropdown"
      class="dropdown-overlay"
      @click="closeDropdowns"
    ></div>

    <div class="admin-card">
      <div class="admin-card-header">
        <div>
          <h3>{{ t('admin.scraperTitle') }}</h3>
          <p class="subtitle">{{ t('admin.scraperSub') }}</p>
        </div>
      </div>

      <div class="filter-row">
        <div class="filter-section">
          <label class="field-label">{{ t('admin.categoriesLabel') }}</label>
          <div class="custom-dropdown">
            <button
              type="button"
              class="dropdown-toggle"
              @click="showCategoryDropdown = !showCategoryDropdown; showSeasonDropdown = false"
            >
              <span>{{ selectedCategories.length > 0 ? t('admin.selectedCount', { count: selectedCategories.length }) : t('admin.chooseCategories') }}</span>
              <span class="arrow">▼</span>
            </button>
            <div v-if="showCategoryDropdown" class="dropdown-menu">
              <div class="dropdown-actions-row">
                <button type="button" @click="selectAllCategories" class="btn-text-sm">{{ t('admin.selectAll') }}</button>
                <button type="button" @click="clearCategories" class="btn-text-sm">{{ t('admin.clear') }}</button>
              </div>
              <label v-for="(_info, code) in availableCategories" :key="code" class="dropdown-item">
                <input type="checkbox" :value="code" v-model="selectedCategories" />
                <span>{{ formatCategory(String(code)) }} ({{ code }})</span>
              </label>
            </div>
          </div>
        </div>

        <div class="filter-section">
          <label class="field-label">{{ t('admin.seasonsLabel') }}</label>
          <div class="custom-dropdown">
            <button
              type="button"
              class="dropdown-toggle"
              @click="showSeasonDropdown = !showSeasonDropdown; showCategoryDropdown = false"
            >
              <span>{{ selectedSeasons.length > 0 ? t('admin.selectedCount', { count: selectedSeasons.length }) : t('admin.chooseSeasons') }}</span>
              <span class="arrow">▼</span>
            </button>
            <div v-if="showSeasonDropdown" class="dropdown-menu">
              <div class="dropdown-actions-row">
                <button type="button" @click="selectAllSeasons" class="btn-text-sm">{{ t('admin.selectAll') }}</button>
                <button type="button" @click="clearSeasons" class="btn-text-sm">{{ t('admin.clear') }}</button>
              </div>
              <label v-for="year in availableSeasons" :key="year" class="dropdown-item dropdown-season-item">
                <div class="season-checkbox-label">
                  <input type="checkbox" :value="year" v-model="selectedSeasons" />
                  <span>{{ year }}</span>
                </div>
                <span
                  v-if="getSeasonStatus(year)"
                  class="season-pill-mini"
                  :class="`pill-${getSeasonStatus(year).status.toLowerCase()}`"
                >
                  {{ getSeasonStatus(year).status === 'COMPLETE' ? t('admin.statusComplete') : (getSeasonStatus(year).status === 'PARTIAL' ? `⚠️ ${getSeasonStatus(year).completeness_pct}% (${getSeasonStatus(year).sessions_with_results}/${getSeasonStatus(year).total_sessions})` : t('admin.statusEmpty')) }}
                </span>
                <span v-else class="season-pill-mini pill-empty">{{ t('admin.statusNone') }}</span>
              </label>
            </div>
          </div>
        </div>

        <div class="filter-section">
          <label class="field-label">{{ t('admin.modeLabel') }}</label>
          <AppSelect
            v-model="scrapeMode"
            :title="t('admin.modeLabel')"
            :options="scrapeModeOptions"
          />
        </div>

        <div class="filter-section checkbox-filter-section">
          <label class="field-label">{{ t('admin.optLabel') }}</label>
          <label class="checkbox-control-box" :title="t('admin.onlyMissingTitle')">
            <input type="checkbox" v-model="onlyMissing" />
            <div class="checkbox-control-text">
              <strong>{{ t('admin.onlyMissing') }}</strong>
              <span class="help-desc">{{ t('admin.onlyMissingDesc') }}</span>
            </div>
          </label>
        </div>
      </div>

      <div class="action-footer scraper-action-footer">
        <button v-if="!isScraping" type="button" @click="runScraper" class="btn-primary" :disabled="isNightlyScraping">
          {{ t('admin.runScraper') }}
        </button>
        <button
          v-else
          type="button"
          @click="triggerStopScraper"
          class="btn-danger"
          :disabled="scrapeStatus?.stop_requested || isStoppingScraper"
        >
          <span>⏹️</span> {{ (scrapeStatus?.stop_requested || isStoppingScraper) ? t('admin.stopping') : t('admin.stopScraper').replace('⏹️ ', '') }}
        </button>
        <span
          class="status-pill-indicator"
          :class="isScraping ? 'pill-running' : 'pill-idle'"
        >
          <span class="status-dot"></span>
          {{ isScraping ? ((scrapeStatus?.stop_requested || isStoppingScraper) ? t('admin.stopping') : t('admin.statusRunningScrape')) : t('admin.statusReady') }}
        </span>
      </div>

      <div v-if="scrapeMessage && !isScraping" class="feedback-banner mt-3">
        <span>ℹ️</span> {{ scrapeMessage }}
      </div>

      <!-- PASEK POSTĘPU SCRAPERA NA ŻYWO -->
      <div
        v-if="scrapeStatus && (isScraping || scrapeStatus.total_combinations > 0 || scrapeStatus.races_total > 0)"
        class="live-progress-box mt-4"
      >
        <div class="progress-header">
          <div class="progress-title">
            <span>{{ scrapeStatus.job_type === 'retry_missing' ? t('admin.progressRetryTitle') : t('admin.progressScrapeTitle') }}</span>
            <strong v-if="scrapeStatus.current_season">
              {{ t('admin.seasonPrefix', { season: scrapeStatus.current_season }) }}
              <template v-if="scrapeStatus.current_category">({{ scrapeStatus.current_category }})</template>
            </strong>
            <span v-if="scrapeStatus.current_item && isScraping" class="current-item-text">
              • {{ scrapeStatus.current_item }}
            </span>
            <span v-else-if="!isScraping" class="current-item-text text-green font-semibold">
              • {{ scrapeStatus.current_item || t('admin.doneOk') }}
            </span>
          </div>
          <div class="progress-stat">
            <template v-if="scrapeStatus.job_type === 'retry_missing' && scrapeStatus.races_total > 0">
              {{ t('admin.sessionsSuffix', { done: scrapeStatus.races_done, total: scrapeStatus.races_total, pct: scrapeStatus.percent_complete }) }}
            </template>
            <template v-else-if="scrapeStatus.events_total > 0">
              <template v-if="isScraping">
                {{ t('admin.comboEventProgress', { combo: scrapeStatus.combination_index, totalCombos: scrapeStatus.total_combinations, ev: scrapeStatus.events_done, totalEv: scrapeStatus.events_total, pct: scrapeStatus.percent_complete }) }}
              </template>
              <template v-else>
                {{ t('admin.combosDone', { totalCombos: scrapeStatus.total_combinations, totalEv: scrapeStatus.events_total }) }}
              </template>
            </template>
            <template v-else>
              {{ t('admin.combosProgress', { combo: scrapeStatus.combination_index, totalCombos: scrapeStatus.total_combinations, pct: scrapeStatus.percent_complete }) }}
            </template>
          </div>
        </div>

        <div class="progress-bar-bg mb-3">
          <div
            class="progress-bar-fill"
            :class="isScraping ? 'fill-running' : 'fill-complete'"
            :style="{ width: `${scrapeStatus.percent_complete || 0}%` }"
          ></div>
        </div>

        <div class="live-metrics-grid">
          <div class="live-metric-card">
            <span class="metric-label">{{ t('admin.metricNewUpdated') }}</span>
            <strong class="metric-value text-green">
              {{ (scrapeStatus.inserted ?? scrapeStatus.stats?.inserted ?? 0) + (scrapeStatus.recovered_missing ?? scrapeStatus.stats?.recovered_missing ?? 0) }}
              <span v-if="isScraping && (scrapeStatus.inserted || 0) === 0 && (scrapeStatus.races_done || 0) > 0" class="text-xs text-muted font-normal">
                {{ t('admin.inBuffer', { count: scrapeStatus.races_done }) }}
              </span>
            </strong>
          </div>
          <div class="live-metric-card">
            <span class="metric-label">{{ t('admin.metricSkippedComplete') }}</span>
            <strong class="metric-value text-cyan">
              {{ (scrapeStatus.skipped_complete ?? scrapeStatus.stats?.skipped_complete ?? 0) + (scrapeStatus.unchanged ?? scrapeStatus.stats?.unchanged ?? 0) }}
            </strong>
          </div>
          <div class="live-metric-card">
            <span class="metric-label">{{ t('admin.tabReview') }}</span>
            <strong class="metric-value text-blue">{{ scrapeStatus.sent_to_review ?? scrapeStatus.stats?.sent_to_review ?? 0 }}</strong>
          </div>
          <div class="live-metric-card" v-if="(scrapeStatus.failed_429 ?? scrapeStatus.stats?.failed_429 ?? 0) > 0">
            <span class="metric-label">{{ t('admin.metricErrors429') }}</span>
            <strong class="metric-value text-red">🚦 {{ scrapeStatus.failed_429 ?? scrapeStatus.stats?.failed_429 }}</strong>
          </div>
          <div class="live-metric-card">
            <span class="metric-label">{{ t('admin.metricDuration') }}</span>
            <strong class="metric-value">
              {{ Math.floor((scrapeStatus.elapsed_seconds || 0) / 60) }}m {{ (scrapeStatus.elapsed_seconds || 0) % 60 }}s
            </strong>
          </div>
        </div>
      </div>

      <div v-if="scrapeResult && !isScraping" class="results-box">
        <h4>{{ t('admin.reportTitle') }}</h4>
        <ul class="stats-list">
          <li>{{ t('admin.repCombos') }} <span>{{ scrapeResult.combinations_processed || scrapeStatus?.total_combinations }}</span></li>
          <li>{{ t('admin.repInserted') }} <span class="text-green">{{ scrapeResult.inserted || 0 }}</span></li>
          <li>{{ t('admin.repRecovered') }} <span class="text-cyan">{{ scrapeResult.recovered_missing || 0 }}</span></li>
          <li>{{ t('admin.repSkipped') }} <span class="text-cyan">{{ (scrapeResult.skipped_complete || 0) + (scrapeResult.unchanged || 0) }}</span></li>
          <li>{{ t('admin.repReview') }} <span class="text-yellow">{{ scrapeResult.sent_to_review || 0 }}</span></li>
          <li v-if="scrapeResult.failed_429 > 0">{{ t('admin.repErrors429') }} <span class="text-red">{{ scrapeResult.failed_429 }}</span></li>
        </ul>
        <div class="nn-retrain-hint-inline">
          <span>🧠 <strong>{{ t('admin.aiHintPrefix') }}</strong> {{ t('admin.aiHintText') }}</span>
          <button type="button" class="btn-link-neural" @click="emit('switch-tab', 'neural')">
            {{ t('admin.aiHintBtn') }}
          </button>
        </div>
      </div>

      <!-- PODSUMOWANIE BAZY DANYCH: SEZONY I KOMPLETNOŚĆ -->
      <div class="seasons-database-section">
        <div class="seasons-header-row">
          <div>
            <h4 class="seasons-summary-title">{{ t('admin.dbStateTitle') }}</h4>
            <p class="seasons-summary-subtitle">
              {{ t('admin.dbStateSub') }}
            </p>
          </div>
          <div class="seasons-header-actions">
            <button
              v-if="isScraping"
              type="button"
              class="btn-danger btn-header-stop"
              @click="triggerStopScraper"
              :disabled="scrapeStatus?.stop_requested || isStoppingScraper"
              :title="t('admin.stopTaskTitle')"
            >
              ⏹️ {{ (scrapeStatus?.stop_requested || isStoppingScraper) ? t('admin.stopping') : t('admin.stopTask') }}
            </button>
            <button
              v-if="totalFailed429AcrossDb > 0"
              type="button"
              class="btn-resume-429"
              @click="triggerRetryMissing(null, true)"
              :disabled="isScraping"
              :title="t('admin.resume429Title')"
            >
              {{ t('admin.resume429', { count: totalFailed429AcrossDb }) }}
            </button>
            <button
              v-if="totalMissingAcrossDb > 0"
              type="button"
              class="btn-fetch-missing-header"
              @click="triggerRetryMissing(null, false)"
              :disabled="isScraping"
              :title="t('admin.fetchMissingAllTitle')"
            >
              {{ t('admin.fetchMissingAll', { count: totalMissingAcrossDb }) }}
            </button>
            <button
              type="button"
              class="btn-refresh-summary"
              @click="loadSeasonsSummary"
              :disabled="isLoadingSeasonsSummary"
            >
              <span :class="{ spinning: isLoadingSeasonsSummary }">🔄</span> {{ t('admin.refreshDb').replace('🔄 ', '') }}
            </button>
          </div>
        </div>

        <div v-if="isLoadingSeasonsSummary" class="seasons-loading">
          {{ t('admin.loadingSeasons') }}
        </div>
        <div v-else-if="seasonsSummary.length === 0" class="seasons-empty">
          {{ t('admin.emptySeasons') }}
        </div>
        <div v-else class="seasons-grid">
          <div
            v-for="s in seasonsSummary"
            :key="s.season"
            class="season-card"
            :class="`border-${s.status.toLowerCase()}`"
          >
            <div class="season-card-header">
              <span class="season-year">{{ t('admin.seasonPrefix', { season: s.season }) }}</span>
              <span class="season-status-badge" :class="`badge-${s.status.toLowerCase()}`">
                {{ s.status === 'COMPLETE' ? t('admin.statusComplete') : (s.status === 'PARTIAL' ? t('admin.statusPartial') : t('admin.statusEmpty')) }}
              </span>
            </div>

            <div class="season-progress">
              <div class="progress-info">
                <span>{{ t('admin.seasonCompleteness') }}</span>
                <strong>{{ s.completeness_pct }}%</strong>
              </div>
              <div class="progress-bar-bg">
                <div
                  class="progress-bar-fill"
                  :class="`fill-${s.status.toLowerCase()}`"
                  :style="{ width: `${s.completeness_pct}%` }"
                ></div>
              </div>
              <div class="progress-stats-breakdown">
                <span class="stat-pill-sm pill-results" :title="t('admin.playedTitle')">
                  {{ t('admin.playedCount', { count: s.sessions_with_results }) }}
                </span>
                <span
                  v-if="s.cancelled_sessions > 0"
                  class="stat-pill-sm pill-cancelled"
                  :title="t('admin.cancelledTitle')"
                >
                  {{ t('admin.cancelledCount', { count: s.cancelled_sessions }) }}
                </span>
                <span
                  v-if="s.failed_429_sessions > 0"
                  class="stat-pill-sm pill-429"
                  :title="t('admin.err429Title')"
                >
                  {{ t('admin.err429Count', { count: s.failed_429_sessions }) }}
                </span>
                <span
                  v-if="s.missing_sessions > 0"
                  class="stat-pill-sm pill-missing"
                  :title="t('admin.missingTitle')"
                >
                  {{ t('admin.missingCount', { count: s.missing_sessions }) }}
                </span>
              </div>
            </div>

            <div class="season-details">
              <div class="season-detail-row">
                <span class="detail-label-inline">{{ t('admin.hillsPlaces') }}</span>
                <span class="detail-value">{{ t('admin.locationsCount', { count: s.unique_places_count }) }}</span>
              </div>
              <div class="season-categories-list">
                <span class="detail-label-inline">{{ t('admin.competitionsLabel') }}</span>
                <div class="cat-tags">
                  <span
                    v-for="cat in s.categories"
                    :key="cat.category_code"
                    class="cat-tag"
                    :title="t('admin.catTooltip', { code: cat.category_code, done: cat.sessions_with_results, total: cat.total_sessions })"
                  >
                    {{ formatCategory(cat.category_code) }}
                    <small>({{ cat.sessions_with_results }}/{{ cat.total_sessions }})</small>
                  </span>
                </div>
              </div>
            </div>

            <div class="season-card-footer">
              <button
                v-if="s.missing_sessions > 0"
                type="button"
                class="btn-fetch-missing"
                @click="scrapeMissingSeason(s.season)"
                :disabled="isScraping"
                :title="t('admin.fetchMissingSeasonTitle')"
              >
                {{ t('admin.fetchMissingSeason', { count: s.missing_sessions }) }}
              </button>
              <div class="footer-btn-group">
                <button
                  type="button"
                  class="btn-view-details"
                  @click="openMissingDetails(s.season)"
                  :title="t('admin.detailsTitle')"
                >
                  {{ t('admin.detailsCount', { count: (s.cancelled_sessions || 0) + (s.missing_sessions || 0) }) }}
                </button>
                <button
                  type="button"
                  class="btn-quick-select"
                  @click="quickSelectSeason(s.season)"
                  :title="t('admin.chooseBtnTitle')"
                >
                  {{ t('admin.chooseBtn') }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- MODAL: SZCZEGÓŁY BRAKUJĄCYCH I ODWOŁANYCH ZAWODÓW -->
    <div v-if="showMissingModal" class="modal-overlay" @click.self="closeMissingDetails">
      <div class="modal-card">
        <div class="modal-header">
          <div>
            <h3 class="modal-title">{{ t('admin.modalTitle', { season: selectedMissingSeason }) }}</h3>
            <p class="modal-subtitle">{{ t('admin.modalSub') }}</p>
          </div>
          <button type="button" class="btn-modal-close" @click="closeMissingDetails">✕</button>
        </div>

        <div v-if="isLoadingMissing" class="modal-loading">
          <span class="spinning">🔄</span> {{ t('admin.modalLoading') }}
        </div>

        <div v-else-if="missingSeasonData" class="modal-body">
          <div class="missing-summary-banner">
            <div class="summary-pill pill-success">
              <span>{{ t('admin.sumPlayed') }}</span>
              <strong>{{ getSeasonStatus(selectedMissingSeason)?.sessions_with_results || 0 }}</strong>
            </div>
            <div class="summary-pill pill-cancelled">
              <span>{{ t('admin.sumCancelled') }}</span>
              <strong>{{ missingSeasonData.cancelled_count }}</strong>
            </div>
            <div class="summary-pill pill-missing">
              <span>{{ t('admin.sumMissing') }}</span>
              <strong>{{ missingSeasonData.missing_count }}</strong>
            </div>
            <div v-if="missingSeasonData.failed_429_count > 0" class="summary-pill pill-429">
              <span>{{ t('admin.sum429') }}</span>
              <strong>{{ missingSeasonData.failed_429_count }}</strong>
            </div>
          </div>

          <!-- TABELA 1: BRAKUJĄCE W BAZIE -->
          <div v-if="missingSeasonData.missing_sessions && missingSeasonData.missing_sessions.length > 0" class="missing-section">
            <div class="section-title-row">
              <h4 class="text-missing">{{ t('admin.secMissingTitle') }}</h4>
              <button
                type="button"
                class="btn-primary-sm"
                @click="scrapeMissingSeason(selectedMissingSeason)"
                :disabled="isScraping"
              >
                {{ t('admin.fetchTheseMissing') }}
              </button>
            </div>
            <div class="sj-table-wrap">
              <table class="sj-table density-compact admin-missing-table">
                <thead>
                  <tr>
                    <th>{{ t('admin.thDate') }}</th>
                    <th>{{ t('admin.thPlace') }}</th>
                    <th>{{ t('admin.thCompName') }}</th>
                    <th class="sj-center">{{ t('admin.thCategory') }}</th>
                    <th class="sj-center">{{ t('admin.thHill') }}</th>
                    <th class="sj-center">{{ t('admin.thStatus') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="item in missingSeasonData.missing_sessions" :key="item.id">
                    <td class="col-date-nowrap">{{ item.date }} <small v-if="item.time" class="text-muted">{{ item.time }}</small></td>
                    <td><strong>{{ item.place }}</strong></td>
                    <td>{{ item.title }}</td>
                    <td class="sj-center"><span class="sj-micro-tag">{{ item.category_code }}</span></td>
                    <td class="sj-center">{{ item.hill_size ? `${item.hill_unit}${item.hill_size}` : '—' }}</td>
                    <td class="sj-center">
                      <span :class="item.status === 'FAILED_429' ? 'badge-status-429' : 'badge-status-missing'">
                        {{ item.status === 'FAILED_429' ? '🚦 ' : '⚠️ ' }}{{ item.status_label }}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <!-- TABELA 2: ODWOŁANE PRZEZ JURY -->
          <div v-if="missingSeasonData.cancelled_sessions && missingSeasonData.cancelled_sessions.length > 0" class="missing-section">
            <h4 class="text-cancelled">{{ t('admin.secCancelledTitle') }}</h4>
            <p class="section-desc">
              {{ t('admin.secCancelledDesc') }}
            </p>
            <div class="sj-table-wrap">
              <table class="sj-table density-compact admin-missing-table">
                <thead>
                  <tr>
                    <th>{{ t('admin.thDate') }}</th>
                    <th>{{ t('admin.thPlace') }}</th>
                    <th>{{ t('admin.thCompName') }}</th>
                    <th class="sj-center">{{ t('admin.thCategory') }}</th>
                    <th class="sj-center">{{ t('admin.thHill') }}</th>
                    <th class="sj-center">{{ t('admin.thStatus') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="item in missingSeasonData.cancelled_sessions" :key="item.id">
                    <td class="col-date-nowrap">{{ item.date }} <small v-if="item.time" class="text-muted">{{ item.time }}</small></td>
                    <td><strong>{{ item.place }}</strong></td>
                    <td>{{ item.title }}</td>
                    <td class="sj-center"><span class="sj-micro-tag">{{ item.category_code }}</span></td>
                    <td class="sj-center">{{ item.hill_size ? `${item.hill_unit}${item.hill_size}` : '—' }}</td>
                    <td class="sj-center"><span class="badge-status-cancelled">💨 {{ item.status_label }}</span></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div v-if="missingSeasonData.total_unresolved === 0" class="empty-state-card">
            <span class="text-2xl">🎉</span>
            <strong>{{ t('admin.completeSeasonTitle') }}</strong>
            <p>{{ t('admin.completeSeasonDesc', { season: selectedMissingSeason }) }}</p>
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn-secondary" @click="closeMissingDetails">{{ t('admin.closeBtn') }}</button>
        </div>
      </div>
    </div>

    <!-- KARTA: NOCNE POBIERANIE CAŁEJ BAZY (BATCH SCRAPE) -->
    <div class="admin-card mt-6">
      <div class="admin-card-header flex-between">
        <div>
          <h3>{{ t('admin.nightlyTitle') }}</h3>
          <p class="subtitle">
            {{ t('admin.nightlySub') }}
          </p>
        </div>
        <div class="header-badges">
          <span
            class="status-pill-indicator"
            :class="isNightlyScraping ? 'pill-running' : 'pill-idle'"
          >
            <span class="status-dot"></span>
            {{ isNightlyScraping ? t('admin.nightlyRunning') : t('admin.nightlyIdle') }}
          </span>
        </div>
      </div>

      <div class="info-alert-banner">
        <span class="alert-icon">⏱️</span>
        <div>
          <strong>{{ t('admin.nightlyWarnTitle') }}</strong>
          <p>
            {{ t('admin.nightlyWarnDesc') }}
          </p>
        </div>
      </div>

      <div v-if="nightlyMessage" class="feedback-banner">
        <span>ℹ️</span> {{ nightlyMessage }}
      </div>

      <div class="range-config-box">
        <div class="range-sliders-block">
          <div class="range-header-row">
            <label class="field-label">{{ t('admin.seasonRangeLabel') }}</label>
            <span class="range-badge font-mono">
              {{ Math.min(nightlySeasonFrom, nightlySeasonTo) }} – {{ Math.max(nightlySeasonFrom, nightlySeasonTo) }}
              {{ t('admin.yearsSuffix', { count: Math.abs(nightlySeasonTo - nightlySeasonFrom) + 1 }) }}
            </span>
          </div>
          <div class="dual-sliders-grid">
            <div class="slider-item">
              <span>{{ t('admin.fromSeason') }} <strong class="font-mono">{{ nightlySeasonFrom }}</strong></span>
              <input type="range" min="2000" :max="maxSelectableSeason" v-model.number="nightlySeasonFrom" :disabled="isNightlyScraping" class="styled-slider" />
            </div>
            <div class="slider-item">
              <span>{{ t('admin.toSeason') }} <strong class="font-mono">{{ nightlySeasonTo }}</strong></span>
              <input type="range" min="2000" :max="maxSelectableSeason" v-model.number="nightlySeasonTo" :disabled="isNightlyScraping" class="styled-slider" />
            </div>
          </div>
          <div class="range-presets-row">
            <button type="button" class="btn-preset-chip" :disabled="isNightlyScraping" @click="applyNightlyPreset(maxSelectableSeason - 1, maxSelectableSeason, ['WC', 'GP', 'COC'])">
              {{ t('admin.presetLast2') }}
            </button>
            <button type="button" class="btn-preset-chip" :disabled="isNightlyScraping" @click="applyNightlyPreset(2020, maxSelectableSeason, ['WC', 'GP', 'COC', 'FC'])">
              2020–{{ maxSelectableSeason }}
            </button>
            <button type="button" class="btn-preset-chip" :disabled="isNightlyScraping" @click="applyNightlyPreset(2000, maxSelectableSeason, ['WC', 'GP', 'COC', 'FC', 'OWG', 'WSC', 'SFWC'])">
              {{ t('admin.presetFullHistory', { max: maxSelectableSeason }) }}
            </button>
          </div>
        </div>

        <div class="categories-pills-block">
          <label class="field-label">{{ t('admin.catTypesLabel') }}</label>
          <div class="cat-pills-wrap">
            <button
              v-for="cat in allScraperCatOptions"
              :key="cat.code"
              type="button"
              class="cat-pill-toggle"
              :class="{ active: nightlyCategories.includes(cat.code) }"
              :disabled="isNightlyScraping"
              @click="toggleNightlyCategory(cat.code)"
            >
              {{ cat.code === 'FESA' ? 'FESA' : `${formatCategory(cat.code)} (${cat.code})` }}
            </button>
          </div>
        </div>
      </div>

      <div class="batch-controls-row">
        <div class="control-group">
          <label class="field-label">{{ t('admin.delayLabel') }}</label>
          <div class="input-with-hint">
            <input
              type="number"
              step="0.1"
              min="0.8"
              max="10.0"
              v-model.number="nightlyDelaySeconds"
              :disabled="isNightlyScraping"
              class="form-input-number"
            />
            <span class="hint-text">{{ t('admin.delayHint') }}</span>
          </div>
        </div>

        <div class="control-actions">
          <button
            v-if="!isNightlyScraping"
            type="button"
            @click="triggerStartNightlyScrape"
            class="btn-primary btn-nightly-start"
            :disabled="isScraping"
          >
            <span>🌙</span> {{ t('admin.nightlyStartBtn') }}
          </button>
          <button
            v-else
            type="button"
            @click="triggerStopNightlyScrape"
            class="btn-danger btn-nightly-stop"
            :disabled="nightlyStatus?.stop_requested || isStoppingNightly"
          >
            <span>⏹️</span> {{ (nightlyStatus?.stop_requested || isStoppingNightly) ? t('admin.stopping') : t('admin.nightlyStopBtn') }}
          </button>
          <button
            type="button"
            @click="loadNightlyStatus"
            :disabled="isLoadingNightlyStatus"
            class="btn-refresh-summary"
          >
            <span :class="{ spinning: isLoadingNightlyStatus }">🔄</span> {{ t('admin.refreshStateBtn') }}
          </button>
        </div>
      </div>

      <div v-if="nightlyStatus && (nightlyStatus.is_running || nightlyStatus.total_combinations > 0)" class="live-progress-box mt-4">
        <div class="progress-header">
          <div class="progress-title">
            <span>{{ t('admin.nightlyProgressTitle') }}</span>
            <strong v-if="nightlyStatus.current_season">
              {{ t('admin.seasonPrefix', { season: nightlyStatus.current_season }) }} ({{ nightlyStatus.current_category }})
            </strong>
            <strong v-else>{{ t('admin.waiting') }}</strong>
            <span v-if="nightlyStatus.current_item && isNightlyScraping" class="current-item-text">
              • {{ nightlyStatus.current_item }}
            </span>
            <span v-else-if="!isNightlyScraping && nightlyStatus.last_message" class="current-item-text text-green font-semibold">
              • {{ nightlyStatus.last_message }}
            </span>
          </div>
          <div class="progress-stat">
            {{ t('admin.combosProgress', { combo: nightlyStatus.progress_index, totalCombos: nightlyStatus.total_combinations, pct: nightlyStatus.percent_complete }) }}
          </div>
        </div>

        <div class="progress-bar-bg mb-3">
          <div
            class="progress-bar-fill"
            :class="isNightlyScraping ? 'fill-running' : 'fill-complete'"
            :style="{ width: `${nightlyStatus.percent_complete}%` }"
          ></div>
        </div>

        <div class="live-metrics-grid">
          <div class="live-metric-card">
            <span class="metric-label">{{ t('admin.nightlySavedNew') }}</span>
            <strong class="metric-value text-green">{{ nightlyStatus.inserted_sessions ?? 0 }}</strong>
          </div>
          <div class="live-metric-card">
            <span class="metric-label">{{ t('admin.nightlyUpdated') }}</span>
            <strong class="metric-value text-blue">{{ nightlyStatus.updated_sessions ?? 0 }}</strong>
          </div>
          <div class="live-metric-card">
            <span class="metric-label">{{ t('admin.nightlyUnchanged') }}</span>
            <strong class="metric-value">{{ nightlyStatus.unchanged_sessions ?? 0 }}</strong>
          </div>
          <div class="live-metric-card">
            <span class="metric-label">{{ t('admin.nightlyWeatherAttached') }}</span>
            <strong class="metric-value text-cyan">🌤️ {{ nightlyStatus.weather_attached_count ?? 0 }}</strong>
          </div>
          <div class="live-metric-card" v-if="nightlyStatus.failed_combinations > 0">
            <span class="metric-label">{{ t('admin.weatherApiErrors') }}</span>
            <strong class="metric-value text-red">{{ nightlyStatus.failed_combinations }}</strong>
          </div>
          <div class="live-metric-card">
            <span class="metric-label">{{ t('admin.metricDuration') }}</span>
            <strong class="metric-value">
              {{ Math.floor(nightlyStatus.elapsed_seconds / 60) }}m {{ nightlyStatus.elapsed_seconds % 60 }}s
            </strong>
          </div>
        </div>
      </div>
    </div>

    <!-- KARTA: WZBOGACANIE BAZY DANYMI POGODOWYMI -->
    <div class="admin-card mt-6">
      <div class="admin-card-header flex-between">
        <div>
          <h3>{{ t('admin.weatherTitle') }}</h3>
          <p class="subtitle">
            {{ t('admin.weatherSub') }}
          </p>
        </div>
        <div class="header-badges">
          <span
            class="status-pill-indicator"
            :class="isEnrichingWeather ? 'pill-running' : 'pill-idle'"
          >
            <span class="status-dot"></span>
            {{ isEnrichingWeather ? t('admin.weatherRunning') : t('admin.statusReady') }}
          </span>
        </div>
      </div>

      <div class="weather-coverage-section">
        <div class="coverage-grid">
          <div class="coverage-card">
            <div class="coverage-card-header">
              <span class="coverage-db-name">{{ t('admin.dbDevName') }}</span>
              <span class="coverage-badge" :class="weatherStatus?.dev?.coverage_pct >= 90 ? 'badge-complete' : 'badge-partial'">
                {{ weatherStatus?.dev?.coverage_pct || 0 }}%
              </span>
            </div>
            <div class="coverage-numbers">
              <strong>{{ weatherStatus?.dev?.with_weather || 0 }}</strong>
              <span>{{ t('admin.dbSessionsHaveWeather', { total: weatherStatus?.dev?.total_sessions || 0 }) }}</span>
            </div>
            <div class="progress-bar-bg">
              <div
                class="progress-bar-fill fill-complete"
                :style="{ width: `${weatherStatus?.dev?.coverage_pct || 0}%` }"
              ></div>
            </div>
          </div>

          <div class="coverage-card">
            <div class="coverage-card-header">
              <span class="coverage-db-name">{{ t('admin.dbTestName') }}</span>
              <span class="coverage-badge" :class="weatherStatus?.test?.coverage_pct >= 90 ? 'badge-complete' : 'badge-partial'">
                {{ weatherStatus?.test?.coverage_pct || 0 }}%
              </span>
            </div>
            <div class="coverage-numbers">
              <strong>{{ weatherStatus?.test?.with_weather || 0 }}</strong>
              <span>{{ t('admin.dbSessionsHaveWeather', { total: weatherStatus?.test?.total_sessions || 0 }) }}</span>
            </div>
            <div class="progress-bar-bg">
              <div
                class="progress-bar-fill fill-complete"
                :style="{ width: `${weatherStatus?.test?.coverage_pct || 0}%` }"
              ></div>
            </div>
          </div>

          <div class="coverage-card prod-note-card">
            <div class="coverage-card-header">
              <span class="coverage-db-name">{{ t('admin.dbProdName') }}</span>
              <span class="coverage-badge badge-prod">Auto-Enrich</span>
            </div>
            <p class="prod-note-text">
              {{ t('admin.dbProdNote') }}
            </p>
          </div>
        </div>
      </div>

      <div v-if="weatherMessage" class="feedback-banner mt-3">
        <span>ℹ️</span> {{ weatherMessage }}
      </div>

      <div class="enricher-controls-row mt-4">
        <div class="control-group">
          <label class="field-label">{{ t('admin.weatherTargetLabel') }}</label>
          <AppSelect
            v-model="weatherTarget"
            :disabled="isEnrichingWeather"
            :title="t('admin.weatherTargetLabel')"
            :options="weatherTargetOptions"
          />
        </div>

        <div class="control-group checkbox-group">
          <label class="custom-checkbox-label">
            <input type="checkbox" v-model="weatherForce" :disabled="isEnrichingWeather" />
            <span>{{ t('admin.weatherForceLabel') }}</span>
          </label>
        </div>

        <div class="control-actions">
          <button
            v-if="!isEnrichingWeather"
            type="button"
            @click="triggerStartWeatherEnrichment"
            class="btn-primary"
          >
            <span>🌤️</span> {{ t('admin.weatherStartBtn') }}
          </button>
          <button
            v-else
            type="button"
            @click="triggerStopWeatherEnrichment"
            class="btn-danger"
          >
            <span>⏹️</span> {{ t('admin.weatherStopBtn') }}
          </button>
          <button
            type="button"
            @click="loadWeatherStatus"
            :disabled="isLoadingWeatherStatus"
            class="btn-refresh-summary"
          >
            <span :class="{ spinning: isLoadingWeatherStatus }">🔄</span> {{ t('admin.refreshStateBtn') }}
          </button>
        </div>
      </div>

      <div v-if="weatherStatus?.status && weatherStatus.status.is_running" class="live-progress-box mt-4">
        <div class="progress-header">
          <div class="progress-title">
            <span>{{ t('admin.weatherProgressDb') }} <strong>{{ weatherStatus.status.db_name }}</strong>:</span>
            <span v-if="weatherStatus.status.current_item" class="current-item-text">
              {{ weatherStatus.status.current_item }}
            </span>
          </div>
          <div class="progress-stat">
            {{ t('admin.sessionsSuffix', { done: weatherStatus.status.processed_sessions, total: weatherStatus.status.total_sessions, pct: weatherStatus.status.percent_complete }) }}
          </div>
        </div>

        <div class="progress-bar-bg mb-3">
          <div
            class="progress-bar-fill fill-running"
            :style="{ width: `${weatherStatus.status.percent_complete}%` }"
          ></div>
        </div>

        <div class="live-metrics-grid">
          <div class="live-metric-card">
            <span class="metric-label">{{ t('admin.weatherUpdatedSessions') }}</span>
            <strong class="metric-value text-green">{{ weatherStatus.status.updated_sessions }}</strong>
          </div>
          <div class="live-metric-card" v-if="weatherStatus.status.failed_sessions > 0">
            <span class="metric-label">{{ t('admin.weatherApiErrors') }}</span>
            <strong class="metric-value text-red">{{ weatherStatus.status.failed_sessions }}</strong>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.custom-dropdown {
  position: relative;
  width: 100%;
}
.dropdown-overlay {
  position: fixed;
  inset: 0;
  z-index: 40;
}
.dropdown-toggle {
  width: 100%;
  padding: 8px 12px;
  background: var(--color-surface);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  cursor: pointer;
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.88rem;
  color: var(--color-text);
}
.dropdown-menu {
  position: absolute;
  top: 100%;
  left: 0;
  width: 100%;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  margin-top: 4px;
  box-shadow: var(--shadow-elevated);
  max-height: 250px;
  overflow-y: auto;
  z-index: 50;
}
.dropdown-actions-row {
  display: flex;
  justify-content: space-between;
  padding: 6px 10px;
  background: var(--color-surface-subtle);
  border-bottom: 1px solid var(--color-border-subtle);
}
.btn-text-sm {
  background: none;
  border: none;
  color: var(--color-primary);
  font-size: 0.78rem;
  cursor: pointer;
  padding: 2px 4px;
}
.btn-text-sm:hover {
  text-decoration: underline;
}
.dropdown-item {
  display: flex;
  align-items: center;
  padding: 8px 12px;
  cursor: pointer;
  border-bottom: 1px solid var(--color-border-subtle);
  font-size: 0.86rem;
}
.dropdown-item:hover {
  background: var(--color-surface-subtle);
}
.dropdown-item input {
  margin-right: 8px;
  width: 15px;
  height: 15px;
  cursor: pointer;
}
.dropdown-season-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.season-checkbox-label {
  display: flex;
  align-items: center;
}
.season-pill-mini {
  font-size: 0.72rem;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 4px;
  white-space: nowrap;
}
.pill-complete {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
}
.pill-partial {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}
.pill-empty {
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
  border: 1px solid var(--color-border);
}

.checkbox-filter-section {
  flex: 1 1 260px;
}
.checkbox-control-box {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  padding: 8px 12px;
  border-radius: var(--radius-md);
  cursor: pointer;
}
.checkbox-control-box input[type='checkbox'] {
  margin-top: 3px;
  width: 16px;
  height: 16px;
  accent-color: var(--color-primary);
  cursor: pointer;
}
.checkbox-control-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.checkbox-control-text strong {
  font-size: 0.86rem;
  color: var(--color-text);
}
.checkbox-control-text .help-desc {
  font-size: 0.76rem;
  color: var(--color-text-muted);
}

.nn-retrain-hint-inline {
  margin-top: 14px;
  padding: 10px 14px;
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  border-radius: var(--radius-sm);
  font-size: 0.84rem;
  color: var(--color-warning-text);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.btn-link-neural {
  background: var(--color-surface);
  border: 1px solid var(--color-warning-border);
  color: var(--color-warning-text);
  padding: 5px 10px;
  border-radius: var(--radius-sm);
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}
.btn-link-neural:hover {
  background: var(--color-surface-subtle);
}

/* Podsumowanie bazy sezonów */
.seasons-database-section {
  margin-top: 26px;
  padding-top: 20px;
  border-top: 1px solid var(--color-border-subtle);
}
.seasons-header-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 16px;
  gap: 14px;
}
.seasons-summary-title {
  margin: 0 0 4px 0;
  font-size: 1.05rem;
  font-weight: 700;
  color: var(--color-text);
}
.seasons-summary-subtitle {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 0.84rem;
}
.seasons-header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.btn-header-stop {
  padding: 6px 12px;
  font-size: 0.82rem;
}
.btn-resume-429 {
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  color: var(--color-warning-text);
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}
.btn-resume-429:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.btn-fetch-missing-header {
  background: var(--color-info-soft);
  border: 1px solid var(--color-info-border);
  color: var(--color-info-text);
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}
.btn-fetch-missing-header:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.seasons-loading,
.seasons-empty {
  padding: 20px;
  text-align: center;
  color: var(--color-text-muted);
  font-style: italic;
  background: var(--color-surface-subtle);
  border-radius: var(--radius-sm);
  border: 1px dashed var(--color-border);
}

.seasons-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(275px, 1fr));
  gap: 12px;
}
.season-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  box-shadow: var(--shadow-card);
  transition: transform 0.15s, box-shadow 0.15s;
}
.season-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-sm);
}
.season-card.border-complete {
  border-left: 4px solid var(--color-success);
}
.season-card.border-partial {
  border-left: 4px solid var(--color-warning);
}
.season-card.border-empty {
  border-left: 4px solid var(--color-text-muted);
}

.season-card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.season-year {
  font-weight: 700;
  font-size: 1.02rem;
  color: var(--color-text);
}
.season-status-badge {
  font-size: 0.74rem;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
}
.badge-complete {
  background: var(--color-success-soft);
  color: var(--color-success-text);
}
.badge-partial {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}
.badge-empty {
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
}

.season-progress {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.progress-info {
  display: flex;
  justify-content: space-between;
  font-size: 0.8rem;
  color: var(--color-text-muted);
}
.progress-stats-breakdown {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 6px;
}
.stat-pill-sm {
  font-size: 0.72rem;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
}
.stat-pill-sm.pill-results {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
}
.stat-pill-sm.pill-cancelled {
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
  border: 1px solid var(--color-border);
}
.stat-pill-sm.pill-missing {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border: 1px solid var(--color-danger-border);
}
.stat-pill-sm.pill-429,
.summary-pill.pill-429 {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}

.season-details {
  font-size: 0.8rem;
  color: var(--color-text-muted);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.season-detail-row {
  display: flex;
  justify-content: space-between;
}
.detail-label-inline {
  color: var(--color-text-muted);
  font-weight: 500;
}
.detail-value {
  font-weight: 600;
  color: var(--color-text-secondary);
}
.season-categories-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.cat-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.cat-tag {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 0.74rem;
  border: 1px solid var(--color-border-subtle);
}
.cat-tag small {
  color: var(--color-text-muted);
  margin-left: 2px;
}

.season-card-footer {
  margin-top: auto;
  padding-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.btn-fetch-missing {
  width: 100%;
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  color: var(--color-warning-text);
  font-size: 0.78rem;
  font-weight: 700;
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  cursor: pointer;
}
.footer-btn-group {
  display: flex;
  gap: 6px;
}
.btn-view-details {
  flex: 1;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  font-size: 0.76rem;
  font-weight: 600;
  padding: 6px 8px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  white-space: nowrap;
}
.btn-quick-select {
  background: var(--color-success-soft);
  border: 1px solid var(--color-success-border);
  color: var(--color-success-text);
  font-size: 0.76rem;
  font-weight: 600;
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  white-space: nowrap;
}

/* Modal brakujących / odwołanych */
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.65);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9999;
  padding: 16px;
}
.modal-card {
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-elevated);
  width: 100%;
  max-width: 900px;
  max-height: 86vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--color-border);
}
.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  padding: 15px 20px;
  background: var(--color-surface-subtle);
  border-bottom: 1px solid var(--color-border);
}
.modal-title {
  margin: 0;
  font-size: 1.1rem;
  font-weight: 700;
  color: var(--color-text);
}
.modal-subtitle {
  margin: 4px 0 0 0;
  font-size: 0.82rem;
  color: var(--color-text-muted);
}
.btn-modal-close {
  background: transparent;
  border: none;
  font-size: 1.2rem;
  color: var(--color-text-muted);
  cursor: pointer;
  padding: 4px 8px;
  border-radius: var(--radius-sm);
}
.btn-modal-close:hover {
  background: var(--color-border);
  color: var(--color-text);
}
.modal-loading {
  padding: 40px;
  text-align: center;
  color: var(--color-text-muted);
}
.modal-body {
  padding: 18px 20px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.missing-summary-banner {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 10px;
}
.summary-pill {
  padding: 10px 14px;
  border-radius: var(--radius-md);
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.84rem;
}
.summary-pill strong {
  font-size: 1.1rem;
}
.summary-pill.pill-success {
  background: var(--color-success-soft);
  border: 1px solid var(--color-success-border);
  color: var(--color-success-text);
}
.summary-pill.pill-cancelled {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
}
.summary-pill.pill-missing {
  background: var(--color-danger-soft);
  border: 1px solid var(--color-danger-border);
  color: var(--color-danger-text);
}
.missing-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.section-title-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.text-missing {
  margin: 0;
  font-size: 0.96rem;
  font-weight: 700;
  color: var(--color-danger-text);
}
.text-cancelled {
  margin: 0;
  font-size: 0.96rem;
  font-weight: 700;
  color: var(--color-text-secondary);
}
.section-desc {
  margin: 0;
  font-size: 0.82rem;
  color: var(--color-text-muted);
}
.btn-primary-sm {
  background: var(--color-primary);
  color: #ffffff;
  border: none;
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
}
.col-date-nowrap {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.badge-status-missing {
  display: inline-block;
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  font-weight: 600;
  font-size: 0.74rem;
  white-space: nowrap;
}
.badge-status-cancelled {
  display: inline-block;
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
  border: 1px solid var(--color-border);
  font-weight: 600;
  font-size: 0.74rem;
  white-space: nowrap;
}
.badge-status-429 {
  display: inline-block;
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  font-weight: 600;
  font-size: 0.74rem;
  white-space: nowrap;
}
.empty-state-card {
  padding: 28px;
  text-align: center;
  background: var(--color-success-soft);
  border: 1px dashed var(--color-success-border);
  border-radius: var(--radius-md);
  color: var(--color-success-text);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
.modal-footer {
  padding: 12px 20px;
  background: var(--color-surface-subtle);
  border-top: 1px solid var(--color-border);
  display: flex;
  justify-content: flex-end;
}

/* Nocne pobieranie i pogoda */
.info-alert-banner {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  background: var(--color-info-soft);
  border: 1px solid var(--color-info-border);
  border-left: 4px solid var(--color-primary);
  border-radius: var(--radius-sm);
  padding: 12px 15px;
  margin-bottom: 14px;
  color: var(--color-info-text);
  font-size: 0.84rem;
  line-height: 1.45;
}
.info-alert-banner p {
  margin: 4px 0 0 0;
}
.alert-icon {
  font-size: 1.3rem;
  line-height: 1;
}
.range-presets-row {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 10px;
}
.btn-preset-chip {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  color: var(--color-text-muted);
  font-size: 0.78rem;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: 999px;
  cursor: pointer;
}
.btn-preset-chip:hover:not(:disabled) {
  border-color: var(--color-primary);
  color: var(--color-primary);
}
.batch-controls-row,
.enricher-controls-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 14px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 14px 16px;
}
.control-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.control-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
  flex-wrap: wrap;
}
.input-with-hint {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.form-input-number {
  width: 130px;
  padding: 7px 10px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  font-size: 0.88rem;
  font-weight: 600;
  background: var(--color-surface);
  color: var(--color-text);
}
.hint-text {
  font-size: 0.72rem;
  color: var(--color-text-muted);
}
.custom-checkbox-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 0.85rem;
  color: var(--color-text-secondary);
  cursor: pointer;
  padding-bottom: 6px;
}
.btn-nightly-start {
  background: #4f46e5;
}
.btn-nightly-start:hover:not(:disabled) {
  background: #4338ca;
}

.weather-coverage-section {
  margin-top: 8px;
  margin-bottom: 14px;
}
.coverage-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
  gap: 12px;
}
.coverage-card {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 13px 15px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.coverage-card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.coverage-db-name {
  font-size: 0.84rem;
  font-weight: 600;
  color: var(--color-text);
}
.coverage-badge {
  font-size: 0.76rem;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 6px;
}
.coverage-badge.badge-complete {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
}
.coverage-badge.badge-partial {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}
.coverage-badge.badge-prod {
  background: var(--color-info-soft);
  color: var(--color-info-text);
  border: 1px solid var(--color-info-border);
}
.coverage-numbers {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 0.8rem;
  color: var(--color-text-muted);
}
.coverage-numbers strong {
  font-size: 1.2rem;
  color: var(--color-text);
}
.prod-note-card {
  background: var(--color-surface-subtle);
  border-color: var(--color-info-border);
}
.prod-note-text {
  margin: 0;
  font-size: 0.8rem;
  color: var(--color-text-secondary);
  line-height: 1.4;
}

@media (max-width: 768px) {
  .seasons-header-row,
  .batch-controls-row,
  .enricher-controls-row {
    flex-direction: column;
    align-items: stretch;
  }
  .seasons-header-actions,
  .control-actions {
    margin-left: 0;
    width: 100%;
    justify-content: flex-start;
  }
  .seasons-grid {
    grid-template-columns: 1fr;
  }
}
</style>
