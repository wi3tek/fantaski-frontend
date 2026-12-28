<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useAuth } from '@/stores/auth'
import { useNotice } from '@/stores/notice'
import { useI18n } from '@/i18n'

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

// Lista aktywnych filtrów do szybkiego usuwania pojedynczych kryteriów (Active Filter Chips)
const activeFiltersList = computed(() => {
  const chips: { key: string; label: string; clear: () => void }[] = []

  if (localPriceMode.value) {
    chips.push({
      key: 'price',
      label: t('searchForm.chipPrice', {
        min: Number(localPriceMin.value).toFixed(1),
        max: Number(localPriceMax.value).toFixed(1),
      }),
      clear: () => {
        localPriceMode.value = false
      },
    })
  }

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

// Szybkie presety 1-click
const applyQuickPreset = (preset: 'wc' | 'flying' | 'individual' | 'recent') => {
  if (preset === 'wc') {
    localForm.value.category = ['WC']
    localForm.value.session_type = ''
    localForm.value.limit = auth.isPro.value ? 20 : 10
  } else if (preset === 'flying') {
    localForm.value.hill_type = 'FLYING'
  } else if (preset === 'individual') {
    localForm.value.session_type = 'INDIVIDUAL'
  } else if (preset === 'recent') {
    localForm.value.limit = 5
  }
}

// --- CZYSZCZENIE FILTRÓW ---
const clearFilters = () => {
  // Resetujemy formularz do wartości domyślnych
  localForm.value = {
    place: '',
    hill_type: '',
    category: [],
    session_type: '',
    date_from: '',
    date_to: '',
    limit: 10,
  }

  // Resetujemy resztę zmiennych
  localNames.value = []
  localPriceMode.value = false
  localPriceMin.value = priceBounds.value.min
  localPriceMax.value = priceBounds.value.max
  nameInput.value = ''
}

const submitSearch = () => {
  let finalNames: string[] = []
  if (localPriceMode.value) {
    const inRange = props.athletesWithPrices.filter(
      (a) => a.price >= localPriceMin.value && a.price <= localPriceMax.value,
    )
    finalNames =
      localNames.value.length > 0
        ? inRange.filter((a) => localNames.value.includes(a.name)).map((a) => a.name)
        : inRange.map((a) => a.name)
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

  const payload: any = Object.fromEntries(
    Object.entries(localForm.value).filter(([_, v]) =>
      Array.isArray(v) ? v.length > 0 : v !== '' && v !== null,
    ),
  )
  emit('execute-search', payload, finalNames)
}
</script>

<template>
  <!-- ZWINIĘTY PASEK PODSUMOWANIA FILTRÓW NA MOBILCE -->
  <div v-if="isCollapsed" class="card search-collapsed-bar">
    <div class="scb-info">
      <span class="scb-title">🔍 {{ selectedNamesPreview }}</span>
      <span v-if="activeFiltersList.length > 0" class="scb-meta">
        {{ t('searchForm.activeCountMeta', { count: activeFiltersList.length }) }}
      </span>
    </div>
    <div class="scb-actions">
      <button type="button" class="btn-scb-edit" @click="isCollapsed = false">
        {{ t('searchForm.editBtn') }}
      </button>
    </div>
  </div>

  <div v-show="!isCollapsed" class="card search-card">
    <div class="card-header header-flex-row">
      <div>
        <h3>{{ t('searchForm.title') }}</h3>
        <p class="subtitle">
          {{ auth.isPro.value ? t('searchForm.subPro') : t('searchForm.subFree') }}
        </p>
      </div>
      <div style="display: flex; gap: 6px; flex-wrap: wrap;">
        <button
          v-if="hasResults"
          type="button"
          class="preset-chip mobile-only-inline"
          @click="isCollapsed = true"
        >
          {{ t('searchForm.collapseBtn') }}
        </button>
        <button type="button" class="preset-chip reset-chip" @click="clearFilters">
          🔄 {{ t('common.clearAll') }}
        </button>
      </div>
    </div>

    <form @submit.prevent="submitSearch" class="search-form">
      <!-- SZYBKIE PRESETY 1-CLICK + ANALIZA CEN -->
      <div class="quick-presets-bar">
        <span class="presets-intro">{{ t('searchForm.quickIntro') }}</span>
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
          :class="{ active: localForm.session_type === 'INDIVIDUAL' }"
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
        <label
          v-if="auth.isPro.value"
          class="toggle-label toggle-esm"
          style="margin-left: auto"
          :title="t('searchForm.priceModeTitle')"
        >
          <input v-model="localPriceMode" type="checkbox" />
          <span style="font-weight: 600">{{ t('searchForm.priceMode') }}</span>
        </label>
        <button
          v-else
          type="button"
          class="toggle-label toggle-esm toggle-esm-locked"
          style="margin-left: auto"
          :title="t('searchForm.priceModeLockedTitle')"
          @click="openPriceLockedNotice"
        >
          <span style="font-weight: 600">{{ t('searchForm.priceModeLocked') }}</span>
        </button>
      </div>

      <div v-if="localPriceMode" class="price-panel-box" style="margin-bottom: 20px">
        <div v-if="pricePresets.length > 0" class="price-presets-row">
          <span class="presets-intro">{{ t('searchForm.pricePresetsLabel') }}</span>
          <button
            v-for="preset in pricePresets"
            :key="preset.key"
            type="button"
            class="preset-chip"
            :class="{ active: isPricePresetActive(preset.min, preset.max) }"
            @click="applyPricePreset(preset.min, preset.max)"
          >
            {{ preset.label }}
            <span class="preset-range-meta"
              >({{ preset.min.toFixed(1) }}–{{ preset.max.toFixed(1) }})</span
            >
          </button>
        </div>

        <div class="price-sliders-container">
          <div class="slider-group">
            <div class="slider-header">
              <label>{{ t('searchForm.priceMin') }}</label>
              <span class="price-badge">{{ Number(localPriceMin).toFixed(1) }}</span>
            </div>
            <input
              type="range"
              class="styled-slider"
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
              <span class="price-badge">{{ Number(localPriceMax).toFixed(1) }}</span>
            </div>
            <input
              type="range"
              class="styled-slider"
              v-model.number="localPriceMax"
              :min="priceBounds.min"
              :max="priceBounds.max"
              step="0.1"
              @input="onPriceMaxInput"
            />
          </div>
        </div>

        <div
          class="price-live-counter"
          :class="{ 'is-warning': matchedInPriceRange.length > 40, 'is-empty': matchedInPriceRange.length === 0 }"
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
            ⚠️ {{ t('searchForm.priceLiveCountWarn') }}
          </span>
        </div>
      </div>

      <div class="multi-select-container" ref="athleteContainerRef">
        <label v-if="localPriceMode">{{ t('searchForm.pickLimit') }}</label>
        <label v-else>{{ t('searchForm.pickAthletes') }}</label>

        <div class="chips-box">
          <span v-for="name in localNames" :key="name" class="chip">
            {{ name }}
            <button type="button" @click="removeName(name)">&times;</button>
          </span>

          <div class="input-wrapper">
            <input
              v-model="nameInput"
              @focus="showDropdown = true"
              @input="showDropdown = true"
              @keydown="handleKeydown"
              type="text"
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
                {{ item.name }}
                <span v-if="'price' in item" class="badge price-autocomplete-badge">{{
                  Number(item.price).toFixed(1)
                }}</span>
              </li>
            </ul>
          </div>

          <div v-if="auth.isPro.value" class="saved-sets-toolbar">
            <div v-if="Object.keys(savedSets).length > 0" class="saved-sets-pills">
              <span class="sets-label">{{ t('searchForm.savedSets') }}</span>
              <span v-for="(_, sName) in savedSets" :key="sName" class="saved-set-pill">
                <button
                  type="button"
                  class="btn-load-set"
                  @click="loadSet(String(sName))"
                  :title="t('searchForm.loadSetTitle')"
                >
                  📋 {{ sName }}
                </button>
                <button
                  type="button"
                  class="btn-del-set"
                  @click="deleteSavedSet(String(sName))"
                  :title="t('searchForm.delSetTitle')"
                >
                  ✕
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
      </div>

      <!-- ZWIJANY PANEL KRYTERIÓW ZAAWANSOWANYCH -->
      <div class="advanced-filters-toggle" @click="showAdvancedFilters = !showAdvancedFilters">
        <span class="toggle-text">
          {{ t('searchForm.advToggle') }}
          <span v-if="activeCriteriaCount > 0" class="criteria-counter">{{ t('searchForm.advActive', { count: activeCriteriaCount }) }}</span>
        </span>
        <span class="toggle-icon">{{ showAdvancedFilters ? t('common.collapse') : t('common.expand') }}</span>
      </div>

      <div v-show="showAdvancedFilters" class="form-grid mt-4">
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
          <select v-model="localForm.hill_type">
            <option value="">{{ t('common.all') }}</option>
            <option v-for="(_, code) in dictionaries?.hills || {}" :key="code" :value="code">
              {{ formatHillType(String(code), undefined, true) }}
            </option>
          </select>
        </div>

        <div class="filter-group" style="position: relative">
          <label>{{ t('searchForm.catCycle') }}</label>
          <div class="dropdown-trigger" @click="showCategoryDropdown = !showCategoryDropdown">
            <span>{{
              localForm.category.length > 0 ? t('common.selectedCount', { count: localForm.category.length }) : t('common.all')
            }}</span>
            <span style="font-size: 0.8em; color: #94a3b8">{{
              showCategoryDropdown ? '▲' : '▼'
            }}</span>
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
          <select v-model="localForm.session_type">
            <option value="">{{ t('common.all') }}</option>
            <option v-for="(_, code) in dictionaries?.sessions || {}" :key="code" :value="code">
              {{ formatSessionType(String(code)) }}
            </option>
          </select>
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
          <div class="slider-header limit-slider-header" style="margin-bottom: 5px">
            <label class="limit-slider-label">
              {{ t('searchForm.lastJumpsLimit') }}
              <small v-if="!auth.isPro.value" class="limit-note">{{ t('searchForm.freeMax10') }}</small>
            </label>
            <span class="price-badge">{{ localForm.limit }}</span>
          </div>
          <input
            type="range"
            class="styled-slider"
            v-model.number="localForm.limit"
            min="1"
            :max="auth.isPro.value ? 100 : 10"
            step="1"
          />
        </div>
      </div>

      <!-- AKTYWNE FILTRY (ACTIVE CHIPS BAR) -->
      <div v-if="activeFiltersList.length > 0" class="active-filters-container">
        <span class="active-label">{{ t('searchForm.activeFilters') }}</span>
        <div class="active-chips-wrap">
          <span v-for="af in activeFiltersList" :key="af.key" class="active-filter-badge">
            {{ af.label }}
            <button type="button" class="btn-remove-chip" @click="af.clear()">&times;</button>
          </span>
        </div>
      </div>

      <div class="form-actions">
        <button type="submit" class="btn-submit" :disabled="loading">
          {{ loading ? t('searchForm.submittingBtn') : t('searchForm.submitBtn') }}
        </button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.search-form {
  background: var(--color-surface);
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 15px;
  margin-bottom: 20px;
}
.mt-4 {
  margin-top: 1rem;
}
.multi-select-container label {
  margin-bottom: 8px;
  display: block;
  font-size: 0.85em;
  color: var(--color-text-secondary);
  font-weight: 500;
}
.chips-box {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px;
  border: 1px solid var(--color-border);
  border-radius: 4px;
  background: var(--color-surface-subtle);
  align-items: center;
}
.chip {
  background: #0284c7;
  color: white;
  padding: 3px 10px;
  border-radius: 16px;
  font-size: 0.85em;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
.chip button {
  background: none;
  border: none;
  color: white;
  cursor: pointer;
  font-size: 1.2em;
  line-height: 1;
  padding: 0;
}
.chip button:hover {
  color: var(--color-text);
}
.input-wrapper {
  position: relative;
  flex-grow: 1;
}
.input-wrapper input {
  border: none;
  width: 100%;
  outline: none;
  padding: 4px;
  background: transparent;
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
  border-radius: 4px;
  max-height: 150px;
  overflow-y: auto;
  list-style: none;
  padding: 0;
  margin: 4px 0 0 0;
  z-index: 10;
  box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1);
}
.autocomplete-list li {
  padding: 8px 12px;
  cursor: pointer;
  font-size: 0.9em;
  border-bottom: 1px solid var(--color-border-subtle);
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.autocomplete-list li:hover {
  background: var(--color-surface-subtle);
  color: #38bdf8;
}
.autocomplete-list li.active-item {
  background: var(--color-surface-subtle);
  color: #38bdf8;
  font-weight: bold;
}
.place-list {
  max-height: 200px;
}
.price-autocomplete-badge {
  background: #fef08a;
  color: #854d0e;
}
.options-container {
  margin-bottom: 20px;
  padding-top: 15px;
}
.toggle-esm {
  background: lightgoldenrodyellow;
  padding: 8px 15px;
  border-radius: 6px;
  display: inline-flex;
  width: fit-content;
  border: dotted 2px;
}
.toggle-esm-locked {
  opacity: 0.8;
  cursor: pointer;
  color: var(--color-text-muted);
  font: inherit;
  border-color: var(--color-border);
  background: var(--color-surface-subtle);
  transition: all 0.15s ease;
}
.toggle-esm-locked:hover {
  opacity: 1;
  border-color: #94a3b8;
  background: var(--color-border);
  color: var(--color-text);
}
.price-panel-box {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.price-presets-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.preset-range-meta {
  font-weight: 500;
  opacity: 0.82;
  margin-left: 3px;
}
.price-live-counter {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 8px;
  background: var(--color-info-soft);
  border: 1px solid #bae6fd;
  color: var(--color-info-text);
  font-size: 0.83rem;
  font-weight: 600;
}
.price-live-counter.is-warning {
  background: var(--color-warning-soft);
  border-color: #fcd34d;
  color: var(--color-warning-text);
}
.price-live-counter.is-empty {
  background: var(--color-danger-soft);
  border-color: #fecaca;
  color: var(--color-danger-text);
}
.price-live-warn {
  font-weight: 700;
  font-size: 0.8rem;
}
.filter-group label.limit-slider-label {
  height: auto;
  min-height: 18px;
  margin-bottom: 0;
  flex: 1 1 auto;
  white-space: nowrap;
}
.limit-slider-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.limit-note {
  color: var(--color-text-muted);
  font-weight: 500;
  margin-left: 4px;
}
.saved-sets-toolbar {
  display: flex;
  align-items: center;
  gap: 15px;
  margin-top: 10px;
  margin-bottom: 15px;
  flex-wrap: wrap;
  width: 100%;
}
.filter-group label {
  display: block;
  height: 18px;
  line-height: 18px;
  font-size: 0.82em;
  font-weight: 500;
  color: var(--color-text-muted);
  margin-bottom: 4px;
}
.set-picker label {
  font-size: 0.85rem;
  color: var(--color-text-muted);
  font-weight: 500;
  margin-right: 5px;
}
.set-picker select {
  padding: 6px 12px;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  font-size: 0.85rem;
}
.btn-save-set {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  padding: 6px 12px;
  border-radius: 6px;
  cursor: pointer;
  font-weight: 500;
  font-size: 0.85rem;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
  transition: all 0.2s;
}
.btn-save-set:hover {
  background: var(--color-border);
  border-color: #94a3b8;
}
.save-set-inline-modal {
  display: flex;
  gap: 5px;
  align-items: center;
}
.save-set-inline-modal input {
  padding: 6px 10px;
  font-size: 0.85rem;
  border: 1px solid #8b5cf6;
  border-radius: 6px;
}
.btn-confirm-save {
  background: #0284c7;
  color: white;
  border: none;
  padding: 6px 12px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 0.85rem;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
}
.btn-cancel-save {
  background: var(--color-border);
  color: var(--color-text-muted);
  border: none;
  padding: 6px 12px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 0.85rem;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
}
.checkbox-list-container {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 120px;
  overflow-y: auto;
  border: 1px solid var(--color-border);
  border-radius: 4px;
  padding: 8px;
  background: var(--color-surface);
  scrollbar-width: thin;
}
.list-checkbox {
  font-size: 0.9em;
  margin-bottom: 0;
}
.dropdown-trigger {
  padding: 8px 12px;
  border: 1px solid var(--color-border);
  border-radius: 4px;
  background: var(--color-surface);
  cursor: pointer;
  font-size: 1em;
  display: flex;
  justify-content: space-between;
  align-items: center;
  user-select: none;
}
.dropdown-trigger:hover {
  border-color: #94a3b8;
  background: var(--color-surface-subtle);
}
.custom-dropdown {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  z-index: 50;
  margin-top: 4px;
  box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1);
}

/* SZYBKIE PRESETY */
.quick-presets-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 10px 14px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: 8px;
  margin-bottom: 16px;
}

.presets-intro {
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--color-text-muted);
}

.preset-chip {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  padding: 4px 10px;
  border-radius: 9999px;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s ease;
}

.preset-chip:hover {
  border-color: #0284c7;
  color: #0284c7;
  background: var(--color-info-soft);
}

.preset-chip.active {
  background: #0284c7;
  color: white;
  border-color: #0284c7;
}

.preset-chip.reset-chip {
  margin-left: auto;
  color: var(--color-text-muted);
  border-style: dashed;
}

.preset-chip.reset-chip:hover {
  color: #dc2626;
  border-color: #dc2626;
  background: var(--color-danger-soft);
}

/* AKORDEON FILTRÓW ZAAWANSOWANYCH */
.advanced-filters-toggle {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 14px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: 8px;
  cursor: pointer;
  user-select: none;
  transition: background 0.15s ease;
  margin-top: 14px;
}

.advanced-filters-toggle:hover {
  background: var(--color-border);
}

.toggle-text {
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--color-text-secondary);
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.criteria-counter {
  background: #0284c7;
  color: white;
  font-size: 0.7rem;
  padding: 2px 7px;
  border-radius: 9999px;
  font-weight: 800;
}

.toggle-icon {
  font-size: 0.78rem;
  font-weight: 700;
  color: #0284c7;
  white-space: nowrap;
}

/* AKTYWNE CHIPSY */
.active-filters-container {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  background: var(--color-info-soft);
  border: 1px solid #bae6fd;
  border-radius: 8px;
  margin-top: 14px;
  margin-bottom: 6px;
  flex-wrap: wrap;
}

.active-label {
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--color-info-text);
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
  background: var(--color-surface);
  border: 1px solid #93c5fd;
  color: var(--color-info-text);
  padding: 2px 8px;
  border-radius: 9999px;
  font-size: 0.75rem;
  font-weight: 600;
}

.btn-remove-chip {
  background: none;
  border: none;
  color: #93c5fd;
  font-size: 1.05rem;
  line-height: 1;
  cursor: pointer;
  padding: 0;
  font-weight: 700;
}

.btn-remove-chip:hover {
  color: #1e3a8a;
}

.btn-clear-all-link {
  background: none;
  border: none;
  color: #ef4444;
  font-size: 0.75rem;
  font-weight: 700;
  cursor: pointer;
  text-decoration: underline;
  margin-left: 6px;
}

.form-actions {
  display: flex;
  gap: 15px;
  align-items: center;
  margin-top: 10px;
}

.btn-clear {
  background: var(--color-surface);
  color: var(--color-text-muted);
  border: 1px solid var(--color-border);
  padding: 12px 20px;
  border-radius: 6px;
  font-size: 1rem;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  white-space: nowrap;
}

.btn-clear:hover {
  background: var(--color-surface-subtle);
  color: var(--color-text);
  border-color: #94a3b8;
}

/* Upewnij się, że .btn-submit nie zajmuje już 100% szerokości sam z siebie,
   tylko wypełnia wolną przestrzeń obok przycisku czyszczenia */
.btn-submit {
  flex-grow: 1;
  /* (resztę właściwości btn-submit masz już w globalnym main.css) */
}

/* Responsive Form */
@media (max-width: 768px), (max-width: 960px) and (max-height: 520px) {
  .form-grid {
    grid-template-columns: 1fr;
    gap: 10px;
  }
  .quick-presets-bar {
    padding: 8px 10px;
    gap: 6px;
  }
  .preset-chip {
    font-size: 0.74rem;
    padding: 4px 9px;
  }
  .toggle-esm {
    padding: 5px 10px;
    font-size: 0.76rem;
  }
  .advanced-filters-toggle {
    padding: 8px 10px;
  }
  .toggle-text,
  .toggle-icon {
    font-size: 0.76rem;
  }
  .dropdown-trigger {
    font-size: 0.82rem;
    padding: 7px 9px;
  }
  .price-sliders-container {
    flex-direction: column;
    gap: 14px;
    padding: 10px 12px;
  }
  .form-actions {
    flex-direction: column;
    width: 100%;
  }
  .btn-clear,
  .btn-submit {
    width: 100%;
    padding: 12px;
    font-size: 0.9rem;
  }
  .chips-box {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
  }
  .chip {
    font-size: 0.76rem;
    padding: 3px 8px;
  }
  .saved-sets-toolbar {
    flex-direction: column;
    align-items: stretch;
  }
}

.header-flex-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.saved-sets-pills {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.sets-label {
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--color-text-muted);
}

.saved-set-pill {
  display: inline-flex;
  align-items: center;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  border-radius: 999px;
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
  font-size: 0.72rem;
  font-weight: 700;
  padding: 4px 8px;
  cursor: pointer;
}

.btn-del-set:hover {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
}

.search-collapsed-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  margin-bottom: 12px;
  background: var(--color-surface);
  border: 1px solid #bae6fd;
  border-left: 4px solid #0284c7;
}

.scb-info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.scb-title {
  font-size: 0.84rem;
  font-weight: 700;
  color: var(--color-text);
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
  border: 1px solid #bae6fd;
  background: var(--color-info-soft);
  color: var(--color-info-text);
  font-size: 0.76rem;
  font-weight: 700;
  padding: 6px 10px;
  border-radius: 7px;
  white-space: nowrap;
  cursor: pointer;
}

.mobile-only-inline {
  display: none;
}

@media (max-width: 768px) {
  .mobile-only-inline {
    display: inline-flex;
  }
}
</style>
