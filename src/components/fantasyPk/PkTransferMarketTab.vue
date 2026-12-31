<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { useI18n } from '@/i18n'
import CountryFlag from '@/components/CountryFlag.vue'
import FormStrip from '@/components/FormStrip.vue'
import AppIcon from '@/components/AppIcon.vue'
import AppSelect, { type AppSelectOption } from '@/components/AppSelect.vue'
import { buildFormStripItems } from '@/utils/formBadges'
import {
  fmtPkDelta,
  fmtPkPrice,
  roundPkMoney,
  type PkLastGwMeta,
  type PkMarketAthlete,
  type PkStartListMeta,
  type PkUpcomingFixture,
} from './types'

const props = defineProps<{
  athletes: PkMarketAthlete[]
  seasonCurrent?: string
  seasonPrev?: string
  seasonPrev2?: string
  startList: PkStartListMeta
  upcomingFixtures?: PkUpcomingFixture[]
  lastGwMeta?: PkLastGwMeta | null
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

type MarketMetric = 'coc_curr' | 'coc_prev' | 'coc_avg'
type SortField = 'name' | 'last_gw' | 'tsb' | 'metric' | 'price' | 'delta'
type SortDir = 'asc' | 'desc'

const searchQuery = ref('')
const selectedCountry = ref('ALL')
const selectedMetric = ref<MarketMetric>('coc_curr')
const sortField = ref<SortField>('price')
const sortDir = ref<SortDir>('desc')
const onlyStartList = ref<boolean>(false)
const detailAthlete = ref<PkMarketAthlete | null>(null)

const formatSeasonShort = (s?: string): string => {
  const yr = Number(s)
  if (!s || Number.isNaN(yr) || s.length !== 4) return s || ''
  return `${String(yr - 1).slice(-2)}/${String(yr).slice(-2)}`
}

const deriveOffsetSeason = (base?: string, delta = 0): string => {
  const yr = Number(base)
  if (!base || Number.isNaN(yr) || base.length !== 4) return ''
  return formatSeasonShort(String(yr + delta))
}

const currSeasonLabel = computed(() => formatSeasonShort(props.seasonCurrent) || 'akt.')
const prevSeasonLabel = computed(
  () => formatSeasonShort(props.seasonPrev) || deriveOffsetSeason(props.seasonCurrent, -1) || 'poprz.',
)
const prev2SeasonLabel = computed(
  () => formatSeasonShort(props.seasonPrev2) || deriveOffsetSeason(props.seasonCurrent, -2) || '-2',
)

watch(
  () => props.startList.found,
  (found) => {
    if (!found) {
      onlyStartList.value = false
    }
  },
  { immediate: true },
)

const openAthleteDetail = (ath: PkMarketAthlete) => {
  detailAthlete.value = ath
}

const closeAthleteDetail = () => {
  detailAthlete.value = null
}

const onKeydown = (ev: KeyboardEvent) => {
  if (ev.key === 'Escape' && detailAthlete.value) {
    closeAthleteDetail()
  }
}

onMounted(() => {
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeydown)
  }
})

onUnmounted(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onKeydown)
  }
})

const squadSet = computed(() => new Set(props.currentSquadCodes))

const availableCountries = computed(() => {
  const set = new Set<string>()
  for (const a of props.athletes) {
    if (a.country_code) set.add(a.country_code.toUpperCase())
  }
  return Array.from(set).sort()
})

const countrySelectOptions = computed<AppSelectOption[]>(() => [
  { value: 'ALL', label: t('fantasyPk.allCountries') },
  ...availableCountries.value.map((c) => ({ value: c, label: c })),
])

const metricSelectOptions = computed<AppSelectOption[]>(() => [
  { value: 'coc_curr', label: t('fantasyPk.metricCocCurr', { season: currSeasonLabel.value }) },
  { value: 'coc_prev', label: t('fantasyPk.metricCocPrev', { season: prevSeasonLabel.value }) },
  { value: 'coc_avg', label: t('fantasyPk.metricCocAvg') },
])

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

const handlePickFromModal = (athlete: PkMarketAthlete) => {
  if (getPickDisabledReason(athlete)) return
  emit('pick-athlete', athlete)
  closeAthleteDetail()
}

const handleRemoveFromModal = (fisCode: number) => {
  if (props.isLocked) return
  emit('remove-athlete', fisCode)
  closeAthleteDetail()
}

const activeMetricLabel = computed(() => {
  if (selectedMetric.value === 'coc_prev') {
    return t('fantasyPk.colCocPrev', { season: prevSeasonLabel.value })
  }
  if (selectedMetric.value === 'coc_avg') {
    return t('fantasyPk.colAvgCoc')
  }
  return t('fantasyPk.colCocCurr', { season: currSeasonLabel.value })
})

const getMetricSortVal = (ath: PkMarketAthlete): number => {
  if (selectedMetric.value === 'coc_prev') return Number(ath.coc_pts_prev || 0)
  if (selectedMetric.value === 'coc_avg') return Number(ath.last_coc_points_avg || 0)
  return Number(ath.coc_pts_current || 0)
}

const formatMetricVal = (ath: PkMarketAthlete): string => {
  if (selectedMetric.value === 'coc_prev') return String(ath.coc_pts_prev ?? 0)
  if (selectedMetric.value === 'coc_avg') return Number(ath.last_coc_points_avg || 0).toFixed(1)
  return String(ath.coc_pts_current ?? 0)
}

const toggleSort = (field: SortField) => {
  if (sortField.value === field) {
    sortDir.value = sortDir.value === 'desc' ? 'asc' : 'desc'
    return
  }
  sortField.value = field
  sortDir.value = field === 'name' ? 'asc' : 'desc'
}

const sortArrow = (field: SortField): string => {
  if (sortField.value !== field) return ''
  return sortDir.value === 'asc' ? '▲' : '▼'
}

const ariaSortValue = (field: SortField): 'ascending' | 'descending' | 'none' => {
  if (sortField.value !== field) return 'none'
  return sortDir.value === 'asc' ? 'ascending' : 'descending'
}

const detailFormRows = computed(() => {
  const ath = detailAthlete.value
  if (!ath) return []
  const rows = [
    {
      key: 'COC',
      label: t('fantasyPk.formTierCoc'),
      items: buildFormStripItems(ath.recent_form, ath.recent_ranks, 5),
    },
    {
      key: 'WC',
      label: t('fantasyPk.formTierWc'),
      items: buildFormStripItems(ath.recent_form_wc, ath.recent_ranks_wc, 5),
    },
    {
      key: 'FC',
      label: t('fantasyPk.formTierFc'),
      items: buildFormStripItems(ath.recent_form_fc, ath.recent_ranks_fc, 5),
    },
  ]
  return rows.filter((r) => r.items.length > 0)
})

const detailRecentPriceHistory = computed(() => {
  const list = detailAthlete.value?.recent_price_history
  if (!Array.isArray(list) || list.length === 0) return []
  return [...list].reverse()
})

const formatShortHistDate = (iso?: string | null): string => {
  if (!iso) return '—'
  const text = String(iso).trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
    return `${text.slice(8, 10)}.${text.slice(5, 7)}.${text.slice(2, 4)}`
  }
  return text.slice(0, 10)
}

const formatFixtureShortDate = (iso?: string | null): string => {
  if (!iso) return '—'
  const text = String(iso).trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
    return `${text.slice(8, 10)}.${text.slice(5, 7)}`
  }
  return text.slice(0, 10)
}

const formatOwnershipPct = (val?: number | null): string => {
  const num = Number(val ?? 0)
  if (!Number.isFinite(num)) return '0.0%'
  return `${num.toFixed(1)}%`
}

const formatLastGwPts = (val?: number | null): string => {
  if (val == null || !Number.isFinite(Number(val))) return '–'
  return String(Number(val))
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

  const mult = sortDir.value === 'asc' ? 1 : -1
  return list.sort((a, b) => {
    if (sortField.value === 'name') {
      const cmp = a.full_name.localeCompare(b.full_name)
      if (cmp !== 0) return cmp * mult
      return b.price - a.price
    }
    if (sortField.value === 'last_gw') {
      const diff = Number(a.last_gw_pts ?? -1) - Number(b.last_gw_pts ?? -1)
      if (diff !== 0) return diff * mult
      return b.price - a.price || a.full_name.localeCompare(b.full_name)
    }
    if (sortField.value === 'tsb') {
      const diff = Number(a.ownership_pct ?? 0) - Number(b.ownership_pct ?? 0)
      if (diff !== 0) return diff * mult
      return b.price - a.price || a.full_name.localeCompare(b.full_name)
    }
    if (sortField.value === 'metric') {
      const diff = getMetricSortVal(a) - getMetricSortVal(b)
      if (diff !== 0) return diff * mult
      return b.price - a.price || a.full_name.localeCompare(b.full_name)
    }
    if (sortField.value === 'delta') {
      const diff = (a.price_delta || 0) - (b.price_delta || 0)
      if (diff !== 0) return diff * mult
      return b.price - a.price || a.full_name.localeCompare(b.full_name)
    }
    const diff = a.price - b.price
    if (diff !== 0) return diff * mult
    return a.full_name.localeCompare(b.full_name)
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

    <!-- Upcoming 3 PK hills bar -->
    <div v-if="upcomingFixtures && upcomingFixtures.length > 0" class="upcoming-fixtures-bar">
      <span class="uf-label">{{ t('fantasyPk.upcomingHillsLabel') }}</span>
      <div class="uf-pills">
        <span
          v-for="fx in upcomingFixtures.slice(0, 3)"
          :key="fx.id"
          class="uf-pill tabular-nums"
          :title="`${fx.place} (${fx.start_date})`"
        >
          <CountryFlag v-if="fx.country" :code="fx.country" size="xs" />
          <strong>{{ fx.place }}</strong>
          <span class="uf-date">{{ formatFixtureShortDate(fx.start_date) }}</span>
        </span>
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

      <AppSelect
        v-model="selectedCountry"
        size="sm"
        inline
        class="mf-select"
        :aria-label="t('fantasyPk.filterCountry')"
        :title="t('fantasyPk.filterCountry')"
        :options="countrySelectOptions"
      />

      <AppSelect
        v-model="selectedMetric"
        size="sm"
        inline
        class="mf-select"
        :aria-label="t('fantasyPk.metricLabel')"
        :title="t('fantasyPk.metricLabel')"
        :options="metricSelectOptions"
      />
    </div>

    <!-- Mobile sort bar (desktop uses clickable table headers) -->
    <div class="mobile-sort-bar" role="group" :aria-label="t('fantasyPk.sortLabel')">
      <button
        type="button"
        class="ms-pill"
        :class="{ active: sortField === 'name' }"
        @click="toggleSort('name')"
      >
        {{ t('fantasyPk.colAthlete') }} <span v-if="sortArrow('name')">{{ sortArrow('name') }}</span>
      </button>
      <button
        type="button"
        class="ms-pill"
        :class="{ active: sortField === 'last_gw' }"
        @click="toggleSort('last_gw')"
      >
        {{ t('fantasyPk.colLastGw') }} <span v-if="sortArrow('last_gw')">{{ sortArrow('last_gw') }}</span>
      </button>
      <button
        type="button"
        class="ms-pill"
        :class="{ active: sortField === 'tsb' }"
        @click="toggleSort('tsb')"
      >
        {{ t('fantasyPk.colTsb') }} <span v-if="sortArrow('tsb')">{{ sortArrow('tsb') }}</span>
      </button>
      <button
        type="button"
        class="ms-pill"
        :class="{ active: sortField === 'metric' }"
        @click="toggleSort('metric')"
      >
        {{ activeMetricLabel }} <span v-if="sortArrow('metric')">{{ sortArrow('metric') }}</span>
      </button>
      <button
        type="button"
        class="ms-pill"
        :class="{ active: sortField === 'price' }"
        @click="toggleSort('price')"
      >
        {{ t('fantasyPk.colPrice') }} <span v-if="sortArrow('price')">{{ sortArrow('price') }}</span>
      </button>
      <button
        type="button"
        class="ms-pill"
        :class="{ active: sortField === 'delta' }"
        @click="toggleSort('delta')"
      >
        {{ t('fantasyPk.colDelta') }} <span v-if="sortArrow('delta')">{{ sortArrow('delta') }}</span>
      </button>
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

    <!-- Compact Market table (5 columns, zero horizontal scroll) / mobile cards -->
    <div v-else class="market-table-scroll sj-table-wrap">
      <table class="market-table sj-table">
        <thead>
          <tr>
            <th
              class="sortable"
              :class="{ sorted: sortField === 'name' }"
              :aria-sort="ariaSortValue('name')"
              @click="toggleSort('name')"
            >
              <button type="button" class="th-sort-btn">
                <span>{{ t('fantasyPk.colAthlete') }}</span>
                <span class="sort-arrow">{{ sortArrow('name') || '⇅' }}</span>
              </button>
            </th>
            <th
              class="num-col sortable"
              :class="{ sorted: sortField === 'last_gw' }"
              :aria-sort="ariaSortValue('last_gw')"
              :title="lastGwMeta ? `${lastGwMeta.place} (${lastGwMeta.start_date})` : t('fantasyPk.colLastGw')"
              @click="toggleSort('last_gw')"
            >
              <button type="button" class="th-sort-btn is-num">
                <span>{{ t('fantasyPk.colLastGw') }}</span>
                <span class="sort-arrow">{{ sortArrow('last_gw') || '⇅' }}</span>
              </button>
            </th>
            <th
              class="num-col sortable"
              :class="{ sorted: sortField === 'tsb' }"
              :aria-sort="ariaSortValue('tsb')"
              :title="t('fantasyPk.colTsbHint')"
              @click="toggleSort('tsb')"
            >
              <button type="button" class="th-sort-btn is-num">
                <span>{{ t('fantasyPk.colTsb') }}</span>
                <span class="sort-arrow">{{ sortArrow('tsb') || '⇅' }}</span>
              </button>
            </th>
            <th
              class="num-col sortable"
              :class="{ sorted: sortField === 'metric' }"
              :aria-sort="ariaSortValue('metric')"
              @click="toggleSort('metric')"
            >
              <button type="button" class="th-sort-btn is-num">
                <span>{{ activeMetricLabel }}</span>
                <span class="sort-arrow">{{ sortArrow('metric') || '⇅' }}</span>
              </button>
            </th>
            <th
              class="num-col sortable"
              :class="{ sorted: sortField === 'price' }"
              :aria-sort="ariaSortValue('price')"
              @click="toggleSort('price')"
            >
              <button type="button" class="th-sort-btn is-num">
                <span>{{ t('fantasyPk.colPrice') }}</span>
                <span class="sort-arrow">{{ sortArrow('price') || '⇅' }}</span>
              </button>
            </th>
            <th
              class="num-col sortable"
              :class="{ sorted: sortField === 'delta' }"
              :aria-sort="ariaSortValue('delta')"
              @click="toggleSort('delta')"
            >
              <button type="button" class="th-sort-btn is-num">
                <span>{{ t('fantasyPk.colDelta') }}</span>
                <span class="sort-arrow">{{ sortArrow('delta') || '⇅' }}</span>
              </button>
            </th>
            <th class="act-col">{{ t('fantasyPk.colAction') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="ath in filteredAthletes"
            :key="ath.fis_code"
            class="market-row-clickable"
            :class="{
              'row-in-squad': squadSet.has(ath.fis_code),
              'row-country-full':
                !squadSet.has(ath.fis_code) &&
                getCountryCountAfterPick(ath.country_code) > maxPerCountry,
            }"
            @click="openAthleteDetail(ath)"
          >
            <td class="cell-athlete">
              <div class="ath-cell-inner">
                <CountryFlag v-if="ath.country_code" :code="ath.country_code" size="xs" />
                <div class="ath-meta">
                  <button
                    type="button"
                    class="ath-name-btn"
                    :title="t('fantasyPk.athleteModalOpenHint')"
                    @click.stop="openAthleteDetail(ath)"
                  >
                    <span class="ath-name-txt">{{ ath.full_name }}</span>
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
                  </button>
                  <span class="ath-sub tabular-nums">
                    {{ ath.country_code }}
                    <template v-if="countryCounts[ath.country_code.toUpperCase()]">
                      ({{ countryCounts[ath.country_code.toUpperCase()] }}/{{ maxPerCountry }})
                    </template>
                  </span>
                </div>
              </div>
            </td>
            <td class="num-col cell-last-gw tabular-nums">
              <span class="mobile-coc-label">{{ t('fantasyPk.colLastGw') }}: </span>
              <span>{{ formatLastGwPts(ath.last_gw_pts) }}</span>
            </td>
            <td class="num-col cell-tsb tabular-nums">
              <span class="mobile-coc-label">{{ t('fantasyPk.colTsb') }}: </span>
              <span>{{ formatOwnershipPct(ath.ownership_pct) }}</span>
            </td>
            <td class="num-col cell-coc-pts tabular-nums">
              <span class="mobile-coc-label">{{ activeMetricLabel }}: </span>
              <span>{{ formatMetricVal(ath) }}</span>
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
            <td class="act-col" @click.stop>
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

    <!-- Lightweight Jumper Details Modal (COC Form & Last 3 Seasons Points) -->
    <Teleport to="body">
      <div
        v-if="detailAthlete"
        class="pk-ath-modal-backdrop"
        role="dialog"
        aria-modal="true"
        :aria-label="detailAthlete.full_name"
        @click.self="closeAthleteDetail"
      >
        <div class="pk-ath-modal-card">
          <div class="pam-header">
            <div class="pam-title-wrap">
              <CountryFlag v-if="detailAthlete.country_code" :code="detailAthlete.country_code" size="sm" />
              <div class="pam-title-col">
                <strong class="pam-name">{{ detailAthlete.full_name }}</strong>
                <div class="pam-sub-tags">
                  <span class="pam-country">{{ detailAthlete.country_code }}</span>
                  <span
                    v-if="detailAthlete.wc_bonus_flag"
                    class="wc-tag"
                    :title="t('fantasyPk.wcBonusHint')"
                  >
                    WC
                  </span>
                  <span
                    v-if="startList.found && detailAthlete.on_start_list"
                    class="pdf-tag"
                    :title="t('fantasyPk.onStartListYes')"
                  >
                    PDF
                  </span>
                  <span v-if="squadSet.has(detailAthlete.fis_code)" class="in-squad-pill">
                    {{ t('fantasyPk.inSquadBadge') }}
                  </span>
                </div>
              </div>
            </div>
            <button
              type="button"
              class="pam-close-btn"
              :aria-label="t('fantasyPk.closeBtn')"
              @click="closeAthleteDetail"
            >
              ×
            </button>
          </div>

          <div class="pam-kpis">
            <div class="pam-kpi">
              <span class="pam-kpi-label">{{ t('fantasyPk.colPrice') }}</span>
              <strong class="pam-kpi-val tabular-nums">
                {{ fmtPkPrice(detailAthlete.price) }} {{ t('fantasyPk.mlnUnit') }}
              </strong>
            </div>
            <div class="pam-kpi">
              <span class="pam-kpi-label">{{ t('fantasyPk.colDelta') }}</span>
              <strong
                class="pam-kpi-val tabular-nums"
                :class="{
                  'dp-up': (detailAthlete.price_delta || 0) > 0,
                  'dp-down': (detailAthlete.price_delta || 0) < 0,
                }"
              >
                {{ fmtPkDelta(detailAthlete.price_delta) }}
              </strong>
            </div>
            <div v-if="(detailAthlete.last_coc_points_avg || 0) > 0" class="pam-kpi">
              <span class="pam-kpi-label">{{ t('fantasyPk.modalAvgCocLabel') }}</span>
              <strong class="pam-kpi-val tabular-nums">
                {{ Number(detailAthlete.last_coc_points_avg || 0).toFixed(1) }}
              </strong>
            </div>
            <div class="pam-kpi">
              <span class="pam-kpi-label">{{ t('fantasyPk.colTsb') }}</span>
              <strong class="pam-kpi-val tabular-nums">
                {{ formatOwnershipPct(detailAthlete.ownership_pct) }}
              </strong>
            </div>
            <div class="pam-kpi">
              <span class="pam-kpi-label">{{ t('fantasyPk.colLastGw') }}</span>
              <strong class="pam-kpi-val tabular-nums">
                {{ formatLastGwPts(detailAthlete.last_gw_pts) }}
              </strong>
            </div>
          </div>

          <div v-if="upcomingFixtures && upcomingFixtures.length > 0" class="pam-section">
            <span class="pam-section-title">{{ t('fantasyPk.upcomingHillsLabel') }}</span>
            <div class="uf-pills">
              <span
                v-for="fx in upcomingFixtures.slice(0, 3)"
                :key="fx.id"
                class="uf-pill tabular-nums"
              >
                <CountryFlag v-if="fx.country" :code="fx.country" size="xs" />
                <strong>{{ fx.place }}</strong>
                <span class="uf-date">{{ formatFixtureShortDate(fx.start_date) }}</span>
              </span>
            </div>
          </div>

          <div class="pam-section">
            <span class="pam-section-title">{{ t('fantasyPk.modalFormTitle') }}</span>
            <div v-if="detailFormRows.length > 0" class="pam-form-tiers">
              <div v-for="row in detailFormRows" :key="row.key" class="pam-form-tier-row">
                <span class="pam-tier-lbl">{{ row.label }}</span>
                <FormStrip :items="row.items" :max="5" />
              </div>
            </div>
            <span v-else class="pam-empty-note">—</span>
          </div>

          <div class="pam-section">
            <span class="pam-section-title">{{ t('fantasyPk.modalPriceHistoryTitle') }}</span>
            <div v-if="detailRecentPriceHistory.length > 0" class="pam-price-hist-list">
              <div
                v-for="(entry, hIdx) in detailRecentPriceHistory"
                :key="`${entry.date || ''}-${hIdx}`"
                class="pam-ph-row tabular-nums"
              >
                <span class="pam-ph-left">
                  <span class="pam-ph-date">{{ formatShortHistDate(entry.date) }}</span>
                  <span class="pam-ph-sep">·</span>
                  <span class="pam-ph-place">
                    {{ entry.event_place || (entry.source === 'seed' ? t('athleteDetail.pkPriceHistory.seedLabel') : 'PK') }}
                  </span>
                  <template v-if="entry.actual_pts != null">
                    <span class="pam-ph-sep">·</span>
                    <span class="pam-ph-pts">{{ entry.actual_pts }} {{ t('common.pts') }}</span>
                  </template>
                </span>
                <span class="pam-ph-right">
                  <strong>{{ fmtPkPrice(entry.price) }}</strong>
                  <span
                    class="pam-ph-delta"
                    :class="{
                      'dp-up': entry.delta > 0,
                      'dp-down': entry.delta < 0,
                    }"
                  >
                    ({{ fmtPkDelta(entry.delta) }})
                  </span>
                </span>
              </div>
            </div>
            <span v-else class="pam-empty-note">—</span>
          </div>

          <div class="pam-section">
            <span class="pam-section-title">{{ t('fantasyPk.modalSeasonsPtsTitle') }}</span>
            <div class="pam-seasons-grid">
              <div class="pam-season-box is-curr">
                <span class="pam-season-lbl">{{ t('fantasyPk.colCocCurr', { season: currSeasonLabel }) }}</span>
                <strong class="pam-season-val tabular-nums">{{ detailAthlete.coc_pts_current ?? 0 }}</strong>
              </div>
              <div class="pam-season-box">
                <span class="pam-season-lbl">{{ t('fantasyPk.colCocPrev', { season: prevSeasonLabel }) }}</span>
                <strong class="pam-season-val tabular-nums">{{ detailAthlete.coc_pts_prev ?? 0 }}</strong>
              </div>
              <div class="pam-season-box">
                <span class="pam-season-lbl">{{ t('fantasyPk.colCocPrev2', { season: prev2SeasonLabel }) }}</span>
                <strong class="pam-season-val tabular-nums">{{ detailAthlete.coc_pts_prev2 ?? 0 }}</strong>
              </div>
            </div>
          </div>

          <div class="pam-footer">
            <RouterLink
              :to="{ path: `/athletes/${detailAthlete.fis_code}`, query: { tab: 'prices' } }"
              class="pam-profile-link"
              @click="closeAthleteDetail"
            >
              <AppIcon name="external-link" :size="14" />
              <span>{{ t('fantasyPk.openPriceChartProfileBtn') }}</span>
            </RouterLink>
            <div class="pam-footer-actions">
              <button type="button" class="pam-btn-secondary" @click="closeAthleteDetail">
                {{ t('fantasyPk.closeBtn') }}
              </button>
              <button
                v-if="squadSet.has(detailAthlete.fis_code) && !isLocked"
                type="button"
                class="pam-btn-danger"
                @click="handleRemoveFromModal(detailAthlete.fis_code)"
              >
                {{ t('fantasyPk.removeFromSquadTooltip') }}
              </button>
              <button
                v-else-if="!squadSet.has(detailAthlete.fis_code)"
                type="button"
                class="pick-btn"
                :disabled="Boolean(getPickDisabledReason(detailAthlete))"
                :title="getPickDisabledReason(detailAthlete) || undefined"
                @click="handlePickFromModal(detailAthlete)"
              >
                {{ replacingTarget ? t('fantasyPk.replaceBtn') : t('fantasyPk.addBtn') }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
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

.upcoming-fixtures-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--color-info-soft);
  border: 1px solid var(--color-info-border);
}

.uf-label {
  font-size: 0.72rem;
  font-weight: 800;
  color: var(--color-info-text);
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.uf-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.uf-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 999px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  font-size: 0.72rem;
  color: var(--color-text);
}

.uf-date {
  color: var(--color-text-muted);
  font-weight: 600;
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
  min-width: 110px;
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
  color: var(--color-success-text);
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
  overflow-x: hidden;
}

.market-table {
  width: 100%;
  font-size: 0.84rem;
}

.th-sort-btn {
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  gap: 4px;
  width: 100%;
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  text-transform: inherit;
  letter-spacing: inherit;
  cursor: pointer;
}

.th-sort-btn.is-num {
  justify-content: flex-end;
}

.sort-arrow {
  font-size: 0.66rem;
  opacity: 0.45;
  transition: opacity 0.12s ease;
}

.market-table thead th.sorted .sort-arrow,
.market-table thead th.sortable:hover .sort-arrow {
  opacity: 1;
}

.mobile-sort-bar {
  display: none;
}

.ms-pill {
  padding: 5px 9px;
  border-radius: 999px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text-secondary);
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.ms-pill.active {
  background: var(--color-primary-soft);
  border-color: var(--color-primary);
  color: var(--color-primary-hover);
}

.num-col {
  text-align: right;
  white-space: nowrap;
}

.act-col {
  text-align: right;
  white-space: nowrap;
}

.market-row-clickable {
  cursor: pointer;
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
  gap: 7px;
  min-width: 0;
}

.ath-meta {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.ath-name-btn {
  border: none;
  background: transparent;
  padding: 0;
  margin: 0;
  font: inherit;
  font-weight: 700;
  color: var(--color-text);
  text-align: left;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  white-space: normal;
  justify-content: flex-start;
  line-height: 1.25;
}

.ath-name-btn:hover .ath-name-txt {
  color: var(--color-primary);
  text-decoration: underline;
}

.ath-sub {
  font-size: 0.72rem;
  color: var(--color-text-muted);
}

.mobile-coc-label {
  display: none;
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
  background: var(--color-info-soft);
  color: var(--color-info-text);
}

.pdf-tag {
  background: var(--color-success-soft);
  color: var(--color-success-text);
}

.cell-coc-pts,
.cell-last-gw,
.cell-tsb {
  color: var(--color-text-secondary);
  font-weight: 600;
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

.delta-pill.dp-up,
.pam-kpi-val.dp-up {
  color: var(--color-success-text);
}

.delta-pill.dp-down,
.pam-kpi-val.dp-down {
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
  border-color: var(--color-danger-border);
  background: var(--color-danger-soft);
}

@media (min-width: 1024px) {
  .market-table-scroll {
    max-height: 620px;
    overflow-y: auto;
    overflow-x: hidden;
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

/* Modal szczegółów skoczka */
.pk-ath-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  background: rgba(2, 6, 23, 0.62);
  backdrop-filter: blur(2px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.pk-ath-modal-card {
  width: 100%;
  max-width: 460px;
  max-height: 88vh;
  overflow-y: auto;
  background: var(--color-surface);
  color: var(--color-text);
  border: 1px solid var(--color-border-strong);
  border-radius: 16px;
  padding: 18px;
  box-shadow: var(--shadow-elevated);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.pam-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.pam-title-wrap {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.pam-title-col {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.pam-name {
  font-size: 1.05rem;
  font-weight: 800;
  color: var(--color-text);
  line-height: 1.2;
}

.pam-sub-tags {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.pam-country {
  font-size: 0.74rem;
  font-weight: 700;
  color: var(--color-text-muted);
}

.pam-close-btn {
  width: 30px;
  height: 30px;
  padding: 0;
  border-radius: 8px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 1.1rem;
  font-weight: 700;
  cursor: pointer;
}

.pam-close-btn:hover {
  border-color: var(--color-border-strong);
  color: var(--color-text);
}

.pam-kpis {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(100px, 1fr));
  gap: 8px;
}

.pam-kpi {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 9px 11px;
  border-radius: 10px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
}

.pam-kpi-label {
  font-size: 0.7rem;
  font-weight: 700;
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.pam-kpi-val {
  font-size: 0.96rem;
  font-weight: 800;
  color: var(--color-text);
}

.pam-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pam-section-title {
  font-size: 0.76rem;
  font-weight: 700;
  color: var(--color-text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.pam-empty-note {
  font-size: 0.82rem;
  color: var(--color-text-muted);
}

.pam-form-tiers {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pam-form-tier-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 9px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
}

.pam-tier-lbl {
  font-size: 0.74rem;
  font-weight: 800;
  color: var(--color-text-secondary);
  white-space: nowrap;
}

.pam-price-hist-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.pam-ph-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 9px;
  border-radius: 8px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  font-size: 0.76rem;
  color: var(--color-text);
}

.pam-ph-left {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  flex-wrap: wrap;
}

.pam-ph-date,
.pam-ph-sep,
.pam-ph-pts {
  color: var(--color-text-muted);
}

.pam-ph-place {
  font-weight: 600;
  color: var(--color-text);
}

.pam-ph-right {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
  flex-shrink: 0;
}

.pam-ph-delta {
  font-weight: 700;
  color: var(--color-text-muted);
}

.pam-ph-delta.dp-up {
  color: var(--color-success-text);
}

.pam-ph-delta.dp-down {
  color: var(--color-danger-text);
}

.pam-seasons-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.pam-season-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 8px 6px;
  border-radius: 10px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  text-align: center;
}

.pam-season-box.is-curr {
  background: var(--color-primary-soft);
  border-color: var(--color-info-border);
}

.pam-season-lbl {
  font-size: 0.68rem;
  font-weight: 700;
  color: var(--color-text-muted);
}

.pam-season-val {
  font-size: 0.98rem;
  font-weight: 800;
  color: var(--color-text);
}

.pam-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding-top: 8px;
  border-top: 1px solid var(--color-border-subtle);
}

.pam-profile-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--color-primary);
}

.pam-profile-link:hover {
  text-decoration: underline;
}

.pam-footer-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.pam-btn-secondary {
  padding: 7px 12px;
  border-radius: 8px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface-subtle);
  color: var(--color-text);
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
}

.pam-btn-danger {
  padding: 7px 12px;
  border-radius: 8px;
  border: 1px solid var(--color-danger-border);
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
}

@media (max-width: 640px) {
  .market-filters {
    grid-template-columns: 1fr 1fr;
  }

  .mf-search {
    grid-column: 1 / -1;
  }

  .mobile-sort-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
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
      'lastgw tsb coc'
      'action action action';
    align-items: center;
    gap: 6px 8px;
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

  .ath-name-btn {
    font-size: 0.86rem;
  }

  .market-table td.cell-last-gw {
    grid-area: lastgw;
    text-align: left;
    font-size: 0.74rem;
    color: var(--color-text-muted);
  }

  .market-table td.cell-tsb {
    grid-area: tsb;
    text-align: left;
    font-size: 0.74rem;
    color: var(--color-text-muted);
  }

  .market-table td.cell-coc-pts {
    grid-area: coc;
    text-align: right;
    font-size: 0.74rem;
    color: var(--color-text-muted);
  }

  .mobile-coc-label {
    display: inline;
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
