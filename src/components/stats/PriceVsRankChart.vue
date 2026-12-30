<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useI18n } from '@/i18n'

export interface ChartAthleteItem {
  name: string
  price: number | null
  priceDelta?: number | null
  price_delta?: number | null
  hasData: boolean
  jumpCount: number
  avgPoints: number
  pointsPerPrice: number | null
  avgRank: number | null
  trendIcon: string
  trendClass: string
  trendText: string
}

const props = defineProps<{
  athletes: ChartAthleteItem[]
}>()

const { t } = useI18n()

// SVG canvas dimensions and safe margins
const W = 760
const H = 440
const PAD = { top: 40, right: 28, bottom: 54, left: 58 }
const PLOT_W = W - PAD.left - PAD.right
const PLOT_H = H - PAD.top - PAD.bottom

const hoveredName = ref<string | null>(null)
const pinnedNames = ref<string[]>([])
const selectedName = ref<string | null>(null)

// Mobile <= 640px state: default to readable TOP value list
const isSmallMobile = ref(typeof window !== 'undefined' ? window.innerWidth <= 640 : false)
const mobileShowPlot = ref(false)
const mobileListExpanded = ref(false)

const onResize = () => {
  isSmallMobile.value = window.innerWidth <= 640
}

onMounted(() => {
  window.addEventListener('resize', onResize)
})

onUnmounted(() => {
  window.removeEventListener('resize', onResize)
})

const validItems = computed(() =>
  props.athletes.filter(
    (a) => a.hasData && a.price != null && a.price > 0 && a.avgRank != null && !isNaN(a.avgRank),
  ),
)

const getPriceDelta = (a: ChartAthleteItem): number | null => {
  const d = a.priceDelta ?? a.price_delta ?? null
  return d != null && d !== 0 ? d : null
}

const formatPriceDelta = (delta: number): string => {
  const abs = Math.abs(delta)
  const formatted = Math.abs(abs * 10 - Math.round(abs * 10)) < 1e-6 ? abs.toFixed(1) : abs.toFixed(2)
  return delta > 0 ? `↑ +${formatted}` : `↓ -${formatted}`
}

const formatPriceShort = (val: number): string => {
  return Math.abs(val * 10 - Math.round(val * 10)) < 0.01 ? val.toFixed(1) : val.toFixed(2)
}

const computeMedian = (nums: number[]): number => {
  if (!nums.length) return 0
  const sorted = [...nums].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const midVal = sorted[mid] ?? 0
  if (sorted.length % 2 !== 0) return midVal
  const prevVal = sorted[mid - 1] ?? midVal
  return (prevVal + midVal) / 2
}

// Dynamic X/Y bounds and consistent quadrant split lines computed from one source of truth
const chartScale = computed(() => {
  const items = validItems.value
  if (items.length === 0) {
    return {
      xMin: 0,
      xMax: 4,
      yMin: 1,
      yMax: 40,
      splitPrice: 2.0,
      splitRank: 20,
      xTicks: [0, 1, 2, 3, 4],
      yTicks: [1, 10, 20, 30, 40],
    }
  }

  const prices = items.map((a) => Number(a.price))
  const ranks = items.map((a) => Number(a.avgRank))

  const minP = Math.min(...prices)
  const maxP = Math.max(...prices)
  const spanP = maxP - minP

  let xMin: number
  let xMax: number
  if (spanP < 0.05) {
    xMin = Math.max(0, Math.floor((minP - 0.3) * 10) / 10)
    xMax = Math.ceil((maxP + 0.3) * 10) / 10
  } else {
    const padP = Math.max(0.08, spanP * 0.1)
    xMin = Math.max(0, Math.floor((minP - padP) * 10) / 10)
    xMax = Math.ceil((maxP + padP) * 10) / 10
  }
  if (xMax - xMin < 0.2) xMax = xMin + 0.2

  const minR = Math.min(...ranks)
  const maxR = Math.max(...ranks)
  const spanR = maxR - minR

  const padR = Math.max(1.2, spanR * 0.1)
  const yMin = minR <= 2.2 ? 1 : Math.max(1, Math.floor(minR - padR))
  let yMax = Math.ceil(maxR + padR)
  if (yMax - yMin < 4) yMax = yMin + 4

  // Single-source-of-truth quadrant dividers
  const medP = computeMedian(prices)
  let splitPrice = Number(medP.toFixed(2))
  if (splitPrice <= xMin + (xMax - xMin) * 0.08 || splitPrice >= xMax - (xMax - xMin) * 0.08) {
    splitPrice = Number(((xMin + xMax) / 2).toFixed(2))
  }

  const medR = computeMedian(ranks)
  let splitRank = yMin <= 14 && yMax >= 26 ? 20 : Math.round(medR)
  if (splitRank <= yMin + (yMax - yMin) * 0.08 || splitRank >= yMax - (yMax - yMin) * 0.08) {
    splitRank = Math.round((yMin + yMax) / 2)
  }

  // Generate 5 clean X ticks
  const xTicks: number[] = []
  const xSteps = 4
  for (let i = 0; i <= xSteps; i++) {
    xTicks.push(Number((xMin + ((xMax - xMin) * i) / xSteps).toFixed(2)))
  }

  // Generate clean integer Y ticks
  const yTicksSet = new Set<number>()
  const ySteps = 4
  for (let i = 0; i <= ySteps; i++) {
    yTicksSet.add(Math.round(yMin + ((yMax - yMin) * i) / ySteps))
  }
  const yTicks = Array.from(yTicksSet).sort((a, b) => a - b)

  return { xMin, xMax, yMin, yMax, splitPrice, splitRank, xTicks, yTicks }
})

const scaleX = (price: number): number => {
  const { xMin, xMax } = chartScale.value
  return PAD.left + ((price - xMin) / (xMax - xMin)) * PLOT_W
}

const scaleY = (rank: number): number => {
  const { yMin, yMax } = chartScale.value
  return PAD.top + ((rank - yMin) / (yMax - yMin)) * PLOT_H
}

const splitCoords = computed(() => ({
  x: scaleX(chartScale.value.splitPrice),
  y: scaleY(chartScale.value.splitRank),
  priceStr: formatPriceShort(chartScale.value.splitPrice),
  rankStr: String(chartScale.value.splitRank),
}))

// Ranked list for mobile TOP value view and TOP-6 auto-labels
const rankedByValue = computed(() => {
  return [...validItems.value].sort((a, b) => {
    const va = a.pointsPerPrice ?? -1
    const vb = b.pointsPerPrice ?? -1
    if (vb !== va) return vb - va
    return (a.avgRank ?? 999) - (b.avgRank ?? 999)
  })
})

const maxEfficiency = computed(() => {
  const vals = rankedByValue.value.map((a) => a.pointsPerPrice ?? 0)
  return Math.max(1, ...vals)
})

const mobileDisplayedList = computed(() => {
  if (mobileListExpanded.value || rankedByValue.value.length <= 8) {
    return rankedByValue.value
  }
  return rankedByValue.value.slice(0, 8)
})

const autoLabelNames = computed(() => {
  // Show permanent labels only for TOP 6 value/rank athletes
  return new Set(rankedByValue.value.slice(0, 6).map((a) => a.name))
})

const getShortDisplayName = (fullName: string): string => {
  const parts = fullName.trim().split(/\s+/)
  if (parts.length <= 1) return fullName
  // Format "SURNAME Firstname" or "Firstname SURNAME" compactly if long
  if (fullName.length <= 15) return fullName
  const first = parts[0] || ''
  const rest = parts.slice(1).map((p) => (p.length > 0 ? `${p[0]}.` : '')).join(' ')
  return `${first} ${rest}`.trim()
}

interface Box {
  x1: number
  y1: number
  x2: number
  y2: number
}

const boxesOverlapArea = (a: Box, b: Box): number => {
  const ox = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1))
  const oy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1))
  return ox * oy
}

const plottedPoints = computed(() => {
  const items = validItems.value
  const sc = splitCoords.value
  const pinnedSet = new Set(pinnedNames.value)
  const topSet = autoLabelNames.value

  const raw = items.map((ath) => {
    const x = scaleX(Number(ath.price))
    const y = scaleY(Number(ath.avgRank))
    const isTopValue = topSet.has(ath.name)
    const isPinned = pinnedSet.has(ath.name)
    const isHighRank = Number(ath.avgRank) <= chartScale.value.splitRank
    const isLowPrice = Number(ath.price) <= chartScale.value.splitPrice
    const dotTone =
      isHighRank && isLowPrice
        ? 'dot-steal'
        : isHighRank
          ? 'dot-premium'
          : isLowPrice
            ? 'dot-budget'
            : 'dot-overpriced'

    return {
      ath,
      x,
      y,
      isTopValue,
      isPinned,
      dotTone,
      shortName: getShortDisplayName(ath.name),
    }
  })

  // Obstacles: quadrant corner badges + all dot circles so labels never cover dots
  const obstacles: Box[] = [
    // Quadrant top-left, top-right, bottom-left, bottom-right reserved zones
    { x1: PAD.left, y1: PAD.top, x2: PAD.left + 185, y2: PAD.top + 26 },
    { x1: W - PAD.right - 185, y1: PAD.top, x2: W - PAD.right, y2: PAD.top + 26 },
    { x1: PAD.left, y1: H - PAD.bottom - 26, x2: PAD.left + 185, y2: H - PAD.bottom },
    { x1: W - PAD.right - 185, y1: H - PAD.bottom - 26, x2: W - PAD.right, y2: H - PAD.bottom },
  ]

  for (const pt of raw) {
    obstacles.push({ x1: pt.x - 9, y1: pt.y - 9, x2: pt.x + 9, y2: pt.y + 9 })
  }

  // Prioritize pinned first, then TOP 6 value
  const labelCandidates = raw
    .filter((pt) => pt.isPinned || pt.isTopValue)
    .sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1
      return (b.ath.pointsPerPrice ?? 0) - (a.ath.pointsPerPrice ?? 0)
    })

  const placedLabels = new Map<string, { x: number; y: number; w: number; h: number }>()

  const offsets: [number, number][] = [
    [0, -20],
    [0, 20],
    [14, -14],
    [-14, -14],
    [14, 14],
    [-14, 14],
    [0, -34],
    [0, 34],
    [28, 0],
    [-28, 0],
  ]

  for (const pt of labelCandidates) {
    const labelW = Math.min(148, Math.max(58, pt.shortName.length * 6.3 + 14))
    const labelH = 19

    let best: { cx: number; cy: number; box: Box; overlap: number } | null = null

    for (const [dx, dy] of offsets) {
      let cx = pt.x + dx
      let cy = pt.y + dy
      // Clamp strictly within plot area
      cx = Math.max(PAD.left + labelW / 2 + 4, Math.min(W - PAD.right - labelW / 2 - 4, cx))
      cy = Math.max(PAD.top + labelH / 2 + 3, Math.min(H - PAD.bottom - labelH / 2 - 3, cy))

      const box: Box = {
        x1: cx - labelW / 2,
        y1: cy - labelH / 2,
        x2: cx + labelW / 2,
        y2: cy + labelH / 2,
      }

      // Skip if box overlaps own dot heavily
      const ownDot: Box = { x1: pt.x - 7, y1: pt.y - 7, x2: pt.x + 7, y2: pt.y + 7 }
      if (boxesOverlapArea(box, ownDot) > 0) continue

      let overlap = 0
      for (const obs of obstacles) {
        overlap += boxesOverlapArea(box, obs)
      }

      if (!best || overlap < best.overlap) {
        best = { cx, cy, box, overlap }
        if (overlap === 0) break
      }
    }

    // Never draw an overlapping auto-label; pinned labels always render at best position
    if (best && (best.overlap === 0 || pt.isPinned)) {
      obstacles.push(best.box)
      placedLabels.set(pt.ath.name, {
        x: best.cx,
        y: best.cy,
        w: labelW,
        h: labelH,
      })
    }
  }

  return raw.map((pt) => ({
    ...pt,
    labelBox: placedLabels.get(pt.ath.name) ?? null,
    isSplitVisible: sc.x > PAD.left && sc.x < W - PAD.right && sc.y > PAD.top && sc.y < H - PAD.bottom,
  }))
})

const activePoint = computed(() => {
  const target = hoveredName.value || selectedName.value
  if (!target) return null
  return plottedPoints.value.find((p) => p.ath.name === target) ?? null
})

const tooltipStyle = computed(() => {
  const pt = activePoint.value
  if (!pt) return {}
  const pctX = (pt.x / W) * 100
  const pctY = (pt.y / H) * 100
  const alignRight = pctX > 62
  const placeBelow = pctY < 32
  return {
    left: `${pctX}%`,
    top: `${pctY}%`,
    transform: `translate(${alignRight ? 'calc(-100% - 14px)' : '14px'}, ${placeBelow ? '12px' : 'calc(-100% - 12px)'})`,
  }
})

const togglePointPin = (name: string) => {
  selectedName.value = selectedName.value === name ? null : name
  const idx = pinnedNames.value.indexOf(name)
  if (idx >= 0) {
    pinnedNames.value.splice(idx, 1)
  } else {
    pinnedNames.value.push(name)
  }
}

const clearSelection = () => {
  selectedName.value = null
}

const showQuadrantLabels = computed(() => {
  const sc = splitCoords.value
  const leftW = sc.x - PAD.left
  const rightW = W - PAD.right - sc.x
  const topH = sc.y - PAD.top
  const bottomH = H - PAD.bottom - sc.y
  return {
    tl: leftW >= 190 && topH >= 48,
    tr: rightW >= 190 && topH >= 48,
    bl: leftW >= 190 && bottomH >= 48,
    br: rightW >= 190 && bottomH >= 48,
  }
})
</script>

<template>
  <div class="price-rank-chart-root">
    <!-- HEADER BAR WITH MODE TOGGLE ON MOBILE -->
    <div class="prc-toolbar">
      <div class="prc-meta-hint">
        <span class="prc-split-pill">
          {{ t('analytics.chartSplitHint', { price: splitCoords.priceStr, rank: splitCoords.rankStr }) }}
        </span>
        <span v-if="!isSmallMobile || mobileShowPlot" class="prc-tip-text">
          {{ t('analytics.chartPinHint') }}
        </span>
      </div>

      <button
        v-if="isSmallMobile"
        type="button"
        class="prc-mobile-toggle"
        @click="mobileShowPlot = !mobileShowPlot"
      >
        {{ mobileShowPlot ? t('analytics.chartShowList') : t('analytics.chartShowPlot') }}
      </button>
    </div>

    <!-- MOBILE <= 640px DEFAULT: READABLE TOP VALUE LIST -->
    <div v-if="isSmallMobile && !mobileShowPlot" class="prc-mobile-list-wrap">
      <div class="prc-mobile-list-head">
        <strong>{{ t('analytics.chartTopValueList') }}</strong>
        <span class="prc-count-pill">{{ rankedByValue.length }}</span>
      </div>

      <div class="prc-value-list">
        <div
          v-for="(ath, idx) in mobileDisplayedList"
          :key="ath.name"
          class="prc-value-row"
        >
          <div class="prc-vr-top">
            <div class="prc-vr-name-wrap">
              <span class="prc-vr-idx">#{{ idx + 1 }}</span>
              <strong class="prc-vr-name">{{ ath.name }}</strong>
            </div>
            <div class="prc-vr-price-wrap">
              <span class="prc-vr-price">{{ Number(ath.price).toFixed(1) }}</span>
              <span
                v-if="getPriceDelta(ath) !== null"
                class="prc-delta-badge"
                :class="(getPriceDelta(ath) ?? 0) > 0 ? 'delta-up' : 'delta-down'"
              >
                {{ formatPriceDelta(getPriceDelta(ath)!) }}
              </span>
            </div>
          </div>

          <div class="prc-vr-bar-row">
            <div class="prc-vr-bar-track">
              <div
                class="prc-vr-bar-fill"
                :style="{ width: Math.min(100, ((ath.pointsPerPrice ?? 0) / maxEfficiency) * 100) + '%' }"
              ></div>
            </div>
            <strong class="prc-vr-eff">
              {{ ath.pointsPerPrice !== null ? ath.pointsPerPrice.toFixed(2) : '-' }}
              <small>{{ t('analytics.effUnitShort') }}</small>
            </strong>
          </div>

          <div class="prc-vr-meta">
            <span>{{ t('analytics.avgPosShort') }}: <strong>{{ ath.avgRank?.toFixed(1) }}.</strong></span>
            <span>{{ t('analytics.jumpsPrefix') }}: <strong>{{ ath.jumpCount }}</strong></span>
            <span :class="['prc-trend-chip', ath.trendClass]">{{ ath.trendIcon }} {{ ath.trendText }}</span>
          </div>
        </div>
      </div>

      <button
        v-if="rankedByValue.length > 8"
        type="button"
        class="prc-expand-list-btn"
        @click="mobileListExpanded = !mobileListExpanded"
      >
        {{
          mobileListExpanded
            ? t('common.collapse')
            : t('analytics.chartShowAllList', { count: rankedByValue.length })
        }}
      </button>
    </div>

    <!-- DESKTOP OR MOBILE CHART MODE: RESPONSIVE SVG SCATTER PLOT -->
    <div v-else class="scatter-wrapper" @click.self="clearSelection">
      <div class="scatter-svg-stage">
        <svg
          :viewBox="`0 0 ${W} ${H}`"
          class="scatter-svg"
          role="img"
          :aria-label="t('analytics.scatterTitle')"
          @click.self="clearSelection"
        >
          <!-- Highlighted Best-Value Quadrant (Top-Left: lower price, better rank) -->
          <rect
            :x="PAD.left"
            :y="PAD.top"
            :width="Math.max(0, splitCoords.x - PAD.left)"
            :height="Math.max(0, splitCoords.y - PAD.top)"
            class="prc-best-quad-bg"
          />

          <!-- Plot Border -->
          <rect
            :x="PAD.left"
            :y="PAD.top"
            :width="PLOT_W"
            :height="PLOT_H"
            fill="none"
            class="prc-plot-border"
            stroke-width="1"
          />

          <!-- Dynamic Gridlines & X Ticks -->
          <g v-for="(xt, idx) in chartScale.xTicks" :key="'xt_' + idx">
            <line
              :x1="scaleX(xt)"
              :y1="PAD.top"
              :x2="scaleX(xt)"
              :y2="H - PAD.bottom"
              class="prc-gridline"
              stroke-width="1"
            />
            <text
              :x="scaleX(xt)"
              :y="H - PAD.bottom + 16"
              text-anchor="middle"
              class="prc-axis-tick"
            >
              {{ formatPriceShort(xt) }}
            </text>
          </g>

          <!-- Dynamic Gridlines & Y Ticks -->
          <g v-for="(yt, idx) in chartScale.yTicks" :key="'yt_' + idx">
            <line
              :x1="PAD.left"
              :y1="scaleY(yt)"
              :x2="W - PAD.right"
              :y2="scaleY(yt)"
              class="prc-gridline"
              stroke-width="1"
            />
            <text
              :x="PAD.left - 8"
              :y="scaleY(yt) + 4"
              text-anchor="end"
              class="prc-axis-tick"
            >
              {{ yt }}.
            </text>
          </g>

          <!-- Quadrant Split Lines (Single Source of Truth) -->
          <line
            :x1="splitCoords.x"
            :y1="PAD.top"
            :x2="splitCoords.x"
            :y2="H - PAD.bottom"
            class="prc-split-line"
            stroke-width="1.5"
            stroke-dasharray="5 4"
          />
          <line
            :x1="PAD.left"
            :y1="splitCoords.y"
            :x2="W - PAD.right"
            :y2="splitCoords.y"
            class="prc-split-line"
            stroke-width="1.5"
            stroke-dasharray="5 4"
          />

          <!-- Quadrant Labels (computed from the exact same splitCoords) -->
          <g v-if="showQuadrantLabels.tl" class="prc-quad-group">
            <rect :x="PAD.left + 6" :y="PAD.top + 6" width="176" height="20" rx="4" class="prc-quad-bg prc-quad-bg-good" />
            <text :x="PAD.left + 12" :y="PAD.top + 19" class="prc-quad-text quad-good">
              {{ t('analytics.quadTopLeft', { price: splitCoords.priceStr, rank: splitCoords.rankStr }) }}
            </text>
          </g>
          <g v-if="showQuadrantLabels.tr" class="prc-quad-group">
            <rect :x="W - PAD.right - 182" :y="PAD.top + 6" width="176" height="20" rx="4" class="prc-quad-bg prc-quad-bg-neutral" />
            <text :x="W - PAD.right - 12" :y="PAD.top + 19" text-anchor="end" class="prc-quad-text">
              {{ t('analytics.quadTopRight', { price: splitCoords.priceStr, rank: splitCoords.rankStr }) }}
            </text>
          </g>
          <g v-if="showQuadrantLabels.bl" class="prc-quad-group">
            <rect :x="PAD.left + 6" :y="H - PAD.bottom - 26" width="176" height="20" rx="4" class="prc-quad-bg prc-quad-bg-neutral" />
            <text :x="PAD.left + 12" :y="H - PAD.bottom - 13" class="prc-quad-text">
              {{ t('analytics.quadBottomLeft', { price: splitCoords.priceStr, rank: splitCoords.rankStr }) }}
            </text>
          </g>
          <g v-if="showQuadrantLabels.br" class="prc-quad-group">
            <rect :x="W - PAD.right - 182" :y="H - PAD.bottom - 26" width="176" height="20" rx="4" class="prc-quad-bg prc-quad-bg-warn" />
            <text :x="W - PAD.right - 12" :y="H - PAD.bottom - 13" text-anchor="end" class="prc-quad-text quad-warn">
              {{ t('analytics.quadBottomRight', { price: splitCoords.priceStr, rank: splitCoords.rankStr }) }}
            </text>
          </g>

          <!-- Axis Titles inside safe margins -->
          <text
            :x="PAD.left + PLOT_W / 2"
            :y="H - 12"
            text-anchor="middle"
            class="prc-axis-title"
          >
            {{ t('analytics.chartAxisPrice') }}
          </text>
          <text
            :x="16"
            :y="PAD.top + PLOT_H / 2"
            text-anchor="middle"
            :transform="`rotate(-90 16 ${PAD.top + PLOT_H / 2})`"
            class="prc-axis-title"
          >
            {{ t('analytics.chartAxisRank') }}
          </text>

          <!-- Data Points & Non-overlapping TOP 5-8 / Pinned Labels -->
          <g
            v-for="pt in plottedPoints"
            :key="pt.ath.name"
            class="scatter-dot-group"
            @mouseenter="hoveredName = pt.ath.name"
            @mouseleave="hoveredName = null"
            @click.stop="togglePointPin(pt.ath.name)"
          >
            <!-- Invisible hit area for easier touch/click -->
            <circle :cx="pt.x" :cy="pt.y" r="13" fill="transparent" />

            <!-- Visible dot -->
            <circle
              :cx="pt.x"
              :cy="pt.y"
              :r="activePoint?.ath.name === pt.ath.name ? 8 : pt.isPinned ? 7 : pt.isTopValue ? 6.5 : 5"
              :class="[
                'scatter-dot',
                pt.dotTone,
                {
                  'is-pinned': pt.isPinned,
                  'is-active': activePoint?.ath.name === pt.ath.name,
                },
              ]"
            />

            <!-- Label pill only for TOP 6 or pinned athletes (never overlaps) -->
            <g
              v-if="pt.labelBox && activePoint?.ath.name !== pt.ath.name"
              style="pointer-events: none"
            >
              <line
                :x1="pt.x"
                :y1="pt.y"
                :x2="pt.labelBox.x"
                :y2="pt.labelBox.y"
                class="prc-label-leader"
                stroke-width="1"
              />
              <rect
                :x="pt.labelBox.x - pt.labelBox.w / 2"
                :y="pt.labelBox.y - pt.labelBox.h / 2"
                :width="pt.labelBox.w"
                :height="pt.labelBox.h"
                rx="4"
                :class="['prc-label-bg', { 'is-pinned-bg': pt.isPinned }]"
              />
              <text
                :x="pt.labelBox.x"
                :y="pt.labelBox.y + 3.5"
                text-anchor="middle"
                :class="['prc-label-text', { 'is-pinned-txt': pt.isPinned }]"
              >
                {{ pt.shortName }}
              </text>
            </g>
          </g>
        </svg>

        <!-- RICH TOOLTIP (DESKTOP HOVER & MOBILE/TABLET TAP) -->
        <div
          v-if="activePoint && !isSmallMobile"
          class="prc-tooltip"
          :style="tooltipStyle"
          @click.stop
        >
          <div class="prc-tt-head">
            <strong>{{ activePoint.ath.name }}</strong>
            <span v-if="activePoint.isPinned" class="prc-tt-pin-badge">📌 {{ t('analytics.chartPinned') }}</span>
          </div>
          <div class="prc-tt-grid">
            <div class="prc-tt-row">
              <span>{{ t('common.price') }}:</span>
              <strong>
                {{ Number(activePoint.ath.price).toFixed(1) }}
                <span
                  v-if="getPriceDelta(activePoint.ath) !== null"
                  class="prc-delta-badge"
                  :class="(getPriceDelta(activePoint.ath) ?? 0) > 0 ? 'delta-up' : 'delta-down'"
                >
                  {{ formatPriceDelta(getPriceDelta(activePoint.ath)!) }}
                </span>
              </strong>
            </div>
            <div class="prc-tt-row">
              <span>{{ t('analytics.colAvgRank') }}:</span>
              <strong>{{ activePoint.ath.avgRank?.toFixed(1) }}.</strong>
            </div>
            <div class="prc-tt-row">
              <span>{{ t('analytics.colVal') }}:</span>
              <strong>
                {{
                  activePoint.ath.pointsPerPrice !== null
                    ? `${activePoint.ath.pointsPerPrice.toFixed(2)} ${t('analytics.effUnit')}`
                    : '-'
                }}
              </strong>
            </div>
            <div class="prc-tt-row">
              <span>{{ t('analytics.colJumps') }}:</span>
              <strong>{{ activePoint.ath.jumpCount }}</strong>
            </div>
            <div class="prc-tt-row">
              <span>{{ t('analytics.colTrend') }}:</span>
              <strong :class="['prc-trend-inline', activePoint.ath.trendClass]">
                {{ activePoint.ath.trendIcon }} {{ activePoint.ath.trendText }}
              </strong>
            </div>
          </div>
        </div>
      </div>

      <!-- MOBILE/TABLET TAP DETAIL BANNER (when SVG is shown on small screens) -->
      <div v-if="activePoint && isSmallMobile" class="scatter-selected-banner">
        <div class="ssb-top">
          <strong>{{ activePoint.ath.name }}</strong>
          <button
            type="button"
            class="ssb-close-btn"
            @click="clearSelection"
          >
            ✕
          </button>
        </div>
        <div class="ssb-metrics">
          <span>
            {{ t('common.price') }}: <strong>{{ Number(activePoint.ath.price).toFixed(1) }}</strong>
            <span
              v-if="getPriceDelta(activePoint.ath) !== null"
              class="prc-delta-badge"
              :class="(getPriceDelta(activePoint.ath) ?? 0) > 0 ? 'delta-up' : 'delta-down'"
            >
              {{ formatPriceDelta(getPriceDelta(activePoint.ath)!) }}
            </span>
          </span>
          <span>{{ t('analytics.avgPosShort') }}: <strong>{{ activePoint.ath.avgRank?.toFixed(1) }}.</strong></span>
          <span>
            {{ t('analytics.colVal') }}:
            <strong>{{ activePoint.ath.pointsPerPrice?.toFixed(2) ?? '-' }}</strong>
          </span>
          <span>{{ t('analytics.colJumps') }}: <strong>{{ activePoint.ath.jumpCount }}</strong></span>
          <span>{{ activePoint.ath.trendIcon }} {{ activePoint.ath.trendText }}</span>
        </div>
      </div>

      <div class="prc-legend">
        <span class="prc-legend-item"><i class="prc-legend-dot dot-steal"></i>{{ t('analytics.legendSteal') }}</span>
        <span class="prc-legend-item"><i class="prc-legend-dot dot-premium"></i>{{ t('analytics.legendPremium') }}</span>
        <span class="prc-legend-item"><i class="prc-legend-dot dot-budget"></i>{{ t('analytics.legendBudget') }}</span>
        <span class="prc-legend-item"><i class="prc-legend-dot dot-overpriced"></i>{{ t('analytics.legendOverpriced') }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.price-rank-chart-root {
  width: 100%;
}

.prc-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}

.prc-meta-hint {
  display: flex;
  align-items: center;
  gap: 8px 10px;
  flex-wrap: wrap;
  min-width: 0;
}

.prc-split-pill {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  font-size: 0.74rem;
  font-weight: 700;
  padding: 3px 9px;
  border-radius: 9999px;
  max-width: 100%;
  white-space: normal;
  line-height: 1.3;
}

.prc-tip-text {
  font-size: 0.74rem;
  color: var(--color-text-muted);
}

.prc-mobile-toggle {
  border: 1px solid var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-size: 0.76rem;
  font-weight: 700;
  padding: 6px 12px;
  min-height: 32px;
  border-radius: 8px;
  cursor: pointer;
}

.scatter-wrapper {
  position: relative;
  width: 100%;
  max-width: 880px;
  margin: 0 auto;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: 10px;
  padding: 12px;
}

.scatter-svg-stage {
  position: relative;
  width: 100%;
}

.scatter-svg {
  width: 100%;
  height: auto;
  display: block;
}

.prc-best-quad-bg {
  fill: var(--color-success-soft);
  opacity: 0.45;
}

:global(:root[data-theme='dark']) .prc-best-quad-bg {
  opacity: 0.28;
}

.prc-plot-border {
  stroke: var(--color-border-strong);
}

.prc-gridline {
  stroke: var(--color-border-subtle);
}

.prc-split-line {
  stroke: var(--color-text-muted);
  opacity: 0.7;
}

.prc-quad-bg {
  stroke-width: 1;
  opacity: 0.92;
}

.prc-quad-bg-good {
  fill: var(--color-success-soft);
  stroke: var(--color-success-border);
}

.prc-quad-bg-neutral {
  fill: var(--color-surface);
  stroke: var(--color-border);
}

.prc-quad-bg-warn {
  fill: var(--color-danger-soft);
  stroke: var(--color-danger-border);
}

.prc-axis-tick {
  font-size: 11px;
  font-weight: 600;
  fill: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
}

.prc-axis-title {
  font-size: 12px;
  font-weight: 700;
  fill: var(--color-text-secondary);
}

.prc-quad-text {
  font-size: 10px;
  font-weight: 700;
  fill: var(--color-text-secondary);
}

.prc-quad-text.quad-good {
  fill: var(--color-success-text);
}

.prc-quad-text.quad-warn {
  fill: var(--color-danger-text);
}

.scatter-dot-group {
  cursor: pointer;
}

.scatter-dot {
  stroke: var(--color-surface);
  stroke-width: 1.8;
  transition: r 0.14s ease, fill 0.14s ease;
}

.scatter-dot.dot-steal {
  fill: #10b981;
}

.scatter-dot.dot-premium {
  fill: #2563eb;
}

.scatter-dot.dot-budget {
  fill: #64748b;
}

.scatter-dot.dot-overpriced {
  fill: #f59e0b;
}

.scatter-dot.is-pinned {
  stroke: var(--color-text);
  stroke-width: 2.2;
}

.scatter-dot.is-active {
  fill: var(--color-primary);
  stroke: var(--color-text);
  stroke-width: 2.4;
}

.prc-label-leader {
  stroke: var(--color-border-strong);
}

.prc-label-bg {
  fill: var(--color-surface);
  opacity: 0.94;
  stroke: var(--color-border-strong);
  stroke-width: 1;
}

.prc-label-bg.is-pinned-bg {
  fill: var(--color-info-soft);
  stroke: var(--color-primary);
}

.prc-label-text {
  font-size: 10.5px;
  font-weight: 700;
  fill: var(--color-text);
}

.prc-label-text.is-pinned-txt {
  fill: var(--color-info-text);
}

.prc-legend {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px 16px;
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--color-border-subtle);
}

.prc-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.prc-legend-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  display: inline-block;
  flex-shrink: 0;
}

.prc-legend-dot.dot-steal {
  background: #10b981;
}

.prc-legend-dot.dot-premium {
  background: #2563eb;
}

.prc-legend-dot.dot-budget {
  background: #64748b;
}

.prc-legend-dot.dot-overpriced {
  background: #f59e0b;
}

/* TOOLTIP */
.prc-tooltip {
  position: absolute;
  z-index: 30;
  min-width: 215px;
  max-width: 260px;
  background: var(--color-surface);
  color: var(--color-text);
  border: 1px solid var(--color-border-strong);
  border-radius: 8px;
  padding: 10px 12px;
  box-shadow: var(--shadow-elevated);
  pointer-events: none;
  font-size: 0.76rem;
}

.prc-tt-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  border-bottom: 1px solid var(--color-border-subtle);
  padding-bottom: 6px;
  margin-bottom: 6px;
  font-size: 0.84rem;
}

.prc-tt-pin-badge {
  font-size: 0.68rem;
  background: var(--color-info-soft);
  color: var(--color-info-text);
  padding: 1px 6px;
  border-radius: 4px;
  white-space: nowrap;
}

.prc-tt-grid {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.prc-tt-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}

.prc-tt-row > span {
  color: var(--color-text-muted);
}

.prc-tt-row > strong {
  color: var(--color-text);
  font-variant-numeric: tabular-nums;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.prc-delta-badge {
  font-size: 0.68rem;
  font-weight: 800;
  padding: 1px 5px;
  border-radius: 4px;
  white-space: nowrap;
}

.prc-delta-badge.delta-up {
  background: var(--color-success-soft);
  color: var(--color-success-text);
}

.prc-delta-badge.delta-down {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
}

/* MOBILE SELECTED BANNER */
.scatter-selected-banner {
  margin-top: 10px;
  padding: 10px 12px;
  background: var(--color-surface);
  color: var(--color-text);
  border: 1px solid var(--color-border-strong);
  border-radius: 8px;
  font-size: 0.8rem;
  display: flex;
  flex-direction: column;
  gap: 6px;
  box-shadow: var(--shadow-sm);
}

.ssb-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.ssb-close-btn {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  border-radius: 4px;
  width: 24px;
  height: 24px;
  cursor: pointer;
}

.ssb-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  font-size: 0.76rem;
  color: var(--color-text-muted);
}

.ssb-metrics strong {
  color: var(--color-text);
}

/* MOBILE TOP VALUE LIST */
.prc-mobile-list-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.prc-mobile-list-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 2px;
  font-size: 0.84rem;
  color: var(--color-text);
}

.prc-count-pill {
  background: var(--color-border);
  color: var(--color-text-secondary);
  font-size: 0.72rem;
  font-weight: 800;
  padding: 2px 8px;
  border-radius: 9999px;
}

.prc-value-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.prc-value-row {
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border-subtle);
  border-radius: 9px;
  padding: 10px 11px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.prc-vr-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}

.prc-vr-name-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.prc-vr-idx {
  font-size: 0.74rem;
  font-weight: 800;
  color: var(--color-info-text);
  background: var(--color-info-soft);
  padding: 1px 6px;
  border-radius: 4px;
}

.prc-vr-name {
  font-size: 0.88rem;
  color: var(--color-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.prc-vr-price-wrap {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.prc-vr-price {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  font-size: 0.76rem;
  font-weight: 800;
  padding: 1px 7px;
  border-radius: 5px;
}

.prc-vr-bar-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.prc-vr-bar-track {
  flex: 1;
  height: 7px;
  background: var(--color-border);
  border-radius: 9999px;
  overflow: hidden;
}

.prc-vr-bar-fill {
  height: 100%;
  background: linear-gradient(90deg, #0ea5e9, #10b981);
  border-radius: 9999px;
}

.prc-vr-eff {
  font-size: 0.82rem;
  color: var(--color-success-text);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.prc-vr-eff small {
  font-size: 0.66rem;
  color: var(--color-text-muted);
  font-weight: 600;
}

.prc-vr-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  font-size: 0.74rem;
  color: var(--color-text-muted);
}

.prc-trend-chip {
  font-size: 0.7rem;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 4px;
}

.prc-trend-chip.trend-up {
  background: var(--color-success-soft);
  color: var(--color-success-text);
}

.prc-trend-chip.trend-down {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
}

.prc-trend-chip.trend-neutral {
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
}

.prc-expand-list-btn {
  width: 100%;
  padding: 8px 12px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  color: var(--color-info-text);
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
}

@media (max-width: 640px) {
  .scatter-wrapper {
    padding: 8px;
  }
}
</style>
