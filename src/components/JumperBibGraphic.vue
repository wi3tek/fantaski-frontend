<script setup lang="ts">
import { computed } from 'vue'
import { getJumperSuitPalette } from '@/utils/bibTheme'

const props = defineProps<{
  initials: string
  countryCode?: string | null
  isCaptain?: boolean
}>()

const suit = computed(() => getJumperSuitPalette(props.countryCode))
const uid = Math.random().toString(36).slice(2, 9)
const clipSuitId = `suit-clip-${uid}`
</script>

<template>
  <svg class="at-suit-svg" viewBox="0 0 64 52" aria-hidden="true">
    <defs>
      <clipPath :id="clipSuitId">
        <!-- Dopasowany aerodynamiczny korpus i wąskie rękawy kombinezonu skoczka -->
        <path
          d="M25 6.5 Q32 9.5 39 6.5 L49.5 11 L57.5 32 L52.5 34.5 L45.8 19.5 L45.2 46.5 Q32 49 18.8 46.5 L18.2 19.5 L11.5 34.5 L6.5 32 L14.5 11 Z"
        />
      </clipPath>
    </defs>

    <!-- Główny korpus aerodynamicznego kombinezonu narciarskiego -->
    <path
      d="M25 6.5 Q32 9.5 39 6.5 L49.5 11 L57.5 32 L52.5 34.5 L45.8 19.5 L45.2 46.5 Q32 49 18.8 46.5 L18.2 19.5 L11.5 34.5 L6.5 32 L14.5 11 Z"
      :fill="suit.torso"
      stroke="rgba(255, 255, 255, 0.34)"
      stroke-width="1"
      stroke-linejoin="round"
    />

    <!-- Wąskie rękawy raglanowe w barwach drużyny (przycięte do obrysu kombinezonu) -->
    <g :clip-path="`url(#${clipSuitId})`">
      <path d="M24 6 L14 10.5 L5.5 33 L12.5 36 L19 19 L25 9 Z" :fill="suit.sleeves" />
      <path d="M40 6 L50 10.5 L58.5 33 L51.5 36 L45 19 L39 9 Z" :fill="suit.sleeves" />
      <!-- Dyskretne mankiety / lamówka na końcach rękawów -->
      <path d="M6.2 30.2 L12.4 33 L11.5 35.5 L5.3 32.7 Z" :fill="suit.trim" opacity="0.95" />
      <path d="M57.8 30.2 L51.6 33 L52.5 35.5 L58.7 32.7 Z" :fill="suit.trim" opacity="0.95" />
      <!-- Delikatny szew raglanowy podnoszący wrażenie kroju 3D -->
      <path d="M25.2 7.2 Q20.5 13 18.3 19.5" fill="none" stroke="rgba(15, 23, 42, 0.28)" stroke-width="0.9" />
      <path d="M38.8 7.2 Q43.5 13 45.7 19.5" fill="none" stroke="rgba(15, 23, 42, 0.28)" stroke-width="0.9" />
    </g>

    <!-- Wycięty niski kołnierz / dekolt sportowy kombinezonu -->
    <path
      d="M25.2 6.8 Q32 10 38.8 6.8"
      fill="none"
      stroke="rgba(255, 255, 255, 0.55)"
      stroke-width="1.2"
      stroke-linecap="round"
    />

    <!-- PLASTRON STARTOWY FIS narzucony na kombinezon (ramiączka + paski boczne + biały numer) -->
    <!-- Paski boczne mocujące plastron do kombinezonu -->
    <line x1="18.2" y1="29.5" x2="21.5" y2="29.5" stroke="#e2e8f0" stroke-width="1.35" stroke-linecap="round" />
    <line x1="42.5" y1="29.5" x2="45.8" y2="29.5" stroke="#e2e8f0" stroke-width="1.35" stroke-linecap="round" />

    <!-- Ramiączka plastronu idące po obojczykach -->
    <path d="M22.2 9.5 L25.6 8.2 L26 17.5 L22 17.5 Z" :fill="isCaptain ? '#facc15' : '#f8fafc'" stroke="rgba(15,23,42,0.35)" stroke-width="0.65" />
    <path d="M41.8 9.5 L38.4 8.2 L38 17.5 L42 17.5 Z" :fill="isCaptain ? '#facc15' : '#f8fafc'" stroke="rgba(15,23,42,0.35)" stroke-width="0.65" />

    <!-- Biała (lub żółta u kapitana) tabliczka plastronu na piersi -->
    <rect
      x="20.5"
      y="16.8"
      width="23"
      height="21.5"
      rx="3"
      :fill="isCaptain ? '#fef08a' : '#ffffff'"
      :stroke="isCaptain ? '#ca8a04' : 'rgba(15, 23, 42, 0.42)'"
      stroke-width="1"
    />
    <!-- Górna belka akcentowa FIS na plastronie -->
    <rect
      x="21.2"
      y="17.5"
      width="21.6"
      height="3.2"
      rx="1.2"
      :fill="isCaptain ? '#eab308' : suit.trim"
      opacity="0.92"
    />
    <!-- Inicjały zawodnika na plastronie -->
    <text
      x="32"
      y="29.6"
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
