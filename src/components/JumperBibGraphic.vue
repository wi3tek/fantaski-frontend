<script setup lang="ts">
import { computed, useId } from 'vue'
import { getSleeveFlagSpec, getUnderSuitColors } from '@/utils/bibTheme'

const props = defineProps<{
  initials: string
  countryCode?: string | null
  isCaptain?: boolean
}>()

const flag = computed(() => getSleeveFlagSpec(props.countryCode))
const underSuit = computed(() => getUnderSuitColors(props.countryCode))

const uid = useId()
const gradSuitId = `suit-under-${uid}`
const gradSuitShadeId = `suit-shade-${uid}`
const gradBibId = `bib-fabric-${uid}`
const gradBibSheenId = `bib-sheen-${uid}`
const gradSleeveShadeLId = `sleeve-shade-l-${uid}`
const gradSleeveShadeRId = `sleeve-shade-r-${uid}`
const clipLeftId = `sleeve-l-${uid}`
const clipRightId = `sleeve-r-${uid}`
const clipBibId = `bib-clip-${uid}`

const suitOutline = computed(() =>
  underSuit.value.isLight ? 'rgba(15, 23, 42, 0.46)' : 'rgba(255, 255, 255, 0.34)',
)

const sleeveOutline = computed(() =>
  underSuit.value.isLight ? 'rgba(15, 23, 42, 0.38)' : 'rgba(255, 255, 255, 0.28)',
)

const seamStroke = computed(() =>
  underSuit.value.isLight ? 'rgba(15, 23, 42, 0.22)' : 'rgba(255, 255, 255, 0.22)',
)

const collarDetail = computed(() =>
  underSuit.value.isLight ? 'rgba(15, 23, 42, 0.42)' : 'rgba(255, 255, 255, 0.42)',
)

const cuffFill = computed(() =>
  underSuit.value.isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(2, 6, 23, 0.24)',
)

const bibStroke = computed(() => (props.isCaptain ? '#92400e' : 'rgba(15, 23, 42, 0.42)'))

const bibLineStroke = computed(() =>
  props.isCaptain ? 'rgba(120, 53, 15, 0.24)' : 'rgba(15, 23, 42, 0.16)',
)

const bibNeckStroke = computed(() =>
  props.isCaptain ? 'rgba(120, 53, 15, 0.30)' : 'rgba(15, 23, 42, 0.20)',
)

const bibStripeFill = computed(() =>
  props.isCaptain ? 'rgba(146, 64, 14, 0.13)' : 'rgba(2, 132, 199, 0.12)',
)

const initialsText = computed(() => String(props.initials ?? '').trim())

const initialsFontSize = computed(() => {
  const len = initialsText.value.length
  if (len <= 2) return 14.6
  if (len === 3) return 12.2
  return 10.6
})

const initialsLetterSpacing = computed(() => (initialsText.value.length >= 3 ? '0.1' : '0.45'))

const bandRects = computed(() => {
  const cols = flag.value.colors
  const n = cols.length || 1
  const yStart = 10
  const totalH = 29.5
  const h = totalH / n
  return cols.map((color, idx) => ({
    y: yStart + idx * h,
    h: h + 0.5,
    color,
  }))
})

// Atletyczna sylwetka kombinezonu skoczka (zwarta, z mankietami i taliowaniem)
const SUIT_BODY_PATH =
  'M31.6 9.6 Q40 12.8 48.4 9.6 L60.2 13.2 C62.8 14.0 64.5 15.8 65.4 18.4 L71.2 41.2 L63.8 43.2 L57.6 24.4 C56.8 34.0 56.2 46.0 55.6 60.4 Q40 63.6 24.4 60.4 C23.8 46.0 23.2 34.0 22.4 24.4 L16.2 43.2 L8.8 41.2 L14.6 18.4 C15.5 15.8 17.2 14.0 19.8 13.2 Z'

const TORSO_SHADE_PATH =
  'M31.6 9.6 Q40 12.8 48.4 9.6 L57.6 24.4 C56.8 34.0 56.2 46.0 55.6 60.4 Q40 63.6 24.4 60.4 C23.8 46.0 23.2 34.0 22.4 24.4 Z'

// Rękawy kończą się przed mankietami, dzięki czemu mankiety zachowują bazowy kolor kombinezonu
const LEFT_SLEEVE_PATH =
  'M28.2 10.6 L19.8 13.2 C17.2 14.0 15.5 15.8 14.6 18.4 L9.8 37.1 L17.6 39.1 L22.4 24.4 C24.2 19.6 26.2 14.6 28.2 10.6 Z'
const RIGHT_SLEEVE_PATH =
  'M51.8 10.6 L60.2 13.2 C62.8 14.0 64.5 15.8 65.4 18.4 L70.2 37.1 L62.4 39.1 L57.6 24.4 C55.8 19.6 53.8 14.6 51.8 10.6 Z'

const LEFT_CUFF_PATH = 'M9.8 37.1 L17.6 39.1 L16.2 43.2 L8.8 41.2 Z'
const RIGHT_CUFF_PATH = 'M70.2 37.1 L62.4 39.1 L63.8 43.2 L71.2 41.2 Z'

// Identyczna geometria plastronu jak w RankBibBadge.vue (pełna spójność wizualna)
const BIB_PATH =
  'M27.4 10.0 L32.2 10.0 C32.8 18.2 35.8 21.4 40.0 21.4 C44.2 21.4 47.2 18.2 47.8 10.0 L52.6 10.0 C51.6 18.4 53.6 23.6 56.8 27.6 L56.0 54.4 Q40 57.6 24.0 54.4 L23.2 27.6 C26.4 23.6 28.4 18.4 27.4 10.0 Z'
const NECK_TRIM_PATH = 'M32.2 10.0 C32.8 18.2 35.8 21.4 40.0 21.4 C44.2 21.4 47.2 18.2 47.8 10.0'
const STRIPE_PATH = 'M21 51.5 L59 42.5 L59 46.0 L21 55.0 Z'
</script>

<template>
  <svg class="at-suit-svg" viewBox="0 0 80 68" aria-hidden="true">
    <defs>
      <!-- Gradient kombinezonu narodowego -->
      <linearGradient :id="gradSuitId" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" :stop-color="underSuit.suitTop" />
        <stop offset="100%" :stop-color="underSuit.suitBottom" />
      </linearGradient>

      <!-- Miękkie cieniowanie przestrzenne tułowia -->
      <linearGradient :id="gradSuitShadeId" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#020617" stop-opacity="0.24" />
        <stop offset="28%" stop-color="#ffffff" stop-opacity="0.06" />
        <stop offset="50%" stop-color="#ffffff" stop-opacity="0.12" />
        <stop offset="72%" stop-color="#ffffff" stop-opacity="0.06" />
        <stop offset="100%" stop-color="#020617" stop-opacity="0.24" />
      </linearGradient>

      <!-- Cieniowanie rękawów (efekt cylindryczny) -->
      <linearGradient :id="gradSleeveShadeLId" x1="0%" y1="0%" x2="100%" y2="25%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.18" />
        <stop offset="55%" stop-color="#020617" stop-opacity="0" />
        <stop offset="100%" stop-color="#020617" stop-opacity="0.24" />
      </linearGradient>
      <linearGradient :id="gradSleeveShadeRId" x1="100%" y1="0%" x2="0%" y2="25%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.18" />
        <stop offset="55%" stop-color="#020617" stop-opacity="0" />
        <stop offset="100%" stop-color="#020617" stop-opacity="0.24" />
      </linearGradient>

      <!-- Tkanina plastronu startowego (spójna z RankBibBadge.vue) -->
      <linearGradient :id="gradBibId" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" :stop-color="isCaptain ? '#fef08a' : '#ffffff'" />
        <stop offset="48%" :stop-color="isCaptain ? '#facc15' : '#f1f5f9'" />
        <stop offset="100%" :stop-color="isCaptain ? '#eab308' : '#dbe4ef'" />
      </linearGradient>

      <!-- Delikatny połysk tkaniny plastronu -->
      <linearGradient :id="gradBibSheenId" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#ffffff" :stop-opacity="isCaptain ? 0.36 : 0.45" />
        <stop offset="52%" stop-color="#ffffff" stop-opacity="0" />
        <stop offset="100%" stop-color="#0f172a" :stop-opacity="isCaptain ? 0.12 : 0.08" />
      </linearGradient>

      <clipPath :id="clipLeftId">
        <path :d="LEFT_SLEEVE_PATH" />
      </clipPath>
      <clipPath :id="clipRightId">
        <path :d="RIGHT_SLEEVE_PATH" />
      </clipPath>
      <clipPath :id="clipBibId">
        <path :d="BIB_PATH" />
      </clipPath>
    </defs>

    <!-- 1. Stójka / kołnierz kombinezonu z czytelnym suwakiem -->
    <path
      d="M33.2 4.6 Q40 5.8 46.8 4.6 L48.4 10.8 Q40 13.0 31.6 10.8 Z"
      :fill="`url(#${gradSuitId})`"
      :stroke="suitOutline"
      stroke-width="1.0"
      stroke-linejoin="round"
    />
    <path
      d="M32.4 9.5 Q40 11.4 47.6 9.5"
      fill="none"
      :stroke="collarDetail"
      stroke-width="0.85"
      stroke-linecap="round"
    />
    <line
      x1="40"
      y1="5.3"
      x2="40"
      y2="20.6"
      :stroke="collarDetail"
      stroke-width="1.15"
      stroke-linecap="round"
    />
    <rect
      x="38.8"
      y="6.4"
      width="2.4"
      height="3.4"
      rx="0.8"
      :fill="underSuit.isLight ? '#475569' : '#e2e8f0'"
      opacity="0.9"
    />

    <!-- 2. Korpus i ramiona atletycznego kombinezonu skoczka -->
    <path
      :d="SUIT_BODY_PATH"
      :fill="`url(#${gradSuitId})`"
      :stroke="suitOutline"
      stroke-width="1.05"
      stroke-linejoin="round"
    />
    <path :d="TORSO_SHADE_PATH" :fill="`url(#${gradSuitShadeId})`" pointer-events="none" />

    <!-- Subtelne boczne cięcia/szwy kombinezonu narciarskiego -->
    <path
      d="M22.8 25.0 Q26.0 42.0 26.6 60.8"
      fill="none"
      :stroke="seamStroke"
      stroke-width="0.85"
      stroke-linecap="round"
    />
    <path
      d="M57.2 25.0 Q54.0 42.0 53.4 60.8"
      fill="none"
      :stroke="seamStroke"
      stroke-width="0.85"
      stroke-linecap="round"
    />

    <!-- 3. Rękawy z flagami narodowymi (dopasowane do kąta ramion ±16°) -->
    <g :clip-path="`url(#${clipLeftId})`">
      <g transform="rotate(16 17 25)">
        <template v-if="flag.kind === 'bands'">
          <rect
            v-for="(b, idx) in bandRects"
            :key="`l-${idx}`"
            x="2"
            :y="b.y"
            width="30"
            :height="b.h"
            :fill="b.color"
          />
        </template>
        <template v-else-if="flag.kind === 'japan'">
          <rect x="2" y="8" width="30" height="34" :fill="flag.colors[0]" />
          <circle cx="16.5" cy="25.5" r="4.4" :fill="flag.accent || '#dc2626'" />
        </template>
        <template v-else-if="flag.kind === 'nordic'">
          <rect x="2" y="8" width="30" height="34" :fill="flag.colors[0]" />
          <template v-if="flag.crossBorder">
            <rect x="13.8" y="8" width="5.4" height="34" :fill="flag.crossBorder" />
            <rect x="2" y="22.8" width="30" height="5.4" :fill="flag.crossBorder" />
          </template>
          <rect x="15.0" y="8" width="3.0" height="34" :fill="flag.accent || '#1e3a8a'" />
          <rect x="2" y="24.0" width="30" height="3.0" :fill="flag.accent || '#1e3a8a'" />
        </template>
        <template v-else-if="flag.kind === 'swiss'">
          <rect x="2" y="8" width="30" height="34" :fill="flag.colors[0]" />
          <rect x="15.1" y="21.0" width="2.8" height="9.0" :fill="flag.accent || '#ffffff'" />
          <rect x="12.0" y="24.1" width="9.0" height="2.8" :fill="flag.accent || '#ffffff'" />
        </template>
        <template v-else-if="flag.kind === 'czech'">
          <rect x="2" y="8" width="30" height="17.5" :fill="flag.colors[0]" />
          <rect x="2" y="25.5" width="30" height="17.5" :fill="flag.colors[1]" />
          <polygon points="7,12 22,25.5 7,39" :fill="flag.accent || '#1d4ed8'" />
        </template>
        <template v-else-if="flag.kind === 'usa'">
          <rect x="2" y="8" width="30" height="13" :fill="flag.colors[0]" />
          <rect x="2" y="21" width="30" height="4.4" :fill="flag.colors[1]" />
          <rect x="2" y="25.4" width="30" height="4.4" :fill="flag.colors[2]" />
          <rect x="2" y="29.8" width="30" height="4.4" :fill="flag.colors[1]" />
          <rect x="2" y="34.2" width="30" height="4.8" :fill="flag.colors[2]" />
        </template>
      </g>
      <path :d="LEFT_SLEEVE_PATH" :fill="`url(#${gradSleeveShadeLId})`" />
    </g>

    <g :clip-path="`url(#${clipRightId})`">
      <g transform="rotate(-16 63 25)">
        <template v-if="flag.kind === 'bands'">
          <rect
            v-for="(b, idx) in bandRects"
            :key="`r-${idx}`"
            x="48"
            :y="b.y"
            width="30"
            :height="b.h"
            :fill="b.color"
          />
        </template>
        <template v-else-if="flag.kind === 'japan'">
          <rect x="48" y="8" width="30" height="34" :fill="flag.colors[0]" />
          <circle cx="63.5" cy="25.5" r="4.4" :fill="flag.accent || '#dc2626'" />
        </template>
        <template v-else-if="flag.kind === 'nordic'">
          <rect x="48" y="8" width="30" height="34" :fill="flag.colors[0]" />
          <template v-if="flag.crossBorder">
            <rect x="60.8" y="8" width="5.4" height="34" :fill="flag.crossBorder" />
            <rect x="48" y="22.8" width="30" height="5.4" :fill="flag.crossBorder" />
          </template>
          <rect x="62.0" y="8" width="3.0" height="34" :fill="flag.accent || '#1e3a8a'" />
          <rect x="48" y="24.0" width="30" height="3.0" :fill="flag.accent || '#1e3a8a'" />
        </template>
        <template v-else-if="flag.kind === 'swiss'">
          <rect x="48" y="8" width="30" height="34" :fill="flag.colors[0]" />
          <rect x="62.1" y="21.0" width="2.8" height="9.0" :fill="flag.accent || '#ffffff'" />
          <rect x="59.0" y="24.1" width="9.0" height="2.8" :fill="flag.accent || '#ffffff'" />
        </template>
        <template v-else-if="flag.kind === 'czech'">
          <rect x="48" y="8" width="30" height="17.5" :fill="flag.colors[0]" />
          <rect x="48" y="25.5" width="30" height="17.5" :fill="flag.colors[1]" />
          <polygon points="73,12 58,25.5 73,39" :fill="flag.accent || '#1d4ed8'" />
        </template>
        <template v-else-if="flag.kind === 'usa'">
          <rect x="48" y="8" width="30" height="13" :fill="flag.colors[0]" />
          <rect x="48" y="21" width="30" height="4.4" :fill="flag.colors[1]" />
          <rect x="48" y="25.4" width="30" height="4.4" :fill="flag.colors[2]" />
          <rect x="48" y="29.8" width="30" height="4.4" :fill="flag.colors[1]" />
          <rect x="48" y="34.2" width="30" height="4.8" :fill="flag.colors[2]" />
        </template>
      </g>
      <path :d="RIGHT_SLEEVE_PATH" :fill="`url(#${gradSleeveShadeRId})`" />
    </g>

    <!-- Mankiety kombinezonu -->
    <path
      :d="LEFT_CUFF_PATH"
      :fill="cuffFill"
      :stroke="sleeveOutline"
      stroke-width="0.9"
      stroke-linejoin="round"
    />
    <path
      :d="RIGHT_CUFF_PATH"
      :fill="cuffFill"
      :stroke="sleeveOutline"
      stroke-width="0.9"
      stroke-linejoin="round"
    />

    <!-- Szew raglanowy i obrys rękawów -->
    <path
      :d="LEFT_SLEEVE_PATH"
      fill="none"
      :stroke="sleeveOutline"
      stroke-width="0.9"
      stroke-linejoin="round"
    />
    <path
      :d="RIGHT_SLEEVE_PATH"
      fill="none"
      :stroke="sleeveOutline"
      stroke-width="0.9"
      stroke-linejoin="round"
    />

    <!-- 4. Boczne gumki mocujące plastron do kombinezonu -->
    <rect x="23.4" y="42.4" width="2.4" height="2.6" rx="0.7" fill="#0f172a" opacity="0.58" />
    <rect x="54.2" y="42.4" width="2.4" height="2.6" rx="0.7" fill="#0f172a" opacity="0.58" />

    <!-- 5. Miękki cień plastronu narzuconego na kombinezon -->
    <g transform="translate(40 11.8) scale(0.93) translate(-40 -10.0)">
      <path :d="BIB_PATH" fill="rgba(2, 6, 23, 0.22)" />
    </g>

    <!-- 6. PLASTRON STARTOWY (spójny 1:1 z RankBibBadge.vue, bez logotypów) -->
    <g transform="translate(40 10.4) scale(0.93) translate(-40 -10.0)">
      <path
        :d="BIB_PATH"
        :fill="`url(#${gradBibId})`"
        :stroke="bibStroke"
        stroke-width="1.15"
        stroke-linejoin="round"
      />

      <g :clip-path="`url(#${clipBibId})`">
        <!-- Połysk i subtelne cieniowanie tkaniny -->
        <path :d="BIB_PATH" :fill="`url(#${gradBibSheenId})`" />

        <!-- Ukośny sportowy pasek graficzny -->
        <path :d="STRIPE_PATH" :fill="bibStripeFill" />

        <!-- Górna i dolna linia strefy inicjałów -->
        <line
          x1="25.5"
          y1="26.4"
          x2="54.5"
          y2="26.4"
          :stroke="bibLineStroke"
          stroke-width="0.95"
          stroke-linecap="round"
        />
        <line
          x1="25.5"
          y1="47.2"
          x2="54.5"
          y2="47.2"
          :stroke="bibLineStroke"
          stroke-width="0.95"
          stroke-linecap="round"
        />

        <!-- Lamówka dekoltu U -->
        <path :d="NECK_TRIM_PATH" fill="none" :stroke="bibNeckStroke" stroke-width="1.25" />
      </g>
    </g>

    <!-- Inicjały skoczka -->
    <text
      x="40"
      y="35.6"
      text-anchor="middle"
      dominant-baseline="central"
      fill="#0f172a"
      :font-size="initialsFontSize"
      font-weight="900"
      :letter-spacing="initialsLetterSpacing"
      font-family="Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    >
      {{ initialsText }}
    </text>
  </svg>
</template>

<style scoped>
.at-suit-svg {
  width: 58px;
  height: 48px;
  filter: drop-shadow(0 2px 4px rgba(15, 23, 42, 0.22));
  display: block;
}

:root[data-theme='dark'] .at-suit-svg {
  filter: drop-shadow(0 3px 6px rgba(2, 6, 23, 0.52));
}
</style>
