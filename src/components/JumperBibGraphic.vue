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
      <clipPath :id="clipLeftId">
        <path d="M24.2 6.8 L14.5 11 L6.2 32 L11.8 34.5 L18.5 19.8 L24.8 8.5 Z" />
      </clipPath>
      <clipPath :id="clipRightId">
        <path d="M39.8 6.8 L49.5 11 L57.8 32 L52.2 34.5 L45.5 19.8 L39.2 8.5 Z" />
      </clipPath>
    </defs>

    <!-- Wąska stójka / podkoszulek kombinezonu pod szyją -->
    <path
      d="M25.2 4.8 Q32 6.2 38.8 4.8 L40 9.5 Q32 13.5 24 9.5 Z"
      fill="#1e293b"
      stroke="rgba(255, 255, 255, 0.35)"
      stroke-width="0.8"
    />

    <!-- PEŁNY BIAŁY PLASTRON od rękawów i dekoltu aż po dół (u kapitana żółty) -->
    <path
      d="M24.2 7.2 Q32 13.2 39.8 7.2 L45.5 19.8 L45.2 46.2 Q32 48.8 18.8 46.2 L18.5 19.8 Z"
      :fill="isCaptain ? '#fef08a' : '#ffffff'"
      :stroke="isCaptain ? '#ca8a04' : 'rgba(15, 23, 42, 0.28)'"
      stroke-width="0.9"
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

    <!-- Czysty obrys rękawów oraz wyraźna krawędź między rękawami a białym plastronem -->
    <path
      d="M24.2 6.8 L14.5 11 L6.2 32 L11.8 34.5 L18.5 19.8 L24.8 8.5 Z"
      fill="none"
      stroke="rgba(15, 23, 42, 0.36)"
      stroke-width="0.9"
      stroke-linejoin="round"
    />
    <path
      d="M39.8 6.8 L49.5 11 L57.8 32 L52.2 34.5 L45.5 19.8 L39.2 8.5 Z"
      fill="none"
      stroke="rgba(15, 23, 42, 0.36)"
      stroke-width="0.9"
      stroke-linejoin="round"
    />

    <!-- Inicjały zawodnika bezpośrednio na pełnym białym plastronie -->
    <text
      x="32"
      y="29.5"
      text-anchor="middle"
      dominant-baseline="central"
      fill="#0f172a"
      font-size="13"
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
