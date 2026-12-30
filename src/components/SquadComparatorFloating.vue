<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { useAuth } from '@/stores/auth'
import { useI18n } from '@/i18n'
import AppIcon from '@/components/AppIcon.vue'
import type { ComparisonSquadCard, EsmStatusResponse } from '@/composables/useAthletePackages'

const props = withDefaults(
  defineProps<{
    visible?: boolean
    open: boolean
    selectedAthletes: string[]
    newPackageName: string
    editingPackageId: string | null
    editingPackageName: string
    justSavedPackageId?: string | null
    esmStatus: EsmStatusResponse | null
    esmSquadScope: 'starters' | 'all'
    showEsmHighlight?: boolean
    isSyncingEsmInline: boolean
    esmActionMessage: string
    currentSelectionPrice: number
    currentSelectionPoints: number
    bestPackagePoints: number
    hasEsmTeams: boolean
    allComparisonSquads: ComparisonSquadCard[]
    getAthletePriceByName: (name: string) => number | null
    calcPackagePrice: (names: string[]) => number
    getAthletePts: (name: string) => number
    calcPackagePoints: (names: string[]) => number
    scoreUnit?: string
    showPoints?: boolean
    formatPoints?: (pts: number) => string
    drawerTitle: string
    drawerSubtitle: string
    emptySquadsText?: string
    maxSelected?: number
  }>(),
  {
    visible: true,
    justSavedPackageId: null,
    showEsmHighlight: false,
    scoreUnit: '',
    showPoints: true,
    maxSelected: 8,
  },
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  'update:newPackageName': [value: string]
  'update:editingPackageName': [value: string]
  toggleAthlete: [name: string]
  clearSelection: []
  savePackage: []
  applySquad: [athletes: string[], squadId?: string]
  unselectSquad: [athletes: string[], squadId?: string]
  toggleEsmHighlight: []
  startEdit: [squad: ComparisonSquadCard]
  cancelEdit: []
  saveEdit: []
  deleteSquad: [id: string]
  setScope: [scope: 'starters' | 'all']
  syncEsm: []
}>()

const auth = useAuth()
const { t, formatJumpersCount } = useI18n()

const activeTab = ref<'selection' | 'compare'>('selection')
const isPillPulsing = ref(false)
let pulseTimer: ReturnType<typeof setTimeout> | null = null

const unitLabel = computed(() => props.scoreUnit || t('common.ptsWc'))

const normalizeName = (name?: string | null): string =>
  (name || '').trim().replace(/\s+/g, ' ').toUpperCase()

const selectedNamesSet = computed(
  () => new Set(props.selectedAthletes.map((name) => normalizeName(name)).filter(Boolean)),
)

const isMyEsmSquad = (sq: ComparisonSquadCard): boolean => sq.id.startsWith('esm_my_')

const isSquadApplied = (sq: ComparisonSquadCard): boolean => {
  const names = Array.from(new Set(sq.athletes.map((name) => normalizeName(name)).filter(Boolean)))
  if (names.length === 0) return false
  return names.every((name) => selectedNamesSet.value.has(name))
}

const isSquadActiveInTable = (sq: ComparisonSquadCard): boolean =>
  isSquadApplied(sq) || (Boolean(props.showEsmHighlight) && isMyEsmSquad(sq))

const formatPts = (pts: number): string => {
  if (props.formatPoints) return props.formatPoints(pts)
  return String(pts)
}

const triggerPulse = () => {
  if (pulseTimer) clearTimeout(pulseTimer)
  isPillPulsing.value = true
  pulseTimer = setTimeout(() => {
    isPillPulsing.value = false
    pulseTimer = null
  }, 420)
}

watch(
  () => props.selectedAthletes.join('|'),
  (nextVal, prevVal) => {
    if (nextVal !== prevVal) {
      triggerPulse()
    }
  },
)

watch(
  () => props.justSavedPackageId,
  async (nextId) => {
    if (!nextId) return
    activeTab.value = 'compare'
    await nextTick()
    const el = document.querySelector(`[data-squad-card-id="${CSS.escape(nextId)}"]`)
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  },
)

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return
    if (props.justSavedPackageId) {
      activeTab.value = 'compare'
    } else if (props.selectedAthletes.length === 0 && props.allComparisonSquads.length > 0) {
      activeTab.value = 'compare'
    } else if (!props.editingPackageId) {
      activeTab.value = 'selection'
    }
  },
)

const toggleTray = () => {
  emit('update:open', !props.open)
}

const closeTray = () => {
  emit('update:open', false)
}

const openCompareDirectly = () => {
  activeTab.value = 'compare'
  emit('update:open', true)
}

const handleKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && props.open) {
    closeTray()
  }
}

onMounted(() => {
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', handleKeydown)
  }
})

onBeforeUnmount(() => {
  if (pulseTimer) clearTimeout(pulseTimer)
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', handleKeydown)
  }
})
</script>

<template>
  <div v-if="visible" class="scf-root" :class="{ 'is-open': open }">
    <!-- ROZWIJANA TACKA PORÓWNYWARKI -->
    <Transition name="scf-tray-anim">
      <section
        v-if="open"
        class="scf-tray"
        role="dialog"
        aria-modal="false"
        :aria-label="t('sessionDetail.squadCompTitle')"
      >
        <!-- Nagłówek tacki -->
        <header class="scf-tray-header">
          <div class="scf-tray-title-row">
            <span class="scf-title-badge">
              <span aria-hidden="true">🎿</span>
              <strong>{{ t('sessionDetail.squadCompTitle') }}</strong>
            </span>
            <span
              class="scf-count-pill"
              :class="{ active: selectedAthletes.length > 0, full: selectedAthletes.length >= maxSelected }"
            >
              {{ selectedAthletes.length }}/{{ maxSelected }}
            </span>
            <span v-if="selectedAthletes.length > 0 && showPoints" class="scf-header-pts tabular-nums">
              +{{ formatPts(currentSelectionPoints) }} {{ unitLabel }}
            </span>
            <span v-if="selectedAthletes.length > 0 && currentSelectionPrice > 0" class="scf-header-price tabular-nums" :title="t('common.priceEsmHint')">
              ESM {{ currentSelectionPrice.toFixed(1) }}
            </span>
          </div>

          <button
            type="button"
            class="scf-close-btn"
            :title="t('common.close')"
            :aria-label="t('common.close')"
            @click="closeTray"
          >
            <AppIcon name="x" :size="15" />
          </button>
        </header>

        <!-- Zakładki wewnątrz tacki -->
        <div class="scf-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            class="scf-tab-btn"
            :class="{ active: activeTab === 'selection' }"
            :aria-selected="activeTab === 'selection'"
            @click="activeTab = 'selection'"
          >
            {{ t('sessionDetail.tabSelection', { count: selectedAthletes.length }) }}
          </button>
          <button
            type="button"
            role="tab"
            class="scf-tab-btn"
            :class="{ active: activeTab === 'compare' }"
            :aria-selected="activeTab === 'compare'"
            @click="activeTab = 'compare'"
          >
            {{ t('sessionDetail.tabCompare', { count: allComparisonSquads.length }) }}
          </button>
        </div>

        <!-- Zawartość zakładki -->
        <div class="scf-tray-body">
          <!-- ZAKŁADKA 1: BIEŻĄCY WYBÓR + ZAPIS -->
          <div v-if="activeTab === 'selection'" class="scf-pane">
            <div v-if="selectedAthletes.length === 0" class="scf-empty-box">
              <p class="scf-empty-hint">{{ t('sessionDetail.hintPick') }}</p>
              <div v-if="allComparisonSquads.length > 0" class="scf-empty-cta">
                <button type="button" class="scf-btn-secondary" @click="activeTab = 'compare'">
                  {{ t('sessionDetail.compareBtn', { count: allComparisonSquads.length }) }}
                </button>
              </div>
            </div>

            <template v-else>
              <div class="scf-selection-summary">
                <div class="scf-summary-metrics">
                  <span v-if="showPoints" class="scf-metric-chip pts tabular-nums">
                    +{{ formatPts(currentSelectionPoints) }} {{ unitLabel }}
                  </span>
                  <span v-if="currentSelectionPrice > 0" class="scf-metric-chip price tabular-nums" :title="t('common.priceEsmHint')">
                    {{ t('common.priceEsm') }}: {{ currentSelectionPrice.toFixed(1) }}
                  </span>
                </div>
                <button
                  type="button"
                  class="scf-btn-clear"
                  :title="t('sessionDetail.clearSelTitle')"
                  @click="emit('clearSelection')"
                >
                  {{ t('common.clear') }}
                </button>
              </div>

              <div class="scf-chips-list">
                <span v-for="athName in selectedAthletes" :key="athName" class="scf-ath-chip">
                  <span class="scf-ath-name" :title="athName">{{ athName }}</span>
                  <span v-if="getAthletePriceByName(athName) != null" class="scf-ath-price tabular-nums">
                    {{ getAthletePriceByName(athName)!.toFixed(1) }}
                  </span>
                  <strong v-if="showPoints" class="scf-ath-pts tabular-nums">
                    +{{ formatPts(getAthletePts(athName)) }}
                  </strong>
                  <button
                    type="button"
                    class="scf-ath-remove"
                    :title="t('sessionDetail.removeFromSquad')"
                    :aria-label="t('sessionDetail.removeFromSquad')"
                    @click="emit('toggleAthlete', athName)"
                  >
                    ✕
                  </button>
                </span>
              </div>

              <!-- Formularz zapisu / edycji (PRO) -->
              <div v-if="auth.isPro.value" class="scf-save-box">
                <template v-if="editingPackageId">
                  <input
                    :value="editingPackageName"
                    type="text"
                    class="scf-input"
                    :placeholder="t('sessionDetail.squadNamePh')"
                    @input="emit('update:editingPackageName', ($event.target as HTMLInputElement).value)"
                    @keyup.enter="emit('saveEdit')"
                    @keyup.escape="emit('cancelEdit')"
                  />
                  <button type="button" class="scf-btn-primary" @click="emit('saveEdit')">
                    {{ t('sessionDetail.saveEditedSquad') }}
                  </button>
                  <button
                    type="button"
                    class="scf-btn-ghost"
                    :title="t('sessionDetail.cancelEditSquad')"
                    @click="emit('cancelEdit')"
                  >
                    ✕
                  </button>
                </template>
                <template v-else>
                  <input
                    :value="newPackageName"
                    type="text"
                    class="scf-input"
                    :placeholder="t('sessionDetail.squadNamePh')"
                    @input="emit('update:newPackageName', ($event.target as HTMLInputElement).value)"
                    @keyup.enter="emit('savePackage')"
                  />
                  <button type="button" class="scf-btn-primary" @click="emit('savePackage')">
                    {{ t('sessionDetail.saveAsSquad') }}
                  </button>
                </template>
              </div>
              <p v-else class="scf-pro-note">{{ t('sessionDetail.proSaveHint') }}</p>
            </template>
          </div>

          <!-- ZAKŁADKA 2: PORÓWNANIE SKŁADÓW (ESM + ZAPISANE) -->
          <div v-else class="scf-pane">
            <div class="scf-compare-head">
              <div class="scf-compare-titles">
                <strong class="scf-compare-title">{{ drawerTitle }}</strong>
                <small class="scf-compare-sub">{{ drawerSubtitle }}</small>
              </div>

              <div v-if="hasEsmTeams" class="scf-esm-controls">
                <div class="scf-scope-switch" :title="t('sessionDetail.scopeTitle')">
                  <button
                    type="button"
                    class="scf-scope-btn"
                    :class="{ active: esmSquadScope === 'starters' }"
                    @click="emit('setScope', 'starters')"
                  >
                    {{ t('sessionDetail.starters4') }}
                  </button>
                  <button
                    type="button"
                    class="scf-scope-btn"
                    :class="{ active: esmSquadScope === 'all' }"
                    @click="emit('setScope', 'all')"
                  >
                    {{ t('sessionDetail.all8') }}
                  </button>
                </div>
                <button
                  v-if="esmStatus?.my_team"
                  type="button"
                  class="scf-btn-esm-hl"
                  :class="{ active: showEsmHighlight }"
                  :aria-pressed="showEsmHighlight"
                  :title="t('sessionDetail.highlightEsmTitle')"
                  @click="emit('toggleEsmHighlight')"
                >
                  <span>{{ showEsmHighlight ? '★ ' + t('sessionDetail.highlightEsmOff') : '☆ ' + t('sessionDetail.highlightEsmOn') }}</span>
                </button>
                <button
                  type="button"
                  class="scf-btn-esm-sync"
                  :disabled="isSyncingEsmInline"
                  @click="emit('syncEsm')"
                >
                  <AppIcon :name="isSyncingEsmInline ? 'clock' : 'refresh'" :size="13" />
                  <span>{{ isSyncingEsmInline ? t('common.refreshing') : t('sessionDetail.refreshEsm') }}</span>
                </button>
              </div>
            </div>

            <p v-if="esmActionMessage" class="scf-esm-msg">{{ esmActionMessage }}</p>

            <div v-if="allComparisonSquads.length > 0" class="scf-squads-list">
              <article
                v-for="sq in allComparisonSquads"
                :key="sq.id"
                :data-squad-card-id="sq.id"
                class="scf-card"
                :class="{
                  'is-leader':
                    editingPackageId !== sq.id &&
                    showPoints &&
                    bestPackagePoints > 0 &&
                    calcPackagePoints(sq.athletes) === bestPackagePoints,
                  'is-applied': editingPackageId !== sq.id && isSquadActiveInTable(sq),
                  'is-editing': editingPackageId === sq.id,
                  'is-just-saved': justSavedPackageId === sq.id,
                }"
              >
                <div class="scf-card-top">
                  <template v-if="editingPackageId === sq.id">
                    <input
                      :value="editingPackageName"
                      type="text"
                      class="scf-input scf-input-sm"
                      :placeholder="t('sessionDetail.squadNamePh')"
                      @input="emit('update:editingPackageName', ($event.target as HTMLInputElement).value)"
                      @keyup.enter="emit('saveEdit')"
                      @keyup.escape="emit('cancelEdit')"
                    />
                    <div class="scf-card-actions">
                      <button
                        type="button"
                        class="scf-btn-mini primary"
                        :title="t('sessionDetail.saveEditedSquad')"
                        @click="emit('saveEdit')"
                      >
                        💾
                      </button>
                      <button
                        type="button"
                        class="scf-btn-mini"
                        :title="t('sessionDetail.cancelEditSquad')"
                        @click="emit('cancelEdit')"
                      >
                        ✕
                      </button>
                    </div>
                  </template>
                  <template v-else>
                    <div class="scf-card-title-wrap">
                      <span class="scf-origin-tag">{{ sq.badge }}</span>
                      <strong class="scf-card-name" :title="sq.name">{{ sq.name }}</strong>
                      <span v-if="justSavedPackageId === sq.id" class="scf-new-tag">
                        {{ t('sessionDetail.pkgJustSavedBadge') }}
                      </span>
                    </div>
                    <div class="scf-card-actions">
                      <button
                        v-if="!isSquadActiveInTable(sq)"
                        type="button"
                        class="scf-btn-mini"
                        :title="t('sessionDetail.showInTableTitle')"
                        @click="emit('applySquad', sq.athletes, sq.id)"
                      >
                        {{ t('sessionDetail.showInTable') }}
                      </button>
                      <template v-else>
                        <span class="scf-applied-pill">
                          ✓ {{ t('sessionDetail.squadInTable') }}
                        </span>
                        <button
                          type="button"
                          class="scf-btn-unselect"
                          :title="t('sessionDetail.unselectSquadTitle')"
                          :aria-label="t('sessionDetail.unselectSquadAria')"
                          @click="emit('unselectSquad', sq.athletes, sq.id)"
                        >
                          ✕
                        </button>
                      </template>
                    </div>
                  </template>
                </div>

                <div class="scf-card-score-row">
                  <div class="scf-score-cluster">
                    <template v-if="showPoints">
                      <span class="scf-pts-big tabular-nums">
                        +{{ formatPts(calcPackagePoints(editingPackageId === sq.id ? selectedAthletes : sq.athletes)) }}
                      </span>
                      <span class="scf-pts-unit">{{ unitLabel }}</span>
                    </template>
                    <span v-else class="scf-pts-unit">
                      {{ formatJumpersCount((editingPackageId === sq.id ? selectedAthletes : sq.athletes).length) }}
                    </span>
                  </div>
                  <div class="scf-score-meta">
                    <span
                      v-if="
                        editingPackageId !== sq.id &&
                        showPoints &&
                        bestPackagePoints > 0 &&
                        calcPackagePoints(sq.athletes) === bestPackagePoints
                      "
                      class="scf-leader-badge"
                    >
                      {{ t('sessionDetail.leader') }}
                    </span>
                    <span
                      v-else-if="
                        editingPackageId !== sq.id &&
                        showPoints &&
                        bestPackagePoints > calcPackagePoints(sq.athletes)
                      "
                      class="scf-delta-badge tabular-nums"
                    >
                      {{ formatPts(calcPackagePoints(sq.athletes) - bestPackagePoints) }} {{ t('common.pts') }}
                    </span>
                    <span v-if="showPoints" class="scf-meta-pill">
                      {{ formatJumpersCount((editingPackageId === sq.id ? selectedAthletes : sq.athletes).length) }}
                    </span>
                    <span
                      v-if="calcPackagePrice(editingPackageId === sq.id ? selectedAthletes : sq.athletes) > 0"
                      class="scf-meta-pill price tabular-nums"
                    >
                      {{ calcPackagePrice(editingPackageId === sq.id ? selectedAthletes : sq.athletes).toFixed(1) }}
                    </span>
                  </div>
                </div>

                <p v-if="editingPackageId === sq.id" class="scf-edit-hint">
                  {{ t('sessionDetail.editSquadHint') }}
                </p>

                <div class="scf-card-athletes">
                  <span
                    v-for="ath in (editingPackageId === sq.id ? selectedAthletes : sq.athletes)"
                    :key="ath"
                    class="scf-ath-row"
                  >
                    <span class="scf-ath-row-name" :title="ath">{{ ath }}</span>
                    <span v-if="getAthletePriceByName(ath) != null" class="scf-ath-row-price tabular-nums">
                      {{ getAthletePriceByName(ath)!.toFixed(1) }}
                    </span>
                    <span
                      v-if="showPoints"
                      class="scf-ath-row-pts tabular-nums"
                      :class="{ zero: getAthletePts(ath) === 0 }"
                    >
                      +{{ formatPts(getAthletePts(ath)) }}
                    </span>
                    <button
                      v-if="editingPackageId === sq.id"
                      type="button"
                      class="scf-ath-remove"
                      :title="t('sessionDetail.removeFromSquad')"
                      @click="emit('toggleAthlete', ath)"
                    >
                      ✕
                    </button>
                  </span>
                </div>

                <!-- Oddzielony pasek zarządzania zapisaną paczką (edycja / trwałe usunięcie) -->
                <div v-if="sq.removable && editingPackageId !== sq.id" class="scf-card-footer">
                  <button
                    type="button"
                    class="scf-footer-btn"
                    :title="t('sessionDetail.editSquadTitle')"
                    @click="emit('startEdit', sq)"
                  >
                    <span>✏️</span>
                    <span>{{ t('sessionDetail.editSquadShort') }}</span>
                  </button>
                  <button
                    type="button"
                    class="scf-footer-btn danger"
                    :title="t('sessionDetail.delSquadTitle')"
                    @click="emit('deleteSquad', sq.id)"
                  >
                    <span>🗑️</span>
                    <span>{{ t('sessionDetail.delSquadPermanent') }}</span>
                  </button>
                </div>
              </article>
            </div>

            <div v-else class="scf-empty-box">
              <p class="scf-empty-hint">
                {{ emptySquadsText || (auth.hasEsm.value ? t('weekend.noSquadsYet') : t('weekend.noSquadsYetNoEsm')) }}
              </p>
              <RouterLink
                v-if="auth.hasEsm.value && !esmStatus?.connected"
                to="/profile"
                class="scf-btn-secondary"
              >
                {{ t('sessionDetail.esmInProfile') }}
              </RouterLink>
            </div>
          </div>
        </div>
      </section>
    </Transition>

    <!-- PŁYWAJĄCA KAPSUŁKA W PRAWYM DOLNYM ROGU -->
    <div class="scf-pill-wrap">
      <button
        v-if="selectedAthletes.length > 0 && allComparisonSquads.length > 0 && !open"
        type="button"
        class="scf-pill-sub"
        :title="t('sessionDetail.compareBtn', { count: allComparisonSquads.length })"
        @click="openCompareDirectly"
      >
        {{ t('sessionDetail.pillCompareShort', { count: allComparisonSquads.length }) }}
      </button>

      <button
        type="button"
        class="scf-pill"
        :class="{
          'has-selection': selectedAthletes.length > 0,
          'is-full': selectedAthletes.length >= maxSelected,
          'is-open': open,
          'is-pulsing': isPillPulsing,
        }"
        :aria-expanded="open"
        :aria-label="t('sessionDetail.squadCompTitle')"
        @click="toggleTray"
      >
        <span class="scf-pill-icon" aria-hidden="true">🎿</span>

        <template v-if="selectedAthletes.length > 0">
          <span class="scf-pill-count tabular-nums">{{ selectedAthletes.length }}/{{ maxSelected }}</span>
          <span v-if="showPoints" class="scf-pill-sep" aria-hidden="true">·</span>
          <span v-if="showPoints" class="scf-pill-pts tabular-nums">
            +{{ formatPts(currentSelectionPoints) }} {{ t('common.pts') }}
          </span>
          <span v-if="currentSelectionPrice > 0" class="scf-pill-price tabular-nums">
            · {{ currentSelectionPrice.toFixed(1) }}
          </span>
        </template>

        <template v-else-if="allComparisonSquads.length > 0">
          <span class="scf-pill-label">
            {{ t('sessionDetail.pillCompareShort', { count: allComparisonSquads.length }) }}
          </span>
        </template>

        <template v-else>
          <span class="scf-pill-label">{{ t('sessionDetail.pillLabelEmpty') }}</span>
        </template>

        <span class="scf-pill-caret" aria-hidden="true">{{ open ? '▾' : '▴' }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.scf-root {
  position: fixed;
  right: 16px;
  bottom: 18px;
  z-index: 9400;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 10px;
  pointer-events: none;
}

.scf-pill-wrap,
.scf-tray {
  pointer-events: auto;
}

.scf-pill-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.scf-pill-sub {
  display: inline-flex;
  align-items: center;
  height: 36px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text-secondary);
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
  box-shadow: var(--shadow-md);
  transition:
    background-color 0.16s ease,
    border-color 0.16s ease,
    color 0.16s ease,
    transform 0.16s ease;
}

.scf-pill-sub:hover {
  border-color: var(--color-primary);
  color: var(--color-primary);
  transform: translateY(-1px);
}

.scf-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 42px;
  padding: 7px 14px;
  border-radius: 999px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 0.84rem;
  font-weight: 700;
  cursor: pointer;
  box-shadow: var(--shadow-elevated);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  transition:
    transform 0.18s cubic-bezier(0.22, 1, 0.36, 1),
    border-color 0.18s ease,
    box-shadow 0.18s ease,
    background-color 0.18s ease;
  -webkit-tap-highlight-color: transparent;
}

.scf-pill:hover {
  border-color: var(--color-primary);
  transform: translateY(-1px);
}

.scf-pill.has-selection {
  border-color: var(--color-primary);
  background: var(--color-surface);
  box-shadow:
    0 8px 24px rgba(2, 132, 199, 0.2),
    var(--shadow-md);
}

.scf-pill.is-full {
  border-color: var(--color-warning);
}

.scf-pill.is-open {
  border-color: var(--color-primary);
  background: var(--color-primary);
  color: #ffffff;
}

.scf-pill.is-open .scf-pill-count,
.scf-pill.is-open .scf-pill-pts,
.scf-pill.is-open .scf-pill-price,
.scf-pill.is-open .scf-pill-sep,
.scf-pill.is-open .scf-pill-caret {
  color: #ffffff;
}

.scf-pill.is-open .scf-pill-count {
  background: rgba(255, 255, 255, 0.2);
}

.scf-pill.is-pulsing {
  animation: scfPillPulse 0.42s cubic-bezier(0.22, 1, 0.36, 1);
}

@keyframes scfPillPulse {
  0% {
    transform: scale(1);
  }
  40% {
    transform: scale(1.06);
    box-shadow: 0 0 0 5px var(--color-primary-soft), var(--shadow-elevated);
  }
  100% {
    transform: scale(1);
  }
}

.scf-pill-icon {
  font-size: 0.98rem;
  line-height: 1;
}

.scf-pill-count {
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-size: 0.76rem;
  font-weight: 800;
}

.scf-pill.is-full:not(.is-open) .scf-pill-count {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.scf-pill-sep {
  color: var(--color-text-muted);
}

.scf-pill-pts {
  color: var(--color-success);
  font-weight: 800;
}

.scf-pill-price {
  color: var(--color-text-secondary);
  font-size: 0.78rem;
  font-weight: 600;
}

.scf-pill-label {
  color: var(--color-text-secondary);
  font-size: 0.82rem;
}

.scf-pill.is-open .scf-pill-label {
  color: #ffffff;
}

.scf-pill-caret {
  font-size: 0.72rem;
  color: var(--color-text-muted);
  margin-left: 2px;
}

/* TACKA / POPOVER DRAWER */
.scf-tray {
  width: min(440px, calc(100vw - 32px));
  max-height: min(72dvh, 560px);
  display: flex;
  flex-direction: column;
  background: var(--color-surface);
  color: var(--color-text);
  border: 1px solid var(--color-border-strong);
  border-radius: 14px;
  box-shadow: var(--shadow-elevated);
  overflow: hidden;
}

.scf-tray-anim-enter-active,
.scf-tray-anim-leave-active {
  transition:
    opacity 0.18s ease,
    transform 0.2s cubic-bezier(0.16, 1, 0.3, 1);
  transform-origin: bottom right;
}

.scf-tray-anim-enter-from,
.scf-tray-anim-leave-to {
  opacity: 0;
  transform: translateY(10px) scale(0.97);
}

.scf-tray-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 11px 14px;
  background: var(--color-surface-subtle);
  border-bottom: 1px solid var(--color-border);
}

.scf-tray-title-row {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  min-width: 0;
}

.scf-title-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.88rem;
  color: var(--color-text);
}

.scf-count-pill {
  font-size: 0.74rem;
  font-weight: 800;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  color: var(--color-text-muted);
}

.scf-count-pill.active {
  background: var(--color-primary-soft);
  border-color: var(--color-info-border);
  color: var(--color-primary);
}

.scf-count-pill.full {
  background: var(--color-warning-soft);
  border-color: var(--color-warning-border);
  color: var(--color-warning-text);
}

.scf-header-pts {
  font-size: 0.82rem;
  font-weight: 800;
  color: var(--color-success);
}

.scf-header-price {
  font-size: 0.75rem;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.scf-close-btn {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}

.scf-close-btn:hover {
  background: var(--color-border-subtle);
  color: var(--color-text);
}

.scf-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 6px 10px;
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border-subtle);
}

.scf-tab-btn {
  border: 1px solid transparent;
  background: transparent;
  color: var(--color-text-muted);
  border-radius: 8px;
  padding: 6px 10px;
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    color 0.15s ease,
    border-color 0.15s ease;
}

.scf-tab-btn:hover {
  background: var(--color-surface-subtle);
  color: var(--color-text);
}

.scf-tab-btn.active {
  background: var(--color-primary-soft);
  border-color: var(--color-info-border);
  color: var(--color-primary);
}

.scf-tray-body {
  padding: 12px 14px;
  overflow-y: auto;
  flex: 1 1 auto;
}

.scf-pane {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.scf-empty-box {
  background: var(--color-surface-subtle);
  border: 1px dashed var(--color-border-strong);
  border-radius: 10px;
  padding: 14px 12px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.scf-empty-hint {
  margin: 0;
  font-size: 0.82rem;
  color: var(--color-text-secondary);
  line-height: 1.45;
}

.scf-selection-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.scf-summary-metrics {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.scf-metric-chip {
  font-size: 0.78rem;
  font-weight: 700;
  padding: 3px 9px;
  border-radius: 999px;
}

.scf-metric-chip.pts {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
}

.scf-metric-chip.price {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}

.scf-btn-clear {
  background: transparent;
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  border-radius: 7px;
  padding: 4px 10px;
  font-size: 0.76rem;
  font-weight: 700;
  cursor: pointer;
}

.scf-btn-clear:hover {
  border-color: var(--color-danger-border);
  color: var(--color-danger-text);
  background: var(--color-danger-soft);
}

.scf-chips-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.scf-ath-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 9px;
  border-radius: 999px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  font-size: 0.78rem;
  color: var(--color-text);
}

.scf-ath-name {
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}

.scf-ath-price {
  font-size: 0.72rem;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.scf-ath-pts {
  color: var(--color-primary);
  font-size: 0.78rem;
}

.scf-ath-remove {
  background: transparent;
  border: none;
  color: var(--color-text-muted);
  cursor: pointer;
  padding: 0 2px;
  font-size: 0.82rem;
  line-height: 1;
}

.scf-ath-remove:hover {
  color: var(--color-danger);
}

.scf-save-box {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--color-border-subtle);
}

.scf-input {
  flex: 1 1 auto;
  min-width: 0;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text);
  border-radius: 8px;
  padding: 7px 10px;
  font-size: 0.82rem;
}

.scf-input:focus {
  outline: none;
  border-color: var(--color-primary);
}

.scf-input-sm {
  padding: 4px 8px;
  font-size: 0.8rem;
}

.scf-btn-primary {
  background: var(--color-primary);
  color: #ffffff;
  border: none;
  border-radius: 8px;
  padding: 7px 12px;
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}

.scf-btn-primary:hover {
  background: var(--color-primary-hover);
}

.scf-btn-secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--color-primary-soft);
  color: var(--color-primary);
  border: 1px solid var(--color-info-border);
  border-radius: 8px;
  padding: 6px 12px;
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
  text-decoration: none;
}

.scf-btn-ghost {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  border-radius: 8px;
  padding: 7px 10px;
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
}

.scf-pro-note {
  margin: 0;
  font-size: 0.76rem;
  color: var(--color-text-muted);
}

/* PORÓWNANIE SKŁADÓW */
.scf-compare-head {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.scf-compare-titles {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.scf-compare-title {
  font-size: 0.86rem;
  color: var(--color-text);
}

.scf-compare-sub {
  font-size: 0.75rem;
  color: var(--color-text-muted);
}

.scf-esm-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.scf-scope-switch {
  display: inline-flex;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 2px;
  gap: 2px;
}

.scf-scope-btn {
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  font-size: 0.74rem;
  font-weight: 700;
  padding: 4px 9px;
  border-radius: 6px;
  cursor: pointer;
}

.scf-scope-btn.active {
  background: var(--color-primary);
  color: #ffffff;
}

.scf-btn-esm-hl {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text-secondary);
  font-size: 0.74rem;
  font-weight: 700;
  padding: 5px 9px;
  border-radius: 8px;
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease,
    color 0.15s ease;
}

.scf-btn-esm-hl:hover {
  border-color: var(--color-warning-border);
  color: var(--color-warning-text);
}

.scf-btn-esm-hl.active {
  background: var(--color-warning-soft);
  border-color: var(--color-warning-border);
  color: var(--color-warning-text);
}

.scf-btn-esm-sync {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid var(--color-info-border);
  background: var(--color-info-soft);
  color: var(--color-info-text);
  font-size: 0.76rem;
  font-weight: 700;
  padding: 5px 10px;
  border-radius: 8px;
  cursor: pointer;
}

.scf-btn-esm-sync:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.scf-esm-msg {
  margin: 0;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--color-info-text);
  background: var(--color-info-soft);
  border: 1px solid var(--color-info-border);
  padding: 6px 10px;
  border-radius: 8px;
}

.scf-squads-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.scf-card {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  border-radius: 10px;
  padding: 10px 11px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  transition:
    border-color 0.25s ease,
    box-shadow 0.25s ease,
    background-color 0.25s ease;
}

.scf-card.is-leader {
  border-color: var(--color-warning-border);
  background: var(--color-surface);
  box-shadow: inset 3px 0 0 var(--color-warning);
}

.scf-card.is-applied {
  border-color: var(--color-primary);
  background: var(--color-surface);
  box-shadow: inset 3px 0 0 var(--color-primary);
}

.scf-card.is-editing {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 2px var(--color-primary-soft);
}

.scf-card.is-just-saved {
  border-color: var(--color-success);
  background: var(--color-success-soft);
  box-shadow: 0 0 0 3px rgba(22, 163, 74, 0.2);
  animation: scfCardFlash 0.6s ease;
}

@keyframes scfCardFlash {
  0% {
    transform: scale(0.98);
  }
  50% {
    transform: scale(1.015);
  }
  100% {
    transform: scale(1);
  }
}

.scf-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.scf-card-title-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1 1 auto;
}

.scf-origin-tag {
  font-size: 0.68rem;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 5px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  white-space: nowrap;
  flex-shrink: 0;
}

.scf-card-name {
  font-size: 0.85rem;
  color: var(--color-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.scf-new-tag {
  font-size: 0.68rem;
  font-weight: 800;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--color-success);
  color: #ffffff;
  white-space: nowrap;
  flex-shrink: 0;
}

.scf-card-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.scf-btn-mini {
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text-secondary);
  border-radius: 6px;
  padding: 3px 8px;
  font-size: 0.72rem;
  font-weight: 700;
  cursor: pointer;
}

.scf-btn-mini:hover {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.scf-btn-mini.primary {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: #ffffff;
}

.scf-applied-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--color-primary-soft);
  border: 1px solid var(--color-info-border);
  color: var(--color-primary);
  font-size: 0.7rem;
  font-weight: 800;
  white-space: nowrap;
}

.scf-btn-unselect {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 0.78rem;
  font-weight: 800;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease,
    color 0.15s ease;
}

.scf-btn-unselect:hover {
  background: var(--color-danger-soft);
  border-color: var(--color-danger-border);
  color: var(--color-danger-text);
}

.scf-card-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  padding-top: 6px;
  border-top: 1px dashed var(--color-border);
}

.scf-footer-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text-secondary);
  font-size: 0.7rem;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease,
    color 0.15s ease;
}

.scf-footer-btn:hover {
  background: var(--color-border-subtle);
  color: var(--color-text);
}

.scf-footer-btn.danger:hover {
  background: var(--color-danger-soft);
  border-color: var(--color-danger-border);
  color: var(--color-danger-text);
}

.scf-btn-icon {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 2px 6px;
  font-size: 0.75rem;
  cursor: pointer;
}

.scf-btn-icon:hover {
  background: var(--color-border-subtle);
}

.scf-btn-icon.danger:hover {
  background: var(--color-danger-soft);
  border-color: var(--color-danger-border);
}

.scf-card-score-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 5px 9px;
  border-radius: 7px;
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
}

.scf-score-cluster {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
}

.scf-pts-big {
  font-size: 1.08rem;
  font-weight: 800;
  color: var(--color-success);
}

.scf-pts-unit {
  font-size: 0.74rem;
  color: var(--color-text-muted);
  font-weight: 600;
}

.scf-score-meta {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.scf-leader-badge {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
  font-size: 0.7rem;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 4px;
}

.scf-delta-badge {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--color-text-muted);
}

.scf-meta-pill {
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--color-text-secondary);
  background: var(--color-surface-subtle);
  padding: 1px 6px;
  border-radius: 4px;
}

.scf-meta-pill.price {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.scf-edit-hint {
  margin: 0;
  font-size: 0.73rem;
  color: var(--color-primary);
  line-height: 1.35;
}

.scf-card-athletes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
}

.scf-ath-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  padding: 3px 6px;
  border-radius: 5px;
  background: var(--color-surface);
  font-size: 0.74rem;
  min-width: 0;
}

.scf-ath-row-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-text-secondary);
}

.scf-ath-row-price {
  font-size: 0.69rem;
  color: var(--color-warning-text);
  font-weight: 600;
}

.scf-ath-row-pts {
  color: var(--color-success);
  font-weight: 700;
  flex-shrink: 0;
}

.scf-ath-row-pts.zero {
  color: var(--color-text-muted);
  font-weight: 400;
}

@media (max-width: 768px) {
  .scf-root {
    right: 12px;
    bottom: calc(var(--bottom-tab-height) + env(safe-area-inset-bottom, 0px) + 12px);
    left: 12px;
    align-items: flex-end;
  }

  .scf-tray {
    width: 100%;
    max-height: min(64dvh, 480px);
  }

  .scf-pill {
    min-height: 40px;
    padding: 6px 13px;
    font-size: 0.81rem;
  }

  .scf-pill-price {
    display: none;
  }

  .scf-card-athletes {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 420px) {
  .scf-pill-sub {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .scf-pill.is-pulsing,
  .scf-card.is-just-saved {
    animation: none !important;
  }
  .scf-tray-anim-enter-active,
  .scf-tray-anim-leave-active {
    transition: opacity 0.1s ease !important;
  }
}
</style>
