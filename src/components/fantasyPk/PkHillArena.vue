<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { useI18n } from '@/i18n'
import CountryFlag from '@/components/CountryFlag.vue'
import FormStrip from '@/components/FormStrip.vue'
import AppIcon from '@/components/AppIcon.vue'
import JumperBibGraphic from '@/components/JumperBibGraphic.vue'
import { buildFormStripItems } from '@/utils/formBadges'
import {
  fmtPkDelta,
  fmtPkPrice,
  formatShortSurname,
  getPlayerInitials,
  type PkBonusKey,
  type PkClubAutoSub,
  type PkMarketAthlete,
} from './types'

const props = defineProps<{
  starters: Array<PkMarketAthlete | null>
  bench: Array<PkMarketAthlete | null>
  captainFisCode: number | null
  activeBonus: PkBonusKey | null
  isLocked: boolean
  startListFound: boolean
  clubTitle?: string
  gwPlace?: string
  pointsMode?: boolean
  autoSubs?: PkClubAutoSub[]
  gwPointsByFis?: Record<number, number>
}>()

const emit = defineEmits<{
  (e: 'request-fill-slot', payload: { zone: 'starter' | 'bench'; index: number; currentFisCode?: number }): void
  (e: 'set-captain', fisCode: number): void
  (e: 'move-bench', payload: { index: number; direction: -1 | 1 }): void
  (e: 'swap-bench-slots', payload: { fromIdx: number; toIdx: number }): void
  (e: 'swap-starter-slots', payload: { fromIdx: number; toIdx: number }): void
  (e: 'swap-starter-bench', payload: { starterIdx: number; benchIdx: number }): void
  (e: 'remove-slot', payload: { zone: 'starter' | 'bench'; index: number }): void
}>()

const { t } = useI18n()

interface SelectedSlotState {
  zone: 'starter' | 'bench'
  index: number
}

const selectedSlot = ref<SelectedSlotState | null>(null)
const pendingSwapFrom = ref<SelectedSlotState | null>(null)

// Pointer Events drag-and-drop state
const LONG_PRESS_MS = 220
const TOUCH_CANCEL_PX = 8
const MOUSE_DRAG_PX = 6

interface ActiveDragState {
  pointerId: number
  pointerType: string
  source: SelectedSlotState
  athlete: PkMarketAthlete
  startX: number
  startY: number
  x: number
  y: number
  active: boolean
  overSlot: SelectedSlotState | null
}

const dragState = ref<ActiveDragState | null>(null)
let longPressTimer: ReturnType<typeof setTimeout> | null = null
let suppressNextClick = false

const clearLongPressTimer = () => {
  if (longPressTimer !== null) {
    clearTimeout(longPressTimer)
    longPressTimer = null
  }
}

const parseSlotElement = (el: Element | null): SelectedSlotState | null => {
  const slotEl = el?.closest?.('[data-pk-slot]') as HTMLElement | null
  if (!slotEl) return null
  const raw = slotEl.dataset.pkSlot || ''
  const [zone, idxStr] = raw.split(':')
  const index = Number(idxStr)
  if ((zone !== 'starter' && zone !== 'bench') || !Number.isInteger(index) || index < 0) return null
  return { zone, index }
}

const isValidDragTarget = (source: SelectedSlotState, target: SelectedSlotState): boolean => {
  if (source.zone === target.zone && source.index === target.index) return false
  // Pozwala przeciągać dowolnie: podstawa <-> ławka, ławka <-> ławka oraz podstawa <-> podstawa!
  return true
}

const findDropSlotAt = (clientX: number, clientY: number): SelectedSlotState | null => {
  if (typeof document.elementsFromPoint !== 'function') return null
  const els = document.elementsFromPoint(clientX, clientY)
  for (const el of els) {
    const slot = parseSlotElement(el)
    if (slot) return slot
  }
  return null
}

const detachDragListeners = () => {
  window.removeEventListener('pointermove', onWindowPointerMove)
  window.removeEventListener('pointerup', onWindowPointerUp)
  window.removeEventListener('pointercancel', onWindowPointerCancel)
  window.removeEventListener('touchmove', onWindowTouchMove)
}

const resetDrag = () => {
  clearLongPressTimer()
  detachDragListeners()
  dragState.value = null
}

const activateDrag = (state: ActiveDragState) => {
  if (state.active || props.isLocked) return
  state.active = true
  pendingSwapFrom.value = null
  closeModal()
  if (state.pointerType !== 'mouse' && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(15)
    } catch {
      // Ignore vibration errors on unsupported browsers
    }
  }
  const slot = findDropSlotAt(state.x, state.y)
  state.overSlot = slot && isValidDragTarget(state.source, slot) ? slot : null
}

const onWindowTouchMove = (ev: TouchEvent) => {
  if (dragState.value?.active) {
    ev.preventDefault()
  }
}

const onWindowPointerMove = (ev: PointerEvent) => {
  const state = dragState.value
  if (!state || ev.pointerId !== state.pointerId) return

  state.x = ev.clientX
  state.y = ev.clientY

  const dist = Math.hypot(ev.clientX - state.startX, ev.clientY - state.startY)

  if (!state.active) {
    if (state.pointerType === 'mouse') {
      if (dist > MOUSE_DRAG_PX) {
        activateDrag(state)
      }
    } else if (dist > TOUCH_CANCEL_PX) {
      // User is scrolling vertically on touch before long-press finished
      resetDrag()
    }
    return
  }

  if (ev.cancelable) {
    ev.preventDefault()
  }
  const slot = findDropSlotAt(ev.clientX, ev.clientY)
  state.overSlot = slot && isValidDragTarget(state.source, slot) ? slot : null
}

const onWindowPointerUp = (ev: PointerEvent) => {
  const state = dragState.value
  if (!state || ev.pointerId !== state.pointerId) return

  const wasActive = state.active
  const source = state.source
  const dropSlot = wasActive ? findDropSlotAt(ev.clientX, ev.clientY) : null

  resetDrag()

  if (!wasActive) return

  suppressNextClick = true
  window.setTimeout(() => {
    suppressNextClick = false
  }, 50)

  if (dropSlot && isValidDragTarget(source, dropSlot) && !props.isLocked) {
    if (source.zone === 'starter' && dropSlot.zone === 'bench') {
      emit('swap-starter-bench', { starterIdx: source.index, benchIdx: dropSlot.index })
    } else if (source.zone === 'bench' && dropSlot.zone === 'starter') {
      emit('swap-starter-bench', { starterIdx: dropSlot.index, benchIdx: source.index })
    } else if (source.zone === 'bench' && dropSlot.zone === 'bench' && source.index !== dropSlot.index) {
      emit('swap-bench-slots', { fromIdx: source.index, toIdx: dropSlot.index })
    } else if (source.zone === 'starter' && dropSlot.zone === 'starter' && source.index !== dropSlot.index) {
      emit('swap-starter-slots', { fromIdx: source.index, toIdx: dropSlot.index })
    }
  }
}

const onWindowPointerCancel = (ev: PointerEvent) => {
  const state = dragState.value
  if (!state || ev.pointerId !== state.pointerId) return
  if (state.active) {
    suppressNextClick = true
    window.setTimeout(() => {
      suppressNextClick = false
    }, 50)
  }
  resetDrag()
}

const handleTilePointerDown = (
  ev: PointerEvent,
  zone: 'starter' | 'bench',
  index: number,
  player: PkMarketAthlete | null,
) => {
  if (props.isLocked || !player) return
  if (ev.pointerType === 'mouse' && ev.button !== 0) return

  resetDrag()

  const state: ActiveDragState = {
    pointerId: ev.pointerId,
    pointerType: ev.pointerType,
    source: { zone, index },
    athlete: player,
    startX: ev.clientX,
    startY: ev.clientY,
    x: ev.clientX,
    y: ev.clientY,
    active: false,
    overSlot: null,
  }
  dragState.value = state

  window.addEventListener('pointermove', onWindowPointerMove, { passive: false })
  window.addEventListener('pointerup', onWindowPointerUp)
  window.addEventListener('pointercancel', onWindowPointerCancel)
  if (ev.pointerType !== 'mouse') {
    window.addEventListener('touchmove', onWindowTouchMove, { passive: false })
    longPressTimer = setTimeout(() => {
      if (dragState.value && dragState.value.pointerId === ev.pointerId && !dragState.value.active) {
        activateDrag(dragState.value)
      }
    }, LONG_PRESS_MS)
  }
}

const isDragSource = (zone: 'starter' | 'bench', index: number): boolean =>
  Boolean(dragState.value?.active && dragState.value.source.zone === zone && dragState.value.source.index === index)

const isDragPressing = (zone: 'starter' | 'bench', index: number): boolean =>
  Boolean(
    dragState.value &&
      !dragState.value.active &&
      dragState.value.pointerType !== 'mouse' &&
      dragState.value.source.zone === zone &&
      dragState.value.source.index === index,
  )

const isDragOver = (zone: 'starter' | 'bench', index: number): boolean =>
  Boolean(dragState.value?.active && dragState.value.overSlot?.zone === zone && dragState.value.overSlot?.index === index)

const dragGhostStyle = computed(() => {
  if (!dragState.value?.active) return {}
  return {
    transform: `translate3d(${dragState.value.x}px, ${dragState.value.y}px, 0) translate(-50%, -62%)`,
  }
})

onUnmounted(() => {
  resetDrag()
})

const selectedAthlete = computed<PkMarketAthlete | null>(() => {
  if (!selectedSlot.value) return null
  return selectedSlot.value.zone === 'starter'
    ? props.starters[selectedSlot.value.index] ?? null
    : props.bench[selectedSlot.value.index] ?? null
})

const selectedFormRows = computed(() => {
  const ath = selectedAthlete.value
  if (!ath) return []
  const rows = [
    {
      key: 'COC',
      label: t('fantasyPk.formTierCoc'),
      items: buildFormStripItems(ath.recent_form, ath.recent_ranks, 5),
    },
    {
      key: 'WC',
      label: t('fantasyPk.formTierWc'),
      items: buildFormStripItems(ath.recent_form_wc, ath.recent_ranks_wc, 5),
    },
    {
      key: 'FC',
      label: t('fantasyPk.formTierFc'),
      items: buildFormStripItems(ath.recent_form_fc, ath.recent_ranks_fc, 5),
    },
  ]
  return rows.filter((r) => r.items.length > 0)
})

const selectedRecentPriceHistory = computed(() => {
  const list = selectedAthlete.value?.recent_price_history
  if (!Array.isArray(list) || list.length === 0) return []
  return [...list].reverse()
})

const formatShortHistDate = (iso?: string | null): string => {
  if (!iso) return '—'
  const text = String(iso).trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
    return `${text.slice(8, 10)}.${text.slice(5, 7)}.${text.slice(2, 4)}`
  }
  return text.slice(0, 10)
}

const closeModal = () => {
  selectedSlot.value = null
}

const handleTileClick = (zone: 'starter' | 'bench', index: number, player: PkMarketAthlete | null) => {
  if (suppressNextClick) {
    suppressNextClick = false
    return
  }
  if (pendingSwapFrom.value && !props.isLocked) {
    const from = pendingSwapFrom.value
    pendingSwapFrom.value = null
    if (from.zone === 'starter' && zone === 'bench') {
      emit('swap-starter-bench', { starterIdx: from.index, benchIdx: index })
      return
    }
    if (from.zone === 'bench' && zone === 'starter') {
      emit('swap-starter-bench', { starterIdx: index, benchIdx: from.index })
      return
    }
    if (from.zone === 'bench' && zone === 'bench' && from.index !== index) {
      emit('swap-bench-slots', { fromIdx: from.index, toIdx: index })
      return
    }
    if (from.zone === 'starter' && zone === 'starter' && from.index !== index) {
      emit('swap-starter-slots', { fromIdx: from.index, toIdx: index })
      return
    }
  }

  if (!player) {
    if (!props.isLocked) {
      emit('request-fill-slot', { zone, index })
    }
    return
  }
  selectedSlot.value = { zone, index }
}

const startSwapFromModal = () => {
  if (!selectedSlot.value || props.isLocked) return
  pendingSwapFrom.value = { ...selectedSlot.value }
  closeModal()
}

const handleSetCaptain = () => {
  if (!selectedAthlete.value || props.isLocked) return
  emit('set-captain', selectedAthlete.value.fis_code)
  closeModal()
}

const handleReplaceFromModal = () => {
  if (!selectedSlot.value || props.isLocked) return
  const payload = {
    zone: selectedSlot.value.zone,
    index: selectedSlot.value.index,
    currentFisCode: selectedAthlete.value?.fis_code,
  }
  closeModal()
  emit('request-fill-slot', payload)
}

const handleRemoveFromModal = () => {
  if (!selectedSlot.value || props.isLocked) return
  emit('remove-slot', { ...selectedSlot.value })
  closeModal()
}

const isSwapTarget = (zone: 'starter' | 'bench', index: number): boolean => {
  if (!pendingSwapFrom.value) return false
  return !(pendingSwapFrom.value.zone === zone && pendingSwapFrom.value.index === index)
}

const startersValue = computed(() =>
  props.starters.reduce((sum, p) => sum + (p ? Number(p.price || 0) : 0), 0),
)
const benchValue = computed(() =>
  props.bench.reduce((sum, p) => sum + (p ? Number(p.price || 0) : 0), 0),
)

const getRawGwPoints = (player: PkMarketAthlete | null): number => {
  if (!player) return 0
  if (props.gwPointsByFis && Object.prototype.hasOwnProperty.call(props.gwPointsByFis, player.fis_code)) {
    return Number(props.gwPointsByFis[player.fis_code] || 0)
  }
  return Number((player as PkMarketAthlete & { gw_points?: number }).gw_points || 0)
}

const getDisplayGwPoints = (player: PkMarketAthlete | null, zone: 'starter' | 'bench'): number => {
  const raw = getRawGwPoints(player)
  if (
    player &&
    zone === 'starter' &&
    props.activeBonus === 'CAPTAIN' &&
    props.captainFisCode === player.fis_code
  ) {
    return raw * 2
  }
  return raw
}

const isCaptainDoubleTile = (player: PkMarketAthlete | null, zone: 'starter' | 'bench'): boolean =>
  Boolean(
    props.pointsMode &&
      player &&
      zone === 'starter' &&
      props.activeBonus === 'CAPTAIN' &&
      props.captainFisCode === player.fis_code,
  )

const getAutoSubForStarter = (fisCode: number): PkClubAutoSub | null =>
  (props.autoSubs || []).find((s) => s.out_fis === fisCode) || null

const getAutoSubForBench = (fisCode: number): PkClubAutoSub | null =>
  (props.autoSubs || []).find((s) => s.in_fis === fisCode) || null

const getPlayerNameByFis = (fisCode: number): string => {
  const all = [...props.starters, ...props.bench]
  const found = all.find((p) => p?.fis_code === fisCode)
  return found ? formatShortSurname(found.full_name) : String(fisCode)
}

const startersPointsSum = computed(() =>
  props.starters.reduce((sum, p) => {
    if (!p) return sum
    const subOut = getAutoSubForStarter(p.fis_code)
    if (subOut) return sum + Number(subOut.pts || 0)
    return sum + getDisplayGwPoints(p, 'starter')
  }, 0),
)

const benchPointsSum = computed(() =>
  props.bench.reduce((sum, p) => sum + getDisplayGwPoints(p, 'bench'), 0),
)
</script>

<template>
  <div class="pk-arena-wrap">
    <div v-if="pendingSwapFrom" class="swap-hint-banner" role="status">
      <span>
        {{
          pendingSwapFrom.zone === 'starter'
            ? t('fantasyPk.arenaSwapPickBench')
            : t('fantasyPk.arenaSwapPickStarter')
        }}
      </span>
      <button type="button" class="swap-cancel-btn" @click="pendingSwapFrom = null">
        {{ t('common.cancel') }}
      </button>
    </div>

    <div
      class="hill-arena"
      :class="{
        'is-full-squad': activeBonus === 'FULL_SQUAD',
        'is-dragging-active': Boolean(dragState?.active),
      }"
      role="region"
      :aria-label="t('fantasyPk.arenaAria')"
    >
      <svg
        class="hill-arena-svg"
        viewBox="0 0 400 320"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id="pkFloodLeft" cx="12%" cy="4%" r="55%">
            <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.28" />
            <stop offset="100%" stop-color="#0b1526" stop-opacity="0" />
          </radialGradient>
          <radialGradient id="pkFloodRight" cx="88%" cy="4%" r="55%">
            <stop offset="0%" stop-color="#0ea5e9" stop-opacity="0.24" />
            <stop offset="100%" stop-color="#0b1526" stop-opacity="0" />
          </radialGradient>
          <linearGradient id="pkInrunGlow" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#7dd3fc" stop-opacity="0.22" />
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.02" />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width="400" height="320" fill="url(#pkFloodLeft)" />
        <rect x="0" y="0" width="400" height="320" fill="url(#pkFloodRight)" />
        <polygon points="150,0 250,0 325,186 75,186" fill="url(#pkInrunGlow)" />
        <line x1="150" y1="0" x2="75" y2="186" stroke="#38bdf8" stroke-opacity="0.2" stroke-width="1" />
        <line x1="250" y1="0" x2="325" y2="186" stroke="#38bdf8" stroke-opacity="0.2" stroke-width="1" />
        <line x1="200" y1="0" x2="200" y2="186" stroke="#7dd3fc" stroke-opacity="0.14" stroke-dasharray="4 6" stroke-width="1" />
        <path d="M 18 112 Q 200 138 382 112" fill="none" stroke="#94a3b8" stroke-opacity="0.2" stroke-dasharray="3 5" stroke-width="1" />
        <path d="M 10 176 Q 200 206 390 176" fill="none" stroke="#38bdf8" stroke-opacity="0.34" stroke-dasharray="6 4" stroke-width="1.3" />
        <line x1="14" y1="196" x2="386" y2="196" stroke="#94a3b8" stroke-opacity="0.18" stroke-width="1" />
      </svg>

      <div class="arena-layer">
        <!-- STARTERS ROW (4) -->
        <div class="arena-zone-head">
          <span class="az-title">
            <span class="rb-dot dot-starter" aria-hidden="true"></span>
            {{ t('fantasyPk.startersTitle') }}
            <span v-if="activeBonus === 'FULL_SQUAD'" class="az-bonus-tag">
              {{ t('fantasyPk.bonusFullSquadActive') }}
            </span>
          </span>
          <span class="az-sum tabular-nums">
            <template v-if="pointsMode">
              {{ startersPointsSum }} {{ t('common.pts') }}
            </template>
            <template v-else>
              {{ fmtPkPrice(startersValue) }} {{ t('fantasyPk.mlnUnit') }}
            </template>
          </span>
        </div>

        <div class="arena-row">
          <div
            v-for="(player, idx) in starters"
            :key="`pk-s-${idx}-${player?.fis_code ?? 'empty'}`"
            role="button"
            tabindex="0"
            class="arena-tile is-starter"
            :class="{
              'is-empty': !player,
              'is-draggable': !isLocked && Boolean(player),
              'is-subbed-out': pointsMode && Boolean(player && getAutoSubForStarter(player.fis_code)),
              'is-swap-target': isSwapTarget('starter', idx),
              'is-swap-source': pendingSwapFrom?.zone === 'starter' && pendingSwapFrom.index === idx,
              'is-drag-pressing': isDragPressing('starter', idx),
              'is-drag-source': isDragSource('starter', idx),
              'is-drag-over': isDragOver('starter', idx),
            }"
            :data-pk-slot="`starter:${idx}`"
            :title="player ? player.full_name : t('fantasyPk.emptySlotAdd')"
            @pointerdown="handleTilePointerDown($event, 'starter', idx, player)"
            @contextmenu="dragState?.active && $event.preventDefault()"
            @click="handleTileClick('starter', idx, player)"
            @keydown.enter.self="handleTileClick('starter', idx, player)"
            @keydown.space.self.prevent="handleTileClick('starter', idx, player)"
          >
            <template v-if="player">
              <div class="at-top">
                <div class="at-flag-wrap">
                  <CountryFlag v-if="player.country_code" :code="player.country_code" size="xs" />
                  <span
                    v-if="startListFound"
                    class="at-startlist-dot"
                    :class="player.on_start_list ? 'sl-yes' : 'sl-no'"
                    :title="player.on_start_list ? t('fantasyPk.onStartListYes') : t('fantasyPk.onStartListNo')"
                  ></span>
                </div>
                <div class="at-top-right">
                  <span
                    v-if="captainFisCode === player.fis_code"
                    class="at-cap-pill"
                    :class="{ 'cap-double': activeBonus === 'CAPTAIN' }"
                    :title="activeBonus === 'CAPTAIN' ? t('fantasyPk.captainDoubleBadge') : t('fantasyPk.captainBadge')"
                  >
                    {{ activeBonus === 'CAPTAIN' ? 'C×2' : 'C' }}
                  </span>
                  <button
                    v-if="!isLocked"
                    type="button"
                    class="at-remove-btn"
                    :title="t('fantasyPk.removeFromSquadTooltip')"
                    :aria-label="`${t('fantasyPk.removeFromSquadTooltip')}: ${player.full_name}`"
                    @pointerdown.stop
                    @click.stop="emit('remove-slot', { zone: 'starter', index: idx })"
                  >
                    ×
                  </button>
                </div>
              </div>

              <div class="at-bib-wrap" aria-hidden="true">
                <JumperBibGraphic
                  :initials="getPlayerInitials(player.full_name)"
                  :country-code="player.country_code"
                  :is-captain="captainFisCode === player.fis_code"
                />
              </div>

              <div class="at-nameplate">
                <span class="at-name">{{ formatShortSurname(player.full_name) }}</span>
              </div>

              <div v-if="pointsMode" class="at-scorebar is-points tabular-nums">
                <span
                  class="at-pts-main"
                  :class="{
                    'is-zero': getDisplayGwPoints(player, 'starter') === 0,
                    'is-cap-double': isCaptainDoubleTile(player, 'starter'),
                  }"
                >
                  {{ getDisplayGwPoints(player, 'starter') }} {{ t('common.pts') }}
                </span>
                <span
                  v-if="getAutoSubForStarter(player.fis_code)"
                  class="at-sub-badge out"
                  :title="t('fantasyPk.pointsSubOutHint', { name: getPlayerNameByFis(getAutoSubForStarter(player.fis_code)!.in_fis) })"
                >
                  DNS
                </span>
                <span v-else-if="isCaptainDoubleTile(player, 'starter')" class="at-pts-mult">
                  ×2
                </span>
              </div>
              <div v-else class="at-scorebar tabular-nums">
                <span class="at-price-main">{{ fmtPkPrice(player.price) }}</span>
                <span
                  class="at-delta"
                  :class="{
                    'd-up': (player.price_delta || 0) > 0,
                    'd-down': (player.price_delta || 0) < 0,
                  }"
                >
                  {{ fmtPkDelta(player.price_delta) }}
                </span>
              </div>
            </template>

            <template v-else>
              <div class="empty-slot-inner">
                <span class="empty-plus">+</span>
                <span class="empty-label">{{ t('fantasyPk.emptySlotShort') }}</span>
              </div>
            </template>
          </div>
        </div>

        <!-- BENCH DIVIDER -->
        <div class="arena-divider">
          <span class="arena-divider-pill tabular-nums">
            <span class="rb-dot dot-bench" aria-hidden="true"></span>
            <template v-if="pointsMode">
              {{ t('fantasyPk.benchPriorityLabel') }} · {{ benchPointsSum }} {{ t('common.pts') }}
            </template>
            <template v-else>
              {{ t('fantasyPk.benchPriorityLabel') }} · {{ fmtPkPrice(benchValue) }} {{ t('fantasyPk.mlnUnit') }}
            </template>
          </span>
        </div>

        <!-- BENCH ROW (4) WITH CLEAR 1 -> 4 PRIORITY ORDER -->
        <div class="arena-row arena-bench-row">
          <div
            v-for="(player, idx) in bench"
            :key="`pk-b-${idx}-${player?.fis_code ?? 'empty'}`"
            class="bench-slot-col"
          >
            <div
              role="button"
              tabindex="0"
              class="arena-tile is-bench"
              :class="{
                'is-empty': !player,
                'is-draggable': !isLocked && Boolean(player),
                'is-full-active': activeBonus === 'FULL_SQUAD' && player,
                'is-subbed-in': pointsMode && Boolean(player && getAutoSubForBench(player.fis_code)),
                'is-swap-target': isSwapTarget('bench', idx),
                'is-swap-source': pendingSwapFrom?.zone === 'bench' && pendingSwapFrom.index === idx,
                'is-drag-pressing': isDragPressing('bench', idx),
                'is-drag-source': isDragSource('bench', idx),
                'is-drag-over': isDragOver('bench', idx),
              }"
              :data-pk-slot="`bench:${idx}`"
              :title="player ? player.full_name : t('fantasyPk.emptySlotAdd')"
              @pointerdown="handleTilePointerDown($event, 'bench', idx, player)"
              @contextmenu="dragState?.active && $event.preventDefault()"
              @click="handleTileClick('bench', idx, player)"
              @keydown.enter.self="handleTileClick('bench', idx, player)"
              @keydown.space.self.prevent="handleTileClick('bench', idx, player)"
            >
              <template v-if="player">
                <div class="at-top">
                  <div class="at-flag-wrap">
                    <span class="bench-order-pill" :title="t('fantasyPk.benchOrderTooltip', { n: idx + 1 })">
                      {{ idx + 1 }}
                    </span>
                    <CountryFlag v-if="player.country_code" :code="player.country_code" size="xs" />
                  </div>
                  <div class="at-top-right">
                    <span
                      v-if="startListFound"
                      class="at-startlist-dot"
                      :class="player.on_start_list ? 'sl-yes' : 'sl-no'"
                      :title="player.on_start_list ? t('fantasyPk.onStartListYes') : t('fantasyPk.onStartListNo')"
                    ></span>
                    <button
                      v-if="!isLocked"
                      type="button"
                      class="at-remove-btn"
                      :title="t('fantasyPk.removeFromSquadTooltip')"
                      :aria-label="`${t('fantasyPk.removeFromSquadTooltip')}: ${player.full_name}`"
                      @pointerdown.stop
                      @click.stop="emit('remove-slot', { zone: 'bench', index: idx })"
                    >
                      ×
                    </button>
                  </div>
                </div>

                <div class="at-bib-wrap" aria-hidden="true">
                  <JumperBibGraphic
                    :initials="getPlayerInitials(player.full_name)"
                    :country-code="player.country_code"
                  />
                </div>

                <div class="at-nameplate">
                  <span class="at-name">{{ formatShortSurname(player.full_name) }}</span>
                </div>

                <div v-if="pointsMode" class="at-scorebar is-points tabular-nums">
                  <span
                    class="at-pts-main"
                    :class="{ 'is-zero': getDisplayGwPoints(player, 'bench') === 0 }"
                  >
                    {{ getDisplayGwPoints(player, 'bench') }} {{ t('common.pts') }}
                  </span>
                  <span
                    v-if="getAutoSubForBench(player.fis_code)"
                    class="at-sub-badge in"
                    :title="t('fantasyPk.pointsSubInHint', { name: getPlayerNameByFis(getAutoSubForBench(player.fis_code)!.out_fis) })"
                  >
                    🔄 IN
                  </span>
                </div>
                <div v-else class="at-scorebar tabular-nums">
                  <span class="at-price-main">{{ fmtPkPrice(player.price) }}</span>
                  <span
                    class="at-delta"
                    :class="{
                      'd-up': (player.price_delta || 0) > 0,
                      'd-down': (player.price_delta || 0) < 0,
                    }"
                  >
                    {{ fmtPkDelta(player.price_delta) }}
                  </span>
                </div>
              </template>

              <template v-else>
                <div class="empty-slot-inner">
                  <span class="bench-order-pill is-empty-num">{{ idx + 1 }}</span>
                  <span class="empty-plus">+</span>
                </div>
              </template>
            </div>

            <div v-if="!isLocked && player" class="bench-reorder-bar">
              <button
                type="button"
                class="br-btn"
                :disabled="idx === 0"
                :title="t('fantasyPk.benchMoveLeft')"
                @click.stop="emit('move-bench', { index: idx, direction: -1 })"
              >
                ‹
              </button>
              <span class="br-num">{{ idx + 1 }}</span>
              <button
                type="button"
                class="br-btn"
                :disabled="idx === bench.length - 1"
                :title="t('fantasyPk.benchMoveRight')"
                @click.stop="emit('move-bench', { index: idx, direction: 1 })"
              >
                ›
              </button>
            </div>
          </div>
        </div>

        <p class="arena-hint">
          {{
            pointsMode
              ? t('fantasyPk.pointsArenaHint')
              : isLocked
                ? t('fantasyPk.arenaLockedHint')
                : t('fantasyPk.arenaTapHint')
          }}
        </p>
      </div>
    </div>

    <!-- Floating drag ghost following cursor / finger -->
    <Teleport to="body">
      <div
        v-if="dragState?.active"
        class="pk-drag-ghost"
        :class="dragState.source.zone === 'starter' ? 'is-starter' : 'is-bench'"
        :style="dragGhostStyle"
        aria-hidden="true"
      >
        <div class="at-top">
          <div class="at-flag-wrap">
            <CountryFlag v-if="dragState.athlete.country_code" :code="dragState.athlete.country_code" size="xs" />
          </div>
          <span
            v-if="captainFisCode === dragState.athlete.fis_code"
            class="at-cap-pill"
            :class="{ 'cap-double': activeBonus === 'CAPTAIN' }"
          >
            {{ activeBonus === 'CAPTAIN' ? 'C×2' : 'C' }}
          </span>
        </div>

        <div class="at-bib-wrap">
          <JumperBibGraphic
            :initials="getPlayerInitials(dragState.athlete.full_name)"
            :country-code="dragState.athlete.country_code"
            :is-captain="captainFisCode === dragState.athlete.fis_code"
          />
        </div>

        <div class="at-nameplate">
          <span class="at-name">{{ formatShortSurname(dragState.athlete.full_name) }}</span>
        </div>

        <div class="at-scorebar tabular-nums">
          <span class="at-price-main">{{ fmtPkPrice(dragState.athlete.price) }}</span>
          <span
            class="at-delta"
            :class="{
              'd-up': (dragState.athlete.price_delta || 0) > 0,
              'd-down': (dragState.athlete.price_delta || 0) < 0,
            }"
          >
            {{ fmtPkDelta(dragState.athlete.price_delta) }}
          </span>
        </div>
      </div>
    </Teleport>

    <!-- PLAYER ACTION MODAL -->
    <div v-if="selectedSlot && selectedAthlete" class="pk-modal-backdrop" @click.self="closeModal">
      <div class="pk-modal-sheet" role="dialog" aria-modal="true" :aria-label="selectedAthlete.full_name">
        <div class="pms-handle" aria-hidden="true"></div>
        <div class="pms-head">
          <div class="pms-id">
            <div class="pms-bib-preview" aria-hidden="true">
              <JumperBibGraphic
                :initials="getPlayerInitials(selectedAthlete.full_name)"
                :country-code="selectedAthlete.country_code"
                :is-captain="selectedSlot.zone === 'starter' && captainFisCode === selectedAthlete.fis_code"
              />
            </div>
            <div>
              <div class="pms-name-row">
                <CountryFlag v-if="selectedAthlete.country_code" :code="selectedAthlete.country_code" size="sm" />
                <h3>{{ selectedAthlete.full_name }}</h3>
              </div>
              <span class="pms-sub">
                {{
                  selectedSlot.zone === 'starter'
                    ? t('fantasyPk.startersTitle')
                    : t('fantasyPk.benchOrderTooltip', { n: selectedSlot.index + 1 })
                }}
                · {{ fmtPkPrice(selectedAthlete.price) }} {{ t('fantasyPk.mlnUnit') }}
                <span
                  v-if="selectedAthlete.price_delta"
                  :class="selectedAthlete.price_delta > 0 ? 'txt-up' : 'txt-down'"
                >
                  ({{ fmtPkDelta(selectedAthlete.price_delta) }})
                </span>
              </span>
            </div>
          </div>
          <button type="button" class="pms-close" :aria-label="t('common.close')" @click="closeModal">
            <AppIcon name="x" :size="18" />
          </button>
        </div>

        <div v-if="pointsMode" class="pms-points-box tabular-nums">
          <div class="pms-pts-row">
            <span>{{ t('fantasyPk.pointsModalScoredLabel') }}</span>
            <strong>
              {{ getDisplayGwPoints(selectedAthlete, selectedSlot.zone) }} {{ t('common.pts') }}
              <template v-if="isCaptainDoubleTile(selectedAthlete, selectedSlot.zone)">
                ({{ getRawGwPoints(selectedAthlete) }} × 2)
              </template>
            </strong>
          </div>
          <div v-if="selectedSlot.zone === 'bench' && getAutoSubForBench(selectedAthlete.fis_code)" class="pms-sub-note is-in">
            🔄 {{
              t('fantasyPk.pointsAutoSubInLine', {
                inName: formatShortSurname(selectedAthlete.full_name),
                outName: getPlayerNameByFis(getAutoSubForBench(selectedAthlete.fis_code)!.out_fis),
                pts: getAutoSubForBench(selectedAthlete.fis_code)!.pts,
              })
            }}
          </div>
          <div v-else-if="selectedSlot.zone === 'starter' && getAutoSubForStarter(selectedAthlete.fis_code)" class="pms-sub-note is-out">
            {{
              t('fantasyPk.pointsSubOutHint', {
                name: getPlayerNameByFis(getAutoSubForStarter(selectedAthlete.fis_code)!.in_fis),
              })
            }}
          </div>
        </div>

        <div class="pms-section">
          <span class="pms-section-title">{{ t('fantasyPk.modalFormTitle') }}</span>
          <div v-if="selectedFormRows.length > 0" class="pms-form-tiers">
            <div v-for="row in selectedFormRows" :key="row.key" class="pms-form-row">
              <span class="pms-form-label">{{ row.label }}</span>
              <FormStrip :items="row.items" :max="5" />
            </div>
          </div>
          <span v-else class="pms-empty-note">—</span>
        </div>

        <div class="pms-section">
          <span class="pms-section-title">{{ t('fantasyPk.modalPriceHistoryTitle') }}</span>
          <div v-if="selectedRecentPriceHistory.length > 0" class="pms-price-hist-list">
            <div
              v-for="(entry, hIdx) in selectedRecentPriceHistory"
              :key="`${entry.date || ''}-${hIdx}`"
              class="pms-ph-row tabular-nums"
            >
              <span class="pms-ph-left">
                <span class="pms-ph-date">{{ formatShortHistDate(entry.date) }}</span>
                <span class="pms-ph-sep">·</span>
                <span class="pms-ph-place">
                  {{ entry.event_place || (entry.source === 'seed' ? t('athleteDetail.pkPriceHistory.seedLabel') : 'PK') }}
                </span>
                <template v-if="entry.actual_pts != null">
                  <span class="pms-ph-sep">·</span>
                  <span class="pms-ph-pts">{{ entry.actual_pts }} {{ t('common.pts') }}</span>
                </template>
              </span>
              <span class="pms-ph-right">
                <strong>{{ fmtPkPrice(entry.price) }}</strong>
                <span
                  class="pms-ph-delta"
                  :class="{
                    'txt-up': entry.delta > 0,
                    'txt-down': entry.delta < 0,
                  }"
                >
                  ({{ fmtPkDelta(entry.delta) }})
                </span>
              </span>
            </div>
          </div>
          <span v-else class="pms-empty-note">—</span>
        </div>

        <div v-if="startListFound" class="pms-sl-status" :class="selectedAthlete.on_start_list ? 'sl-ok' : 'sl-miss'">
          <AppIcon :name="selectedAthlete.on_start_list ? 'info' : 'clock'" :size="14" />
          <span>
            {{ selectedAthlete.on_start_list ? t('fantasyPk.onStartListYes') : t('fantasyPk.onStartListNo') }}
          </span>
        </div>

        <div v-if="!isLocked" class="pms-actions-grid">
          <button
            v-if="selectedSlot.zone === 'starter' && captainFisCode !== selectedAthlete.fis_code"
            type="button"
            class="pms-btn pms-btn-amber"
            @click="handleSetCaptain"
          >
            <AppIcon name="trophy" :size="15" />
            <span>{{ t('fantasyPk.makeCaptainBtn') }}</span>
          </button>

          <button type="button" class="pms-btn pms-btn-primary" @click="startSwapFromModal">
            <AppIcon name="refresh" :size="15" />
            <span>
              {{
                selectedSlot.zone === 'starter'
                  ? t('fantasyPk.moveToBenchBtn')
                  : t('fantasyPk.moveToStartersBtn')
              }}
            </span>
          </button>

          <button type="button" class="pms-btn pms-btn-ghost" @click="handleReplaceFromModal">
            <AppIcon name="users" :size="15" />
            <span>{{ t('fantasyPk.replaceFromMarketBtn') }}</span>
          </button>

          <button type="button" class="pms-btn pms-btn-danger" @click="handleRemoveFromModal">
            <AppIcon name="x" :size="15" />
            <span>{{ t('fantasyPk.removeSlotBtn') }}</span>
          </button>
        </div>

        <div class="pms-footer">
          <RouterLink
            :to="{ path: `/athletes/${selectedAthlete.fis_code}`, query: { tab: 'prices' } }"
            class="pms-profile-link"
            @click="closeModal"
          >
            <AppIcon name="external-link" :size="14" />
            <span>{{ t('fantasyPk.openPriceChartProfileBtn') }}</span>
          </RouterLink>
          <button type="button" class="pms-cancel-btn" @click="closeModal">
            {{ t('common.close') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pk-arena-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.swap-hint-banner {
  max-width: 820px;
  width: 100%;
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 12px;
  border-radius: 10px;
  background: var(--color-primary-soft);
  border: 1px solid rgba(2, 132, 199, 0.35);
  color: var(--color-text);
  font-size: 0.8rem;
  font-weight: 700;
}

.swap-cancel-btn {
  padding: 4px 10px;
  border-radius: 7px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text-secondary);
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
}

.hill-arena {
  position: relative;
  overflow: hidden;
  border-radius: 12px;
  background: linear-gradient(180deg, #071124 0%, #0d1d3a 52%, #11274a 100%);
  border: 1px solid rgba(56, 189, 248, 0.25);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), var(--shadow-md);
  color: #f8fafc;
}

.hill-arena.is-full-squad {
  border-color: rgba(250, 204, 21, 0.55);
  box-shadow: inset 0 1px 0 rgba(254, 240, 138, 0.16), var(--shadow-md);
}

.hill-arena-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.arena-layer {
  position: relative;
  z-index: 1;
  isolation: isolate;
  padding: 14px 12px 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.arena-zone-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.az-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.72rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #cbd5e1;
  flex-wrap: wrap;
}

.az-bonus-tag {
  font-size: 0.62rem;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(250, 204, 21, 0.22);
  border: 1px solid rgba(250, 204, 21, 0.5);
  color: #fef08a;
  letter-spacing: 0.03em;
}

.az-sum {
  font-size: 0.76rem;
  font-weight: 800;
  color: #7dd3fc;
}

.rb-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.dot-starter {
  background: #38bdf8;
}

.dot-bench {
  background: #94a3b8;
}

.arena-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.bench-slot-col {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  height: 100%;
}

.arena-tile {
  position: relative;
  z-index: 2;
  box-sizing: border-box;
  appearance: none;
  width: 100%;
  border: 1px solid rgba(148, 163, 184, 0.24);
  border-radius: 12px;
  background: rgba(15, 23, 42, 0.78);
  padding: 8px 6px 7px;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
  color: #f8fafc;
  cursor: pointer;
  min-width: 0;
  text-align: center;
  transition: transform 0.14s ease, border-color 0.14s ease, background-color 0.14s ease;
}

.arena-tile:hover {
  transform: translateY(-2px);
  border-color: #38bdf8;
  background: rgba(15, 23, 42, 0.84);
}

.arena-tile.is-starter {
  border-top: 2px solid #38bdf8;
}

.arena-tile.is-bench {
  background: rgba(15, 23, 42, 0.62);
  border-color: rgba(148, 163, 184, 0.24);
}

.arena-tile.is-bench.is-full-active {
  border-color: rgba(250, 204, 21, 0.55);
  background: rgba(15, 23, 42, 0.68);
}

.arena-tile.is-bench.is-subbed-in {
  border-color: rgba(34, 197, 94, 0.72);
  background: rgba(20, 83, 45, 0.42);
  box-shadow: 0 0 0 1px rgba(34, 197, 94, 0.35);
}

.arena-tile.is-starter.is-subbed-out {
  opacity: 0.72;
  border-color: rgba(244, 63, 94, 0.55);
}

.arena-tile.is-empty {
  border: 1.5px dashed rgba(125, 211, 252, 0.4);
  background: rgba(15, 23, 42, 0.35);
  min-height: 118px;
  justify-content: center;
}

.arena-tile.is-swap-target {
  border-color: #22c55e;
  box-shadow: 0 0 0 2px rgba(34, 197, 94, 0.45);
}

.arena-tile.is-swap-source {
  border-color: #facc15;
  box-shadow: 0 0 0 2px rgba(250, 204, 21, 0.45);
}

.hill-arena.is-dragging-active,
.hill-arena.is-dragging-active * {
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}

.arena-tile.is-draggable {
  cursor: grab;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: pan-y;
}

.arena-tile.is-draggable:active {
  cursor: grabbing;
}

.arena-tile.is-drag-pressing {
  transform: scale(1.04) translateY(-2px);
  border-color: #38bdf8;
  box-shadow: 0 8px 20px rgba(14, 165, 233, 0.35);
}

.arena-tile.is-drag-source {
  opacity: 0.32;
  border-style: dashed;
  border-color: #7dd3fc;
  transform: scale(0.96);
}

.arena-tile.is-drag-over {
  border-color: #22c55e;
  background: rgba(20, 83, 45, 0.55);
  box-shadow: 0 0 0 2px rgba(34, 197, 94, 0.65), 0 0 18px rgba(34, 197, 94, 0.35);
  transform: scale(1.03);
}

.pk-drag-ghost {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 1200;
  width: 112px;
  pointer-events: none;
  border: 1.5px solid #38bdf8;
  border-radius: 12px;
  background: rgba(15, 23, 42, 0.94);
  padding: 7px 6px 6px;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 5px;
  color: #f8fafc;
  text-align: center;
  box-shadow: 0 18px 36px rgba(2, 6, 23, 0.65), 0 0 0 1px rgba(56, 189, 248, 0.35);
  will-change: transform;
}

.pk-drag-ghost.is-starter {
  border-top: 2.5px solid #38bdf8;
}

.pk-drag-ghost.is-bench {
  border-color: #7dd3fc;
}

.pk-drag-ghost .at-bib-wrap {
  height: 44px;
}

.pk-drag-ghost :deep(.at-suit-svg) {
  width: 52px;
  height: 44px;
}

.pk-drag-ghost .at-name {
  font-size: 0.72rem;
}

.empty-slot-inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  color: #94a3b8;
}

.empty-plus {
  font-size: 1.35rem;
  font-weight: 700;
  color: #7dd3fc;
  line-height: 1;
}

.empty-label {
  font-size: 0.66rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.at-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  min-height: 16px;
}

.at-flag-wrap {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.at-top-right {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.at-remove-btn {
  width: 17px;
  height: 17px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.32);
  background: rgba(15, 23, 42, 0.72);
  color: #cbd5e1;
  font-size: 0.78rem;
  font-weight: 800;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0.78;
  transition: opacity 0.14s ease, background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.at-remove-btn:hover {
  opacity: 1;
  background: rgba(220, 38, 38, 0.88);
  border-color: rgba(252, 165, 165, 0.75);
  color: #ffffff;
}

.bench-order-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 17px;
  height: 17px;
  border-radius: 5px;
  background: rgba(56, 189, 248, 0.25);
  border: 1px solid rgba(56, 189, 248, 0.5);
  color: #e0f2fe;
  font-size: 0.65rem;
  font-weight: 900;
  line-height: 1;
}

.bench-order-pill.is-empty-num {
  opacity: 0.7;
}

.at-startlist-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}

.at-startlist-dot.sl-yes {
  background: #22c55e;
}

.at-startlist-dot.sl-no {
  background: #f59e0b;
}

.at-cap-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 17px;
  height: 17px;
  padding: 0 3px;
  border-radius: 999px;
  background: #d97706;
  color: #ffffff;
  font-size: 0.6rem;
  font-weight: 900;
  flex-shrink: 0;
}

.at-cap-pill.cap-double {
  background: linear-gradient(135deg, #f59e0b, #ea580c);
  box-shadow: 0 0 8px rgba(245, 158, 11, 0.6);
}

.at-bib-wrap {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 48px;
}

.arena-tile.is-bench .at-bib-wrap {
  opacity: 0.9;
}

.at-bib-wrap :deep(.at-suit-svg) {
  width: 58px;
  height: 48px;
}

.at-nameplate {
  background: #f8fafc;
  color: #0f172a;
  border-radius: 6px;
  padding: 3px 4px;
  min-width: 0;
}

.at-name {
  display: block;
  font-size: 0.78rem;
  font-weight: 800;
  line-height: 1.2;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.at-scorebar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 3px;
  background: rgba(2, 6, 23, 0.46);
  border-radius: 5px;
  padding: 2px 5px;
  font-size: 0.68rem;
}

.at-price-main {
  font-weight: 800;
  color: #f8fafc;
}

.at-delta {
  font-weight: 700;
  font-size: 0.62rem;
  color: #94a3b8;
}

.at-delta.d-up {
  color: #86efac;
}

.at-delta.d-down {
  color: #fda4af;
}

.at-scorebar.is-points {
  justify-content: center;
  gap: 4px;
}

.at-pts-main {
  font-weight: 800;
  color: #7dd3fc;
}

.at-pts-main.is-zero {
  color: #94a3b8;
}

.at-pts-main.is-cap-double {
  color: #fde047;
}

.at-pts-mult {
  font-size: 0.6rem;
  font-weight: 900;
  padding: 0 4px;
  border-radius: 4px;
  background: rgba(245, 158, 11, 0.3);
  color: #fef08a;
}

.at-sub-badge {
  font-size: 0.56rem;
  font-weight: 900;
  padding: 1px 4px;
  border-radius: 4px;
  line-height: 1.1;
}

.at-sub-badge.in {
  background: rgba(34, 197, 94, 0.25);
  color: #86efac;
  border: 1px solid rgba(34, 197, 94, 0.5);
}

.at-sub-badge.out {
  background: rgba(244, 63, 94, 0.22);
  color: #fda4af;
  border: 1px solid rgba(244, 63, 94, 0.45);
}

.pms-points-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 11px;
  border-radius: 10px;
  background: var(--color-primary-soft);
  border: 1px solid rgba(2, 132, 199, 0.28);
}

.pms-pts-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.84rem;
}

.pms-sub-note {
  font-size: 0.76rem;
  font-weight: 700;
}

.pms-sub-note.is-in {
  color: var(--color-success-text);
}

.pms-sub-note.is-out {
  color: var(--color-danger-text);
}

.bench-reorder-bar {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
}

.br-btn {
  width: 22px;
  height: 19px;
  padding: 0;
  border-radius: 5px;
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: rgba(15, 23, 42, 0.65);
  color: #e2e8f0;
  font-size: 0.85rem;
  font-weight: 800;
  line-height: 1;
  cursor: pointer;
}

.br-btn:disabled {
  opacity: 0.32;
  cursor: not-allowed;
}

.br-btn:hover:not(:disabled) {
  border-color: #38bdf8;
  color: #7dd3fc;
}

.br-num {
  font-size: 0.66rem;
  font-weight: 800;
  color: #cbd5e1;
  min-width: 12px;
  text-align: center;
}

.arena-divider {
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 2px 0;
}

.arena-divider-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid rgba(148, 163, 184, 0.25);
  color: #cbd5e1;
  font-size: 0.66rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.arena-hint {
  margin: 0;
  text-align: center;
  font-size: 0.7rem;
  color: #94a3b8;
}

/* Modal / bottom sheet */
.pk-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: rgba(2, 6, 23, 0.62);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.pk-modal-sheet {
  width: 100%;
  max-width: 460px;
  max-height: 88vh;
  overflow-y: auto;
  background: var(--color-surface);
  color: var(--color-text);
  border: 1px solid var(--color-border);
  border-radius: 16px;
  padding: 16px 18px 18px;
  box-shadow: var(--shadow-elevated);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.pms-handle {
  display: none;
  width: 40px;
  height: 4px;
  border-radius: 999px;
  background: var(--color-border-strong);
  margin: -6px auto 2px;
}

.pms-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.pms-id {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.pms-bib-preview {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.pms-bib-preview :deep(.at-suit-svg) {
  width: 60px;
  height: 50px;
}

.pms-name-row {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.pms-id h3 {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 800;
}

.pms-sub {
  font-size: 0.78rem;
  color: var(--color-text-muted);
  font-weight: 600;
}

.txt-up {
  color: var(--color-success-text);
}

.txt-down {
  color: var(--color-danger-text);
}

.pms-close {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.pms-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pms-section-title {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--color-text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.pms-empty-note {
  font-size: 0.82rem;
  color: var(--color-text-muted);
}

.pms-form-tiers {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pms-form-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 10px;
  border-radius: 9px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
}

.pms-form-label {
  font-size: 0.74rem;
  font-weight: 800;
  color: var(--color-text-secondary);
  white-space: nowrap;
}

.pms-price-hist-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.pms-ph-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 9px;
  border-radius: 8px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  font-size: 0.76rem;
  color: var(--color-text);
}

.pms-ph-left {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  flex-wrap: wrap;
}

.pms-ph-date,
.pms-ph-sep,
.pms-ph-pts {
  color: var(--color-text-muted);
}

.pms-ph-place {
  font-weight: 600;
  color: var(--color-text);
}

.pms-ph-right {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
  flex-shrink: 0;
}

.pms-ph-delta {
  font-weight: 700;
  color: var(--color-text-muted);
}

.pms-sl-status {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border-radius: 8px;
  font-size: 0.78rem;
  font-weight: 600;
}

.pms-sl-status.sl-ok {
  background: rgba(34, 197, 94, 0.12);
  color: #15803d;
}

.pms-sl-status.sl-miss {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

:root[data-theme='dark'] .pms-sl-status.sl-ok {
  color: #86efac;
}

.pms-actions-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.pms-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 9px 10px;
  border-radius: 9px;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
  border: 1px solid transparent;
}

.pms-btn-amber {
  background: #d97706;
  color: #ffffff;
}

.pms-btn-primary {
  background: var(--color-primary);
  color: #ffffff;
}

.pms-btn-ghost {
  background: var(--color-surface-subtle);
  color: var(--color-text);
  border-color: var(--color-border-strong);
}

.pms-btn-danger {
  background: rgba(220, 38, 38, 0.1);
  color: var(--color-danger);
  border-color: rgba(220, 38, 38, 0.3);
}

.pms-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--color-border);
}

.pms-profile-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--color-primary);
}

.pms-cancel-btn {
  padding: 7px 14px;
  border-radius: 8px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface-subtle);
  color: var(--color-text);
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
}

@media (min-width: 768px) {
  .hill-arena {
    max-width: 820px;
    width: 100%;
    margin: 0 auto;
  }

  .arena-layer {
    padding: 16px 16px 12px;
    gap: 11px;
  }

  .arena-row {
    gap: 10px;
  }

  .arena-tile {
    padding: 9px 7px 8px;
    gap: 7px;
  }

  .arena-tile.is-empty {
    min-height: 140px;
  }

  .at-bib-wrap {
    height: 54px;
  }

  .at-bib-wrap :deep(.at-suit-svg) {
    width: 64px;
    height: 54px;
  }

  .at-nameplate {
    padding: 3px 5px;
  }

  .at-name {
    font-size: 0.8rem;
  }

  .at-scorebar {
    padding: 3px 6px;
    font-size: 0.72rem;
  }

  .at-delta {
    font-size: 0.65rem;
  }
}

@media (max-width: 560px) {
  .arena-layer {
    padding: 10px 5px 8px;
    gap: 7px;
  }

  .arena-row {
    gap: 4px;
  }

  .arena-tile {
    padding: 5px 3px 5px;
    gap: 4px;
    border-radius: 9px;
    -webkit-backface-visibility: hidden;
    backface-visibility: hidden;
  }

  .arena-tile.is-bench {
    flex: 1 1 auto;
    background: rgba(15, 23, 42, 0.72);
  }

  .arena-tile.is-empty {
    min-height: 102px;
  }

  .at-bib-wrap {
    height: 38px;
  }

  .at-top-right {
    gap: 2px;
  }

  .at-remove-btn {
    width: 15px;
    height: 15px;
    font-size: 0.7rem;
  }

  .at-bib-wrap :deep(.at-suit-svg) {
    width: 46px;
    height: 38px;
  }

  .at-nameplate {
    padding: 2px;
    border-radius: 5px;
  }

  .at-name {
    font-size: 0.63rem;
    letter-spacing: -0.02em;
  }

  .at-scorebar {
    padding: 2px 3px;
    font-size: 0.62rem;
  }

  .at-delta {
    font-size: 0.56rem;
  }

  .bench-reorder-bar {
    gap: 2px;
  }

  .br-btn {
    width: 20px;
    height: 18px;
    font-size: 0.78rem;
  }

  .pk-modal-backdrop {
    align-items: flex-end;
    padding: 0;
  }

  .pk-modal-sheet {
    border-radius: 20px 20px 0 0;
    padding-bottom: calc(18px + env(safe-area-inset-bottom, 0px));
  }

  .pms-handle {
    display: block;
  }
}
</style>
