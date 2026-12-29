<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { API_BASE_URL, clearApiCache } from '@/api/client'
import { useI18n } from '@/i18n'
import { getAdminHeaders } from './adminShared'

const { t, bcp47Locale } = useI18n()

const modelInfo = ref<any>(null)
const isTrainingModel = ref(false)
const isLoadingModelInfo = ref(false)
const modelTrainingMessage = ref<string | null>(null)
let modelPollTimer: ReturnType<typeof setInterval> | null = null

const backtestStatus = ref<any>(null)
const isRunningBacktest = ref(false)
let backtestPollTimer: ReturnType<typeof setInterval> | null = null

const hyperparamsBundle = ref<any>(null)
const autotuneStatus = ref<any>(null)
const isAutoTuning = ref(false)
const isStoppingAutotune = ref(false)
let autotunePollTimer: ReturnType<typeof setInterval> | null = null

const stopModelPolling = () => {
  if (modelPollTimer) {
    clearInterval(modelPollTimer)
    modelPollTimer = null
  }
}

const stopBacktestPolling = () => {
  if (backtestPollTimer) {
    clearInterval(backtestPollTimer)
    backtestPollTimer = null
  }
}

const stopAutotunePolling = () => {
  if (autotunePollTimer) {
    clearInterval(autotunePollTimer)
    autotunePollTimer = null
  }
}

const loadModelInfo = async () => {
  isLoadingModelInfo.value = true
  try {
    const res = await fetch(`${API_BASE_URL}/prediction/model-info`, {
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      const data = await res.json()
      modelInfo.value = data
      isTrainingModel.value = Boolean(
        data.training_status?.is_training ?? data.metadata?.is_training,
      )
      if (isTrainingModel.value && !modelPollTimer) {
        startModelPolling()
      } else if (!isTrainingModel.value && modelPollTimer) {
        stopModelPolling()
      }
    }
  } catch (e) {
    console.error('Błąd pobierania stanu modelu:', e)
  } finally {
    isLoadingModelInfo.value = false
  }
}

const startModelPolling = () => {
  stopModelPolling()
  modelPollTimer = setInterval(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/prediction/model-info`, {
        headers: getAdminHeaders(),
      })
      if (res.ok) {
        const data = await res.json()
        modelInfo.value = data
        isTrainingModel.value = Boolean(
          data.training_status?.is_training ?? data.metadata?.is_training,
        )
        if (!isTrainingModel.value) {
          stopModelPolling()
          clearApiCache('/prediction/')
          if (data.training_status?.error) {
            modelTrainingMessage.value = t('admin.msgTrainErr', {
              error: data.training_status.error,
            })
          } else {
            modelTrainingMessage.value = t('admin.msgTrainOk')
          }
          setTimeout(() => {
            modelTrainingMessage.value = null
          }, 10000)
        }
      }
    } catch (e) {
      console.error(e)
    }
  }, 2000)
}

const loadHyperparams = async () => {
  try {
    const res = await fetch(`${API_BASE_URL}/prediction/hyperparams`, {
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      hyperparamsBundle.value = await res.json()
    }
  } catch (e) {
    console.error('Błąd pobierania hiperparametrów:', e)
  }
}

const resetHyperparams = async () => {
  if (!confirm(t('admin.confirmResetHyper'))) return
  try {
    const res = await fetch(`${API_BASE_URL}/prediction/hyperparams/reset`, {
      method: 'POST',
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      hyperparamsBundle.value = await res.json()
      modelTrainingMessage.value = t('admin.msgResetHyperOk')
    }
  } catch (e: any) {
    alert(t('admin.errNetwork', { msg: e.message }))
  }
}

const loadAutotuneStatus = async () => {
  try {
    const res = await fetch(`${API_BASE_URL}/prediction/autotune/status`, {
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      const data = await res.json()
      autotuneStatus.value = data
      isAutoTuning.value = Boolean(data.is_running)
      if (isAutoTuning.value && !autotunePollTimer) {
        startAutotunePolling()
      } else if (!isAutoTuning.value && autotunePollTimer) {
        stopAutotunePolling()
      }
    }
  } catch (e) {
    console.error('Błąd pobierania statusu Auto-Tunera:', e)
  }
}

const startAutotunePolling = () => {
  stopAutotunePolling()
  autotunePollTimer = setInterval(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/prediction/autotune/status`, {
        headers: getAdminHeaders(),
      })
      if (res.ok) {
        const data = await res.json()
        autotuneStatus.value = data
        isAutoTuning.value = Boolean(data.is_running)
        if (!isAutoTuning.value) {
          stopAutotunePolling()
          isStoppingAutotune.value = false
          clearApiCache('/prediction/')
          await loadHyperparams()
          await loadModelInfo()
          await loadBacktestStatus()
        }
      }
    } catch (e) {
      console.error(e)
    }
  }, 2500)
}

const triggerAutoTune = async () => {
  if (isAutoTuning.value) return
  if (!confirm(t('admin.confirmAutotune'))) return
  try {
    const res = await fetch(`${API_BASE_URL}/prediction/autotune/start`, {
      method: 'POST',
      headers: getAdminHeaders(),
    })
    const data = await res.json()
    if (res.ok) {
      isAutoTuning.value = true
      await loadAutotuneStatus()
      startAutotunePolling()
    } else {
      alert(t('admin.errPrefix', { msg: data.detail || t('admin.errAutotuneStart') }))
    }
  } catch (e: any) {
    alert(t('admin.errNetwork', { msg: e.message }))
  }
}

const triggerStopAutoTune = async () => {
  if (isStoppingAutotune.value) return
  isStoppingAutotune.value = true
  try {
    await fetch(`${API_BASE_URL}/prediction/autotune/stop`, {
      method: 'POST',
      headers: getAdminHeaders(),
    })
  } catch (e) {
    console.error(e)
  } finally {
    setTimeout(() => {
      isStoppingAutotune.value = false
    }, 2500)
  }
}

const loadBacktestStatus = async () => {
  try {
    const res = await fetch(`${API_BASE_URL}/prediction/backtest/status`, {
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      const data = await res.json()
      backtestStatus.value = data
      isRunningBacktest.value = Boolean(data.is_running)
      if (isRunningBacktest.value && !backtestPollTimer) {
        startBacktestPolling()
      } else if (!isRunningBacktest.value && backtestPollTimer) {
        stopBacktestPolling()
      }
    }
  } catch (e) {
    console.error('Błąd pobierania statusu backtestu:', e)
  }
}

const startBacktestPolling = () => {
  stopBacktestPolling()
  backtestPollTimer = setInterval(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/prediction/backtest/status`, {
        headers: getAdminHeaders(),
      })
      if (res.ok) {
        const data = await res.json()
        backtestStatus.value = data
        isRunningBacktest.value = Boolean(data.is_running)
        if (!isRunningBacktest.value) {
          stopBacktestPolling()
        }
      }
    } catch (e) {
      console.error(e)
    }
  }, 2500)
}

const triggerWalkForwardBacktest = async () => {
  if (isRunningBacktest.value) return
  try {
    const res = await fetch(`${API_BASE_URL}/prediction/backtest/start`, {
      method: 'POST',
      headers: getAdminHeaders(),
    })
    const data = await res.json()
    if (res.ok) {
      isRunningBacktest.value = true
      await loadBacktestStatus()
      startBacktestPolling()
    } else {
      alert(t('admin.errPrefix', { msg: data.detail || t('admin.errBacktestStart') }))
    }
  } catch (e: any) {
    alert(t('admin.errNetwork', { msg: e.message }))
  }
}

const triggerModelRetrain = async () => {
  if (!confirm(t('admin.confirmRetrain'))) return
  modelTrainingMessage.value = null
  try {
    const res = await fetch(`${API_BASE_URL}/prediction/retrain`, {
      method: 'POST',
      headers: getAdminHeaders(),
    })
    const data = await res.json()
    if (res.ok) {
      isTrainingModel.value = true
      modelTrainingMessage.value = data.message || t('admin.msgRetrainStarted')
      await loadModelInfo()
      startModelPolling()
    } else {
      alert(t('admin.errPrefix', { msg: data.detail || t('admin.errRetrainStart') }))
    }
  } catch (e: any) {
    alert(t('admin.errNetwork', { msg: e.message }))
  }
}

onMounted(() => {
  loadModelInfo()
  loadBacktestStatus()
  loadHyperparams()
  loadAutotuneStatus()
})

onUnmounted(() => {
  stopModelPolling()
  stopBacktestPolling()
  stopAutotunePolling()
})
</script>

<template>
  <div class="tab-content">
    <div class="admin-card">
      <div class="admin-card-header flex-between">
        <div>
          <h3>{{ t('admin.nnTitle') }}</h3>
          <p class="subtitle">
            {{ t('admin.nnSub', { features: modelInfo?.metadata?.input_features || 25 }) }}
          </p>
        </div>
        <div class="header-badges">
          <span
            v-if="modelInfo?.needs_retrain && !isTrainingModel"
            class="status-pill-indicator pill-running"
          >
            <span class="status-dot"></span>
            {{ t('admin.nnNeedsRetrain', { count: modelInfo?.new_sessions_since_train || 1 }) }}
          </span>
          <span
            class="status-pill-indicator"
            :class="isTrainingModel ? 'pill-running' : 'pill-idle'"
          >
            <span class="status-dot"></span>
            {{ isTrainingModel ? t('admin.nnStatusTraining') : (modelInfo?.is_trained ? t('admin.nnStatusTrained') : t('admin.nnStatusUntrained')) }}
          </span>
        </div>
      </div>

      <div class="nn-suggestion-banner">
        <span>💡</span>
        <div>
          <strong>{{ t('admin.nnTipTitle') }}</strong> {{ t('admin.nnTipDesc') }}
        </div>
      </div>

      <div v-if="modelInfo && !modelInfo.is_trained && !isTrainingModel" class="nn-warning-banner">
        <span>⚠️</span>
        <div>
          <strong>{{ t('admin.nnWarnTitle') }}</strong> {{ t('admin.nnWarnDesc') }}
        </div>
      </div>

      <div v-if="isTrainingModel" class="live-progress-box mb-4">
        <div class="progress-header">
          <div class="progress-title">
            <span>{{ t('admin.nnProgTitle') }}</span>
            <strong>{{ modelInfo?.training_status?.message || t('admin.nnProgDefaultMsg') }}</strong>
          </div>
          <div class="progress-stat">
            <template v-if="modelInfo?.training_status?.current_epoch">
              {{ t('admin.nnEpochProg', { epoch: modelInfo.training_status.current_epoch, total: modelInfo.training_status.total_epochs || 40 }) }}
            </template>
            {{ modelInfo?.training_status?.percent_complete ?? 0 }}%
          </div>
        </div>

        <div class="progress-bar-bg mb-3">
          <div
            class="progress-bar-fill fill-running"
            :style="{ width: `${Math.max(5, modelInfo?.training_status?.percent_complete ?? 10)}%` }"
          ></div>
        </div>
        <p class="nn-training-subhint">{{ t('admin.nnProgSubhint') }}</p>
      </div>

      <div v-if="modelInfo" class="nn-model-status">
        <h4>{{ t('admin.nnMetricsTitle') }}</h4>
        <div class="nn-metrics-grid">
          <div class="nn-metric-card">
            <span class="metric-label">{{ t('admin.nnStatusLabel') }}</span>
            <strong class="metric-value" :class="modelInfo.is_trained ? 'text-green' : 'text-red'">
              {{ modelInfo.is_trained ? t('admin.nnStatusReady') : `❌ ${t('admin.nnStatusUntrained')}` }}
            </strong>
          </div>
          <div class="nn-metric-card" v-if="modelInfo.metadata?.trained_at">
            <span class="metric-label">{{ t('admin.nnLastTrain') }}</span>
            <strong class="metric-value">{{ new Date(modelInfo.metadata.trained_at).toLocaleString(bcp47Locale) }}</strong>
          </div>
          <div class="nn-metric-card" v-if="modelInfo.metadata?.sample_count">
            <span class="metric-label">{{ t('admin.nnSamples') }}</span>
            <strong class="metric-value">{{ modelInfo.metadata.sample_count.toLocaleString(bcp47Locale) }}</strong>
          </div>
          <div class="nn-metric-card" v-if="modelInfo.metadata?.mae_distance_meters_approx != null">
            <span class="metric-label">{{ t('admin.nnMaeDist') }}</span>
            <strong class="metric-value">~{{ modelInfo.metadata.mae_distance_meters_approx }} m</strong>
          </div>
          <div class="nn-metric-card" v-if="modelInfo.metadata?.val_loss != null">
            <span class="metric-label">{{ t('admin.nnValLoss') }}</span>
            <strong class="metric-value">{{ modelInfo.metadata.val_loss.toFixed(5) }}</strong>
          </div>
          <div class="nn-metric-card" v-if="modelInfo.metadata?.input_features">
            <span class="metric-label">{{ t('admin.nnInputFeatures') }}</span>
            <strong class="metric-value">{{ modelInfo.metadata.input_features }}</strong>
          </div>
          <div class="nn-metric-card" v-if="modelInfo.tracked_athletes_count">
            <span class="metric-label">{{ t('admin.nnTrackedAthletes') }}</span>
            <strong class="metric-value">{{ modelInfo.tracked_athletes_count }}</strong>
          </div>
          <div class="nn-metric-card" v-if="modelInfo.metadata?.epochs != null">
            <span class="metric-label">{{ t('admin.nnEpochs') }}</span>
            <strong class="metric-value">
              {{ modelInfo.metadata.epochs }}<template v-if="modelInfo.metadata?.best_epoch"> (best: {{ modelInfo.metadata.best_epoch }})</template>
            </strong>
          </div>
          <div class="nn-metric-card" v-if="modelInfo.metadata?.training_seasons_range">
            <span class="metric-label">{{ t('admin.nnSeasonWindow') }}</span>
            <strong class="metric-value font-mono">{{ modelInfo.metadata.training_seasons_range }}</strong>
          </div>
        </div>
      </div>

      <div v-else-if="isLoadingModelInfo" class="nn-loading">
        <span class="spinning">🔄</span> {{ t('admin.nnLoading') }}
      </div>

      <div
        v-if="modelTrainingMessage"
        class="nn-message"
        :class="modelTrainingMessage.startsWith('✅') ? 'nn-message-success' : (modelTrainingMessage.startsWith('❌') ? 'nn-message-error' : 'nn-message-info')"
      >
        {{ modelTrainingMessage }}
      </div>

      <div class="action-footer nn-action-footer">
        <button
          type="button"
          @click="triggerModelRetrain"
          :disabled="isTrainingModel || isAutoTuning"
          class="btn-primary"
        >
          <span>🧠</span> {{ isTrainingModel ? t('admin.nnTraining') : t('admin.nnTrainBtn') }}
        </button>
        <button
          type="button"
          @click="triggerWalkForwardBacktest"
          :disabled="isRunningBacktest || isTrainingModel || isAutoTuning"
          class="btn-secondary"
        >
          <span>📊</span> {{ isRunningBacktest ? t('admin.nnBacktestRunning') : t('admin.nnBacktestBtn') }}
        </button>
        <button
          v-if="!isAutoTuning"
          type="button"
          @click="triggerAutoTune"
          :disabled="isRunningBacktest || isTrainingModel"
          class="btn-secondary"
        >
          <span>🎯</span> {{ t('admin.nnAutotuneBtn') }}
        </button>
        <button
          v-else
          type="button"
          @click="triggerStopAutoTune"
          :disabled="isStoppingAutotune || autotuneStatus?.stop_requested"
          class="btn-danger"
        >
          <span>⏹️</span> {{ isStoppingAutotune ? t('admin.stopping') : t('admin.nnAutotuneStopBtn') }}
        </button>
        <button
          type="button"
          @click="() => { loadModelInfo(); loadBacktestStatus(); loadHyperparams(); }"
          :disabled="isLoadingModelInfo"
          class="btn-refresh-summary"
        >
          <span :class="{ spinning: isLoadingModelInfo }">🔄</span> {{ t('admin.nnRefreshBtn') }}
        </button>
      </div>

      <!-- Sekcja MongoDB Hyperparams & Auto-Tuner -->
      <div class="nn-backtest-section mt-6">
        <div class="nn-backtest-header flex-between">
          <div>
            <h4>{{ t('admin.nnHyperTitle') }}</h4>
            <p class="subtitle">
              {{ t('admin.nnHyperSub') }}
            </p>
          </div>
          <button
            v-if="hyperparamsBundle?.source === 'autotuned'"
            type="button"
            @click="resetHyperparams"
            :disabled="isAutoTuning || isTrainingModel"
            class="btn-refresh-summary"
          >
            <span>↩️</span> {{ t('admin.nnResetHyperBtn') }}
          </button>
        </div>

        <div v-if="isAutoTuning" class="live-progress-box mt-3 mb-4">
          <div class="progress-header">
            <div class="progress-title">
              <span>{{ t('admin.nnAutotuneProgTitle', { done: autotuneStatus?.trials_done || 0, total: autotuneStatus?.trials_total || 16 }) }}</span>
              <strong>{{ autotuneStatus?.message || t('admin.nnAutotuneDefaultMsg') }}</strong>
            </div>
            <div class="progress-stat font-mono">
              {{ autotuneStatus?.percent_complete ?? 0 }}% • {{ autotuneStatus?.elapsed_seconds ?? 0 }}s
            </div>
          </div>
          <div class="progress-bar-bg">
            <div class="progress-bar-fill fill-running" :style="{ width: `${Math.max(5, autotuneStatus?.percent_complete ?? 5)}%` }"></div>
          </div>
        </div>

        <div v-if="autotuneStatus?.results" class="nn-message mb-3" :class="autotuneStatus.results.improved ? 'nn-message-success' : 'nn-message-info'">
          {{ autotuneStatus.message || (autotuneStatus.results.improved ? t('admin.nnAutotuneImproved', { label: autotuneStatus.results.best_candidate_label }) : t('admin.nnAutotuneKept')) }}
        </div>

        <div v-if="hyperparamsBundle?.params" class="nn-metrics-grid mb-3">
          <div class="nn-metric-card">
            <span class="metric-label">{{ t('admin.nnConfigSource') }}</span>
            <strong class="metric-value" :class="hyperparamsBundle.source === 'autotuned' ? 'text-green' : ''">
              {{ hyperparamsBundle.source === 'autotuned' ? t('admin.nnSourceTuned') : t('admin.nnSourceDefault') }}
            </strong>
          </div>
          <div class="nn-metric-card">
            <span class="metric-label">{{ t('admin.nnHalfLifeCompQua') }}</span>
            <strong class="metric-value font-mono">{{ hyperparamsBundle.params.comp_half_life_days }}d / {{ hyperparamsBundle.params.qua_half_life_days }}d</strong>
          </div>
          <div class="nn-metric-card">
            <span class="metric-label">{{ t('admin.nnHalfLifeTrialTrain') }}</span>
            <strong class="metric-value font-mono">{{ hyperparamsBundle.params.trial_half_life_days }}d / {{ hyperparamsBundle.params.training_half_life_days }}d</strong>
          </div>
          <div class="nn-metric-card">
            <span class="metric-label">{{ t('admin.nnWeekendWeights') }}</span>
            <strong class="metric-value font-mono">{{ hyperparamsBundle.params.weekend_qua_weight }} / {{ hyperparamsBundle.params.weekend_trial_weight }} / {{ hyperparamsBundle.params.weekend_training_weight }}</strong>
          </div>
          <div class="nn-metric-card">
            <span class="metric-label">{{ t('admin.nnLossBlend') }}</span>
            <strong class="metric-value font-mono">{{ Math.round(hyperparamsBundle.params.loss_quality_weight * 100) }}% / {{ Math.round(hyperparamsBundle.params.points_blend_quality_weight * 100) }}%</strong>
          </div>
          <div class="nn-metric-card">
            <span class="metric-label">{{ t('admin.nnLrDropoutWin') }}</span>
            <strong class="metric-value font-mono">{{ hyperparamsBundle.params.lr }} / {{ hyperparamsBundle.params.dropout }} / {{ hyperparamsBundle.params.rolling_window_seasons }} {{ t('admin.nnYearsUnit') }}</strong>
          </div>
        </div>
      </div>

      <!-- Walk-Forward Backtest -->
      <div class="nn-backtest-section mt-6">
        <div class="nn-backtest-header">
          <div>
            <h4>{{ t('admin.nnBtTitle') }}</h4>
            <p class="subtitle">
              {{ t('admin.nnBtSub') }}
            </p>
          </div>
        </div>

        <div v-if="isRunningBacktest" class="live-progress-box mb-4">
          <div class="progress-header">
            <div class="progress-title">
              <span>{{ t('admin.nnBtProgTitle') }}</span>
              <strong>{{ backtestStatus?.message || t('admin.nnBtDefaultMsg') }}</strong>
            </div>
            <div class="progress-stat font-mono">{{ backtestStatus?.percent_complete ?? 0 }}%</div>
          </div>
          <div class="progress-bar-bg">
            <div class="progress-bar-fill fill-running" :style="{ width: `${Math.max(5, backtestStatus?.percent_complete ?? 5)}%` }"></div>
          </div>
        </div>

        <div v-if="backtestStatus?.error" class="nn-message nn-message-error">
          {{ t('admin.nnBtErrorPrefix', { error: backtestStatus.error }) }}
        </div>

        <div v-if="backtestStatus?.results?.overall" class="nn-backtest-results">
          <div class="nn-metrics-grid mb-4">
            <div class="nn-metric-card">
              <span class="metric-label">{{ t('admin.nnBtComps') }}</span>
              <strong class="metric-value font-mono">{{ backtestStatus.results.overall.competitions_evaluated }}</strong>
            </div>
            <div class="nn-metric-card">
              <span class="metric-label">{{ t('admin.nnBtTop30') }}</span>
              <strong class="metric-value text-green font-mono">{{ backtestStatus.results.overall.top30_hit_pct }}%</strong>
            </div>
            <div class="nn-metric-card">
              <span class="metric-label">{{ t('admin.nnBtTop10') }}</span>
              <strong class="metric-value text-blue font-mono">{{ backtestStatus.results.overall.top10_hit_pct }}%</strong>
            </div>
            <div class="nn-metric-card">
              <span class="metric-label">{{ t('admin.nnBtPodium') }}</span>
              <strong class="metric-value text-yellow font-mono">{{ backtestStatus.results.overall.podium_hit_pct }}%</strong>
            </div>
            <div class="nn-metric-card">
              <span class="metric-label">{{ t('admin.nnBtWinnerTop3') }}</span>
              <strong class="metric-value font-mono">{{ backtestStatus.results.overall.winner_top3_pct }}%</strong>
            </div>
            <div class="nn-metric-card">
              <span class="metric-label">{{ t('admin.nnBtRankMae') }}</span>
              <strong class="metric-value font-mono">{{ backtestStatus.results.overall.avg_rank_mae }} {{ t('admin.nnBtPosUnit') }}</strong>
            </div>
            <div class="nn-metric-card">
              <span class="metric-label">{{ t('admin.nnBtSpearman') }}</span>
              <strong class="metric-value font-mono">{{ backtestStatus.results.overall.spearman_corr }}</strong>
            </div>
            <div class="nn-metric-card">
              <span class="metric-label">{{ t('admin.nnBtDistMae') }}</span>
              <strong class="metric-value font-mono">~{{ backtestStatus.results.overall.dist_mae_m }} m</strong>
            </div>
          </div>

          <!-- TABELA 6: WALK-FORWARD BACKTEST -->
          <div class="sj-table-wrap" v-if="backtestStatus.results.folds?.length">
            <table class="sj-table density-compact sj-sticky-first admin-backtest-table">
              <thead>
                <tr>
                  <th>{{ t('admin.thBtSeason') }}</th>
                  <th class="sj-num">{{ t('admin.thBtSamples') }}</th>
                  <th class="sj-num">{{ t('admin.thBtComps') }}</th>
                  <th class="sj-num">{{ t('admin.thBtTop30') }}</th>
                  <th class="sj-num">{{ t('admin.thBtTop10') }}</th>
                  <th class="sj-num">{{ t('admin.thBtPodium') }}</th>
                  <th class="sj-num">{{ t('admin.thBtWinTop3') }}</th>
                  <th class="sj-num">{{ t('admin.thBtRankMae') }}</th>
                  <th class="sj-num">{{ t('admin.thBtSpearman') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="fold in backtestStatus.results.folds" :key="fold.season">
                  <td class="font-mono"><strong>{{ fold.season }}</strong></td>
                  <td class="sj-num font-mono">{{ fold.train_samples.toLocaleString(bcp47Locale) }}</td>
                  <td class="sj-num font-mono">{{ fold.competitions_evaluated }}</td>
                  <td class="sj-num font-mono text-green">{{ fold.top30_hit_pct }}%</td>
                  <td class="sj-num font-mono text-blue">{{ fold.top10_hit_pct }}%</td>
                  <td class="sj-num font-mono">{{ fold.podium_hit_pct }}%</td>
                  <td class="sj-num font-mono">{{ fold.winner_top3_pct }}%</td>
                  <td class="sj-num font-mono">{{ fold.avg_rank_mae }}</td>
                  <td class="sj-num font-mono">{{ fold.spearman_corr }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.header-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.nn-suggestion-banner {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  border-radius: var(--radius-md);
  padding: 13px 16px;
  margin-bottom: 16px;
  font-size: 0.88rem;
  line-height: 1.5;
  color: var(--color-warning-text);
}
.nn-suggestion-banner span {
  font-size: 1.25rem;
  flex-shrink: 0;
}

.nn-warning-banner {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  background: var(--color-danger-soft);
  border: 1px solid var(--color-danger-border);
  border-radius: var(--radius-md);
  padding: 12px 15px;
  margin-bottom: 16px;
  font-size: 0.86rem;
  line-height: 1.45;
  color: var(--color-danger-text);
}

.nn-training-subhint {
  margin: 4px 0 0 0;
  font-size: 0.8rem;
  color: var(--color-text-muted);
}

.nn-model-status {
  margin-top: 8px;
  margin-bottom: 18px;
}
.nn-model-status h4 {
  font-size: 0.98rem;
  font-weight: 700;
  margin: 0 0 12px 0;
  color: var(--color-text);
}

.nn-metrics-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 10px;
}
.nn-metric-card {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.nn-metric-card .metric-label {
  font-size: 0.74rem;
  color: var(--color-text-muted);
  font-weight: 600;
}
.nn-metric-card .metric-value {
  font-size: 1rem;
  color: var(--color-text);
}

.nn-loading {
  padding: 24px;
  text-align: center;
  color: var(--color-text-muted);
}

.nn-message {
  padding: 12px 16px;
  border-radius: var(--radius-md);
  font-size: 0.88rem;
  margin-bottom: 16px;
}
.nn-message-success {
  background: var(--color-success-soft);
  border: 1px solid var(--color-success-border);
  color: var(--color-success-text);
}
.nn-message-error {
  background: var(--color-danger-soft);
  border: 1px solid var(--color-danger-border);
  color: var(--color-danger-text);
}
.nn-message-info {
  background: var(--color-info-soft);
  border: 1px solid var(--color-info-border);
  color: var(--color-info-text);
}

.nn-backtest-section {
  border-top: 1px solid var(--color-border-subtle);
  padding-top: 18px;
}
.nn-backtest-header h4 {
  margin: 0 0 4px 0;
  font-size: 1.02rem;
  color: var(--color-text);
}
.nn-backtest-results {
  margin-top: 14px;
}

@media (max-width: 768px) {
  .nn-metrics-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
}

@media (max-width: 440px) {
  .nn-metrics-grid {
    grid-template-columns: 1fr;
  }
}
</style>
