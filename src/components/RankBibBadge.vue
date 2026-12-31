<script setup lang="ts">
import { computed, useId } from 'vue'
import { useI18n } from '@/i18n'

const props = defineProps<{
  rank: number
}>()

const { t } = useI18n()

const uid = useId()
const gradBgId = `rank-bib-bg-${uid}`
const gradSheenId = `rank-bib-sheen-${uid}`
const clipBibId = `rank-bib-clip-${uid}`

const rankNum = computed(() => Number(props.rank))
const isLeader = computed(() => rankNum.value === 1)
const isSilver = computed(() => rankNum.value === 2)
const isBronze = computed(() => rankNum.value === 3)

const bibTitle = computed(() =>
  isLeader.value
    ? t('common.leaderBibTitle')
    : t('common.positionBibTitle', { rank: props.rank }),
)

const strokeColor = computed(() => {
  if (isLeader.value) return '#a16207'
  if (isSilver.value) return '#64748b'
  if (isBronze.value) return '#b45309'
  return '#94a3b8'
})

const accentLineColor = computed(() => {
  if (isLeader.value) return 'rgba(120, 53, 15, 0.28)'
  if (isSilver.value) return 'rgba(71, 85, 105, 0.24)'
  if (isBronze.value) return 'rgba(154, 52, 18, 0.24)'
  return 'rgba(15, 23, 42, 0.16)'
})

const numFontSize = computed(() => {
  const len = String(props.rank ?? '').length
  if (len <= 1) return 13.5
  if (len === 2) return 11.8
  return 9.6
})

// Kształt sportowego plastronu FIS: szelki ramion, wcięty dekolt U, wycięte pachy, zaokrąglony dół
const BIB_SHAPE_PATH =
  'M6.2 1.8 L11.2 1.8 C11.6 7.4 13.4 9.0 16.0 9.0 C18.6 9.0 20.4 7.4 20.8 1.8 L25.8 1.8 C25.0 7.6 26.8 10.8 29.5 13.2 L28.9 25.8 Q16.0 28.6 3.1 25.8 L2.5 13.2 C5.2 10.8 7.0 7.6 6.2 1.8 Z'
</script>

<template>
  <span
    class="rank-bib-badge tabular-nums"
    :class="{
      'is-leader': isLeader,
      'is-silver': isSilver,
      'is-bronze': isBronze,
    }"
    :title="bibTitle"
    :aria-label="bibTitle"
  >
    <svg class="rank-bib-svg" viewBox="0 0 32 30" aria-hidden="true">
      <defs>
        <linearGradient :id="gradBgId" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" :stop-color="isLeader ? '#fef08a' : '#ffffff'" />
          <stop offset="52%" :stop-color="isLeader ? '#facc15' : '#f1f5f9'" />
          <stop offset="100%" :stop-color="isLeader ? '#eab308' : '#e2e8f0'" />
        </linearGradient>
        <linearGradient :id="gradSheenId" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#ffffff" :stop-opacity="isLeader ? 0.35 : 0.5" />
          <stop offset="55%" stop-color="#ffffff" stop-opacity="0" />
          <stop offset="100%" stop-color="#0f172a" :stop-opacity="isLeader ? 0.1 : 0.06" />
        </linearGradient>
        <clipPath :id="clipBibId">
          <path :d="BIB_SHAPE_PATH" />
        </clipPath>
      </defs>

      <!-- Korpus plastronu -->
      <path
        :d="BIB_SHAPE_PATH"
        :fill="`url(#${gradBgId})`"
        :stroke="strokeColor"
        stroke-width="1.25"
        stroke-linejoin="round"
      />

      <!-- Wewnętrzny połysk i linie kroju -->
      <g :clip-path="`url(#${clipBibId})`">
        <path :d="BIB_SHAPE_PATH" :fill="`url(#${gradSheenId})`" />

        <!-- Lamówka dekoltu U -->
        <path
          d="M11.2 1.8 C11.6 7.4 13.4 9.0 16.0 9.0 C18.6 9.0 20.4 7.4 20.8 1.8"
          fill="none"
          :stroke="accentLineColor"
          stroke-width="1.05"
        />

        <!-- Subtelna górna linia listwy startowej -->
        <line
          x1="4.8"
          y1="11.4"
          x2="27.2"
          y2="11.4"
          :stroke="accentLineColor"
          stroke-width="0.8"
          stroke-linecap="round"
        />
      </g>

      <!-- Numer startowy -->
      <text
        x="16"
        y="19.3"
        text-anchor="middle"
        dominant-baseline="central"
        fill="#0f172a"
        :font-size="numFontSize"
        font-weight="900"
        :letter-spacing="String(rank).length >= 3 ? '-0.35' : '0'"
        font-family="Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
      >
        {{ rank }}
      </text>
    </svg>
  </span>
</template>

<style scoped>
.rank-bib-badge {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 28px;
  flex-shrink: 0;
  vertical-align: middle;
  user-select: none;
}

.rank-bib-svg {
  width: 100%;
  height: 100%;
  display: block;
  overflow: visible;
  filter: drop-shadow(0 1px 2px rgba(15, 23, 42, 0.14));
}

.rank-bib-badge.is-leader .rank-bib-svg {
  filter: drop-shadow(0 2px 6px rgba(234, 179, 8, 0.42));
}

:root[data-theme='dark'] .rank-bib-badge:not(.is-leader) .rank-bib-svg {
  filter: drop-shadow(0 1px 3px rgba(2, 6, 23, 0.48));
}

:root[data-theme='dark'] .rank-bib-badge.is-leader .rank-bib-svg {
  filter: drop-shadow(0 2px 7px rgba(250, 204, 21, 0.44));
}
</style>
