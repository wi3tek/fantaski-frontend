<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { API_BASE_URL } from '@/api/client'
import { useI18n } from '@/i18n'

interface PricePoint {
  date: string
  price: number
  previous_price: number | null
  delta: number | null
  pct_change: number | null
  season: string
  source: 'snapshot' | 'legacy'
  is_injured: boolean
  is_disabled: boolean
  event_place: string | null
  event_date: string | null
  rank: number | string | null
}

interface PriceSummary {
  start_price: number
  current_price: number
  min_price: number
  max_price: number
  total_delta: number
  changes_count: number
  seasons: string[]
}

interface PriceHistoryResponse {
  fis_code: number
  season: string | null
  seasons: string[]
  summary: PriceSummary | null
  points: PricePoint[]
}

const props = defineProps<{
  fisCode: number | string
}>()

const { t, formatLocaleDate } = useI18n()

const loading = ref(false)
const error = ref<string | null>(null)
const data = ref<PriceHistoryResponse | null>(null)
const selectedSeason = ref<string>('')
const activeIndex = ref<number | null>(null)
const tableOpen = ref(false)

const fetchHistory = async (seasonParam: string = '') => {
  loading.value = true
  error.value = null
  activeIndex.value = null
  try {
    const token = localStorage.getItem('token')
    const qs = seasonParam ? `?season=${encodeURIComponent(seasonParam)}` : ''
    const res = await fetch(`${API_BASE_URL}/athletes/${props.fisCode}/price-history${qs}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`)
    }
    const payload: PriceHistoryResponse = await res.json()
    data.value = payload
  } catch (e) {
    console.error('Błąd pobierania historii cen:', e)
    error.value = t('athleteDetail.priceHistory.error')
  } finally {
    loading.value = false
  }
}

watch(
  () => props.fisCode,
  () => {
    selectedSeason.value = ''
    fetchHistory('')
  }
)

onMounted(() => {
  fetchHistory('')
})

const onSeasonChange = () => {
  fetchHistory(selectedSeason.value)
}

const points = computed<PricePoint[]>(() => data.value?.points ?? [])
const summary = computed<PriceSummary | null>(() => data.value?.summary ?? null)
const availableSeasons = computed<string[]>(() => data.value?.seasons ?? summary.value?.seasons ?? [])
const reversedPoints = computed<PricePoint[]>(() => [...points.value].reverse())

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

const shortDate = (iso: string): string => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`
}

const fullDate = (iso: string): string => {
  if (!iso) return '—'
  return formatLocaleDate(iso)
}

const formatSeasonLabel = (s: string): string => {
  const yr = Number(s)
  if (!Number.isNaN(yr) && s.length === 4) {
    return `${yr - 1}/${String(yr).slice(-2)}`
  }
  return s
}

// --- Geometria wykresu SVG ---
const SVG_W = 720
const SVG_H = 240
const PAD_LEFT = 48
const PAD_RIGHT = 20
const PAD_TOP = 20
const PAD_BOTTOM = 34

const plotW = SVG_W - PAD_LEFT - PAD_RIGHT
const plotH = SVG_H - PAD_TOP - PAD_BOTTOM

const yDomain = computed(() => {
  const vals = points.value.map((p) => p.price)
  if (!vals.length) return { min: 0, max: 10 }
  let minV = Math.min(...vals)
  let maxV = Math.max(...vals)
  if (minV === maxV) {
    minV = Math.max(0, minV - 1)
    maxV = maxV + 1
  } else {
    const pad = (maxV - minV) * 0.14
    minV = Math.max(0, minV - pad)
    maxV = maxV + pad
  }
  return { min: minV, max: maxV }
})

const chartPoints = computed(() => {
  const list = points.value
  const n = list.length
  const { min, max } = yDomain.value
  const span = max - min || 1
  return list.map((p, idx) => {
    const x = n <= 1 ? PAD_LEFT + plotW / 2 : PAD_LEFT + (idx / (n - 1)) * plotW
    const y = PAD_TOP + (1 - (p.price - min) / span) * plotH
    return { x, y, point: p, idx }
  })
})

const linePath = computed(() => {
  const pts = chartPoints.value
  if (pts.length < 2) return ''
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
})

const areaPath = computed(() => {
  const pts = chartPoints.value
  const first = pts[0]
  const last = pts[pts.length - 1]
  if (pts.length < 2 || !first || !last) return ''
  const baseY = PAD_TOP + plotH
  return `${linePath.value} L ${last.x.toFixed(1)} ${baseY.toFixed(1)} L ${first.x.toFixed(1)} ${baseY.toFixed(1)} Z`
})

const yTicks = computed(() => {
  const { min, max } = yDomain.value
  const steps = 4
  const ticks: Array<{ y: number; label: string }> = []
  for (let i = 0; i <= steps; i++) {
    const val = min + ((max - min) * i) / steps
    const y = PAD_TOP + (1 - i / steps) * plotH
    ticks.push({ y, label: val.toFixed(1) })
  }
  return ticks
})

const xTicks = computed(() => {
  const pts = chartPoints.value
  if (pts.length < 2) return []
  const maxLabels = 5
  if (pts.length <= maxLabels) {
    return pts.map((p) => ({ x: p.x, label: shortDate(p.point.date) }))
  }
  const idxs = new Set<number>()
  idxs.add(0)
  idxs.add(pts.length - 1)
  const step = (pts.length - 1) / (maxLabels - 1)
  for (let i = 1; i < maxLabels - 1; i++) {
    idxs.add(Math.round(i * step))
  }
  return Array.from(idxs)
    .sort((a, b) => a - b)
    .map((idx) => {
      const p = pts[idx]
      return p ? { x: p.x, label: shortDate(p.point.date) } : null
    })
    .filter((t): t is { x: number; label: string } => t !== null)
})

const dotColor = (p: PricePoint): string => {
  if (p.delta != null && p.delta > 0) return '#16a34a'
  if (p.delta != null && p.delta < 0) return '#dc2626'
  return '#0284c7'
}

const activePoint = computed(() => {
  if (activeIndex.value == null) return null
  return chartPoints.value[activeIndex.value] ?? null
})

const tooltipStyle = computed(() => {
  const ap = activePoint.value
  if (!ap) return {}
  const leftPct = (ap.x / SVG_W) * 100
  const topPct = (ap.y / SVG_H) * 100
  const alignRight = leftPct > 65
  const placeBelow = topPct < 38
  return {
    left: alignRight ? 'auto' : `${Math.max(2, leftPct)}%`,
    right: alignRight ? `${Math.max(2, 100 - leftPct)}%` : 'auto',
    top: placeBelow ? `${Math.min(82, topPct + 7)}%` : `${Math.max(2, topPct - 6)}%`,
    transform: placeBelow ? 'translateY(0)' : 'translateY(-100%)',
  }
})

const setActive = (idx: number) => {
  activeIndex.value = idx
}

const clearActive = () => {
  activeIndex.value = null
}

const toggleActive = (idx: number) => {
  activeIndex.value = activeIndex.value === idx ? null : idx
}
</script>

<template>
  <section class="price-history-card">
    <div class="card-header">
      <h3 class="card-title">{{ t('athleteDetail.priceHistory.title') }}</h3>

      <div v-if="availableSeasons.length > 1" class="season-filter">
        <label for="ph-season-select" class="season-label">
          {{ t('athleteDetail.priceHistory.seasonFilter') }}
        </label>
        <select
          id="ph-season-select"
          v-model="selectedSeason"
          class="season-select"
          @change="onSeasonChange"
        >
          <option value="">{{ t('athleteDetail.priceHistory.allSeasons') }}</option>
          <option v-for="s in availableSeasons" :key="s" :value="s">
            {{ formatSeasonLabel(s) }}
          </option>
        </select>
      </div>
    </div>

    <div v-if="loading" class="state-box">
      {{ t('athleteDetail.priceHistory.loading') }}
    </div>

    <div v-else-if="error" class="state-box state-error">
      {{ error }}
    </div>

    <div v-else-if="points.length <= 1" class="state-box state-empty">
      <p class="empty-title">{{ t('athleteDetail.priceHistory.emptyTitle') }}</p>
      <p class="empty-desc">{{ t('athleteDetail.priceHistory.emptyDesc') }}</p>
      <p v-if="points.length === 1 && points[0]" class="single-point-info">
        {{ fullDate(points[0].date) }} — <strong>{{ formatPrice(points[0].price) }}</strong>
      </p>
    </div>

    <div v-else>
      <!-- 4 kafelki podsumowania -->
      <div v-if="summary" class="summary-grid">
        <div class="summary-tile">
          <span class="tile-label">{{ t('athleteDetail.priceHistory.statStart') }}</span>
          <span class="tile-value">{{ formatPrice(summary.start_price) }}</span>
        </div>
        <div class="summary-tile">
          <span class="tile-label">{{ t('athleteDetail.priceHistory.statMin') }}</span>
          <span class="tile-value">{{ formatPrice(summary.min_price) }}</span>
        </div>
        <div class="summary-tile">
          <span class="tile-label">{{ t('athleteDetail.priceHistory.statMax') }}</span>
          <span class="tile-value">{{ formatPrice(summary.max_price) }}</span>
        </div>
        <div class="summary-tile">
          <span class="tile-label">{{ t('athleteDetail.priceHistory.statTotalDelta') }}</span>
          <span class="tile-value" :class="deltaClass(summary.total_delta)">
            {{ formatDelta(summary.total_delta) }}
          </span>
        </div>
      </div>

      <!-- Lekki wykres liniowy SVG -->
      <div class="chart-wrapper" @mouseleave="clearActive">
        <svg
          :viewBox="`0 0 ${SVG_W} ${SVG_H}`"
          class="price-svg"
          role="img"
          :aria-label="t('athleteDetail.priceHistory.chartAria')"
        >
          <defs>
            <linearGradient id="priceAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#0284c7" stop-opacity="0.2" />
              <stop offset="100%" stop-color="#0284c7" stop-opacity="0.01" />
            </linearGradient>
          </defs>

          <!-- Siatka pozioma + etykiety Y -->
          <g v-for="(tick, i) in yTicks" :key="`y-${i}`">
            <line
              :x1="PAD_LEFT"
              :y1="tick.y"
              :x2="SVG_W - PAD_RIGHT"
              :y2="tick.y"
              stroke="var(--color-border)"
              stroke-dasharray="3 3"
              stroke-width="1"
            />
            <text
              :x="PAD_LEFT - 8"
              :y="tick.y + 4"
              text-anchor="end"
              class="axis-text"
            >
              {{ tick.label }}
            </text>
          </g>

          <!-- Etykiety X -->
          <g v-for="(tick, i) in xTicks" :key="`x-${i}`">
            <text
              :x="tick.x"
              :y="SVG_H - 10"
              text-anchor="middle"
              class="axis-text"
            >
              {{ tick.label }}
            </text>
          </g>

          <!-- Wypełnienie + linia główna -->
          <path :d="areaPath" fill="url(#priceAreaGrad)" />
          <path
            :d="linePath"
            fill="none"
            stroke="#0284c7"
            stroke-width="2.4"
            stroke-linejoin="round"
            stroke-linecap="round"
          />

          <!-- Pionowa linia prowadząca przy aktywnym punkcie -->
          <line
            v-if="activePoint"
            :x1="activePoint.x"
            :y1="PAD_TOP"
            :x2="activePoint.x"
            :y2="PAD_TOP + plotH"
            stroke="#94a3b8"
            stroke-dasharray="3 3"
            stroke-width="1"
          />

          <!-- Kropki punktów + większe hit-targety -->
          <g
            v-for="item in chartPoints"
            :key="`p-${item.idx}`"
            class="point-group"
            tabindex="0"
            @mouseenter="setActive(item.idx)"
            @focus="setActive(item.idx)"
            @blur="clearActive"
            @click.stop="toggleActive(item.idx)"
          >
            <circle :cx="item.x" :cy="item.y" r="14" fill="transparent" />
            <circle
              v-if="item.point.is_injured || item.point.is_disabled"
              :cx="item.x"
              :cy="item.y"
              r="7.5"
              fill="none"
              stroke="#ea580c"
              stroke-width="2"
              stroke-dasharray="2 2"
            />
            <circle
              :cx="item.x"
              :cy="item.y"
              :r="activeIndex === item.idx ? 5.5 : 4"
              :fill="dotColor(item.point)"
              stroke="#ffffff"
              stroke-width="1.6"
            />
          </g>
        </svg>

        <!-- Tooltip -->
        <div
          v-if="activePoint"
          class="chart-tooltip"
          :style="tooltipStyle"
        >
          <div class="tt-date">{{ fullDate(activePoint.point.date) }}</div>
          <div class="tt-row">
            <span class="tt-price">{{ formatPrice(activePoint.point.price) }}</span>
            <span
              v-if="activePoint.point.delta != null"
              class="tt-delta"
              :class="deltaClass(activePoint.point.delta)"
            >
              Δ {{ formatDelta(activePoint.point.delta) }}
            </span>
          </div>
          <div v-if="activePoint.point.event_place" class="tt-meta">
            {{ activePoint.point.event_place }}
            <span v-if="activePoint.point.rank != null">
              · {{ t('athleteDetail.priceHistory.rankShort', { rank: activePoint.point.rank }) }}
            </span>
          </div>
          <div v-if="activePoint.point.is_injured" class="tt-flag tt-injured">
            {{ t('athleteDetail.priceHistory.statusInjured') }}
          </div>
          <div v-if="activePoint.point.is_disabled" class="tt-flag tt-disabled">
            {{ t('athleteDetail.priceHistory.statusDisabled') }}
          </div>
        </div>
      </div>

      <!-- Legenda -->
      <div class="chart-legend">
        <span class="legend-item"><i class="dot dot-up"></i>{{ t('athleteDetail.priceHistory.legendUp') }}</span>
        <span class="legend-item"><i class="dot dot-down"></i>{{ t('athleteDetail.priceHistory.legendDown') }}</span>
        <span class="legend-item"><i class="dot dot-flat"></i>{{ t('athleteDetail.priceHistory.legendFlat') }}</span>
        <span class="legend-item"><i class="dot dot-injured"></i>{{ t('athleteDetail.priceHistory.statusInjured') }}</span>
      </div>

      <!-- Zwijana tabela szczegółów -->
      <div class="details-section">
        <button
          type="button"
          class="toggle-details-btn"
          :aria-expanded="tableOpen"
          @click="tableOpen = !tableOpen"
        >
          <span>
            {{
              tableOpen
                ? t('athleteDetail.priceHistory.hideDetails')
                : t('athleteDetail.priceHistory.showDetails', { count: points.length })
            }}
          </span>
          <span class="chevron" :class="{ open: tableOpen }">▾</span>
        </button>

        <div v-if="tableOpen" class="details-body">
          <!-- Desktop: tabela -->
          <div class="table-scroll desktop-only">
            <table class="history-table">
              <thead>
                <tr>
                  <th>{{ t('athleteDetail.priceHistory.colDate') }}</th>
                  <th class="num">{{ t('athleteDetail.priceHistory.colPrice') }}</th>
                  <th class="num">{{ t('athleteDetail.priceHistory.colDelta') }}</th>
                  <th>{{ t('athleteDetail.priceHistory.colEvent') }}</th>
                  <th class="num">{{ t('athleteDetail.priceHistory.colRank') }}</th>
                  <th>{{ t('athleteDetail.priceHistory.colStatus') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(p, i) in reversedPoints" :key="`row-${i}`">
                  <td>{{ fullDate(p.date) }}</td>
                  <td class="num mono">{{ formatPrice(p.price) }}</td>
                  <td class="num mono" :class="deltaClass(p.delta)">{{ formatDelta(p.delta) }}</td>
                  <td>{{ p.event_place || '—' }}</td>
                  <td class="num mono">{{ p.rank != null ? p.rank : '—' }}</td>
                  <td>
                    <span v-if="p.is_injured" class="badge badge-injured">
                      {{ t('athleteDetail.priceHistory.statusInjured') }}
                    </span>
                    <span v-else-if="p.is_disabled" class="badge badge-disabled">
                      {{ t('athleteDetail.priceHistory.statusDisabled') }}
                    </span>
                    <span v-else class="badge badge-ok">—</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Mobile: kompaktowe karty -->
          <div class="mobile-cards mobile-only">
            <div v-for="(p, i) in reversedPoints" :key="`m-${i}`" class="m-card">
              <div class="m-card-top">
                <span class="m-date">{{ fullDate(p.date) }}</span>
                <span class="m-price mono">{{ formatPrice(p.price) }}</span>
              </div>
              <div class="m-card-bottom">
                <span class="m-delta mono" :class="deltaClass(p.delta)">
                  Δ {{ formatDelta(p.delta) }}
                </span>
                <span v-if="p.event_place" class="m-event">
                  {{ p.event_place }}
                  <template v-if="p.rank != null"> (#{{ p.rank }})</template>
                </span>
                <span v-if="p.is_injured" class="badge badge-injured">
                  {{ t('athleteDetail.priceHistory.statusInjured') }}
                </span>
                <span v-else-if="p.is_disabled" class="badge badge-disabled">
                  {{ t('athleteDetail.priceHistory.statusDisabled') }}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.price-history-card {
  margin-top: 4px;
  padding: 18px 20px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-lg);
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 14px;
}

.card-title {
  margin: 0;
  font-size: 1.05em;
  font-weight: 600;
  color: var(--color-text);
}

.season-filter {
  display: flex;
  align-items: center;
  gap: 8px;
}

.season-label {
  font-size: 0.8em;
  color: var(--color-text-muted);
  font-weight: 500;
}

.season-select {
  padding: 4px 8px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 0.84em;
}

.state-box {
  padding: 18px;
  text-align: center;
  color: var(--color-text-muted);
  font-size: 0.9em;
  background: var(--color-surface);
  border: 1px dashed var(--color-border-strong);
  border-radius: var(--radius-sm);
}

.state-error {
  color: var(--color-danger);
  border-color: rgba(220, 38, 38, 0.35);
  background: rgba(220, 38, 38, 0.08);
}

.empty-title {
  margin: 0 0 4px 0;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.empty-desc {
  margin: 0;
  font-size: 0.85em;
  color: var(--color-text-muted);
}

.single-point-info {
  margin: 10px 0 0 0;
  font-size: 0.88em;
  color: var(--color-text);
  font-family: var(--font-mono);
}

.summary-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
  margin-bottom: 14px;
}

.summary-tile {
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.tile-label {
  font-size: 0.72em;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: var(--color-text-muted);
  font-weight: 500;
}

.tile-value {
  font-size: 1.15em;
  font-weight: 700;
  color: var(--color-text);
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.delta-up {
  color: var(--color-success);
}

.delta-down {
  color: var(--color-danger);
}

.delta-neutral {
  color: var(--color-text-muted);
}

.chart-wrapper {
  position: relative;
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  padding: 8px 6px 2px 6px;
}

.price-svg {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}

.axis-text {
  font-size: 11px;
  fill: var(--color-text-muted);
  font-family: var(--font-mono, monospace);
}

.point-group {
  cursor: pointer;
  outline: none;
}

.chart-tooltip {
  position: absolute;
  z-index: 10;
  pointer-events: none;
  min-width: 148px;
  max-width: 220px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: #0f172a;
  color: #f8fafc;
  border: 1px solid rgba(148, 163, 184, 0.2);
  font-size: 0.78em;
  line-height: 1.35;
  box-shadow: var(--shadow-elevated);
}

.tt-date {
  color: #cbd5e1;
  font-size: 0.92em;
  margin-bottom: 2px;
}

.tt-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-family: var(--font-mono);
}

.tt-price {
  font-size: 1.15em;
  font-weight: 700;
  color: #ffffff;
}

.tt-delta.delta-up {
  color: #4ade80;
}

.tt-delta.delta-down {
  color: #f87171;
}

.tt-delta.delta-neutral {
  color: #94a3b8;
}

.tt-meta {
  margin-top: 4px;
  color: #e2e8f0;
  font-size: 0.9em;
}

.tt-flag {
  margin-top: 4px;
  display: inline-block;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 0.85em;
  font-weight: 600;
}

.tt-injured {
  background: rgba(234, 88, 12, 0.25);
  color: #fdba74;
}

.tt-disabled {
  background: rgba(148, 163, 184, 0.25);
  color: #e2e8f0;
}

.chart-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  margin-top: 10px;
  font-size: 0.78em;
  color: var(--color-text-secondary);
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.dot {
  display: inline-block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
}

.dot-up {
  background: var(--color-success);
}

.dot-down {
  background: var(--color-danger);
}

.dot-flat {
  background: var(--color-primary);
}

.dot-injured {
  background: transparent;
  border: 2px dashed #ea580c;
  width: 11px;
  height: 11px;
}

.details-section {
  margin-top: 14px;
}

.toggle-details-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  font-size: 0.84em;
  font-weight: 500;
  color: var(--color-text-secondary);
  background: var(--color-surface);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background 0.15s;
}

.toggle-details-btn:hover {
  background: var(--color-surface-subtle);
}

.chevron {
  display: inline-block;
  transition: transform 0.2s;
}

.chevron.open {
  transform: rotate(180deg);
}

.details-body {
  margin-top: 10px;
}

.table-scroll {
  overflow-x: auto;
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
}

.history-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.85em;
}

.history-table th,
.history-table td {
  padding: 8px 10px;
  text-align: left;
  border-bottom: 1px solid var(--color-border-subtle);
  white-space: nowrap;
  color: var(--color-text);
}

.history-table th {
  font-size: 0.78em;
  text-transform: uppercase;
  letter-spacing: 0.3px;
  color: var(--color-text-muted);
  background: var(--color-surface-subtle);
  font-weight: 600;
}

.history-table tr:last-child td {
  border-bottom: none;
}

.num {
  text-align: right !important;
}

.mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.badge {
  display: inline-block;
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 0.76em;
  font-weight: 600;
}

.badge-injured {
  background: rgba(234, 88, 12, 0.16);
  color: #c2410c;
}

.badge-disabled {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
}

.badge-ok {
  color: var(--color-text-muted);
}

.mobile-only {
  display: none;
}

.mobile-cards {
  display: none;
  flex-direction: column;
  gap: 8px;
}

.m-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  padding: 10px 12px;
}

.m-card-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 4px;
}

.m-date {
  font-size: 0.82em;
  color: var(--color-text-muted);
}

.m-price {
  font-weight: 700;
  color: var(--color-text);
}

.m-card-bottom {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 0.8em;
}

.m-event {
  color: var(--color-text-secondary);
}

:global(:root[data-theme="dark"]) .badge-injured {
  background: rgba(245, 158, 11, 0.2);
  color: #fdba74;
}

@media (max-width: 640px) {
  .price-history-card {
    padding: 14px 12px;
  }

  .summary-grid {
    grid-template-columns: repeat(2, 1fr);
  }

  .desktop-only {
    display: none;
  }

  .mobile-only {
    display: flex;
  }
}
</style>
