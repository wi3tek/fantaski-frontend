<script setup lang="ts">
import { computed } from 'vue'
import { getSleeveFlagSpec } from '@/utils/bibTheme'

const props = defineProps<{
  initials: string
  countryCode?: string | null
  isCaptain?: boolean
}>()

const flag = computed(() => getSleeveFlagSpec(props.countryCode))
const uid = Math.random().toString(36).slice(2, 9)
const gradTorsoId = `torso-grad-${uid}`
const clipLeftId = `sleeve-l-${uid}`
const clipRightId = `sleeve-r-${uid}`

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
      <linearGradient :id="gradTorsoId" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#273449" />
        <stop offset="100%" stop-color="#0f172a" />
      </linearGradient>
      <clipPath :id="clipLeftId">
        <path d="M24.2 6.8 L14.5 11 L6.5 32 L11.5 34.5 L18.2 19.5 L25 9.5 Z" />
      </clipPath>
      <clipPath :id="clipRightId">
        <path d="M39.8 6.8 L49.5 11 L57.5 32 L52.5 34.5 L45.8 19.5 L39 9.5 Z" />
      </clipPath>
    </defs>

    <!-- Główny korpus aerodynamicznego kombinezonu skoczka (stonowany carbon/slate pod biały plastron) -->
    <path
      d="M25 6.5 Q32 9.5 39 6.5 L49.5 11 L57.5 32 L52.5 34.5 L45.8 19.5 L45.2 46.5 Q32 49 18.8 46.5 L18.2 19.5 L11.5 34.5 L6.5 32 L14.5 11 Z"
      :fill="`url(#${gradTorsoId})`"
      stroke="rgba(255, 255, 255, 0.34)"
      stroke-width="1"
      stroke-linejoin="round"
    />

    <!-- LEWY RĘKAW = FLAGA KRAJU -->
    <g :clip-path="`url(#${clipLeftId})`">
      <template v-if="flag.kind === 'bands'">
        <rect
          v-for="(b, idx) in bandRects"
          :key="`l-${idx}`"
          x="4"
          :y="b.y"
          width="24"
          :height="b.h"
          :fill="b.color"
        />
      </template>
      <template v-else-if="flag.kind === 'japan'">
        <rect x="4" y="6" width="24" height="31" :fill="flag.colors[0]" />
        <circle cx="14.2" cy="20.5" r="4.3" :fill="flag.accent || '#dc2626'" />
      </template>
      <template v-else-if="flag.kind === 'nordic'">
        <rect x="4" y="6" width="24" height="31" :fill="flag.colors[0]" />
        <template v-if="flag.crossBorder">
          <rect x="11.5" y="6" width="5.2" height="31" :fill="flag.crossBorder" />
          <rect x="4" y="18.2" width="24" height="5.2" :fill="flag.crossBorder" />
        </template>
        <rect x="12.7" y="6" width="2.8" height="31" :fill="flag.accent || '#1e3a8a'" />
        <rect x="4" y="19.4" width="24" height="2.8" :fill="flag.accent || '#1e3a8a'" />
      </template>
      <template v-else-if="flag.kind === 'swiss'">
        <rect x="4" y="6" width="24" height="31" :fill="flag.colors[0]" />
        <rect x="13" y="15.2" width="2.6" height="9" :fill="flag.accent || '#ffffff'" />
        <rect x="9.8" y="18.4" width="9" height="2.6" :fill="flag.accent || '#ffffff'" />
      </template>
      <template v-else-if="flag.kind === 'czech'">
        <rect x="4" y="6" width="24" height="15.5" :fill="flag.colors[0]" />
        <rect x="4" y="21.5" width="24" height="15.5" :fill="flag.colors[1]" />
        <polygon points="4,8 22,18 4,29" :fill="flag.accent || '#1d4ed8'" />
      </template>
      <template v-else-if="flag.kind === 'usa'">
        <rect x="4" y="6" width="24" height="12" :fill="flag.colors[0]" />
        <rect x="4" y="18" width="24" height="4.5" :fill="flag.colors[1]" />
        <rect x="4" y="22.5" width="24" height="4.5" :fill="flag.colors[2]" />
        <rect x="4" y="27" width="24" height="4.5" :fill="flag.colors[1]" />
        <rect x="4" y="31.5" width="24" height="4.5" :fill="flag.colors[2]" />
      </template>
    </g>

    <!-- PRAWY RĘKAW = FLAGA KRAJU -->
    <g :clip-path="`url(#${clipRightId})`">
      <template v-if="flag.kind === 'bands'">
        <rect
          v-for="(b, idx) in bandRects"
          :key="`r-${idx}`"
          x="36"
          :y="b.y"
          width="24"
          :height="b.h"
          :fill="b.color"
        />
      </template>
      <template v-else-if="flag.kind === 'japan'">
        <rect x="36" y="6" width="24" height="31" :fill="flag.colors[0]" />
        <circle cx="49.8" cy="20.5" r="4.3" :fill="flag.accent || '#dc2626'" />
      </template>
      <template v-else-if="flag.kind === 'nordic'">
        <rect x="36" y="6" width="24" height="31" :fill="flag.colors[0]" />
        <template v-if="flag.crossBorder">
          <rect x="47.3" y="6" width="5.2" height="31" :fill="flag.crossBorder" />
          <rect x="36" y="18.2" width="24" height="5.2" :fill="flag.crossBorder" />
        </template>
        <rect x="48.5" y="6" width="2.8" height="31" :fill="flag.accent || '#1e3a8a'" />
        <rect x="36" y="19.4" width="24" height="2.8" :fill="flag.accent || '#1e3a8a'" />
      </template>
      <template v-else-if="flag.kind === 'swiss'">
        <rect x="36" y="6" width="24" height="31" :fill="flag.colors[0]" />
        <rect x="48.4" y="15.2" width="2.6" height="9" :fill="flag.accent || '#ffffff'" />
        <rect x="45.2" y="18.4" width="9" height="2.6" :fill="flag.accent || '#ffffff'" />
      </template>
      <template v-else-if="flag.kind === 'czech'">
        <rect x="36" y="6" width="24" height="15.5" :fill="flag.colors[0]" />
        <rect x="36" y="21.5" width="24" height="15.5" :fill="flag.colors[1]" />
        <polygon points="60,8 42,18 60,29" :fill="flag.accent || '#1d4ed8'" />
      </template>
      <template v-else-if="flag.kind === 'usa'">
        <rect x="36" y="6" width="24" height="12" :fill="flag.colors[0]" />
        <rect x="36" y="18" width="24" height="4.5" :fill="flag.colors[1]" />
        <rect x="36" y="22.5" width="24" height="4.5" :fill="flag.colors[2]" />
        <rect x="36" y="27" width="24" height="4.5" :fill="flag.colors[1]" />
        <rect x="36" y="31.5" width="24" height="4.5" :fill="flag.colors[2]" />
      </template>
    </g>

    <!-- Delikatne szwy raglanowe i obrys rękawów -->
    <path
      d="M25 6.5 Q32 9.5 39 6.5 L49.5 11 L57.5 32 L52.5 34.5 L45.8 19.5 L45.2 46.5 Q32 49 18.8 46.5 L18.2 19.5 L11.5 34.5 L6.5 32 L14.5 11 Z"
      fill="none"
      stroke="rgba(255, 255, 255, 0.38)"
      stroke-width="1"
      stroke-linejoin="round"
    />
    <path d="M24.8 7.5 Q20.5 13 18.2 19.5" fill="none" stroke="rgba(15, 23, 42, 0.35)" stroke-width="0.9" />
    <path d="M39.2 7.5 Q43.5 13 45.8 19.5" fill="none" stroke="rgba(15, 23, 42, 0.35)" stroke-width="0.9" />

    <!-- PLASTRON STARTOWY FIS — czysty biały bez kolorowego paska na górze -->
    <line x1="18.2" y1="28.5" x2="21.2" y2="28.5" stroke="#e2e8f0" stroke-width="1.3" stroke-linecap="round" />
    <line x1="42.8" y1="28.5" x2="45.8" y2="28.5" stroke="#e2e8f0" stroke-width="1.3" stroke-linecap="round" />

    <!-- Ramiączka plastronu -->
    <path d="M22.4 9.5 L25.6 8.2 L26 17 L22.2 17 Z" :fill="isCaptain ? '#facc15' : '#ffffff'" stroke="rgba(15,23,42,0.38)" stroke-width="0.65" />
    <path d="M41.6 9.5 L38.4 8.2 L38 17 L41.8 17 Z" :fill="isCaptain ? '#facc15' : '#ffffff'" stroke="rgba(15,23,42,0.38)" stroke-width="0.65" />

    <!-- Czysta biała (lub żółta u kapitana) tabliczka plastronu bez pasków -->
    <rect
      x="20.5"
      y="16.5"
      width="23"
      height="21.5"
      rx="3"
      :fill="isCaptain ? '#fef08a' : '#ffffff'"
      :stroke="isCaptain ? '#ca8a04' : 'rgba(15, 23, 42, 0.45)'"
      stroke-width="1"
    />
    <text
      x="32"
      y="27.5"
      text-anchor="middle"
      dominant-baseline="central"
      fill="#0f172a"
      font-size="11.5"
      font-weight="900"
      letter-spacing="0.4"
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
