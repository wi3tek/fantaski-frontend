<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { API_BASE_URL } from '@/api/client'
import { useFantasyPkConfig } from '@/composables/useFantasyPkConfig'
import { useI18n } from '@/i18n'
import { getAdminHeaders } from './adminShared'

const { t } = useI18n()
const { ensureFantasyPkConfig } = useFantasyPkConfig()

const isLoadingPkSettings = ref(false)
const isSavingPkSettings = ref(false)
const pkSettingsError = ref('')
const pkSettingsSuccess = ref('')
const pkSettingsDisabled = ref(false)
const pkTransferPolicy = ref<'1_bank_2' | '2_no_bank' | '2_bank_3'>('2_no_bank')
const pkTransferPenaltyPts = ref(20)
const pkDeadlineBasis = ref<'COMPETITION' | 'QUA'>('COMPETITION')
const pkDeadlineOffsetMinutes = ref<0 | 15 | 30 | 60>(0)
const pkMaxPerCountry = ref<1 | 2 | 3>(3)
const pkBonusFullSquad = ref(4)
const pkBonusCaptain = ref(4)
const pkBonusWildcard = ref(2)

interface ReplayTierSummary {
  seed_date: string
  competitions_replayed: number
  athletes_count: number
  history_points_written: number
}

interface ReplayPricesResponse {
  status: string
  season: string
  seasons?: string[]
  tiers: Record<string, ReplayTierSummary>
  seasons_results?: Record<string, Record<string, ReplayTierSummary>>
}

interface ReplayStatusResponse {
  is_running: boolean
  status: 'idle' | 'running' | 'completed' | 'failed'
  owner?: string | null
  seasons?: string[]
  tiers?: string[]
  stage_index?: number
  total_stages?: number
  current_season?: string | null
  current_tier?: string | null
  current_comp?: number
  total_comps?: number
  percent?: number
  message?: string
  result?: ReplayPricesResponse | null
  error?: string | null
}

const isReplayingPrices = ref(false)
const replayError = ref('')
const replayResult = ref<ReplayPricesResponse | null>(null)
const replayStatus = ref<ReplayStatusResponse | null>(null)
let replayPollTimer: ReturnType<typeof setInterval> | null = null

const stopReplayPolling = () => {
  if (replayPollTimer) {
    clearInterval(replayPollTimer)
    replayPollTimer = null
  }
}

const applyReplayStatus = (data: ReplayStatusResponse | null) => {
  replayStatus.value = data
  isReplayingPrices.value = Boolean(data?.is_running)
  if (!data?.is_running) {
    stopReplayPolling()
    if (data?.status === 'completed' && data.result) {
      replayResult.value = data.result
    } else if (data?.status === 'failed' && data.error) {
      replayError.value = data.error
    }
  }
}

const loadReplayStatus = async () => {
  try {
    const res = await fetch(`${API_BASE_URL}/fantasy-pk/admin/replay-prices/status`, {
      headers: getAdminHeaders(),
    })
    if (!res.ok) return
    const data: ReplayStatusResponse = await res.json()
    applyReplayStatus(data)
    if (data.is_running && !replayPollTimer) {
      startReplayPolling()
    }
  } catch {
    // quiet status polling fallback
  }
}

const startReplayPolling = () => {
  stopReplayPolling()
  replayPollTimer = setInterval(() => {
    loadReplayStatus()
  }, 1200)
}

const runReplay2027Prices = async () => {
  if (isReplayingPrices.value) return
  isReplayingPrices.value = true
  replayError.value = ''
  replayResult.value = null
  try {
    const res = await fetch(`${API_BASE_URL}/fantasy-pk/admin/replay-prices`, {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify({
        seasons: ['2026', '2027'],
        tiers: ['COC', 'WC', 'FC'],
        background: true,
      }),
    })
    if (res.status === 409) {
      await loadReplayStatus()
      startReplayPolling()
      return
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      replayError.value = err?.detail || `HTTP ${res.status}`
      isReplayingPrices.value = false
      return
    }
    const data: ReplayStatusResponse = await res.json()
    applyReplayStatus(data)
    if (data.is_running) {
      startReplayPolling()
    }
  } catch (e: any) {
    replayError.value = e?.message || t('admin.fantasyReplayError')
    isReplayingPrices.value = false
  }
}

const loadFantasyPkSettings = async () => {
  isLoadingPkSettings.value = true
  pkSettingsError.value = ''
  pkSettingsSuccess.value = ''
  pkSettingsDisabled.value = false
  try {
    const res = await fetch(`${API_BASE_URL}/fantasy-pk/admin/settings`, {
      headers: getAdminHeaders(),
    })
    if (res.status === 404 || res.status === 503) {
      pkSettingsDisabled.value = true
      return
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      pkSettingsError.value = err?.detail || `HTTP ${res.status}`
      return
    }
    const data = await res.json()
    pkTransferPolicy.value = data.transfer_policy || '2_no_bank'
    pkTransferPenaltyPts.value = Math.max(
      0,
      Math.min(50, Number(data.transfer_penalty_pts ?? 20)),
    )
    pkDeadlineBasis.value =
      String(data.deadline_basis || '').toUpperCase() === 'QUA' ? 'QUA' : 'COMPETITION'
    const rawOffset = Number(data.deadline_offset_minutes ?? 0)
    pkDeadlineOffsetMinutes.value = ([0, 15, 30, 60].includes(rawOffset) ? rawOffset : 0) as
      | 0
      | 15
      | 30
      | 60
    const rawCountryLimit = Number(data.max_per_country ?? 3)
    pkMaxPerCountry.value = ([1, 2, 3].includes(rawCountryLimit) ? rawCountryLimit : 3) as 1 | 2 | 3
    pkBonusFullSquad.value = Number(data.bonus_limits?.FULL_SQUAD ?? 4)
    pkBonusCaptain.value = Number(data.bonus_limits?.CAPTAIN ?? 4)
    pkBonusWildcard.value = Number(data.bonus_limits?.WILDCARD ?? 2)
  } catch (e: any) {
    pkSettingsError.value = e?.message || t('admin.fantasyLoadError')
  } finally {
    isLoadingPkSettings.value = false
  }
}

const saveFantasyPkSettings = async () => {
  isSavingPkSettings.value = true
  pkSettingsError.value = ''
  pkSettingsSuccess.value = ''
  try {
    const res = await fetch(`${API_BASE_URL}/fantasy-pk/admin/settings`, {
      method: 'PUT',
      headers: getAdminHeaders(),
      body: JSON.stringify({
        transfer_policy: pkTransferPolicy.value,
        transfer_penalty_pts: Math.max(0, Math.min(50, Math.round(Number(pkTransferPenaltyPts.value) || 0))),
        deadline_basis: pkDeadlineBasis.value,
        deadline_offset_minutes: pkDeadlineOffsetMinutes.value,
        max_per_country: pkMaxPerCountry.value,
        bonus_limits: {
          FULL_SQUAD: Math.max(0, Math.min(50, Number(pkBonusFullSquad.value) || 0)),
          CAPTAIN: Math.max(0, Math.min(50, Number(pkBonusCaptain.value) || 0)),
          WILDCARD: Math.max(0, Math.min(50, Number(pkBonusWildcard.value) || 0)),
        },
      }),
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      pkSettingsError.value = err?.detail || `HTTP ${res.status}`
      return
    }
    const data = await res.json()
    pkTransferPolicy.value = data.transfer_policy || pkTransferPolicy.value
    pkTransferPenaltyPts.value = Math.max(
      0,
      Math.min(50, Number(data.transfer_penalty_pts ?? pkTransferPenaltyPts.value)),
    )
    pkDeadlineBasis.value =
      String(data.deadline_basis || '').toUpperCase() === 'QUA' ? 'QUA' : 'COMPETITION'
    const rawOffset = Number(data.deadline_offset_minutes ?? pkDeadlineOffsetMinutes.value)
    pkDeadlineOffsetMinutes.value = ([0, 15, 30, 60].includes(rawOffset) ? rawOffset : 0) as
      | 0
      | 15
      | 30
      | 60
    const rawCountryLimit = Number(data.max_per_country ?? pkMaxPerCountry.value)
    pkMaxPerCountry.value = ([1, 2, 3].includes(rawCountryLimit) ? rawCountryLimit : 3) as 1 | 2 | 3
    pkBonusFullSquad.value = Number(data.bonus_limits?.FULL_SQUAD ?? pkBonusFullSquad.value)
    pkBonusCaptain.value = Number(data.bonus_limits?.CAPTAIN ?? pkBonusCaptain.value)
    pkBonusWildcard.value = Number(data.bonus_limits?.WILDCARD ?? pkBonusWildcard.value)
    await ensureFantasyPkConfig(true)
    pkSettingsSuccess.value = t('admin.fantasySaveSuccess', {
      count: data.updated_clubs_count ?? 0,
    })
  } catch (e: any) {
    pkSettingsError.value = e?.message || t('admin.fantasySaveError')
  } finally {
    isSavingPkSettings.value = false
  }
}

onMounted(() => {
  loadFantasyPkSettings()
  loadReplayStatus()
})

onUnmounted(() => {
  stopReplayPolling()
})
</script>

<template>
  <div class="tab-content">
    <div class="admin-card">
      <div class="admin-card-header">
        <h3>⚙️ {{ t('admin.fantasyTitle') }}</h3>
        <p class="subtitle">{{ t('admin.fantasySubtitle') }}</p>
      </div>

      <div v-if="isLoadingPkSettings" class="pk-admin-msg">
        {{ t('common.loading') }}
      </div>
      <div v-else-if="pkSettingsDisabled" class="pk-admin-alert warn">
        {{ t('admin.fantasyDisabledMsg') }}
      </div>
      <form v-else class="pk-options-form" @submit.prevent="saveFantasyPkSettings">
        <div class="pk-opt-section">
          <h4>{{ t('admin.fantasyDeadlineHeading') }}</h4>
          <div class="pk-deadline-grid">
            <label class="pk-policy-card" :class="{ active: pkDeadlineBasis === 'COMPETITION' }">
              <input v-model="pkDeadlineBasis" type="radio" value="COMPETITION" />
              <div>
                <strong>{{ t('admin.fantasyDeadlineBasisCompTitle') }}</strong>
                <small>{{ t('admin.fantasyDeadlineBasisCompDesc') }}</small>
              </div>
            </label>

            <label class="pk-policy-card" :class="{ active: pkDeadlineBasis === 'QUA' }">
              <input v-model="pkDeadlineBasis" type="radio" value="QUA" />
              <div>
                <strong>{{ t('admin.fantasyDeadlineBasisQuaTitle') }}</strong>
                <small>{{ t('admin.fantasyDeadlineBasisQuaDesc') }}</small>
              </div>
            </label>
          </div>

          <div class="pk-offset-wrap">
            <span class="pk-offset-label">{{ t('admin.fantasyDeadlineOffsetLabel') }}</span>
            <div class="pk-offset-grid">
              <label
                v-for="opt in ([
                  { value: 0, label: t('admin.fantasyDeadlineOffset0') },
                  { value: 15, label: t('admin.fantasyDeadlineOffset15') },
                  { value: 30, label: t('admin.fantasyDeadlineOffset30') },
                  { value: 60, label: t('admin.fantasyDeadlineOffset60') },
                ] as const)"
                :key="opt.value"
                class="pk-offset-pill"
                :class="{ active: pkDeadlineOffsetMinutes === opt.value }"
              >
                <input v-model.number="pkDeadlineOffsetMinutes" type="radio" :value="opt.value" />
                <span>{{ opt.label }}</span>
              </label>
            </div>
          </div>
        </div>

        <div class="pk-opt-section">
          <h4>{{ t('admin.fantasyTransfersHeading') }}</h4>
          <div class="pk-policy-grid">
            <label class="pk-policy-card" :class="{ active: pkTransferPolicy === '1_bank_2' }">
              <input v-model="pkTransferPolicy" type="radio" value="1_bank_2" />
              <div>
                <strong>{{ t('admin.fantasyPolicy1Bank2Title') }}</strong>
                <small>{{ t('admin.fantasyPolicy1Bank2Desc') }}</small>
              </div>
            </label>

            <label class="pk-policy-card" :class="{ active: pkTransferPolicy === '2_no_bank' }">
              <input v-model="pkTransferPolicy" type="radio" value="2_no_bank" />
              <div>
                <strong>{{ t('admin.fantasyPolicy2NoBankTitle') }}</strong>
                <small>{{ t('admin.fantasyPolicy2NoBankDesc') }}</small>
              </div>
            </label>

            <label class="pk-policy-card" :class="{ active: pkTransferPolicy === '2_bank_3' }">
              <input v-model="pkTransferPolicy" type="radio" value="2_bank_3" />
              <div>
                <strong>{{ t('admin.fantasyPolicy2Bank3Title') }}</strong>
                <small>{{ t('admin.fantasyPolicy2Bank3Desc') }}</small>
              </div>
            </label>
          </div>

          <div class="pk-penalty-row">
            <div class="pk-penalty-copy">
              <strong>{{ t('admin.fantasyTransferPenaltyLabel') }}</strong>
              <small>{{ t('admin.fantasyTransferPenaltyHint') }}</small>
            </div>
            <label class="pk-penalty-input-wrap">
              <span class="pk-penalty-minus">−</span>
              <input
                v-model.number="pkTransferPenaltyPts"
                type="number"
                min="0"
                max="50"
                step="1"
              />
              <span class="pk-penalty-unit">{{ t('common.pts') }}</span>
            </label>
          </div>
        </div>

        <div class="pk-opt-section">
          <h4>{{ t('admin.fantasyCountryLimitHeading') }}</h4>
          <p class="pk-opt-hint">{{ t('admin.fantasyCountryLimitSub') }}</p>
          <div class="pk-country-limit-grid">
            <label
              v-for="opt in ([
                { value: 1, label: t('admin.fantasyCountryLimit1') },
                { value: 2, label: t('admin.fantasyCountryLimit2') },
                { value: 3, label: t('admin.fantasyCountryLimit3') },
              ] as const)"
              :key="opt.value"
              class="pk-offset-pill"
              :class="{ active: pkMaxPerCountry === opt.value }"
            >
              <input v-model.number="pkMaxPerCountry" type="radio" :value="opt.value" />
              <span>{{ opt.label }}</span>
            </label>
          </div>
        </div>

        <div class="pk-opt-section">
          <h4>{{ t('admin.fantasyBonusesHeading') }}</h4>
          <div class="pk-bonus-inputs">
            <label class="pk-bonus-field">
              <span>{{ t('fantasyPk.bonusFullSquad') }}</span>
              <input v-model.number="pkBonusFullSquad" type="number" min="0" max="50" />
            </label>
            <label class="pk-bonus-field">
              <span>{{ t('fantasyPk.bonusCaptain') }}</span>
              <input v-model.number="pkBonusCaptain" type="number" min="0" max="50" />
            </label>
            <label class="pk-bonus-field">
              <span>{{ t('fantasyPk.bonusWildcard') }}</span>
              <input v-model.number="pkBonusWildcard" type="number" min="0" max="50" />
            </label>
          </div>
        </div>

        <div v-if="pkSettingsError" class="pk-admin-alert err">
          ⚠️ {{ pkSettingsError }}
        </div>
        <div v-if="pkSettingsSuccess" class="pk-admin-alert ok">
          ✓ {{ pkSettingsSuccess }}
        </div>

        <div class="pk-opt-actions">
          <button type="submit" class="btn-primary" :disabled="isSavingPkSettings">
            {{ isSavingPkSettings ? t('common.saving') : t('admin.fantasySaveBtn') }}
          </button>
        </div>
      </form>
    </div>

    <div class="admin-card pk-replay-card">
      <div class="pk-replay-head">
        <div>
          <h3>🔄 {{ t('admin.fantasyReplayTitle') }}</h3>
          <p class="subtitle">{{ t('admin.fantasyReplaySub') }}</p>
        </div>
        <div class="pk-replay-head-actions">
          <span v-if="isReplayingPrices" class="pk-lock-badge">
            🔒 {{ t('admin.fantasyReplayLocked') }}
          </span>
          <button
            type="button"
            class="btn-primary"
            :disabled="isReplayingPrices"
            @click="runReplay2027Prices"
          >
            {{ isReplayingPrices ? t('admin.fantasyReplayRunning') : t('admin.fantasyReplayBtn') }}
          </button>
        </div>
      </div>

      <div v-if="isReplayingPrices && replayStatus" class="pk-replay-progress">
        <div class="pk-replay-progress-meta tabular-nums">
          <span>{{ replayStatus.message || t('admin.fantasyReplayRunning') }}</span>
          <strong>{{ replayStatus.percent ?? 0 }}%</strong>
        </div>
        <div class="pk-progress-track" role="progressbar" :aria-valuenow="replayStatus.percent ?? 0" aria-valuemin="0" aria-valuemax="100">
          <div class="pk-progress-fill" :style="{ width: `${Math.max(4, Math.min(100, replayStatus.percent ?? 0))}%` }"></div>
        </div>
      </div>

      <div v-if="replayError" class="pk-admin-alert err">
        ⚠️ {{ replayError }}
      </div>

      <div v-if="replayResult && !isReplayingPrices" class="pk-admin-alert ok pk-replay-summary">
        <div class="pk-replay-summary-head">
          ✓ {{
            t('admin.fantasyReplaySuccess', {
              season: replayResult.seasons?.join(' → ') || replayResult.season,
            })
          }}
        </div>
        <div v-if="replayResult.seasons_results" class="pk-replay-compact-list">
          <div
            v-for="(seasonTiers, seasonKey) in replayResult.seasons_results"
            :key="seasonKey"
            class="pk-replay-compact-row"
          >
            <strong class="pk-replay-season-label">{{ seasonKey }}</strong>
            <div class="pk-replay-tier-chips">
              <span
                v-for="(tierInfo, tierKey) in seasonTiers"
                :key="`${seasonKey}_${tierKey}`"
                class="pk-replay-tier-chip tabular-nums"
              >
                <strong>{{ tierKey }}:</strong>
                {{
                  t('admin.fantasyReplayTierShort', {
                    comps: tierInfo.competitions_replayed,
                    athletes: tierInfo.athletes_count,
                  })
                }}
              </span>
            </div>
          </div>
        </div>
        <div v-else class="pk-replay-tier-chips">
          <span
            v-for="(tierInfo, tierKey) in replayResult.tiers"
            :key="tierKey"
            class="pk-replay-tier-chip tabular-nums"
          >
            <strong>{{ tierKey }}:</strong>
            {{
              t('admin.fantasyReplayTierShort', {
                comps: tierInfo.competitions_replayed,
                athletes: tierInfo.athletes_count,
              })
            }}
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pk-admin-msg {
  padding: 16px 0;
  color: var(--color-text-muted);
  font-size: 0.9rem;
}

.pk-options-form {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.pk-opt-section h4 {
  margin: 0 0 10px;
  font-size: 0.95rem;
  font-weight: 700;
  color: var(--color-text);
}

.pk-policy-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.pk-deadline-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 12px;
}

.pk-offset-wrap {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.pk-offset-label {
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.pk-offset-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.pk-opt-hint {
  margin: -4px 0 10px;
  font-size: 0.8rem;
  color: var(--color-text-muted);
}

.pk-country-limit-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.pk-offset-pill {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 9px 10px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text);
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.pk-offset-pill.active {
  border-color: var(--color-primary);
  background: var(--color-info-soft);
  color: var(--color-primary-hover);
}

.pk-offset-pill input {
  margin: 0;
}

.pk-policy-card {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.pk-policy-card.active {
  border-color: var(--color-primary);
  background: var(--color-info-soft);
}

.pk-policy-card strong {
  display: block;
  font-size: 0.88rem;
  color: var(--color-text);
  margin-bottom: 3px;
}

.pk-policy-card small {
  display: block;
  font-size: 0.76rem;
  color: var(--color-text-muted);
  line-height: 1.35;
}

.pk-bonus-inputs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.pk-bonus-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 0.84rem;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.pk-bonus-field input {
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 0.92rem;
  font-weight: 700;
}

.pk-penalty-row {
  margin-top: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 11px 14px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
}

.pk-penalty-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pk-penalty-copy strong {
  font-size: 0.86rem;
  color: var(--color-text);
}

.pk-penalty-copy small {
  font-size: 0.76rem;
  color: var(--color-text-muted);
}

.pk-penalty-input-wrap {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.pk-penalty-minus {
  font-weight: 800;
  color: var(--color-danger-text);
}

.pk-penalty-input-wrap input {
  width: 78px;
  padding: 7px 9px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 0.92rem;
  font-weight: 700;
  text-align: center;
}

.pk-penalty-unit {
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--color-text-secondary);
}

.pk-admin-alert {
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  font-size: 0.84rem;
  font-weight: 600;
}

.pk-admin-alert.warn {
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  color: var(--color-warning-text);
}

.pk-admin-alert.err {
  background: var(--color-danger-soft);
  border: 1px solid var(--color-danger-border);
  color: var(--color-danger-text);
}

.pk-admin-alert.ok {
  background: var(--color-success-soft);
  border: 1px solid var(--color-success-border);
  color: var(--color-success-text);
}

.pk-opt-actions {
  display: flex;
  justify-content: flex-end;
}

.pk-replay-card {
  margin-top: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.pk-replay-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}

.pk-replay-head h3 {
  margin: 0 0 3px;
  font-size: 1rem;
}

.pk-replay-head .subtitle {
  margin: 0;
  font-size: 0.82rem;
  color: var(--color-text-muted);
}

.pk-replay-head-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.pk-lock-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-warning-border);
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  font-size: 0.78rem;
  font-weight: 700;
}

.pk-replay-progress {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
}

.pk-replay-progress-meta {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.82rem;
  color: var(--color-text-secondary);
}

.pk-progress-track {
  width: 100%;
  height: 7px;
  border-radius: 999px;
  background: var(--color-border);
  overflow: hidden;
}

.pk-progress-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--color-primary);
  transition: width 0.25s ease;
}

.pk-replay-summary {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pk-replay-summary-head {
  font-weight: 700;
}

.pk-replay-compact-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pk-replay-compact-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.pk-replay-season-label {
  min-width: 42px;
  font-size: 0.82rem;
  font-weight: 800;
  color: var(--color-text);
}

.pk-replay-tier-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pk-replay-tier-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: var(--radius-sm);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  color: var(--color-text);
  font-size: 0.76rem;
}

@media (max-width: 768px) {
  .pk-policy-grid,
  .pk-deadline-grid,
  .pk-country-limit-grid,
  .pk-bonus-inputs,
  .pk-replay-tiers-grid {
    grid-template-columns: 1fr;
  }

  .pk-offset-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
