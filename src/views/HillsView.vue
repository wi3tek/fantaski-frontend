<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import SkiLoader from '@/components/SkiLoader.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import AppSelect, { type AppSelectOption } from '@/components/AppSelect.vue'
import { api, clearApiCache } from '@/api/client'
import { useAuth } from '@/stores/auth'
import { useI18n } from '@/i18n'

const auth = useAuth()
const { t, formatSessionsCount } = useI18n()

interface HillVersion {
  hill_id: string
  place?: string | null
  country_code?: string | null
  size?: number | null
  unit?: string | null
  type?: string | null
  k_point?: number | null
  meter_value?: number | null
  year_built?: number | null
  record?: number | null
  record_holder?: string | null
  is_current: boolean
  last_session_date?: string | null
  last_season?: string | null
  total_sessions?: number
}

interface HillTypeGroup {
  type: string
  label: string
  current_version: HillVersion
  versions: HillVersion[]
  versions_count: number
}

interface HillComplex {
  place: string
  country_code: string
  total_types: number
  types: HillTypeGroup[]
}

const complexes = ref<HillComplex[]>([])
const loading = ref(true)
const searchQuery = ref('')
const selectedTypeFilter = ref<string>('ALL') // 'ALL', 'FLYING', 'LARGE', 'NORMAL'

// Rozwijanie historii wersji (klucz: `${place}_${type}`)
const expandedHistories = ref<Record<string, boolean>>({})

// Zarządzanie wiadomościami
const message = ref<{ type: 'success' | 'error'; text: string } | null>(null)
const isSaving = ref(false)

// Modale
const showAddModal = ref(false)
const showEditModal = ref(false)
const showConfirmModal = ref(false)
const confirmAction = ref<{ title: string; text: string; action: () => Promise<void> } | null>(null)

// Formularze
const hillForm = ref<Partial<HillVersion> & { is_new_complex?: boolean }>({
  unit: 'HS',
  type: 'LARGE',
  is_current: true,
})

const editingVersionId = ref<string | null>(null)

// --- Łączenie duplikatów skoczni (Admin Merge) ---
const selectedMergeIds = ref<string[]>([])
const targetMergeId = ref<string>('')

const selectedMergeHills = computed(() => {
  const map: Record<string, HillVersion> = {}
  for (const c of complexes.value) {
    for (const tg of c.types) {
      for (const v of tg.versions) {
        map[v.hill_id] = v
      }
    }
  }
  return selectedMergeIds.value.map((id) => map[id]).filter((v): v is HillVersion => !!v)
})

const mergeTargetOptions = computed<AppSelectOption[]>(() =>
  selectedMergeHills.value.map((mh) => ({
    value: mh.hill_id,
    label: `${mh.place} (${mh.hill_id}) — ${formatSessionsCount(mh.total_sessions || 0)}`,
  })),
)

const hillTypeOptions = computed<AppSelectOption[]>(() => [
  { value: 'LARGE', label: t('hills.optLarge') },
  { value: 'NORMAL', label: t('hills.optNormal') },
  { value: 'FLYING', label: t('hills.optFlying') },
  { value: 'SMALL', label: t('hills.optSmall') },
])

const hillUnitFullOptions = computed<AppSelectOption[]>(() => [
  { value: 'HS', label: t('hills.optHsFull') },
  { value: 'K', label: t('hills.optKFull') },
])

const hillUnitShortOptions: AppSelectOption[] = [
  { value: 'HS', label: 'HS' },
  { value: 'K', label: 'K' },
]

const mergeCompatibilityError = computed(() => {
  const list = selectedMergeHills.value
  if (list.length < 2) return null
  const types = new Set(list.map((h) => (h.type || 'LARGE').toUpperCase()))
  const sizes = new Set(list.map((h) => Number(h.size || 0)))
  if (types.size > 1 || sizes.size > 1) {
    return t('hills.mergeCompatibilityErr')
  }
  return null
})

const toggleMergeSelection = (version: HillVersion) => {
  const idx = selectedMergeIds.value.indexOf(version.hill_id)
  if (idx > -1) {
    selectedMergeIds.value.splice(idx, 1)
  } else {
    selectedMergeIds.value.push(version.hill_id)
  }
  if (!selectedMergeIds.value.includes(targetMergeId.value)) {
    const preferred =
      selectedMergeHills.value.find((h) => h.is_current) || selectedMergeHills.value[0]
    targetMergeId.value = preferred ? preferred.hill_id : ''
  }
}

const clearMergeSelection = () => {
  selectedMergeIds.value = []
  targetMergeId.value = ''
}

const handleMergeHills = () => {
  if (selectedMergeIds.value.length < 2 || mergeCompatibilityError.value) return
  const targetId = targetMergeId.value || selectedMergeIds.value[0] || ''
  const others = selectedMergeIds.value.filter((id) => id !== targetId).join(', ')
  confirmAction.value = {
    title: t('hills.mergeConfirmTitle', { count: selectedMergeIds.value.length }),
    text: t('hills.mergeConfirmText', { others, targetId }),
    action: async () => {
      try {
        const res = await api.post<any>('/hills/merge', {
          source_hill_ids: selectedMergeIds.value,
          target_hill_id: targetId,
        })
        clearApiCache('/hills')
        clearMergeSelection()
        showMessage('success', res.message || t('hills.mergeSuccess'))
        await fetchHierarchy()
      } catch (err: any) {
        showMessage('error', err.message || t('hills.mergeError'))
      }
    },
  }
  showConfirmModal.value = true
}

const resolveDisplayHillType = (typeGroup: any) => {
  const size = Number(typeGroup?.current_version?.size || 0)
  const raw = String(typeGroup?.type || '').toUpperCase()
  if (size > 0 && size < 85) return 'MEDIUM'
  if (size >= 85 && size <= 109 && raw === 'LARGE') return 'NORMAL'
  return raw || 'LARGE'
}

const formatHillTypeName = (type: string) => {
  const code = String(type || '').toUpperCase()
  const key = `hill.${code}`
  const translated = t(key)
  if (translated !== key) return translated
  return t('common.hill')
}

// Pobieranie hierarchii z backendu
const fetchHierarchy = async () => {
  loading.value = true
  try {
    const data = await api.get<HillComplex[]>('/hills/hierarchy', { cacheTtlMs: 60000 })
    complexes.value = data
  } catch (e: any) {
    console.error('Błąd pobierania hierarchii skoczni:', e)
    showMessage('error', t('hills.errFetchHierarchy'))
  } finally {
    loading.value = false
  }
}

// Filtrowanie miejscowości i rodzajów
const filteredComplexes = computed(() => {
  const q = searchQuery.value.toLowerCase().trim()
  const filterType = selectedTypeFilter.value

  return complexes.value
    .map((complex) => {
      let matchingTypes = complex.types
      if (filterType !== 'ALL') {
        matchingTypes = matchingTypes.filter((tg) => tg.type === filterType)
      }
      if (matchingTypes.length === 0) return null

      if (q) {
        const placeMatch = complex.place.toLowerCase().includes(q)
        const countryMatch = complex.country_code.toLowerCase().includes(q)
        const versionMatch = matchingTypes.some((tg) =>
          tg.versions.some(
            (v) =>
              v.hill_id.toLowerCase().includes(q) ||
              (v.record_holder && v.record_holder.toLowerCase().includes(q)),
          ),
        )
        if (!placeMatch && !countryMatch && !versionMatch) return null
      }

      return {
        ...complex,
        types: matchingTypes,
      }
    })
    .filter((c): c is HillComplex => c !== null)
})

// Płaska lista wierszy do jednej lekkiej tabeli w stylu skijumping.pl
const flatHillRows = computed(() => {
  const rows: Array<{
    key: string
    complex: HillComplex
    typeGroup: HillTypeGroup
    displayType: string
    current: HillVersion
    olderVersionsCount: number
    isExpanded: boolean
  }> = []

  for (const complex of filteredComplexes.value) {
    for (const typeGroup of complex.types) {
      rows.push({
        key: `${complex.place}__${typeGroup.type}`,
        complex,
        typeGroup,
        displayType: resolveDisplayHillType(typeGroup),
        current: typeGroup.current_version,
        olderVersionsCount: Math.max(0, typeGroup.versions.length - 1),
        isExpanded: isHistoryExpanded(complex.place, typeGroup.type),
      })
    }
  }
  return rows
})

// Statystyki
const stats = computed(() => {
  const complexesCount = complexes.value.length
  let totalTypes = 0
  let totalVersions = 0

  complexes.value.forEach((c) => {
    totalTypes += c.types.length
    c.types.forEach((tg) => {
      totalVersions += tg.versions.length
    })
  })

  return { complexesCount, totalTypes, totalVersions }
})

const toggleHistory = (place: string, type: string) => {
  const key = `${place}_${type}`
  expandedHistories.value[key] = !expandedHistories.value[key]
}

const isHistoryExpanded = (place: string, type: string) => {
  return !!expandedHistories.value[`${place}_${type}`]
}

const showMessage = (type: 'success' | 'error', text: string) => {
  message.value = { type, text }
  setTimeout(() => {
    message.value = null
  }, 4500)
}

// --- ADMIN AKCJE ---

const handleSetCurrent = (version: HillVersion) => {
  confirmAction.value = {
    title: t('hills.setCurrentTitleConfirm'),
    text: t('hills.setCurrentTextConfirm', {
      hillId: version.hill_id,
      unit: version.unit || 'HS',
      size: version.size ?? '',
      kPoint: version.k_point || '?',
      place: version.place ?? '',
    }),
    action: async () => {
      try {
        await api.post(`/hills/${encodeURIComponent(version.hill_id)}/set-current`)
        clearApiCache('/hills')
        showMessage('success', t('hills.setCurrentSuccess', { hillId: version.hill_id }))
        await fetchHierarchy()
      } catch (err: any) {
        showMessage('error', err.message || t('hills.setCurrentError'))
      }
    },
  }
  showConfirmModal.value = true
}

const openAddModal = (targetComplex?: HillComplex, targetType?: string) => {
  hillForm.value = {
    place: targetComplex ? targetComplex.place : '',
    country_code: targetComplex ? targetComplex.country_code : '',
    type: targetType || 'LARGE',
    unit: 'HS',
    is_current: true,
    size: undefined,
    k_point: undefined,
    meter_value: undefined,
    record: undefined,
    record_holder: '',
    year_built: undefined,
    is_new_complex: !targetComplex,
  }
  showAddModal.value = true
}

const saveNewVersion = async () => {
  if (!auth.isAdmin.value) return
  if (!hillForm.value.place || !hillForm.value.size) {
    showMessage('error', t('hills.errRequiredFields'))
    return
  }

  isSaving.value = true
  try {
    const payload = {
      place: hillForm.value.place.trim(),
      country_code: (hillForm.value.country_code || 'UNK').toUpperCase().trim(),
      size: Number(hillForm.value.size),
      unit: hillForm.value.unit || 'HS',
      type: hillForm.value.type || 'LARGE',
      k_point: hillForm.value.k_point ? Number(hillForm.value.k_point) : null,
      meter_value: hillForm.value.meter_value ? Number(hillForm.value.meter_value) : null,
      record: hillForm.value.record ? Number(hillForm.value.record) : null,
      record_holder: hillForm.value.record_holder?.trim() || null,
      year_built: hillForm.value.year_built ? Number(hillForm.value.year_built) : null,
      is_current: !!hillForm.value.is_current,
    }

    await api.post('/hills/version', payload)
    clearApiCache('/hills')
    showAddModal.value = false
    showMessage('success', t('hills.addVersionSuccess', { place: payload.place }))
    await fetchHierarchy()
  } catch (err: any) {
    showMessage('error', err.message || t('hills.addVersionError'))
  } finally {
    isSaving.value = false
  }
}

const openEditModal = (version: HillVersion) => {
  editingVersionId.value = version.hill_id
  hillForm.value = {
    place: version.place,
    country_code: version.country_code,
    size: version.size,
    unit: version.unit || 'HS',
    type: version.type || 'LARGE',
    k_point: version.k_point,
    meter_value: version.meter_value,
    record: version.record,
    record_holder: version.record_holder || '',
    year_built: version.year_built,
    is_current: version.is_current,
  }
  showEditModal.value = true
}

const saveEditVersion = async () => {
  if (!auth.isAdmin.value) return
  if (!editingVersionId.value) return

  isSaving.value = true
  try {
    const payload = {
      place: hillForm.value.place?.trim(),
      country_code: hillForm.value.country_code?.toUpperCase().trim(),
      size: hillForm.value.size ? Number(hillForm.value.size) : null,
      unit: hillForm.value.unit || 'HS',
      type: hillForm.value.type,
      k_point: hillForm.value.k_point ? Number(hillForm.value.k_point) : null,
      meter_value: hillForm.value.meter_value ? Number(hillForm.value.meter_value) : null,
      record: hillForm.value.record ? Number(hillForm.value.record) : null,
      record_holder: hillForm.value.record_holder?.trim() || null,
      year_built: hillForm.value.year_built ? Number(hillForm.value.year_built) : null,
      is_current: hillForm.value.is_current,
    }

    await api.put(`/hills/${encodeURIComponent(editingVersionId.value)}`, payload)
    clearApiCache('/hills')
    showEditModal.value = false
    showMessage('success', t('hills.editVersionSuccess', { hillId: editingVersionId.value }))
    await fetchHierarchy()
  } catch (err: any) {
    showMessage('error', err.message || t('hills.editVersionError'))
  } finally {
    isSaving.value = false
  }
}

const handleDeleteVersion = (version: HillVersion) => {
  confirmAction.value = {
    title: t('hills.delConfirmTitle'),
    text: t('hills.delConfirmText', { hillId: version.hill_id }),
    action: async () => {
      try {
        await api.delete(`/hills/${encodeURIComponent(version.hill_id)}`)
        clearApiCache('/hills')
        showMessage('success', t('hills.delSuccess', { hillId: version.hill_id }))
        await fetchHierarchy()
      } catch (err: any) {
        showMessage('error', err.message || t('hills.delError'))
      }
    },
  }
  showConfirmModal.value = true
}

const executeConfirmAction = async () => {
  if (!confirmAction.value) return
  isSaving.value = true
  try {
    await confirmAction.value.action()
  } finally {
    isSaving.value = false
    showConfirmModal.value = false
    confirmAction.value = null
  }
}

onMounted(() => {
  fetchHierarchy()
})
</script>

<template>
  <div class="page hills-page">
    <!-- Nagłówek widoku -->
    <div class="header-row">
      <div>
        <div class="title-with-badge">
          <h2>{{ t('nav.hills') }}</h2>
          <span class="hierarchy-pill">{{ stats.complexesCount }} · {{ stats.totalTypes }} · {{ stats.totalVersions }}</span>
        </div>
        <p class="subtitle">
          {{ t('hills.desc') }}
        </p>
      </div>

      <button v-if="auth.isAdmin.value" type="button" @click="openAddModal()" class="btn-primary">
        {{ t('hills.addBtn') }}
      </button>
    </div>

    <!-- Zwarte statystyki zbiorcze -->
    <div class="stats-strip">
      <div class="stat-pill">
        <strong class="stat-num">{{ stats.complexesCount }}</strong>
        <span class="stat-lbl">{{ t('hills.statComplexes') }}</span>
      </div>
      <div class="stat-pill">
        <strong class="stat-num">{{ stats.totalTypes }}</strong>
        <span class="stat-lbl">{{ t('hills.statTypes') }}</span>
      </div>
      <div class="stat-pill">
        <strong class="stat-num">{{ stats.totalVersions }}</strong>
        <span class="stat-lbl">{{ t('hills.statVersions') }}</span>
      </div>
    </div>

    <!-- Pasek powiadomień -->
    <transition name="fade">
      <div v-if="message" :class="['alert', message.type]">
        <span>{{ message.text }}</span>
        <button type="button" class="alert-close" @click="message = null">✕</button>
      </div>
    </transition>

    <!-- Pasek filtrów -->
    <div class="filter-bar">
      <div class="search-box">
        <span class="search-icon">🔍</span>
        <input
          type="text"
          v-model="searchQuery"
          :placeholder="t('hills.searchPh')"
          class="search-input"
        />
        <button v-if="searchQuery" type="button" @click="searchQuery = ''" class="clear-search">✕</button>
      </div>

      <div class="type-filter-group">
        <button
          type="button"
          :class="['filter-btn', { active: selectedTypeFilter === 'ALL' }]"
          @click="selectedTypeFilter = 'ALL'"
        >
          {{ t('hills.filterAll') }}
        </button>
        <button
          type="button"
          :class="['filter-btn', { active: selectedTypeFilter === 'FLYING' }]"
          @click="selectedTypeFilter = 'FLYING'"
        >
          {{ t('hills.filterFlying') }}
        </button>
        <button
          type="button"
          :class="['filter-btn', { active: selectedTypeFilter === 'LARGE' }]"
          @click="selectedTypeFilter = 'LARGE'"
        >
          {{ t('hills.filterLarge') }}
        </button>
        <button
          type="button"
          :class="['filter-btn', { active: selectedTypeFilter === 'NORMAL' }]"
          @click="selectedTypeFilter = 'NORMAL'"
        >
          {{ t('hills.filterNormal') }}
        </button>
      </div>

      <span class="count-badge">{{ t('hills.visibleCount', { count: filteredComplexes.length }) }}</span>
    </div>

    <!-- Pasek łączenia skoczni (tylko ADMIN) -->
    <div v-if="auth.isAdmin.value && selectedMergeHills.length > 0" class="admin-merge-sticky-bar">
      <div class="merge-bar-top">
        <div class="merge-title-row">
          <strong>{{ t('hills.mergeTitle', { count: selectedMergeHills.length }) }}</strong>
          <button type="button" @click="clearMergeSelection" class="btn-clear-merge">{{ t('common.clear') }}</button>
        </div>
        <div class="merge-chips">
          <span v-for="mh in selectedMergeHills" :key="mh.hill_id" class="merge-chip">
            <code>{{ mh.hill_id }}</code> ({{ mh.unit || 'HS' }}{{ mh.size }})
            <button type="button" @click="toggleMergeSelection(mh)">&times;</button>
          </span>
        </div>
      </div>

      <div v-if="mergeCompatibilityError" class="merge-error-msg">
        ⚠️ {{ mergeCompatibilityError }}
      </div>

      <div class="merge-bar-actions">
        <div v-if="selectedMergeHills.length >= 2 && !mergeCompatibilityError" class="merge-target-picker">
          <label>{{ t('hills.targetCanonical') }}</label>
          <AppSelect
            v-model="targetMergeId"
            class="merge-select"
            size="sm"
            :title="t('hills.targetCanonical')"
            :options="mergeTargetOptions"
          />
        </div>
        <button
          type="button"
          class="btn-merge-submit"
          :disabled="selectedMergeHills.length < 2 || !!mergeCompatibilityError || isSaving"
          @click="handleMergeHills"
        >
          {{ t('hills.mergeBtn', { count: selectedMergeHills.length }) }}
        </button>
      </div>
    </div>

    <!-- Stan ładowania -->
    <SkiLoader v-if="loading">{{ t('hills.loading') }}</SkiLoader>

    <!-- Jedna czysta tabela w stylu skijumping.pl -->
    <div v-else-if="flatHillRows.length > 0" class="sj-table-wrap hills-table-wrap">
      <table class="sj-table sj-sticky-first hills-table">
        <thead>
          <tr>
            <th>{{ t('common.place') }}</th>
            <th class="sj-center col-country">{{ t('common.country') }}</th>
            <th>{{ t('hills.colProfileHs') }}</th>
            <th class="sj-num">{{ t('hills.kPointSpec') }}</th>
            <th>{{ t('hills.thRecord') }}</th>
            <th class="sj-num">{{ t('hills.colSessions') }}</th>
            <th class="sj-num">{{ t('common.actions') }}</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="row in flatHillRows" :key="row.key">
            <tr :class="{ 'row-expanded': row.isExpanded }">
              <td class="td-place">
                <div class="place-cell">
                  <CountryFlag :code="row.complex.country_code" size="sm" />
                  <span class="place-name">{{ row.complex.place }}</span>
                </div>
              </td>
              <td class="sj-center col-country">
                <span class="sj-micro-tag">{{ row.complex.country_code }}</span>
              </td>
              <td class="td-profile">
                <div class="profile-cell">
                  <span :class="['hill-type-pill', row.displayType.toLowerCase()]">
                    {{ formatHillTypeName(row.displayType) }}
                  </span>
                  <strong class="hs-val">{{ row.current.unit || 'HS' }} {{ row.current.size }}</strong>
                </div>
              </td>
              <td class="sj-num">
                <span v-if="row.current.k_point" class="k-val">K-{{ row.current.k_point }}</span>
                <span v-else class="text-dim">—</span>
              </td>
              <td class="td-record">
                <div v-if="row.current.record" class="record-cell">
                  <strong class="record-dist">{{ row.current.record }} m</strong>
                  <span v-if="row.current.record_holder" class="record-holder">
                    {{ row.current.record_holder }}
                  </span>
                </div>
                <span v-else class="text-dim">—</span>
              </td>
              <td class="sj-num">
                <span
                  v-if="row.current.total_sessions"
                  class="sessions-count"
                  :title="row.current.last_session_date ? `${t('hills.lastDate')} ${row.current.last_session_date}` : ''"
                >
                  <strong>{{ row.current.total_sessions }}</strong>
                  <small v-if="row.current.last_season" class="season-dim">({{ row.current.last_season }})</small>
                </span>
                <span v-else class="text-dim">0</span>
              </td>
              <td class="sj-num td-actions">
                <div class="row-actions">
                  <template v-if="auth.isAdmin.value">
                    <label class="merge-checkbox-label compact" :title="t('hills.mergeCheckboxTitle')">
                      <input
                        type="checkbox"
                        :checked="selectedMergeIds.includes(row.current.hill_id)"
                        @change="toggleMergeSelection(row.current)"
                      />
                    </label>
                    <button
                      type="button"
                      @click="openEditModal(row.current)"
                      class="btn-mini edit"
                      :title="t('hills.editCurrentTitle')"
                    >
                      ✏️
                    </button>
                    <button
                      type="button"
                      @click="openAddModal(row.complex, row.typeGroup.type)"
                      class="btn-mini add"
                      :title="t('hills.addVersionTitle')"
                    >
                      +
                    </button>
                  </template>
                  <button
                    v-if="row.olderVersionsCount > 0 || auth.isAdmin.value"
                    type="button"
                    class="btn-versions-toggle"
                    :class="{ expanded: row.isExpanded }"
                    @click="toggleHistory(row.complex.place, row.typeGroup.type)"
                    :title="t('hills.historyLabel', { count: row.typeGroup.versions.length })"
                  >
                    <span>{{ t('hills.versionsBtn', { count: row.typeGroup.versions.length }) }}</span>
                    <span class="chevron">{{ row.isExpanded ? '▴' : '▾' }}</span>
                  </button>
                  <span v-else class="text-dim">—</span>
                </div>
              </td>
            </tr>

            <!-- Pod-wiersz z historią wersji obiektu -->
            <tr v-if="row.isExpanded" class="versions-subrow">
              <td colspan="7" class="versions-subcell">
                <div class="sj-table-wrap subtable-wrap">
                  <table class="sj-table density-compact sj-table--no-zebra sub-versions-table">
                    <thead>
                      <tr>
                        <th>{{ t('common.status') }}</th>
                        <th>{{ t('hills.thVersionId') }}</th>
                        <th>{{ t('hills.thParams') }}</th>
                        <th>{{ t('hills.thRecord') }}</th>
                        <th>{{ t('hills.thSessionsLast') }}</th>
                        <th v-if="auth.isAdmin.value" class="sj-num">{{ t('hills.thManage') }}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr
                        v-for="ver in row.typeGroup.versions"
                        :key="ver.hill_id"
                        :class="{ 'current-row': ver.is_current }"
                      >
                        <td>
                          <span v-if="ver.is_current" class="status-badge current">
                            {{ t('hills.statusCurrent') }}
                          </span>
                          <span v-else class="status-badge historical">
                            {{ t('hills.statusHistorical') }}
                          </span>
                        </td>
                        <td>
                          <code class="hill-code">{{ ver.hill_id }}</code>
                        </td>
                        <td>
                          <strong>{{ ver.unit || 'HS' }} {{ ver.size }}</strong>
                          <span v-if="ver.k_point" class="k-dim"> (K-{{ ver.k_point }})</span>
                        </td>
                        <td>
                          <span v-if="ver.record">
                            <strong>{{ ver.record }} m</strong>
                            <small v-if="ver.record_holder" class="holder-dim">
                              · {{ ver.record_holder }}
                            </small>
                          </span>
                          <span v-else class="text-dim">—</span>
                        </td>
                        <td>
                          <span v-if="ver.total_sessions">
                            {{ formatSessionsCount(ver.total_sessions) }}
                            <small v-if="ver.last_season" class="season-dim">
                              ({{ t('hills.lastSeason', { season: ver.last_season }) }})
                            </small>
                          </span>
                          <span v-else class="text-dim">—</span>
                        </td>
                        <td v-if="auth.isAdmin.value" class="sj-num">
                          <div class="actions-flex">
                            <label class="merge-checkbox-label compact" :title="t('hills.mergeCompactTitle')">
                              <input
                                type="checkbox"
                                :checked="selectedMergeIds.includes(ver.hill_id)"
                                @change="toggleMergeSelection(ver)"
                              />
                            </label>
                            <button
                              v-if="!ver.is_current"
                              type="button"
                              @click="handleSetCurrent(ver)"
                              class="btn-set-current"
                              :title="t('hills.setCurrentTitle')"
                            >
                              {{ t('hills.setCurrentBtn') }}
                            </button>
                            <button
                              type="button"
                              @click="openEditModal(ver)"
                              class="btn-mini edit"
                              :title="t('hills.editVerTitle')"
                            >
                              ✏️
                            </button>
                            <button
                              type="button"
                              @click="handleDeleteVersion(ver)"
                              class="btn-mini delete"
                              :title="t('hills.delVerTitle')"
                            >
                              🗑️
                            </button>
                          </div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>

    <!-- Pusty wynik filtrowania -->
    <div v-else class="no-results-card">
      <span class="no-results-icon">🏔️</span>
      <h3>{{ t('hills.emptyTitle') }}</h3>
      <p>{{ t('hills.emptyDesc') }}</p>
      <button type="button" @click="searchQuery = ''; selectedTypeFilter = 'ALL'" class="btn-primary">
        {{ t('common.clearFilters') }}
      </button>
    </div>

    <!-- Modal dodawania nowej skoczni / wersji -->
    <div v-if="showAddModal && auth.isAdmin.value" class="modal-overlay" @click.self="showAddModal = false">
      <div class="modal-card">
        <div class="modal-header">
          <h3>{{ t('hills.modalAddTitle') }}</h3>
          <button type="button" class="modal-close-btn" @click="showAddModal = false">✕</button>
        </div>
        <p class="modal-subtitle">
          {{ t('hills.modalAddSub') }}
        </p>

        <div class="form-grid">
          <div class="form-group">
            <label>{{ t('hills.labelPlaceReq') }}</label>
            <input
              v-model="hillForm.place"
              :placeholder="t('hills.phPlace')"
              class="form-input"
            />
          </div>

          <div class="form-group">
            <label>{{ t('hills.labelCountryReq') }}</label>
            <input
              v-model="hillForm.country_code"
              :placeholder="t('hills.phCountry')"
              maxlength="3"
              class="form-input uppercase"
            />
          </div>

          <div class="form-group">
            <label>{{ t('hills.labelHillTypeReq') }}</label>
            <AppSelect
              v-model="hillForm.type"
              :title="t('hills.labelHillTypeReq')"
              :options="hillTypeOptions"
            />
          </div>

          <div class="form-group">
            <label>{{ t('hills.labelUnit') }}</label>
            <AppSelect
              v-model="hillForm.unit"
              :title="t('hills.labelUnit')"
              :options="hillUnitFullOptions"
            />
          </div>

          <div class="form-group">
            <label>{{ t('hills.labelSizeReq') }}</label>
            <input
              type="number"
              v-model="hillForm.size"
              placeholder="140"
              class="form-input"
            />
          </div>

          <div class="form-group">
            <label>{{ t('hills.labelKPoint') }}</label>
            <input
              type="number"
              step="0.5"
              v-model="hillForm.k_point"
              placeholder="125.0"
              class="form-input"
            />
          </div>

          <div class="form-group">
            <label>{{ t('hills.labelRecord') }}</label>
            <input
              type="number"
              step="0.5"
              v-model="hillForm.record"
              placeholder="147.0"
              class="form-input"
            />
          </div>

          <div class="form-group">
            <label>{{ t('hills.labelHolder') }}</label>
            <input
              v-model="hillForm.record_holder"
              placeholder="Yukiya Sato"
              class="form-input"
            />
          </div>

          <div class="form-group">
            <label>{{ t('hills.labelMeterVal') }}</label>
            <input
              type="number"
              step="0.1"
              v-model="hillForm.meter_value"
              placeholder="1.8"
              class="form-input"
            />
          </div>

          <div class="form-group checkbox-group">
            <label class="checkbox-label">
              <input type="checkbox" v-model="hillForm.is_current" />
              <span>{{ t('hills.markCurrent') }}</span>
            </label>
          </div>
        </div>

        <div class="modal-actions">
          <button type="button" @click="showAddModal = false" class="btn-cancel" :disabled="isSaving">
            {{ t('common.cancel') }}
          </button>
          <button type="button" @click="saveNewVersion" class="btn-primary" :disabled="isSaving">
            {{ isSaving ? t('hills.saving') : t('hills.saveNewBtn') }}
          </button>
        </div>
      </div>
    </div>

    <!-- Modal edycji wersji -->
    <div v-if="showEditModal && auth.isAdmin.value" class="modal-overlay" @click.self="showEditModal = false">
      <div class="modal-card">
        <div class="modal-header">
          <h3>{{ t('hills.modalEditTitleId', { id: editingVersionId || '' }) }}</h3>
          <button type="button" class="modal-close-btn" @click="showEditModal = false">✕</button>
        </div>
        <p class="modal-subtitle">
          {{ t('hills.modalEditSub') }}
        </p>

        <div class="form-grid">
          <div class="form-group">
            <label>{{ t('hills.labelPlaceShort') }}</label>
            <input v-model="hillForm.place" class="form-input" />
          </div>

          <div class="form-group">
            <label>{{ t('hills.labelCountryShort') }}</label>
            <input v-model="hillForm.country_code" maxlength="3" class="form-input uppercase" />
          </div>

          <div class="form-group">
            <label>{{ t('hills.labelHillTypeShort') }}</label>
            <AppSelect
              v-model="hillForm.type"
              :title="t('hills.labelHillTypeShort')"
              :options="hillTypeOptions"
            />
          </div>

          <div class="form-group">
            <label>{{ t('hills.labelUnitShort') }}</label>
            <AppSelect
              v-model="hillForm.unit"
              :title="t('hills.labelUnitShort')"
              :options="hillUnitShortOptions"
            />
          </div>

          <div class="form-group">
            <label>{{ t('hills.labelSizeShort') }}</label>
            <input type="number" v-model="hillForm.size" class="form-input" />
          </div>

          <div class="form-group">
            <label>{{ t('hills.labelKShort') }}</label>
            <input type="number" step="0.5" v-model="hillForm.k_point" class="form-input" />
          </div>

          <div class="form-group">
            <label>{{ t('hills.labelRecordShort') }}</label>
            <input type="number" step="0.5" v-model="hillForm.record" class="form-input" />
          </div>

          <div class="form-group">
            <label>{{ t('hills.labelHolder') }}</label>
            <input v-model="hillForm.record_holder" class="form-input" />
          </div>

          <div class="form-group">
            <label>{{ t('hills.labelMeterShort') }}</label>
            <input type="number" step="0.1" v-model="hillForm.meter_value" class="form-input" />
          </div>

          <div class="form-group checkbox-group">
            <label class="checkbox-label">
              <input type="checkbox" v-model="hillForm.is_current" />
              <span>{{ t('hills.markCurrentEdit') }}</span>
            </label>
          </div>
        </div>

        <div class="modal-actions">
          <button type="button" @click="showEditModal = false" class="btn-cancel" :disabled="isSaving">
            {{ t('common.cancel') }}
          </button>
          <button type="button" @click="saveEditVersion" class="btn-primary" :disabled="isSaving">
            {{ isSaving ? t('hills.saving') : t('hills.saveEditBtn') }}
          </button>
        </div>
      </div>
    </div>

    <!-- Modal potwierdzenia akcji -->
    <div v-if="showConfirmModal && confirmAction && auth.isAdmin.value" class="modal-overlay" @click.self="showConfirmModal = false">
      <div class="modal-card confirm-dialog">
        <div class="confirm-icon">⚠️</div>
        <h3>{{ confirmAction.title }}</h3>
        <p class="confirm-text">{{ confirmAction.text }}</p>

        <div class="modal-actions">
          <button type="button" @click="showConfirmModal = false" class="btn-cancel" :disabled="isSaving">
            {{ t('common.cancel') }}
          </button>
          <button type="button" @click="executeConfirmAction" class="btn-primary" :disabled="isSaving">
            {{ isSaving ? t('common.processing') : t('common.confirm') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.hills-page {
  background: var(--color-surface);
  padding: 20px 24px;
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-card);
}

.header-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 14px;
  border-bottom: 1px solid var(--color-border-subtle);
  padding-bottom: 12px;
  gap: 14px;
  flex-wrap: wrap;
}

.title-with-badge {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.header-row h2 {
  margin: 0;
  color: var(--color-text);
  font-size: 1.45rem;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.hierarchy-pill {
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-size: 0.74rem;
  font-weight: 700;
  padding: 2px 9px;
  border-radius: 999px;
  font-variant-numeric: tabular-nums;
}

.subtitle {
  margin: 4px 0 0 0;
  color: var(--color-text-muted);
  font-size: 0.86rem;
  line-height: 1.4;
}

/* Zwarty pasek statystyk */
.stats-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 14px;
}

.stat-pill {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 5px 11px;
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
}

.stat-num {
  font-size: 0.98rem;
  font-weight: 800;
  color: var(--color-primary);
  font-variant-numeric: tabular-nums;
}

.stat-lbl {
  font-size: 0.78rem;
  color: var(--color-text-muted);
  font-weight: 500;
}

/* Alert */
.alert {
  padding: 10px 14px;
  border-radius: var(--radius-md);
  margin-bottom: 14px;
  font-weight: 500;
  font-size: 0.86rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.alert.success {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
}
.alert.error {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border: 1px solid var(--color-danger-border);
}
.alert-close {
  background: none;
  border: none;
  color: inherit;
  font-size: 1rem;
  cursor: pointer;
  padding: 0 4px;
}

/* Filtry */
.filter-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 14px;
  gap: 10px;
  flex-wrap: wrap;
}

.search-box {
  position: relative;
  flex: 1;
  min-width: 240px;
}

.search-icon {
  position: absolute;
  left: 11px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--color-text-muted);
  font-size: 0.86rem;
  pointer-events: none;
}

.search-input {
  width: 100%;
  padding: 8px 34px 8px 32px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  font-size: 0.86rem;
  box-sizing: border-box;
  background: var(--color-surface-subtle);
  color: var(--color-text);
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.search-input:focus {
  outline: none;
  border-color: var(--color-primary);
  background: var(--color-surface);
}

.clear-search {
  position: absolute;
  right: 8px;
  top: 50%;
  transform: translateY(-50%);
  background: none;
  border: none;
  color: var(--color-text-muted);
  cursor: pointer;
  font-size: 0.86rem;
}

.type-filter-group {
  display: flex;
  gap: 4px;
  background: var(--color-surface-subtle);
  padding: 3px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border-subtle);
  flex-wrap: wrap;
}

.filter-btn {
  background: transparent;
  border: none;
  padding: 5px 10px;
  border-radius: var(--radius-sm);
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--color-text-secondary);
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.filter-btn:hover {
  color: var(--color-text);
}

.filter-btn.active {
  background: var(--color-surface);
  color: var(--color-primary);
  box-shadow: var(--shadow-card);
}

.count-badge {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  padding: 5px 10px;
  border-radius: 999px;
  color: var(--color-text-secondary);
  font-size: 0.78rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

/* Tabela skoczni w stylu skijumping.pl */
.hills-table-wrap {
  margin-top: 2px;
}

.place-cell {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.place-name {
  font-weight: 700;
  color: var(--color-text);
  white-space: nowrap;
}

.profile-cell {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  white-space: nowrap;
}

.hill-type-pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  border: 1px solid transparent;
}

.hill-type-pill.flying {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border-color: var(--color-danger-border);
}

.hill-type-pill.large {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border-color: var(--color-warning-border);
}

.hill-type-pill.normal,
.hill-type-pill.medium {
  background: var(--color-info-soft);
  color: var(--color-info-text);
  border-color: var(--color-info-border);
}

.hill-type-pill.small {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border-color: var(--color-success-border);
}

.hs-val {
  color: var(--color-primary);
  font-weight: 700;
  font-size: 0.84rem;
}

.k-val {
  color: var(--color-text-secondary);
  font-weight: 600;
}

.record-cell {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
}

.record-dist {
  color: var(--color-warning-text);
  font-weight: 700;
  white-space: nowrap;
}

.record-holder {
  color: var(--color-text-muted);
  font-size: 0.78rem;
}

.sessions-count {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  color: var(--color-text);
}

.season-dim,
.holder-dim,
.k-dim {
  color: var(--color-text-muted);
  font-size: 0.76rem;
}

.row-actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 5px;
}

.btn-versions-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.74rem;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.14s ease, color 0.14s ease, background-color 0.14s ease;
}

.btn-versions-toggle:hover {
  border-color: var(--color-primary);
  color: var(--color-primary);
  background: var(--color-primary-soft);
}

.btn-versions-toggle.expanded {
  border-color: var(--color-primary);
  color: var(--color-primary);
  background: var(--color-primary-soft);
}

.btn-versions-toggle .chevron {
  font-size: 0.72rem;
}

.hills-table tr.row-expanded > td {
  background-color: var(--table-hover-bg);
}

/* Pod-wiersz z wersjami */
.versions-subrow > td.versions-subcell {
  padding: 8px 12px 10px;
  background: var(--color-surface-subtle);
  border-bottom: 1px solid var(--color-border);
}

.subtable-wrap {
  border-color: var(--color-border-subtle);
}

.sub-versions-table tr.current-row {
  background: var(--color-success-soft) !important;
}

.status-badge {
  font-size: 0.72rem;
  font-weight: 700;
  white-space: nowrap;
}
.status-badge.current {
  color: var(--color-success-text);
}
.status-badge.historical {
  color: var(--color-text-muted);
}

.hill-code {
  font-family: var(--font-mono);
  font-size: 0.78rem;
  color: var(--color-text-secondary);
}

.actions-flex {
  display: inline-flex;
  justify-content: flex-end;
  align-items: center;
  gap: 5px;
}

.btn-set-current {
  background: var(--color-info-soft);
  border: 1px solid var(--color-info-border);
  color: var(--color-info-text);
  font-size: 0.74rem;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 4px;
  cursor: pointer;
  transition: filter 0.15s ease;
  white-space: nowrap;
}
.btn-set-current:hover {
  filter: brightness(0.95);
}

.btn-mini {
  background: var(--color-surface);
  border: 1px solid var(--color-border-strong);
  color: var(--color-text-secondary);
  padding: 3px 6px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 0.8rem;
  line-height: 1.1;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}
.btn-mini.edit:hover,
.btn-mini.add:hover {
  background: var(--color-primary-soft);
  border-color: var(--color-primary);
  color: var(--color-primary);
}
.btn-mini.delete:hover {
  background: var(--color-danger-soft);
  border-color: var(--color-danger-border);
  color: var(--color-danger-text);
}

/* Brak wyników */
.no-results-card {
  text-align: center;
  padding: 48px 20px;
  background: var(--color-surface-subtle);
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-lg);
  margin-top: 16px;
}

.no-results-icon {
  font-size: 2.5em;
  display: block;
  margin-bottom: 10px;
}

.no-results-card h3 {
  margin: 0 0 6px 0;
  color: var(--color-text);
}

.no-results-card p {
  margin: 0 0 16px 0;
  color: var(--color-text-muted);
}

/* Przyciski standardowe */
.btn-primary {
  background: var(--color-primary);
  color: #ffffff;
  padding: 8px 15px;
  border: none;
  border-radius: var(--radius-sm);
  font-weight: 600;
  font-size: 0.86rem;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  transition: background-color 0.15s ease;
}
.btn-primary:hover:not(:disabled) {
  background: var(--color-primary-hover);
}
.btn-primary:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.btn-cancel {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-strong);
  color: var(--color-text-secondary);
  padding: 8px 15px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-weight: 600;
  font-size: 0.86rem;
  transition: background-color 0.15s ease, color 0.15s ease;
}
.btn-cancel:hover:not(:disabled) {
  background: var(--color-border);
  color: var(--color-text);
}

/* Modal (pełne wsparcie Light & Dark Mode) */
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(2, 6, 23, 0.7);
  backdrop-filter: blur(3px);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 1000;
  padding: 20px;
}

.modal-card {
  background: var(--color-surface);
  color: var(--color-text);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  max-width: 620px;
  width: 100%;
  max-height: 90vh;
  overflow-y: auto;
  padding: 22px 24px;
  box-shadow: var(--shadow-elevated);
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 4px;
  gap: 10px;
}

.modal-header h3 {
  margin: 0;
  color: var(--color-text);
  font-size: 1.15rem;
  font-weight: 700;
}

.modal-close-btn {
  background: none;
  border: none;
  font-size: 1.2rem;
  color: var(--color-text-muted);
  cursor: pointer;
  padding: 2px 6px;
}
.modal-close-btn:hover {
  color: var(--color-text);
}

.modal-subtitle {
  margin: 0 0 16px 0;
  color: var(--color-text-muted);
  font-size: 0.85rem;
}

.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-bottom: 18px;
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.form-group label {
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.form-input {
  padding: 8px 11px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  font-size: 0.88rem;
  background: var(--color-surface-subtle);
  color: var(--color-text);
  box-sizing: border-box;
}

.form-input:focus {
  outline: none;
  border-color: var(--color-primary);
  background: var(--color-surface);
}

.checkbox-group {
  grid-column: span 2;
  margin-top: 4px;
}

.checkbox-label {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--color-text);
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 16px;
}

/* Potwierdzenie dialog */
.confirm-dialog {
  max-width: 440px;
  text-align: center;
}

.confirm-icon {
  font-size: 2.2rem;
  margin-bottom: 8px;
}

.confirm-dialog h3 {
  color: var(--color-text);
  margin: 0;
}

.confirm-text {
  color: var(--color-text-secondary);
  font-size: 0.9rem;
  line-height: 1.5;
  margin: 10px 0 18px 0;
}

.uppercase {
  text-transform: uppercase;
}
.text-dim {
  color: var(--color-text-muted);
}

/* Admin Merge Bar & Checkboxes */
.admin-merge-sticky-bar {
  position: sticky;
  top: 66px;
  z-index: 90;
  background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
  color: #f8fafc;
  border: 1px solid #334155;
  border-left: 4px solid #10b981;
  border-radius: var(--radius-lg);
  padding: 12px 16px;
  margin-bottom: 14px;
  box-shadow: var(--shadow-elevated);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.merge-bar-top {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.merge-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.btn-clear-merge {
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid #475569;
  color: #cbd5e1;
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 0.78em;
  cursor: pointer;
}

.merge-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.merge-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: #0b1329;
  border: 1px solid #334155;
  padding: 4px 8px;
  border-radius: 6px;
  font-size: 0.8em;
}
.merge-chip code {
  color: #38bdf8;
  font-family: var(--font-mono);
}
.merge-chip button {
  background: none;
  border: none;
  color: #94a3b8;
  cursor: pointer;
  padding: 0 2px;
}

.merge-error-msg {
  background: rgba(239, 68, 68, 0.2);
  border: 1px solid #ef4444;
  color: #fecaca;
  padding: 8px 12px;
  border-radius: 6px;
  font-size: 0.84em;
  font-weight: 600;
}

.merge-bar-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.merge-target-picker {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 240px;
}
.merge-target-picker label {
  color: #cbd5e1;
  font-size: 0.82em;
  white-space: nowrap;
}
.merge-select {
  background: #0f172a;
  color: #f8fafc;
  border-color: #475569;
  flex: 1;
}

.btn-merge-submit {
  background: #10b981;
  color: #064e3b;
  font-weight: 700;
  border: none;
  border-radius: 8px;
  padding: 9px 16px;
  cursor: pointer;
  transition: background 0.2s;
}
.btn-merge-submit:hover:not(:disabled) {
  background: #34d399;
}
.btn-merge-submit:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.merge-checkbox-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--color-info-text);
  background: var(--color-info-soft);
  border: 1px solid var(--color-info-border);
  padding: 3px 6px;
  border-radius: 4px;
  cursor: pointer;
}
.merge-checkbox-label.compact {
  padding: 3px 5px;
}

@media (max-width: 768px), (max-width: 960px) and (max-height: 520px) {
  .hills-page {
    padding: 12px 10px;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    overflow-x: clip;
    box-sizing: border-box;
  }
  .header-row {
    flex-direction: column;
    align-items: stretch;
  }
  .filter-bar {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }
  .search-box {
    min-width: 0;
    flex: none;
  }
  .type-filter-group {
    width: 100%;
  }
  .filter-btn {
    flex: 1 1 auto;
    text-align: center;
  }
  .col-country {
    display: none;
  }
  .form-grid {
    grid-template-columns: 1fr;
  }
  .checkbox-group {
    grid-column: span 1;
  }
  .merge-bar-actions {
    flex-direction: column;
    align-items: stretch;
  }
  .merge-target-picker {
    flex-direction: column;
    align-items: stretch;
  }
}
</style>
