<script setup lang="ts">
import { computed, onActivated, onMounted, ref, watch } from 'vue'
import SkiLoader from '@/components/SkiLoader.vue'
import { API_BASE_URL, clearApiCache } from '@/api/client'
import { useFeedback } from '@/composables/useFeedback'
import { useI18n } from '@/i18n'
import { getAdminHeaders } from './adminShared'
import { useAdminBackgroundJobs } from './useAdminBackgroundJobs'

const emit = defineEmits<{
  (e: 'update:pendingCount', count: number): void
}>()

const { t } = useI18n()
const feedback = useFeedback()
const { reviewRefreshTick, pendingReviewsHint } = useAdminBackgroundJobs()

const reviewTab = ref<'athletes' | 'sessions'>('athletes')
const athleteReviews = ref<any[]>([])
const sessionReviews = ref<any[]>([])
const isLoadingReviews = ref(false)
const isApprovingAll = ref(false)
const isRejectingAll = ref(false)

const expandedSession = ref<string | null>(null)
const expandedAthlete = ref<number | null>(null)

const totalPendingReviews = computed(
  () => athleteReviews.value.length + sessionReviews.value.length,
)

watch(totalPendingReviews, (val) => {
  pendingReviewsHint.value = val
  emit('update:pendingCount', val)
})

const toggleSessionDiff = (codex: string) => {
  expandedSession.value = expandedSession.value === codex ? null : codex
}

const toggleAthleteDiff = (fisCode: number) => {
  expandedAthlete.value = expandedAthlete.value === fisCode ? null : fisCode
}

const flattenObject = (obj: any, prefix = ''): Record<string, any> => {
  const flattened: Record<string, any> = {}
  if (obj === null || typeof obj !== 'object') {
    flattened[prefix] = obj
    return flattened
  }
  if (Array.isArray(obj)) {
    if (obj.length === 0) {
      flattened[prefix] = '[]'
    } else {
      obj.forEach((item, index) => {
        Object.assign(flattened, flattenObject(item, `${prefix}[${index}]`))
      })
    }
    return flattened
  }
  const keys = Object.keys(obj)
  if (keys.length === 0) {
    flattened[prefix] = '{}'
  } else {
    keys.forEach((key) => {
      const newPrefix = prefix ? `${prefix}.${key}` : key
      Object.assign(flattened, flattenObject(obj[key], newPrefix))
    })
  }
  return flattened
}

const getDiff = (oldObj: any, newObj: any) => {
  const cleanOld = JSON.parse(JSON.stringify(oldObj || {}))
  const cleanNew = JSON.parse(JSON.stringify(newObj || {}))
  ;[
    '_id',
    'checksum',
    'original_checksum',
    'last_checked',
    'review_reason',
    'weather',
    'scrape_status',
    'scrape_error',
    'scrape_error_at',
    'event_id',
    'auto_refresh_exhausted',
    'trainings_processed',
    'trainings_retry_count',
    'trainings_failed',
    'last_training_error',
    'results_status',
    'results_first_seen_at',
    'results_verified_at',
    'anomaly_flags',
    'previous_checksum',
  ].forEach((k) => {
    delete cleanOld[k]
    delete cleanNew[k]
  })

  const flatOld = flattenObject(cleanOld)
  const flatNew = flattenObject(cleanNew)
  const sortedKeys = Array.from(new Set([...Object.keys(flatOld), ...Object.keys(flatNew)])).sort()
  const lines: { type: string; text: string }[] = []

  for (const key of sortedKeys) {
    const oldVal = flatOld[key]
    const newVal = flatNew[key]
    if (oldVal !== newVal) {
      if (oldVal !== undefined) {
        lines.push({ type: 'removed', text: `- ${key}: ${JSON.stringify(oldVal)}` })
      }
      if (newVal !== undefined) {
        lines.push({ type: 'added', text: `+ ${key}: ${JSON.stringify(newVal)}` })
      }
    }
  }

  if (lines.length === 0) {
    lines.push({
      type: 'unchanged',
      text: t('admin.diffNoSubstantiveChanges'),
    })
  }
  return lines
}

const fetchReviews = async (both = false) => {
  isLoadingReviews.value = true
  expandedSession.value = null
  expandedAthlete.value = null
  try {
    if (both) {
      const [athRes, sesRes] = await Promise.all([
        fetch(`${API_BASE_URL}/admin/reviews/athletes`, { headers: getAdminHeaders() }),
        fetch(`${API_BASE_URL}/admin/reviews/sessions`, { headers: getAdminHeaders() }),
      ])
      if (athRes.ok) athleteReviews.value = await athRes.json()
      if (sesRes.ok) sessionReviews.value = await sesRes.json()
    } else {
      const endpoint = reviewTab.value === 'athletes' ? 'athletes' : 'sessions'
      const res = await fetch(`${API_BASE_URL}/admin/reviews/${endpoint}`, {
        headers: getAdminHeaders(),
      })
      if (res.ok) {
        if (reviewTab.value === 'athletes') athleteReviews.value = await res.json()
        else sessionReviews.value = await res.json()
      }
    }
    emit('update:pendingCount', totalPendingReviews.value)
  } catch (e) {
    console.error('Błąd pobierania kwarantanny', e)
  } finally {
    isLoadingReviews.value = false
  }
}

const isReviewNoChanges = (item: any) => {
  const diff = getDiff(item?.old_data, item?.new_data)
  return diff.length === 1 && diff[0]?.type === 'unchanged'
}

const getSessionReviewBadge = (item: any) => {
  if (
    item?.new_data?.review_reason === 'ANOMALY' ||
    (Array.isArray(item?.new_data?.anomaly_flags) && item.new_data.anomaly_flags.length > 0)
  ) {
    return { cls: 'anomaly', label: t('admin.badgeAnomaly') }
  }
  if (isReviewNoChanges(item)) {
    return { cls: 'unchanged', label: t('admin.badgeNoChanges') }
  }
  if (!item?.old_data || Object.keys(item.old_data).length === 0) {
    return { cls: 'new', label: t('admin.badgeNew') }
  }
  return { cls: 'modified', label: t('admin.badgeModified') }
}

const getAthleteReviewBadge = (item: any) => {
  const reason = String(item?.new_data?.review_reason || '').toUpperCase()
  if (reason === 'ANOMALY') return { cls: 'anomaly', label: t('admin.badgeAnomaly') }
  if (reason === 'NEW') return { cls: 'new', label: t('admin.badgeNew') }
  if (reason === 'DELETED') return { cls: 'deleted', label: reason }
  if (isReviewNoChanges(item)) return { cls: 'unchanged', label: t('admin.badgeNoChanges') }
  return { cls: 'modified', label: t('admin.badgeModified') }
}

const handleAthleteReview = async (fisCode: number, action: 'approve' | 'reject') => {
  try {
    const res = await fetch(`${API_BASE_URL}/admin/reviews/athletes/${fisCode}/${action}`, {
      method: 'POST',
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      athleteReviews.value = athleteReviews.value.filter((a) => a.fis_code !== fisCode)
      if (expandedAthlete.value === fisCode) expandedAthlete.value = null
      if (action === 'approve') clearApiCache('/athletes')
      feedback.showToast(
        action === 'approve' ? t('admin.toastReviewApproved') : t('admin.toastReviewRejected'),
        'success',
      )
    } else {
      feedback.showToast(t('admin.toastReviewError'), 'error')
    }
  } catch (e) {
    console.error(e)
    feedback.showToast(t('admin.toastReviewError'), 'error')
  }
}

const handleApproveAllAthletes = async () => {
  const ok = await feedback.confirmDialog({
    title: t('admin.approveAllBtn'),
    message: t('admin.confirmApproveAllAthletes', { count: athleteReviews.value.length }),
    confirmText: t('admin.btnAccept'),
    cancelText: t('common.cancel'),
  })
  if (!ok) return
  isApprovingAll.value = true
  try {
    const res = await fetch(`${API_BASE_URL}/admin/reviews/athletes/approve-all`, {
      method: 'POST',
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      athleteReviews.value = []
      expandedAthlete.value = null
      clearApiCache('/athletes')
      feedback.showToast(t('admin.toastReviewApprovedAll'), 'success')
    } else {
      feedback.showToast(t('admin.toastReviewError'), 'error')
    }
  } catch (e) {
    console.error(e)
    feedback.showToast(t('admin.toastReviewError'), 'error')
  } finally {
    isApprovingAll.value = false
  }
}

const handleSessionReview = async (codex: string, action: 'approve' | 'reject') => {
  try {
    const res = await fetch(`${API_BASE_URL}/admin/reviews/sessions/${codex}/${action}`, {
      method: 'POST',
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      sessionReviews.value = sessionReviews.value.filter((s) => s.codex !== codex)
      if (expandedSession.value === codex) expandedSession.value = null
      if (action === 'approve') clearApiCache('/stats/')
      feedback.showToast(
        action === 'approve' ? t('admin.toastReviewApproved') : t('admin.toastReviewRejected'),
        'success',
      )
    } else {
      feedback.showToast(t('admin.toastReviewError'), 'error')
    }
  } catch (e) {
    console.error(e)
    feedback.showToast(t('admin.toastReviewError'), 'error')
  }
}

const handleApproveAllSessions = async () => {
  const ok = await feedback.confirmDialog({
    title: t('admin.approveAllSessionsBtn'),
    message: t('admin.confirmApproveAllSessions', { count: sessionReviews.value.length }),
    confirmText: t('admin.btnAccept'),
    cancelText: t('common.cancel'),
  })
  if (!ok) return
  isApprovingAll.value = true
  try {
    const res = await fetch(`${API_BASE_URL}/admin/reviews/sessions/approve-all`, {
      method: 'POST',
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      sessionReviews.value = []
      expandedSession.value = null
      clearApiCache('/stats/')
      feedback.showToast(t('admin.toastReviewApprovedAll'), 'success')
    } else {
      feedback.showToast(t('admin.toastReviewError'), 'error')
    }
  } catch (e) {
    console.error(e)
    feedback.showToast(t('admin.toastReviewError'), 'error')
  } finally {
    isApprovingAll.value = false
  }
}

const handleRejectAllSessions = async () => {
  const ok = await feedback.confirmDialog({
    title: t('admin.rejectAllBtn'),
    message: t('admin.confirmRejectAllSessions', { count: sessionReviews.value.length }),
    confirmText: t('admin.btnReject'),
    cancelText: t('common.cancel'),
    danger: true,
  })
  if (!ok) return
  isRejectingAll.value = true
  try {
    const res = await fetch(`${API_BASE_URL}/admin/reviews/sessions/reject-all`, {
      method: 'POST',
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      sessionReviews.value = []
      expandedSession.value = null
      feedback.showToast(t('admin.toastReviewRejectedAll'), 'success')
    } else {
      feedback.showToast(t('admin.toastReviewError'), 'error')
    }
  } catch (e) {
    console.error(e)
    feedback.showToast(t('admin.toastReviewError'), 'error')
  } finally {
    isRejectingAll.value = false
  }
}

watch(reviewTab, () => {
  fetchReviews(false)
})

watch(reviewRefreshTick, () => {
  fetchReviews(true)
})

onMounted(() => {
  fetchReviews(true)
})

onActivated(() => {
  // Odśwież cicho przy powrocie do zakładki tylko jeśli w międzyczasie zakończył się scraper
  if (pendingReviewsHint.value !== totalPendingReviews.value) {
    fetchReviews(true)
  }
})
</script>

<template>
  <div class="tab-content">
    <SkiLoader v-if="isLoadingReviews">{{ t('admin.loaderReviews') }}</SkiLoader>
    <SkiLoader v-if="isApprovingAll">{{ t('admin.loaderApproveAll') }}</SkiLoader>
    <SkiLoader v-if="isRejectingAll">{{ t('admin.loaderRejectAll') }}</SkiLoader>

    <div class="review-sub-tabs">
      <button type="button" :class="{ active: reviewTab === 'athletes' }" @click="reviewTab = 'athletes'">
        {{ t('admin.revSubAthletes', { count: athleteReviews.length }) }}
      </button>
      <button type="button" :class="{ active: reviewTab === 'sessions' }" @click="reviewTab = 'sessions'">
        {{ t('admin.revSubSessions', { count: sessionReviews.length }) }}
      </button>
      <button
        type="button"
        class="btn-refresh-summary review-refresh-btn"
        :disabled="isLoadingReviews"
        @click="fetchReviews(true)"
      >
        <span :class="{ spinning: isLoadingReviews }">🔄</span> {{ t('admin.refreshStateBtn') }}
      </button>
    </div>

    <div v-if="reviewTab === 'athletes'">
      <div v-if="athleteReviews.length > 0">
        <div class="actions-header">
          <p class="reviews-count-label">
            {{ t('admin.toVerifyCount', { count: athleteReviews.length }) }}
          </p>
          <button
            type="button"
            @click="handleApproveAllAthletes"
            class="btn-approve-all"
          >
            {{ t('admin.approveAllBtn') }}
          </button>
        </div>

        <!-- TABELA 3: KWARANTANNA SKOCZKÓW -->
        <div class="sj-table-wrap desktop-review-only">
          <table class="sj-table admin-review-table">
            <thead>
              <tr>
                <th>{{ t('admin.thFisCode') }}</th>
                <th>{{ t('admin.thAthlete') }}</th>
                <th>{{ t('admin.thStatus') }}</th>
                <th class="sj-num">{{ t('admin.thAction') }}</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="item in athleteReviews" :key="item.fis_code">
                <tr>
                  <td class="font-mono tabular-nums">{{ item.fis_code }}</td>
                  <td>
                    <strong>{{ item.new_data.full_name }}</strong>
                  </td>
                  <td>
                    <span :class="['badge', getAthleteReviewBadge(item).cls]">
                      {{ getAthleteReviewBadge(item).label }}
                    </span>
                  </td>
                  <td class="sj-num review-actions-cell">
                    <button
                      type="button"
                      @click="toggleAthleteDiff(item.fis_code)"
                      class="btn-icon"
                      :title="t('admin.showDiffTitle')"
                    >
                      🔍
                    </button>
                    <button
                      type="button"
                      @click="handleAthleteReview(item.fis_code, 'approve')"
                      class="btn-icon btn-approve"
                    >
                      ✅
                    </button>
                    <button
                      type="button"
                      @click="handleAthleteReview(item.fis_code, 'reject')"
                      class="btn-icon btn-reject"
                    >
                      ❌
                    </button>
                  </td>
                </tr>
                <tr v-if="expandedAthlete === item.fis_code" class="diff-row">
                  <td colspan="4" class="diff-td">
                    <div class="diff-viewer">
                      <div
                        v-for="(line, idx) in getDiff(item.old_data, item.new_data)"
                        :key="idx"
                        :class="['diff-line', line.type]"
                      >
                        {{ line.text }}
                      </div>
                    </div>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>

        <!-- KARTY MOBILNE KWARANTANNY: SKOCZKOWIE (<= 768px) -->
        <div class="review-cards-mobile">
          <div v-for="item in athleteReviews" :key="'mc_ath_' + item.fis_code" class="review-m-card">
            <div class="rmc-head">
              <div class="rmc-title-wrap">
                <strong class="rmc-title">{{ item.new_data.full_name }}</strong>
                <span class="rmc-code">FIS {{ item.fis_code }}</span>
              </div>
              <span :class="['badge', getAthleteReviewBadge(item).cls]">
                {{ getAthleteReviewBadge(item).label }}
              </span>
            </div>
            <div v-if="item.new_data.country || item.new_data.price != null" class="rmc-meta">
              <span v-if="item.new_data.country">{{ item.new_data.country }}</span>
              <span v-if="item.new_data.price != null">💰 {{ item.new_data.price }}</span>
            </div>
            <div class="rmc-actions">
              <button
                type="button"
                class="rmc-btn rmc-btn-preview"
                @click="toggleAthleteDiff(item.fis_code)"
              >
                🔍 {{ t('admin.btnPreview') }}
              </button>
              <button
                type="button"
                class="rmc-btn rmc-btn-approve"
                @click="handleAthleteReview(item.fis_code, 'approve')"
              >
                ✅ {{ t('admin.btnAccept') }}
              </button>
              <button
                type="button"
                class="rmc-btn rmc-btn-reject"
                @click="handleAthleteReview(item.fis_code, 'reject')"
              >
                ❌ {{ t('admin.btnReject') }}
              </button>
            </div>
            <div v-if="expandedAthlete === item.fis_code" class="rmc-diff-wrap">
              <div class="diff-viewer">
                <div
                  v-for="(line, idx) in getDiff(item.old_data, item.new_data)"
                  :key="idx"
                  :class="['diff-line', line.type]"
                >
                  {{ line.text }}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <p v-else class="empty-state">{{ t('admin.emptyRevAthletes') }}</p>
    </div>

    <div v-if="reviewTab === 'sessions'">
      <div v-if="sessionReviews.length > 0">
        <div class="actions-header">
          <p class="reviews-count-label">
            {{ t('admin.toVerifyCount', { count: sessionReviews.length }) }}
          </p>
          <div class="review-bulk-btns">
            <button
              type="button"
              @click="handleApproveAllSessions"
              class="btn-approve-all"
            >
              {{ t('admin.approveAllSessionsBtn') }}
            </button>
            <button
              type="button"
              @click="handleRejectAllSessions"
              class="btn-danger"
            >
              {{ t('admin.rejectAllBtn') }}
            </button>
          </div>
        </div>

        <!-- TABELA 4: KWARANTANNA SESJI -->
        <div class="sj-table-wrap desktop-review-only">
          <table class="sj-table admin-review-table">
            <thead>
              <tr>
                <th>Codex</th>
                <th>{{ t('admin.thContest') }}</th>
                <th>{{ t('admin.thPlaceSeasonDate') }}</th>
                <th class="sj-num">{{ t('admin.thActions') }}</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="item in sessionReviews" :key="item.codex">
                <tr>
                  <td class="font-mono tabular-nums">{{ item.codex }}</td>
                  <td>
                    <div class="review-contest-title">
                      <strong>{{ item.new_data.title || item.new_data.session_type }}</strong>
                      <span :class="['badge', getSessionReviewBadge(item).cls]">
                        {{ getSessionReviewBadge(item).label }}
                      </span>
                    </div>
                    <div
                      v-if="item.new_data.anomaly_flags && item.new_data.anomaly_flags.length > 0"
                      class="anomaly-flags-list"
                    >
                      <span
                        v-for="flag in item.new_data.anomaly_flags"
                        :key="flag"
                        class="anomaly-flag-chip"
                      >
                        {{ flag }}
                      </span>
                    </div>
                  </td>
                  <td>
                    <div class="review-place-row">
                      <span>{{ item.new_data.event_place || '-' }}</span>
                      <span v-if="item.new_data.season" class="sj-micro-tag">
                        {{ item.new_data.season }}
                      </span>
                    </div>
                    <div v-if="item.new_data.date" class="review-date-meta">
                      📅 {{ item.new_data.date }} {{ item.new_data.time || '' }}
                    </div>
                  </td>
                  <td class="sj-num review-actions-cell">
                    <button
                      type="button"
                      @click="toggleSessionDiff(item.codex)"
                      class="btn-icon"
                      :title="t('admin.showDiffTitle')"
                    >
                      🔍
                    </button>
                    <button
                      type="button"
                      @click="handleSessionReview(item.codex, 'approve')"
                      class="btn-icon btn-approve"
                    >
                      ✅
                    </button>
                    <button
                      type="button"
                      @click="handleSessionReview(item.codex, 'reject')"
                      class="btn-icon btn-reject"
                    >
                      ❌
                    </button>
                  </td>
                </tr>
                <tr v-if="expandedSession === item.codex" class="diff-row">
                  <td colspan="4" class="diff-td">
                    <div class="diff-viewer">
                      <div
                        v-for="(line, idx) in getDiff(item.old_data, item.new_data)"
                        :key="idx"
                        :class="['diff-line', line.type]"
                      >
                        {{ line.text }}
                      </div>
                    </div>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>

        <!-- KARTY MOBILNE KWARANTANNY: SESJE (<= 768px) -->
        <div class="review-cards-mobile">
          <div v-for="item in sessionReviews" :key="'mc_ses_' + item.codex" class="review-m-card">
            <div class="rmc-head">
              <div class="rmc-title-wrap">
                <strong class="rmc-title">{{ item.new_data.title || item.new_data.session_type }}</strong>
                <span class="rmc-code">Codex {{ item.codex }}</span>
              </div>
              <span :class="['badge', getSessionReviewBadge(item).cls]">
                {{ getSessionReviewBadge(item).label }}
              </span>
            </div>
            <div class="rmc-meta">
              <span>{{ item.new_data.event_place || '-' }}</span>
              <span v-if="item.new_data.season" class="sj-micro-tag">{{ item.new_data.season }}</span>
              <span v-if="item.new_data.date">📅 {{ item.new_data.date }} {{ item.new_data.time || '' }}</span>
            </div>
            <div
              v-if="item.new_data.anomaly_flags && item.new_data.anomaly_flags.length > 0"
              class="anomaly-flags-list"
            >
              <span
                v-for="flag in item.new_data.anomaly_flags"
                :key="flag"
                class="anomaly-flag-chip"
              >
                {{ flag }}
              </span>
            </div>
            <div class="rmc-actions">
              <button
                type="button"
                class="rmc-btn rmc-btn-preview"
                @click="toggleSessionDiff(item.codex)"
              >
                🔍 {{ t('admin.btnPreview') }}
              </button>
              <button
                type="button"
                class="rmc-btn rmc-btn-approve"
                @click="handleSessionReview(item.codex, 'approve')"
              >
                ✅ {{ t('admin.btnAccept') }}
              </button>
              <button
                type="button"
                class="rmc-btn rmc-btn-reject"
                @click="handleSessionReview(item.codex, 'reject')"
              >
                ❌ {{ t('admin.btnReject') }}
              </button>
            </div>
            <div v-if="expandedSession === item.codex" class="rmc-diff-wrap">
              <div class="diff-viewer">
                <div
                  v-for="(line, idx) in getDiff(item.old_data, item.new_data)"
                  :key="idx"
                  :class="['diff-line', line.type]"
                >
                  {{ line.text }}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <p v-else class="empty-state">{{ t('admin.emptyRevSessions') }}</p>
    </div>
  </div>
</template>

<style scoped>
.review-sub-tabs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;
}
.review-sub-tabs button:not(.btn-refresh-summary) {
  padding: 7px 14px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  border-radius: var(--radius-sm);
  cursor: pointer;
  color: var(--color-text-muted);
  font-weight: 500;
  font-size: 0.86rem;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.review-sub-tabs button:not(.btn-refresh-summary).active {
  background: var(--table-head-bg);
  border-color: var(--table-head-bg);
  color: var(--table-head-text);
  font-weight: 600;
}
.review-refresh-btn {
  margin-left: auto;
}

.actions-header {
  display: flex;
  justify-content: space-between;
  margin-bottom: 12px;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.reviews-count-label {
  margin: 0;
  font-size: 0.88rem;
  font-weight: 600;
  color: var(--color-text);
}
.review-bulk-btns {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.btn-approve-all {
  background: var(--color-success);
  color: #ffffff;
  padding: 8px 14px;
  border: none;
  border-radius: var(--radius-sm);
  font-weight: 600;
  font-size: 0.85rem;
  cursor: pointer;
}
.btn-approve-all:hover {
  filter: brightness(0.92);
}

.review-actions-cell {
  min-width: 140px;
}
.review-contest-title {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.review-place-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.review-date-meta {
  color: var(--color-text-muted);
  font-size: 0.78rem;
  margin-top: 3px;
  font-variant-numeric: tabular-nums;
}

.btn-icon {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 4px;
  padding: 4px 7px;
  cursor: pointer;
  font-size: 1rem;
  margin-left: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.btn-icon:hover {
  background: var(--color-surface-subtle);
}
.btn-approve:hover {
  background: var(--color-success-soft);
  border-color: var(--color-success-border);
}
.btn-reject:hover {
  background: var(--color-danger-soft);
  border-color: var(--color-danger-border);
}

.badge {
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 0.74rem;
  font-weight: 600;
}
.badge.new {
  background: var(--color-success-soft);
  color: var(--color-success-text);
}
.badge.modified {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}
.badge.unchanged {
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
  border: 1px solid var(--color-border);
}
.badge.deleted {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
}
.badge.anomaly {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border: 1px solid var(--color-danger-border);
}

.anomaly-flags-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 4px;
}
.anomaly-flag-chip {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border: 1px solid var(--color-danger-border);
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 0.72rem;
  font-family: var(--font-mono);
  font-weight: 600;
}

.diff-row:hover {
  background: transparent !important;
}
.diff-td {
  padding: 0 !important;
  background: #0f172a;
  border: none !important;
}
.diff-viewer {
  padding: 12px 14px;
  font-family: var(--font-mono);
  font-size: 0.82rem;
  line-height: 1.5;
  color: #cbd5e1;
  max-height: 350px;
  overflow-y: auto;
}
.diff-line {
  white-space: pre-wrap;
  padding: 1px 4px;
  border-radius: 2px;
}
.diff-line.added {
  background-color: rgba(34, 197, 94, 0.2);
  color: #86efac;
}
.diff-line.removed {
  background-color: rgba(239, 68, 68, 0.2);
  color: #fca5a5;
  text-decoration: line-through;
}
.diff-line.unchanged {
  opacity: 0.65;
  font-style: italic;
}

.review-cards-mobile {
  display: none;
}

@media (max-width: 768px) {
  .desktop-review-only {
    display: none;
  }
  .review-cards-mobile {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .actions-header {
    flex-direction: column;
    align-items: stretch;
  }
  .review-m-card {
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    padding: 12px;
    box-shadow: var(--shadow-card);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .rmc-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 8px;
  }
  .rmc-title-wrap {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  .rmc-title {
    font-size: 0.94rem;
    color: var(--color-text);
    word-break: break-word;
  }
  .rmc-code {
    font-size: 0.76rem;
    font-family: var(--font-mono);
    color: var(--color-text-muted);
  }
  .rmc-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    font-size: 0.82rem;
    color: var(--color-text-muted);
  }
  .rmc-actions {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
  .rmc-btn {
    min-height: 40px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface-subtle);
    color: var(--color-text);
    font-weight: 700;
    font-size: 0.78rem;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 6px;
  }
  .rmc-btn-approve {
    background: var(--color-success-soft);
    border-color: var(--color-success-border);
    color: var(--color-success-text);
  }
  .rmc-btn-reject {
    background: var(--color-danger-soft);
    border-color: var(--color-danger-border);
    color: var(--color-danger-text);
  }
  .rmc-diff-wrap {
    border-radius: var(--radius-sm);
    overflow: hidden;
    background: #0f172a;
  }
}
</style>
