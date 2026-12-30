<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { useI18n } from '@/i18n'
import AppIcon from '@/components/AppIcon.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import {
  normalizeFisCode,
  normalizeKoName,
  type TcsKoJumper,
  type TcsKoPairLookup,
} from '@/composables/useTcsKoPairings'

export interface TcsKoSessionJumperResult {
  state: 'waiting' | 'on_bar' | 'next' | 'jumped' | 'status' | 'none'
  rank?: number | null
  distance?: number | null
  duelPoints?: number | null
  totalPoints?: number | null
  statusLabel?: string | null
  eliminated?: boolean
}

export interface TcsKoPopoverAnchor {
  top: number
  left: number
  bottom: number
  right: number
  width: number
  height: number
}

export interface TcsKoSessionTab {
  key: string
  label: string
}

const props = withDefaults(
  defineProps<{
    open: boolean
    pairLookup: TcsKoPairLookup | null
    anchorRect?: TcsKoPopoverAnchor | null
    sessionContextLabel: string
    duelRoundLabel?: string
    resolveJumperResult: (jumper: TcsKoJumper) => TcsKoSessionJumperResult
    sessionTabs?: TcsKoSessionTab[]
    activeSessionTab?: string
    canOpenModal?: boolean
  }>(),
  {
    anchorRect: null,
    duelRoundLabel: '',
    sessionTabs: () => [],
    activeSessionTab: '',
    canOpenModal: true,
  },
)

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'open-full-modal'): void
  (e: 'select-session-tab', key: string): void
}>()

const { t } = useI18n()

const popoverRef = ref<HTMLElement | null>(null)
const desktopCoords = ref<{ top: number; left: number } | null>(null)

const isMobileViewport = () =>
  typeof window !== 'undefined' && window.innerWidth <= 640

const updatePosition = () => {
  if (!props.open || isMobileViewport() || !props.anchorRect) {
    desktopCoords.value = null
    return
  }
  const vw = window.innerWidth
  const vh = window.innerHeight
  const popEl = popoverRef.value
  const popW = popEl?.offsetWidth || 344
  const popH = popEl?.offsetHeight || 240
  const margin = 10

  let left = props.anchorRect.left
  if (left + popW > vw - margin) {
    left = Math.max(margin, props.anchorRect.right - popW)
  }
  if (left + popW > vw - margin) {
    left = Math.max(margin, vw - popW - margin)
  }
  left = Math.max(margin, left)

  let top = props.anchorRect.bottom + 8
  if (top + popH > vh - margin) {
    const aboveTop = props.anchorRect.top - popH - 8
    top = aboveTop >= margin ? aboveTop : Math.max(margin, vh - popH - margin)
  }

  desktopCoords.value = { top: Math.round(top), left: Math.round(left) }
}

const popoverStyle = computed(() => {
  if (!desktopCoords.value) return undefined
  return {
    top: `${desktopCoords.value.top}px`,
    left: `${desktopCoords.value.left}px`,
  }
})

const handleKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && props.open) {
    emit('close')
  }
}

const handlePointerDown = (e: PointerEvent) => {
  if (!props.open) return
  const target = e.target as HTMLElement | null
  if (!target) return
  if (popoverRef.value?.contains(target)) return
  if (target.closest('[data-ko-pair-trigger="true"]')) return
  emit('close')
}

const handleViewportResize = () => {
  if (props.open) updatePosition()
}

watch(
  () => [props.open, props.anchorRect, props.pairLookup?.pairNumber, props.activeSessionTab] as const,
  async ([isOpen]) => {
    if (isOpen) {
      await nextTick()
      updatePosition()
    } else {
      desktopCoords.value = null
    }
  },
  { immediate: true },
)

watch(
  () => props.open,
  (isOpen) => {
    if (typeof window === 'undefined') return
    if (isOpen) {
      window.addEventListener('keydown', handleKeydown)
      document.addEventListener('pointerdown', handlePointerDown, true)
      window.addEventListener('resize', handleViewportResize)
    } else {
      window.removeEventListener('keydown', handleKeydown)
      document.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('resize', handleViewportResize)
    }
  },
  { immediate: true },
)

onUnmounted(() => {
  if (typeof window === 'undefined') return
  window.removeEventListener('keydown', handleKeydown)
  document.removeEventListener('pointerdown', handlePointerDown, true)
  window.removeEventListener('resize', handleViewportResize)
})

const getKoSlot = (j: TcsKoJumper): number => j.ko_seed ?? j.qua_rank

const isSameJumper = (a: TcsKoJumper, b: TcsKoJumper): boolean => {
  const fca = normalizeFisCode(a.fis_code)
  const fcb = normalizeFisCode(b.fis_code)
  if (fca && fcb) return fca === fcb
  return normalizeKoName(a.name) === normalizeKoName(b.name)
}

const shortDisplayName = (name?: string | null): string => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean)
  if (parts.length <= 1) return parts[0] || ''
  const upperParts = parts.filter((p) => p === p.toUpperCase() && /[A-ZĄĆĘŁŃÓŚŹŻÄÖÜ]/.test(p))
  return upperParts.length > 0 ? upperParts.join(' ') : parts[0] || String(name || '')
}

const pairRows = computed(() => {
  const lookup = props.pairLookup
  if (!lookup) return []
  const { pair, self } = lookup
  const cRes = props.resolveJumperResult(pair.challenger)
  const fRes = props.resolveJumperResult(pair.favorite)

  const cPts = cRes.duelPoints
  const fPts = fRes.duelPoints
  let leaderRole: 'challenger' | 'favorite' | 'tie' | null = null
  if (cPts != null && fPts != null) {
    if (Math.abs(cPts - fPts) < 0.05) {
      leaderRole = 'tie'
    } else {
      leaderRole = cPts > fPts ? 'challenger' : 'favorite'
    }
  } else if (cRes.state === 'jumped' && fRes.state === 'status') {
    leaderRole = 'challenger'
  } else if (fRes.state === 'jumped' && cRes.state === 'status') {
    leaderRole = 'favorite'
  }

  return [
    {
      role: 'challenger' as const,
      jumper: pair.challenger,
      result: cRes,
      isClicked: isSameJumper(pair.challenger, self),
      isLeader: leaderRole === 'challenger',
    },
    {
      role: 'favorite' as const,
      jumper: pair.favorite,
      result: fRes,
      isClicked: isSameJumper(pair.favorite, self),
      isLeader: leaderRole === 'favorite',
    },
  ]
})

const duelAdvantageInfo = computed(() => {
  const rows = pairRows.value
  if (rows.length !== 2) return null
  const c = rows[0]!
  const f = rows[1]!
  const cPts = c.result.duelPoints
  const fPts = f.result.duelPoints
  if (cPts == null || fPts == null) return null

  const round = props.duelRoundLabel || props.sessionContextLabel
  const diff = Math.abs(cPts - fPts)
  if (diff < 0.05) {
    return {
      isTie: true,
      text: t('sessions.koPairTieLabel', { round }),
    }
  }
  const leader = cPts > fPts ? c.jumper : f.jumper
  return {
    isTie: false,
    text: t('sessions.koPairLeadLabel', {
      round,
      name: shortDisplayName(leader.name),
      diff: diff.toFixed(1),
    }),
  }
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open && pairLookup"
      ref="popoverRef"
      class="ko-pair-popover"
      :class="{ 'is-close': pairLookup.pair.is_close_duel }"
      :style="popoverStyle"
      role="dialog"
      aria-modal="false"
      :aria-label="t('sessions.koPairPopoverTitle', { num: pairLookup.pairNumber })"
    >
      <div class="kpp-header">
        <div class="kpp-title-block">
          <div class="kpp-title-row">
            <AppIcon name="swords" :size="14" class="kpp-sword-ico" />
            <strong class="kpp-title">
              {{ t('sessions.koPairPopoverTitle', { num: pairLookup.pairNumber }) }}
            </strong>
            <span class="kpp-context-pill">{{ sessionContextLabel }}</span>
          </div>
          <div class="kpp-sub-row">
            <span>
              {{
                t('sessions.koPairQuaLine', {
                  r1: getKoSlot(pairLookup.pair.challenger),
                  r2: getKoSlot(pairLookup.pair.favorite),
                })
              }}
            </span>
            <span
              v-if="pairLookup.pair.qua_pts_gap != null"
              class="kpp-qua-gap"
              :class="{ close: pairLookup.pair.is_close_duel }"
              :title="pairLookup.pair.is_close_duel ? t('sessions.koCloseDuelBadge') : undefined"
            >
              Δ {{ Math.abs(pairLookup.pair.qua_pts_gap).toFixed(1) }} {{ t('common.pts') }}
            </span>
          </div>
        </div>
        <button
          type="button"
          class="kpp-close-btn"
          :aria-label="t('common.close')"
          @click="emit('close')"
        >
          ✕
        </button>
      </div>

      <div v-if="sessionTabs.length > 1" class="kpp-session-tabs" role="tablist">
        <button
          v-for="tab in sessionTabs"
          :key="tab.key"
          type="button"
          role="tab"
          class="kpp-tab-btn"
          :class="{ active: activeSessionTab === tab.key }"
          @click="emit('select-session-tab', tab.key)"
        >
          {{ tab.label }}
        </button>
      </div>

      <div class="kpp-duel-list">
        <div
          v-for="row in pairRows"
          :key="row.role"
          class="kpp-jumper-card"
          :class="{
            'is-clicked': row.isClicked,
            'is-leader': row.isLeader,
          }"
        >
          <div class="kpp-j-top">
            <span class="kpp-seed-badge" :class="{ fav: getKoSlot(row.jumper) <= 25 }">
              #{{ getKoSlot(row.jumper) }}
            </span>
            <CountryFlag v-if="row.jumper.country" :code="row.jumper.country" size="xs" />
            <RouterLink
              v-if="row.jumper.fis_code"
              :to="`/athletes/${row.jumper.fis_code}`"
              class="kpp-j-name is-link"
              @click="emit('close')"
            >
              {{ row.jumper.name }}
            </RouterLink>
            <span v-else class="kpp-j-name">{{ row.jumper.name }}</span>
            <span v-if="row.jumper.bib" class="kpp-j-bib font-mono">
              {{ t('sessionDetail.thBib') }} {{ row.jumper.bib }}
            </span>
          </div>

          <div class="kpp-j-result">
            <template v-if="row.result.state === 'jumped'">
              <span
                v-if="row.result.rank != null && row.result.rank > 0"
                class="kpp-rank-pill font-mono"
                :class="{
                  gold: row.result.rank === 1,
                  silver: row.result.rank === 2,
                  bronze: row.result.rank === 3,
                }"
              >
                #{{ row.result.rank }}
              </span>
              <span v-if="row.result.distance != null" class="kpp-metric-dist font-mono">
                {{ Number(row.result.distance).toFixed(1) }} m
              </span>
              <span v-if="row.result.duelPoints != null" class="kpp-metric-pts font-mono">
                {{ Number(row.result.duelPoints).toFixed(1) }} {{ t('common.pts') }}
              </span>
              <span
                v-if="
                  row.result.totalPoints != null &&
                  row.result.duelPoints != null &&
                  Math.abs(row.result.totalPoints - row.result.duelPoints) > 0.05
                "
                class="kpp-metric-total font-mono"
              >
                ({{ t('sessions.koPairTotalShort') }}: {{ Number(row.result.totalPoints).toFixed(1) }})
              </span>
              <span
                v-else-if="row.result.totalPoints != null && row.result.duelPoints == null"
                class="kpp-metric-pts font-mono"
              >
                {{ Number(row.result.totalPoints).toFixed(1) }} {{ t('common.pts') }}
              </span>
              <span v-if="row.result.eliminated" class="kpp-elim-tag">
                {{ t('sessions.koPairEliminated') }}
              </span>
            </template>

            <template v-else-if="row.result.state === 'on_bar'">
              <span class="kpp-live-pill is-onbar">
                <span class="kpp-dot" aria-hidden="true"></span>
                {{ t('live.statusOnBar') }}
              </span>
            </template>

            <template v-else-if="row.result.state === 'next'">
              <span class="kpp-live-pill is-next">{{ t('live.statusNext') }}</span>
              <span class="kpp-waiting-text">{{ t('sessions.koPairWaiting') }}</span>
            </template>

            <template v-else-if="row.result.state === 'waiting'">
              <span class="kpp-waiting-text">⏳ {{ t('sessions.koPairWaiting') }}</span>
            </template>

            <template v-else-if="row.result.state === 'status'">
              <span class="kpp-status-pill">{{ row.result.statusLabel || '—' }}</span>
            </template>

            <template v-else>
              <span class="kpp-qua-fallback font-mono">
                {{ t('sessions.koPairQuaShort', { rank: row.jumper.qua_rank }) }}
                <template v-if="row.jumper.qua_distance != null">
                  · {{ row.jumper.qua_distance.toFixed(1) }} m
                </template>
                <template v-if="row.jumper.qua_points != null">
                  · {{ row.jumper.qua_points.toFixed(1) }} {{ t('common.pts') }}
                </template>
              </span>
            </template>

            <span v-if="row.isLeader" class="kpp-lead-dot" :title="duelAdvantageInfo?.text || ''">
              ▲
            </span>
          </div>
        </div>
      </div>

      <div class="kpp-footer">
        <span
          v-if="duelAdvantageInfo"
          class="kpp-advantage"
          :class="{ 'is-tie': duelAdvantageInfo.isTie }"
        >
          {{ duelAdvantageInfo.text }}
        </span>
        <span v-else class="kpp-qua-mini">
          <template v-if="pairLookup.pair.challenger.qua_points != null && pairLookup.pair.favorite.qua_points != null">
            Q: {{ pairLookup.pair.challenger.qua_points.toFixed(1) }} / {{ pairLookup.pair.favorite.qua_points.toFixed(1) }}
          </template>
        </span>
        <button
          v-if="canOpenModal"
          type="button"
          class="kpp-all-link"
          @click="emit('open-full-modal')"
        >
          {{ t('sessions.koPairAllLink') }}
        </button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.ko-pair-popover {
  position: fixed;
  z-index: 10200;
  width: 344px;
  max-width: calc(100vw - 20px);
  background: var(--color-surface);
  color: var(--color-text);
  border: 1px solid var(--color-border-strong);
  border-radius: 12px;
  box-shadow: var(--shadow-elevated);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.ko-pair-popover.is-close {
  border-top: 3px solid var(--color-warning);
}

.kpp-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 11px 8px;
  background: var(--color-surface-subtle);
  border-bottom: 1px solid var(--color-border-subtle);
}

.kpp-title-block {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.kpp-title-row {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.kpp-sword-ico {
  color: var(--color-primary);
}

.kpp-title {
  font-size: 0.86rem;
  font-weight: 800;
  color: var(--color-text);
}

.kpp-context-pill {
  font-size: 0.68rem;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--color-primary-soft);
  color: var(--color-primary);
  white-space: nowrap;
}

.kpp-sub-row {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  font-size: 0.72rem;
  color: var(--color-text-muted);
  font-weight: 600;
}

.kpp-qua-gap {
  font-variant-numeric: tabular-nums;
}

.kpp-qua-gap.close {
  color: var(--color-warning-text);
  font-weight: 700;
}

.kpp-close-btn {
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text-secondary);
  font-size: 0.76rem;
  font-weight: 700;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.kpp-close-btn:hover {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.kpp-session-tabs {
  display: flex;
  gap: 4px;
  padding: 6px 10px 0;
  background: var(--color-surface);
}

.kpp-tab-btn {
  flex: 1 1 auto;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border-radius: 6px;
  padding: 3px 8px;
  font-size: 0.72rem;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s ease;
}

.kpp-tab-btn.active {
  background: var(--color-primary-soft);
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.kpp-duel-list {
  display: flex;
  flex-direction: column;
  padding: 8px 10px;
  gap: 6px;
}

.kpp-jumper-card {
  padding: 7px 9px;
  border-radius: 8px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.kpp-jumper-card.is-clicked {
  background: var(--color-primary-soft);
  border-color: var(--color-primary);
}

.kpp-jumper-card.is-leader:not(.is-clicked) {
  border-color: var(--color-success-border);
}

.kpp-j-top {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.kpp-seed-badge {
  font-size: 0.68rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--color-surface);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
  flex-shrink: 0;
}

.kpp-seed-badge.fav {
  color: var(--color-primary);
  border-color: var(--color-primary);
}

.kpp-j-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--color-text);
  text-decoration: none;
}

.kpp-j-name.is-link:hover {
  color: var(--color-primary);
  text-decoration: underline;
}

.kpp-j-bib {
  font-size: 0.68rem;
  color: var(--color-text-muted);
  flex-shrink: 0;
}

.kpp-j-result {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding-left: 2px;
  font-size: 0.78rem;
}

.kpp-rank-pill {
  font-size: 0.72rem;
  font-weight: 800;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--color-surface);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
}

.kpp-rank-pill.gold {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border-color: var(--color-warning-border);
}

.kpp-rank-pill.silver {
  background: var(--color-surface);
  color: var(--color-text);
  border-color: var(--color-border-strong);
}

.kpp-rank-pill.bronze {
  background: rgba(234, 88, 12, 0.16);
  color: #c2410c;
  border-color: rgba(234, 88, 12, 0.35);
}

:global(:root[data-theme='dark']) .kpp-rank-pill.bronze {
  color: #fdba74;
}

.kpp-metric-dist {
  font-weight: 700;
  color: var(--color-text);
}

.kpp-metric-pts {
  font-weight: 800;
  color: var(--color-primary);
}

.kpp-metric-total {
  font-size: 0.72rem;
  color: var(--color-text-muted);
}

.kpp-elim-tag {
  font-size: 0.66rem;
  font-weight: 700;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
}

.kpp-live-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.7rem;
  font-weight: 800;
  padding: 1px 6px;
  border-radius: 999px;
}

.kpp-live-pill.is-onbar {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
}

.kpp-live-pill.is-next {
  background: var(--color-info-soft);
  color: var(--color-info-text);
  border: 1px solid var(--color-info-border);
}

.kpp-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: currentColor;
}

.kpp-waiting-text {
  font-size: 0.75rem;
  color: var(--color-text-muted);
  font-style: italic;
}

.kpp-status-pill {
  font-size: 0.7rem;
  font-weight: 800;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
}

.kpp-qua-fallback {
  font-size: 0.74rem;
  color: var(--color-text-muted);
}

.kpp-lead-dot {
  margin-left: auto;
  font-size: 0.72rem;
  font-weight: 900;
  color: var(--color-success-text);
}

.kpp-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 11px 9px;
  border-top: 1px solid var(--color-border-subtle);
  background: var(--color-surface-subtle);
  font-size: 0.73rem;
}

.kpp-advantage {
  font-weight: 700;
  color: var(--color-success-text);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kpp-advantage.is-tie {
  color: var(--color-text-secondary);
}

.kpp-qua-mini {
  font-size: 0.72rem;
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
}

.kpp-all-link {
  border: none;
  background: transparent;
  padding: 2px 0;
  color: var(--color-primary);
  font-size: 0.75rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
}

.kpp-all-link:hover {
  text-decoration: underline;
}

@media (max-width: 640px) {
  .ko-pair-popover {
    left: 10px !important;
    right: 10px !important;
    bottom: 66px !important;
    top: auto !important;
    width: auto;
    max-width: none;
  }
}
</style>
