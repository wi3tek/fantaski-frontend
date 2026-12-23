<script setup lang="ts">
import { ref, computed } from 'vue'
import { useI18n } from '@/i18n'
import CountryFlag from '@/components/CountryFlag.vue'
import type { AthletePickEvent, CountedCompetition } from './DraftProgressChart.vue'

interface NormalizedEvent {
  session_id: string
  event_place: string
  date: string
  country: string
  hill_size: number | null
  hill_type: string
  rank: number | null
  points: number
  isMissing: boolean
  tier: 'podium' | 'top10' | 'top30' | 'zero'
}

const props = withDefaults(
  defineProps<{
    mode: 'full' | 'sparkline'
    events?: AthletePickEvent[]
    countedCompetitions?: CountedCompetition[]
  }>(),
  {
    events: () => [],
    countedCompetitions: () => [],
  }
)

const { t } = useI18n()

const hoveredIdx = ref<number | null>(null)
const pinnedIdx = ref<number | null>(null)

const roundPts = (val: number): number => {
  const r = Math.round(val * 10) / 10
  return Math.abs(r) < 1e-9 ? 0 : r
}

const formatPts = (val: number): string => {
  const r = roundPts(val)
  return Number.isInteger(r) ? String(r) : r.toFixed(1)
}

const getTier = (rank: number | null, points: number): NormalizedEvent['tier'] => {
  if (points <= 0) return 'zero'
  if (rank !== null && rank >= 1 && rank <= 3) return 'podium'
  if (rank !== null && rank <= 10) return 'top10'
  return 'top30'
}

// Skala kolorów: intensywna zieleń = najlepsze wyniki (podium),
// jasna zieleń = Top 10, błękit Fantaski = Top 30, neutralny szary = 0 pkt
const TIER_COLORS: Record<NormalizedEvent['tier'], string> = {
  podium: '#16a34a',
  top10: '#34d399',
  top30: '#38bdf8',
  zero: '#cbd5e1',
}

const normalizedEvents = computed<NormalizedEvent[]>(() => {
  const bySession = new Map<string, { points: number; rank: number | null; event_place: string; date: string }>()
  for (const ev of props.events || []) {
    const sid = String(ev.session_id || '')
    if (!sid) continue
    const existing = bySession.get(sid)
    const pts = Number(ev.points || 0)
    const rk = typeof ev.rank === 'number' && ev.rank > 0 ? ev.rank : null
    if (existing) {
      existing.points = roundPts(existing.points + pts)
      if (rk !== null && (existing.rank === null || rk < existing.rank)) {
        existing.rank = rk
      }
    } else {
      bySession.set(sid, {
        points: roundPts(pts),
        rank: rk,
        event_place: ev.event_place || '',
        date: ev.date || '',
      })
    }
  }

  if (props.countedCompetitions && props.countedCompetitions.length > 0) {
    return props.countedCompetitions.map((comp) => {
      const matched = bySession.get(comp.id)
      const pts = matched ? matched.points : 0
      const rank = matched ? matched.rank : null
      return {
        session_id: comp.id,
        event_place: comp.event_place || matched?.event_place || '',
        date: comp.date || matched?.date || '',
        country: comp.country || '',
        hill_size: comp.hill_size ?? null,
        hill_type: comp.hill_type || '',
        rank,
        points: pts,
        isMissing: !matched,
        tier: getTier(rank, pts),
      }
    })
  }

  // Fallback gdy countedCompetitions jest puste
  return [...(props.events || [])]
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))
    .map((ev) => {
      const pts = roundPts(Number(ev.points || 0))
      const rank = typeof ev.rank === 'number' && ev.rank > 0 ? ev.rank : null
      return {
        session_id: String(ev.session_id || ''),
        event_place: ev.event_place || '',
        date: ev.date || '',
        country: '',
        hill_size: null,
        hill_type: '',
        rank,
        points: pts,
        isMissing: false,
        tier: getTier(rank, pts),
      }
    })
})

const maxPoints = computed(() => {
  let max = 0
  for (const ev of normalizedEvents.value) {
    if (ev.points > max) max = ev.points
  }
  if (max <= 0) return 100
  if (max <= 30) return 30
  if (max <= 60) return 60
  return 100
})

const shortDate = (isoDate: string): string => {
  if (!isoDate) return ''
  const parts = isoDate.slice(0, 10).split('-')
  if (parts.length === 3) return `${parts[2]}.${parts[1]}`
  return isoDate.slice(0, 10)
}

const activeIdx = computed<number | null>(() => {
  if (pinnedIdx.value !== null && pinnedIdx.value < normalizedEvents.value.length) {
    return pinnedIdx.value
  }
  if (hoveredIdx.value !== null && hoveredIdx.value < normalizedEvents.value.length) {
    return hoveredIdx.value
  }
  return null
})

const activeItem = computed<NormalizedEvent | null>(() => {
  if (activeIdx.value === null) return null
  return normalizedEvents.value[activeIdx.value] || null
})

const onBarTap = (idx: number) => {
  pinnedIdx.value = pinnedIdx.value === idx ? null : idx
}

const formatNativeTitle = (ev: NormalizedEvent): string => {
  const rankPart = ev.rank !== null ? ` (#${ev.rank})` : ` (${t('draft.athleteChartNoStart')})`
  return `${ev.event_place} (${ev.date}): ${formatPts(ev.points)} ${t('common.pts')}${rankPart}`
}

// === FULL MODE SVG LAYOUT ===
const FULL_H = 156
const FULL_PAD_TOP = 18
const FULL_PAD_BOTTOM = 30
const FULL_PAD_LEFT = 34
const FULL_PAD_RIGHT = 12
const FULL_PLOT_H = FULL_H - FULL_PAD_TOP - FULL_PAD_BOTTOM

const fullSvgWidth = computed(() => {
  const n = normalizedEvents.value.length
  if (n <= 1) return 460
  const minSlot = n > 18 ? 22 : n > 10 ? 32 : 42
  return Math.max(460, FULL_PAD_LEFT + FULL_PAD_RIGHT + n * minSlot)
})

const fullNeedsScroll = computed(() => normalizedEvents.value.length > 14)

const fullSlotW = computed(() => {
  const n = Math.max(1, normalizedEvents.value.length)
  return (fullSvgWidth.value - FULL_PAD_LEFT - FULL_PAD_RIGHT) / n
})

const fullBarW = computed(() => {
  if (normalizedEvents.value.length === 1) return 42
  return Math.max(8, Math.min(28, fullSlotW.value * 0.64))
})

const getFullBarX = (idx: number): number => {
  const center = FULL_PAD_LEFT + idx * fullSlotW.value + fullSlotW.value / 2
  return center - fullBarW.value / 2
}

const getFullBarH = (pts: number): number => {
  if (pts <= 0) return 3
  return Math.max(5, Math.min(FULL_PLOT_H, (pts / maxPoints.value) * FULL_PLOT_H))
}

const fullLabelStep = computed(() => {
  const n = normalizedEvents.value.length
  if (n <= 8) return 1
  if (n <= 16) return 2
  return Math.ceil(n / 7)
})

const showFullLabel = (idx: number): boolean => {
  const n = normalizedEvents.value.length
  if (n <= 8) return true
  if (idx === 0 || idx === n - 1) return true
  return idx % fullLabelStep.value === 0
}

const fullYTicks = computed(() => {
  const m = maxPoints.value
  return [
    { val: m, y: FULL_PAD_TOP },
    { val: Math.round(m / 2), y: FULL_PAD_TOP + FULL_PLOT_H / 2 },
    { val: 0, y: FULL_PAD_TOP + FULL_PLOT_H },
  ]
})

// === SPARKLINE MODE SVG LAYOUT (wyłącznie desktop) ===
const SPARK_H = 24
const sparkBarW = computed(() => {
  const n = normalizedEvents.value.length
  if (n <= 6) return 10
  if (n <= 12) return 7.5
  if (n <= 20) return 5
  return 3.5
})
const sparkGap = computed(() => (normalizedEvents.value.length > 16 ? 1.5 : 2))
const sparkSvgW = computed(() => {
  const n = normalizedEvents.value.length
  if (n === 0) return 20
  return Math.max(26, n * sparkBarW.value + Math.max(0, n - 1) * sparkGap.value)
})

const getSparkBarH = (pts: number): number => {
  if (pts <= 0) return 2.5
  return Math.max(4.5, Math.min(SPARK_H - 2, (pts / maxPoints.value) * (SPARK_H - 2)))
}
</script>

<template>
  <!-- SPARKLINE MODE (wyświetlany tylko na desktopie z poziomu DraftLeagueView) -->
  <div v-if="mode === 'sparkline'" class="aec-spark-wrap" @click.stop>
    <span v-if="normalizedEvents.length === 0" class="aec-spark-empty">—</span>
    <template v-else>
      <svg
        :viewBox="`0 0 ${sparkSvgW} ${SPARK_H}`"
        :width="Math.min(138, sparkSvgW)"
        :height="SPARK_H"
        class="aec-spark-svg"
        role="img"
        :aria-label="t('draft.athleteChartTitle')"
        @mouseleave="hoveredIdx = null"
      >
        <line x1="0" :y1="SPARK_H - 1" :x2="sparkSvgW" :y2="SPARK_H - 1" stroke="#e2e8f0" stroke-width="1" />
        <g v-for="(ev, idx) in normalizedEvents" :key="`${ev.session_id}_${idx}`">
          <rect
            :x="idx * (sparkBarW + sparkGap)"
            :y="SPARK_H - getSparkBarH(ev.points)"
            :width="sparkBarW"
            :height="getSparkBarH(ev.points)"
            :fill="TIER_COLORS[ev.tier]"
            :stroke="activeIdx === idx ? '#0f172a' : 'none'"
            :stroke-width="activeIdx === idx ? 1 : 0"
            rx="1.5"
            class="aec-spark-bar"
            @mouseenter="hoveredIdx = idx"
            @click.stop="onBarTap(idx)"
          >
            <title>{{ formatNativeTitle(ev) }}</title>
          </rect>
        </g>
      </svg>
      <div v-if="activeItem" class="aec-spark-caption" :class="`cap-${activeItem.tier}`">
        <span>{{ shortDate(activeItem.date) }}</span>
        <strong>{{ activeItem.points > 0 ? `+${formatPts(activeItem.points)}` : '0' }}</strong>
      </div>
    </template>
  </div>

  <!-- FULL MODE (modal szczegółów punktacji) -->
  <div v-else class="aec-full-wrap">
    <div v-if="normalizedEvents.length === 0" class="aec-full-empty">
      {{ t('draft.athleteChartEmpty') }}
    </div>
    <template v-else>
      <div class="aec-full-head">
        <span class="aec-full-title">{{ t('draft.athleteChartTitle') }}</span>
        <div class="aec-legend-inline">
          <span class="aec-leg-item"><i :style="{ background: TIER_COLORS.podium }"></i>{{ t('draft.athleteChartLegendPodium') }}</span>
          <span class="aec-leg-item"><i :style="{ background: TIER_COLORS.top10 }"></i>{{ t('draft.athleteChartLegendTop10') }}</span>
          <span class="aec-leg-item"><i :style="{ background: TIER_COLORS.top30 }"></i>{{ t('draft.athleteChartLegendTop30') }}</span>
          <span class="aec-leg-item"><i :style="{ background: TIER_COLORS.zero }"></i>{{ t('draft.athleteChartLegendZero') }}</span>
        </div>
      </div>

      <div class="aec-full-scroll" :class="{ 'is-scrollable': fullNeedsScroll }">
        <svg
          :viewBox="`0 0 ${fullSvgWidth} ${FULL_H}`"
          class="aec-full-svg"
          :style="fullNeedsScroll ? { width: `${fullSvgWidth}px`, minWidth: `${fullSvgWidth}px` } : { width: '100%' }"
          role="img"
          :aria-label="t('draft.athleteChartTitle')"
          @mouseleave="hoveredIdx = null"
        >
          <!-- Poziome linie siatki -->
          <g v-for="tk in fullYTicks" :key="tk.val">
            <line
              :x1="FULL_PAD_LEFT"
              :y1="tk.y"
              :x2="fullSvgWidth - FULL_PAD_RIGHT"
              :y2="tk.y"
              stroke="#e2e8f0"
              :stroke-dasharray="tk.val === 0 ? 'none' : '3 3'"
              stroke-width="1"
            />
            <text
              :x="FULL_PAD_LEFT - 6"
              :y="tk.y + 3.5"
              text-anchor="end"
              class="aec-axis-y"
            >
              {{ tk.val }}
            </text>
          </g>

          <!-- Słupki i strefy kliknięcia -->
          <g v-for="(ev, idx) in normalizedEvents" :key="`fb_${ev.session_id}_${idx}`">
            <rect
              :x="FULL_PAD_LEFT + idx * fullSlotW"
              :y="FULL_PAD_TOP"
              :width="fullSlotW"
              :height="FULL_PLOT_H + FULL_PAD_BOTTOM - 4"
              :fill="activeIdx === idx ? 'rgba(22, 163, 74, 0.08)' : 'transparent'"
              rx="4"
              class="aec-hit-zone"
              @mouseenter="hoveredIdx = idx"
              @click.stop="onBarTap(idx)"
            >
              <title>{{ formatNativeTitle(ev) }}</title>
            </rect>

            <rect
              :x="getFullBarX(idx)"
              :y="FULL_PAD_TOP + FULL_PLOT_H - getFullBarH(ev.points)"
              :width="fullBarW"
              :height="getFullBarH(ev.points)"
              :fill="TIER_COLORS[ev.tier]"
              :stroke="activeIdx === idx ? '#0f172a' : 'none'"
              :stroke-width="activeIdx === idx ? 1.5 : 0"
              rx="3"
              pointer-events="none"
            />

            <text
              v-if="normalizedEvents.length <= 10 || activeIdx === idx"
              :x="getFullBarX(idx) + fullBarW / 2"
              :y="FULL_PAD_TOP + FULL_PLOT_H - getFullBarH(ev.points) - 4"
              text-anchor="middle"
              class="aec-bar-val"
              pointer-events="none"
            >
              {{ ev.points > 0 ? formatPts(ev.points) : '0' }}
            </text>

            <text
              v-if="showFullLabel(idx) || activeIdx === idx"
              :x="getFullBarX(idx) + fullBarW / 2"
              :y="FULL_PAD_TOP + FULL_PLOT_H + 15"
              text-anchor="middle"
              class="aec-axis-x"
              :class="{ 'is-active': activeIdx === idx }"
              pointer-events="none"
            >
              {{ shortDate(ev.date) }}
            </text>
          </g>
        </svg>
      </div>

      <!-- Interaktywny pasek szczegółów po kliknięciu/najechaniu -->
      <div v-if="activeItem" class="aec-tooltip-card" :class="`tier-${activeItem.tier}`">
        <div class="aec-tt-left">
          <div class="aec-tt-place-row">
            <CountryFlag v-if="activeItem.country" :code="activeItem.country" size="xs" />
            <strong>{{ activeItem.event_place }}</strong>
            <span v-if="activeItem.hill_size" class="aec-tt-hill">HS{{ activeItem.hill_size }}</span>
            <span class="aec-tt-date">{{ activeItem.date }}</span>
          </div>
          <div class="aec-tt-meta">
            <span v-if="activeItem.rank !== null">{{ t('draft.athleteChartRankLabel', { rank: `#${activeItem.rank}` }) }}</span>
            <span v-else class="aec-tt-muted">{{ t('draft.athleteChartNoStart') }}</span>
            <span class="aec-tt-pts" :class="`pts-${activeItem.tier}`">
              +{{ formatPts(activeItem.points) }} {{ t('common.pts') }}
            </span>
          </div>
        </div>

        <div class="aec-tt-actions">
          <RouterLink
            v-if="activeItem.session_id"
            :to="`/sessions/${encodeURIComponent(activeItem.session_id)}`"
            class="aec-tt-link"
          >
            {{ t('draft.athleteChartOpenSession') }}
          </RouterLink>
          <button
            v-if="pinnedIdx !== null"
            type="button"
            class="aec-tt-close"
            :aria-label="t('draft.chartTooltipClose')"
            @click="pinnedIdx = null"
          >
            ×
          </button>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
/* Sparkline mode */
.aec-spark-wrap {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
  max-width: 100%;
}

.aec-spark-empty {
  color: #94a3b8;
  font-size: 0.78rem;
}

.aec-spark-svg {
  display: block;
  max-width: 100%;
  height: auto;
  overflow: visible;
}

.aec-spark-bar {
  cursor: pointer;
  transition: opacity 0.12s ease;
}

.aec-spark-bar:hover {
  opacity: 0.82;
}

.aec-spark-caption {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.66rem;
  color: #334155;
  background: #f1f5f9;
  border-radius: 4px;
  padding: 1px 5px;
  line-height: 1.3;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.aec-spark-caption.cap-podium {
  background: #dcfce7;
  color: #15803d;
}

.aec-spark-caption.cap-top10 {
  background: #d1fae5;
  color: #047857;
}

.aec-spark-caption.cap-top30 {
  background: #e0f2fe;
  color: #0369a1;
}

/* Full mode */
.aec-full-wrap {
  background: #f8fafc;
  border-bottom: 1px solid #e2e8f0;
  padding: 11px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.aec-full-empty {
  font-size: 0.8rem;
  color: #64748b;
  text-align: center;
  padding: 8px 0;
}

.aec-full-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.aec-full-title {
  font-size: 0.76rem;
  font-weight: 800;
  color: #0f172a;
}

.aec-legend-inline {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.aec-leg-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.68rem;
  color: #475569;
  font-weight: 700;
}

.aec-leg-item i {
  display: inline-block;
  width: 9px;
  height: 9px;
  border-radius: 2px;
}

.aec-full-scroll {
  width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: thin;
}

.aec-full-svg {
  display: block;
  height: auto;
  user-select: none;
}

.aec-axis-y {
  font-size: 9.5px;
  fill: #64748b;
  font-variant-numeric: tabular-nums;
}

.aec-bar-val {
  font-size: 9px;
  font-weight: 700;
  fill: #1e293b;
  font-variant-numeric: tabular-nums;
}

.aec-axis-x {
  font-size: 9px;
  fill: #64748b;
  font-variant-numeric: tabular-nums;
}

.aec-axis-x.is-active {
  fill: #16a34a;
  font-weight: 800;
}

.aec-hit-zone {
  cursor: pointer;
}

/* Tooltip card */
.aec-tooltip-card {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-left: 4px solid #cbd5e1;
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 0.78rem;
}

.aec-tooltip-card.tier-podium {
  border-left-color: #16a34a;
  background: #f0fdf4;
}

.aec-tooltip-card.tier-top10 {
  border-left-color: #34d399;
}

.aec-tooltip-card.tier-top30 {
  border-left-color: #38bdf8;
}

.aec-tt-left {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.aec-tt-place-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  color: #0f172a;
}

.aec-tt-hill {
  background: #e0f2fe;
  color: #0369a1;
  font-size: 0.68rem;
  font-weight: 800;
  padding: 1px 5px;
  border-radius: 4px;
}

.aec-tt-date {
  color: #64748b;
  font-size: 0.72rem;
  font-variant-numeric: tabular-nums;
}

.aec-tt-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 0.74rem;
  color: #334155;
}

.aec-tt-muted {
  color: #64748b;
  font-style: italic;
}

.aec-tt-pts {
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.aec-tt-pts.pts-podium {
  color: #15803d;
}

.aec-tt-pts.pts-top10 {
  color: #059669;
}

.aec-tt-pts.pts-top30 {
  color: #0284c7;
}

.aec-tt-pts.pts-zero {
  color: #64748b;
}

.aec-tt-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.aec-tt-link {
  background: #0284c7;
  color: #ffffff;
  text-decoration: none;
  font-size: 0.72rem;
  font-weight: 700;
  padding: 5px 9px;
  border-radius: 6px;
  white-space: nowrap;
}

.aec-tt-link:hover {
  background: #0369a1;
}

.aec-tt-close {
  background: #f1f5f9;
  color: #334155;
  border: 1px solid #cbd5e1;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  font-size: 0.95rem;
  line-height: 1;
  cursor: pointer;
}
</style>
