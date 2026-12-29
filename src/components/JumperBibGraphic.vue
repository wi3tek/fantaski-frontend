<script setup lang="ts">
import { computed } from 'vue'
import { getBibAccentTheme } from '@/utils/bibTheme'

const props = defineProps<{
  initials: string
  countryCode?: string | null
  isCaptain?: boolean
}>()

const accent = computed(() => getBibAccentTheme(props.countryCode))
const uid = Math.random().toString(36).slice(2, 9)
const gradId = `bib-grad-${uid}`
const clipId = `bib-clip-${uid}`
</script>

<template>
  <svg class="at-suit-svg" viewBox="0 0 64 52" aria-hidden="true">
    <defs>
      <linearGradient :id="gradId" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#1e3557" />
        <stop offset="100%" stop-color="#111f36" />
      </linearGradient>
      <clipPath :id="clipId">
        <path
          d="M19 5.5 L25.5 5.5 Q32 13.5 38.5 5.5 L45 5.5 L49.5 13 Q44.5 18.5 45.8 27.5 L48 45 Q32 48.5 16 45 L18.2 27.5 Q19.5 18.5 14.5 13 Z"
        />
      </clipPath>
    </defs>

    <!-- Elastic side straps of the ski-jumping bib -->
    <line x1="12.5" y1="27.5" x2="18.2" y2="27.5" stroke="rgba(226, 232, 240, 0.72)" stroke-width="1.6" stroke-linecap="round" />
    <line x1="45.8" y1="27.5" x2="51.5" y2="27.5" stroke="rgba(226, 232, 240, 0.72)" stroke-width="1.6" stroke-linecap="round" />

    <!-- Sleeveless FIS ski-jumping race bib vest -->
    <path
      d="M19 5.5 L25.5 5.5 Q32 13.5 38.5 5.5 L45 5.5 L49.5 13 Q44.5 18.5 45.8 27.5 L48 45 Q32 48.5 16 45 L18.2 27.5 Q19.5 18.5 14.5 13 Z"
      :fill="`url(#${gradId})`"
      stroke="rgba(226, 232, 240, 0.36)"
      stroke-width="1.05"
      stroke-linejoin="round"
    />

    <!-- Subtle national color trim clipped at bottom hem -->
    <g :clip-path="`url(#${clipId})`">
      <rect x="12" y="40.5" width="40" height="2.4" :fill="accent.stripe1" opacity="0.92" />
      <rect x="12" y="42.9" width="40" height="2.8" :fill="accent.stripe2" opacity="0.92" />
    </g>

    <!-- Shoulder seam details -->
    <line x1="20" y1="6.5" x2="25" y2="6.5" stroke="rgba(255,255,255,0.45)" stroke-width="0.9" />
    <line x1="39" y1="6.5" x2="44" y2="6.5" stroke="rgba(255,255,255,0.45)" stroke-width="0.9" />

    <!-- Crisp white FIS start bib chest card -->
    <rect
      x="20.5"
      y="16.5"
      width="23"
      height="20"
      rx="3.2"
      :fill="isCaptain ? '#fef9c3' : '#f8fafc'"
      :stroke="isCaptain ? 'rgba(234, 179, 8, 0.85)' : 'rgba(15, 23, 42, 0.32)'"
      stroke-width="1"
    />
    <text
      x="32"
      y="27"
      text-anchor="middle"
      dominant-baseline="central"
      fill="#0f172a"
      font-size="11"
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
