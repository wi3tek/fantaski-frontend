<!-- Backup 1:1 komponentu JumperBibGraphic.vue sprzed redesignu (Etap 2) -->
<script setup lang="ts">
import { computed } from 'vue'
import { getSleeveFlagSpec, getUnderSuitColors } from '@/utils/bibTheme'

const props = defineProps<{
  initials: string
  countryCode?: string | null
  isCaptain?: boolean
}>()

const flag = computed(() => getSleeveFlagSpec(props.countryCode))
const underSuit = computed(() => getUnderSuitColors(props.countryCode))
const uid = Math.random().toString(36).slice(2, 9)
const gradSuitId = `suit-under-${uid}`
const gradBibId = `bib-fabric-${uid}`
const clipLeftId = `sleeve-l-${uid}`
const clipRightId = `sleeve-r-${uid}`

const suitOutline = computed(() =>
  underSuit.value.isLight ? 'rgba(15, 23, 42, 0.48)' : 'rgba(255, 255, 255, 0.34)',
)

const sleeveOutline = computed(() =>
  underSuit.value.isLight ? 'rgba(15, 23, 42, 0.38)' : 'rgba(255, 255, 255, 0.28)',
)

const bandRects = computed(() => {
  const cols = flag.value.colors
  const n = cols.length || 1
  const yStart = 6
  const totalH = 30
  const h = totalH / n
  return cols.map((color, idx) => ({
    y: yStart + idx * h,
    h: h + 0.4,
    color,
  }))
})
</script>

<template>
  <svg class="at-suit-svg" viewBox="0 0 64 52" aria-hidden="true">
    <defs>
      <linearGradient :id="gradSuitId" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" :stop-color="underSuit.suitTop" />
        <stop offset="100%" :stop-color="underSuit.suitBottom" />
      </linearGradient>
      <linearGradient :id="gradBibId" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" :stop-color="isCaptain ? '#fae588' : '#eef2f6'" />
        <stop offset="100%" :stop-color="isCaptain ? '#e5be46' : '#dce3ec'" />
      </linearGradient>
      <clipPath :id="clipLeftId">
        <path d="M22.2 8.0 L14.0 11.2 L6.0 32.5 L11.5 34.8 L18.4 19.8 L22.0 12.2 Z" />
      </clipPath>
      <clipPath :id="clipRightId">
        <path d="M41.8 8.0 L50.0 11.2 L58.0 32.5 L52.5 34.8 L45.6 19.8 L42.0 12.2 Z" />
      </clipPath>
    </defs>

    <!-- 1. Stójka / golf kombinezonu pod szyją w kolorze drużyny -->
    <path
      d="M25.6 4.0 Q32 5.2 38.4 4.0 L40.2 9.4 L23.8 9.4 Z"
      :fill="`url(#${gradSuitId})`"
      :stroke="suitOutline"
      stroke-width="0.8"
      stroke-linejoin="round"
    />

    <!-- 2. Jednokolorowy kombinezon narodowy pod plastronem (widoczny pod pachami, na szyi i w pasie u dołu) -->
    <path
      d="M24.0 7.0 Q32 10.0 40.0 7.0 L50.0 11.2 L58.0 32.5 L52.5 34.8 L45.6 19.8 L45.4 46.8 Q32 49.4 18.6 46.8 L18.4 19.8 L11.5 34.8 L6.0 32.5 L14.0 11.2 Z"
      :fill="`url(#${gradSuitId})`"
      :stroke="suitOutline"
      stroke-width="0.95"
      stroke-linejoin="round"
    />

    <!-- 3. RĘKAWY Z FLAGAMI KRAJÓW -->
    <g :clip-path="`url(#${clipLeftId})`">
      <template v-if="flag.kind === 'bands'">
        <rect
          v-for="(b, idx) in bandRects"
          :key="`l-${idx}`"
          x="4"
          :y="b.y"
          width="22"
          :height="b.h"
          :fill="b.color"
        />
      </template>
      <template v-else-if="flag.kind === 'japan'">
        <rect x="4" y="6" width="22" height="31" :fill="flag.colors[0]" />
        <circle cx="13.8" cy="20.6" r="4.2" :fill="flag.accent || '#dc2626'" />
      </template>
      <template v-else-if="flag.kind === 'nordic'">
        <rect x="4" y="6" width="22" height="31" :fill="flag.colors[0]" />
        <template v-if="flag.crossBorder">
          <rect x="11.2" y="6" width="5.0" height="31" :fill="flag.crossBorder" />
          <rect x="4" y="18.2" width="22" height="5.0" :fill="flag.crossBorder" />
        </template>
        <rect x="12.4" y="6" width="2.6" height="31" :fill="flag.accent || '#1e3a8a'" />
        <rect x="4" y="19.4" width="22" height="2.6" :fill="flag.accent || '#1e3a8a'" />
      </template>
      <template v-else-if="flag.kind === 'swiss'">
        <rect x="4" y="6" width="22" height="31" :fill="flag.colors[0]" />
        <rect x="12.6" y="15.2" width="2.6" height="9" :fill="flag.accent || '#ffffff'" />
        <rect x="9.4" y="18.4" width="9" height="2.6" :fill="flag.accent || '#ffffff'" />
      </template>
      <template v-else-if="flag.kind === 'czech'">
        <rect x="4" y="6" width="22" height="15.5" :fill="flag.colors[0]" />
        <rect x="4" y="21.5" width="22" height="15.5" :fill="flag.colors[1]" />
        <polygon points="4,8 21,18 4,29" :fill="flag.accent || '#1d4ed8'" />
      </template>
      <template v-else-if="flag.kind === 'usa'">
        <rect x="4" y="6" width="22" height="12" :fill="flag.colors[0]" />
        <rect x="4" y="18" width="22" height="4.5" :fill="flag.colors[1]" />
        <rect x="4" y="22.5" width="22" height="4.5" :fill="flag.colors[2]" />
        <rect x="4" y="27" width="22" height="4.5" :fill="flag.colors[1]" />
        <rect x="4" y="31.5" width="22" height="4.5" :fill="flag.colors[2]" />
      </template>
    </g>

    <g :clip-path="`url(#${clipRightId})`">
      <template v-if="flag.kind === 'bands'">
        <rect
          v-for="(b, idx) in bandRects"
          :key="`r-${idx}`"
          x="38"
          :y="b.y"
          width="22"
          :height="b.h"
          :fill="b.color"
        />
      </template>
      <template v-else-if="flag.kind === 'japan'">
        <rect x="38" y="6" width="22" height="31" :fill="flag.colors[0]" />
        <circle cx="50.2" cy="20.6" r="4.2" :fill="flag.accent || '#dc2626'" />
      </template>
      <template v-else-if="flag.kind === 'nordic'">
        <rect x="38" y="6" width="22" height="31" :fill="flag.colors[0]" />
        <template v-if="flag.crossBorder">
          <rect x="47.8" y="6" width="5.0" height="31" :fill="flag.crossBorder" />
          <rect x="38" y="18.2" width="22" height="5.0" :fill="flag.crossBorder" />
        </template>
        <rect x="49.0" y="6" width="2.6" height="31" :fill="flag.accent || '#1e3a8a'" />
        <rect x="38" y="19.4" width="22" height="2.6" :fill="flag.accent || '#1e3a8a'" />
      </template>
      <template v-else-if="flag.kind === 'swiss'">
        <rect x="38" y="6" width="22" height="31" :fill="flag.colors[0]" />
        <rect x="48.8" y="15.2" width="2.6" height="9" :fill="flag.accent || '#ffffff'" />
        <rect x="45.6" y="18.4" width="9" height="2.6" :fill="flag.accent || '#ffffff'" />
      </template>
      <template v-else-if="flag.kind === 'czech'">
        <rect x="38" y="6" width="22" height="15.5" :fill="flag.colors[0]" />
        <rect x="38" y="21.5" width="22" height="15.5" :fill="flag.colors[1]" />
        <polygon points="60,8 43,18 60,29" :fill="flag.accent || '#1d4ed8'" />
      </template>
      <template v-else-if="flag.kind === 'usa'">
        <rect x="38" y="6" width="22" height="12" :fill="flag.colors[0]" />
        <rect x="38" y="18" width="22" height="4.5" :fill="flag.colors[1]" />
        <rect x="38" y="22.5" width="22" height="4.5" :fill="flag.colors[2]" />
        <rect x="38" y="27" width="22" height="4.5" :fill="flag.colors[1]" />
        <rect x="38" y="31.5" width="22" height="4.5" :fill="flag.colors[2]" />
      </template>
    </g>

    <!-- Szew / obrys rękawów kombinezonu -->
    <path
      d="M22.2 8.0 L14.0 11.2 L6.0 32.5 L11.5 34.8 L18.4 19.8 L22.0 12.2 Z"
      fill="none"
      :stroke="sleeveOutline"
      stroke-width="0.75"
      stroke-linejoin="round"
    />
    <path
      d="M41.8 8.0 L50.0 11.2 L58.0 32.5 L52.5 34.8 L45.6 19.8 L42.0 12.2 Z"
      fill="none"
      :stroke="sleeveOutline"
      stroke-width="0.75"
      stroke-linejoin="round"
    />

    <!-- 4. PLASTRON STARTOWY FIS (złamana biel, kapitan żółty) -->
    <path
      d="M23.2 7.5 L26.6 7.5 Q32 15.2 37.4 7.5 L40.8 7.5 Q40.0 16.5 44.0 21.8 L43.6 41.6 Q32 43.4 20.4 41.6 L20.0 21.8 Q24.0 16.5 23.2 7.5 Z"
      :fill="`url(#${gradBibId})`"
      :stroke="isCaptain ? '#a16207' : 'rgba(15, 23, 42, 0.42)'"
      stroke-width="0.95"
      stroke-linejoin="round"
    />

    <!-- Dwie delikatne poziome kreski oddzielające strefę inicjałów na plastronie -->
    <line
      x1="21.8"
      y1="21.2"
      x2="42.2"
      y2="21.2"
      :stroke="isCaptain ? 'rgba(120, 53, 15, 0.24)' : 'rgba(15, 23, 42, 0.22)'"
      stroke-width="0.8"
      stroke-linecap="round"
    />
    <line
      x1="21.8"
      y1="36.6"
      x2="42.2"
      y2="36.6"
      :stroke="isCaptain ? 'rgba(120, 53, 15, 0.24)' : 'rgba(15, 23, 42, 0.22)'"
      stroke-width="0.8"
      stroke-linecap="round"
    />

    <!-- Inicjały skoczka wyśrodkowane pomiędzy kreskami -->
    <text
      x="32"
      y="29.0"
      text-anchor="middle"
      dominant-baseline="central"
      fill="#0f172a"
      font-size="12.5"
      font-weight="900"
      letter-spacing="0.45"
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
