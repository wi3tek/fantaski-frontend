<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { API_BASE_URL } from '@/api/client'
import { useI18n } from '@/i18n'
import { getCurrentFisSeason } from '@/utils/season'
import { getAdminHeaders } from './adminShared'
import { useAdminBackgroundJobs } from './useAdminBackgroundJobs'

const { t, formatCategory } = useI18n()

const {
  isPdfScraping,
  isStoppingPdf,
  pdfStatus,
  pdfMessage,
  pdfScrapeResult,
  loadPdfStatus,
  startPdfPolling,
  triggerStopPdfScraper,
} = useAdminBackgroundJobs()

const currentFisSeasonNum = Number(getCurrentFisSeason())
const maxSelectableSeason = currentFisSeasonNum
const pdfSeasonFrom = ref<number>(currentFisSeasonNum)
const pdfSeasonTo = ref<number>(maxSelectableSeason)
const pdfCategories = ref<string[]>(['WC', 'OWG', 'WSC', 'SFWC'])
const pdfForceReprocess = ref<boolean>(false)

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

const togglePdfCategory = (code: string) => {
  const idx = pdfCategories.value.indexOf(code)
  if (idx > -1) pdfCategories.value.splice(idx, 1)
  else pdfCategories.value.push(code)
}

const runPdfScraper = async () => {
  if (isPdfScraping.value) return
  pdfScrapeResult.value = null
  pdfMessage.value = null
  const lo = Math.min(pdfSeasonFrom.value, pdfSeasonTo.value)
  const hi = Math.max(pdfSeasonFrom.value, pdfSeasonTo.value)
  try {
    const res = await fetch(`${API_BASE_URL}/admin/refresh-trainings/start`, {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify({
        season_from: lo,
        season_to: hi,
        categories: pdfCategories.value.length > 0 ? pdfCategories.value : null,
        force_reprocess: pdfForceReprocess.value,
      }),
    })
    const data = await res.json()
    if (res.ok) {
      isPdfScraping.value = true
      pdfMessage.value = data.message || t('admin.msgPdfStarted')
      await loadPdfStatus()
      startPdfPolling()
    } else {
      alert(t('admin.errServer', { msg: data.detail || t('admin.unknownErr') }))
    }
  } catch (e) {
    console.error(e)
    alert(t('admin.errBackendConn'))
  }
}

// --- Stan dla DEBUGGERA PDF ---
const checkerForm = ref({ url: '', codex: '', race_id: '' })
const isCheckingPdf = ref(false)
const checkerResult = ref<any>(null)

const runPdfChecker = async () => {
  if (!checkerForm.value.url) return alert('Podaj URL!')
  isCheckingPdf.value = true
  checkerResult.value = null
  try {
    const res = await fetch(`${API_BASE_URL}/admin/refresh-trainings-checker`, {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify(checkerForm.value),
    })
    checkerResult.value = await res.json()
  } catch (e) {
    console.error(e)
  } finally {
    isCheckingPdf.value = false
  }
}

onMounted(() => {
  loadPdfStatus()
})
</script>

<template>
  <div class="tab-content">
    <div class="admin-card">
      <div class="admin-card-header">
        <div>
          <h3>{{ t('admin.pdfTitle') }}</h3>
          <p class="subtitle">
            {{ t('admin.pdfSub') }}
          </p>
        </div>
      </div>

      <div class="range-config-box">
        <div class="range-sliders-block">
          <div class="range-header-row">
            <label class="field-label">{{ t('admin.pdfRangeLabel') }}</label>
            <span class="range-badge font-mono">
              {{ Math.min(pdfSeasonFrom, pdfSeasonTo) }} – {{ Math.max(pdfSeasonFrom, pdfSeasonTo) }}
            </span>
          </div>
          <div class="dual-sliders-grid">
            <div class="slider-item">
              <span>{{ t('admin.fromSeason') }} <strong class="font-mono">{{ pdfSeasonFrom }}</strong></span>
              <input type="range" min="2000" :max="maxSelectableSeason" v-model.number="pdfSeasonFrom" :disabled="isPdfScraping" class="styled-slider" />
            </div>
            <div class="slider-item">
              <span>{{ t('admin.toSeason') }} <strong class="font-mono">{{ pdfSeasonTo }}</strong></span>
              <input type="range" min="2000" :max="maxSelectableSeason" v-model.number="pdfSeasonTo" :disabled="isPdfScraping" class="styled-slider" />
            </div>
          </div>
        </div>

        <div class="categories-pills-block">
          <label class="field-label">{{ t('admin.pdfCatTypesLabel') }}</label>
          <div class="cat-pills-wrap">
            <button
              v-for="cat in allScraperCatOptions"
              :key="cat.code"
              type="button"
              class="cat-pill-toggle"
              :class="{ active: pdfCategories.includes(cat.code) }"
              :disabled="isPdfScraping"
              @click="togglePdfCategory(cat.code)"
            >
              {{ cat.code === 'FESA' ? 'FESA' : `${formatCategory(cat.code)} (${cat.code})` }}
            </button>
          </div>
        </div>

        <label class="checkbox-control-card mt-2">
          <input type="checkbox" v-model="pdfForceReprocess" :disabled="isPdfScraping" />
          <div class="checkbox-control-text">
            <strong>{{ t('admin.pdfForceTitle') }}</strong>
            <span class="help-desc">{{ t('admin.pdfForceDesc') }}</span>
          </div>
        </label>
      </div>

      <div class="action-footer">
        <button v-if="!isPdfScraping" type="button" @click="runPdfScraper" class="btn-primary">
          <span>📄</span> {{ t('admin.pdfStartBtn') }}
        </button>
        <button
          v-else
          type="button"
          @click="triggerStopPdfScraper"
          class="btn-danger"
          :disabled="pdfStatus?.stop_requested || isStoppingPdf"
        >
          <span>⏹️</span> {{ (pdfStatus?.stop_requested || isStoppingPdf) ? t('admin.stopping') : t('admin.pdfStopBtn') }}
        </button>
        <button type="button" @click="loadPdfStatus" class="btn-refresh-summary">
          <span>🔄</span> {{ t('admin.refreshStateBtn') }}
        </button>
      </div>

      <div v-if="pdfMessage" class="info-alert mt-4">
        ℹ️ {{ pdfMessage }}
      </div>

      <!-- Postęp live dla ekstrakcji PDF -->
      <div v-if="pdfStatus && (pdfStatus.is_running || pdfStatus.total_files > 0)" class="live-progress-box mt-4">
        <div class="progress-header">
          <div class="progress-title">
            <span>{{ t('admin.pdfProgressTitle') }}</span>
            <span v-if="pdfStatus.current_item && isPdfScraping" class="current-item-text">
              • {{ pdfStatus.current_item }}
            </span>
            <span v-else-if="!isPdfScraping && pdfStatus.last_message" class="current-item-text text-green font-semibold">
              • {{ pdfStatus.last_message }}
            </span>
          </div>
          <div class="progress-stat font-mono">
            {{ t('admin.filesDone', { done: pdfStatus.files_done, total: pdfStatus.total_files, pct: pdfStatus.percent_complete }) }}
          </div>
        </div>

        <div class="progress-bar-bg mb-3">
          <div
            class="progress-bar-fill"
            :class="isPdfScraping ? 'fill-running' : 'fill-complete'"
            :style="{ width: `${pdfStatus.percent_complete || 0}%` }"
          ></div>
        </div>

        <div class="live-metrics-grid">
          <div class="live-metric-card">
            <span class="metric-label">{{ t('admin.pdfBatchSessions') }}</span>
            <strong class="metric-value text-blue font-mono">{{ pdfStatus.total_sessions ?? 0 }}</strong>
          </div>
          <div class="live-metric-card">
            <span class="metric-label">{{ t('admin.pdfToQuarantine') }}</span>
            <strong class="metric-value text-yellow font-mono">{{ pdfStatus.saved_to_review ?? 0 }}</strong>
          </div>
          <div class="live-metric-card">
            <span class="metric-label">{{ t('admin.nightlyUnchanged') }}</span>
            <strong class="metric-value font-mono">{{ pdfStatus.unchanged_files ?? 0 }}</strong>
          </div>
          <div class="live-metric-card" v-if="(pdfStatus.failed_files ?? 0) > 0">
            <span class="metric-label">{{ t('admin.pdfDownloadErrors') }}</span>
            <strong class="metric-value text-red font-mono">{{ pdfStatus.failed_files }}</strong>
          </div>
          <div class="live-metric-card">
            <span class="metric-label">{{ t('admin.metricDuration') }}</span>
            <strong class="metric-value font-mono">
              {{ Math.floor((pdfStatus.elapsed_seconds || 0) / 60) }}m {{ (pdfStatus.elapsed_seconds || 0) % 60 }}s
            </strong>
          </div>
        </div>
      </div>

      <div v-if="pdfScrapeResult" class="results-box">
        <div v-if="pdfScrapeResult.message" class="info-alert">
          ℹ️ {{ pdfScrapeResult.message }}
        </div>

        <div class="summary-stats-grid">
          <div class="summary-stat-card">
            <span class="stat-number text-yellow">{{ pdfScrapeResult.saved_to_review ?? 0 }}</span>
            <span class="stat-label">{{ t('admin.pdfRepQuarantine') }}</span>
          </div>
          <div class="summary-stat-card">
            <span class="stat-number text-muted">{{ pdfScrapeResult.unchanged_files ?? 0 }}</span>
            <span class="stat-label">{{ t('admin.pdfRepUnchanged') }}</span>
          </div>
          <div class="summary-stat-card">
            <span class="stat-number text-blue">{{ pdfScrapeResult.processed_sessions_in_batch ?? 0 }}</span>
            <span class="stat-label">{{ t('admin.pdfRepProcessed') }}</span>
          </div>
        </div>

        <div v-if="(pdfScrapeResult.errors || pdfScrapeResult.report)?.length > 0" class="report-error-card">
          <h4>{{ t('admin.pdfRepErrorsTitle', { count: (pdfScrapeResult.errors || pdfScrapeResult.report).length }) }}</h4>
          <div v-for="(item, idx) in (pdfScrapeResult.errors || pdfScrapeResult.report)" :key="idx" class="report-error-item">
            <div class="report-error-header">
              <span class="badge-codex">Codex {{ item.codex }}</span>
              <span v-if="item.race_id" class="badge-codex">Race {{ item.race_id }}</span>
              <span class="badge-type">{{ item.type }}</span>
            </div>
            <pre class="report-error-msg">{{ item.error }}</pre>
          </div>
        </div>

        <div v-if="pdfScrapeResult.distinct_doc_types_in_batch?.length" class="doc-types-box">
          <p class="field-label">{{ t('admin.pdfDocTypesLabel') }}</p>
          <div class="chips-wrap">
            <span v-for="type in pdfScrapeResult.distinct_doc_types_in_batch" :key="type" class="doc-pill">
              {{ type }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- Debugger PDF -->
    <div class="admin-card mt-6">
      <div class="admin-card-header">
        <div>
          <h3>{{ t('admin.dbgTitle') }}</h3>
          <p class="subtitle">
            {{ t('admin.dbgSub') }}
          </p>
        </div>
      </div>

      <div class="debug-inputs-row">
        <div class="filter-section flex-3">
          <label class="field-label">{{ t('admin.dbgUrlLabel') }}</label>
          <input
            type="text"
            v-model="checkerForm.url"
            placeholder="https://..."
            class="form-input"
          />
        </div>
        <div class="filter-section flex-1">
          <label class="field-label">{{ t('admin.dbgCodexLabel') }}</label>
          <input
            type="text"
            v-model="checkerForm.codex"
            :placeholder="t('admin.dbgCodexPh')"
            class="form-input"
          />
        </div>
        <div class="filter-section flex-1">
          <label class="field-label">Race ID:</label>
          <input
            type="text"
            v-model="checkerForm.race_id"
            :placeholder="t('admin.dbgRacePh')"
            class="form-input"
          />
        </div>
      </div>

      <div class="action-footer">
        <button type="button" @click="runPdfChecker" :disabled="isCheckingPdf" class="btn-secondary">
          <span>🔍</span> {{ isCheckingPdf ? t('admin.dbgScanning') : t('admin.dbgAnalyzeBtn') }}
        </button>
      </div>

      <div v-if="checkerResult" class="results-box debug-console">
        <h4 class="console-title">{{ t('admin.dbgLogTitle') }}</h4>
        <ul class="console-logs">
          <li v-for="(log, i) in checkerResult.debug_log" :key="i">&gt;&gt; {{ log }}</li>
        </ul>

        <div v-if="checkerResult.parsed_results" class="parsed-results-box">
          <h4 class="text-green">{{ t('admin.dbgFoundAthletes', { count: checkerResult.athletes_found }) }}</h4>
          <div
            v-for="ath in checkerResult.parsed_results"
            :key="ath.name"
            class="parsed-ath-item"
          >
            <div class="ath-name">{{ ath.name }}</div>
            <div class="ath-floats">{{ t('admin.dbgNumbers') }} {{ ath.floats_found }}</div>
            <div class="ath-raw">Chunk: {{ ath.raw_text }}</div>
          </div>
        </div>

        <div v-if="checkerResult.error" class="error-banner">
          <strong>{{ t('admin.dbgErrorPrefix') }}</strong> {{ checkerResult.error }}
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.checkbox-control-card {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  cursor: pointer;
}
.checkbox-control-card input[type='checkbox'] {
  margin-top: 3px;
  width: 16px;
  height: 16px;
  accent-color: var(--color-primary);
}
.checkbox-control-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.checkbox-control-text strong {
  font-size: 0.88rem;
  color: var(--color-text);
}
.checkbox-control-text .help-desc {
  font-size: 0.78rem;
  color: var(--color-text-muted);
}

.summary-stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 12px;
  margin-bottom: 14px;
}
.summary-stat-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 12px;
  text-align: center;
}
.stat-number {
  display: block;
  font-size: 1.45rem;
  font-weight: 700;
  line-height: 1.2;
}
.stat-label {
  font-size: 0.76rem;
  color: var(--color-text-muted);
  text-transform: uppercase;
}

.report-error-card {
  margin-top: 14px;
  background: var(--color-danger-soft);
  border: 1px solid var(--color-danger-border);
  border-radius: var(--radius-sm);
  padding: 14px;
}
.report-error-card h4 {
  color: var(--color-danger-text);
  margin: 0 0 10px 0;
}
.report-error-item {
  background: var(--color-surface);
  border: 1px solid var(--color-danger-border);
  border-radius: 4px;
  padding: 10px;
  margin-bottom: 8px;
}
.report-error-header {
  display: flex;
  gap: 8px;
  margin-bottom: 6px;
}
.badge-codex {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 0.78rem;
  font-weight: 600;
  font-family: var(--font-mono);
}
.badge-type {
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 0.78rem;
}
.report-error-msg {
  margin: 0;
  font-size: 0.8rem;
  color: var(--color-danger-text);
  white-space: pre-wrap;
  word-break: break-all;
  font-family: var(--font-mono);
}

.doc-types-box {
  margin-top: 14px;
}
.chips-wrap {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.doc-pill {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  color: var(--color-text-muted);
  padding: 3px 8px;
  border-radius: 12px;
  font-size: 0.76rem;
}

.debug-inputs-row {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}
.debug-console {
  background: #0f172a;
  color: #f8fafc;
}
.console-title {
  color: #38bdf8 !important;
  margin-top: 0;
}
.console-logs {
  color: #94a3b8;
  font-family: var(--font-mono);
  font-size: 0.82rem;
  list-style: none;
  padding: 0;
  max-height: 200px;
  overflow-y: auto;
}
.parsed-ath-item {
  border-left: 2px solid #38bdf8;
  padding-left: 10px;
  margin-bottom: 12px;
}
.ath-name {
  color: #ffffff;
  font-weight: 500;
}
.ath-floats {
  color: #fef08a;
  font-size: 0.82rem;
}
.ath-raw {
  color: #94a3b8;
  font-size: 0.78rem;
  font-style: italic;
}
.error-banner {
  color: #f87171;
  margin-top: 14px;
  font-weight: 500;
}

@media (max-width: 768px) {
  .summary-stats-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
}
</style>
