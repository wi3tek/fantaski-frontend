<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useI18n } from '@/i18n'
import CountryFlag from '@/components/CountryFlag.vue'

export interface CountedCompetition {
  id: string
  event_place: string
  date: string
  country?: string
  hill_size?: number | null
  hill_type?: string
}

export interface AthletePickEvent {
  session_id?: string
  event_place?: string
  date?: string
  rank?: number | null
  points?: number
}

export interface DraftPick {
  fis_code?: string | number
  full_name?: string
  points?: number
  events?: AthletePickEvent[]
}

export interface StandingRow {
  user_id: string
  name: string
  picture?: string
  draft_order?: number
  rank?: number
  total_points?: number
  picks?: DraftPick[]
}

type ChartMode = 'cumulative' | 'perEvent' | 'rank'

const props = withDefaults(
  defineProps<{
    standings: StandingRow[]
    countedCompetitions: CountedCompetition[]
    currentUserId?: string
    collapsibleOnMobile?: boolean
  }>(),
  {
    currentUserId: '',
    collapsibleOnMobile: true,
  }
)

const { t } = useI18n()

const OTHER_PALETTE = [
  '#34d399',
  '#fbbf24',
  '#f472b6',
  '#a78bfa',
  '#fb923c',
  '#2dd4bf',
  '#e879f9',
  '#facc15',
  '#f87171',
  '#818cf8',
]

const chartMode = ref<ChartMode>('cumulative')
const isCollapsed = ref(false)
const hiddenUserIds = ref<string[]>([])
const hoveredUserId = ref<string | null>(null)
const hoveredEventIdx = ref<number | null>(null)
const pinnedEventIdx = ref<number | null>(null)

const roundPts = (val: number): number => {
  const rounded = Math.round(val * 10) / 10
  return Math.abs(rounded) < 1e-9 ? 0 : rounded
}

const formatPts = (val: number): string => {
  const r = roundPts(val)
  return Number.isInteger(r) ? String(r) : r.toFixed(1)
}

const shortDate = (isoDate: string): string => {
  if (!isoDate) return ''
  const parts = isoDate.slice(0, 10).split('-')
  if (parts.length === 3) return `${parts[2]}.${parts[1]}`
  return isoDate.slice(0, 10)
}

const shortPlace = (place: string, maxLen = 9): string => {
  const clean = (place || '').trim()
  if (clean.length <= maxLen) return clean
  return `${clean.slice(0, maxLen - 1)}…`
}

const activeEventIdx = computed<number | null>(() => {
  if (pinnedEventIdx.value !== null && pinnedEventIdx.value < props.countedCompetitions.length) {
    return pinnedEventIdx.value
  }
  if (hoveredEventIdx.value !== null && hoveredEventIdx.value < props.countedCompetitions.length) {
    return hoveredEventIdx.value
  }
  return null
})

watch(
  () => props.countedCompetitions.length,
  (len) => {
    if (pinnedEventIdx.value !== null && pinnedEventIdx.value >= len) {
      pinnedEventIdx.value = null
    }
    if (hoveredEventIdx.value !== null && hoveredEventIdx.value >= len) {
      hoveredEventIdx.value = null
    }
  }
)

interface ManagerEventPoint {
  eventPts: number
  cumulative: number
  rank: number
  rankDelta: number
}

interface ManagerSeries {
  userId: string
  name: string
  isMe: boolean
  color: string
  draftOrder: number
  points: ManagerEventPoint[]
}

const managerSeries = computed<ManagerSeries[]>(() => {
  const comps = props.countedCompetitions || []
  const rows = props.standings || []
  if (rows.length === 0) return []

  let otherColorIdx = 0
  const seriesBase = rows.map((row) => {
    const isMe = Boolean(props.currentUserId && row.user_id === props.currentUserId)
    const color = isMe ? '#38bdf8' : OTHER_PALETTE[otherColorIdx++ % OTHER_PALETTE.length]!

    const ptsBySession = new Map<string, number>()
    for (const pk of row.picks || []) {
      for (const ev of pk.events || []) {
        if (!ev.session_id) continue
        const prev = ptsBySession.get(ev.session_id) || 0
        ptsBySession.set(ev.session_id, prev + Number(ev.points || 0))
      }
    }

    let running = 0
    const points: ManagerEventPoint[] = comps.map((c) => {
      const eventPts = roundPts(ptsBySession.get(c.id) || 0)
      running = roundPts(running + eventPts)
      return {
        eventPts,
        cumulative: running,
        rank: 1,
        rankDelta: 0,
      }
    })

    return {
      userId: row.user_id,
      name: row.name,
      isMe,
      color,
      draftOrder: Number(row.draft_order || 0),
      points,
    }
  })

  // Calculate true league rank after each competition (tie-break matches backend)
  for (let i = 0; i < comps.length; i++) {
    const ordered = [...seriesBase].sort((a, b) => {
      const cumDiff = (b.points[i]?.cumulative || 0) - (a.points[i]?.cumulative || 0)
      if (cumDiff !== 0) return cumDiff
      if (a.draftOrder !== b.draftOrder) return a.draftOrder - b.draftOrder
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase())
    })
    ordered.forEach((m, rankIdx) => {
      const pt = m.points[i]
      if (!pt) return
      const currRank = rankIdx + 1
      pt.rank = currRank
      if (i > 0) {
        const prevRank = m.points[i - 1]?.rank || currRank
        pt.rankDelta = prevRank - currRank
      } else {
        pt.rankDelta = 0
      }
    })
  }

  return seriesBase
})

const visibleSeries = computed<ManagerSeries[]>(() => {
  const hidden = new Set(hiddenUserIds.value)
  const filtered = managerSeries.value.filter((m) => !hidden.has(m.userId))
  return filtered.length > 0 ? filtered : managerSeries.value
})

const toggleUserVisibility = (userId: string) => {
  if (hiddenUserIds.value.includes(userId)) {
    hiddenUserIds.value = hiddenUserIds.value.filter((id) => id !== userId)
  } else {
    const next = [...hiddenUserIds.value, userId]
    if (next.length >= managerSeries.value.length) {
      // Prevent hiding every manager at once
      hiddenUserIds.value = []
    } else {
      hiddenUserIds.value = next
    }
  }
}

const showAllPlayers = () => {
  hiddenUserIds.value = []
}

// Draw order: current user & hovered user drawn last so they appear on top
const orderedDrawSeries = computed<ManagerSeries[]>(() => {
  return [...visibleSeries.value].sort((a, b) => {
    const score = (m: ManagerSeries) => {
      if (hoveredUserId.value === m.userId) return 3
      if (m.isMe) return 2
      return 1
    }
    return score(a) - score(b)
  })
})

const hasCompetitions = computed(() => props.countedCompetitions.length > 0)
const compCount = computed(() => props.countedCompetitions.length)

// SVG layout
const SVG_HEIGHT = 264
const PAD_TOP = 20
const PAD_BOTTOM = 48
const PAD_LEFT = 46
const PAD_RIGHT = 24
const PLOT_H = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM

const svgWidth = computed(() => {
  const n = compCount.value
  if (n <= 1) return 640
  if (chartMode.value === 'perEvent') {
    const barsPerGroup = Math.max(1, visibleSeries.value.length)
    const groupW = Math.max(46, barsPerGroup * 11 + 14)
    return Math.max(640, PAD_LEFT + PAD_RIGHT + n * groupW)
  }
  const minStep = n > 20 ? 34 : n > 12 ? 44 : 58
  return Math.max(640, PAD_LEFT + PAD_RIGHT + (n - 1) * minStep + 40)
})

const shouldScrollHorizontally = computed(() => {
  if (chartMode.value === 'perEvent') {
    return svgWidth.value > 660
  }
  return compCount.value > 12
})

const plotW = computed(() => svgWidth.value - PAD_LEFT - PAD_RIGHT)

const getX = (idx: number): number => {
  const n = compCount.value
  if (n <= 1) return PAD_LEFT + plotW.value / 2
  if (chartMode.value === 'perEvent') {
    const slotW = plotW.value / n
    return PAD_LEFT + slotW * idx + slotW / 2
  }
  return PAD_LEFT + (idx / (n - 1)) * plotW.value
}

const slotWidth = computed(() => {
  const n = compCount.value
  if (n <= 1) return Math.min(200, plotW.value * 0.6)
  return plotW.value / n
})

const niceUpperBound = (maxVal: number): number => {
  if (maxVal <= 0) return 50
  const rawStep = maxVal / 4
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)))
  const norm = rawStep / magnitude
  let step = magnitude
  if (norm > 5) step = 10 * magnitude
  else if (norm > 2) step = 5 * magnitude
  else if (norm > 1) step = 2 * magnitude
  return Math.ceil(maxVal / step) * step
}

const maxCumulative = computed(() => {
  let max = 0
  for (const m of visibleSeries.value) {
    for (const pt of m.points) {
      if (pt.cumulative > max) max = pt.cumulative
    }
  }
  return niceUpperBound(max)
})

const maxPerEvent = computed(() => {
  let max = 0
  for (const m of visibleSeries.value) {
    for (const pt of m.points) {
      if (pt.eventPts > max) max = pt.eventPts
    }
  }
  return niceUpperBound(max)
})

const totalManagers = computed(() => Math.max(1, managerSeries.value.length))

const getY = (val: number): number => {
  if (chartMode.value === 'rank') {
    const n = totalManagers.value
    if (n <= 1) return PAD_TOP + PLOT_H / 2
    const clamped = Math.min(Math.max(val, 1), n)
    return PAD_TOP + ((clamped - 1) / (n - 1)) * PLOT_H
  }
  const maxVal = chartMode.value === 'cumulative' ? maxCumulative.value : maxPerEvent.value
  if (maxVal <= 0) return PAD_TOP + PLOT_H
  const clamped = Math.max(0, val)
  return PAD_TOP + PLOT_H - (clamped / maxVal) * PLOT_H
}

const getManagerPointVal = (pt: ManagerEventPoint): number => {
  if (chartMode.value === 'cumulative') return pt.cumulative
  if (chartMode.value === 'perEvent') return pt.eventPts
  return pt.rank
}

const yTicks = computed<Array<{ value: number; y: number; label: string }>>(() => {
  if (chartMode.value === 'rank') {
    const n = totalManagers.value
    if (n <= 1) {
      return [{ value: 1, y: PAD_TOP + PLOT_H / 2, label: '#1' }]
    }
    const step = n <= 8 ? 1 : Math.ceil(n / 6)
    const ticks: Array<{ value: number; y: number; label: string }> = []
    for (let r = 1; r <= n; r += step) {
      ticks.push({ value: r, y: getY(r), label: `#${r}` })
    }
    if (ticks[ticks.length - 1]?.value !== n) {
      ticks.push({ value: n, y: getY(n), label: `#${n}` })
    }
    return ticks
  }

  const maxVal = chartMode.value === 'cumulative' ? maxCumulative.value : maxPerEvent.value
  const steps = 4
  const ticks: Array<{ value: number; y: number; label: string }> = []
  for (let i = 0; i <= steps; i++) {
    const v = Math.round((maxVal * i) / steps)
    ticks.push({ value: v, y: getY(v), label: String(v) })
  }
  return ticks
})

const labelStep = computed(() => {
  const n = compCount.value
  if (n <= 7) return 1
  if (n <= 14) return 2
  if (n <= 22) return 3
  return Math.ceil(n / 8)
})

const shouldShowXLabel = (idx: number): boolean => {
  const n = compCount.value
  if (n <= 7) return true
  if (idx === 0 || idx === n - 1) return true
  return idx % labelStep.value === 0
}

const getLinePath = (m: ManagerSeries): string => {
  if (m.points.length < 2) return ''
  return m.points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)},${getY(getManagerPointVal(pt)).toFixed(1)}`)
    .join(' ')
}

const barWidth = computed(() => {
  const visibleCount = Math.max(1, visibleSeries.value.length)
  const usableW = Math.max(14, slotWidth.value * 0.78)
  const gap = visibleCount > 1 ? 2 : 0
  return Math.max(4, Math.min(26, (usableW - gap * (visibleCount - 1)) / visibleCount))
})

const getBarX = (compIdx: number, mgrIdx: number): number => {
  const visibleCount = Math.max(1, visibleSeries.value.length)
  const gap = visibleCount > 1 ? 2 : 0
  const groupTotalW = visibleCount * barWidth.value + (visibleCount - 1) * gap
  const center = getX(compIdx)
  return center - groupTotalW / 2 + mgrIdx * (barWidth.value + gap)
}

const getLineOpacity = (userId: string): number => {
  if (!hoveredUserId.value) return 1
  return hoveredUserId.value === userId ? 1 : 0.2
}

const onEventHover = (idx: number) => {
  hoveredEventIdx.value = idx
}

const onEventLeave = () => {
  hoveredEventIdx.value = null
}

const onEventTap = (idx: number) => {
  pinnedEventIdx.value = pinnedEventIdx.value === idx ? null : idx
}

const activeCompetition = computed<CountedCompetition | null>(() => {
  if (activeEventIdx.value === null) return null
  return props.countedCompetitions[activeEventIdx.value] || null
})

const activeEventRows = computed(() => {
  const idx = activeEventIdx.value
  if (idx === null) return []
  return [...visibleSeries.value]
    .map((m) => {
      const pt = m.points[idx]
      return {
        userId: m.userId,
        name: m.name,
        isMe: m.isMe,
        color: m.color,
        eventPts: pt?.eventPts ?? 0,
        cumulative: pt?.cumulative ?? 0,
        rank: pt?.rank ?? 1,
        rankDelta: pt?.rankDelta ?? 0,
      }
    })
    .sort((a, b) => a.rank - b.rank || b.eventPts - a.eventPts)
})

const getHitZoneRect = (idx: number) => {
  const n = compCount.value
  if (n <= 1) return { x: PAD_LEFT, w: plotW.value }
  if (chartMode.value === 'perEvent') {
    return { x: PAD_LEFT + idx * slotWidth.value, w: slotWidth.value }
  }
  const halfStep = plotW.value / (n - 1) / 2
  const cx = getX(idx)
  const x = Math.max(PAD_LEFT - 10, cx - halfStep)
  const right = Math.min(PAD_LEFT + plotW.value + 10, cx + halfStep)
  return { x, w: Math.max(18, right - x) }
}
</script>

<template>
  <section class="dpc-card" :aria-label="t('draft.chartTitle')">
    <div class="dpc-header">
      <div class="dpc-title-block">
        <h4>{{ t('draft.chartTitle') }}</h4>
        <span class="dpc-sub">
          <template v-if="compCount === 1">{{ t('draft.chartSubtitleSingle') }}</template>
          <template v-else>{{ t('draft.chartSubtitle', { count: compCount }) }}</template>
        </span>
      </div>

      <div class="dpc-header-actions">
        <div v-if="hasCompetitions && !isCollapsed" class="dpc-mode-tabs" role="tablist">
          <button
            type="button"
            class="dpc-mode-btn"
            :class="{ active: chartMode === 'cumulative' }"
            role="tab"
            :aria-selected="chartMode === 'cumulative'"
            @click="chartMode = 'cumulative'"
          >
            {{ t('draft.chartModeCumulative') }}
          </button>
          <button
            type="button"
            class="dpc-mode-btn"
            :class="{ active: chartMode === 'perEvent' }"
            role="tab"
            :aria-selected="chartMode === 'perEvent'"
            @click="chartMode = 'perEvent'"
          >
            {{ t('draft.chartModePerEvent') }}
          </button>
          <button
            type="button"
            class="dpc-mode-btn"
            :class="{ active: chartMode === 'rank' }"
            role="tab"
            :aria-selected="chartMode === 'rank'"
            @click="chartMode = 'rank'"
          >
            {{ t('draft.chartModeRank') }}
          </button>
        </div>

        <button
          v-if="collapsibleOnMobile"
          type="button"
          class="dpc-collapse-btn"
          :aria-expanded="!isCollapsed"
          @click="isCollapsed = !isCollapsed"
        >
          {{ isCollapsed ? t('draft.chartExpand') : t('draft.chartCollapse') }}
        </button>
      </div>
    </div>

    <div v-if="!isCollapsed" class="dpc-body">
      <!-- Empty state (0 competitions) -->
      <div v-if="!hasCompetitions" class="dpc-empty">
        <div class="dpc-empty-icon" aria-hidden="true">📊</div>
        <strong>{{ t('draft.chartEmptyTitle') }}</strong>
        <p>{{ t('draft.chartEmptySub') }}</p>
      </div>

      <template v-else>
        <!-- Interactive legend chips -->
        <div class="dpc-legend">
          <button
            v-for="m in managerSeries"
            :key="m.userId"
            type="button"
            class="dpc-legend-chip"
            :class="{
              'is-hidden': hiddenUserIds.includes(m.userId),
              'is-me': m.isMe,
              'is-highlighted': hoveredUserId === m.userId,
            }"
            @click="toggleUserVisibility(m.userId)"
            @mouseenter="hoveredUserId = m.userId"
            @mouseleave="hoveredUserId = null"
          >
            <span class="dpc-legend-dot" :style="{ backgroundColor: m.color }"></span>
            <span class="dpc-legend-name">{{ m.name }}</span>
            <span v-if="m.isMe" class="dpc-legend-me">{{ t('draft.youTag') }}</span>
          </button>

          <button
            v-if="hiddenUserIds.length > 0"
            type="button"
            class="dpc-reset-btn"
            @click="showAllPlayers"
          >
            {{ t('draft.chartShowAllPlayers') }}
          </button>
        </div>

        <!-- SVG scroll area -->
        <div class="dpc-scroll-wrap" :class="{ 'is-scrollable': shouldScrollHorizontally }">
          <svg
            :viewBox="`0 0 ${svgWidth} ${SVG_HEIGHT}`"
            class="dpc-svg"
            :style="shouldScrollHorizontally ? { width: `${svgWidth}px`, minWidth: `${svgWidth}px` } : { width: '100%' }"
            role="img"
            :aria-label="t('draft.chartTitle')"
            @mouseleave="onEventLeave"
          >
            <!-- Horizontal gridlines & Y axis labels -->
            <g class="dpc-grid">
              <template v-for="tick in yTicks" :key="tick.value">
                <line
                  :x1="PAD_LEFT"
                  :y1="tick.y"
                  :x2="PAD_LEFT + plotW"
                  :y2="tick.y"
                  class="dpc-grid-line"
                  :class="{ 'is-baseline': chartMode !== 'rank' && tick.value === 0 }"
                />
                <text
                  :x="PAD_LEFT - 8"
                  :y="tick.y + 4"
                  text-anchor="end"
                  class="dpc-axis-y"
                >
                  {{ tick.label }}
                </text>
              </template>
            </g>

            <!-- Active competition vertical highlight -->
            <g v-if="activeEventIdx !== null" class="dpc-active-guide">
              <rect
                v-if="chartMode === 'perEvent'"
                :x="PAD_LEFT + activeEventIdx * slotWidth"
                :y="PAD_TOP"
                :width="slotWidth"
                :height="PLOT_H"
                fill="rgba(56, 189, 248, 0.08)"
                rx="4"
              />
              <line
                :x1="getX(activeEventIdx)"
                :y1="PAD_TOP"
                :x2="getX(activeEventIdx)"
                :y2="PAD_TOP + PLOT_H"
                stroke="rgba(56, 189, 248, 0.6)"
                stroke-width="1.5"
                stroke-dasharray="4 3"
              />
            </g>

            <!-- MODE: Cumulative / Rank (Lines + dots) -->
            <g v-if="chartMode === 'cumulative' || chartMode === 'rank'">
              <!-- Lines -->
              <path
                v-for="m in orderedDrawSeries"
                :key="`line_${m.userId}`"
                :d="getLinePath(m)"
                fill="none"
                :stroke="m.color"
                :stroke-width="hoveredUserId === m.userId ? 3.8 : m.isMe ? 3.2 : 2.1"
                stroke-linecap="round"
                stroke-linejoin="round"
                :opacity="getLineOpacity(m.userId)"
                class="dpc-line"
              />

              <!-- Points -->
              <g
                v-for="m in orderedDrawSeries"
                :key="`pts_${m.userId}`"
                :opacity="getLineOpacity(m.userId)"
              >
                <template v-for="(pt, idx) in m.points" :key="`${m.userId}_${idx}`">
                  <circle
                    :cx="getX(idx)"
                    :cy="getY(getManagerPointVal(pt))"
                    :r="
                      activeEventIdx === idx
                        ? m.isMe ? 6.5 : 5.5
                        : compCount === 1
                          ? m.isMe ? 8 : 6.5
                          : compCount > 18
                            ? m.isMe ? 3.2 : 2.3
                            : m.isMe ? 4.5 : 3.5
                    "
                    :fill="m.color"
                    :stroke="activeEventIdx === idx ? '#ffffff' : '#0f172a'"
                    :stroke-width="activeEventIdx === idx ? 2 : 1.5"
                    class="dpc-dot"
                  />
                  <!-- Single competition direct label -->
                  <text
                    v-if="compCount === 1"
                    :x="getX(idx) + (m.isMe ? 14 : -14)"
                    :y="getY(getManagerPointVal(pt)) + 4"
                    :text-anchor="m.isMe ? 'start' : 'end'"
                    class="dpc-single-label"
                    :fill="m.color"
                  >
                    {{ chartMode === 'rank' ? `#${pt.rank}` : `${formatPts(getManagerPointVal(pt))}` }}
                  </text>
                </template>
              </g>
            </g>

            <!-- MODE: Per Event (Grouped Bars) -->
            <g v-else>
              <g v-for="(comp, cIdx) in countedCompetitions" :key="`grp_${comp.id}`">
                <g v-for="(m, mIdx) in visibleSeries" :key="`bar_${comp.id}_${m.userId}`">
                  <rect
                    :x="getBarX(cIdx, mIdx)"
                    :y="m.points[cIdx]?.eventPts ? Math.min(getY(m.points[cIdx]?.eventPts || 0), PAD_TOP + PLOT_H - 2) : PAD_TOP + PLOT_H - 2"
                    :width="barWidth"
                    :height="m.points[cIdx]?.eventPts ? Math.max(2, PAD_TOP + PLOT_H - getY(m.points[cIdx]?.eventPts || 0)) : 2"
                    :fill="m.points[cIdx]?.eventPts ? m.color : 'rgba(148, 163, 184, 0.25)'"
                    :opacity="activeEventIdx !== null && activeEventIdx !== cIdx ? 0.55 : getLineOpacity(m.userId)"
                    rx="2"
                    class="dpc-bar"
                  />
                </g>
              </g>
            </g>

            <!-- X axis labels (thinned automatically for many events) -->
            <g class="dpc-x-axis">
              <template v-for="(comp, idx) in countedCompetitions" :key="`xl_${comp.id}`">
                <g
                  v-if="shouldShowXLabel(idx) || activeEventIdx === idx"
                  :transform="`translate(${getX(idx)}, ${PAD_TOP + PLOT_H + 16})`"
                >
                  <text
                    class="dpc-axis-x-date"
                    :class="{ 'is-active': activeEventIdx === idx }"
                    text-anchor="middle"
                  >
                    {{ shortDate(comp.date) }}
                  </text>
                  <text
                    y="13"
                    class="dpc-axis-x-place"
                    :class="{ 'is-active': activeEventIdx === idx }"
                    text-anchor="middle"
                  >
                    {{ shortPlace(comp.event_place, compCount > 15 ? 7 : 10) }}
                  </text>
                </g>
              </template>
            </g>

            <!-- Full-height transparent hit zones for easy hover + touch tap -->
            <g class="dpc-hit-zones">
              <rect
                v-for="(comp, idx) in countedCompetitions"
                :key="`hit_${comp.id}`"
                :x="getHitZoneRect(idx).x"
                :y="PAD_TOP"
                :width="getHitZoneRect(idx).w"
                :height="PLOT_H + PAD_BOTTOM - 8"
                fill="transparent"
                class="dpc-hit-rect"
                @mouseenter="onEventHover(idx)"
                @click.stop="onEventTap(idx)"
              />
            </g>
          </svg>
        </div>

        <!-- Interactive tooltip / detail panel (works identically on hover & tap!) -->
        <div v-if="activeCompetition" class="dpc-tooltip-panel" :class="{ 'is-pinned': pinnedEventIdx !== null }">
          <div class="dpc-tt-head">
            <div class="dpc-tt-event">
              <CountryFlag v-if="activeCompetition.country" :code="activeCompetition.country" size="xs" />
              <strong>{{ activeCompetition.event_place }}</strong>
              <span v-if="activeCompetition.hill_size" class="dpc-tt-hill">HS{{ activeCompetition.hill_size }}</span>
              <span class="dpc-tt-date">{{ activeCompetition.date }}</span>
            </div>
            <button
              v-if="pinnedEventIdx !== null"
              type="button"
              class="dpc-tt-close"
              :aria-label="t('draft.chartTooltipClose')"
              @click="pinnedEventIdx = null"
            >
              ×
            </button>
          </div>

          <div class="dpc-tt-rows">
            <div
              v-for="row in activeEventRows"
              :key="`tt_${row.userId}`"
              class="dpc-tt-row"
              :class="{ 'is-me': row.isMe }"
            >
              <span class="dpc-tt-name">
                <span class="dpc-legend-dot" :style="{ backgroundColor: row.color }"></span>
                <span class="dpc-tt-player">{{ row.name }}</span>
              </span>
              <span class="dpc-tt-metrics">
                <span class="dpc-tt-metric">
                  <small>{{ t('draft.chartTooltipPoints') }}:</small>
                  <strong>+{{ formatPts(row.eventPts) }}</strong>
                </span>
                <span class="dpc-tt-metric">
                  <small>{{ t('draft.chartTooltipTotal') }}:</small>
                  <strong>{{ formatPts(row.cumulative) }}</strong>
                </span>
                <span class="dpc-tt-rank-wrap">
                  <span class="dpc-tt-rank">#{{ row.rank }}</span>
                  <span
                    v-if="row.rankDelta > 0"
                    class="dpc-tt-delta up"
                  >▲{{ row.rankDelta }}</span>
                  <span
                    v-else-if="row.rankDelta < 0"
                    class="dpc-tt-delta down"
                  >▼{{ Math.abs(row.rankDelta) }}</span>
                  <span v-else class="dpc-tt-delta flat">—</span>
                </span>
              </span>
            </div>
          </div>
        </div>
        <p v-else class="dpc-hint">{{ t('draft.chartHintTap') }}</p>
      </template>
    </div>
  </section>
</template>

<style scoped>
.dpc-card {
  background: rgba(15, 23, 42, 0.52);
  border: 1px solid rgba(148, 163, 184, 0.24);
  border-radius: 12px;
  padding: 14px 16px;
  color: #f8fafc;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.dpc-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.dpc-title-block {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}

.dpc-title-block h4 {
  margin: 0;
  font-size: 0.96rem;
  font-weight: 800;
  color: #ffffff;
}

.dpc-sub {
  font-size: 0.76rem;
  color: #94a3b8;
  font-weight: 600;
}

.dpc-header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.dpc-mode-tabs {
  display: inline-flex;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(148, 163, 184, 0.2);
  border-radius: 9px;
  padding: 2px;
  gap: 2px;
}

.dpc-mode-btn {
  background: transparent;
  color: #cbd5e1;
  border: none;
  border-radius: 7px;
  padding: 5px 10px;
  font-size: 0.75rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.14s, color 0.14s;
}

.dpc-mode-btn:hover {
  color: #ffffff;
}

.dpc-mode-btn.active {
  background: #38bdf8;
  color: #0f172a;
}

.dpc-collapse-btn {
  display: none;
  background: rgba(255, 255, 255, 0.1);
  color: #e2e8f0;
  border: 1px solid rgba(148, 163, 184, 0.3);
  border-radius: 8px;
  padding: 5px 10px;
  font-size: 0.75rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}

.dpc-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.dpc-empty {
  text-align: center;
  padding: 24px 12px;
  border: 1px dashed rgba(148, 163, 184, 0.3);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.03);
}

.dpc-empty-icon {
  font-size: 1.5rem;
  margin-bottom: 6px;
}

.dpc-empty strong {
  display: block;
  font-size: 0.9rem;
  color: #e2e8f0;
  margin-bottom: 4px;
}

.dpc-empty p {
  margin: 0;
  font-size: 0.78rem;
  color: #94a3b8;
}

/* Legend */
.dpc-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.dpc-legend-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(148, 163, 184, 0.24);
  color: #e2e8f0;
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 0.75rem;
  font-weight: 700;
  cursor: pointer;
  transition: opacity 0.14s, border-color 0.14s, background 0.14s;
}

.dpc-legend-chip:hover,
.dpc-legend-chip.is-highlighted {
  border-color: #ffffff;
  background: rgba(255, 255, 255, 0.15);
}

.dpc-legend-chip.is-me {
  border-color: rgba(56, 189, 248, 0.65);
  background: rgba(56, 189, 248, 0.14);
}

.dpc-legend-chip.is-hidden {
  opacity: 0.4;
  text-decoration: line-through;
}

.dpc-legend-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  flex-shrink: 0;
}

.dpc-legend-name {
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dpc-legend-me {
  background: #38bdf8;
  color: #0f172a;
  font-size: 0.64rem;
  font-weight: 900;
  padding: 0 5px;
  border-radius: 4px;
}

.dpc-reset-btn {
  background: transparent;
  border: 1px dashed rgba(148, 163, 184, 0.45);
  color: #cbd5e1;
  border-radius: 999px;
  padding: 4px 9px;
  font-size: 0.72rem;
  font-weight: 700;
  cursor: pointer;
}

/* SVG area */
.dpc-scroll-wrap {
  width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: thin;
  background: rgba(2, 6, 23, 0.35);
  border: 1px solid rgba(148, 163, 184, 0.14);
  border-radius: 10px;
  padding: 6px 4px 2px;
  box-sizing: border-box;
}

.dpc-svg {
  display: block;
  height: auto;
  max-height: 300px;
  user-select: none;
}

.dpc-grid-line {
  stroke: rgba(148, 163, 184, 0.18);
  stroke-width: 1;
  stroke-dasharray: 4 3;
}

.dpc-grid-line.is-baseline {
  stroke: rgba(148, 163, 184, 0.42);
  stroke-dasharray: none;
}

.dpc-axis-y {
  font-size: 11px;
  fill: #94a3b8;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.dpc-axis-x-date {
  font-size: 10px;
  fill: #cbd5e1;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.dpc-axis-x-place {
  font-size: 9.5px;
  fill: #94a3b8;
  font-weight: 500;
}

.dpc-axis-x-date.is-active,
.dpc-axis-x-place.is-active {
  fill: #38bdf8;
  font-weight: 800;
}

.dpc-line {
  transition: opacity 0.15s ease, stroke-width 0.15s ease;
}

.dpc-dot {
  transition: r 0.12s ease, opacity 0.15s ease;
}

.dpc-bar {
  transition: opacity 0.15s ease;
}

.dpc-single-label {
  font-size: 11px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.dpc-hit-rect {
  cursor: pointer;
}

/* Tooltip panel */
.dpc-tooltip-panel {
  background: rgba(15, 23, 42, 0.92);
  border: 1px solid rgba(56, 189, 248, 0.45);
  border-radius: 10px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dpc-tooltip-panel.is-pinned {
  box-shadow: 0 0 0 1px rgba(56, 189, 248, 0.35);
}

.dpc-tt-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.2);
  padding-bottom: 6px;
}

.dpc-tt-event {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 0.84rem;
  color: #ffffff;
}

.dpc-tt-hill {
  background: rgba(56, 189, 248, 0.18);
  color: #7dd3fc;
  font-size: 0.7rem;
  font-weight: 800;
  padding: 1px 6px;
  border-radius: 5px;
}

.dpc-tt-date {
  color: #94a3b8;
  font-size: 0.76rem;
  font-variant-numeric: tabular-nums;
}

.dpc-tt-close {
  background: rgba(255, 255, 255, 0.1);
  border: none;
  color: #e2e8f0;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  font-size: 1rem;
  line-height: 1;
  cursor: pointer;
  flex-shrink: 0;
}

.dpc-tt-rows {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 6px;
}

.dpc-tt-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 7px;
  padding: 5px 8px;
  font-size: 0.76rem;
  font-variant-numeric: tabular-nums;
}

.dpc-tt-row.is-me {
  background: rgba(56, 189, 248, 0.14);
  border: 1px solid rgba(56, 189, 248, 0.35);
}

.dpc-tt-name {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.dpc-tt-player {
  font-weight: 700;
  color: #f8fafc;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dpc-tt-metrics {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.dpc-tt-metric small {
  color: #94a3b8;
  font-size: 0.68rem;
  margin-right: 2px;
}

.dpc-tt-metric strong {
  color: #e2e8f0;
}

.dpc-tt-rank-wrap {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.dpc-tt-rank {
  background: rgba(255, 255, 255, 0.12);
  color: #ffffff;
  font-weight: 800;
  font-size: 0.7rem;
  padding: 1px 5px;
  border-radius: 4px;
}

.dpc-tt-delta {
  font-size: 0.68rem;
  font-weight: 800;
}

.dpc-tt-delta.up {
  color: #4ade80;
}

.dpc-tt-delta.down {
  color: #f87171;
}

.dpc-tt-delta.flat {
  color: #64748b;
}

.dpc-hint {
  margin: 0;
  font-size: 0.74rem;
  color: #94a3b8;
  text-align: center;
}

@media (max-width: 768px) {
  .dpc-collapse-btn {
    display: inline-flex;
    align-items: center;
  }
}

@media (max-width: 640px) {
  .dpc-card {
    padding: 12px 10px;
  }

  .dpc-header {
    align-items: flex-start;
  }

  .dpc-header-actions {
    width: 100%;
    justify-content: space-between;
  }

  .dpc-mode-tabs {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .dpc-mode-btn {
    padding: 6px 4px;
    font-size: 0.68rem;
    white-space: normal;
    line-height: 1.15;
    text-align: center;
  }

  .dpc-tt-rows {
    grid-template-columns: 1fr;
  }

  .dpc-legend-chip {
    padding: 4px 8px;
    font-size: 0.71rem;
  }
}
</style>
