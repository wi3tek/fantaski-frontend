<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '@/i18n'

export interface SquadHistoryPoint {
  key: string
  place: string
  label: string
  date: string
  startersPts: number
  allPts: number
  benchPts: number
}

const props = defineProps<{
  points: SquadHistoryPoint[]
}>()

const { t } = useI18n()
const hoveredIdx = ref<number | null>(null)

const CHART_W = 680
const CHART_H = 220
const PAD_L = 44
const PAD_R = 20
const PAD_T = 22
const PAD_B = 42

const plotW = CHART_W - PAD_L - PAD_R
const plotH = CHART_H - PAD_T - PAD_B

const maxY = computed(() => {
  const vals = props.points.flatMap((p) => [p.startersPts, p.allPts])
  const peak = Math.max(...vals, 50)
  return Math.ceil((peak * 1.15) / 50) * 50
})

const yTicks = computed(() => {
  const top = maxY.value
  const steps = 4
  return Array.from({ length: steps + 1 }, (_, i) => {
    const value = Math.round((top / steps) * i)
    const y = PAD_T + plotH - (value / top) * plotH
    return { value, y }
  })
})

const coords = computed(() => {
  const n = props.points.length
  if (n === 0) return []
  return props.points.map((pt, idx) => {
    const x = n === 1 ? PAD_L + plotW / 2 : PAD_L + (idx / (n - 1)) * plotW
    const yStarters = PAD_T + plotH - (pt.startersPts / maxY.value) * plotH
    const yAll = PAD_T + plotH - (pt.allPts / maxY.value) * plotH
    return { ...pt, idx, x, yStarters, yAll }
  })
})

const startersLinePath = computed(() =>
  coords.value.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.yStarters.toFixed(1)}`).join(' '),
)

const startersAreaPath = computed(() => {
  if (coords.value.length === 0) return ''
  const baseY = PAD_T + plotH
  if (coords.value.length === 1) {
    const c = coords.value[0]!
    return `M ${(c.x - 24).toFixed(1)} ${baseY} L ${(c.x - 24).toFixed(1)} ${c.yStarters.toFixed(1)} L ${(c.x + 24).toFixed(1)} ${c.yStarters.toFixed(1)} L ${(c.x + 24).toFixed(1)} ${baseY} Z`
  }
  const first = coords.value[0]!
  const last = coords.value[coords.value.length - 1]!
  return `${startersLinePath.value} L ${last.x.toFixed(1)} ${baseY} L ${first.x.toFixed(1)} ${baseY} Z`
})

const allLinePath = computed(() =>
  coords.value.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.yAll.toFixed(1)}`).join(' '),
)

const hoveredPoint = computed(() =>
  hoveredIdx.value !== null ? coords.value[hoveredIdx.value] ?? null : null,
)

const tooltipLeftPct = computed(() => {
  if (!hoveredPoint.value) return 50
  return Math.min(84, Math.max(16, (hoveredPoint.value.x / CHART_W) * 100))
})

const shortPlace = (place: string) => {
  const clean = (place || '').trim()
  if (clean.length <= 10) return clean
  return `${clean.slice(0, 9)}…`
}

const fmtPts = (val: number) => (Number.isInteger(val) ? String(val) : val.toFixed(1))

const statsSummary = computed(() => {
  if (props.points.length === 0) return null
  const total = props.points.reduce((acc, p) => acc + p.startersPts, 0)
  const avg = total / props.points.length
  const best = props.points.reduce((b, p) => (p.startersPts > b.startersPts ? p : b), props.points[0]!)
  return {
    total: Math.round(total * 10) / 10,
    avg: Math.round(avg * 10) / 10,
    best,
  }
})
</script>

<template>
  <div class="history-chart-root">
    <div v-if="statsSummary" class="history-kpi-row">
      <div class="history-kpi">
        <span class="hk-label">{{ t('mySquad.historyTotalLabel') }}</span>
        <strong class="hk-val tabular-nums">{{ fmtPts(statsSummary.total) }}</strong>
      </div>
      <div class="history-kpi">
        <span class="hk-label">{{ t('mySquad.historyAvgLabel') }}</span>
        <strong class="hk-val tabular-nums">{{ fmtPts(statsSummary.avg) }}</strong>
      </div>
      <div class="history-kpi">
        <span class="hk-label">{{ t('mySquad.historyBestLabel') }}</span>
        <strong class="hk-val tabular-nums">
          {{ fmtPts(statsSummary.best.startersPts) }}
          <span class="hk-sub">{{ statsSummary.best.place }}</span>
        </strong>
      </div>
    </div>

    <div class="chart-legend">
      <span class="legend-item">
        <span class="legend-swatch swatch-starters"></span>
        {{ t('mySquad.historyLegendStarters') }}
      </span>
      <span class="legend-item">
        <span class="legend-swatch swatch-all"></span>
        {{ t('mySquad.historyLegendAll') }}
      </span>
    </div>

    <div class="svg-wrap" @mouseleave="hoveredIdx = null">
      <svg
        :viewBox="`0 0 ${CHART_W} ${CHART_H}`"
        class="history-svg"
        role="img"
        :aria-label="t('mySquad.historyTitle')"
      >
        <defs>
          <linearGradient id="squadStartersArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--color-primary)" stop-opacity="0.28" />
            <stop offset="100%" stop-color="var(--color-primary)" stop-opacity="0.02" />
          </linearGradient>
        </defs>

        <!-- Grid lines -->
        <g class="grid-group">
          <template v-for="tk in yTicks" :key="tk.value">
            <line
              :x1="PAD_L"
              :x2="CHART_W - PAD_R"
              :y1="tk.y"
              :y2="tk.y"
              class="grid-line"
            />
            <text :x="PAD_L - 8" :y="tk.y + 4" text-anchor="end" class="axis-label tabular-nums">
              {{ tk.value }}
            </text>
          </template>
        </g>

        <!-- Area fill for starters -->
        <path v-if="startersAreaPath" :d="startersAreaPath" fill="url(#squadStartersArea)" />

        <!-- All 8 dashed line -->
        <path v-if="coords.length > 1" :d="allLinePath" class="line-all" fill="none" />

        <!-- Starters line -->
        <path v-if="coords.length > 1" :d="startersLinePath" class="line-starters" fill="none" />

        <!-- Vertical hover guide -->
        <line
          v-if="hoveredPoint"
          :x1="hoveredPoint.x"
          :x2="hoveredPoint.x"
          :y1="PAD_T"
          :y2="PAD_T + plotH"
          class="hover-guide"
        />

        <!-- Points & X labels -->
        <g v-for="c in coords" :key="c.key">
          <circle :cx="c.x" :cy="c.yAll" r="3.2" class="dot-all" />
          <circle
            :cx="c.x"
            :cy="c.yStarters"
            :r="hoveredIdx === c.idx ? 6 : 4.2"
            class="dot-starters"
          />
          <text :x="c.x" :y="CHART_H - 22" text-anchor="middle" class="axis-place">
            {{ shortPlace(c.place) }}
          </text>
          <text :x="c.x" :y="CHART_H - 9" text-anchor="middle" class="axis-date tabular-nums">
            {{ c.date.slice(5) }}
          </text>
          <!-- Hit target -->
          <rect
            :x="c.x - Math.max(18, plotW / Math.max(coords.length * 2, 2))"
            :y="PAD_T"
            :width="Math.max(36, plotW / Math.max(coords.length, 1))"
            :height="plotH + 34"
            fill="transparent"
            class="hit-target"
            @mouseenter="hoveredIdx = c.idx"
            @click="hoveredIdx = hoveredIdx === c.idx ? null : c.idx"
          />
        </g>
      </svg>

      <div
        v-if="hoveredPoint"
        class="chart-tooltip"
        :style="{ left: `${tooltipLeftPct}%` }"
      >
        <div class="tt-title">{{ hoveredPoint.place }}</div>
        <div class="tt-date tabular-nums">{{ hoveredPoint.date }}</div>
        <div class="tt-row">
          <span class="tt-dot swatch-starters"></span>
          <span>{{ t('mySquad.historyLegendStarters') }}:</span>
          <strong class="tabular-nums">{{ fmtPts(hoveredPoint.startersPts) }}</strong>
        </div>
        <div class="tt-row">
          <span class="tt-dot swatch-all"></span>
          <span>{{ t('mySquad.historyLegendAll') }}:</span>
          <strong class="tabular-nums">{{ fmtPts(hoveredPoint.allPts) }}</strong>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.history-chart-root {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.history-kpi-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.history-kpi {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: 10px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.hk-label {
  font-size: 0.7rem;
  font-weight: 600;
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.hk-val {
  font-size: 1rem;
  font-weight: 800;
  color: var(--color-text);
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
}

.hk-sub {
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--color-text-muted);
}

.chart-legend {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  font-size: 0.76rem;
  color: var(--color-text-secondary);
  font-weight: 600;
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.legend-swatch {
  width: 12px;
  height: 3px;
  border-radius: 999px;
  display: inline-block;
}

.swatch-starters {
  background: var(--color-primary);
}

.swatch-all {
  background: var(--color-gold);
}

.svg-wrap {
  position: relative;
  width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
}

.history-svg {
  width: 100%;
  min-width: 320px;
  height: auto;
  display: block;
}

.grid-line {
  stroke: var(--color-border-subtle);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.axis-label {
  fill: var(--color-text-muted);
  font-size: 11px;
  font-weight: 600;
}

.axis-place {
  fill: var(--color-text-secondary);
  font-size: 10px;
  font-weight: 600;
}

.axis-date {
  fill: var(--color-text-muted);
  font-size: 9.5px;
}

.line-starters {
  stroke: var(--color-primary);
  stroke-width: 2.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.line-all {
  stroke: var(--color-gold);
  stroke-width: 1.9;
  stroke-dasharray: 5 4;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 0.9;
}

.dot-starters {
  fill: var(--color-surface);
  stroke: var(--color-primary);
  stroke-width: 2.4;
  transition: r 0.14s ease;
}

.dot-all {
  fill: var(--color-gold);
}

.hover-guide {
  stroke: var(--color-border-strong);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.hit-target {
  cursor: pointer;
}

.chart-tooltip {
  position: absolute;
  top: 6px;
  transform: translateX(-50%);
  background: #0f172a;
  color: #f8fafc;
  border: 1px solid rgba(148, 163, 184, 0.25);
  border-radius: 9px;
  padding: 7px 10px;
  font-size: 0.74rem;
  line-height: 1.35;
  pointer-events: none;
  box-shadow: 0 8px 20px rgba(2, 6, 23, 0.45);
  white-space: nowrap;
  z-index: 4;
}

.tt-title {
  font-weight: 700;
  color: #ffffff;
}

.tt-date {
  font-size: 0.68rem;
  color: #94a3b8;
  margin-bottom: 3px;
}

.tt-row {
  display: flex;
  align-items: center;
  gap: 5px;
}

.tt-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  display: inline-block;
}

@media (max-width: 520px) {
  .history-kpi-row {
    grid-template-columns: 1fr;
  }
}
</style>
