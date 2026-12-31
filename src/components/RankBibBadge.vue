<script setup lang="ts">
import { computed, useId } from 'vue'
import { useI18n } from '@/i18n'

const props = defineProps<{
  rank: number
}>()

const { t } = useI18n()

const uid = useId()
const gradBibId = `rank-bib-fabric-${uid}`
const gradBibSheenId = `rank-bib-sheen-${uid}`
const clipCircleId = `rank-bib-circle-${uid}`
const clipBibId = `rank-bib-shape-${uid}`

const rankNum = computed(() => Number(props.rank))
const isLeader = computed(() => rankNum.value === 1)
const isSilver = computed(() => rankNum.value === 2)
const isBronze = computed(() => rankNum.value === 3)

const rankText = computed(() => String(props.rank ?? ''))

const bibTitle = computed(() =>
  isLeader.value
    ? t('common.leaderBibTitle')
    : t('common.positionBibTitle', { rank: props.rank }),
)

// Kolory detali plastronu przeniesione z JumperBibGraphic.vue (lekko wyciszone pod małą skalę)
const bibStroke = computed(() =>
  isLeader.value ? '#92400e' : 'rgba(15, 23, 42, 0.38)',
)

const lineStroke = computed(() =>
  isLeader.value ? 'rgba(120, 53, 15, 0.22)' : 'rgba(15, 23, 42, 0.14)',
)

const neckStroke = computed(() =>
  isLeader.value ? 'rgba(120, 53, 15, 0.28)' : 'rgba(15, 23, 42, 0.18)',
)

const stripeFill = computed(() =>
  isLeader.value ? 'rgba(146, 64, 14, 0.12)' : 'rgba(2, 132, 199, 0.11)',
)

const numFontSize = computed(() => {
  const len = rankText.value.length
  if (len <= 1) return 24
  if (len === 2) return 20.5
  if (len === 3) return 16.5
  return 13.5
})

const numLetterSpacing = computed(() => {
  const len = rankText.value.length
  if (len === 3) return '-0.55'
  if (len >= 4) return '-0.8'
  return '0'
})

// Dokładna geometria plastronu FIS z JumperBibGraphic.vue
const BIB_PATH =
  'M27.4 10.0 L32.2 10.0 C32.8 18.2 35.8 21.4 40.0 21.4 C44.2 21.4 47.2 18.2 47.8 10.0 L52.6 10.0 C51.6 18.4 53.6 23.6 56.8 27.6 L56.0 54.4 Q40 57.6 24.0 54.4 L23.2 27.6 C26.4 23.6 28.4 18.4 27.4 10.0 Z'

const NECK_TRIM_PATH =
  'M32.2 10.0 C32.8 18.2 35.8 21.4 40.0 21.4 C44.2 21.4 47.2 18.2 47.8 10.0'

const STRIPE_PATH = 'M21 51.5 L59 42.5 L59 46.0 L21 55.0 Z'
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
    <svg class="rank-bib-svg" viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <!-- Tkanina plastronu startowego (FIS biały lub złoty lidera) -->
        <linearGradient :id="gradBibId" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" :stop-color="isLeader ? '#fef08a' : '#ffffff'" />
          <stop offset="48%" :stop-color="isLeader ? '#facc15' : '#f1f5f9'" />
          <stop offset="100%" :stop-color="isLeader ? '#eab308' : '#dbe4ef'" />
        </linearGradient>

        <!-- Delikatny połysk tkaniny plastronu -->
        <linearGradient :id="gradBibSheenId" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#ffffff" :stop-opacity="isLeader ? 0.36 : 0.45" />
          <stop offset="52%" stop-color="#ffffff" stop-opacity="0" />
          <stop offset="100%" stop-color="#0f172a" :stop-opacity="isLeader ? 0.12 : 0.08" />
        </linearGradient>

        <clipPath :id="clipCircleId">
          <circle cx="32" cy="32" r="29.4" />
        </clipPath>

        <clipPath :id="clipBibId">
          <path :d="BIB_PATH" />
        </clipPath>
      </defs>

      <!-- Delikatne tło medalionu -->
      <circle class="ring-bg" cx="32" cy="32" r="29.8" />

      <!-- Plastron FIS z JumperBibGraphic.vue osadzony w kółku -->
      <g :clip-path="`url(#${clipCircleId})`">
        <g transform="translate(32 8) scale(1.18) translate(-40 -10)">
          <path
            :d="BIB_PATH"
            :fill="`url(#${gradBibId})`"
            :stroke="bibStroke"
            stroke-width="1.35"
            stroke-linejoin="round"
          />

          <g :clip-path="`url(#${clipBibId})`">
            <path :d="BIB_PATH" :fill="`url(#${gradBibSheenId})`" />

            <!-- Ukośny sportowy pasek graficzny -->
            <path :d="STRIPE_PATH" :fill="stripeFill" />

            <!-- Górna i dolna linia strefy numeru -->
            <line
              x1="25.5"
              y1="26.4"
              x2="54.5"
              y2="26.4"
              :stroke="lineStroke"
              stroke-width="0.95"
              stroke-linecap="round"
            />
            <line
              x1="25.5"
              y1="47.2"
              x2="54.5"
              y2="47.2"
              :stroke="lineStroke"
              stroke-width="0.95"
              stroke-linecap="round"
            />

            <!-- Lamówka dekoltu U -->
            <path
              :d="NECK_TRIM_PATH"
              fill="none"
              :stroke="neckStroke"
              stroke-width="1.25"
            />
          </g>
        </g>
      </g>

      <!-- Numer miejsca w rankingu -->
      <text
        x="32"
        y="39.8"
        text-anchor="middle"
        dominant-baseline="central"
        fill="#0f172a"
        :font-size="numFontSize"
        font-weight="900"
        :letter-spacing="numLetterSpacing"
        font-family="Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
      >
        {{ rankText }}
      </text>

      <!-- Subtelny obrys medalionu domykający dół plastronu -->
      <circle
        class="ring-stroke"
        cx="32"
        cy="32"
        r="29.8"
        fill="none"
        stroke-width="1.8"
      />
    </svg>
  </span>
</template>

<style scoped>
.rank-bib-badge {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  vertical-align: middle;
  user-select: none;
}

.rank-bib-svg {
  width: 100%;
  height: 100%;
  display: block;
  overflow: visible;
  filter: drop-shadow(0 1px 2px rgba(15, 23, 42, 0.1));
}

/* Miejsca 4+ (stonowane, dyskretne) */
.ring-bg {
  fill: rgba(148, 163, 184, 0.14);
}

.ring-stroke {
  stroke: rgba(148, 163, 184, 0.48);
}

/* 1. miejsce — złoty plastron + subtelny złoty ring */
.rank-bib-badge.is-leader .ring-bg {
  fill: rgba(250, 204, 21, 0.16);
}

.rank-bib-badge.is-leader .ring-stroke {
  stroke: rgba(202, 138, 4, 0.68);
}

.rank-bib-badge.is-leader .rank-bib-svg {
  filter: drop-shadow(0 2px 5px rgba(234, 179, 8, 0.34));
}

/* 2. miejsce — biały plastron + srebrny ring */
.rank-bib-badge.is-silver .ring-bg {
  fill: rgba(148, 163, 184, 0.22);
}

.rank-bib-badge.is-silver .ring-stroke {
  stroke: #64748b;
}

/* 3. miejsce — biały plastron + brązowy ring */
.rank-bib-badge.is-bronze .ring-bg {
  fill: rgba(217, 119, 6, 0.12);
}

.rank-bib-badge.is-bronze .ring-stroke {
  stroke: rgba(180, 83, 9, 0.65);
}

/* Tryb ciemny */
:root[data-theme='dark'] .rank-bib-badge:not(.is-leader) .rank-bib-svg {
  filter: drop-shadow(0 1px 3px rgba(2, 6, 23, 0.45));
}

:root[data-theme='dark'] .ring-bg {
  fill: rgba(148, 163, 184, 0.14);
}

:root[data-theme='dark'] .ring-stroke {
  stroke: rgba(148, 163, 184, 0.34);
}

:root[data-theme='dark'] .rank-bib-badge.is-leader .ring-bg {
  fill: rgba(250, 204, 21, 0.14);
}

:root[data-theme='dark'] .rank-bib-badge.is-leader .ring-stroke {
  stroke: rgba(250, 204, 21, 0.56);
}

:root[data-theme='dark'] .rank-bib-badge.is-leader .rank-bib-svg {
  filter: drop-shadow(0 2px 6px rgba(250, 204, 21, 0.34));
}

:root[data-theme='dark'] .rank-bib-badge.is-silver .ring-bg {
  fill: rgba(203, 213, 225, 0.16);
}

:root[data-theme='dark'] .rank-bib-badge.is-silver .ring-stroke {
  stroke: #94a3b8;
}

:root[data-theme='dark'] .rank-bib-badge.is-bronze .ring-bg {
  fill: rgba(217, 119, 6, 0.16);
}

:root[data-theme='dark'] .rank-bib-badge.is-bronze .ring-stroke {
  stroke: rgba(217, 119, 6, 0.68);
}
</style>
