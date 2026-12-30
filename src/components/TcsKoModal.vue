<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { api } from '@/api/client'
import { useAuth } from '@/stores/auth'
import { useI18n } from '@/i18n'
import CountryFlag from '@/components/CountryFlag.vue'
import SkiLoader from '@/components/SkiLoader.vue'

export interface TcsKoTarget {
  place?: string | null
  country?: string | null
  date?: string | null
  season?: string | null
  event_id?: string | null
}

interface TcsKoJumper {
  qua_rank: number
  ko_seed?: number
  bib?: number | null
  fis_code: number | null
  name: string
  country: string
  qua_points: number | null
  qua_distance: number | null
  price: number | null
  recent_ranks: Array<number | string | null>
}

interface TcsKoPair {
  pair_no: number
  seed_no: number
  challenger: TcsKoJumper
  favorite: TcsKoJumper
  qua_pts_gap: number | null
  is_close_duel: boolean
  lucky_loser_watch: boolean
}

interface TcsKoResponse {
  ready: boolean
  place: string
  country?: string
  qua_session_id?: string
  qua_date?: string
  source?: 'official_startlist' | 'qua_calculated'
  message?: string
  pairs: TcsKoPair[]
}

const props = withDefaults(
  defineProps<{
    open: boolean
    target: TcsKoTarget | null
    countries?: Record<string, string>
  }>(),
  {
    countries: () => ({}),
  },
)

const auth = useAuth()

const emit = defineEmits<{
  (e: 'close'): void
}>()

const { t } = useI18n()

const loading = ref(false)
const errorMsg = ref<string | null>(null)
const data = ref<TcsKoResponse | null>(null)
const rulesOpen = ref(false)
const onlyClose = ref(false)
const searchQuery = ref('')

const handleKeydown = (e: KeyboardEvent) => {
  if (!props.open) return
  if (e.key === 'Escape') {
    if (rulesOpen.value) {
      rulesOpen.value = false
    } else {
      emit('close')
    }
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      window.addEventListener('keydown', handleKeydown)
    } else {
      rulesOpen.value = false
      window.removeEventListener('keydown', handleKeydown)
    }
  },
  { immediate: true },
)

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeydown)
})

const loadPairings = async (target: TcsKoTarget) => {
  loading.value = true
  errorMsg.value = null
  data.value = null
  rulesOpen.value = false
  onlyClose.value = false
  searchQuery.value = ''
  try {
    const params = new URLSearchParams()
    if (target.place) params.set('place', String(target.place))
    if (target.date) params.set('date', String(target.date).slice(0, 10))
    if (target.season) params.set('season', String(target.season))
    if (target.event_id) params.set('event_id', String(target.event_id))
    data.value = await api.get<TcsKoResponse>(`/stats/tcs-ko-pairings?${params.toString()}`)
  } catch (e: any) {
    errorMsg.value = e?.message || t('sessions.koErrLoad')
  } finally {
    loading.value = false
  }
}

watch(
  () => [props.open, props.target] as const,
  ([isOpen, target]) => {
    if (isOpen && target) {
      loadPairings(target)
    }
  },
  { immediate: true },
)

const filteredPairs = computed<TcsKoPair[]>(() => {
  const list = [...(data.value?.pairs || [])]
  list.sort((a, b) => a.pair_no - b.pair_no)
  const q = searchQuery.value.trim().toLowerCase()
  return list.filter((p) => {
    if (onlyClose.value && !p.is_close_duel) return false
    if (!q) return true
    const hay = `${p.challenger.name} ${p.challenger.country} ${p.favorite.name} ${p.favorite.country}`.toLowerCase()
    return hay.includes(q)
  })
})

const getKoSlot = (j: TcsKoJumper): number => j.ko_seed ?? j.qua_rank

const pairRowsOrder = (pair: TcsKoPair): [TcsKoJumper, TcsKoJumper] => [pair.challenger, pair.favorite]

const formatKoForm = (ranks?: Array<number | string | null>): string => {
  const list = (ranks || [])
    .filter((r) => r !== null && r !== undefined && String(r).trim() !== '')
    .slice(0, 5)
  return list.length > 0 ? list.join(' · ') : '—'
}

const resolvedCountry = computed(() => {
  const c = data.value?.country || props.target?.country
  return c && c !== 'FIS' ? c : ''
})
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="ko-modal-backdrop" @click.self="emit('close')">
      <div class="ko-modal" role="dialog" aria-modal="true" :aria-label="t('sessions.koModalTitle')">
        <div class="ko-modal-header">
          <div class="ko-modal-title-wrap">
            <CountryFlag v-if="resolvedCountry" :code="resolvedCountry" size="sm" />
            <div class="ko-modal-heading">
              <h3>{{ t('sessions.koModalTitle') }}</h3>
              <p class="ko-modal-sub">
                {{ data?.place || target?.place }}
                <template v-if="data?.source === 'official_startlist'">
                  · {{ t('sessions.koSourceStartlist') }}
                </template>
                <template v-else-if="data?.qua_date">
                  · {{ t('sessions.koQuaRef', { date: data.qua_date }) }}
                </template>
              </p>
            </div>
          </div>
          <div class="ko-header-actions">
            <button
              type="button"
              class="ko-info-btn"
              :class="{ active: rulesOpen }"
              :aria-expanded="rulesOpen"
              :aria-label="t('sessions.koRulesBtnTitle')"
              :title="t('sessions.koRulesBtnTitle')"
              @click="rulesOpen = !rulesOpen"
            >
              ?
            </button>
            <button type="button" class="ko-modal-close" @click="emit('close')" :aria-label="t('common.close')">
              ✕
            </button>
          </div>
        </div>

        <div v-if="rulesOpen" class="ko-rules-popover" role="region" :aria-label="t('sessions.koRulesBtnTitle')">
          <div class="ko-rules-popover-top">
            <strong>{{ t('sessions.koRulesBtnTitle') }}</strong>
            <button type="button" class="ko-rules-popover-close" @click="rulesOpen = false" :aria-label="t('common.close')">
              ✕
            </button>
          </div>
          <p class="ko-rules-text">{{ t('sessions.koRulesBanner') }}</p>
          <div class="ko-rules-close-note">
            <span class="ko-close-swatch" aria-hidden="true"></span>
            <span>{{ t('sessions.koCloseLegend') }}</span>
          </div>
        </div>

        <div v-if="loading" class="ko-modal-state">
          <SkiLoader size="md" :text="t('common.loading')" />
        </div>

        <div v-else-if="errorMsg" class="ko-modal-state ko-modal-err">
          {{ errorMsg }}
        </div>

        <div v-else-if="data && !data.ready" class="ko-modal-state ko-modal-not-ready">
          <p>{{ data.message }}</p>
        </div>

        <div v-else-if="data?.ready" class="ko-modal-body">
          <div class="ko-controls-bar">
            <div class="ko-controls-row">
              <input
                v-model="searchQuery"
                type="search"
                class="ko-search-input"
                :placeholder="t('sessions.koSearchPlaceholder')"
              />
              <label class="ko-close-toggle">
                <input v-model="onlyClose" type="checkbox" />
                <span>{{ t('sessions.koFilterClose') }}</span>
              </label>
            </div>
            <p class="ko-close-hint">
              <span class="ko-close-swatch" aria-hidden="true"></span>
              <span>{{ t('sessions.koCloseLegend') }}</span>
            </p>
          </div>

          <div v-if="filteredPairs.length === 0" class="ko-modal-state">
            {{ t('sessions.koEmptyFiltered') }}
          </div>

          <div v-else class="ko-table-wrap">
            <table class="ko-table sj-table sj-table--no-zebra">
              <thead>
                <tr>
                  <th class="ko-col-pair">{{ t('sessions.koThPair') }}</th>
                  <th class="ko-col-seed">{{ t('sessions.koThSeed') }}</th>
                  <th class="ko-col-name">{{ t('sessions.koThJumper') }}</th>
                  <th class="ko-col-num ko-col-dist">{{ t('sessions.koThDist') }}</th>
                  <th class="ko-col-num ko-col-pts">{{ t('sessions.koThPts') }}</th>
                  <th v-if="auth.hasEsm.value" class="ko-col-num ko-col-esm ko-hide-xs" :title="t('common.priceEsmHint')">{{ t('sessions.koThEsm') }}</th>
                  <th class="ko-col-form ko-hide-sm">{{ t('sessions.koThForm') }}</th>
                </tr>
              </thead>
              <tbody
                v-for="(pair, pIdx) in filteredPairs"
                :key="pair.pair_no"
                class="ko-pair-group"
                :class="{ 'is-zebra': pIdx % 2 === 1, 'is-close': pair.is_close_duel }"
              >
                <tr
                  v-for="(jumper, jIdx) in pairRowsOrder(pair)"
                  :key="`${pair.pair_no}_${jIdx}`"
                  :class="jIdx === 0 ? 'ko-row-top' : 'ko-row-bottom'"
                >
                  <td v-if="jIdx === 0" rowspan="2" class="ko-pair-cell">
                    <span class="ko-pair-idx">{{ pair.pair_no }}</span>
                    <span
                      v-if="pair.qua_pts_gap != null"
                      class="ko-pair-gap"
                      :class="{ close: pair.is_close_duel }"
                      :title="pair.is_close_duel ? t('sessions.koCloseDuelBadge') : undefined"
                    >
                      Δ {{ Math.abs(pair.qua_pts_gap).toFixed(1) }}
                    </span>
                  </td>
                  <td class="ko-seed-cell">
                    <span class="ko-seed-num" :class="{ fav: getKoSlot(jumper) <= 25 }">
                      #{{ getKoSlot(jumper) }}
                    </span>
                  </td>
                  <td class="ko-name-cell">
                    <div class="ko-jumper-inline">
                      <CountryFlag
                        v-if="jumper.country"
                        :code="jumper.country"
                        size="sm"
                        :title="countries[jumper.country] || jumper.country"
                      />
                      <RouterLink
                        v-if="jumper.fis_code"
                        :to="`/athletes/${jumper.fis_code}`"
                        class="ko-jumper-link"
                        @click="emit('close')"
                      >
                        {{ jumper.name }}
                      </RouterLink>
                      <span v-else class="ko-jumper-text">{{ jumper.name }}</span>
                      <span
                        v-if="jumper.qua_rank && getKoSlot(jumper) !== jumper.qua_rank"
                        class="ko-qua-eq"
                        :title="t('sessions.koQuaRankHint', { rank: jumper.qua_rank })"
                      >
                        (Q{{ jumper.qua_rank }})
                      </span>
                    </div>
                  </td>
                  <td class="ko-num-cell ko-dist-cell">
                    <template v-if="jumper.qua_distance != null">{{ jumper.qua_distance.toFixed(1) }}<span class="ko-unit">&nbsp;m</span></template>
                    <template v-else>—</template>
                  </td>
                  <td class="ko-num-cell ko-pts-cell">
                    <template v-if="jumper.qua_points != null">{{ jumper.qua_points.toFixed(1) }}</template>
                    <template v-else>—</template>
                  </td>
                  <td v-if="auth.hasEsm.value" class="ko-num-cell ko-esm-cell ko-hide-xs">
                    <template v-if="jumper.price != null">{{ Number(jumper.price).toFixed(1) }}</template>
                    <template v-else>—</template>
                  </td>
                  <td class="ko-form-cell ko-hide-sm">
                    {{ formatKoForm(jumper.recent_ranks) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.ko-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 10600;
  background: rgba(8, 13, 24, 0.72);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.ko-modal {
  position: relative;
  width: min(920px, 100%);
  max-height: 90vh;
  background: var(--color-surface);
  color: var(--color-text);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  box-shadow: 0 22px 54px rgba(0, 0, 0, 0.45);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.ko-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--color-border-subtle);
  background: var(--color-surface-subtle);
  flex-shrink: 0;
}

.ko-modal-title-wrap {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.ko-modal-heading {
  min-width: 0;
}

.ko-modal-title-wrap h3 {
  margin: 0;
  font-size: 1.02rem;
  font-weight: 800;
  line-height: 1.25;
}

.ko-modal-sub {
  margin: 2px 0 0;
  font-size: 0.78rem;
  color: var(--color-text-muted);
}

.ko-header-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.ko-info-btn,
.ko-modal-close {
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text);
  width: 32px;
  height: 32px;
  border-radius: var(--radius-sm);
  font-size: 0.92rem;
  font-weight: 700;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
}

.ko-info-btn {
  color: var(--color-text-secondary);
}

.ko-info-btn:hover,
.ko-info-btn.active {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary);
}

.ko-rules-popover {
  position: absolute;
  top: 56px;
  right: 14px;
  width: min(440px, calc(100% - 28px));
  z-index: 25;
  padding: 12px 14px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.35);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ko-rules-popover-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 0.82rem;
  color: var(--color-text);
}

.ko-rules-popover-close {
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
  font-size: 0.85rem;
  padding: 2px 4px;
  line-height: 1;
}

.ko-rules-text {
  margin: 0;
  font-size: 0.78rem;
  line-height: 1.45;
  color: var(--color-text-secondary);
}

.ko-rules-close-note {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding-top: 7px;
  border-top: 1px solid var(--color-border-subtle);
  font-size: 0.75rem;
  line-height: 1.4;
  color: var(--color-text-muted);
}

.ko-modal-state {
  padding: 36px 20px;
  text-align: center;
  color: var(--color-text-muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.ko-modal-err {
  color: var(--color-danger-text);
}

.ko-modal-body {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  flex: 1;
}

.ko-controls-bar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--color-border-subtle);
  background: var(--color-surface);
  flex-shrink: 0;
}

.ko-controls-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.ko-close-hint {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 0.72rem;
  line-height: 1.35;
  color: var(--color-text-muted);
}

.ko-close-swatch {
  display: inline-block;
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--color-warning);
  flex-shrink: 0;
}

.ko-close-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--color-text-secondary);
  cursor: pointer;
}

.ko-search-input {
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text);
  font-size: 0.8rem;
  min-width: 210px;
}

.ko-table-wrap {
  overflow-y: auto;
  overflow-x: auto;
  flex: 1;
}

.ko-table {
  font-size: 0.84rem;
}

.ko-table thead th {
  position: sticky;
  top: 0;
  z-index: 2;
  padding: 7px 10px;
}

.ko-col-pair {
  width: 58px;
  text-align: center !important;
}

.ko-col-seed {
  width: 46px;
  text-align: center !important;
}

.ko-col-num {
  text-align: right !important;
  width: 72px;
}

.ko-col-esm {
  width: 84px;
  white-space: nowrap;
}

.ko-col-form {
  width: 120px;
}

.ko-pair-group {
  background: var(--color-surface);
}

.ko-pair-group.is-zebra {
  background: var(--color-surface-subtle);
}

.ko-pair-group:hover {
  background: var(--color-primary-soft);
}

.ko-table td {
  padding: 6px 10px;
  color: var(--color-text-secondary);
  vertical-align: middle;
}

.ko-row-top td:not(.ko-pair-cell) {
  border-bottom: 1px dashed var(--color-border-subtle);
}

.ko-row-bottom td,
.ko-pair-cell {
  border-bottom: 1px solid var(--color-border);
}

.ko-pair-cell {
  text-align: center;
  vertical-align: middle;
  padding: 6px 8px;
  border-right: 1px solid var(--color-border-subtle);
}

.ko-pair-group.is-close .ko-pair-cell {
  box-shadow: inset 3px 0 0 var(--color-warning);
}

.ko-pair-idx {
  display: block;
  font-weight: 800;
  font-size: 0.86rem;
  color: var(--color-text);
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}

.ko-pair-gap {
  display: block;
  margin-top: 2px;
  font-size: 0.68rem;
  font-weight: 600;
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.ko-pair-gap.close {
  color: var(--color-warning-text);
  font-weight: 700;
}

.ko-seed-cell {
  text-align: center;
  white-space: nowrap;
}

.ko-seed-num {
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
}

.ko-seed-num.fav {
  color: var(--color-primary);
}

.ko-name-cell {
  min-width: 170px;
}

.ko-jumper-inline {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.ko-jumper-link,
.ko-jumper-text {
  font-weight: 600;
  color: var(--color-text);
  text-decoration: none;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ko-jumper-link:hover {
  color: var(--color-primary);
  text-decoration: underline;
}

.ko-qua-eq {
  font-size: 0.72rem;
  color: var(--color-text-muted);
  font-weight: 600;
  white-space: nowrap;
}

.ko-num-cell {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.ko-pts-cell {
  font-weight: 700;
  color: var(--color-text);
}

.ko-esm-cell {
  color: var(--color-text-muted);
}

.ko-form-cell {
  font-size: 0.75rem;
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

@media (max-width: 720px) {
  .ko-hide-sm {
    display: none;
  }
  .ko-modal-backdrop {
    padding: 0;
    align-items: stretch;
  }
  .ko-modal {
    width: 100%;
    height: 100dvh;
    max-height: 100dvh;
    border-radius: 0;
    border: none;
  }
  .ko-modal-header {
    padding: 10px 12px;
  }
  .ko-modal-title-wrap h3 {
    font-size: 0.96rem;
  }
  .ko-controls-bar {
    padding: 8px 12px;
    gap: 5px;
  }
  .ko-controls-row {
    gap: 8px;
  }
  .ko-search-input {
    width: 100%;
    min-width: 0;
  }
  .ko-rules-popover {
    top: 52px;
    left: 10px;
    right: 10px;
    width: auto;
  }
  .ko-table {
    font-size: 0.78rem;
  }
  .ko-table thead th,
  .ko-table td {
    padding: 5px 6px;
  }
}

@media (max-width: 520px) {
  .ko-hide-xs {
    display: none;
  }
  .ko-table {
    width: 100%;
    table-layout: fixed;
  }
  .ko-table thead th,
  .ko-table td {
    padding: 5px 4px;
  }
  .ko-pair-cell {
    padding: 5px 2px;
  }
  .ko-col-pair {
    width: 42px;
  }
  .ko-col-seed {
    width: 32px;
  }
  .ko-col-name {
    width: auto;
  }
  .ko-col-dist {
    width: 54px;
  }
  .ko-col-pts {
    width: 48px;
  }
  .ko-name-cell {
    min-width: 0;
    overflow: hidden;
  }
  .ko-jumper-inline {
    gap: 5px;
    width: 100%;
    overflow: hidden;
  }
  .ko-jumper-link,
  .ko-jumper-text {
    min-width: 0;
    flex: 0 1 auto;
  }
  .ko-qua-eq {
    flex-shrink: 0;
    font-size: 0.68rem;
  }
  .ko-unit {
    font-size: 0.7em;
  }
}
</style>
