<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { API_BASE_URL } from '@/api/client'
import { useI18n } from '@/i18n'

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

interface PkPriceHistoryResponse {
  fis_code: number
  has_pk_history: boolean
  season: string | null
  seasons: string[]
  summary: PkPriceSummary | null
  points: PkPricePoint[]
}

const props = defineProps<{
  fisCode: number | string
}>()

const { t, formatLocaleDate } = useI18n()

const loading = ref(false)
const data = ref<PkPriceHistoryResponse | null>(null)
const selectedSeason = ref<string>('')
const activeIndex = ref<number | null>(null)
const tableOpen = ref(false)

const fetchHistory = async (seasonParam = '') => {
  loading.value = true
  activeIndex.value = null
  try {
    const token = localStorage.getItem('token')
    const qs = seasonParam ? `?season=${encodeURIComponent(seasonParam)}` : ''
    const res = await fetch(`${API_BASE_URL}/athletes/${props.fisCode}/pk-price-history${qs}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!res.ok) {
      data.value = null
      return
    }
    data.value = await res.json()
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
    fetchHistory('')
  },
)

onMounted(() => {
  fetchHistory('')
})

const onSeasonChange = () => {
  fetchHistory(selectedSeason.value)
}

const hasPkHistory = computed(() => Boolean(data.value?.has_pk_history && (data.value?.points?.length || 0) > 0))
const points = computed<PkPricePoint[]>(() => data.value?.points ?? [])
const summary = computed<PkPriceSummary | null>(() => data.value?.summary ?? null)
const availableSeasons = computed<string[]>(() => data.value?.seasons ?? summary.value?.seasons ?? [])
const reversedPoints = computed<PkPricePoint[]>(() => [...points.value].reverse())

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
  <section v-if="!loading && hasPkHistory" class="pk-ph-card">
    <div class="pk-ph-head">
      <div>
        <div class="pk-ph-title-row">
          <span class="pk-badge">PK (COC)</span>
          <h3>{{ t('athleteDetail.pkPriceHistory.title') }}</h3>
        </div>
        <p class="pk-ph-sub">{{ t('athleteDetail.pkPriceHistory.subtitle') }}</p>
      </div>

      <select
        v-if="availableSeasons.length > 1"
        v-model="selectedSeason"
        class="pk-ph-select"
        @change="onSeasonChange"
      >
        <option value="">{{ t('athleteDetail.priceHistory.allSeasons') }}</option>
        <option v-for="s in availableSeasons" :key="s" :value="s">
          {{ formatSeasonLabel(s) }}
        </option>
      </select>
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
      <svg :viewBox="`0 0 ${SVG_W} ${SVG_H}`" class="pk-ph-svg" role="img">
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

        <g
          v-for="(cp, idx) in chartPoints"
          :key="idx"
          @mouseenter="activeIndex = idx"
          @click="activeIndex = idx"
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
        <strong>{{ activePoint.point.event_place || (activePoint.point.source === 'seed' ? t('athleteDetail.pkPriceHistory.seedLabel') : 'PK') }}</strong>
        <span class="tabular-nums">{{ fullDate(activePoint.point) }}</span>
        <span class="tabular-nums">
          {{ formatPrice(activePoint.point.price) }} mln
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

    <div v-if="tableOpen" class="pk-ph-table-wrap">
      <table class="pk-ph-table">
        <thead>
          <tr>
            <th>{{ t('athleteDetail.priceHistory.colDate') }}</th>
            <th>{{ t('athleteDetail.priceHistory.colEvent') }}</th>
            <th class="num">{{ t('athleteDetail.priceHistory.colPrice') }}</th>
            <th class="num">{{ t('athleteDetail.priceHistory.colDelta') }}</th>
            <th class="num">{{ t('athleteDetail.pkPriceHistory.colPts') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(p, idx) in reversedPoints" :key="idx">
            <td class="tabular-nums">{{ fullDate(p) }}</td>
            <td>
              {{ p.event_place || (p.source === 'seed' ? t('athleteDetail.pkPriceHistory.seedLabel') : 'PK') }}
            </td>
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
.pk-ph-card {
  margin-top: 18px;
  padding: 18px;
  border-radius: 14px;
  border: 1px solid var(--color-border-subtle);
  background: var(--color-surface);
  display: flex;
  flex-direction: column;
  gap: 14px;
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
  background: rgba(16, 185, 129, 0.14);
  border: 1px solid rgba(16, 185, 129, 0.35);
  color: #047857;
  font-size: 0.68rem;
  font-weight: 800;
  letter-spacing: 0.04em;
}

:global(:root[data-theme="dark"]) .pk-badge {
  color: #34d399;
}

.pk-ph-sub {
  margin: 4px 0 0;
  font-size: 0.8rem;
  color: var(--color-text-muted);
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
  color: #16a34a;
}

.delta-down {
  color: #dc2626;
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

.pk-axis-text {
  fill: var(--color-text-muted);
  font-size: 11px;
  font-weight: 600;
}

.pk-area {
  fill: rgba(16, 185, 129, 0.14);
}

.pk-line {
  fill: none;
  stroke: #10b981;
  stroke-width: 2.4;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.pk-hit {
  cursor: pointer;
}

.pk-dot {
  fill: #10b981;
  stroke: var(--color-surface);
  stroke-width: 1.8;
  transition: r 0.12s ease;
}

.pk-dot.active {
  fill: #059669;
  stroke-width: 2.2;
}

.pk-ph-tooltip {
  margin-top: 6px;
  padding: 8px 12px;
  border-radius: 9px;
  border: 1px solid rgba(16, 185, 129, 0.35);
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
  width: 100%;
  border-collapse: collapse;
  font-size: 0.82rem;
}

.pk-ph-table th,
.pk-ph-table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--color-border-subtle);
  text-align: left;
}

.pk-ph-table th.num,
.pk-ph-table td.num {
  text-align: right;
}

.pk-ph-table th {
  font-size: 0.72rem;
  font-weight: 800;
  text-transform: uppercase;
  color: var(--color-text-muted);
}

@media (max-width: 640px) {
  .pk-ph-kpi-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
