<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useAuth } from '@/stores/auth'
import { useNotice } from '@/stores/notice'
import { useI18n } from '@/i18n'
import AppIcon from '@/components/AppIcon.vue'
import AppSelect, { type AppSelectOption } from '@/components/AppSelect.vue'

const auth = useAuth()
const notice = useNotice()
const { t, formatHillType, formatCategory, formatSessionType } = useI18n()

const props = defineProps<{
  searchForm: any
  selectedNames: string[]
  priceMode: boolean
  priceMin: number
  priceMax: number
  collapsed?: boolean
  hasResults?: boolean
  priceUpdatedAt?: string
  availableNames: string[]
  athletesWithPrices: any[]
  dictionaries: any
  loading: boolean
}>()

const emit = defineEmits([
  'update:searchForm',
  'update:selectedNames',
  'update:priceMode',
  'update:priceMin',
  'update:priceMax',
  'update:collapsed',
  'execute-search',
])

const isCollapsed = computed({
  get: () => Boolean(props.collapsed),
  set: (v: boolean) => emit('update:collapsed', v),
})

const selectedNamesPreview = computed(() => {
  if (localPriceMode.value && localNames.value.length === 0) {
    return t('searchForm.previewPriceRange', {
      min: Number(localPriceMin.value).toFixed(1),
      max: Number(localPriceMax.value).toFixed(1),
    })
  }
  if (localNames.value.length === 0) return t('searchForm.previewNone')
  const firstTwo = localNames.value.slice(0, 2).join(', ')
  const extra = localNames.value.length - 2
  return extra > 0 ? `${firstTwo} (+${extra})` : firstTwo
})

const localForm = computed({
  get: () => props.searchForm,
  set: (v) => emit('update:searchForm', v),
})

const hillTypeOptions = computed<AppSelectOption[]>(() => [
  { value: '', label: t('common.all') },
  ...Object.keys(props.dictionaries?.hills || {}).map((code) => ({
    value: code,
    label: formatHillType(String(code), undefined, true),
  })),
])

const sessionTypeOptions = computed<AppSelectOption[]>(() => [
  { value: '', label: t('common.all') },
  ...Object.keys(props.dictionaries?.sessions || {}).map((code) => ({
    value: code,
    label: formatSessionType(String(code)),
  })),
])
const localNames = computed({
  get: () => props.selectedNames,
  set: (v) => emit('update:selectedNames', v),
})
const localPriceMode = computed({
  get: () => props.priceMode,
  set: (v) => emit('update:priceMode', v),
})
const localPriceMin = computed({
  get: () => props.priceMin,
  set: (v) => emit('update:priceMin', v),
})
const localPriceMax = computed({
  get: () => props.priceMax,
  set: (v) => emit('update:priceMax', v),
})

const switchToCompareMode = () => {
  localPriceMode.value = false
}

const switchToPriceMode = () => {
  if (!auth.hasEsm.value) return
  localPriceMode.value = true
}

const nameInput = ref('')
const showDropdown = ref(false)
const activeIndex = ref(-1)
const showCategoryDropdown = ref(false)
const showPlaceDropdown = ref(false)
const placeContainerRef = ref<HTMLElement | null>(null)
const athleteContainerRef = ref<HTMLElement | null>(null)

const validPricesSorted = computed(() =>
  props.athletesWithPrices
    .map((a) => Number(a.price))
    .filter((p) => Number.isFinite(p) && p > 0)
    .sort((a, b) => a - b),
)

const priceBounds = computed(() => {
  const prices = validPricesSorted.value
  const first = prices[0]
  const last = prices[prices.length - 1]
  if (first === undefined || last === undefined) return { min: 0.1, max: 3.0 }
  const min = Math.floor(first * 10) / 10
  let max = Math.ceil(last * 10) / 10
  if (max <= min) max = Number((min + 0.1).toFixed(1))
  return { min, max }
})

const hasInitializedBounds = ref(false)
watch(
  priceBounds,
  (bounds) => {
    if (validPricesSorted.value.length === 0) return
    const nextMin = !hasInitializedBounds.value
      ? bounds.min
      : Math.min(bounds.max, Math.max(bounds.min, Number(localPriceMin.value)))
    const nextMax = !hasInitializedBounds.value
      ? bounds.max
      : Math.min(bounds.max, Math.max(nextMin, Number(localPriceMax.value)))
    if (localPriceMin.value !== nextMin) localPriceMin.value = nextMin
    if (localPriceMax.value !== nextMax) localPriceMax.value = nextMax
    hasInitializedBounds.value = true
  },
  { immediate: true },
)

const onPriceMinInput = () => {
  if (localPriceMin.value > localPriceMax.value) {
    localPriceMax.value = localPriceMin.value
  }
}

const onPriceMaxInput = () => {
  if (localPriceMax.value < localPriceMin.value) {
    localPriceMin.value = localPriceMax.value
  }
}

const percentile = (sorted: number[], p: number) => {
  if (sorted.length === 0) return 0
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))
  const val = sorted[idx] ?? 0
  return Math.round(val * 10) / 10
}

const pricePresets = computed(() => {
  const prices = validPricesSorted.value
  if (prices.length < 3) return []
  const { min, max } = priceBounds.value
  const p33 = Math.min(max, Math.max(min, percentile(prices, 0.33)))
  const p75 = Math.min(max, Math.max(p33, percentile(prices, 0.75)))
  return [
    { key: 'budget', label: t('searchForm.pricePresetBudget'), min, max: p33 },
    { key: 'mid', label: t('searchForm.pricePresetMid'), min: p33, max: p75 },
    { key: 'stars', label: t('searchForm.pricePresetStars'), min: p75, max },
  ]
})

const applyPricePreset = (min: number, max: number) => {
  localPriceMin.value = min
  localPriceMax.value = max
}

const isPricePresetActive = (min: number, max: number) =>
  Math.abs(Number(localPriceMin.value) - min) < 0.001 &&
  Math.abs(Number(localPriceMax.value) - max) < 0.001

const matchedInPriceRange = computed(() =>
  props.athletesWithPrices.filter((a) => {
    const p = Number(a.price)
    return Number.isFinite(p) && p >= localPriceMin.value && p <= localPriceMax.value
  }),
)

const openPriceLockedNotice = () => {
  notice.showNotice({
    title: t('searchForm.priceLockedNoticeTitle'),
    message: t('searchForm.priceLockedNoticeMsg'),
    badge: t('searchForm.priceLockedNoticeBadge'),
  })
}

const filteredNames = computed(() => {
  const lowerInput = nameInput.value.trim().toLowerCase()
  if (localPriceMode.value) {
    const pool = lowerInput ? props.athletesWithPrices : matchedInPriceRange.value
    return [...pool]
      .filter(
        (a) =>
          !localNames.value.includes(a.name) &&
          (!lowerInput || a.name.toLowerCase().includes(lowerInput)),
      )
      .sort(
        (a, b) => Number(b.price ?? -1) - Number(a.price ?? -1) || a.name.localeCompare(b.name),
      )
      .slice(0, 20)
  } else {
    if (!lowerInput) return []
    return props.availableNames
      .filter((n) => n.toLowerCase().includes(lowerInput) && !localNames.value.includes(n))
      .map((n) => ({ name: n }))
      .slice(0, 15)
  }
})

const addName = (name: string) => {
  if (!auth.isPro.value && localNames.value.length >= 2) {
    nameInput.value = ''
    showDropdown.value = false
    notice.showNotice({
      title: t('search.freeLimitTitle'),
      message: t('searchForm.errFreeMsg'),
      badge: t('search.freeBadgeMax2'),
    })
    return
  }
  if (!localNames.value.includes(name)) localNames.value = [...localNames.value, name]
  nameInput.value = ''
  showDropdown.value = false
}
const removeName = (name: string) => {
  localNames.value = localNames.value.filter((n) => n !== name)
}

const handleKeydown = (e: KeyboardEvent) => {
  if (!showDropdown.value) return
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    activeIndex.value = (activeIndex.value + 1) % filteredNames.value.length
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    activeIndex.value =
      (activeIndex.value - 1 + filteredNames.value.length) % filteredNames.value.length
  } else if (e.key === 'Enter' || e.key === 'Tab') {
    if (activeIndex.value >= 0 && activeIndex.value < filteredNames.value.length) {
      e.preventDefault()
      addName(filteredNames.value[activeIndex.value].name)
      activeIndex.value = -1
    }
  }
}

const handleClickOutside = (event: MouseEvent) => {
  if (placeContainerRef.value && !placeContainerRef.value.contains(event.target as Node))
    showPlaceDropdown.value = false
  if (athleteContainerRef.value && !athleteContainerRef.value.contains(event.target as Node))
    showDropdown.value = false
}

const filteredPlaces = computed(() => {
  if (!localForm.value.place) return (props.dictionaries?.places || []).slice(0, 10)
  const lowerInput = localForm.value.place.toLowerCase()
  return (props.dictionaries?.places || [])
    .filter((p: string) => p.toLowerCase().includes(lowerInput))
    .slice(0, 10)
})

const selectPlace = (place: string) => {
  localForm.value.place = place
  showPlaceDropdown.value = false
}

onMounted(() => document.addEventListener('click', handleClickOutside))
onUnmounted(() => document.removeEventListener('click', handleClickOutside))

// Zestawy Local Storage
const savedSets = ref<Record<string, string[]>>({})
const newSetName = ref('')
const showSaveModal = ref(false)

onMounted(() => {
  const stored = localStorage.getItem('esm_saved_athlete_sets')
  if (stored) {
    try {
      savedSets.value = JSON.parse(stored)
    } catch (e) {}
  }
})
const saveCurrentSet = () => {
  if (!newSetName.value.trim()) return
  savedSets.value[newSetName.value.trim()] = [...localNames.value]
  localStorage.setItem('esm_saved_athlete_sets', JSON.stringify(savedSets.value))
  newSetName.value = ''
  showSaveModal.value = false
}
const loadSet = (setName: string) => {
  if (savedSets.value[setName]) localNames.value = [...savedSets.value[setName]]
}
const deleteSavedSet = (setName: string) => {
  const copy = { ...savedSets.value }
  delete copy[setName]
  savedSets.value = copy
  localStorage.setItem('esm_saved_athlete_sets', JSON.stringify(savedSets.value))
}

// --- CZYSZCZENIE I PRESETY FILTRÓW ---
const showAdvancedFilters = ref(false)

// Licznik aktywnych kryteriów zaawansowanych
const activeCriteriaCount = computed(() => {
  let count = 0
  if (localForm.value.place) count++
  if (localForm.value.hill_type) count++
  if (localForm.value.category && localForm.value.category.length > 0) count++
  if (localForm.value.session_type) count++
  if (localForm.value.date_from || localForm.value.date_to) count++
  if (localForm.value.limit && localForm.value.limit !== 10) count++
  return count
})

// Lista aktywnych filtrów do szybkiego usuwania pojedynczych kryteriów
const activeFiltersList = computed(() => {
  const chips: { key: string; label: string; clear: () => void }[] = []

  if (localForm.value.place) {
    chips.push({
      key: 'place',
      label: t('searchForm.chipPlace', { place: localForm.value.place }),
      clear: () => {
        localForm.value.place = ''
      },
    })
  }

  if (localForm.value.hill_type) {
    const hillName = formatHillType(String(localForm.value.hill_type), undefined, true)
    chips.push({
      key: 'hill_type',
      label: t('searchForm.chipHill', { hill: hillName }),
      clear: () => {
        localForm.value.hill_type = ''
      },
    })
  }

  if (localForm.value.category && localForm.value.category.length > 0) {
    const catLabels = localForm.value.category
      .map((c: string) => formatCategory(String(c)))
      .join(', ')
    chips.push({
      key: 'category',
      label: t('searchForm.chipCycle', { cycle: catLabels }),
      clear: () => {
        localForm.value.category = []
      },
    })
  }

  if (localForm.value.session_type) {
    const sessName = formatSessionType(String(localForm.value.session_type))
    chips.push({
      key: 'session_type',
      label: t('searchForm.chipSession', { session: sessName }),
      clear: () => {
        localForm.value.session_type = ''
      },
    })
  }

  if (localForm.value.date_from || localForm.value.date_to) {
    chips.push({
      key: 'dates',
      label: t('searchForm.chipDates', {
        from: localForm.value.date_from || '...',
        to: localForm.value.date_to || '...',
      }),
      clear: () => {
        localForm.value.date_from = ''
        localForm.value.date_to = ''
      },
    })
  }

  if (localForm.value.limit && localForm.value.limit !== 10) {
    chips.push({
      key: 'limit',
      label: t('searchForm.chipLimit', { limit: localForm.value.limit }),
      clear: () => {
        localForm.value.limit = 10
      },
    })
  }

  return chips
})

// Szybkie presety 1-click (z przełączaniem aktywnego stanu)
const applyQuickPreset = (preset: 'wc' | 'flying' | 'individual' | 'recent') => {
  if (preset === 'wc') {
    const isActive = localForm.value.category.length === 1 && localForm.value.category[0] === 'WC'
    localForm.value.category = isActive ? [] : ['WC']
    if (!isActive) {
      localForm.value.session_type = ''
      localForm.value.limit = auth.isPro.value ? 20 : 10
    }
  } else if (preset === 'flying') {
    localForm.value.hill_type = localForm.value.hill_type === 'FLYING' ? '' : 'FLYING'
  } else if (preset === 'individual') {
    localForm.value.session_type =
      localForm.value.session_type === 'COMPETITION' ? '' : 'COMPETITION'
  } else if (preset === 'recent') {
    localForm.value.limit = localForm.value.limit === 5 ? 10 : 5
  }
}

// --- CZYSZCZENIE FILTRÓW ---
const clearFilters = () => {
  localForm.value = {
    place: '',
    hill_type: '',
    category: [],
    session_type: '',
    date_from: '',
    date_to: '',
    limit: 10,
  }
  localNames.value = []
  localPriceMin.value = priceBounds.value.min
  localPriceMax.value = priceBounds.value.max
  nameInput.value = ''
}

const submitLabel = computed(() => {
  if (props.loading) return t('searchForm.submittingBtn')
  return localPriceMode.value ? t('searchForm.submitBtn') : t('searchForm.submitCompareBtn')
})

const submitSearch = () => {
  let finalNames: string[] = []
  if (localPriceMode.value) {
    const inRange = props.athletesWithPrices.filter(
      (a) => a.price >= localPriceMin.value && a.price <= localPriceMax.value,
    )
    const picked =
      localNames.value.length > 0
        ? inRange.filter((a) => localNames.value.includes(a.name))
        : inRange
    const sorted = [...picked].sort(
      (a, b) => Number(b.price ?? -1) - Number(a.price ?? -1) || a.name.localeCompare(b.name),
    )
    finalNames =
      !auth.isPro.value && localNames.value.length === 0 && sorted.length > 2
        ? sorted.slice(0, 2).map((a) => a.name)
        : sorted.map((a) => a.name)
    if (finalNames.length === 0) {
      notice.showNotice({
        title: t('searchForm.errPriceTitle'),
        message: t('searchForm.errPriceMsg'),
        badge: t('searchForm.errPriceBadge'),
      })
      return
    }
  } else {
    if (localNames.value.length === 0) {
      notice.showNotice({
        title: t('searchForm.errPickTitle'),
        message: t('searchForm.errPickMsg'),
        badge: t('searchForm.errPickBadge'),
      })
      return
    }
    finalNames = [...localNames.value]
  }

  if (!auth.isPro.value && finalNames.length > 2) {
    notice.showNotice({
      title: t('search.freeLimitTitle'),
      message: t('searchForm.errFreeMsg'),
      badge: t('search.freeBadgeMax2'),
    })
    return
  }

  const payload: any = {
    ...Object.fromEntries(
      Object.entries(localForm.value).filter(([_, v]) =>
        Array.isArray(v) ? v.length > 0 : v !== '' && v !== null,
      ),
    ),
    names: finalNames,
  }
  emit('execute-search', payload, finalNames)
}
</script>

<template>
  <!-- ZWINIĘTY PASEK PODSUMOWANIA FILTRÓW NA MOBILCE -->
  <div v-if="isCollapsed" class="search-collapsed-bar">
    <div class="scb-info">
      <span class="scb-title">
        <AppIcon name="search" :size="15" />
        <span class="scb-title-text">{{ selectedNamesPreview }}</span>
      </span>
      <span v-if="activeFiltersList.length > 0" class="scb-meta">
        {{ t('searchForm.activeCountMeta', { count: activeFiltersList.length }) }}
      </span>
    </div>
    <button type="button" class="btn-scb-edit" @click="isCollapsed = false">
      <AppIcon name="sliders" :size="14" />
      <span>{{ t('searchForm.editBtn') }}</span>
    </button>
  </div>

  <!-- JEDNA CZYSTA POWIERZCHNIA FORMULARZA -->
  <section v-show="!isCollapsed" class="search-surface">
    <header class="sf-header">
      <h3 class="sf-title">{{ t('searchForm.title') }}</h3>
      <div class="sf-header-actions">
        <button
          v-if="hasResults"
          type="button"
          class="sf-icon-btn mobile-only-inline"
          @click="isCollapsed = true"
        >
          {{ t('searchForm.collapseBtn') }}
        </button>
        <button type="button" class="sf-icon-btn sf-clear-btn" @click="clearFilters">
          <AppIcon name="refresh" :size="14" />
          <span>{{ t('common.clear') }}</span>
        </button>
      </div>
    </header>

    <form @submit.prevent="submitSearch" class="search-form">
      <!-- PRZEŁĄCZNIK 2 TRYBÓW (gdy konto ma ESM; w przeciwnym razie sam tryb porównania) -->
      <div v-if="auth.hasEsm.value" class="sf-section sf-mode-section">
        <div class="mode-switch" role="tablist" :aria-label="t('searchForm.title')">
          <button
            type="button"
            role="tab"
            :aria-selected="!localPriceMode"
            class="mode-tab-btn"
            :class="{ active: !localPriceMode }"
            @click="switchToCompareMode"
          >
            <AppIcon name="users" :size="14" />
            <span>{{ t('searchForm.modeCompare') }}</span>
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="localPriceMode"
            class="mode-tab-btn"
            :class="{ active: localPriceMode }"
            :title="t('searchForm.priceModeTitle')"
            @click="switchToPriceMode"
          >
            <AppIcon name="trending-up" :size="14" />
            <span>{{ t('searchForm.modePrice') }}</span>
          </button>
        </div>
        <p v-if="priceUpdatedAt" class="prices-updated-meta">
          {{ t('search.pricesUpdatedAt', { date: priceUpdatedAt }) }}
        </p>
      </div>

      <!-- TRYB 2: ANALIZA CEN (PRESETY -> LICZNIK -> SUWAKI) -->
      <div v-if="localPriceMode" class="sf-section price-panel-box">
        <div v-if="pricePresets.length > 0" class="price-presets-row">
          <span class="section-inline-label">{{ t('searchForm.pricePresetsLabel') }}</span>
          <div class="presets-pills-wrap">
            <button
              v-for="preset in pricePresets"
              :key="preset.key"
              type="button"
              class="preset-chip"
              :class="{ active: isPricePresetActive(preset.min, preset.max) }"
              @click="applyPricePreset(preset.min, preset.max)"
            >
              <span>{{ preset.label }}</span>
              <span class="preset-range-meta"
                >{{ preset.min.toFixed(1) }}–{{ preset.max.toFixed(1) }}</span
              >
            </button>
          </div>
        </div>

        <div
          class="price-live-counter"
          :class="{
            'is-warning': matchedInPriceRange.length > 40,
            'is-empty': matchedInPriceRange.length === 0,
          }"
        >
          <span>
            {{
              t('searchForm.priceLiveCount', {
                count: matchedInPriceRange.length,
                min: Number(localPriceMin).toFixed(1),
                max: Number(localPriceMax).toFixed(1),
              })
            }}
          </span>
          <span v-if="matchedInPriceRange.length > 40" class="price-live-warn">
            {{ t('searchForm.priceLiveCountWarn') }}
          </span>
        </div>

        <p
          v-if="!auth.isPro.value && matchedInPriceRange.length > 2 && localNames.length === 0"
          class="price-free-note"
        >
          {{ t('searchForm.priceFreePreviewNote') }}
        </p>

        <div class="sf-price-sliders">
          <div class="slider-group">
            <div class="slider-header">
              <label>{{ t('searchForm.priceMin') }}</label>
              <span class="sf-value-badge">{{ Number(localPriceMin).toFixed(1) }}</span>
            </div>
            <input
              type="range"
              class="styled-slider sf-slider"
              v-model.number="localPriceMin"
              :min="priceBounds.min"
              :max="priceBounds.max"
              step="0.1"
              @input="onPriceMinInput"
            />
          </div>

          <div class="slider-group">
            <div class="slider-header">
              <label>{{ t('searchForm.priceMax') }}</label>
              <span class="sf-value-badge">{{ Number(localPriceMax).toFixed(1) }}</span>
            </div>
            <input
              type="range"
              class="styled-slider sf-slider"
              v-model.number="localPriceMax"
              :min="priceBounds.min"
              :max="priceBounds.max"
              step="0.1"
              @input="onPriceMaxInput"
            />
          </div>
        </div>
      </div>

      <!-- WYSZUKIWARKA SKOCZKÓW (GŁÓWNA W TRYBIE PORÓWNAJ, OPCJONALNA W TRYBIE CEN) -->
      <div class="sf-section multi-select-container" ref="athleteContainerRef">
        <label class="field-label" v-if="localPriceMode">{{ t('searchForm.pickLimit') }}</label>
        <label class="field-label" v-else>{{ t('searchForm.pickAthletes') }}</label>

        <div class="chips-box">
          <span v-for="name in localNames" :key="name" class="chip">
            {{ name }}
            <button type="button" class="chip-remove" @click="removeName(name)" aria-label="Usuń">
              <AppIcon name="x" :size="12" :strokeWidth="2.2" />
            </button>
          </span>

          <div class="input-wrapper">
            <input
              v-model="nameInput"
              @focus="showDropdown = true"
              @input="showDropdown = true"
              @keydown="handleKeydown"
              type="text"
              class="athlete-input"
              :placeholder="
                localPriceMode ? t('searchForm.phPickPrice') : t('searchForm.phPickName')
              "
            />
            <ul v-if="showDropdown && filteredNames.length > 0" class="autocomplete-list">
              <li
                v-for="(item, index) in filteredNames"
                :key="item.name"
                @mousedown.prevent="addName(item.name)"
                :class="{ 'active-item': activeIndex === index }"
              >
                <span>{{ item.name }}</span>
                <span v-if="'price' in item" class="badge price-autocomplete-badge">{{
                  Number(item.price).toFixed(1)
                }}</span>
              </li>
            </ul>
          </div>
        </div>

        <div
          v-if="auth.isPro.value && (Object.keys(savedSets).length > 0 || localNames.length > 0)"
          class="saved-sets-toolbar"
        >
          <div v-if="Object.keys(savedSets).length > 0" class="saved-sets-pills">
            <span class="sets-label">{{ t('searchForm.savedSets') }}</span>
            <span v-for="(_, sName) in savedSets" :key="sName" class="saved-set-pill">
              <button
                type="button"
                class="btn-load-set"
                @click="loadSet(String(sName))"
                :title="t('searchForm.loadSetTitle')"
              >
                {{ sName }}
              </button>
              <button
                type="button"
                class="btn-del-set"
                @click="deleteSavedSet(String(sName))"
                :title="t('searchForm.delSetTitle')"
              >
                <AppIcon name="x" :size="11" :strokeWidth="2.2" />
              </button>
            </span>
          </div>
          <button
            v-if="localNames.length > 0"
            type="button"
            @click="showSaveModal = true"
            class="btn-save-set"
            :title="t('searchForm.saveBtnTitle')"
          >
            {{ t('searchForm.saveSetBtn') }}
          </button>
          <div v-if="showSaveModal" class="save-set-inline-modal">
            <input
              v-model="newSetName"
              type="text"
              :placeholder="t('searchForm.saveSetPh')"
              @keyup.enter="saveCurrentSet"
            />
            <button type="button" @click="saveCurrentSet" class="btn-confirm-save">
              {{ t('searchForm.saveConfirm') }}
            </button>
            <button type="button" @click="showSaveModal = false" class="btn-cancel-save">
              {{ t('common.cancel') }}
            </button>
          </div>
        </div>
      </div>

      <!-- SZYBKIE FILTRY (TYLKO W TRYBIE PORÓWNAJ SKOCZKÓW) -->
      <div v-if="!localPriceMode" class="sf-section quick-presets-row">
        <span class="section-inline-label">{{ t('searchForm.quickIntro') }}</span>
        <div class="presets-pills-wrap">
          <button
            type="button"
            class="preset-chip"
            :class="{ active: localForm.category.length === 1 && localForm.category[0] === 'WC' }"
            @click="applyQuickPreset('wc')"
          >
            {{ t('searchForm.presetWc') }}
          </button>
          <button
            type="button"
            class="preset-chip"
            :class="{ active: localForm.hill_type === 'FLYING' }"
            @click="applyQuickPreset('flying')"
          >
            {{ t('searchForm.presetFlying') }}
          </button>
          <button
            type="button"
            class="preset-chip"
            :class="{ active: localForm.session_type === 'COMPETITION' }"
            @click="applyQuickPreset('individual')"
          >
            {{ t('searchForm.presetComp') }}
          </button>
          <button
            type="button"
            class="preset-chip"
            :class="{ active: localForm.limit === 5 }"
            @click="applyQuickPreset('recent')"
          >
            {{ t('searchForm.presetRecent5') }}
          </button>
        </div>
      </div>

      <!-- ZWIJANY PANEL DODATKOWYCH FILTRÓW -->
      <div class="sf-section sf-advanced-section">
        <button
          type="button"
          class="advanced-filters-toggle"
          @click="showAdvancedFilters = !showAdvancedFilters"
        >
          <span class="toggle-text">
            <AppIcon name="sliders" :size="15" />
            <span>{{ t('searchForm.advToggle') }}</span>
            <span v-if="activeCriteriaCount > 0" class="criteria-counter">{{
              t('searchForm.advActive', { count: activeCriteriaCount })
            }}</span>
          </span>
          <span class="toggle-icon">{{
            showAdvancedFilters ? t('common.collapse') : t('common.expand')
          }}</span>
        </button>

        <div v-show="showAdvancedFilters" class="form-grid">
          <div class="filter-group autocomplete-container" ref="placeContainerRef">
            <label>{{ t('common.place') }}</label>
            <input
              type="text"
              v-model="localForm.place"
              @focus="showPlaceDropdown = true"
              :placeholder="t('searchForm.placePh')"
            />
            <ul
              v-if="showPlaceDropdown && filteredPlaces.length > 0"
              class="autocomplete-list place-list"
            >
              <li v-for="p in filteredPlaces" :key="p" @mousedown.prevent="selectPlace(p)">
                {{ p }}
              </li>
            </ul>
          </div>

          <div class="filter-group">
            <label>{{ t('searchForm.hillSize') }}</label>
            <AppSelect
              v-model="localForm.hill_type"
              :title="t('searchForm.hillSize')"
              :options="hillTypeOptions"
            />
          </div>

          <div class="filter-group" style="position: relative">
            <label>{{ t('searchForm.catCycle') }}</label>
            <div class="dropdown-trigger" @click="showCategoryDropdown = !showCategoryDropdown">
              <span>{{
                localForm.category.length > 0
                  ? t('common.selectedCount', { count: localForm.category.length })
                  : t('common.all')
              }}</span>
              <span class="dropdown-caret">{{ showCategoryDropdown ? '▲' : '▼' }}</span>
            </div>
            <div v-if="showCategoryDropdown" class="checkbox-list-container custom-dropdown">
              <label
                v-for="(_, code) in dictionaries?.categories || {}"
                :key="code"
                class="toggle-label list-checkbox"
              >
                <input type="checkbox" :value="code" v-model="localForm.category" />
                <span>{{ formatCategory(String(code)) }}</span>
              </label>
            </div>
          </div>

          <div class="filter-group">
            <label>{{ t('searchForm.sessionType') }}</label>
            <AppSelect
              v-model="localForm.session_type"
              :title="t('searchForm.sessionType')"
              :options="sessionTypeOptions"
            />
          </div>

          <div class="filter-group">
            <label>{{ t('searchForm.dateFrom') }}</label>
            <input type="date" v-model="localForm.date_from" />
          </div>

          <div class="filter-group">
            <label>{{ t('searchForm.dateTo') }}</label>
            <input type="date" v-model="localForm.date_to" />
          </div>

          <div class="filter-group slider-group">
            <div class="slider-header limit-slider-header">
              <label class="limit-slider-label">
                {{ t('searchForm.lastJumpsLimit') }}
                <small v-if="!auth.isPro.value" class="limit-note">{{
                  t('searchForm.freeMax10')
                }}</small>
              </label>
              <span class="sf-value-badge">{{ localForm.limit }}</span>
            </div>
            <input
              type="range"
              class="styled-slider sf-slider"
              v-model.number="localForm.limit"
              min="1"
              :max="auth.isPro.value ? 100 : 10"
              step="1"
            />
          </div>
        </div>
      </div>

      <!-- AKTYWNE FILTRY (CHIPY) -->
      <div v-if="activeFiltersList.length > 0" class="sf-section active-filters-container">
        <span class="section-inline-label">{{ t('searchForm.activeFilters') }}</span>
        <div class="active-chips-wrap">
          <span v-for="af in activeFiltersList" :key="af.key" class="active-filter-badge">
            <span>{{ af.label }}</span>
            <button type="button" class="btn-remove-chip" @click="af.clear()" aria-label="Usuń">
              <AppIcon name="x" :size="11" :strokeWidth="2.2" />
            </button>
          </span>
        </div>
      </div>

      <div class="form-actions">
        <button type="submit" class="btn-submit-cta" :disabled="loading">
          <AppIcon name="search" :size="16" />
          <span>{{ submitLabel }}</span>
        </button>
      </div>
    </form>
  </section>
</template>

<style scoped>
/* JEDNA LEKKA POWIERZCHNIA (w duchu skijumping.pl) */
.search-surface {
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  padding: 14px 16px;
}

.sf-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--color-border-subtle);
}

.sf-title {
  margin: 0;
  color: var(--color-text);
  font-size: 0.94rem;
  font-weight: 700;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sf-header-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.sf-icon-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 9px;
  min-height: 28px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.74rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s ease;
}

.sf-icon-btn:hover {
  border-color: var(--color-border-strong);
  color: var(--color-text);
}

.sf-clear-btn:hover {
  border-color: var(--color-danger-border);
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
}

.search-form {
  display: flex;
  flex-direction: column;
}

.sf-section {
  padding: 10px 0;
  border-bottom: 1px solid var(--color-border-subtle);
}

.sf-mode-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

/* PRZEŁĄCZNIK 2 TRYBÓW (50/50, kompaktowy i bez ucinania na 360px) */
.mode-switch {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 3px;
  padding: 3px;
  border-radius: 8px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
}

.mode-tab-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 0;
  min-height: 34px;
  padding: 6px 8px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: all 0.15s ease;
}

.mode-tab-btn span {
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

.mode-tab-btn:hover:not(.active) {
  color: var(--color-text);
  background: var(--color-surface);
}

.mode-tab-btn.active {
  background: var(--color-primary);
  color: #ffffff;
  border-color: var(--color-primary);
  box-shadow: var(--shadow-sm);
}

:root[data-theme='dark'] .mode-tab-btn.active {
  color: #0b1220;
}

.mode-tab-btn.is-locked {
  opacity: 0.78;
}

.prices-updated-meta {
  margin: 0;
  font-size: 0.74rem;
  color: var(--color-text-muted);
  text-align: right;
  font-weight: 500;
}

.section-inline-label {
  font-size: 0.76rem;
  font-weight: 700;
  color: var(--color-text-muted);
  white-space: nowrap;
}

.field-label {
  margin-bottom: 8px;
  display: block;
  font-size: 0.82rem;
  color: var(--color-text-secondary);
  font-weight: 600;
}

/* PRESETY I SZYBKIE FILTRY */
.quick-presets-row,
.price-presets-row {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.presets-pills-wrap {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.preset-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  padding: 4px 10px;
  min-height: 28px;
  border-radius: 9999px;
  font-size: 0.76rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s ease;
}

.preset-chip:hover {
  border-color: var(--color-primary);
  color: var(--color-primary);
  background: var(--color-primary-soft);
}

.preset-chip.active {
  background: var(--color-primary);
  color: #ffffff;
  border-color: var(--color-primary);
}

:root[data-theme='dark'] .preset-chip.active {
  color: #0b1220;
}

.preset-range-meta {
  font-weight: 500;
  opacity: 0.85;
  font-size: 0.74rem;
  font-variant-numeric: tabular-nums;
}

/* PANEL ANALIZY CEN */
.price-panel-box {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.price-live-counter {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px 12px;
  border-radius: var(--radius-md);
  background: var(--color-info-soft);
  border: 1px solid var(--color-info-border);
  color: var(--color-info-text);
  font-size: 0.82rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.price-live-counter.is-warning {
  background: var(--color-warning-soft);
  border-color: var(--color-warning-border);
  color: var(--color-warning-text);
}

.price-live-counter.is-empty {
  background: var(--color-danger-soft);
  border-color: var(--color-danger-border);
  color: var(--color-danger-text);
}

.price-live-warn {
  font-weight: 700;
  font-size: 0.78rem;
}

.price-free-note {
  margin: 0;
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  border-left: 3px solid var(--color-primary);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.76rem;
  line-height: 1.35;
}

.sf-price-sliders {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}

.slider-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.slider-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}

.slider-header label {
  font-size: 0.8rem;
  color: var(--color-text-secondary);
  font-weight: 600;
  margin: 0;
}

.sf-value-badge {
  background: var(--color-primary-soft);
  color: var(--color-primary);
  border: 1px solid var(--color-info-border);
  font-weight: 700;
  padding: 2px 10px;
  border-radius: 9999px;
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
}

.sf-slider {
  background: var(--color-border-strong);
}

.sf-slider::-webkit-slider-thumb {
  background: var(--color-primary);
}

.sf-slider::-moz-range-thumb {
  background: var(--color-primary);
}

/* WYSZUKIWARKA I CHIPY SKOCZKÓW */
.chips-box {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  background: var(--color-bg);
  align-items: center;
  transition: border-color 0.15s ease;
}

.chips-box:focus-within {
  border-color: var(--color-primary);
}

.chip {
  background: var(--color-primary);
  color: #ffffff;
  padding: 4px 10px;
  border-radius: 9999px;
  font-size: 0.82rem;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

:root[data-theme='dark'] .chip {
  color: #0b1220;
}

.chip-remove {
  background: none;
  border: none;
  color: inherit;
  cursor: pointer;
  padding: 0;
  display: inline-flex;
  align-items: center;
  opacity: 0.82;
}

.chip-remove:hover {
  opacity: 1;
}

.input-wrapper {
  position: relative;
  flex: 1 1 160px;
  min-width: 0;
}

.athlete-input {
  border: none;
  width: 100%;
  outline: none;
  padding: 4px 2px;
  background: transparent;
  color: var(--color-text);
  font-size: 0.94rem;
}

.athlete-input::placeholder {
  color: var(--color-text-muted);
}

.autocomplete-container {
  position: relative;
}

.autocomplete-list {
  position: absolute;
  top: 100%;
  left: 0;
  width: 100%;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  max-height: 200px;
  overflow-y: auto;
  list-style: none;
  padding: 0;
  margin: 6px 0 0 0;
  z-index: 40;
  box-shadow: var(--shadow-elevated);
}

.autocomplete-list li {
  padding: 9px 12px;
  cursor: pointer;
  font-size: 0.88rem;
  color: var(--color-text);
  border-bottom: 1px solid var(--color-border-subtle);
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.autocomplete-list li:last-child {
  border-bottom: none;
}

.autocomplete-list li:hover,
.autocomplete-list li.active-item {
  background: var(--color-surface-subtle);
  color: var(--color-primary);
}

.price-autocomplete-badge {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

/* ZAPISANE SKŁADY */
.saved-sets-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
  flex-wrap: wrap;
}

.saved-sets-pills {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.sets-label {
  font-size: 0.76rem;
  font-weight: 700;
  color: var(--color-text-muted);
}

.saved-set-pill {
  display: inline-flex;
  align-items: center;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  border-radius: 9999px;
  overflow: hidden;
}

.btn-load-set {
  border: none;
  background: transparent;
  color: var(--color-info-text);
  font-size: 0.78rem;
  font-weight: 700;
  padding: 4px 8px 4px 10px;
  cursor: pointer;
}

.btn-load-set:hover {
  background: var(--color-info-soft);
}

.btn-del-set {
  border: none;
  border-left: 1px solid var(--color-border);
  background: transparent;
  color: var(--color-text-muted);
  padding: 4px 8px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
}

.btn-del-set:hover {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
}

.btn-save-set {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  padding: 5px 11px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-weight: 600;
  font-size: 0.8rem;
  white-space: nowrap;
  transition: all 0.15s ease;
}

.btn-save-set:hover {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.save-set-inline-modal {
  display: flex;
  gap: 6px;
  align-items: center;
  flex-wrap: wrap;
}

.save-set-inline-modal input {
  padding: 6px 10px;
  font-size: 0.84rem;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
  color: var(--color-text);
}

.btn-confirm-save {
  background: var(--color-primary);
  color: #ffffff;
  border: none;
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: 0.8rem;
  font-weight: 600;
}

:root[data-theme='dark'] .btn-confirm-save {
  color: #0b1220;
}

.btn-cancel-save {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: 0.8rem;
  font-weight: 600;
}

/* DODATKOWE FILTRY (AKORDEON) */
.sf-advanced-section {
  padding: 10px 0;
}

.advanced-filters-toggle {
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
  background: transparent;
  border: none;
  cursor: pointer;
  user-select: none;
  white-space: normal;
  text-align: left;
}

.toggle-text {
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--color-text-secondary);
  display: inline-flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.criteria-counter {
  background: var(--color-primary);
  color: #ffffff;
  font-size: 0.68rem;
  padding: 2px 7px;
  border-radius: 9999px;
  font-weight: 800;
}

:root[data-theme='dark'] .criteria-counter {
  color: #0b1220;
}

.toggle-icon {
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--color-primary);
  white-space: nowrap;
  flex-shrink: 0;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 14px;
  margin-top: 12px;
}

.filter-group label {
  display: block;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--color-text-muted);
  margin-bottom: 4px;
}

.filter-group label.limit-slider-label {
  margin-bottom: 0;
}

.limit-note {
  color: var(--color-text-muted);
  font-weight: 500;
  margin-left: 4px;
}

.dropdown-trigger {
  padding: 8px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
  color: var(--color-text);
  cursor: pointer;
  font-size: 0.9rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
  user-select: none;
}

.dropdown-trigger:hover {
  border-color: var(--color-primary);
}

.dropdown-caret {
  font-size: 0.72rem;
  color: var(--color-text-muted);
}

.checkbox-list-container {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 160px;
  overflow-y: auto;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 8px;
  background: var(--color-surface);
}

.custom-dropdown {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  z-index: 50;
  margin-top: 4px;
  box-shadow: var(--shadow-elevated);
}

.list-checkbox {
  font-size: 0.88rem;
  margin-bottom: 0;
}

/* AKTYWNE FILTRY */
.active-filters-container {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.active-chips-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.active-filter-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--color-info-soft);
  border: 1px solid var(--color-info-border);
  color: var(--color-info-text);
  padding: 3px 9px;
  border-radius: 9999px;
  font-size: 0.75rem;
  font-weight: 600;
}

.btn-remove-chip {
  background: none;
  border: none;
  color: inherit;
  cursor: pointer;
  padding: 0;
  display: inline-flex;
  align-items: center;
  opacity: 0.8;
}

.btn-remove-chip:hover {
  opacity: 1;
}

/* GŁÓWNY PRZYCISK CTA */
.form-actions {
  padding-top: 10px;
}

.btn-submit-cta {
  width: 100%;
  min-height: 38px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 8px 16px;
  border: none;
  border-radius: var(--radius-sm);
  background: var(--color-primary);
  color: #ffffff;
  font-size: 0.88rem;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.15s ease, transform 0.1s ease;
}

.btn-submit-cta:hover:not(:disabled) {
  background: var(--color-primary-hover);
}

.btn-submit-cta:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

:root[data-theme='dark'] .btn-submit-cta {
  color: #0b1220;
}

/* ZWINIĘTY PASEK PO WYSZUKIWANIU */
.search-collapsed-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  background: var(--color-surface);
  border: 1px solid var(--color-info-border);
  border-left: 4px solid var(--color-primary);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-card);
}

.scb-info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.scb-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.86rem;
  font-weight: 700;
  color: var(--color-text);
  min-width: 0;
}

.scb-title-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.scb-meta {
  font-size: 0.72rem;
  color: var(--color-text-muted);
  font-weight: 600;
}

.btn-scb-edit {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid var(--color-info-border);
  background: var(--color-info-soft);
  color: var(--color-info-text);
  font-size: 0.78rem;
  font-weight: 700;
  padding: 7px 11px;
  border-radius: var(--radius-sm);
  white-space: nowrap;
  cursor: pointer;
  flex-shrink: 0;
}

.mobile-only-inline {
  display: none;
}

/* RESPONSIVE MOBILE (<= 768px / 360px) */
@media (max-width: 768px), (max-width: 960px) and (max-height: 520px) {
  .search-surface {
    padding: 11px 12px;
  }
  .sf-header {
    padding-bottom: 8px;
  }
  .sf-title {
    font-size: 0.88rem;
  }
  .sf-section {
    padding: 9px 0;
  }
  .sf-icon-btn {
    min-height: 28px;
    padding: 4px 8px;
    font-size: 0.72rem;
  }
  .mode-tab-btn {
    font-size: 0.74rem;
    min-height: 32px;
    padding: 5px 5px;
    gap: 4px;
  }
}

@media (max-width: 420px) {
  .mode-tab-btn :deep(.app-icon) {
    display: none;
  }
  .mode-tab-btn {
    font-size: 0.75rem;
    padding: 6px 4px;
  }
}

@media (max-width: 768px), (max-width: 960px) and (max-height: 520px) {
  .prices-updated-meta {
    font-size: 0.69rem;
  }
  .sf-price-sliders {
    grid-template-columns: 1fr;
    gap: 12px;
  }
  .form-grid {
    grid-template-columns: 1fr;
    gap: 10px;
  }
  .athlete-input {
    font-size: 16px;
  }
  .preset-chip {
    font-size: 0.74rem;
    padding: 4px 9px;
    min-height: 28px;
  }
  .chip {
    font-size: 0.76rem;
    padding: 3px 8px;
  }
  .saved-sets-toolbar {
    flex-direction: column;
    align-items: stretch;
  }
  .mobile-only-inline {
    display: inline-flex;
  }
}
</style>
