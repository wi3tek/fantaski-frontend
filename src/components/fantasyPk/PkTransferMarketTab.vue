<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from '@/i18n'
import CountryFlag from '@/components/CountryFlag.vue'
import FormStrip from '@/components/FormStrip.vue'
import AppIcon from '@/components/AppIcon.vue'
import { buildFormStripItems } from '@/utils/formBadges'
import {
  fmtPkDelta,
  fmtPkPrice,
  roundPkMoney,
  type PkMarketAthlete,
  type PkStartListMeta,
} from './types'

const props = defineProps<{
  athletes: PkMarketAthlete[]
  seasonCurrent?: string
  seasonPrev?: string
  startList: PkStartListMeta
  currentSquadCodes: number[]
  countryCounts: Record<string, number>
  maxPerCountry: number
  availableFunds: number
  currentSquadValue: number
  isLocked: boolean
  replacingTarget: {
    zone: 'starter' | 'bench'
    index: number
    currentAthlete: PkMarketAthlete | null
  } | null
  pricesPending?: boolean
  lockedPlace?: string
  isLoading: boolean
}>()

const emit = defineEmits<{
  (e: 'pick-athlete', athlete: PkMarketAthlete): void
  (e: 'remove-athlete', fisCode: number): void
  (e: 'clear-replace-target'): void
}>()

const { t } = useI18n()

const searchInputRef = ref<HTMLInputElement | null>(null)
const focusSearch = () => {
  searchInputRef.value?.focus({ preventScroll: true })
}
defineExpose({ focusSearch })

const searchQuery = ref('')
const selectedCountry = ref('ALL')
const sortBy = ref<'price_desc' | 'price_asc' | 'delta_desc' | 'avg_desc' | 'coc_pts_curr_desc' | 'coc_pts_prev_desc'>('price_desc')
const onlyStartList = ref<boolean>(false)

const formatSeasonShort = (s?: string): string => {
  const yr = Number(s)
  if (!s || Number.isNaN(yr) || s.length !== 4) return s || ''
  return `${String(yr - 1).slice(-2)}/${String(yr).slice(-2)}`
}

const currSeasonLabel = computed(() => formatSeasonShort(props.seasonCurrent) || 'akt.')
const prevSeasonLabel = computed(() => formatSeasonShort(props.seasonPrev) || 'poprz.')

watch(
  () => props.startList.found,
  (found) => {
    if (!found) {
      onlyStartList.value = false
    }
  },
  { immediate: true },
)

const squadSet = computed(() => new Set(props.currentSquadCodes))

const availableCountries = computed(() => {
  const set = new Set<string>()
  for (const a of props.athletes) {
    if (a.country_code) set.add(a.country_code.toUpperCase())
  }
  return Array.from(set).sort()
})

const activeCountryList = computed(() =>
  Object.entries(props.countryCounts)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
)

const remainingBudgetForPick = computed(() => {
  const replacedPrice = props.replacingTarget?.currentAthlete?.price ?? 0
  return roundPkMoney(props.availableFunds - props.currentSquadValue + replacedPrice)
})

const getCountryCountAfterPick = (code: string): number => {
  const c = code.toUpperCase()
  const base = props.countryCounts[c] || 0
  const replacingSame = props.replacingTarget?.currentAthlete?.country_code?.toUpperCase() === c
  return replacingSame ? base : base + 1
}

const getPickDisabledReason = (athlete: PkMarketAthlete): string | null => {
  if (props.isLocked) return t('fantasyPk.lockBadge')
  if (squadSet.value.has(athlete.fis_code)) return t('fantasyPk.inSquadBadge')
  if (!props.replacingTarget && props.currentSquadCodes.length >= 8) {
    return t('fantasyPk.squadFullHint')
  }
  if (getCountryCountAfterPick(athlete.country_code) > props.maxPerCountry) {
    return t('fantasyPk.errCountryLimit', {
      country: athlete.country_code,
      max: props.maxPerCountry,
    })
  }
  if (roundPkMoney(athlete.price) > remainingBudgetForPick.value + 1e-6) {
    return t('fantasyPk.errBudgetShort', {
      price: fmtPkPrice(athlete.price),
      left: fmtPkPrice(Math.max(0, remainingBudgetForPick.value)),
    })
  }
  return null
}

const filteredAthletes = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const list = props.athletes.filter((a) => {
    if (onlyStartList.value && props.startList.found && !a.on_start_list) return false
    if (selectedCountry.value !== 'ALL' && a.country_code.toUpperCase() !== selectedCountry.value) {
      return false
    }
    if (q) {
      const hay = `${a.full_name} ${a.country_code}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })

  return list.sort((a, b) => {
    if (sortBy.value === 'price_asc') return a.price - b.price || a.full_name.localeCompare(b.full_name)
    if (sortBy.value === 'delta_desc') return (b.price_delta || 0) - (a.price_delta || 0) || b.price - a.price
    if (sortBy.value === 'avg_desc') return (b.last_coc_points_avg || 0) - (a.last_coc_points_avg || 0) || b.price - a.price
    if (sortBy.value === 'coc_pts_curr_desc') {
      return (b.coc_pts_current || 0) - (a.coc_pts_current || 0) || b.price - a.price || a.full_name.localeCompare(b.full_name)
    }
    if (sortBy.value === 'coc_pts_prev_desc') {
      return (b.coc_pts_prev || 0) - (a.coc_pts_prev || 0) || b.price - a.price || a.full_name.localeCompare(b.full_name)
    }
    return b.price - a.price || a.full_name.localeCompare(b.full_name)
  })
})
</script>

<template>
  <div class="pk-market-wrap">
    <!-- Locked / waiting for prices notice -->
    <div v-if="isLocked" class="market-locked-banner" role="status">
      <AppIcon name="clock" :size="15" />
      <span>
        {{
          pricesPending && lockedPlace
            ? t('fantasyPk.marketLockedPricesMsg', { place: lockedPlace })
            : t('fantasyPk.marketLockedGenericMsg')
        }}
      </span>
    </div>

    <!-- Active replace target banner -->
    <div v-if="replacingTarget" class="replace-banner">
      <div class="rb-copy">
        <AppIcon name="refresh" :size="15" />
        <span v-if="replacingTarget.currentAthlete">
          {{
            t('fantasyPk.marketReplacingNamed', {
              name: replacingTarget.currentAthlete.full_name,
              price: fmtPkPrice(replacingTarget.currentAthlete.price),
            })
          }}
        </span>
        <span v-else>
          {{
            replacingTarget.zone === 'starter'
              ? t('fantasyPk.marketAddingStarter', { n: replacingTarget.index + 1 })
              : t('fantasyPk.marketAddingBench', { n: replacingTarget.index + 1 })
          }}
        </span>
      </div>
      <div class="rb-right">
        <span class="rb-budget tabular-nums">
          {{ t('fantasyPk.marketAvailForPick', { val: fmtPkPrice(Math.max(0, remainingBudgetForPick)) }) }}
        </span>
        <button type="button" class="rb-cancel" @click="emit('clear-replace-target')">
          {{ t('common.cancel') }}
        </button>
      </div>
    </div>

    <!-- Country limits bar -->
    <div class="country-limits-bar">
      <span class="cl-label">{{ t('fantasyPk.countryLimitsLabel', { max: maxPerCountry }) }}</span>
      <div v-if="activeCountryList.length > 0" class="cl-pills">
        <span
          v-for="[code, count] in activeCountryList"
          :key="code"
          class="cl-pill tabular-nums"
          :class="{ 'is-max': count >= maxPerCountry }"
        >
          <CountryFlag :code="code" size="xs" />
          {{ code }} {{ count }}/{{ maxPerCountry }}
        </span>
      </div>
      <span v-else class="cl-empty">{{ t('fantasyPk.countryLimitsEmpty') }}</span>
    </div>

    <!-- Filters -->
    <div class="market-filters">
      <div class="mf-search">
        <AppIcon name="search" :size="15" />
        <input
          ref="searchInputRef"
          v-model="searchQuery"
          type="text"
          class="mf-input"
          :placeholder="t('fantasyPk.marketSearchPh')"
        />
      </div>

      <select v-model="selectedCountry" class="mf-select" :aria-label="t('fantasyPk.filterCountry')">
        <option value="ALL">{{ t('fantasyPk.allCountries') }}</option>
        <option v-for="c in availableCountries" :key="c" :value="c">{{ c }}</option>
      </select>

      <select v-model="sortBy" class="mf-select" :aria-label="t('fantasyPk.sortLabel')">
        <option value="price_desc">{{ t('fantasyPk.sortPriceDesc') }}</option>
        <option value="price_asc">{{ t('fantasyPk.sortPriceAsc') }}</option>
        <option value="coc_pts_curr_desc">{{ t('fantasyPk.sortCocCurrDesc', { season: currSeasonLabel }) }}</option>
        <option value="coc_pts_prev_desc">{{ t('fantasyPk.sortCocPrevDesc', { season: prevSeasonLabel }) }}</option>
        <option value="delta_desc">{{ t('fantasyPk.sortDeltaDesc') }}</option>
        <option value="avg_desc">{{ t('fantasyPk.sortAvgDesc') }}</option>
      </select>
    </div>

    <!-- Official PDF start list toggle -->
    <div v-if="startList.found" class="startlist-filter-bar">
      <label class="sl-checkbox-label">
        <input v-model="onlyStartList" type="checkbox" />
        <span>{{ t('fantasyPk.onlyStartListPdf') }}</span>
      </label>
      <span class="sl-meta-badge tabular-nums">
        {{ startList.count }} · {{ startList.source_label || 'PDF' }}
      </span>
    </div>

    <!-- Loading / Empty -->
    <div v-if="isLoading" class="market-state-box">
      {{ t('fantasyPk.loadingMarket') }}
    </div>
    <div v-else-if="filteredAthletes.length === 0" class="market-state-box">
      {{ t('fantasyPk.marketEmpty') }}
    </div>

    <!-- Market table / cards -->
    <div v-else class="market-table-scroll sj-table-wrap">
      <table class="market-table sj-table">
        <thead>
          <tr>
            <th>{{ t('fantasyPk.colAthlete') }}</th>
            <th>{{ t('fantasyPk.colFormCoc') }}</th>
            <th class="num-col">{{ t('fantasyPk.colCocCurr', { season: currSeasonLabel }) }}</th>
            <th class="num-col">{{ t('fantasyPk.colCocPrev', { season: prevSeasonLabel }) }}</th>
            <th class="num-col">{{ t('fantasyPk.colPrice') }}</th>
            <th class="num-col">{{ t('fantasyPk.colDelta') }}</th>
            <th class="act-col">{{ t('fantasyPk.colAction') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="ath in filteredAthletes"
            :key="ath.fis_code"
            :class="{
              'row-in-squad': squadSet.has(ath.fis_code),
              'row-country-full':
                !squadSet.has(ath.fis_code) &&
                getCountryCountAfterPick(ath.country_code) > maxPerCountry,
            }"
          >
            <td class="cell-athlete">
              <div class="ath-cell-inner">
                <CountryFlag v-if="ath.country_code" :code="ath.country_code" size="xs" />
                <div class="ath-meta">
                  <span class="ath-name">
                    {{ ath.full_name }}
                    <span
                      v-if="ath.wc_bonus_flag"
                      class="wc-tag"
                      :title="t('fantasyPk.wcBonusHint')"
                    >
                      WC
                    </span>
                    <span
                      v-if="startList.found && ath.on_start_list"
                      class="pdf-tag"
                      :title="t('fantasyPk.onStartListYes')"
                    >
                      PDF
                    </span>
                  </span>
                  <span class="ath-sub tabular-nums">
                    {{ ath.country_code }}
                    <template v-if="countryCounts[ath.country_code.toUpperCase()]">
                      ({{ countryCounts[ath.country_code.toUpperCase()] }}/{{ maxPerCountry }})
                    </template>
                  </span>
                </div>
              </div>
            </td>
            <td class="cell-form">
              <FormStrip
                v-if="ath.recent_form?.length || ath.recent_ranks?.length"
                :items="buildFormStripItems(ath.recent_form, ath.recent_ranks, 5)"
                :max="5"
              />
              <span v-else class="text-muted">—</span>
            </td>
            <td class="num-col cell-coc-pts tabular-nums">
              <strong>{{ ath.coc_pts_current ?? 0 }}</strong>
            </td>
            <td class="num-col cell-coc-pts muted tabular-nums">
              {{ ath.coc_pts_prev ?? 0 }}
            </td>
            <td class="num-col cell-price tabular-nums">
              {{ fmtPkPrice(ath.price) }}
            </td>
            <td class="num-col cell-delta tabular-nums">
              <span
                class="delta-pill"
                :class="{
                  'dp-up': (ath.price_delta || 0) > 0,
                  'dp-down': (ath.price_delta || 0) < 0,
                }"
              >
                {{ fmtPkDelta(ath.price_delta) }}
              </span>
            </td>
            <td class="act-col">
              <div v-if="squadSet.has(ath.fis_code)" class="in-squad-actions">
                <span class="in-squad-pill">
                  {{ t('fantasyPk.inSquadBadge') }}
                </span>
                <button
                  v-if="!isLocked"
                  type="button"
                  class="remove-from-squad-btn"
                  :title="t('fantasyPk.removeFromSquadTooltip')"
                  :aria-label="`${t('fantasyPk.removeFromSquadTooltip')}: ${ath.full_name}`"
                  @click="emit('remove-athlete', ath.fis_code)"
                >
                  ×
                </button>
              </div>
              <button
                v-else
                type="button"
                class="pick-btn"
                :disabled="Boolean(getPickDisabledReason(ath))"
                :title="getPickDisabledReason(ath) || undefined"
                @click="emit('pick-athlete', ath)"
              >
                {{ replacingTarget ? t('fantasyPk.replaceBtn') : t('fantasyPk.addBtn') }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.pk-market-wrap {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.market-locked-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 11px;
  border-radius: 10px;
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  color: var(--color-warning-text);
  font-size: 0.78rem;
  font-weight: 700;
  line-height: 1.35;
}

.replace-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--color-primary-soft);
  border: 1px solid rgba(2, 132, 199, 0.35);
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--color-text);
}

.rb-copy {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.rb-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.rb-budget {
  font-size: 0.78rem;
  color: var(--color-primary-hover);
}

.rb-cancel {
  padding: 4px 10px;
  border-radius: 7px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text-secondary);
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
}

.country-limits-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
}

.cl-label {
  font-size: 0.74rem;
  font-weight: 700;
  color: var(--color-text-secondary);
}

.cl-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cl-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 0.7rem;
  font-weight: 700;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  color: var(--color-text);
}

.cl-pill.is-max {
  background: var(--color-warning-soft);
  border-color: var(--color-warning-border);
  color: var(--color-warning-text);
}

.cl-empty {
  font-size: 0.74rem;
  color: var(--color-text-muted);
}

.market-filters {
  display: grid;
  grid-template-columns: minmax(0, 1.8fr) minmax(0, 1fr) minmax(0, 1.1fr);
  gap: 8px;
}

.mf-search {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 10px;
  border-radius: 9px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text-muted);
}

.mf-input {
  width: 100%;
  border: none;
  background: transparent;
  padding: 8px 0;
  font-size: 0.84rem;
  color: var(--color-text);
  outline: none;
}

.mf-select {
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 0.82rem;
  font-weight: 600;
}

.startlist-filter-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 8px 12px;
  border-radius: 10px;
  background: rgba(34, 197, 94, 0.08);
  border: 1px solid rgba(34, 197, 94, 0.28);
}

.sl-checkbox-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--color-text);
  cursor: pointer;
}

.sl-meta-badge {
  font-size: 0.72rem;
  font-weight: 700;
  color: #15803d;
}

:global(:root[data-theme="dark"]) .sl-meta-badge {
  color: #86efac;
}

.market-state-box {
  padding: 28px 16px;
  text-align: center;
  font-size: 0.88rem;
  color: var(--color-text-muted);
  border: 1px dashed var(--color-border-strong);
  border-radius: 12px;
}

.market-table-scroll {
  overflow-x: auto;
}

.market-table {
  font-size: 0.84rem;
}

.num-col {
  text-align: right;
  white-space: nowrap;
}

.act-col {
  text-align: right;
  white-space: nowrap;
}

.market-table tbody tr.row-in-squad {
  background: var(--color-primary-soft) !important;
}

.market-table tbody tr.row-country-full {
  opacity: 0.72;
}

.ath-cell-inner {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 150px;
}

.ath-meta {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.ath-name {
  font-weight: 700;
  color: var(--color-text);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.ath-sub {
  font-size: 0.72rem;
  color: var(--color-text-muted);
}

.wc-tag,
.pdf-tag {
  font-size: 0.58rem;
  font-weight: 800;
  padding: 1px 4px;
  border-radius: 4px;
  letter-spacing: 0.03em;
}

.wc-tag {
  background: rgba(14, 165, 233, 0.16);
  color: #0369a1;
}

.pdf-tag {
  background: rgba(34, 197, 94, 0.16);
  color: #15803d;
}

:global(:root[data-theme="dark"]) .wc-tag {
  color: #7dd3fc;
}

:global(:root[data-theme="dark"]) .pdf-tag {
  color: #86efac;
}

.cell-price {
  font-weight: 800;
  color: var(--color-text);
}

.delta-pill {
  display: inline-block;
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
}

.delta-pill.dp-up {
  color: var(--color-success-text);
}

.delta-pill.dp-down {
  color: var(--color-danger-text);
}

.in-squad-actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
}

.in-squad-pill {
  display: inline-block;
  padding: 3px 8px;
  border-radius: 7px;
  background: var(--color-surface);
  border: 1px solid rgba(2, 132, 199, 0.35);
  color: var(--color-primary);
  font-size: 0.7rem;
  font-weight: 800;
}

.remove-from-squad-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: transparent;
  color: var(--color-text-muted);
  font-size: 0.92rem;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  transition: color 0.14s ease, border-color 0.14s ease, background-color 0.14s ease;
}

.remove-from-squad-btn:hover {
  color: var(--color-danger);
  border-color: rgba(220, 38, 38, 0.35);
  background: rgba(220, 38, 38, 0.08);
}

@media (min-width: 1024px) {
  .market-table-scroll {
    max-height: 620px;
    overflow-y: auto;
  }

  .market-table thead th {
    position: sticky;
    top: 0;
    z-index: 2;
  }

  .market-table th,
  .market-table td {
    padding: 7px 6px;
    font-size: 0.78rem;
  }

  .ath-cell-inner {
    min-width: 118px;
    gap: 6px;
  }
}

.pick-btn {
  padding: 5px 11px;
  border-radius: 8px;
  border: none;
  background: var(--color-primary);
  color: #ffffff;
  font-size: 0.76rem;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.pick-btn:hover:not(:disabled) {
  background: var(--color-primary-hover);
}

.pick-btn:disabled {
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
  border: 1px solid var(--color-border);
  cursor: not-allowed;
}

.text-muted {
  color: var(--color-text-muted);
}

@media (max-width: 640px) {
  .market-filters {
    grid-template-columns: 1fr 1fr;
  }

  .mf-search {
    grid-column: 1 / -1;
  }

  .market-table-scroll {
    border: none;
    background: transparent;
    overflow-x: visible;
  }

  .market-table,
  .market-table tbody {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
  }

  .market-table thead {
    display: none;
  }

  .market-table tbody tr,
  .market-table tbody tr:nth-child(even) {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    grid-template-areas:
      'athlete price delta'
      'form action action';
    align-items: center;
    gap: 8px 8px;
    padding: 10px 10px;
    border: 1px solid var(--color-border);
    border-radius: 12px;
    background: var(--color-surface);
  }

  .market-table tr:last-child td {
    border-bottom: none;
  }

  .market-table td {
    padding: 0;
    border-bottom: none;
  }

  .market-table td.cell-athlete {
    grid-area: athlete;
    min-width: 0;
  }

  .ath-cell-inner {
    min-width: 0;
    gap: 7px;
  }

  .ath-name {
    font-size: 0.86rem;
    line-height: 1.25;
  }

  .market-table td.cell-price {
    grid-area: price;
    text-align: right;
    font-size: 0.9rem;
    font-weight: 800;
  }

  .market-table td.cell-delta {
    grid-area: delta;
    text-align: right;
  }

  .market-table td.cell-form {
    grid-area: form;
    min-width: 0;
  }

  .market-table td.act-col {
    grid-area: action;
    text-align: right;
  }

  .pick-btn {
    padding: 7px 14px;
    font-size: 0.78rem;
  }

  .in-squad-pill {
    padding: 5px 10px;
    font-size: 0.74rem;
  }
}
</style>
