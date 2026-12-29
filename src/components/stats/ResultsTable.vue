<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useI18n } from '@/i18n'

const { t, formatCategory, formatSessionType } = useI18n()

const props = defineProps<{
  groupedRows: any[]
  filteredVisibleAthletes: any[]
  dictionaries: any
  highlightTopN: number
  hideEmptyAthletes: boolean
  onlyCommon: boolean
  excludedNames: string[]
}>()

const emit = defineEmits([
  'update:highlightTopN',
  'update:hideEmptyAthletes',
  'update:onlyCommon',
  'update:excludedNames',
])

const localHighlightTopN = computed({
  get: () => props.highlightTopN,
  set: (v) => emit('update:highlightTopN', v),
})
const localHideEmpty = computed({
  get: () => props.hideEmptyAthletes,
  set: (v) => emit('update:hideEmptyAthletes', v),
})
const localOnlyCommon = computed({
  get: () => props.onlyCommon,
  set: (v) => emit('update:onlyCommon', v),
})

const rowStart = ref(0)
const rowsWindowSize = 15
const colStart = ref(0)
const athletesWindowSize = ref(1)
const showViewFiltersMobile = ref(false)
const expandedMobileCards = ref<Record<string, boolean>>({})
const MOBILE_CARD_LIMIT = 5

const getRowCardKey = (row: any, idx: number) =>
  `${row?.meta?.codex ?? 'row'}-${row?.meta?.round ?? idx}-${idx}`

const getCardOrderedAthletes = (row: any) => {
  return [...displayedAthletes.value].sort((a, b) => {
    const ja = row.athletes[a.name]
    const jb = row.athletes[b.name]
    if (ja && !jb) return -1
    if (!ja && jb) return 1
    if (ja && jb) {
      return (ja.jump_rank ?? 999) - (jb.jump_rank ?? 999)
    }
    return 0
  })
}

const getVisibleCardAthletes = (row: any, cardKey: string) => {
  const ordered = getCardOrderedAthletes(row)
  if (expandedMobileCards.value[cardKey] || ordered.length <= MOBILE_CARD_LIMIT) {
    return ordered
  }
  return ordered.slice(0, MOBILE_CARD_LIMIT)
}

const toggleMobileCard = (cardKey: string) => {
  expandedMobileCards.value[cardKey] = !expandedMobileCards.value[cardKey]
}

const tableWrapperRef = ref<HTMLElement | null>(null)
let resizeObserver: ResizeObserver | null = null

const calculateVisibleColumns = () => {
  if (!tableWrapperRef.value) return
  const wrapperWidth = tableWrapperRef.value.clientWidth

  const isMobile = window.innerWidth <= 768

  if (isMobile) {
    // Na mobile pokazujemy wszystkich zawodników wewnątrz jednej karty - wyłączamy wirtualizację kolumn
    athletesWindowSize.value = props.filteredVisibleAthletes.length || 1
  } else {
    // Desktop: Klasyczny D-Pad (118px Data + 260px Miejsce = 378px)
    const availableForAthletes = wrapperWidth - 378
    athletesWindowSize.value = Math.max(1, Math.floor(availableForAthletes / 133))
  }

  const maxStart = Math.max(0, props.filteredVisibleAthletes.length - athletesWindowSize.value)
  if (colStart.value > maxStart) colStart.value = maxStart
}

onMounted(() => {
  window.addEventListener('resize', calculateVisibleColumns)
})
onUnmounted(() => {
  if (resizeObserver) resizeObserver.disconnect()
  window.removeEventListener('resize', calculateVisibleColumns)
})

watch(tableWrapperRef, (newRef) => {
  if (resizeObserver) resizeObserver.disconnect()
  if (newRef) {
    resizeObserver = new ResizeObserver(() => calculateVisibleColumns())
    resizeObserver.observe(newRef)
    calculateVisibleColumns()
  }
})

const moveCol = (step: number) => {
  const maxStart = Math.max(0, props.filteredVisibleAthletes.length - athletesWindowSize.value)
  colStart.value = Math.max(0, Math.min(colStart.value + step, maxStart))
}
const moveRow = (step: number) => {
  const maxStart = Math.max(0, props.groupedRows.length - rowsWindowSize)
  rowStart.value = Math.max(0, Math.min(rowStart.value + step, maxStart))
}

watch(
  () => props.filteredVisibleAthletes.length,
  (newLen) => {
    const maxStart = Math.max(0, newLen - athletesWindowSize.value)
    if (colStart.value > maxStart) colStart.value = maxStart
  },
)
watch(
  () => props.groupedRows.length,
  (newLen) => {
    const maxStart = Math.max(0, newLen - rowsWindowSize)
    if (rowStart.value > maxStart) rowStart.value = maxStart
  },
)

const displayedAthletes = computed(() =>
  props.filteredVisibleAthletes.slice(colStart.value, colStart.value + athletesWindowSize.value),
)
const displayedRows = computed(() =>
  props.groupedRows.slice(rowStart.value, rowStart.value + rowsWindowSize),
)

const excludeAthlete = (name: string) => {
  if (!props.excludedNames.includes(name))
    emit('update:excludedNames', [...props.excludedNames, name])
}

const getStatClass = (val: number, bestVal: number, worstVal: number) => {
  if (val == null) return ''
  if (val === bestVal) return 'text-best'
  if (val === worstVal) return 'text-worst'
  return ''
}

const getHighlightClass = (rank: number | null | undefined) => {
  if (rank === null || rank === undefined) return ''
  if (rank <= localHighlightTopN.value) return 'jump-in-points'
  return 'jump-outside-points'
}

const getCategoryName = (code: string) => formatCategory(code)
const getSessionName = (code: string) => formatSessionType(code)
</script>

<template>
  <div>
    <div class="view-filters-card" style="margin-bottom: 12px">
      <div class="vf-header-row">
        <div class="vf-head-copy">
          <h3>{{ t('results.filtersTitle') }}</h3>
          <p class="subtitle">
            {{ t('results.filtersSub', { topN: localHighlightTopN }) }}{{ localHideEmpty ? `, ${t('results.hideEmptyInline')}` : '' }}{{ localOnlyCommon ? `, ${t('results.onlyCommonInline')}` : '' }}.
          </p>
        </div>
        <button
          type="button"
          class="vf-mobile-toggle"
          @click="showViewFiltersMobile = !showViewFiltersMobile"
        >
          {{ showViewFiltersMobile ? `${t('common.collapse')} ▲` : t('results.optionsBtn') }}
        </button>
      </div>

      <div class="frontend-filters-row" :class="{ 'vf-collapsed-mobile': !showViewFiltersMobile }">
        <div class="filter-group filter-topn-group">
          <label>{{ t('results.topNLabel') }}</label>
          <input type="number" v-model="localHighlightTopN" min="1" max="100" />
        </div>
        <div class="checkbox-filters">
          <label
            class="toggle-label frontend-toggle"
            :title="t('results.hideEmptyTitle')"
          >
            <input v-model="localHideEmpty" type="checkbox" />
            <span>{{ t('results.hideEmpty') }}</span>
          </label>
          <label
            class="toggle-label frontend-toggle"
            :title="t('results.onlyCommonTitle')"
          >
            <input v-model="localOnlyCommon" type="checkbox" />
            <span>{{ t('results.onlyCommon') }}</span>
          </label>
        </div>
      </div>
    </div>

    <div v-if="groupedRows.length > 0" class="results-container">
      <div class="mobile-desktop-hint mobile-only-block">
        {{ t('results.desktopHint') }}
      </div>

      <div class="nav-horizontal">
        <div class="nav-info-group" style="display: flex; gap: 30px; flex-wrap: wrap">
          <span class="nav-label"
          >{{ t('results.rowsLabel') }}&nbsp;<strong
            >{{ Math.min(rowStart + 1, groupedRows.length) }} -
              {{ Math.min(rowStart + rowsWindowSize, groupedRows.length) }} {{ t('results.of') }}
              {{ groupedRows.length }}</strong
            ></span
          >
          <span class="nav-label desktop-only"
          >{{ t('results.colsLabel') }}&nbsp;<strong
            >{{
                filteredVisibleAthletes.length > 0
                  ? Math.min(colStart + 1, filteredVisibleAthletes.length)
                  : 0
              }}
              - {{ Math.min(colStart + athletesWindowSize, filteredVisibleAthletes.length) }} {{ t('results.of') }}
              {{ filteredVisibleAthletes.length }}</strong
            ></span
          >
        </div>
        <div class="nav-controls">
          <button
            class="nav-btn"
            @click="moveRow(-10)"
            :disabled="rowStart === 0"
            :title="t('results.rowsMinus10Title')"
          >
            ⏫ 10
          </button>
          <button class="nav-btn" @click="moveRow(-1)" :disabled="rowStart === 0" :title="t('results.rowsMinus1Title')">
            ▲ 1
          </button>
        </div>
      </div>

      <div class="table-layout-wrapper desktop-only">
        <div v-if="filteredVisibleAthletes.length > athletesWindowSize" class="nav-vertical nav-left">
          <div class="sticky-nav-buttons">
            <button
              class="nav-btn"
              @click="moveCol(-athletesWindowSize)"
              :disabled="colStart === 0"
              :title="t('results.colPrevPageTitle')"
            >
              {{ t('results.colPrevPageBtn') }}
            </button>
            <button
              class="nav-btn"
              @click="moveCol(-1)"
              :disabled="colStart === 0"
              :title="t('results.colPrev1Title')"
            >
              ◀ 1
            </button>
          </div>
        </div>

        <div class="table-wrapper" ref="tableWrapperRef">
          <table class="results-table sj-table">
            <thead>
            <tr>
              <th class="sticky-col sticky-col-1">{{ t('common.date') }}</th>
              <th class="sticky-col sticky-col-2">{{ t('results.thPlaceSession') }}</th>
              <th v-for="athlete in displayedAthletes" :key="athlete.name" class="athlete-col">
                <button
                  @click="excludeAthlete(athlete.name)"
                  class="btn-close"
                  :title="t('results.hideAthleteTitle')"
                >
                  ✖
                </button>
                <div class="th-content">
                    <span v-if="athlete.price" class="price-header-badge">{{
                        Number(athlete.price).toFixed(1)
                      }}</span>
                  <span class="athlete-name" :title="athlete.name">{{ athlete.name }}</span>
                </div>
              </th>
            </tr>
            </thead>
            <tbody>
            <tr v-for="(row, idx) in displayedRows" :key="idx">
              <td class="meta-cell sticky-col sticky-col-1" style="white-space: nowrap">
                {{ row.meta.date }}<br />
                <small style="color: #64748b">{{ row.meta.time }}</small>
              </td>
              <td class="meta-cell sticky-col sticky-col-2">
                <strong>{{ row.meta.place || '?' }} HS{{ row.meta.hill_size || '?' }}</strong>
                <span style="color: #64748b"> • {{ getSessionName(row.meta.session_type) }}</span>
                <RouterLink :to="`/sessions/${row.meta.session_id}`" class="session-link" style="margin-left: 6px">{{ t('common.details') }}</RouterLink>
                <br />
                <small>{{ getCategoryName(row.meta.category) }} | {{ t('common.round') }}: {{ row.meta.round }}</small>
              </td>
              <td v-for="athlete in displayedAthletes" :key="athlete.name" class="athlete-cell">
                <div
                  v-if="row.athletes[athlete.name]"
                  :class="['jump-data', getHighlightClass(row.athletes[athlete.name].jump_rank)]"
                >
                    <span
                      :class="
                        getStatClass(row.athletes[athlete.name].jump_rank, row.minRank, row.maxRank)
                      "
                    >
                      {{ t('results.rankLabel') }} <strong>{{ row.athletes[athlete.name].jump_rank }}</strong>
                    </span>
                  <span
                    :class="
                        getStatClass(row.athletes[athlete.name].distance, row.maxDist, row.minDist)
                      "
                  >
                      {{ t('results.distLabel') }} <strong>{{ row.athletes[athlete.name].distance }}m</strong>
                    </span>
                  <span
                    :class="
                        getStatClass(
                          row.athletes[athlete.name].points,
                          row.maxPoints,
                          row.minPoints,
                        )
                      "
                  >
                      {{ t('results.ptsLabel') }} <strong>{{ row.athletes[athlete.name].points }}</strong>
                    </span>
                </div>
                <div v-else class="no-jump">---</div>
              </td>
            </tr>
            </tbody>
          </table>
        </div>

        <div v-if="filteredVisibleAthletes.length > athletesWindowSize" class="nav-vertical nav-right">
          <div class="sticky-nav-buttons">
            <button
              class="nav-btn"
              @click="moveCol(1)"
              :disabled="colStart >= filteredVisibleAthletes.length - athletesWindowSize"
              :title="t('results.colNext1Title')"
            >
              1 ▶
            </button>
            <button
              class="nav-btn"
              @click="moveCol(athletesWindowSize)"
              :disabled="colStart >= filteredVisibleAthletes.length - athletesWindowSize"
              :title="t('results.fullScreenTitle')"
            >
              {{ t('results.colNextPageBtn') }}
            </button>
          </div>
        </div>
      </div>

      <div class="mobile-layout-wrapper mobile-only">
        <div class="m-card" v-for="(row, idx) in displayedRows" :key="getRowCardKey(row, idx)">

          <div class="m-card-header">
            <div class="m-date-row">
              <span class="m-date">{{ row.meta.date }} <small v-if="row.meta.time" class="m-time">· {{ row.meta.time }}</small></span>
              <RouterLink :to="`/sessions/${row.meta.session_id}`" class="m-link">{{ t('common.details') }}</RouterLink>
            </div>
            <div class="m-title">
              {{ row.meta.place }} HS{{ row.meta.hill_size || '?' }}
              <span class="m-sep">|</span> {{ getSessionName(row.meta.session_type) }}
            </div>
            <div class="m-subtitle">
              {{ getCategoryName(row.meta.category) }} · {{ t('common.round') }} {{ row.meta.round }}
            </div>
          </div>

          <div class="m-card-body">
            <div
              class="m-athlete-row"
              v-for="athlete in getVisibleCardAthletes(row, getRowCardKey(row, idx))"
              :key="athlete.name"
            >
              <div class="m-ath-info">
                <button @click="excludeAthlete(athlete.name)" class="m-btn-close" :title="t('results.hideShort')">✕</button>
                <span v-if="athlete.price" class="badge price-header-badge">{{ Number(athlete.price).toFixed(1) }}</span>
                <span class="m-ath-name">{{ athlete.name }}</span>
              </div>

              <div class="m-ath-results">
                <template v-if="row.athletes[athlete.name]">
                  <div :class="['m-jump-data', getHighlightClass(row.athletes[athlete.name].jump_rank)]">
                    <div class="m-stat" :class="getStatClass(row.athletes[athlete.name].jump_rank, row.minRank, row.maxRank)">
                      {{ t('results.mobileRank') }} <strong>{{ row.athletes[athlete.name].jump_rank }}.</strong>
                    </div>
                    <div class="m-stat m-stat-dist" :class="getStatClass(row.athletes[athlete.name].distance, row.maxDist, row.minDist)">
                      {{ t('results.mobileDist') }} <strong>{{ row.athletes[athlete.name].distance }} m</strong>
                    </div>
                    <div class="m-stat" :class="getStatClass(row.athletes[athlete.name].points, row.maxPoints, row.minPoints)">
                      {{ t('results.ptsLabel') }} <strong>{{ row.athletes[athlete.name].points }}</strong>
                    </div>
                  </div>
                </template>
                <div v-else class="m-no-jump">{{ t('results.mobileNoJump') }}</div>
              </div>
            </div>
          </div>

          <div v-if="displayedAthletes.length > MOBILE_CARD_LIMIT" class="m-card-footer">
            <button
              type="button"
              class="m-show-more-btn"
              @click="toggleMobileCard(getRowCardKey(row, idx))"
            >
              {{
                expandedMobileCards[getRowCardKey(row, idx)]
                  ? t('results.hideRemaining')
                  : t('results.showRemaining', { count: displayedAthletes.length - MOBILE_CARD_LIMIT })
              }}
            </button>
          </div>
        </div>
      </div>

      <div class="nav-horizontal" style="border-radius: 0 0 8px 8px; border-top: none">
        <div class="nav-controls">
          <button
            class="nav-btn"
            @click="moveRow(1)"
            :disabled="rowStart >= groupedRows.length - rowsWindowSize"
            :title="t('results.rowsPlus1Title')"
          >
            1 ▼
          </button>
          <button
            class="nav-btn"
            @click="moveRow(10)"
            :disabled="rowStart >= groupedRows.length - rowsWindowSize"
            :title="t('results.rowsPlus10Title')"
          >
            10 ⏬
          </button>
        </div>
      </div>
    </div>

    <div
      v-else
      class="card"
      style="text-align: center; color: #64748b; padding: 36px 20px"
    >
      <div style="font-size: 2.5rem; margin-bottom: 10px">🔍</div>
      <p style="margin: 0 0 14px 0; font-size: 0.95rem; line-height: 1.5">
        {{ t('results.emptyAfterFilter1') }}<br />
        {{ t('results.emptyAfterFilter2') }}
      </p>
      <div v-if="localOnlyCommon">
        <button
          type="button"
          class="btn-reset-common"
          @click="localOnlyCommon = false"
        >
          {{ t('results.disableOnlyCommon') }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.btn-reset-common {
  background: var(--color-primary);
  color: #ffffff;
  border: none;
  padding: 7px 14px;
  border-radius: var(--radius-sm);
  font-weight: 700;
  font-size: 0.82rem;
  cursor: pointer;
  transition: background 0.15s;
}

.btn-reset-common:hover {
  background: var(--color-primary-hover);
}
/* Klasy kontrolujące widoczność RWD */
.desktop-only { display: flex; }
.mobile-only { display: none; }

.view-filters-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  padding: 10px 14px;
}

.vf-header-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}

.vf-head-copy h3 {
  margin: 0;
  font-size: 0.86rem;
  font-weight: 700;
  color: var(--color-text);
}

.vf-head-copy .subtitle {
  margin: 1px 0 0;
  font-size: 0.74rem;
  color: var(--color-text-muted);
}

.frontend-filters-row {
  display: flex;
  gap: 18px;
  align-items: center;
  flex-wrap: wrap;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--color-border-subtle);
}
.checkbox-filters {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: 14px;
}
.results-container {
  margin-top: 8px;
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  padding: 0;
  overflow: hidden;
}
.table-layout-wrapper {
  align-items: stretch;
  background: var(--color-surface);
  width: 100%;
}
.nav-horizontal {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: var(--color-surface-subtle);
  padding: 10px 20px;
  border: 1px solid var(--color-border);
  border-radius: 8px 8px 0 0;
}
.nav-vertical {
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  background: var(--color-surface-subtle);
  padding: 10px;
  border-top: 1px solid var(--color-border);
  border-bottom: 1px solid var(--color-border);
}
.nav-left {
  border-left: 1px solid var(--color-border);
}
.nav-right {
  border-right: 1px solid var(--color-border);
}
.sticky-nav-buttons {
  display: flex;
  flex-direction: column;
  gap: 10px;
  position: sticky;
  top: 40vh;
}
.nav-controls {
  display: flex;
  gap: 5px;
}
.nav-label {
  font-size: 0.9em;
  color: var(--color-text-muted);
}
.nav-btn {
  background: var(--color-surface);
  border: 1px solid #94a3b8;
  color: var(--color-text);
  padding: 8px 12px;
  border-radius: 4px;
  cursor: pointer;
  font-weight: bold;
  transition: all 0.2s;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
}
.nav-btn:hover:not(:disabled) {
  background: var(--color-border);
  border-color: var(--color-text-muted);
}
.nav-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}
.table-wrapper {
  flex-grow: 1;
  min-width: 0;
  overflow: auto;
  max-height: 75vh;
  border-top: 1px solid var(--color-border);
  border-bottom: 1px solid var(--color-border);
  border-left: 1px solid var(--color-border);
  border-right: 1px solid var(--color-border);
}
.results-table {
  width: max-content;
  min-width: 100%;
  table-layout: fixed;
  border-collapse: separate;
  border-spacing: 0;
  text-align: left;
  font-size: 0.85rem;
}
.results-table th {
  background-color: var(--table-head-bg);
  color: var(--table-head-text);
  font-weight: 700;
  text-align: center;
  text-transform: uppercase;
  padding: 9px 8px;
  vertical-align: middle;
  position: sticky;
  top: 0;
  z-index: 30;
  border-bottom: 2px solid var(--table-head-border);
}
.results-table th.athlete-col {
  padding: 0;
}
.results-table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--table-row-border);
}
.sticky-col-1 {
  position: sticky;
  left: 0;
  width: 112px;
  min-width: 112px;
  max-width: 112px;
  z-index: 15;
}
.sticky-col-2 {
  position: sticky;
  left: 112px;
  width: 248px;
  min-width: 248px;
  max-width: 248px;
  border-right: 1px solid var(--color-border);
  z-index: 15;
  white-space: normal;
  word-wrap: break-word;
  box-shadow: var(--table-sticky-shadow);
}
.results-table th.sticky-col-1,
.results-table th.sticky-col-2 {
  z-index: 50;
  top: 0;
  background-color: var(--table-head-bg) !important;
  color: var(--table-head-text) !important;
  border-right-color: var(--table-head-border);
  padding: 9px 10px;
  vertical-align: middle;
  text-align: left;
}
.results-table td.sticky-col-1,
.results-table td.sticky-col-2 {
  background-color: var(--table-sticky-bg) !important;
}
.results-table tbody tr:nth-child(even) td.sticky-col-1,
.results-table tbody tr:nth-child(even) td.sticky-col-2 {
  background-color: var(--table-sticky-zebra-bg) !important;
}
.results-table tbody tr:hover td.sticky-col-1,
.results-table tbody tr:hover td.sticky-col-2 {
  background-color: var(--table-sticky-hover-bg) !important;
}
.athlete-col,
.athlete-cell {
  border-left: 1px solid var(--table-head-border);
  width: 128px;
  min-width: 128px;
  max-width: 128px;
  position: relative;
}
.athlete-cell {
  border-left: 1px solid var(--table-row-border);
  text-align: center;
  vertical-align: middle;
}
.th-content {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 66px;
  height: 100%;
  padding: 8px 24px 8px 8px;
}
.athlete-name {
  line-height: 1.25;
  font-size: 0.9em;
  text-align: center;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  text-overflow: ellipsis;
}
.btn-close {
  position: absolute;
  top: 5px;
  right: 5px;
  background: rgba(255, 255, 255, 0.14);
  color: var(--table-head-text);
  border: none;
  border-radius: 50%;
  width: 18px;
  height: 18px;
  font-size: 10px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}
.btn-close:hover {
  background: var(--color-danger);
  color: #ffffff;
}
.jump-data {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.jump-data > span {
  white-space: nowrap;
}
.jump-in-points {
  opacity: 1;
}
.jump-outside-points {
  opacity: 0.25;
  filter: grayscale(100%);
}
.no-jump {
  color: #94a3b8;
  font-style: italic;
  padding-top: 10px;
}
.text-best {
  color: #16a34a;
}
.text-worst {
  color: #dc2626;
}
.price-header-badge {
  background: rgba(255, 255, 255, 0.14);
  color: var(--color-cyan);
  font-size: 0.72rem;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 4px;
  font-variant-numeric: tabular-nums;
}

.vf-mobile-toggle,
.mobile-only-block {
  display: none;
}

@media (max-width: 768px), (max-width: 960px) and (max-height: 520px) {
  .mobile-only-block {
    display: block;
    background: var(--color-info-soft);
    color: var(--color-info-text);
    border: 1px solid var(--color-info-border);
    border-radius: var(--radius-sm);
    padding: 7px 10px;
    font-size: 0.74rem;
    font-weight: 600;
    margin: 8px 8px 6px;
    line-height: 1.35;
  }
}

/* ============================================== */
/* MEDIA QUERIES (Smartfony i małe ekrany)        */
/* ============================================== */
@media (max-width: 1024px) {
  .frontend-filters-row {
    flex-direction: column;
    align-items: flex-start;
    gap: 15px;
  }
}

@media (max-width: 768px), (max-width: 960px) and (max-height: 520px) {
  /* Przełączanie trybów wyświetlania - gasimy desktop, zapalamy mobile */
  .desktop-only { display: none !important; }
  .mobile-only { display: flex; flex-direction: column; gap: 15px; padding: 10px; background: var(--color-surface-subtle); }

  /* Modyfikacja paska nawigacyjnego (D-Pad w dół/górę) */
  .filter-topn-group {
    width: 100%;
    min-width: 0;
  }
  .nav-horizontal {
    flex-direction: column;
    gap: 10px;
    align-items: stretch;
    text-align: center;
    padding: 10px 12px;
  }
  .nav-info-group {
    flex-direction: column;
    gap: 4px;
  }
  .nav-controls {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    width: 100%;
  }
  .nav-btn {
    padding: 10px 12px;
    min-height: 40px;
  }

  /* --- STYLIZACJA KART MOBILNYCH (Cards Layout) --- */
  .m-card {
    background: var(--color-surface);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-md);
    overflow: hidden;
  }

  .m-card-header {
    background: var(--color-surface-subtle);
    padding: 10px 12px;
    border-bottom: 1px solid var(--color-border-subtle);
  }

  .m-date-row {
    display: flex;
    justify-content: space-between;
    margin-bottom: 4px;
  }
  .m-date { font-weight: 700; color: var(--color-text-secondary); font-size: 0.8em; }
  .m-time { color: var(--color-text-muted); font-size: 0.85em; }

  .m-title {
    font-weight: 800;
    color: var(--color-text);
    font-size: 0.94em;
    margin: 2px 0;
    line-height: 1.3;
  }

  .m-subtitle { font-size: 0.76em; color: var(--color-text-muted); margin-bottom: 2px; }
  .m-link {
    font-size: 0.78em;
    color: var(--color-primary);
    font-weight: 700;
    text-decoration: none;
    display: inline-block;
  }

  .m-card-body {
    display: flex;
    flex-direction: column;
  }

  .m-athlete-row {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 15px;
    border-bottom: 1px solid var(--color-border-subtle);
  }
  .m-athlete-row:last-child { border-bottom: none; }

  .m-ath-info {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
  }
  .m-ath-name { font-weight: 700; font-size: 1em; color: var(--color-text-secondary); }

  .m-btn-close {
    background: var(--color-surface-subtle);
    color: #94a3b8;
    border: 1px solid var(--color-border);
    border-radius: 4px;
    width: 24px;
    height: 24px;
    font-size: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
  }

  .m-ath-results {
    width: 100%;
    background: var(--color-surface-subtle);
    border-radius: 6px;
    padding: 10px;
    border: 1px dashed var(--color-border-subtle);
  }

  .m-jump-data {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 0.9em;
  }
  .m-stat {
    color: var(--color-text-muted);
    white-space: nowrap;
  }
  .m-card-footer {
    padding: 8px 12px 10px;
    background: var(--color-surface-subtle);
    border-top: 1px solid var(--color-border-subtle);
  }
  .m-show-more-btn {
    width: 100%;
    padding: 8px 12px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: 6px;
    color: var(--color-info-text);
    font-size: 0.78rem;
    font-weight: 700;
    cursor: pointer;
  }
  .m-show-more-btn:hover {
    background: var(--color-surface-subtle);
  }
  .m-no-jump { color: #94a3b8; font-style: italic; font-size: 0.9em; text-align: center; width: 100%; }

  .vf-header-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
  }

  .vf-mobile-toggle {
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-info-text);
    border-radius: 7px;
    padding: 5px 10px;
    font-size: 0.74rem;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
  }

  .vf-collapsed-mobile {
    display: none !important;
  }

  .mobile-rt-modebar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 10px;
    background: var(--color-surface-subtle);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  .rt-switch-group {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    flex: 1;
    background: var(--color-border);
    padding: 3px;
    border-radius: 8px;
  }

  .rt-switch-btn {
    border: none;
    background: transparent;
    color: var(--color-text-muted);
    font-size: 0.74rem;
    font-weight: 700;
    padding: 6px 8px;
    border-radius: 6px;
    cursor: pointer;
  }

  .rt-switch-btn.active {
    background: var(--color-surface);
    color: #0284c7;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
  }

  .rt-fs-btn {
    border: 1px solid #bae6fd;
    background: var(--color-info-soft);
    color: var(--color-info-text);
    border-radius: 7px;
    padding: 6px 9px;
    font-size: 0.73rem;
    font-weight: 700;
    white-space: nowrap;
    cursor: pointer;
  }

  .matrix-mobile-active {
    display: flex !important;
  }

  .matrix-mobile-active .nav-vertical {
    display: none;
  }

  .matrix-mobile-active .table-wrapper {
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
  }

  .m-card-header {
    padding: 9px 12px;
  }

  .m-title {
    font-size: 0.92rem;
    margin: 2px 0 0;
  }

  .m-sep {
    color: #94a3b8;
    font-weight: 400;
  }

  .m-round {
    color: var(--color-text-muted);
    font-weight: 600;
  }

  .m-compact-row {
    display: grid !important;
    grid-template-columns: minmax(0, 1fr) 44px 54px 54px;
    align-items: center;
    gap: 6px;
    padding: 7px 10px;
  }

  .m-ath-left {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .m-ath-name {
    font-size: 0.8rem;
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .m-c-rank,
  .m-c-dist,
  .m-c-pts {
    text-align: right;
    font-size: 0.78rem;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-weight: 700;
  }

  .m-c-rank {
    text-align: center;
    border-radius: 5px;
    padding: 2px 4px;
  }

  .m-no-jump-compact {
    grid-column: 2 / 5;
    text-align: right;
    font-size: 0.74rem;
    color: #94a3b8;
    font-style: italic;
  }
}

.matrix-fullscreen {
  position: fixed;
  inset: 0;
  z-index: 10500;
  background: var(--color-surface);
  overflow: auto;
  margin: 0 !important;
  border-radius: 0 !important;
  display: flex;
  flex-direction: column;
}

.fullscreen-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  background: #0f172a;
  color: #ffffff;
  font-size: 0.8rem;
  position: sticky;
  top: 0;
  z-index: 20;
}

.btn-exit-fs {
  border: 1px solid rgba(255, 255, 255, 0.35);
  background: rgba(255, 255, 255, 0.14);
  color: #ffffff;
  border-radius: 6px;
  padding: 4px 10px;
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
}
</style>