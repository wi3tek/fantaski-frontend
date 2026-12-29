<script setup lang="ts">
import { onMounted, ref } from 'vue'
import SkiLoader from '@/components/SkiLoader.vue'
import { API_BASE_URL, clearApiCache } from '@/api/client'
import { useFeedback } from '@/composables/useFeedback'
import { useI18n } from '@/i18n'
import { getAdminHeaders } from './adminShared'

const { t, bcp47Locale } = useI18n()
const feedback = useFeedback()

// --- Stan Formularza Skoczków ---
const isAthletesScraping = ref(false)
const athletesScrapeResult = ref<any>(null)
const onlyPriceUpdate = ref(false)

// --- Stan Automatycznej Aktualizacji Cen ESM ---
const esmSyncStatus = ref<any>(null)
const isLoadingEsmSyncStatus = ref(false)
const isUpdatingEsmPrices = ref(false)
const isExportingEsmCsv = ref(false)
const showEsmUnmatched = ref(false)

const loadEsmSyncStatus = async () => {
  isLoadingEsmSyncStatus.value = true
  try {
    const res = await fetch(`${API_BASE_URL}/admin/esm-prices/status`, {
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      esmSyncStatus.value = await res.json()
    }
  } catch (e) {
    console.error('Błąd ładowania statusu cen ESM', e)
  } finally {
    isLoadingEsmSyncStatus.value = false
  }
}

const formatEsmDateTime = (val: string | null | undefined) => {
  if (!val) return t('admin.esmSyncNever')
  const d = new Date(val)
  if (Number.isNaN(d.getTime())) return String(val)
  return d.toLocaleString(bcp47Locale.value, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const getEsmStatusBadge = (status: string | null | undefined) => {
  switch (status) {
    case 'synced':
      return { cls: 'esm-ok', label: t('admin.esmStatusSynced') }
    case 'synced_status_only':
      return { cls: 'esm-info', label: t('admin.esmStatusSyncedStatusOnly') }
    case 'waiting_retry':
      return { cls: 'esm-warn', label: t('admin.esmStatusWaitingRetry') }
    case 'error_retry':
      return { cls: 'esm-err', label: t('admin.esmStatusErrorRetry') }
    case 'error_daily':
      return { cls: 'esm-err', label: t('admin.esmStatusErrorDaily') }
    case 'exhausted':
      return { cls: 'esm-err', label: t('admin.esmStatusExhausted') }
    case 'skipped_no_config':
      return { cls: 'esm-warn', label: t('admin.esmStatusSkippedNoConfig') }
    case 'pending':
      return { cls: 'esm-info', label: t('admin.esmStatusPending') }
    case 'no_change':
      return { cls: 'esm-muted', label: t('admin.esmStatusNoChange') }
    default:
      return { cls: 'esm-muted', label: t('admin.esmStatusNeverRun') }
  }
}

const runDirectEsmPriceUpdate = async () => {
  const confirmed = await feedback.confirmDialog({
    title: t('admin.esmSyncConfirmTitle'),
    message: t('admin.esmSyncConfirmMsg'),
    confirmText: t('admin.esmSyncConfirmBtn'),
  })
  if (!confirmed) return

  isUpdatingEsmPrices.value = true
  try {
    const res = await fetch(`${API_BASE_URL}/admin/update-prices`, {
      method: 'POST',
      headers: getAdminHeaders(),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new Error(data.detail || `HTTP ${res.status}`)
    }
    clearApiCache('/athletes')
    clearApiCache('/stats/')
    const summary = data.summary || {}
    const priceChanged = Number(summary.price_changed_count ?? summary.changed_count ?? 0)
    const statusChanged = Number(summary.status_changed_count ?? 0)
    const saved = Number(summary.successfully_saved_to_db ?? 0)
    feedback.showToast(
      t('admin.esmSyncToastOk', { price: priceChanged, status: statusChanged, saved }),
      'success',
    )
  } catch (e: any) {
    feedback.showToast(
      t('admin.esmSyncToastErr', { msg: e?.message || 'Error' }),
      'error',
      6000,
    )
  } finally {
    isUpdatingEsmPrices.value = false
    await loadEsmSyncStatus()
  }
}

const exportEsmPriceHistoryCsv = async () => {
  isExportingEsmCsv.value = true
  try {
    const res = await fetch(`${API_BASE_URL}/admin/esm-prices/snapshots/export?format=csv`, {
      headers: getAdminHeaders(),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      throw new Error(data.detail || `HTTP ${res.status}`)
    }
    const blob = await res.blob()
    const disposition = res.headers.get('Content-Disposition') || ''
    const match = disposition.match(/filename="?([^"]+)"?/)
    const filename = match?.[1] || 'esm_price_snapshots.csv'
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  } catch (e: any) {
    feedback.showToast(
      t('admin.esmSyncExportCsvErr', { msg: e?.message || 'Error' }),
      'error',
      5000,
    )
  } finally {
    isExportingEsmCsv.value = false
  }
}

const refreshAthletes = async () => {
  isAthletesScraping.value = true
  athletesScrapeResult.value = null
  try {
    const body = JSON.stringify({ onlyPriceUpdate: onlyPriceUpdate.value })
    const res = await fetch(`${API_BASE_URL}/admin/refresh-athletes`, {
      method: 'POST',
      headers: getAdminHeaders(),
      body,
    })
    const data = await res.json()
    if (res.ok) {
      athletesScrapeResult.value = data.stats
      clearApiCache('/athletes')
    } else {
      alert(t('admin.errPrefix', { msg: data.detail }))
    }
  } catch (e) {
    console.error(e)
  } finally {
    isAthletesScraping.value = false
  }
}

onMounted(() => {
  loadEsmSyncStatus()
})
</script>

<template>
  <div class="tab-content">
    <SkiLoader v-if="isAthletesScraping">{{ t('admin.loaderAthletes') }}</SkiLoader>

    <div class="admin-card esm-sync-card">
      <div class="admin-card-header esm-sync-header">
        <div>
          <h3>{{ t('admin.esmSyncTitle') }}</h3>
          <p class="subtitle">{{ t('admin.esmSyncSub') }}</p>
        </div>
        <div class="esm-sync-header-right">
          <span
            class="esm-status-badge"
            :class="getEsmStatusBadge(esmSyncStatus?.last_status).cls"
          >
            {{ getEsmStatusBadge(esmSyncStatus?.last_status).label }}
          </span>
          <button
            type="button"
            class="btn-secondary esm-refresh-icon-btn"
            :disabled="isLoadingEsmSyncStatus"
            :title="t('admin.esmSyncRefreshStatus')"
            @click="loadEsmSyncStatus"
          >
            {{ isLoadingEsmSyncStatus ? '...' : '↻' }}
          </button>
        </div>
      </div>

      <div
        v-if="esmSyncStatus && !esmSyncStatus.config_ok"
        class="esm-config-warning"
      >
        <strong>⚠️ {{ t('admin.esmSyncMissingConfigTitle') }}</strong>
        <code>{{ (esmSyncStatus.missing_env_keys || []).join(', ') }}</code>
      </div>

      <div class="esm-sync-grid">
        <div class="esm-stat-box">
          <span class="esm-stat-label">{{ t('admin.esmSyncLastChecked') }}</span>
          <span class="esm-stat-val">{{ formatEsmDateTime(esmSyncStatus?.last_checked_at) }}</span>
        </div>
        <div class="esm-stat-box">
          <span class="esm-stat-label">{{ t('admin.esmSyncLastSynced') }}</span>
          <span class="esm-stat-val">{{ formatEsmDateTime(esmSyncStatus?.last_synced_at) }}</span>
        </div>
        <div class="esm-stat-box">
          <span class="esm-stat-label">
            {{ esmSyncStatus?.next_retry_at ? t('admin.esmSyncNextRetry') : t('admin.esmSyncNextDaily') }}
          </span>
          <span class="esm-stat-val">
            {{ formatEsmDateTime(esmSyncStatus?.next_retry_at || esmSyncStatus?.next_scheduled_sync_at) }}
          </span>
        </div>
        <div class="esm-stat-box">
          <span class="esm-stat-label">{{ t('admin.esmSyncChanges') }}</span>
          <span class="esm-stat-val">
            {{ esmSyncStatus?.last_price_changed_count ?? 0 }} / {{ esmSyncStatus?.last_status_changed_count ?? 0 }}
          </span>
        </div>
      </div>

      <div v-if="esmSyncStatus" class="esm-sync-meta">
        <span v-if="esmSyncStatus.last_trigger_source">
          {{ t('admin.esmSyncTriggerSource') }} <strong>{{ esmSyncStatus.last_trigger_source }}</strong>
        </span>
        <span v-if="esmSyncStatus.pending || (esmSyncStatus.attempts ?? 0) > 0">
          {{ t('admin.esmSyncAttempts') }}
          <strong>{{ esmSyncStatus.attempts ?? 0 }}/{{ esmSyncStatus.max_attempts ?? 5 }}</strong>
        </span>
        <span v-if="(esmSyncStatus.last_duplicate_count ?? 0) > 0">
          {{ t('admin.esmSyncDuplicates') }} <strong>{{ esmSyncStatus.last_duplicate_count }}</strong>
        </span>
        <span>
          {{
            t('admin.esmSyncSchedule', {
              retry: esmSyncStatus.retry_minutes ?? 40,
              attempts: esmSyncStatus.max_attempts ?? 5,
              window: esmSyncStatus.max_window_hours ?? 12,
            })
          }}
          ·
          {{
            esmSyncStatus.daily_enabled
              ? t('admin.esmSyncDailyOn', { hours: esmSyncStatus.daily_interval_hours ?? 24 })
              : t('admin.esmSyncDailyOff')
          }}
        </span>
      </div>

      <div v-if="esmSyncStatus?.last_error" class="esm-error-box">
        <strong>{{ t('admin.esmSyncLastError') }}</strong> {{ esmSyncStatus.last_error }}
      </div>

      <div v-if="(esmSyncStatus?.last_unmatched_count ?? 0) > 0" class="esm-unmatched-wrap">
        <button
          type="button"
          class="esm-unmatched-toggle"
          @click="showEsmUnmatched = !showEsmUnmatched"
        >
          <span>{{ showEsmUnmatched ? '▾' : '▸' }}</span>
          {{ t('admin.esmSyncUnmatchedToggle', { count: esmSyncStatus.last_unmatched_count }) }}
        </button>
        <ul v-if="showEsmUnmatched" class="esm-unmatched-list">
          <li v-for="(name, idx) in esmSyncStatus.last_unmatched_sample || []" :key="`${idx}-${name}`">
            {{ name }}
          </li>
        </ul>
      </div>

      <div class="action-footer">
        <button
          type="button"
          class="btn-primary"
          :disabled="isUpdatingEsmPrices"
          @click="runDirectEsmPriceUpdate"
        >
          {{ isUpdatingEsmPrices ? t('admin.esmSyncDirectLoading') : t('admin.esmSyncDirectBtn') }}
        </button>
        <button
          type="button"
          class="btn-secondary"
          :disabled="isExportingEsmCsv"
          @click="exportEsmPriceHistoryCsv"
        >
          {{ isExportingEsmCsv ? t('admin.esmSyncExportCsvLoading') : t('admin.esmSyncExportCsvBtn') }}
        </button>
      </div>
    </div>

    <div class="admin-card">
      <div class="admin-card-header">
        <div>
          <h3>{{ t('admin.athletesTitle') }}</h3>
          <p class="subtitle">
            {{ t('admin.athletesSub') }}
          </p>
        </div>
      </div>

      <div class="options-container">
        <label class="toggle-label">
          <input v-model="onlyPriceUpdate" type="checkbox" />
          <span>{{ t('admin.athletesQuickPrice') }}</span>
        </label>
        <p class="esm-option-hint">{{ t('admin.athletesQuickPriceHint') }}</p>
      </div>

      <div class="action-footer">
        <button type="button" @click="refreshAthletes" :disabled="isAthletesScraping" class="btn-primary">
          {{ t('admin.refreshAthletes') }}
        </button>
      </div>

      <div v-if="athletesScrapeResult" class="results-box">
        <h4>{{ t('admin.athletesRepTitle') }}</h4>
        <ul class="stats-list">
          <li>{{ t('admin.athletesUnchanged') }} <span>{{ athletesScrapeResult.unchanged }}</span></li>
          <li>{{ t('admin.athletesNew') }} <span class="text-blue">{{ athletesScrapeResult.new_to_review }}</span></li>
          <li>{{ t('admin.athletesModified') }} <span class="text-yellow">{{ athletesScrapeResult.modified_to_review }}</span></li>
          <li>{{ t('admin.athletesDeleted') }} <span class="text-red">{{ athletesScrapeResult.deleted_to_review }}</span></li>
        </ul>
      </div>
    </div>
  </div>
</template>

<style scoped>
.esm-sync-card {
  margin-bottom: 18px;
}
.esm-sync-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  flex-wrap: wrap;
}
.esm-sync-header-right {
  display: flex;
  align-items: center;
  gap: 8px;
}
.esm-status-badge {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 700;
  white-space: nowrap;
}
.esm-status-badge.esm-ok {
  background: var(--color-success-soft);
  color: var(--color-success-text);
}
.esm-status-badge.esm-info {
  background: var(--color-info-soft);
  color: var(--color-info-text);
}
.esm-status-badge.esm-warn {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}
.esm-status-badge.esm-err {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
}
.esm-status-badge.esm-muted {
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
  border: 1px solid var(--color-border);
}
.esm-refresh-icon-btn {
  padding: 5px 10px;
  min-width: 34px;
  font-size: 0.9rem;
}
.esm-config-warning {
  margin-top: 10px;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  color: var(--color-warning-text);
  font-size: 0.85rem;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.esm-config-warning code {
  background: var(--color-surface);
  padding: 2px 6px;
  border-radius: 4px;
  font-weight: 600;
}
.esm-sync-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
  gap: 10px;
  margin-top: 14px;
}
.esm-stat-box {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.esm-stat-label {
  font-size: 0.74rem;
  color: var(--color-text-muted);
  font-weight: 600;
}
.esm-stat-val {
  font-size: 0.92rem;
  font-weight: 700;
  color: var(--color-text);
}
.esm-sync-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 16px;
  margin-top: 10px;
  font-size: 0.8rem;
  color: var(--color-text-muted);
}
.esm-error-box {
  margin-top: 10px;
  padding: 8px 12px;
  border-radius: var(--radius-md);
  background: var(--color-danger-soft);
  border: 1px solid var(--color-danger-border);
  color: var(--color-danger-text);
  font-size: 0.82rem;
  word-break: break-word;
}
.esm-unmatched-wrap {
  margin-top: 10px;
}
.esm-unmatched-toggle {
  background: none;
  border: none;
  padding: 4px 0;
  font-size: 0.83rem;
  font-weight: 600;
  color: var(--color-warning-text);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.esm-unmatched-list {
  margin: 6px 0 0;
  padding: 8px 12px 8px 28px;
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  border-radius: var(--radius-md);
  font-size: 0.82rem;
  color: var(--color-warning-text);
  columns: 2;
  gap: 16px;
}
@media (max-width: 600px) {
  .esm-unmatched-list {
    columns: 1;
  }
}
.esm-option-hint {
  margin: 6px 0 0 26px;
  font-size: 0.8rem;
  color: var(--color-text-muted);
}
</style>
