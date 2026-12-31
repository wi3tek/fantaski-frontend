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
  underSuit.value.isLight ? 'rgba(15, 23, 42, 0.48)' : 'rgba(255, 255, 255, 0.34)',
)

const sleeveOutline = computed(() =>
  underSuit.value.isLight ? 'rgba(15, 23, 42, 0.40)' : 'rgba(255, 255, 255, 0.30)',
)

const collarStitch = computed(() =>
  underSuit.value.isLight ? 'rgba(15, 23, 42, 0.35)' : 'rgba(255, 255, 255, 0.38)',
)

const bandRects = computed(() => {
  const cols = flag.value.colors
  const n = cols.length || 1
  const yStart = 9
  const totalH = 34
  const h = totalH / n
  return cols.map((color, idx) => ({
    y: yStart + idx * h,
    h: h + 0.5,
    color,
  }))
})

const LEFT_SLEEVE_PATH =
  'M27.8 10.2 L16.2 13.8 C14.5 14.5 13.3 15.8 12.6 17.6 L5.6 39.2 L12.8 42.4 L21.4 23.8 L26.0 16.0 Z'
const RIGHT_SLEEVE_PATH =
  'M52.2 10.2 L63.8 13.8 C65.5 14.5 66.7 15.8 67.4 17.6 L74.4 39.2 L67.2 42.4 L58.6 23.8 L54.0 16.0 Z'
const BIB_PATH =
  'M27.4 10.0 L32.2 10.0 C32.8 18.2 35.8 21.4 40.0 21.4 C44.2 21.4 47.2 18.2 47.8 10.0 L52.6 10.0 C51.6 18.4 53.6 23.6 56.8 27.6 L56.0 54.4 Q40 57.6 24.0 54.4 L23.2 27.6 C26.4 23.6 28.4 18.4 27.4 10.0 Z'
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
      <linearGradient :id="gradSleeveShadeLId" x1="0%" y1="0%" x2="100%" y2="30%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.18" />
        <stop offset="55%" stop-color="#020617" stop-opacity="0" />
        <stop offset="100%" stop-color="#020617" stop-opacity="0.24" />
      </linearGradient>
      <linearGradient :id="gradSleeveShadeRId" x1="100%" y1="0%" x2="0%" y2="30%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.18" />
        <stop offset="55%" stop-color="#020617" stop-opacity="0" />
        <stop offset="100%" stop-color="#020617" stop-opacity="0.24" />
      </linearGradient>

      <!-- Tkanina plastronu startowego (FIS biały lub złoty kapitański) -->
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

    <!-- 1. Stójka / kołnierz kombinezonu ze stebnowaniem i suwakiem -->
    <path
      d="M32.4 4.2 Q40 5.6 47.6 4.2 L49.6 11.4 L30.4 11.4 Z"
      :fill="`url(#${gradSuitId})`"
      :stroke="suitOutline"
      stroke-width="0.9"
      stroke-linejoin="round"
    />
    <!-- Stebnowanie kołnierza i suwak -->
    <path
      d="M32.0 9.6 Q40 11.2 48.0 9.6"
      fill="none"
      :stroke="collarStitch"
      stroke-width="0.7"
      stroke-dasharray="1.4 1.1"
    />
    <line
      x1="40"
      y1="5.1"
      x2="40"
      y2="20.4"
      :stroke="collarStitch"
      stroke-width="1.05"
      stroke-linecap="round"
    />
    <rect
      x="38.9"
      y="6.2"
      width="2.2"
      height="3.2"
      rx="0.7"
      :fill="underSuit.isLight ? '#475569' : '#e2e8f0'"
      opacity="0.88"
    />

    <!-- 2. Korpus i ramiona kombinezonu narciarskiego -->
    <path
      d="M30.4 9.0 Q40 12.6 49.6 9.0 L63.8 13.8 C65.5 14.5 66.7 15.8 67.4 17.6 L74.4 39.2 L67.2 42.4 L58.6 23.8 L58.0 61.6 Q40 65.0 22.0 61.6 L21.4 23.8 L12.8 42.4 L5.6 39.2 L12.6 17.6 C13.3 15.8 14.5 14.5 16.2 13.8 Z"
      :fill="`url(#${gradSuitId})`"
      :stroke="suitOutline"
      stroke-width="1.05"
      stroke-linejoin="round"
    />
    <!-- Cieniowanie tułowia i pod pachami -->
    <path
      d="M30.4 9.0 Q40 12.6 49.6 9.0 L58.6 23.8 L58.0 61.6 Q40 65.0 22.0 61.6 L21.4 23.8 Z"
      :fill="`url(#${gradSuitShadeId})`"
      pointer-events="none"
    />

    <!-- 3. Ergonomiczne rękawy z flagami narodowymi -->
    <g :clip-path="`url(#${clipLeftId})`">
      <g transform="rotate(22 16 26)">
        <template v-if="flag.kind === 'bands'">
          <rect
            v-for="(b, idx) in bandRects"
            :key="`l-${idx}`"
            x="0"
            :y="b.y"
            width="32"
            :height="b.h"
            :fill="b.color"
          />
        </template>
        <template v-else-if="flag.kind === 'japan'">
          <rect x="0" y="6" width="32" height="40" :fill="flag.colors[0]" />
          <circle cx="16" cy="26.2" r="4.8" :fill="flag.accent || '#dc2626'" />
        </template>
        <template v-else-if="flag.kind === 'nordic'">
          <rect x="0" y="6" width="32" height="40" :fill="flag.colors[0]" />
          <template v-if="flag.crossBorder">
            <rect x="13.2" y="6" width="5.8" height="40" :fill="flag.crossBorder" />
            <rect x="0" y="23.2" width="32" height="5.8" :fill="flag.crossBorder" />
          </template>
          <rect x="14.5" y="6" width="3.2" height="40" :fill="flag.accent || '#1e3a8a'" />
          <rect x="0" y="24.5" width="32" height="3.2" :fill="flag.accent || '#1e3a8a'" />
        </template>
        <template v-else-if="flag.kind === 'swiss'">
          <rect x="0" y="6" width="32" height="40" :fill="flag.colors[0]" />
          <rect x="14.4" y="20.6" width="3.2" height="10.8" :fill="flag.accent || '#ffffff'" />
          <rect x="10.6" y="24.4" width="10.8" height="3.2" :fill="flag.accent || '#ffffff'" />
        </template>
        <template v-else-if="flag.kind === 'czech'">
          <rect x="0" y="6" width="32" height="20" :fill="flag.colors[0]" />
          <rect x="0" y="26" width="32" height="20" :fill="flag.colors[1]" />
          <polygon points="3,10 21,26 3,42" :fill="flag.accent || '#1d4ed8'" />
        </template>
        <template v-else-if="flag.kind === 'usa'">
          <rect x="0" y="6" width="32" height="15" :fill="flag.colors[0]" />
          <rect x="0" y="21" width="32" height="5.2" :fill="flag.colors[1]" />
          <rect x="0" y="26.2" width="32" height="5.2" :fill="flag.colors[2]" />
          <rect x="0" y="31.4" width="32" height="5.2" :fill="flag.colors[1]" />
          <rect x="0" y="36.6" width="32" height="6.0" :fill="flag.colors[2]" />
        </template>
      </g>
      <path :d="LEFT_SLEEVE_PATH" :fill="`url(#${gradSleeveShadeLId})`" />
    </g>

    <g :clip-path="`url(#${clipRightId})`">
      <g transform="rotate(-22 64 26)">
        <template v-if="flag.kind === 'bands'">
          <rect
            v-for="(b, idx) in bandRects"
            :key="`r-${idx}`"
            x="48"
            :y="b.y"
            width="32"
            :height="b.h"
            :fill="b.color"
          />
        </template>
        <template v-else-if="flag.kind === 'japan'">
          <rect x="48" y="6" width="32" height="40" :fill="flag.colors[0]" />
          <circle cx="64" cy="26.2" r="4.8" :fill="flag.accent || '#dc2626'" />
        </template>
        <template v-else-if="flag.kind === 'nordic'">
          <rect x="48" y="6" width="32" height="40" :fill="flag.colors[0]" />
          <template v-if="flag.crossBorder">
            <rect x="61.0" y="6" width="5.8" height="40" :fill="flag.crossBorder" />
            <rect x="48" y="23.2" width="32" height="5.8" :fill="flag.crossBorder" />
          </template>
          <rect x="62.3" y="6" width="3.2" height="40" :fill="flag.accent || '#1e3a8a'" />
          <rect x="48" y="24.5" width="32" height="3.2" :fill="flag.accent || '#1e3a8a'" />
        </template>
        <template v-else-if="flag.kind === 'swiss'">
          <rect x="48" y="6" width="32" height="40" :fill="flag.colors[0]" />
          <rect x="62.4" y="20.6" width="3.2" height="10.8" :fill="flag.accent || '#ffffff'" />
          <rect x="58.6" y="24.4" width="10.8" height="3.2" :fill="flag.accent || '#ffffff'" />
        </template>
        <template v-else-if="flag.kind === 'czech'">
          <rect x="48" y="6" width="32" height="20" :fill="flag.colors[0]" />
          <rect x="48" y="26" width="32" height="20" :fill="flag.colors[1]" />
          <polygon points="77,10 59,26 77,42" :fill="flag.accent || '#1d4ed8'" />
        </template>
        <template v-else-if="flag.kind === 'usa'">
          <rect x="48" y="6" width="32" height="15" :fill="flag.colors[0]" />
          <rect x="48" y="21" width="32" height="5.2" :fill="flag.colors[1]" />
          <rect x="48" y="26.2" width="32" height="5.2" :fill="flag.colors[2]" />
          <rect x="48" y="31.4" width="32" height="5.2" :fill="flag.colors[1]" />
          <rect x="48" y="36.6" width="32" height="6.0" :fill="flag.colors[2]" />
        </template>
      </g>
      <path :d="RIGHT_SLEEVE_PATH" :fill="`url(#${gradSleeveShadeRId})`" />
    </g>

    <!-- Szew raglanowy i obrys rękawów -->
    <path
      :d="LEFT_SLEEVE_PATH"
      fill="none"
      :stroke="sleeveOutline"
      stroke-width="0.85"
      stroke-linejoin="round"
    />
    <path
      :d="RIGHT_SLEEVE_PATH"
      fill="none"
      :stroke="sleeveOutline"
      stroke-width="0.85"
      stroke-linejoin="round"
    />

    <!-- 4. PLASTRON STARTOWY FIS Z DEKOLTEM U -->
    <path
      :d="BIB_PATH"
      :fill="`url(#${gradBibId})`"
      :stroke="isCaptain ? '#92400e' : 'rgba(15, 23, 42, 0.46)'"
      stroke-width="1.05"
      stroke-linejoin="round"
    />

    <!-- Detale wewnętrzne plastronu (przycięte do jego kroju) -->
    <g :clip-path="`url(#${clipBibId})`">
      <!-- Połysk i subtelne cieniowanie krawędziowe tkaniny -->
      <path :d="BIB_PATH" :fill="`url(#${gradBibSheenId})`" />

      <!-- Delikatna sportowa linia graficzna na plastronie -->
      <path
        d="M21 51.5 L59 42.5 L59 46.0 L21 55.0 Z"
        :fill="isCaptain ? 'rgba(146, 64, 14, 0.14)' : 'rgba(2, 132, 199, 0.12)'"
      />

      <!-- Górna i dolna linia strefy numeru/inicjałów -->
      <line
        x1="25.5"
        y1="26.4"
        x2="54.5"
        y2="26.4"
        :stroke="isCaptain ? 'rgba(120, 53, 15, 0.28)' : 'rgba(15, 23, 42, 0.18)'"
        stroke-width="0.9"
        stroke-linecap="round"
      />
      <line
        x1="25.5"
        y1="47.2"
        x2="54.5"
        y2="47.2"
        :stroke="isCaptain ? 'rgba(120, 53, 15, 0.28)' : 'rgba(15, 23, 42, 0.18)'"
        stroke-width="0.9"
        stroke-linecap="round"
      />

      <!-- Lamówka dekoltu U -->
      <path
        d="M32.2 10.0 C32.8 18.2 35.8 21.4 40.0 21.4 C44.2 21.4 47.2 18.2 47.8 10.0"
        fill="none"
        :stroke="isCaptain ? 'rgba(120, 53, 15, 0.34)' : 'rgba(15, 23, 42, 0.22)'"
        stroke-width="1.2"
      />
    </g>

    <!-- Inicjały skoczka -->
    <text
      x="40"
      y="37.2"
      text-anchor="middle"
      dominant-baseline="central"
      fill="#0f172a"
      font-size="15.2"
      font-weight="900"
      letter-spacing="0.55"
      font-family="Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
    >
      {{ initials }}
    </text>
  </svg>
</template>

<style scoped>
.at-suit-svg {
  width: 58px;
  height: 48px;
  filter: drop-shadow(0 3px 6px rgba(2, 6, 23, 0.45));
  display: block;
}
</style>
