<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { API_BASE_URL } from '@/api/client'
import { useI18n } from '@/i18n'

type EngineTier = 'WC' | 'COC' | 'FC'

interface PkPricePoint {
  date: string
  event_date: string | null
  event_place: string | null
  source: string
  session_id: string | null
  season: string
  price: number
  previous_price: number | null
  delta: number | null
  actual_pts: number | null
  expected_pts: number | null
}

interface PkPriceSummary {
  start_price: number
  current_price: number
  min_price: number
  max_price: number
  total_delta: number
  changes_count: number
  seasons: string[]
}

interface EngineTierSeries {
  seasons: string[]
  summary: PkPriceSummary | null
  points: PkPricePoint[]
}

interface EnginePriceHistoryResponse {
  fis_code: number
  has_history: boolean
  available_tiers: EngineTier[]
  season: string | null
  seasons: string[]
  series: Partial<Record<EngineTier, EngineTierSeries>>
}

const TIER_PRIORITY: EngineTier[] = ['WC', 'COC', 'FC']

const props = withDefaults(
  defineProps<{
    fisCode: number | string
    showEmptyNote?: boolean
  }>(),
  {
    showEmptyNote: false,
  },
)

const { t, formatLocaleDate } = useI18n()

const loading = ref(false)
const data = ref<EnginePriceHistoryResponse | null>(null)
const selectedTier = ref<EngineTier>('WC')
const selectedSeason = ref<string>('')
const activeIndex = ref<number | null>(null)
const tableOpen = ref(false)

const availableTiers = computed<EngineTier[]>(() => {
  const raw = data.value?.available_tiers ?? []
  return TIER_PRIORITY.filter(
    (tier) => raw.includes(tier) && (data.value?.series?.[tier]?.points?.length || 0) > 0,
  )
})

const fetchHistory = async () => {
  loading.value = true
  activeIndex.value = null
  try {
    const token = localStorage.getItem('token')
    const res = await fetch(`${API_BASE_URL}/athletes/${props.fisCode}/engine-price-history`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!res.ok) {
      data.value = null
      return
    }
    const payload: EnginePriceHistoryResponse = await res.json()
    data.value = payload
    const firstTier = TIER_PRIORITY.find(
      (tier) =>
        (payload.available_tiers || []).includes(tier) &&
        (payload.series?.[tier]?.points?.length || 0) > 0,
    )
    if (firstTier) {
      selectedTier.value = firstTier
    }
    selectedSeason.value = ''
  } catch {
    data.value = null
  } finally {
    loading.value = false
  }
}

watch(
  () => props.fisCode,
  () => {
    selectedSeason.value = ''
    fetchHistory()
  },
)

onMounted(() => {
  fetchHistory()
})

const selectTier = (tier: EngineTier) => {
  if (selectedTier.value === tier) return
  selectedTier.value = tier
  activeIndex.value = null
  const tierSeasons = data.value?.series?.[tier]?.seasons ?? []
  if (selectedSeason.value && !tierSeasons.includes(selectedSeason.value)) {
    selectedSeason.value = ''
  }
}

const activeSeries = computed<EngineTierSeries | null>(() => {
  if (!data.value) return null
  return data.value.series?.[selectedTier.value] ?? null
})

const hasHistory = computed(
  () => Boolean(data.value?.has_history && availableTiers.value.length > 0),
)

const availableSeasons = computed<string[]>(() => activeSeries.value?.seasons ?? [])

const points = computed<PkPricePoint[]>(() => {
  const all = activeSeries.value?.points ?? []
  if (!selectedSeason.value) return all
  return all.filter((p) => p.season === selectedSeason.value)
})

const summary = computed<PkPriceSummary | null>(() => {
  const list = points.value
  if (!list.length) return null
  if (!selectedSeason.value && activeSeries.value?.summary) {
    return activeSeries.value.summary
  }
  const vals = list.map((p) => p.price)
  const startPrice = vals[0]!
  const currPrice = vals[vals.length - 1]!
  return {
    start_price: startPrice,
    current_price: currPrice,
    min_price: Math.min(...vals),
    max_price: Math.max(...vals),
    total_delta: Math.round((currPrice - startPrice) * 100) / 100,
    changes_count: list.filter((p) => p.delta != null && p.delta !== 0).length,
    seasons: availableSeasons.value,
  }
})

const reversedPoints = computed<PkPricePoint[]>(() => [...points.value].reverse())

const tierLabel = (tier: EngineTier): string => {
  if (tier === 'WC') return t('athleteDetail.enginePriceHistory.tierWc')
  if (tier === 'FC') return t('athleteDetail.enginePriceHistory.tierFc')
  return t('athleteDetail.enginePriceHistory.tierCoc')
}

const activeTierShort = computed(() => (selectedTier.value === 'COC' ? 'PK' : selectedTier.value))

const formatPrice = (val: number | null | undefined): string => {
  if (val == null || Number.isNaN(Number(val))) return '—'
  return Number(val).toFixed(1)
}

const formatDelta = (val: number | null | undefined): string => {
  if (val == null || Number.isNaN(Number(val))) return '—'
  const num = Number(val)
  if (num > 0) return `+${num.toFixed(1)}`
  if (num < 0) return num.toFixed(1)
  return '0.0'
}

const deltaClass = (val: number | null | undefined): string => {
  if (val == null) return 'delta-neutral'
  if (val > 0) return 'delta-up'
  if (val < 0) return 'delta-down'
  return 'delta-neutral'
}

const shortDate = (iso: string | null): string => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`
}

const fullDate = (p: PkPricePoint): string => {
  const raw = p.event_date || p.date
  if (!raw) return '—'
  return formatLocaleDate(raw)
}

const formatSeasonLabel = (s: string): string => {
  const yr = Number(s)
  if (!Number.isNaN(yr) && s.length === 4) {
    return `${yr - 1}/${String(yr).slice(-2)}`
  }
  return s
}

const pointEventTitle = (p: PkPricePoint): string => {
  if (p.event_place) return p.event_place
  if (p.source === 'seed') {
    return t('athleteDetail.enginePriceHistory.seedLabel', { tier: activeTierShort.value })
  }
  return activeTierShort.value
}

// Geometria SVG
const SVG_W = 720
const SVG_H = 220
const PAD_LEFT = 46
const PAD_RIGHT = 18
const PAD_TOP = 18
const PAD_BOTTOM = 30
const PLOT_W = SVG_W - PAD_LEFT - PAD_RIGHT
const PLOT_H = SVG_H - PAD_TOP - PAD_BOTTOM

const yBounds = computed(() => {
  const vals = points.value.map((p) => p.price)
  if (!vals.length) return { min: 0.1, max: 1.0 }
  const lo = Math.min(...vals)
  const hi = Math.max(...vals)
  const pad = Math.max(0.1, (hi - lo) * 0.18)
  return {
    min: Math.max(0.0, Math.floor((lo - pad) * 10) / 10),
    max: Math.ceil((hi + pad) * 10) / 10,
  }
})

const chartPoints = computed(() => {
  const list = points.value
  const { min, max } = yBounds.value
  const span = Math.max(0.1, max - min)
  return list.map((p, idx) => {
    const x = list.length === 1 ? PAD_LEFT + PLOT_W / 2 : PAD_LEFT + (idx / (list.length - 1)) * PLOT_W
    const y = PAD_TOP + (1 - (p.price - min) / span) * PLOT_H
    return { x, y, point: p }
  })
})

const polylinePoints = computed(() =>
  chartPoints.value.map((cp) => `${cp.x.toFixed(1)},${cp.y.toFixed(1)}`).join(' '),
)

const areaPath = computed(() => {
  if (chartPoints.value.length < 2) return ''
  const first = chartPoints.value[0]!
  const last = chartPoints.value[chartPoints.value.length - 1]!
  const baseY = PAD_TOP + PLOT_H
  const line = chartPoints.value.map((cp) => `L ${cp.x.toFixed(1)} ${cp.y.toFixed(1)}`).join(' ')
  return `M ${first.x.toFixed(1)} ${baseY} ${line} L ${last.x.toFixed(1)} ${baseY} Z`
})

const yTicks = computed(() => {
  const { min, max } = yBounds.value
  const steps = 4
  const arr: Array<{ y: number; label: string }> = []
  for (let i = 0; i <= steps; i++) {
    const v = min + ((max - min) * i) / steps
    const y = PAD_TOP + (1 - i / steps) * PLOT_H
    arr.push({ y, label: v.toFixed(1) })
  }
  return arr
})

const activePoint = computed(() => {
  if (activeIndex.value == null) return null
  return chartPoints.value[activeIndex.value] ?? null
})
</script>

<template>
  <div v-if="loading && showEmptyNote" class="pk-ph-loading">
    {{ t('athleteDetail.priceHistory.loading') }}
  </div>

  <p v-else-if="!loading && !hasHistory && showEmptyNote" class="pk-ph-empty-note">
    {{ t('athleteDetail.enginePriceHistory.emptyNote') }}
  </p>

  <section
    v-else-if="!loading && hasHistory"
    class="pk-ph-card"
    :class="`tier-${selectedTier.toLowerCase()}`"
  >
    <div class="pk-ph-head">
      <div>
        <div class="pk-ph-title-row">
          <span class="pk-badge">{{ tierLabel(selectedTier) }}</span>
          <h3>{{ t('athleteDetail.enginePriceHistory.title') }}</h3>
        </div>
        <p class="pk-ph-sub">{{ t('athleteDetail.enginePriceHistory.subtitle') }}</p>
      </div>

      <div class="pk-ph-controls">
        <div v-if="availableTiers.length > 0" class="pk-tier-pills" role="tablist">
          <button
            v-for="tier in availableTiers"
            :key="tier"
            type="button"
            role="tab"
            class="pk-tier-pill"
            :class="[`is-${tier.toLowerCase()}`, { active: selectedTier === tier }]"
            :aria-selected="selectedTier === tier"
            @click="selectTier(tier)"
          >
            {{ tierLabel(tier) }}
          </button>
        </div>

        <select
          v-if="availableSeasons.length > 1"
          v-model="selectedSeason"
          class="pk-ph-select"
          :aria-label="t('athleteDetail.priceHistory.seasonFilter')"
        >
          <option value="">{{ t('athleteDetail.priceHistory.allSeasons') }}</option>
          <option v-for="s in availableSeasons" :key="s" :value="s">
            {{ formatSeasonLabel(s) }}
          </option>
        </select>
      </div>
    </div>

    <div v-if="summary" class="pk-ph-kpi-row">
      <div class="pk-kpi">
        <span class="pk-kpi-label">{{ t('athleteDetail.priceHistory.statStart') }}</span>
        <strong class="pk-kpi-val tabular-nums">{{ formatPrice(summary.start_price) }}</strong>
      </div>
      <div class="pk-kpi">
        <span class="pk-kpi-label">{{ t('athleteDetail.pkPriceHistory.statCurrent') }}</span>
        <strong class="pk-kpi-val tabular-nums">{{ formatPrice(summary.current_price) }}</strong>
      </div>
      <div class="pk-kpi">
        <span class="pk-kpi-label">{{ t('athleteDetail.priceHistory.statTotalDelta') }}</span>
        <strong class="pk-kpi-val tabular-nums" :class="deltaClass(summary.total_delta)">
          {{ formatDelta(summary.total_delta) }}
        </strong>
      </div>
      <div class="pk-kpi">
        <span class="pk-kpi-label">{{ t('athleteDetail.priceHistory.statMin') }} / {{ t('athleteDetail.priceHistory.statMax') }}</span>
        <strong class="pk-kpi-val tabular-nums">
          {{ formatPrice(summary.min_price) }} – {{ formatPrice(summary.max_price) }}
        </strong>
      </div>
    </div>

    <div class="pk-ph-chart-wrap" @mouseleave="activeIndex = null">
      <svg
        :viewBox="`0 0 ${SVG_W} ${SVG_H}`"
        class="pk-ph-svg"
        role="img"
        :aria-label="t('athleteDetail.enginePriceHistory.title')"
      >
        <g v-for="(tick, idx) in yTicks" :key="idx">
          <line
            :x1="PAD_LEFT"
            :x2="SVG_W - PAD_RIGHT"
            :y1="tick.y"
            :y2="tick.y"
            class="pk-grid-line"
          />
          <text :x="PAD_LEFT - 8" :y="tick.y + 4" text-anchor="end" class="pk-axis-text">
            {{ tick.label }}
          </text>
        </g>

        <path v-if="areaPath" :d="areaPath" class="pk-area" />
        <polyline v-if="chartPoints.length >= 2" :points="polylinePoints" class="pk-line" />

        <line
          v-if="activePoint"
          :x1="activePoint.x"
          :y1="PAD_TOP"
          :x2="activePoint.x"
          :y2="PAD_TOP + PLOT_H"
          class="pk-guide-line"
        />

        <g
          v-for="(cp, idx) in chartPoints"
          :key="idx"
          @mouseenter="activeIndex = idx"
          @click="activeIndex = activeIndex === idx ? null : idx"
        >
          <circle :cx="cp.x" :cy="cp.y" r="10" fill="transparent" class="pk-hit" />
          <circle
            :cx="cp.x"
            :cy="cp.y"
            :r="activeIndex === idx ? 5.5 : 3.6"
            class="pk-dot"
            :class="{ active: activeIndex === idx }"
          />
          <text
            v-if="chartPoints.length <= 10 || idx === 0 || idx === chartPoints.length - 1 || idx % Math.ceil(chartPoints.length / 6) === 0"
            :x="cp.x"
            :y="SVG_H - 8"
            text-anchor="middle"
            class="pk-axis-text"
          >
            {{ shortDate(cp.point.event_date || cp.point.date) }}
          </text>
        </g>
      </svg>

      <div v-if="activePoint" class="pk-ph-tooltip">
        <strong>{{ pointEventTitle(activePoint.point) }}</strong>
        <span class="tabular-nums">{{ fullDate(activePoint.point) }}</span>
        <span class="tabular-nums">
          {{ formatPrice(activePoint.point.price) }} {{ t('fantasyPk.mlnUnit') }}
          (<span :class="deltaClass(activePoint.point.delta)">{{ formatDelta(activePoint.point.delta) }}</span>)
        </span>
        <span v-if="activePoint.point.actual_pts != null" class="tabular-nums">
          {{ activePoint.point.actual_pts }} {{ t('common.pts') }}
        </span>
      </div>
    </div>

    <div class="pk-ph-table-toggle-wrap">
      <button type="button" class="pk-ph-table-btn" @click="tableOpen = !tableOpen">
        {{ tableOpen ? t('athleteDetail.priceHistory.hideDetails') : t('athleteDetail.priceHistory.showDetails', { count: points.length }) }}
      </button>
    </div>

    <div v-if="tableOpen" class="pk-ph-table-wrap sj-table-wrap">
      <table class="pk-ph-table sj-table">
        <thead>
          <tr>
            <th>{{ t('athleteDetail.priceHistory.colDate') }}</th>
            <th>{{ t('athleteDetail.priceHistory.colEvent') }}</th>
            <th class="num">{{ t('athleteDetail.priceHistory.colPrice') }}</th>
            <th class="num">{{ t('athleteDetail.priceHistory.colDelta') }}</th>
            <th class="num">{{ t('athleteDetail.enginePriceHistory.colPts', { tier: activeTierShort }) }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(p, idx) in reversedPoints" :key="idx">
            <td class="tabular-nums">{{ fullDate(p) }}</td>
            <td>{{ pointEventTitle(p) }}</td>
            <td class="num tabular-nums"><strong>{{ formatPrice(p.price) }}</strong></td>
            <td class="num tabular-nums" :class="deltaClass(p.delta)">{{ formatDelta(p.delta) }}</td>
            <td class="num tabular-nums">{{ p.actual_pts != null ? p.actual_pts : '—' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.pk-ph-loading,
.pk-ph-empty-note {
  margin: 0;
  padding: 18px 0;
  font-size: 0.88rem;
  color: var(--color-text-muted);
}

.pk-ph-card {
  --tier-accent: #10b981;
  --tier-area: rgba(16, 185, 129, 0.14);
  --tier-soft: rgba(16, 185, 129, 0.14);
  --tier-border: rgba(16, 185, 129, 0.35);
  --tier-badge-text: #047857;

  margin-top: 18px;
  padding: 18px;
  border-radius: 14px;
  border: 1px solid var(--color-border-subtle);
  background: var(--color-surface);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.pk-ph-card.tier-wc {
  --tier-accent: #0284c7;
  --tier-area: rgba(2, 132, 199, 0.14);
  --tier-soft: var(--color-info-soft);
  --tier-border: var(--color-info-border);
  --tier-badge-text: var(--color-info-text);
}

.pk-ph-card.tier-fc {
  --tier-accent: #7c3aed;
  --tier-area: rgba(124, 58, 237, 0.14);
  --tier-soft: rgba(124, 58, 237, 0.12);
  --tier-border: rgba(124, 58, 237, 0.34);
  --tier-badge-text: #6d28d9;
}

:global(:root[data-theme="dark"]) .pk-ph-card {
  --tier-badge-text: #34d399;
}

:global(:root[data-theme="dark"]) .pk-ph-card.tier-wc {
  --tier-accent: #38bdf8;
  --tier-area: rgba(56, 189, 248, 0.16);
  --tier-badge-text: var(--color-info-text);
}

:global(:root[data-theme="dark"]) .pk-ph-card.tier-fc {
  --tier-accent: #a78bfa;
  --tier-area: rgba(167, 139, 250, 0.16);
  --tier-badge-text: #c4b5fd;
}

.pk-ph-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.pk-ph-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.pk-ph-title-row h3 {
  margin: 0;
  font-size: 1rem;
  font-weight: 800;
  color: var(--color-text);
}

.pk-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--tier-soft);
  border: 1px solid var(--tier-border);
  color: var(--tier-badge-text);
  font-size: 0.68rem;
  font-weight: 800;
  letter-spacing: 0.04em;
}

.pk-ph-sub {
  margin: 4px 0 0;
  font-size: 0.8rem;
  color: var(--color-text-muted);
}

.pk-ph-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.pk-tier-pills {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.pk-tier-pill {
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.76rem;
  font-weight: 700;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease;
}

.pk-tier-pill:hover {
  border-color: var(--tier-accent);
  color: var(--color-text);
}

.pk-tier-pill.active {
  background: var(--tier-soft);
  border-color: var(--tier-accent);
  color: var(--tier-badge-text);
}

.pk-ph-select {
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text);
  font-size: 0.82rem;
  font-weight: 600;
}

.pk-ph-kpi-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.pk-kpi {
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.pk-kpi-label {
  font-size: 0.7rem;
  font-weight: 700;
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.pk-kpi-val {
  font-size: 1rem;
  font-weight: 800;
  color: var(--color-text);
}

.delta-up {
  color: var(--color-success-text);
}

.delta-down {
  color: var(--color-danger-text);
}

.delta-neutral {
  color: var(--color-text-secondary);
}

.pk-ph-chart-wrap {
  position: relative;
  width: 100%;
  overflow-x: auto;
}

.pk-ph-svg {
  width: 100%;
  height: auto;
  display: block;
}

.pk-grid-line {
  stroke: var(--color-border-subtle);
  stroke-width: 1;
  stroke-dasharray: 3 4;
}

.pk-guide-line {
  stroke: var(--color-text-muted);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.pk-axis-text {
  fill: var(--color-text-muted);
  font-size: 11px;
  font-weight: 600;
}

.pk-area {
  fill: var(--tier-area);
}

.pk-line {
  fill: none;
  stroke: var(--tier-accent);
  stroke-width: 2.4;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.pk-hit {
  cursor: pointer;
}

.pk-dot {
  fill: var(--tier-accent);
  stroke: var(--color-surface);
  stroke-width: 1.8;
  transition: r 0.12s ease;
}

.pk-dot.active {
  stroke-width: 2.2;
}

.pk-ph-tooltip {
  margin-top: 6px;
  padding: 8px 12px;
  border-radius: 9px;
  border: 1px solid var(--tier-border);
  background: var(--color-surface-subtle);
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 0.78rem;
  color: var(--color-text);
}

.pk-ph-table-toggle-wrap {
  display: flex;
  justify-content: flex-end;
}

.pk-ph-table-btn {
  padding: 6px 12px;
  border-radius: 8px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
}

.pk-ph-table-wrap {
  overflow-x: auto;
}

.pk-ph-table {
  font-size: 0.82rem;
}

.pk-ph-table th.num,
.pk-ph-table td.num {
  text-align: right;
}

@media (max-width: 640px) {
  .pk-ph-card {
    padding: 14px 12px;
  }

  .pk-ph-kpi-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
