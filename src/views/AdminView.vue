<script setup lang="ts">
import { computed, defineAsyncComponent, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useNotifications } from '@/stores/notifications'
import { useI18n } from '@/i18n'
import { isAdminTabKey, type AdminTabKey } from '@/components/admin/adminShared'
import { useAdminBackgroundJobs } from '@/components/admin/useAdminBackgroundJobs'
import '@/components/admin/admin-panel.css'

const { t } = useI18n()
const route = useRoute()
const { unreadNotifications } = useNotifications()

const {
  isScraping,
  isStoppingScraper,
  scrapeStatus,
  triggerStopScraper,

  weatherStatus,
  isEnrichingWeather,
  isStoppingWeather,
  triggerStopWeatherEnrichment,

  nightlyStatus,
  isNightlyScraping,
  isStoppingNightly,
  triggerStopNightlyScrape,

  isPdfScraping,
  isStoppingPdf,
  pdfStatus,
  triggerStopPdfScraper,

  pendingReviewsHint,
  hasActiveBackgroundProcess,
  cleanupAdminJobPolling,
} = useAdminBackgroundJobs()

// Leniwie ładowane komponenty zakładek (kod + zapytania API dopiero przy wejściu w zakładkę)
const asyncTabOptions = {
  delay: 120,
}

const tabComponents: Record<AdminTabKey, ReturnType<typeof defineAsyncComponent>> = {
  scraper: defineAsyncComponent({
    loader: () => import('@/components/admin/AdminScraperTab.vue'),
    ...asyncTabOptions,
  }),
  trainings: defineAsyncComponent({
    loader: () => import('@/components/admin/AdminTrainingsTab.vue'),
    ...asyncTabOptions,
  }),
  athletes: defineAsyncComponent({
    loader: () => import('@/components/admin/AdminAthletesTab.vue'),
    ...asyncTabOptions,
  }),
  review: defineAsyncComponent({
    loader: () => import('@/components/admin/AdminReviewTab.vue'),
    ...asyncTabOptions,
  }),
  users: defineAsyncComponent({
    loader: () => import('@/components/admin/AdminUsersTab.vue'),
    ...asyncTabOptions,
  }),
  neural: defineAsyncComponent({
    loader: () => import('@/components/admin/AdminNeuralTab.vue'),
    ...asyncTabOptions,
  }),
  messages: defineAsyncComponent({
    loader: () => import('@/components/admin/AdminMessagesTab.vue'),
    ...asyncTabOptions,
  }),
  fantasy: defineAsyncComponent({
    loader: () => import('@/components/admin/AdminFantasyTab.vue'),
    ...asyncTabOptions,
  }),
}

const activeTab = ref<AdminTabKey>(
  isAdminTabKey(route.query.tab) ? route.query.tab : 'scraper',
)
const preferredSupportUserId = ref<string | undefined>(
  typeof route.query.user_id === 'string' ? route.query.user_id : undefined,
)

// Liczniki badge'y na pasku zakładek (aktualizowane leniwie oraz przez SSE powiadomienia)
const reviewBadgeCount = ref<number | null>(null)
const messagesBadgeLoaded = ref(false)
const messagesBadgeCount = ref(0)

const displayedReviewBadge = computed(() => {
  if (reviewBadgeCount.value !== null) return reviewBadgeCount.value
  return pendingReviewsHint.value > 0 ? pendingReviewsHint.value : 0
})

const displayedUnreadMessagesBadge = computed(() => {
  if (messagesBadgeLoaded.value) return messagesBadgeCount.value
  return unreadNotifications.value.filter((n) => n.type === 'SUPPORT_MESSAGE').length
})

const adminTabs = computed<
  Array<{
    key: AdminTabKey
    icon: string
    label: string
    badge?: number
    running?: boolean
  }>
>(() => [
  {
    key: 'scraper',
    icon: '🏆',
    label: t('admin.tabScraper'),
    running: isScraping.value || isNightlyScraping.value || isEnrichingWeather.value,
  },
  {
    key: 'trainings',
    icon: '📄',
    label: t('admin.tabTrainings'),
    running: isPdfScraping.value,
  },
  {
    key: 'athletes',
    icon: '🎿',
    label: t('admin.tabAthletes'),
  },
  {
    key: 'review',
    icon: '🛡️',
    label: t('admin.tabReview'),
    badge: displayedReviewBadge.value,
  },
  {
    key: 'users',
    icon: '👥',
    label: t('admin.tabUsers'),
  },
  {
    key: 'neural',
    icon: '🧠',
    label: t('admin.tabNeural'),
  },
  {
    key: 'messages',
    icon: '💬',
    label: t('admin.tabMessages'),
    badge: displayedUnreadMessagesBadge.value,
  },
  {
    key: 'fantasy',
    icon: '⚙️',
    label: t('admin.tabFantasy'),
  },
])

const activeTabComponent = computed(() => tabComponents[activeTab.value])

const activeTabProps = computed(() =>
  activeTab.value === 'messages' && preferredSupportUserId.value
    ? { preferredUserId: preferredSupportUserId.value }
    : {},
)

const selectTab = (key: AdminTabKey) => {
  activeTab.value = key
}

const onSwitchTab = (key: AdminTabKey) => {
  activeTab.value = key
}

const onUpdatePendingCount = (count: number) => {
  reviewBadgeCount.value = count
}

const onUpdateUnreadCount = (count: number) => {
  messagesBadgeLoaded.value = true
  messagesBadgeCount.value = count
}

watch(
  () => [route.query.tab, route.query.user_id],
  ([tab, uid]) => {
    if (isAdminTabKey(tab)) {
      activeTab.value = tab
    }
    if (typeof uid === 'string' && uid) {
      preferredSupportUserId.value = uid
    }
  },
)

onUnmounted(() => {
  cleanupAdminJobPolling()
})
</script>

<template>
  <div class="admin-page">
    <div class="admin-header-bar">
      <h2>{{ t('nav.admin') }}</h2>
    </div>

    <nav class="admin-tabs-bar" role="tablist" :aria-label="t('nav.admin')">
      <button
        v-for="tab in adminTabs"
        :key="tab.key"
        type="button"
        role="tab"
        :aria-selected="activeTab === tab.key"
        class="admin-tab-btn"
        :class="{ active: activeTab === tab.key }"
        @click="selectTab(tab.key)"
      >
        <span class="tab-icon" aria-hidden="true">{{ tab.icon }}</span>
        <span class="tab-label">{{ tab.label }}</span>
        <span v-if="tab.running" class="tab-running-dot" aria-hidden="true"></span>
        <span v-if="tab.badge && tab.badge > 0" class="badge-counter">{{ tab.badge }}</span>
      </button>
    </nav>

    <!-- PRZYKLEJONY GLOBALNY PASEK AKTYWNEGO ZADANIA W TLE -->
    <div v-if="hasActiveBackgroundProcess" class="active-process-sticky-card">
      <div class="active-process-header">
        <div class="active-process-indicator">
          <span class="pulsing-live-dot"></span>
          <strong>
            {{
              isNightlyScraping
                ? t('admin.bgNightly')
                : isEnrichingWeather
                ? t('admin.bgWeather')
                : isPdfScraping
                ? t('admin.bgPdf')
                : scrapeStatus?.job_type === 'retry_missing'
                ? t('admin.bgRetry')
                : t('admin.bgScrape')
            }}
          </strong>
          <span v-if="isScraping && scrapeStatus?.current_season" class="active-process-sub">
            • {{ t('admin.seasonPrefix', { season: scrapeStatus.current_season }) }}
            <template v-if="scrapeStatus.current_category">({{ scrapeStatus.current_category }})</template>
          </span>
          <span v-else-if="isNightlyScraping && nightlyStatus?.current_season" class="active-process-sub">
            • {{ t('admin.seasonPrefix', { season: nightlyStatus.current_season }) }} ({{ nightlyStatus.current_category }})
          </span>
          <span v-else-if="isPdfScraping && pdfStatus?.total_files > 0" class="active-process-sub">
            • {{ t('admin.filesDone', { done: pdfStatus.files_done, total: pdfStatus.total_files, pct: pdfStatus.percent_complete }) }}
          </span>
        </div>
        <div class="active-process-actions">
          <button
            v-if="isScraping"
            type="button"
            @click="triggerStopScraper"
            class="btn-danger btn-compact-stop"
            :disabled="scrapeStatus?.stop_requested || isStoppingScraper"
          >
            <span>⏹️</span>
            {{ (scrapeStatus?.stop_requested || isStoppingScraper) ? t('admin.stopping') : t('admin.stopScraper').replace('⏹️ ', '') }}
          </button>
          <button
            v-else-if="isNightlyScraping"
            type="button"
            @click="triggerStopNightlyScrape"
            class="btn-danger btn-compact-stop"
            :disabled="nightlyStatus?.stop_requested || isStoppingNightly"
          >
            <span>⏹️</span>
            {{ (nightlyStatus?.stop_requested || isStoppingNightly) ? t('admin.stopping') : t('admin.stopNightly') }}
          </button>
          <button
            v-else-if="isEnrichingWeather"
            type="button"
            @click="triggerStopWeatherEnrichment"
            class="btn-danger btn-compact-stop"
            :disabled="weatherStatus?.status?.stop_requested || isStoppingWeather"
          >
            <span>⏹️</span>
            {{ (weatherStatus?.status?.stop_requested || isStoppingWeather) ? t('admin.stopping') : t('admin.stopWeather') }}
          </button>
          <button
            v-else-if="isPdfScraping"
            type="button"
            @click="triggerStopPdfScraper"
            class="btn-danger btn-compact-stop"
            :disabled="pdfStatus?.stop_requested || isStoppingPdf"
          >
            <span>⏹️</span>
            {{ (pdfStatus?.stop_requested || isStoppingPdf) ? t('admin.stopping') : t('admin.stopPdf') }}
          </button>
        </div>
      </div>

      <div class="active-process-bar-wrap">
        <div
          class="active-process-bar-fill"
          :style="{
            width: isNightlyScraping
              ? `${nightlyStatus?.percent_complete || 0}%`
              : isEnrichingWeather
              ? `${weatherStatus?.status?.percent_complete || 0}%`
              : isPdfScraping
              ? `${pdfStatus?.percent_complete || 0}%`
              : `${scrapeStatus?.percent_complete || 0}%`
          }"
        ></div>
      </div>

      <div class="active-process-stats">
        <span v-if="isScraping && scrapeStatus?.current_item" class="active-item-label">
          📍 {{ scrapeStatus.current_item }}
        </span>
        <span v-else-if="isNightlyScraping && nightlyStatus?.current_item" class="active-item-label">
          📍 {{ nightlyStatus.current_item }}
        </span>
        <span v-else-if="isEnrichingWeather && weatherStatus?.status?.current_item" class="active-item-label">
          🌤️ {{ weatherStatus.status.current_item }}
        </span>
        <span v-else-if="isPdfScraping && pdfStatus?.current_item" class="active-item-label">
          📄 {{ pdfStatus.current_item }}
        </span>

        <div class="active-stats-pills">
          <template v-if="isScraping && scrapeStatus">
            <span class="mini-stat-pill pill-green">
              {{ t('admin.pillNew', { count: (scrapeStatus.inserted ?? scrapeStatus.stats?.inserted ?? 0) + (scrapeStatus.recovered_missing ?? scrapeStatus.stats?.recovered_missing ?? 0) }) }}
            </span>
            <span class="mini-stat-pill pill-cyan">
              {{ t('admin.pillSkipped', { count: (scrapeStatus.skipped_complete ?? scrapeStatus.stats?.skipped_complete ?? 0) + (scrapeStatus.unchanged ?? scrapeStatus.stats?.unchanged ?? 0) }) }}
            </span>
            <span v-if="scrapeStatus.failed_429 > 0" class="mini-stat-pill pill-red">
              429: {{ scrapeStatus.failed_429 }}
            </span>
            <span class="mini-stat-pill pill-gray">
              ⏱️ {{ Math.floor((scrapeStatus.elapsed_seconds || 0) / 60) }}m {{ (scrapeStatus.elapsed_seconds || 0) % 60 }}s
            </span>
          </template>
          <template v-else-if="isNightlyScraping && nightlyStatus">
            <span class="mini-stat-pill pill-green">
              {{ t('admin.pillNew', { count: nightlyStatus.inserted_sessions || 0 }) }}
            </span>
            <span class="mini-stat-pill pill-blue">
              {{ t('admin.pillUpdated', { count: nightlyStatus.updated_sessions || 0 }) }}
            </span>
            <span class="mini-stat-pill pill-cyan">
              🌤️ {{ nightlyStatus.weather_attached_count || 0 }}
            </span>
            <span class="mini-stat-pill pill-gray">
              ⏱️ {{ Math.floor((nightlyStatus.elapsed_seconds || 0) / 60) }}m {{ (nightlyStatus.elapsed_seconds || 0) % 60 }}s
            </span>
          </template>
          <template v-else-if="isPdfScraping && pdfStatus">
            <span class="mini-stat-pill pill-green">
              {{ t('admin.pillQuarantine', { count: pdfStatus.saved_to_review || 0 }) }}
            </span>
            <span class="mini-stat-pill pill-cyan">
              {{ t('admin.pillUnchanged', { count: pdfStatus.unchanged_files || 0 }) }}
            </span>
            <span v-if="pdfStatus.failed_files > 0" class="mini-stat-pill pill-red">
              {{ t('admin.pillErrors', { count: pdfStatus.failed_files }) }}
            </span>
            <span class="mini-stat-pill pill-gray">
              ⏱️ {{ Math.floor((pdfStatus.elapsed_seconds || 0) / 60) }}m {{ (pdfStatus.elapsed_seconds || 0) % 60 }}s
            </span>
          </template>
        </div>
      </div>
    </div>

    <KeepAlive>
      <component
        :is="activeTabComponent"
        :key="activeTab"
        v-bind="activeTabProps"
        @switch-tab="onSwitchTab"
        @update:pending-count="onUpdatePendingCount"
        @update:unread-count="onUpdateUnreadCount"
      />
    </KeepAlive>
  </div>
</template>

<style scoped>
.admin-header-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
}

/* Lekki, responsywny pasek zakładek */
.admin-tabs-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  margin-bottom: 20px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-card);
  flex-wrap: wrap;
}

.admin-tab-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px 12px;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-text-muted);
  font-size: 0.84rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  flex: 1 1 auto;
  transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}

.admin-tab-btn:hover {
  color: var(--color-text);
  background: var(--color-surface-subtle);
}

.admin-tab-btn.active {
  background: var(--table-head-bg);
  color: var(--table-head-text);
  border-color: var(--table-head-border);
  box-shadow: var(--shadow-sm);
}

.tab-icon {
  font-size: 0.95em;
  line-height: 1;
}

.tab-running-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--color-cyan);
  animation: admin-dot-pulse 1.4s infinite;
  flex-shrink: 0;
}

@keyframes admin-dot-pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.45;
    transform: scale(0.8);
  }
}

/* Tablet & Mobile: płynne poziome przewijanie w jednym wierszu bez zawijania na 3 rzędy */
@media (max-width: 1023px) {
  .admin-tabs-bar {
    flex-wrap: nowrap;
    overflow-x: auto;
    overflow-y: hidden;
    -webkit-overflow-scrolling: touch;
    scroll-snap-type: x proximity;
    scrollbar-width: none;
    -ms-overflow-style: none;
    padding: 4px;
    gap: 4px;
  }

  .admin-tabs-bar::-webkit-scrollbar {
    display: none;
  }

  .admin-tab-btn {
    flex: 0 0 auto;
    scroll-snap-align: start;
    padding: 8px 11px;
    font-size: 0.81rem;
  }
}

/* Przyklejony pasek aktywnego zadania w tle */
.active-process-sticky-card {
  position: sticky;
  top: 12px;
  z-index: 100;
  background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
  border: 1px solid #334155;
  border-left: 4px solid #38bdf8;
  border-radius: var(--radius-lg);
  padding: 13px 16px;
  margin-bottom: 18px;
  box-shadow: var(--shadow-elevated);
  color: #f8fafc;
}

.active-process-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 10px;
}

.active-process-indicator {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 0.92rem;
  flex-wrap: wrap;
}

.pulsing-live-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #38bdf8;
  box-shadow: 0 0 0 0 rgba(56, 189, 248, 0.7);
  animation: pulseDot 1.6s infinite;
}

@keyframes pulseDot {
  0% {
    transform: scale(0.95);
    box-shadow: 0 0 0 0 rgba(56, 189, 248, 0.7);
  }
  70% {
    transform: scale(1);
    box-shadow: 0 0 0 8px rgba(56, 189, 248, 0);
  }
  100% {
    transform: scale(0.95);
    box-shadow: 0 0 0 0 rgba(56, 189, 248, 0);
  }
}

.active-process-sub {
  color: #94a3b8;
  font-size: 0.88em;
}

.active-process-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.btn-compact-stop {
  padding: 6px 13px;
  font-size: 0.82rem;
}

.active-process-bar-wrap {
  width: 100%;
  height: 6px;
  background: #334155;
  border-radius: 4px;
  overflow: hidden;
  margin-bottom: 10px;
}

.active-process-bar-fill {
  height: 100%;
  background: linear-gradient(90deg, #38bdf8, #818cf8);
  border-radius: 4px;
  transition: width 0.4s ease;
}

.active-process-stats {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 0.8rem;
  flex-wrap: wrap;
}

.active-item-label {
  color: #cbd5e1;
  max-width: 480px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.active-stats-pills {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.mini-stat-pill {
  padding: 2px 8px;
  border-radius: 6px;
  font-weight: 600;
  font-size: 0.78rem;
}

.mini-stat-pill.pill-green {
  background: rgba(34, 197, 94, 0.15);
  color: #4ade80;
  border: 1px solid rgba(34, 197, 94, 0.3);
}

.mini-stat-pill.pill-cyan {
  background: rgba(6, 182, 212, 0.15);
  color: #38bdf8;
  border: 1px solid rgba(6, 182, 212, 0.3);
}

.mini-stat-pill.pill-blue {
  background: rgba(59, 130, 246, 0.15);
  color: #60a5fa;
  border: 1px solid rgba(59, 130, 246, 0.3);
}

.mini-stat-pill.pill-red {
  background: rgba(239, 68, 68, 0.15);
  color: #f87171;
  border: 1px solid rgba(239, 68, 68, 0.3);
}

.mini-stat-pill.pill-gray {
  background: rgba(148, 163, 184, 0.15);
  color: #cbd5e1;
  border: 1px solid rgba(148, 163, 184, 0.3);
}

@media (max-width: 768px) {
  .active-process-header,
  .active-process-stats {
    flex-direction: column;
    align-items: stretch;
  }

  .active-item-label {
    max-width: 100%;
  }

  .btn-compact-stop {
    width: 100%;
  }
}
</style>
