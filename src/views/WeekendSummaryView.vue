<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import SkiLoader from '@/components/SkiLoader.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import AppIcon from '@/components/AppIcon.vue'
import { api, API_BASE_URL } from '@/api/client'
import { useAuth } from '@/stores/auth'
import { useI18n } from '@/i18n'
import { useAthletePackages } from '@/composables/useAthletePackages'
import { useTableDensity } from '@/composables/useTableDensity'

interface WeekendCell {
  session_id: string
  type: 'jump' | 'total' | 'wc_pts'
  round?: number | string | null
  distance?: number | null
  points?: number | null
  rank?: number | null
  status?: string | null
  speed?: number | null
  wind?: number | null
  wind_comp?: number | null
  gate?: number | string | null
  gate_comp?: number | null
}

interface WeekendColumn {
  key: string
  label: string
  group_key: string
  group_type: 'TRAINING' | 'TRIAL' | 'QUA' | 'COMPETITION' | string
  group_index: number
  sub_type: 'jump' | 'total' | 'wc_pts'
  round_index?: number
  session_id: string
  title?: string
  session_type?: string
  date?: string
  time?: string | null
  hill_size?: number | string | null
  hill_type?: string | null
  results_status?: string
  results_source?: string | null
  race_url?: string | null
  weather?: Record<string, any> | null
}

interface WeekendPendingSession {
  session_id: string
  title?: string
  session_type?: string
  date?: string
  time?: string | null
  results_status?: string
}

interface WeekendAthlete {
  key: string
  fis_code?: number | string | null
  name: string
  country?: string
  cells: Record<string, WeekendCell>
  weekend_wc_points: number
  best_total_points?: number | null
  best_rank?: number | null
  best_distance?: number | null
  comp_count: number
  jump_count: number
}

interface WeekendSummaryPayload {
  event_key: string
  event_id?: string | null
  place: string
  country?: string
  season?: string
  category_code?: string
  date_range: { min?: string; max?: string; label?: string }
  competitions_count: number
  sessions_count: number
  columns: WeekendColumn[]
  pending_sessions?: WeekendPendingSession[]
  athletes: WeekendAthlete[]
}

type SpecialSortKey =
  | '__virtual_pts_sum__'
  | '__notes_sum__'
  | '__virtual_pts_avg__'
  | '__notes_avg__'
  | '__dist_avg__'
  | '__rank_avg__'

interface AthleteSpecialMetrics {
  virtualPtsSum: number
  virtualPtsAvg: number | null
  virtualPtsCount: number
  notesSum: number
  notesAvg: number | null
  notesCount: number
  distAvg: number | null
  distCount: number
  rankAvg: number | null
  rankCount: number
  startedCount: number
  maxRankInStarted: number | null
  hasDisqInStarted: boolean
  allStartedHaveRank: boolean
}

const WC_POINTS_TABLE = [
  100, 80, 60, 50, 45, 40, 36, 32, 29, 26, 24, 22, 20, 18, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6,
  5, 4, 3, 2, 1,
]

const SPECIAL_SORT_KEYS: SpecialSortKey[] = [
  '__virtual_pts_sum__',
  '__notes_sum__',
  '__virtual_pts_avg__',
  '__notes_avg__',
  '__dist_avg__',
  '__rank_avg__',
]

const TOP_FILTER_OPTIONS = [3, 5, 10, 20, 30] as const

const route = useRoute()
const router = useRouter()
const auth = useAuth()
const { t, formatJumpersCount, formatSessionsCount } = useI18n()
const { density, isCompact, setDensity } = useTableDensity()

const eventKey = computed(() => String(route.params.key || '').trim())
const categoryParam = computed(() => String(route.query.category || '').trim())

const summary = ref<WeekendSummaryPayload | null>(null)
const loading = ref(true)
const errorMessage = ref('')

// Filtry
const searchQuery = ref('')
const selectedCountry = ref('')
const quickFilter = ref<'all' | 'scoring' | 'squad'>('all')
const topSessionFilter = ref<number>(0) // 0 = wszyscy, lub 3 / 5 / 10 / 20 / 30

// Eksport Excel (.xlsx)
const isExporting = ref(false)
const exportError = ref('')

// Sortowanie (domyślnie suma pkt PŚ weekendu malejąco)
const sortKey = ref<string>('__weekend_wc__')
const sortDir = ref<'asc' | 'desc'>('desc')

// Popover / Bottom-sheet pojedynczego skoku
const activePopover = ref<{
  athlete: WeekendAthlete
  column: WeekendColumn
  cell: WeekendCell
} | null>(null)

// Modal zbiorczy wszystkich skoków zawodnika w weekendzie
const activeAthleteModal = ref<WeekendAthlete | null>(null)

// Reużywalna logika składów / ESM (suma punktów z całego weekendu!)
const athletesList = computed<WeekendAthlete[]>(() => summary.value?.athletes || [])
const {
  selectedAthletes,
  newPackageName,
  editingPackageId,
  editingPackageName,
  showPackageDrawer,
  esmStatus,
  esmSquadScope,
  isSyncingEsmInline,
  esmActionMessage,
  currentSelectionPrice,
  currentSelectionPoints,
  bestPackagePoints,
  hasEsmTeams,
  allComparisonSquads,
  getAthletePrice,
  getAthletePriceByName,
  calcPackagePrice,
  getAthletePts,
  calcPackagePoints,
  toggleAthlete,
  isAthleteSelected,
  clearSelection,
  saveCurrentPackage,
  applyPackageToSelection,
  startEditPackage,
  cancelEditPackage,
  saveEditedPackage,
  deletePackage,
  isEsmStarter,
  isEsmBench,
  setEsmSquadScope,
  syncEsmInline,
  initPackages,
  cleanupPackages,
} = useAthletePackages({
  results: athletesList,
  getPointsFromRow: (row: WeekendAthlete) => Number(row?.weekend_wc_points) || 0,
})

const fetchSummary = async () => {
  if (!eventKey.value) {
    errorMessage.value = t('weekend.loadError')
    loading.value = false
    return
  }
  loading.value = true
  errorMessage.value = ''
  try {
    const qs = categoryParam.value ? `?category=${encodeURIComponent(categoryParam.value)}` : ''
    summary.value = await api.get<WeekendSummaryPayload>(
      `/stats/weekend/${encodeURIComponent(eventKey.value)}/summary${qs}`,
    )
  } catch (e: any) {
    errorMessage.value = e?.message || t('weekend.loadError')
  } finally {
    loading.value = false
  }
}

// Grupowanie kolumn do 2-rzędowego nagłówka tabeli
interface HeaderGroup {
  group_key: string
  group_type: string
  group_index: number
  label: string
  date?: string
  results_status?: string
  colspan: number
  session_id: string
}

const formatGroupLabel = (col: WeekendColumn): string => {
  if (col.group_type === 'TRAINING') return t('weekend.groupTraining')
  if (col.group_type === 'TRIAL') return t('weekend.groupTrial')
  if (col.group_type === 'QUA') {
    const sameTypeCount = new Set(
      (summary.value?.columns || []).filter((c) => c.group_type === 'QUA').map((c) => c.group_key),
    ).size
    return sameTypeCount > 1
      ? t('weekend.groupQualiN', { n: col.group_index })
      : t('weekend.groupQuali')
  }
  if (col.group_type === 'COMPETITION') {
    return (summary.value?.competitions_count || 0) > 1
      ? t('weekend.groupCompN', { n: col.group_index })
      : t('weekend.groupComp')
  }
  return col.title || col.group_type
}

const formatSubColLabel = (col: WeekendColumn): string => {
  if (col.sub_type === 'total') return t('weekend.colTotal')
  if (col.sub_type === 'wc_pts') return t('weekend.colWcPts')
  return col.label
}

const headerGroups = computed<HeaderGroup[]>(() => {
  const cols = summary.value?.columns || []
  const groups: HeaderGroup[] = []
  for (const col of cols) {
    // Złącz sąsiednie treningi w jedną grupę wizualną dla zwartości
    const mergeKey = col.group_type === 'TRAINING' ? 'TRAINING_ALL' : col.group_key
    const prev = groups[groups.length - 1]
    if (prev && prev.group_key === mergeKey) {
      prev.colspan += 1
    } else {
      groups.push({
        group_key: mergeKey,
        group_type: col.group_type,
        group_index: col.group_index,
        label: formatGroupLabel(col),
        date: col.date,
        results_status: col.results_status,
        colspan: 1,
        session_id: col.session_id,
      })
    }
  }
  return groups
})

// ---- Statystyki specjalne po każdej pojedynczej serii (Opcja 1A + czysta Opcja B z licznikiem serii) ----
const jumpColumns = computed<WeekendColumn[]>(() =>
  (summary.value?.columns || []).filter((c) => c.sub_type === 'jump'),
)

const totalJumpSessionsCount = computed<number>(() => jumpColumns.value.length)

const isDnsStatus = (status?: string | null): boolean =>
  String(status || '')
    .trim()
    .toUpperCase() === 'DNS'

const isDisqStatus = (status?: string | null): boolean => {
  const up = String(status || '')
    .trim()
    .toUpperCase()
  return up === 'DSQ' || up === 'DQ' || up === 'NPS' || up === 'DNF'
}

// Efektywne miejsca w każdej pojedynczej serii (z fallbackiem z not / odległości, gdy PDF treningu nie ma pola rank)
const jumpColumnEffectiveRanks = computed<Record<string, Record<string, number>>>(() => {
  const result: Record<string, Record<string, number>> = {}
  const athletes = summary.value?.athletes || []

  for (const col of jumpColumns.value) {
    const colMap: Record<string, number> = {}
    const needsFallback: Array<{ athKey: string; pts: number | null; dist: number | null }> = []
    const allValidForRanking: Array<{ athKey: string; pts: number | null; dist: number | null }> =
      []

    for (const ath of athletes) {
      const cell = ath.cells[col.key]
      if (!cell || isDnsStatus(cell.status) || isDisqStatus(cell.status)) continue

      const rawRank =
        typeof cell.rank === 'number' && Number.isFinite(cell.rank) && cell.rank > 0
          ? Math.round(cell.rank)
          : null
      const pts =
        typeof cell.points === 'number' && Number.isFinite(cell.points) ? cell.points : null
      const dist =
        typeof cell.distance === 'number' && Number.isFinite(cell.distance) && cell.distance > 0
          ? cell.distance
          : null

      if (rawRank !== null) {
        colMap[ath.key] = rawRank
      } else if (pts !== null || dist !== null) {
        needsFallback.push({ athKey: ath.key, pts, dist })
      }

      if (pts !== null || dist !== null) {
        allValidForRanking.push({ athKey: ath.key, pts, dist })
      }
    }

    if (needsFallback.length > 0 && allValidForRanking.length > 0) {
      const hasAnyPoints = allValidForRanking.some((x) => x.pts !== null)
      const sorted = [...allValidForRanking].sort((a, b) => {
        if (hasAnyPoints) {
          const pa = a.pts ?? -Infinity
          const pb = b.pts ?? -Infinity
          if (pb !== pa) return pb - pa
        }
        return (b.dist ?? -Infinity) - (a.dist ?? -Infinity)
      })

      let currentRank = 1
      for (let i = 0; i < sorted.length; i++) {
        const cur = sorted[i]!
        if (i > 0) {
          const prev = sorted[i - 1]!
          const sameScore = hasAnyPoints
            ? cur.pts === prev.pts && (cur.pts !== null || cur.dist === prev.dist)
            : cur.dist === prev.dist
          if (!sameScore) {
            currentRank = i + 1
          }
        }
        if (colMap[cur.athKey] === undefined) {
          colMap[cur.athKey] = currentRank
        }
      }
    }

    result[col.key] = colMap
  }

  return result
})

const athleteSpecialMetrics = computed<Record<string, AthleteSpecialMetrics>>(() => {
  const map: Record<string, AthleteSpecialMetrics> = {}
  const athletes = summary.value?.athletes || []
  const cols = jumpColumns.value
  const ranksByCol = jumpColumnEffectiveRanks.value

  for (const ath of athletes) {
    let virtualPtsSum = 0
    let virtualPtsCount = 0
    let notesSum = 0
    let notesCount = 0
    let distSum = 0
    let distCount = 0
    let rankSum = 0
    let rankCount = 0
    let startedCount = 0
    let maxRankInStarted: number | null = null
    let hasDisqInStarted = false
    let allStartedHaveRank = true

    for (const col of cols) {
      const cell = ath.cells[col.key]
      if (!cell || isDnsStatus(cell.status)) continue

      if (isDisqStatus(cell.status)) {
        startedCount += 1
        hasDisqInStarted = true
        allStartedHaveRank = false
        virtualPtsCount += 1
        continue
      }

      const effRank = ranksByCol[col.key]?.[ath.key] ?? null
      const hasPts = typeof cell.points === 'number' && Number.isFinite(cell.points)
      const hasDist =
        typeof cell.distance === 'number' && Number.isFinite(cell.distance) && cell.distance > 0

      if (effRank === null && !hasPts && !hasDist) continue

      startedCount += 1

      if (hasPts) {
        notesSum += cell.points!
        notesCount += 1
      }
      if (hasDist) {
        distSum += cell.distance!
        distCount += 1
      }
      if (effRank !== null && effRank > 0) {
        rankSum += effRank
        rankCount += 1
        virtualPtsSum += effRank <= 30 ? (WC_POINTS_TABLE[effRank - 1] ?? 0) : 0
        virtualPtsCount += 1
        if (maxRankInStarted === null || effRank > maxRankInStarted) {
          maxRankInStarted = effRank
        }
      } else {
        allStartedHaveRank = false
      }
    }

    const roundedVSum = Math.round(virtualPtsSum * 10) / 10
    const roundedNSum = Math.round(notesSum * 10) / 10

    map[ath.key] = {
      virtualPtsSum: roundedVSum,
      virtualPtsAvg:
        virtualPtsCount > 0 ? Math.round((roundedVSum / virtualPtsCount) * 10) / 10 : null,
      virtualPtsCount,
      notesSum: roundedNSum,
      notesAvg: notesCount > 0 ? Math.round((roundedNSum / notesCount) * 10) / 10 : null,
      notesCount,
      distAvg: distCount > 0 ? Math.round((distSum / distCount) * 10) / 10 : null,
      distCount,
      rankAvg: rankCount > 0 ? Math.round((rankSum / rankCount) * 10) / 10 : null,
      rankCount,
      startedCount,
      maxRankInStarted,
      hasDisqInStarted,
      allStartedHaveRank,
    }
  }

  return map
})

const isSpecialSortKey = (key: string): key is SpecialSortKey =>
  (SPECIAL_SORT_KEYS as string[]).includes(key)

const activeSpecialSort = computed<SpecialSortKey | null>(() =>
  isSpecialSortKey(sortKey.value) ? sortKey.value : null,
)

const specialSortSelectValue = computed<string>({
  get: () => activeSpecialSort.value || '',
  set: (val: string) => {
    if (!val) {
      sortKey.value = '__weekend_wc__'
      sortDir.value = 'desc'
      return
    }
    sortKey.value = val
    sortDir.value = val === '__rank_avg__' ? 'asc' : 'desc'
  },
})

const activeSpecialColLabel = computed<string>(() => {
  switch (activeSpecialSort.value) {
    case '__virtual_pts_sum__':
      return t('weekend.colVirtualPtsSum')
    case '__notes_sum__':
      return t('weekend.colNotesSum')
    case '__virtual_pts_avg__':
      return t('weekend.colVirtualPtsAvg')
    case '__notes_avg__':
      return t('weekend.colNotesAvg')
    case '__dist_avg__':
      return t('weekend.colDistAvg')
    case '__rank_avg__':
      return t('weekend.colRankAvg')
    default:
      return ''
  }
})

const getSpecialCellDisplay = (
  ath: WeekendAthlete,
): { value: string; count: number; total: number } => {
  const m = athleteSpecialMetrics.value[ath.key]
  const total = totalJumpSessionsCount.value
  if (!m || !activeSpecialSort.value) return { value: '—', count: 0, total }

  switch (activeSpecialSort.value) {
    case '__virtual_pts_sum__':
      return {
        value: m.virtualPtsCount > 0 ? formatWcPts(m.virtualPtsSum) : '—',
        count: m.virtualPtsCount,
        total,
      }
    case '__notes_sum__':
      return {
        value: m.notesCount > 0 ? m.notesSum.toFixed(1) : '—',
        count: m.notesCount,
        total,
      }
    case '__virtual_pts_avg__':
      return {
        value: m.virtualPtsAvg != null ? m.virtualPtsAvg.toFixed(1) : '—',
        count: m.virtualPtsCount,
        total,
      }
    case '__notes_avg__':
      return {
        value: m.notesAvg != null ? m.notesAvg.toFixed(1) : '—',
        count: m.notesCount,
        total,
      }
    case '__dist_avg__':
      return {
        value: m.distAvg != null ? `${m.distAvg.toFixed(1)} m` : '—',
        count: m.distCount,
        total,
      }
    case '__rank_avg__':
      return {
        value: m.rankAvg != null ? `#${m.rankAvg.toFixed(1)}` : '—',
        count: m.rankCount,
        total,
      }
  }
}

const availableCountries = computed<string[]>(() => {
  const set = new Set<string>()
  for (const a of summary.value?.athletes || []) {
    if (a.country) set.add(a.country.toUpperCase())
  }
  return Array.from(set).sort()
})

const hasAnySelectionOrEsm = computed(
  () =>
    selectedAthletes.value.length > 0 ||
    Boolean(esmStatus.value?.my_team?.starters?.length) ||
    Boolean(esmStatus.value?.my_team?.bench?.length),
)

const isFirstColOfGroup = (idx: number): boolean => {
  if (idx === 0) return true
  const cols = summary.value?.columns || []
  const curr = cols[idx]
  const prev = cols[idx - 1]
  if (!curr || !prev) return false
  if (curr.group_type === 'TRAINING' && prev.group_type === 'TRAINING') return false
  return curr.group_key !== prev.group_key
}

const hasPricesInTable = computed<boolean>(() => {
  return (summary.value?.athletes || []).some((a) => getAthletePrice(a) != null)
})

const hasActiveFilters = computed<boolean>(() => {
  return Boolean(
    searchQuery.value.trim() ||
    selectedCountry.value.trim() ||
    quickFilter.value !== 'all' ||
    topSessionFilter.value > 0,
  )
})

const resetFilters = () => {
  searchQuery.value = ''
  selectedCountry.value = ''
  quickFilter.value = 'all'
  topSessionFilter.value = 0
}

const isScoringAthlete = (ath: WeekendAthlete): boolean => {
  if ((ath.weekend_wc_points || 0) > 0) return true
  if (typeof ath.best_rank === 'number' && ath.best_rank > 0 && ath.best_rank <= 30) return true
  return false
}

const toggleSort = (key: string) => {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'desc' ? 'asc' : 'desc'
  } else {
    sortKey.value = key
    sortDir.value = key === '__name__' || key === '__rank_avg__' ? 'asc' : 'desc'
  }
}

const getSortIndicator = (key: string): string => {
  if (sortKey.value !== key) return ''
  return sortDir.value === 'desc' ? '↑' : '↓'
}

const getNumericSortVal = (ath: WeekendAthlete, key: string): number | null => {
  if (key === '__weekend_wc__') return ath.weekend_wc_points
  if (key === '__price__') {
    const p = getAthletePrice(ath)
    return typeof p === 'number' ? p : null
  }
  if (isSpecialSortKey(key)) {
    const m = athleteSpecialMetrics.value[ath.key]
    if (!m) return null
    switch (key) {
      case '__virtual_pts_sum__':
        return m.virtualPtsCount > 0 ? m.virtualPtsSum : null
      case '__notes_sum__':
        return m.notesCount > 0 ? m.notesSum : null
      case '__virtual_pts_avg__':
        return m.virtualPtsAvg
      case '__notes_avg__':
        return m.notesAvg
      case '__dist_avg__':
        return m.distAvg
      case '__rank_avg__':
        return m.rankAvg
    }
  }
  const cell = ath.cells[key]
  if (!cell) return null
  if (cell.type === 'jump') {
    if (typeof cell.points === 'number') return cell.points
    if (typeof cell.distance === 'number') return cell.distance
    return null
  }
  return typeof cell.points === 'number' ? cell.points : null
}

const filteredAndSortedAthletes = computed<WeekendAthlete[]>(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const cFilter = selectedCountry.value.trim().toUpperCase()
  const topN = topSessionFilter.value
  const metricsMap = athleteSpecialMetrics.value

  const list = (summary.value?.athletes || []).filter((ath) => {
    if (q) {
      const hay = `${ath.name} ${ath.country || ''} ${ath.fis_code || ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    if (cFilter && String(ath.country || '').toUpperCase() !== cFilter) return false
    if (quickFilter.value === 'scoring' && !isScoringAthlete(ath)) return false
    if (quickFilter.value === 'squad') {
      const match = isAthleteSelected(ath.name) || isEsmStarter(ath) || isEsmBench(ath)
      if (!match) return false
    }
    if (topN > 0) {
      const m = metricsMap[ath.key]
      if (
        !m ||
        m.startedCount === 0 ||
        m.hasDisqInStarted ||
        !m.allStartedHaveRank ||
        m.maxRankInStarted === null ||
        m.maxRankInStarted > topN
      ) {
        return false
      }
    }
    return true
  })

  const key = sortKey.value
  const dir = sortDir.value === 'asc' ? 1 : -1

  // Gdy brak jeszcze konkursów (np. same treningi / seria próbna), zachowaj kolejność
  // z backendu (najlepsza nota -> miejsce -> najdłuższy skok) przy domyślnym sortowaniu.
  if (key === '__weekend_wc__' && !hasCompColumns.value) {
    return list
  }

  return [...list].sort((a, b) => {
    if (key === '__name__') {
      return a.name.localeCompare(b.name) * dir
    }
    const va = getNumericSortVal(a, key)
    const vb = getNumericSortVal(b, key)
    if (va === null && vb === null) {
      return b.weekend_wc_points - a.weekend_wc_points || a.name.localeCompare(b.name)
    }
    if (va === null) return 1
    if (vb === null) return -1
    if (va !== vb) return (va - vb) * dir

    // Tie-breaker: default weekend WC points -> name
    if (a.weekend_wc_points !== b.weekend_wc_points) {
      return b.weekend_wc_points - a.weekend_wc_points
    }
    return a.name.localeCompare(b.name)
  })
})

const exportToExcel = async () => {
  if (!eventKey.value || isExporting.value) return
  isExporting.value = true
  exportError.value = ''
  try {
    const qs = categoryParam.value ? `?category=${encodeURIComponent(categoryParam.value)}` : ''
    const url = `${API_BASE_URL}/stats/weekend/${encodeURIComponent(eventKey.value)}/export${qs}`
    const headers: Record<string, string> = {}
    const token = localStorage.getItem('token')
    if (token) {
      headers['Authorization'] = `Bearer ${token}`
    }
    const res = await fetch(url, { method: 'GET', headers })
    if (!res.ok) {
      throw new Error(`${t('weekend.exportError')} (${res.status})`)
    }
    const blob = await res.blob()
    const disposition = res.headers.get('Content-Disposition') || ''
    const match = disposition.match(/filename="?([^";]+)"?/i)
    let filename = match?.[1]?.trim() || ''
    if (!filename) {
      const slug = (v?: string | number | null) =>
        String(v ?? '')
          .normalize('NFKD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-zA-Z0-9-]+/g, '_')
          .replace(/^_+|_+$/g, '')
      const placePart = slug(summary.value?.place)
      const hsRaw = summary.value?.columns.find((c) => c.hill_size)?.hill_size
      const hsDigits = String(hsRaw ?? '').replace(/\D+/g, '')
      const hsPart = hsDigits ? `HS${hsDigits}` : slug(hsRaw)
      const seasonPart = slug(String(summary.value?.season || '').replace('/', '-'))
      const catPart = slug(summary.value?.category_code || categoryParam.value).toUpperCase()
      const parts = [placePart, hsPart, seasonPart, catPart].filter(Boolean)
      const safeKey = eventKey.value.replace(/[^a-zA-Z0-9._-]/g, '_') || 'summary'
      filename = parts.length ? `${parts.join('_')}.xlsx` : `weekend_${safeKey}.xlsx`
    }
    const downloadUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = downloadUrl
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(downloadUrl)
  } catch (e: any) {
    exportError.value = e?.message || t('weekend.exportError')
  } finally {
    isExporting.value = false
  }
}

const hasCompColumns = computed(() => (summary.value?.competitions_count || 0) > 0)

const formatDist = (val?: number | null): string => {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return ''
  return `${Number(val).toFixed(1)} m`
}

const formatPts = (val?: number | null): string => {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return ''
  return Number(val).toFixed(1)
}

const formatSigned = (val?: number | null, unit = ''): string => {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return ''
  const num = Number(val)
  const sign = num > 0 ? '+' : ''
  return `${sign}${num.toFixed(1)}${unit ? ` ${unit}` : ''}`
}

const formatWcPts = (val?: number | null): string => {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—'
  const n = Number(val)
  return n === 0 ? '0' : Number.isInteger(n) ? String(n) : n.toFixed(1)
}

const isNonScoringStatus = (status?: string | null): boolean => {
  const s = String(status || '')
    .trim()
    .toUpperCase()
  return Boolean(s && !['CLASSIFIED', 'OK', 'FIN', 'Q', 'QUALIFIED'].includes(s))
}

const openCellPopover = (athlete: WeekendAthlete, column: WeekendColumn, cell: WeekendCell) => {
  activePopover.value = { athlete, column, cell }
}

const closeCellPopover = () => {
  activePopover.value = null
}

const openAthleteModal = (athlete: WeekendAthlete) => {
  activeAthleteModal.value = athlete
}

const closeAthleteModal = () => {
  activeAthleteModal.value = null
}

const athleteModalRows = computed(() => {
  const ath = activeAthleteModal.value
  const cols = summary.value?.columns || []
  if (!ath) return []
  return cols
    .filter((c) => c.sub_type === 'jump' && ath.cells[c.key])
    .map((c) => {
      const cell = ath.cells[c.key]!
      const weatherParts: string[] = []
      const w = c.weather
      if (w && typeof w === 'object') {
        const tempVal = w.temp ?? w.temperature ?? w.air_temp ?? w.temp_air
        if (tempVal !== undefined && tempVal !== null && String(tempVal).trim() !== '') {
          weatherParts.push(`${tempVal}°C`)
        }
        const windVal = w.wind ?? w.wind_speed ?? w.wind_avg
        if (windVal !== undefined && windVal !== null && String(windVal).trim() !== '') {
          weatherParts.push(`${windVal} m/s`)
        }
      }
      return {
        column: c,
        cell,
        sessionLabel: `${formatGroupLabel(c)} ${formatSubColLabel(c)}`,
        weatherSummary: weatherParts.join(' · '),
      }
    })
})

const handleKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'Escape') {
    if (activePopover.value) {
      closeCellPopover()
    } else if (activeAthleteModal.value) {
      closeAthleteModal()
    }
  }
}

const popoverHasTelemetry = computed(() => {
  const c = activePopover.value?.cell
  if (!c) return false
  return (
    (c.speed !== undefined && c.speed !== null) ||
    (c.wind !== undefined && c.wind !== null) ||
    (c.wind_comp !== undefined && c.wind_comp !== null) ||
    (c.gate !== undefined && c.gate !== null && String(c.gate).trim() !== '') ||
    (c.gate_comp !== undefined && c.gate_comp !== null)
  )
})

const popoverWeatherEntries = computed<Array<{ label: string; value: string }>>(() => {
  const w = activePopover.value?.column?.weather
  if (!w || typeof w !== 'object') return []
  const entries: Array<{ label: string; value: string }> = []
  const tempVal = w.temp ?? w.temperature ?? w.air_temp ?? w.temp_air
  if (tempVal !== undefined && tempVal !== null && String(tempVal).trim() !== '') {
    entries.push({ label: t('weekend.weatherTemp'), value: `${tempVal}°C` })
  }
  const snowTempVal = w.snow_temp ?? w.temp_snow
  if (snowTempVal !== undefined && snowTempVal !== null && String(snowTempVal).trim() !== '') {
    entries.push({ label: t('weekend.weatherSnowTemp'), value: `${snowTempVal}°C` })
  }
  const windVal = w.wind ?? w.wind_speed ?? w.wind_avg
  if (windVal !== undefined && windVal !== null && String(windVal).trim() !== '') {
    entries.push({ label: t('weekend.weatherWind'), value: `${windVal} m/s` })
  }
  const humVal = w.humidity
  if (humVal !== undefined && humVal !== null && String(humVal).trim() !== '') {
    entries.push({ label: t('weekend.weatherHumidity'), value: `${humVal}%` })
  }
  const condVal = w.condition ?? w.weather ?? w.description
  if (condVal !== undefined && condVal !== null && String(condVal).trim() !== '') {
    entries.push({ label: t('weekend.weatherCond'), value: String(condVal) })
  }
  return entries
})

const formatPendingSessionLabel = (ps: WeekendPendingSession): string => {
  if (ps.title && ps.title.trim()) return ps.title.trim()
  const code = String(ps.session_type || '')
    .trim()
    .toUpperCase()
  if (code === 'QUA' || code === 'QUALIFICATION') return t('weekend.groupQuali')
  if (code === 'COMPETITION') return t('weekend.groupComp')
  if (code === 'TRAINING') return t('weekend.groupTraining')
  if (code === 'TRIAL') return t('weekend.groupTrial')
  return code || t('sessions.unknown')
}

const formatShortDate = (d?: string | null): string => {
  if (!d || d.length < 10) return d || ''
  return `${d.slice(8, 10)}.${d.slice(5, 7)}`
}

const seasonDisplayLabel = computed(() => {
  const s = summary.value?.season
  if (!s) return ''
  const num = Number(s)
  if (Number.isFinite(num) && num > 1900) return `${num - 1}/${num}`
  return s
})

watch([eventKey, categoryParam], () => {
  sortKey.value = '__weekend_wc__'
  sortDir.value = 'desc'
  topSessionFilter.value = 0
  fetchSummary()
})

onMounted(() => {
  initPackages()
  fetchSummary()
  window.addEventListener('keydown', handleKeyDown)
})

onUnmounted(() => {
  cleanupPackages()
  window.removeEventListener('keydown', handleKeyDown)
})
</script>

<template>
  <div class="weekend-page">
    <SkiLoader v-if="loading">{{ t('weekend.loading') }}</SkiLoader>

    <div v-else-if="errorMessage" class="state-card error">
      <p class="error-msg">⚠️ {{ errorMessage }}</p>
      <div class="state-actions">
        <button type="button" class="btn-secondary" @click="router.push('/sessions')">
          {{ t('common.backLong') }}
        </button>
        <button type="button" class="btn-primary" @click="fetchSummary">
          {{ t('common.retry') }}
        </button>
      </div>
    </div>

    <template v-else-if="summary">
      <!-- HEADER WEEKENDU -->
      <div class="ws-header">
        <div class="ws-header-left">
          <button type="button" class="btn-back" @click="router.push('/sessions')">
            {{ t('common.back') }}
          </button>
          <div class="ws-title-block">
            <div class="ws-place-row">
              <h2>{{ summary.place }}</h2>
              <CountryFlag
                v-if="summary.country"
                :code="summary.country"
                size="md"
                :show-code="true"
              />
              <span v-if="summary.category_code" class="cat-badge">{{
                summary.category_code
              }}</span>
              <span v-if="seasonDisplayLabel" class="season-badge">{{ seasonDisplayLabel }}</span>
            </div>
            <div class="ws-meta-line">
              <span v-if="summary.date_range?.label">📅 {{ summary.date_range.label }}</span>
              <span class="meta-dot">•</span>
              <span>{{ formatSessionsCount(summary.sessions_count) }}</span>
              <span class="meta-dot">•</span>
              <span>{{ formatJumpersCount(summary.athletes.length) }}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- NADCHODZĄCE / ODWOŁANE SESJE BEZ WYNIKÓW -->
      <div
        v-if="summary.pending_sessions && summary.pending_sessions.length > 0"
        class="pending-strip"
      >
        <span class="pending-strip-label">
          {{ hasCompColumns ? t('weekend.otherSessionsLabel') : t('weekend.pendingSessionsLabel') }}
        </span>
        <RouterLink
          v-for="ps in summary.pending_sessions"
          :key="ps.session_id"
          :to="`/sessions/${ps.session_id}`"
          class="pending-pill"
          :class="(ps.results_status || '').toLowerCase()"
        >
          <span>{{ formatShortDate(ps.date) }}</span>
          <span v-if="ps.time">{{ ps.time }}</span>
          <strong>{{ formatPendingSessionLabel(ps) }}</strong>
          <span v-if="ps.results_status === 'CANCELLED'">✕</span>
          <span v-else>⏳</span>
        </RouterLink>
      </div>

      <!-- PASEK SKŁADÓW / ESM (REUŻYTY useAthletePackages) -->
      <div class="pkg-toolbar">
        <div class="pkg-toolbar-top">
          <div class="pkg-stats">
            <span class="pkg-title">⚖️ {{ t('weekend.squadBarTitle') }}</span>
            <span class="pkg-sel-chip">
              {{ formatJumpersCount(selectedAthletes.length) }} / 8
            </span>
            <span v-if="selectedAthletes.length > 0 && hasCompColumns" class="pkg-sum-chip pts">
              {{ t('weekend.squadWeekendPts') }}:
              <strong>{{ currentSelectionPoints.toFixed(1) }}</strong>
            </span>
            <span v-if="currentSelectionPrice > 0" class="pkg-sum-chip price">
              💰 {{ currentSelectionPrice.toFixed(1) }}
            </span>
            <span v-if="selectedAthletes.length === 0" class="pkg-hint">
              {{ t('weekend.squadHint') }}
            </span>
          </div>

          <div class="pkg-actions">
            <button
              v-if="allComparisonSquads.length > 0 || hasEsmTeams"
              type="button"
              class="btn-compare"
              :class="{ active: showPackageDrawer }"
              @click="showPackageDrawer = !showPackageDrawer"
            >
              {{ t('sessionDetail.compareBtn', { count: allComparisonSquads.length }) }}
            </button>
            <button
              v-if="selectedAthletes.length > 0"
              type="button"
              class="btn-ghost-sm"
              @click="clearSelection"
            >
              <AppIcon name="x" :size="13" />
              <span>{{ t('common.clear') }}</span>
            </button>
          </div>
        </div>

        <div v-if="selectedAthletes.length > 0" class="pkg-selected-row">
          <span v-for="name in selectedAthletes" :key="name" class="sel-pill">
            {{ name }}
            <small v-if="hasCompColumns" class="sel-pill-pts">({{ getAthletePts(name) }})</small>
            <button
              type="button"
              class="sel-pill-x"
              :title="t('sessionDetail.removeFromSquad')"
              @click="toggleAthlete(name)"
            >
              ×
            </button>
          </span>

          <div v-if="auth.isPro.value" class="pkg-save-inline">
            <template v-if="editingPackageId">
              <input
                v-model="editingPackageName"
                type="text"
                class="pkg-name-input"
                :placeholder="t('sessionDetail.squadNamePh')"
                @keyup.enter="saveEditedPackage"
                @keyup.escape="cancelEditPackage"
              />
              <button type="button" class="btn-save-pkg" @click="saveEditedPackage">
                {{ t('sessionDetail.saveEditedSquad') }}
              </button>
              <button
                type="button"
                class="btn-ghost-sm"
                :title="t('sessionDetail.cancelEditSquad')"
                @click="cancelEditPackage"
              >
                ✕
              </button>
            </template>
            <template v-else>
              <input
                v-model="newPackageName"
                type="text"
                class="pkg-name-input"
                :placeholder="t('sessionDetail.squadNamePh')"
                @keyup.enter="saveCurrentPackage"
              />
              <button type="button" class="btn-save-pkg" @click="saveCurrentPackage">
                {{ t('sessionDetail.saveAsSquad') }}
              </button>
            </template>
          </div>
        </div>

        <!-- DRAWER PORÓWNANIA SKŁADÓW NA CAŁY WEEKEND -->
        <div v-if="showPackageDrawer" class="pkg-drawer">
          <div class="drawer-head">
            <div>
              <strong>{{ t('weekend.drawerTitle', { place: summary.place }) }}</strong>
              <p class="drawer-sub">
                {{ auth.hasEsm.value ? t('weekend.drawerSub') : t('weekend.drawerSubNoEsm') }}
              </p>
            </div>
            <div class="drawer-controls">
              <div v-if="hasEsmTeams" class="scope-switch" :title="t('sessionDetail.scopeTitle')">
                <button
                  type="button"
                  :class="{ active: esmSquadScope === 'starters' }"
                  @click="setEsmSquadScope('starters')"
                >
                  {{ t('sessionDetail.starters4') }}
                </button>
                <button
                  type="button"
                  :class="{ active: esmSquadScope === 'all' }"
                  @click="setEsmSquadScope('all')"
                >
                  {{ t('sessionDetail.all8') }}
                </button>
              </div>
              <button
                v-if="hasEsmTeams"
                type="button"
                class="btn-ghost-sm"
                :disabled="isSyncingEsmInline"
                @click="syncEsmInline"
              >
                <AppIcon :name="isSyncingEsmInline ? 'clock' : 'refresh'" :size="13" />
                <span>{{
                  isSyncingEsmInline ? t('common.refreshing') : t('sessionDetail.refreshEsm')
                }}</span>
              </button>
              <button type="button" class="btn-ghost-sm" @click="showPackageDrawer = false">
                ✕
              </button>
            </div>
          </div>

          <p v-if="esmActionMessage" class="esm-msg">{{ esmActionMessage }}</p>

          <div v-if="allComparisonSquads.length > 0" class="squads-grid">
            <div
              v-for="card in allComparisonSquads"
              :key="card.id"
              class="squad-card"
              :class="{
                leader:
                  editingPackageId !== card.id &&
                  hasCompColumns &&
                  bestPackagePoints > 0 &&
                  calcPackagePoints(card.athletes) === bestPackagePoints,
                editing: editingPackageId === card.id,
              }"
            >
              <div class="sq-top">
                <template v-if="editingPackageId === card.id">
                  <input
                    v-model="editingPackageName"
                    type="text"
                    class="sq-edit-input"
                    :placeholder="t('sessionDetail.squadNamePh')"
                    @keyup.enter="saveEditedPackage"
                    @keyup.escape="cancelEditPackage"
                  />
                </template>
                <div v-else class="sq-name-wrap">
                  <span class="sq-badge">{{ card.badge }}</span>
                  <strong>{{ card.name }}</strong>
                </div>
                <span class="sq-pts">
                  {{ calcPackagePoints(editingPackageId === card.id ? selectedAthletes : card.athletes).toFixed(1) }}
                  {{ t('common.pts') }}
                </span>
              </div>
              <div class="sq-meta">
                <span>
                  {{ formatJumpersCount((editingPackageId === card.id ? selectedAthletes : card.athletes).length) }}
                </span>
                <span v-if="calcPackagePrice(editingPackageId === card.id ? selectedAthletes : card.athletes) > 0">
                  • 💰 {{ calcPackagePrice(editingPackageId === card.id ? selectedAthletes : card.athletes).toFixed(1) }}
                </span>
              </div>
              <p v-if="editingPackageId === card.id" class="sq-edit-hint">
                {{ t('sessionDetail.editSquadHint') }}
              </p>
              <div class="sq-athletes">
                <span
                  v-for="an in (editingPackageId === card.id ? selectedAthletes : card.athletes)"
                  :key="an"
                  class="sq-ath-tag"
                >
                  {{ an }}
                  <small v-if="hasCompColumns">({{ getAthletePts(an) }})</small>
                  <small v-if="getAthletePriceByName(an) != null" class="sq-price">
                    ${{ Number(getAthletePriceByName(an)).toFixed(1) }}
                  </small>
                  <button
                    v-if="editingPackageId === card.id"
                    type="button"
                    class="sq-ath-x"
                    :title="t('sessionDetail.removeFromSquad')"
                    @click="toggleAthlete(an)"
                  >
                    ×
                  </button>
                </span>
              </div>
              <div class="sq-actions">
                <template v-if="editingPackageId === card.id">
                  <button
                    type="button"
                    class="btn-sq-save"
                    @click="saveEditedPackage"
                  >
                    {{ t('sessionDetail.saveEditedSquad') }}
                  </button>
                  <button
                    type="button"
                    class="btn-ghost-sm"
                    :title="t('sessionDetail.cancelEditSquad')"
                    @click="cancelEditPackage"
                  >
                    ✕
                  </button>
                </template>
                <template v-else>
                  <button
                    type="button"
                    class="btn-sq-apply"
                    @click="applyPackageToSelection(card.athletes)"
                  >
                    {{ t('sessionDetail.showInTable') }}
                  </button>
                  <div v-if="card.removable" class="sq-corner-btns">
                    <button
                      type="button"
                      class="btn-sq-edit"
                      :title="t('sessionDetail.editSquadTitle')"
                      @click="startEditPackage(card)"
                    >
                      ✏️
                    </button>
                    <button
                      type="button"
                      class="btn-sq-del"
                      :title="t('sessionDetail.delSquadTitle')"
                      @click="deletePackage(card.id)"
                    >
                      🗑️
                    </button>
                  </div>
                </template>
              </div>
            </div>
          </div>
          <p v-else class="drawer-empty">
            {{ auth.hasEsm.value ? t('weekend.noSquadsYet') : t('weekend.noSquadsYetNoEsm') }}
          </p>
        </div>
      </div>

      <!-- FILTRY TABELI & SPECJALNE SORTOWANIE -->
      <div class="filters-bar">
        <input
          v-model="searchQuery"
          type="search"
          class="filter-search"
          :placeholder="t('weekend.searchPh')"
        />
        <select v-model="selectedCountry" class="filter-select" :aria-label="t('common.country')">
          <option value="">{{ t('weekend.allCountries') }}</option>
          <option v-for="code in availableCountries" :key="code" :value="code">
            {{ code }}
          </option>
        </select>

        <!-- Specjalne opcje sortowania (wirtualne sesje, noty, średnie) -->
        <select
          v-if="totalJumpSessionsCount > 0"
          v-model="specialSortSelectValue"
          class="filter-select filter-select-special"
          :class="{ 'is-active': Boolean(activeSpecialSort) }"
          :aria-label="t('weekend.specialSortLabel')"
          :title="t('weekend.specialSortLabel')"
        >
          <option value="">{{ t('weekend.specialSortDefault') }}</option>
          <option value="__virtual_pts_sum__">{{ t('weekend.sortVirtualPtsSum') }}</option>
          <option value="__notes_sum__">{{ t('weekend.sortNotesSum') }}</option>
          <option value="__virtual_pts_avg__">{{ t('weekend.sortVirtualPtsAvg') }}</option>
          <option value="__notes_avg__">{{ t('weekend.sortNotesAvg') }}</option>
          <option value="__dist_avg__">{{ t('weekend.sortDistAvg') }}</option>
          <option value="__rank_avg__">{{ t('weekend.sortRankAvg') }}</option>
        </select>

        <!-- Filtr: w każdej sesji w Top X (3, 5, 10, 20, 30) -->
        <select
          v-if="totalJumpSessionsCount > 0"
          v-model.number="topSessionFilter"
          class="filter-select filter-select-top"
          :class="{ 'is-active': topSessionFilter > 0 }"
          :aria-label="t('weekend.topFilterLabel')"
          :title="t('weekend.topFilterLabel')"
        >
          <option :value="0">{{ t('weekend.topFilterAll') }}</option>
          <option v-for="n in TOP_FILTER_OPTIONS" :key="`top-${n}`" :value="n">
            {{ t('weekend.topFilterN', { n }) }}
          </option>
        </select>

        <!-- Szybkie filtry (pigułki) -->
        <div class="quick-pills" role="group">
          <button
            type="button"
            class="quick-pill"
            :class="{ active: quickFilter === 'all' }"
            @click="quickFilter = 'all'"
          >
            {{ t('weekend.filterAll') }}
          </button>
          <button
            v-if="hasCompColumns"
            type="button"
            class="quick-pill"
            :class="{ active: quickFilter === 'scoring' }"
            @click="quickFilter = 'scoring'"
          >
            {{ t('weekend.filterScoring') }}
          </button>
          <button
            type="button"
            class="quick-pill"
            :class="{ active: quickFilter === 'squad' }"
            @click="quickFilter = 'squad'"
          >
            {{ t('weekend.filterSquad') }}
          </button>
        </div>

        <button
          v-if="hasActiveFilters"
          type="button"
          class="btn-reset-filters"
          @click="resetFilters"
        >
          <AppIcon name="x" :size="12" />
          <span>{{ t('common.clearFilters') }}</span>
        </button>

        <div class="filters-right-group">
          <div class="density-toggle" role="group" :aria-label="t('common.densityLabel')">
            <button
              type="button"
              class="density-btn"
              :class="{ active: density === 'comfortable' }"
              @click="setDensity('comfortable')"
            >
              {{ t('common.densityComfortable') }}
            </button>
            <button
              type="button"
              class="density-btn"
              :class="{ active: density === 'compact' }"
              @click="setDensity('compact')"
            >
              {{ t('common.densityCompact') }}
            </button>
          </div>
          <button
            type="button"
            class="btn-export-xlsx"
            :disabled="isExporting || summary.columns.length === 0"
            @click="exportToExcel"
          >
            <AppIcon :name="isExporting ? 'clock' : 'download'" :size="14" />
            <span>{{ isExporting ? t('weekend.exporting') : t('weekend.exportExcel') }}</span>
          </button>
          <span class="filter-counter">
            {{
              t('common.showingCount', {
                shown: filteredAndSortedAthletes.length,
                total: summary.athletes.length,
              })
            }}
          </span>
        </div>
      </div>

      <p v-if="exportError" class="export-err-msg">⚠️ {{ exportError }}</p>

      <div class="table-hints-row">
        <span class="cell-click-hint">💡 {{ t('weekend.cellClickHint') }}</span>
        <span v-if="summary.columns.length > 0" class="scroll-hint">
          ↔️ {{ t('weekend.scrollHint') }}
        </span>
      </div>

      <!-- BRAK KOLUMN Z WYNIKAMI -->
      <div v-if="summary.columns.length === 0" class="state-card">
        <p>{{ t('weekend.noResultsYet') }}</p>
      </div>

      <!-- BRAK ZAWODNIKÓW PO FILTRACH -->
      <div v-else-if="filteredAndSortedAthletes.length === 0" class="state-card">
        <p>
          {{
            quickFilter === 'squad' && !hasAnySelectionOrEsm
              ? t('weekend.emptySquadFilter')
              : t('weekend.emptyAfterFilters')
          }}
        </p>
        <button type="button" class="btn-secondary" @click="resetFilters">
          {{ t('common.clearFilters') }}
        </button>
      </div>

      <!-- ZBIORCZA TABELA WEEKENDOWA -->
      <div v-else class="table-scroll-wrap sj-table-wrap">
        <table class="weekend-table sj-table" :class="{ 'density-compact': isCompact }">
          <thead>
            <!-- RZĄD 1: GRUPY SESJI -->
            <tr class="hdr-group-row">
              <th
                rowspan="2"
                class="sticky-col th-athlete sortable"
                :class="{ sorted: sortKey === '__name__' || sortKey === '__price__' }"
                @click="toggleSort('__name__')"
              >
                <div class="th-athlete-inner">
                  <span>{{ t('weekend.thAthlete') }}</span>
                  <span v-if="sortKey === '__name__'" class="sort-ind">{{
                    getSortIndicator('__name__')
                  }}</span>
                  <button
                    v-if="hasPricesInTable"
                    type="button"
                    class="th-price-sort-btn"
                    :class="{ active: sortKey === '__price__' }"
                    :title="t('weekend.sortByPrice')"
                    @click.stop="toggleSort('__price__')"
                  >
                    {{ t('weekend.thPrice') }}
                    <span v-if="sortKey === '__price__'" class="sort-ind">{{
                      getSortIndicator('__price__')
                    }}</span>
                  </button>
                </div>
              </th>
              <th
                v-for="grp in headerGroups"
                :key="grp.group_key"
                :colspan="grp.colspan"
                class="th-group group-divider-left"
                :class="`grp-${grp.group_type.toLowerCase()}`"
              >
                <div class="grp-head-inner">
                  <span>{{ grp.label }}</span>
                  <small v-if="grp.date && grp.group_type !== 'TRAINING'" class="grp-date">
                    {{ formatShortDate(grp.date) }}
                  </small>
                  <span
                    v-if="grp.results_status === 'PROVISIONAL'"
                    class="grp-prov-dot"
                    :title="t('sessions.resultsStatusProvisionalHint')"
                  >
                    🕒
                  </span>
                </div>
              </th>
              <th
                v-if="hasCompColumns"
                rowspan="2"
                class="th-weekend-sum group-divider-left sortable"
                :class="{ sorted: sortKey === '__weekend_wc__' }"
                @click="toggleSort('__weekend_wc__')"
              >
                <div class="th-sum-inner">
                  <span>{{ t('weekend.thWeekendSum') }}</span>
                  <span class="sort-ind">{{ getSortIndicator('__weekend_wc__') }}</span>
                </div>
              </th>
              <!-- DYNAMICZNA KOLUMNA SPECJALNEGO SORTOWANIA (OPCJA 3A) -->
              <th
                v-if="activeSpecialSort"
                rowspan="2"
                class="th-special-metric group-divider-left sortable sorted"
                :title="t('weekend.colSpecialHint')"
                @click="toggleSort(activeSpecialSort)"
              >
                <div class="th-sum-inner">
                  <span>{{ activeSpecialColLabel }}</span>
                  <span class="sort-ind">{{ getSortIndicator(activeSpecialSort) }}</span>
                </div>
              </th>
            </tr>

            <!-- RZĄD 2: POSZCZEGÓLNE SERIE / KOLUMNY -->
            <tr class="hdr-sub-row">
              <th
                v-for="(col, cIdx) in summary.columns"
                :key="col.key"
                class="th-sub sortable"
                :class="[
                  `sub-${col.sub_type}`,
                  {
                    'group-divider-left': isFirstColOfGroup(cIdx),
                    sorted: sortKey === col.key,
                  },
                ]"
                @click="toggleSort(col.key)"
              >
                <div class="th-sub-inner">
                  <span>{{ formatSubColLabel(col) }}</span>
                  <span class="sort-ind">{{ getSortIndicator(col.key) }}</span>
                </div>
              </th>
            </tr>
          </thead>

          <tbody>
            <tr
              v-for="ath in filteredAndSortedAthletes"
              :key="ath.key"
              :class="{
                'row-selected': isAthleteSelected(ath.name),
                'row-esm-starter': isEsmStarter(ath),
                'row-esm-bench': isEsmBench(ath),
              }"
            >
              <!-- STICKY PIERWSZA KOLUMNA -->
              <td class="sticky-col td-athlete" @click="toggleAthlete(ath.name)">
                <div class="ath-cell-wrap">
                  <span
                    class="ath-check"
                    :class="{ checked: isAthleteSelected(ath.name) }"
                    aria-hidden="true"
                  >
                    {{ isAthleteSelected(ath.name) ? '✓' : '+' }}
                  </span>
                  <div class="ath-info">
                    <div class="ath-name-line">
                      <span class="ath-name">{{ ath.name }}</span>
                      <span
                        v-if="isEsmStarter(ath)"
                        class="esm-mini starter"
                        :title="t('weekend.esmStarterHint')"
                        >S</span
                      >
                      <span
                        v-else-if="isEsmBench(ath)"
                        class="esm-mini bench"
                        :title="t('weekend.esmBenchHint')"
                        >B</span
                      >
                    </div>
                    <div class="ath-sub-line">
                      <CountryFlag v-if="ath.country" :code="ath.country" size="sm" />
                      <span v-if="ath.country" class="ath-country">{{ ath.country }}</span>
                      <span v-if="getAthletePrice(ath) != null" class="ath-price">
                        {{ Number(getAthletePrice(ath)).toFixed(1) }}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    class="ath-info-btn"
                    :aria-label="t('weekend.openAthleteInfo')"
                    :title="t('weekend.openAthleteInfo')"
                    @click.stop="openAthleteModal(ath)"
                  >
                    <AppIcon name="info" :size="13" />
                  </button>
                </div>
              </td>

              <!-- KOMÓRKI SERII / KONKURSÓW -->
              <td
                v-for="(col, cIdx) in summary.columns"
                :key="`${ath.key}_${col.key}`"
                class="td-data"
                :class="[
                  `cell-${col.sub_type}`,
                  {
                    'group-divider-left': isFirstColOfGroup(cIdx),
                    'cell-podium':
                      ath.cells[col.key]?.rank != null && (ath.cells[col.key]?.rank ?? 99) <= 3,
                    'cell-clickable': col.sub_type === 'jump' && Boolean(ath.cells[col.key]),
                  },
                ]"
                :title="
                  col.sub_type === 'jump' && ath.cells[col.key]
                    ? t('weekend.openJumpInfo')
                    : undefined
                "
                @click="
                  col.sub_type === 'jump' && ath.cells[col.key]
                    ? openCellPopover(ath, col, ath.cells[col.key]!)
                    : undefined
                "
              >
                <template v-if="ath.cells[col.key]">
                  <!-- KOMÓRKA SKOKU (T1..Tn, Trial, QUA, S1, S2) -->
                  <div v-if="col.sub_type === 'jump'" class="jump-cell">
                    <template
                      v-if="
                        ath.cells[col.key]?.distance != null || ath.cells[col.key]?.points != null
                      "
                    >
                      <span v-if="ath.cells[col.key]?.distance != null" class="j-dist">
                        {{ formatDist(ath.cells[col.key]?.distance) }}
                      </span>
                      <span v-if="ath.cells[col.key]?.points != null" class="j-pts">
                        {{ formatPts(ath.cells[col.key]?.points) }}
                      </span>
                      <span
                        v-if="isNonScoringStatus(ath.cells[col.key]?.status)"
                        class="j-status-pill"
                      >
                        {{ ath.cells[col.key]?.status }}
                      </span>
                    </template>
                    <span v-else-if="ath.cells[col.key]?.status" class="j-status-pill">
                      {{ ath.cells[col.key]?.status }}
                    </span>
                    <span v-else class="j-empty">—</span>
                  </div>

                  <!-- KOMÓRKA SUMY KONKURSU -->
                  <div v-else-if="col.sub_type === 'total'" class="total-cell">
                    <span v-if="ath.cells[col.key]?.points != null" class="t-pts">
                      {{ formatPts(ath.cells[col.key]?.points) }}
                    </span>
                    <span v-else-if="ath.cells[col.key]?.status" class="j-status-pill">
                      {{ ath.cells[col.key]?.status }}
                    </span>
                    <span v-else class="j-empty">—</span>
                    <small
                      v-if="ath.cells[col.key]?.rank != null && (ath.cells[col.key]?.rank ?? 0) > 0"
                      class="t-rank"
                    >
                      #{{ ath.cells[col.key]?.rank }}
                    </small>
                  </div>

                  <!-- KOMÓRKA PKT PŚ -->
                  <div v-else class="wc-cell">
                    <strong :class="{ 'wc-zero': !ath.cells[col.key]?.points }">
                      {{ formatWcPts(ath.cells[col.key]?.points) }}
                    </strong>
                  </div>
                </template>
                <span v-else class="j-empty">—</span>
              </td>

              <!-- SUMA PKT PŚ WEEKENDU -->
              <td v-if="hasCompColumns" class="td-weekend-sum group-divider-left">
                <strong :class="{ 'wc-zero': !ath.weekend_wc_points }">
                  {{ formatWcPts(ath.weekend_wc_points) }}
                </strong>
              </td>

              <!-- DYNAMICZNA KOMÓRKA SPECJALNEGO SORTOWANIA (Z LICZNIKIEM SERII) -->
              <td
                v-if="activeSpecialSort"
                class="td-special-metric group-divider-left tabular-nums"
              >
                <div class="special-cell">
                  <strong :class="{ 'wc-zero': getSpecialCellDisplay(ath).value === '—' }">
                    {{ getSpecialCellDisplay(ath).value }}
                  </strong>
                  <small v-if="getSpecialCellDisplay(ath).count > 0" class="sp-series-count">
                    ({{ getSpecialCellDisplay(ath).count }}/{{ getSpecialCellDisplay(ath).total }})
                  </small>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <!-- POPOVER / MOBILE BOTTOM-SHEET ZE SZCZEGÓŁAMI SKOKU -->
    <Teleport to="body">
      <div
        v-if="activePopover && summary"
        class="popover-backdrop"
        role="dialog"
        aria-modal="true"
        @click.self="closeCellPopover"
      >
        <div class="popover-sheet">
          <div class="sheet-handle" aria-hidden="true"></div>
          <div class="sheet-head">
            <div class="sheet-title-wrap">
              <div class="sheet-ath-row">
                <CountryFlag
                  v-if="activePopover.athlete.country"
                  :code="activePopover.athlete.country"
                  size="sm"
                />
                <strong>{{ activePopover.athlete.name }}</strong>
                <span v-if="isNonScoringStatus(activePopover.cell.status)" class="j-status-pill">
                  {{ activePopover.cell.status }}
                </span>
              </div>
              <p class="sheet-sub">
                {{ summary.place }}
                <template v-if="activePopover.column.date">
                  · {{ activePopover.column.date }}</template
                >
                <template v-if="activePopover.column.time">
                  {{ activePopover.column.time }}</template
                >
              </p>
              <p class="sheet-session-line">
                <span class="sheet-round-badge">
                  {{ formatGroupLabel(activePopover.column) }} —
                  {{ formatSubColLabel(activePopover.column) }}
                </span>
                <span v-if="activePopover.column.hill_size" class="sheet-hill">
                  HS {{ activePopover.column.hill_size }}
                </span>
              </p>
            </div>
            <button
              type="button"
              class="sheet-close-btn"
              :aria-label="t('common.close')"
              @click="closeCellPopover"
            >
              ✕
            </button>
          </div>

          <!-- GŁÓWNE LICZBY SKOKU -->
          <div class="sheet-hero-grid">
            <div class="hero-metric">
              <span>{{ t('common.distance') }}</span>
              <strong>{{
                activePopover.cell.distance != null ? formatDist(activePopover.cell.distance) : '—'
              }}</strong>
            </div>
            <div class="hero-metric">
              <span>{{ t('common.points') }}</span>
              <strong>{{
                activePopover.cell.points != null ? formatPts(activePopover.cell.points) : '—'
              }}</strong>
            </div>
            <div class="hero-metric">
              <span>{{ t('weekend.rankInRound') }}</span>
              <strong>{{
                activePopover.cell.rank != null && activePopover.cell.rank > 0
                  ? `#${activePopover.cell.rank}`
                  : '—'
              }}</strong>
            </div>
          </div>

          <!-- OPCJONALNA TELEMETRIA (pokazuj wyłącznie obecne pola) -->
          <div v-if="popoverHasTelemetry" class="sheet-telemetry-grid">
            <div v-if="activePopover.cell.speed != null" class="tel-item">
              <span>{{ t('weekend.speed') }}</span>
              <strong>{{ Number(activePopover.cell.speed).toFixed(1) }} km/h</strong>
            </div>
            <div
              v-if="activePopover.cell.wind != null || activePopover.cell.wind_comp != null"
              class="tel-item"
            >
              <span>{{ t('weekend.wind') }}</span>
              <strong>
                <template v-if="activePopover.cell.wind != null">{{
                  formatSigned(activePopover.cell.wind, 'm/s')
                }}</template>
                <small v-if="activePopover.cell.wind_comp != null" class="tel-comp">
                  ({{ formatSigned(activePopover.cell.wind_comp, t('common.pts')) }})
                </small>
              </strong>
            </div>
            <div
              v-if="
                (activePopover.cell.gate != null &&
                  String(activePopover.cell.gate).trim() !== '') ||
                activePopover.cell.gate_comp != null
              "
              class="tel-item"
            >
              <span>{{ t('weekend.gate') }}</span>
              <strong>
                <template
                  v-if="
                    activePopover.cell.gate != null && String(activePopover.cell.gate).trim() !== ''
                  "
                >
                  {{ activePopover.cell.gate }}
                </template>
                <small v-if="activePopover.cell.gate_comp != null" class="tel-comp">
                  ({{ formatSigned(activePopover.cell.gate_comp, t('common.pts')) }})
                </small>
              </strong>
            </div>
          </div>

          <!-- OPCJONALNA POGODA SESJI -->
          <div v-if="popoverWeatherEntries.length > 0" class="sheet-weather">
            <span class="sheet-section-lbl">🌤️ {{ t('weekend.weatherTitle') }}</span>
            <div class="weather-chips">
              <span v-for="w in popoverWeatherEntries" :key="w.label" class="weather-chip">
                {{ w.label }}: <strong>{{ w.value }}</strong>
              </span>
            </div>
          </div>

          <!-- LINK DO PEŁNEJ SESJI -->
          <div class="sheet-footer">
            <RouterLink
              :to="`/sessions/${activePopover.column.session_id}`"
              class="btn-open-session"
              @click="closeCellPopover"
            >
              {{ t('weekend.openFullSession') }}
            </RouterLink>
          </div>
        </div>
      </div>

      <!-- MODAL ZBIORCZY: WSZYSTKIE SKOKI ZAWODNIKA W WEEKENDZIE -->
      <div
        v-if="activeAthleteModal && summary"
        class="popover-backdrop"
        role="dialog"
        aria-modal="true"
        @click.self="closeAthleteModal"
      >
        <div class="popover-sheet ath-modal-sheet">
          <div class="sheet-handle" aria-hidden="true"></div>
          <div class="sheet-head">
            <div class="sheet-title-wrap">
              <div class="sheet-ath-row">
                <CountryFlag
                  v-if="activeAthleteModal.country"
                  :code="activeAthleteModal.country"
                  size="sm"
                />
                <strong>{{ activeAthleteModal.name }}</strong>
                <span v-if="getAthletePrice(activeAthleteModal) != null" class="ath-price">
                  {{ Number(getAthletePrice(activeAthleteModal)).toFixed(1) }}
                </span>
              </div>
              <p class="sheet-sub">{{ summary.place }} · {{ t('weekend.athleteModalSub') }}</p>
            </div>
            <button
              type="button"
              class="sheet-close-btn"
              :aria-label="t('common.close')"
              @click="closeAthleteModal"
            >
              ✕
            </button>
          </div>

          <div class="sheet-hero-grid">
            <div class="hero-metric">
              <span>{{ t('weekend.modalWeekendSum') }}</span>
              <strong>{{ formatWcPts(activeAthleteModal.weekend_wc_points) }}</strong>
            </div>
            <div class="hero-metric">
              <span>{{ t('weekend.modalBestJump') }}</span>
              <strong>{{
                activeAthleteModal.best_distance != null
                  ? formatDist(activeAthleteModal.best_distance)
                  : '—'
              }}</strong>
            </div>
            <div class="hero-metric">
              <span>{{ t('weekend.modalBestPts') }}</span>
              <strong>{{
                activeAthleteModal.best_total_points != null
                  ? formatPts(activeAthleteModal.best_total_points)
                  : '—'
              }}</strong>
            </div>
          </div>

          <div v-if="athleteModalRows.length > 0" class="ath-modal-table-wrap sj-table-wrap">
            <table class="ath-modal-table sj-table">
              <thead>
                <tr>
                  <th>{{ t('weekend.modalColSession') }}</th>
                  <th class="num">{{ t('weekend.modalColDist') }}</th>
                  <th class="num">{{ t('weekend.modalColPts') }}</th>
                  <th class="num">{{ t('weekend.modalColRank') }}</th>
                  <th>{{ t('weekend.modalColTelemetry') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in athleteModalRows" :key="r.column.key">
                  <td class="modal-sess-cell">
                    <strong>{{ r.sessionLabel }}</strong>
                    <small v-if="r.weatherSummary">{{ r.weatherSummary }}</small>
                  </td>
                  <td class="num">
                    <span v-if="r.cell.distance != null">{{ formatDist(r.cell.distance) }}</span>
                    <span v-else-if="r.cell.status" class="j-status-pill">{{ r.cell.status }}</span>
                    <span v-else class="j-empty">—</span>
                  </td>
                  <td class="num">
                    {{ r.cell.points != null ? formatPts(r.cell.points) : '—' }}
                  </td>
                  <td class="num">
                    {{ r.cell.rank != null && r.cell.rank > 0 ? `#${r.cell.rank}` : '—' }}
                  </td>
                  <td class="modal-tel-cell">
                    <span v-if="r.cell.speed != null" class="tel-chip"
                      >{{ Number(r.cell.speed).toFixed(1) }} km/h</span
                    >
                    <span v-if="r.cell.wind != null" class="tel-chip">
                      {{ formatSigned(r.cell.wind, 'm/s') }}
                      <template v-if="r.cell.wind_comp != null">
                        ({{ formatSigned(r.cell.wind_comp) }})</template
                      >
                    </span>
                    <span
                      v-if="r.cell.gate != null && String(r.cell.gate).trim() !== ''"
                      class="tel-chip"
                    >
                      B{{ r.cell.gate }}
                      <template v-if="r.cell.gate_comp != null">
                        ({{ formatSigned(r.cell.gate_comp) }})</template
                      >
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="drawer-empty">{{ t('weekend.modalNoJumps') }}</p>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.weekend-page {
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  padding: 20px 22px;
  box-shadow: var(--shadow-card);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.ws-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  flex-wrap: wrap;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--color-border-subtle);
}
.ws-header-left {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  flex-wrap: wrap;
}
.btn-back {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 7px 12px;
  font-size: 0.84em;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}
.btn-back:hover {
  background: var(--color-border-subtle);
  color: var(--color-text);
}
.ws-place-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.ws-place-row h2 {
  margin: 0;
  font-size: 1.45em;
  font-weight: 800;
  color: var(--color-text);
}
.cat-badge {
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-size: 0.76em;
  font-weight: 800;
  padding: 2px 8px;
  border-radius: 5px;
  font-family: var(--font-mono);
}
.season-badge {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.76em;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 5px;
}
.ws-meta-line {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  color: var(--color-text-muted);
  font-size: 0.84em;
  font-weight: 600;
  margin-top: 4px;
}
.meta-dot {
  color: var(--color-border-strong);
}

.pending-strip {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  background: var(--color-surface-subtle);
  border: none;
  border-radius: var(--radius-md);
  padding: 8px 12px;
  font-size: 0.8em;
}
.pending-strip-label {
  color: var(--color-text-muted);
  font-weight: 700;
}
.pending-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  background: var(--color-info-soft);
  color: var(--color-info-text);
  text-decoration: none;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 0.92em;
}
.pending-pill.cancelled {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
}

/* SKŁADY / ESM */
.pkg-toolbar {
  background: var(--color-surface-subtle);
  border: none;
  border-radius: var(--radius-lg);
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.pkg-toolbar-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.pkg-stats {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.pkg-title {
  font-weight: 800;
  color: var(--color-text);
  font-size: 0.9em;
}
.pkg-sel-chip {
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 0.78em;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
}
.pkg-sum-chip {
  font-size: 0.8em;
  padding: 2px 9px;
  border-radius: 999px;
  font-weight: 600;
}
.pkg-sum-chip.pts {
  background: var(--color-success-soft);
  color: var(--color-success-text);
}
.pkg-sum-chip.price {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}
.pkg-hint {
  font-size: 0.8em;
  color: var(--color-text-muted);
}
.pkg-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.btn-compare {
  background: var(--color-text);
  color: var(--color-surface);
  border: none;
  border-radius: var(--radius-sm);
  padding: 6px 12px;
  font-size: 0.82em;
  font-weight: 700;
  cursor: pointer;
}
.btn-compare.active {
  background: var(--color-primary);
  color: #ffffff;
}
.btn-ghost-sm {
  background: var(--color-surface);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 5px 10px;
  font-size: 0.78em;
  font-weight: 700;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.btn-ghost-sm:hover:not(:disabled) {
  background: var(--color-border-subtle);
  color: var(--color-text);
}
.pkg-selected-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.sel-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: var(--color-primary-soft);
  color: var(--color-primary);
  border-radius: 999px;
  padding: 3px 9px;
  font-size: 0.78em;
  font-weight: 700;
}
.sel-pill-pts {
  opacity: 0.8;
}
.sel-pill-x {
  background: transparent;
  border: none;
  color: inherit;
  font-weight: 800;
  cursor: pointer;
  padding: 0 2px;
  font-size: 1.05em;
  line-height: 1;
}
.pkg-save-inline {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.pkg-name-input {
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text);
  border-radius: var(--radius-sm);
  padding: 4px 9px;
  font-size: 0.8em;
  width: 170px;
}
.btn-save-pkg {
  background: var(--color-primary);
  color: #ffffff;
  border: none;
  border-radius: var(--radius-sm);
  padding: 5px 10px;
  font-size: 0.78em;
  font-weight: 700;
  cursor: pointer;
}

.pkg-drawer {
  border-top: 1px solid var(--color-border-subtle);
  padding-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.drawer-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 10px;
  flex-wrap: wrap;
}
.drawer-head strong {
  color: var(--color-text);
}
.drawer-sub {
  margin: 2px 0 0;
  font-size: 0.78em;
  color: var(--color-text-muted);
}
.drawer-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.scope-switch {
  display: inline-flex;
  background: var(--color-surface);
  border-radius: var(--radius-sm);
  padding: 2px;
}
.scope-switch button {
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  font-size: 0.75em;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 4px;
  cursor: pointer;
}
.scope-switch button.active {
  background: var(--color-primary);
  color: #ffffff;
}
.esm-msg {
  margin: 0;
  font-size: 0.8em;
  font-weight: 700;
  color: var(--color-primary);
}
.squads-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 10px;
}
.squad-card {
  background: var(--color-surface);
  border: none;
  border-radius: var(--radius-md);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  box-shadow: var(--shadow-card);
}
.squad-card.leader {
  background: var(--color-success-soft);
}
.sq-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
}
.sq-name-wrap {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 0.84em;
  color: var(--color-text);
  min-width: 0;
}
.sq-badge {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.72em;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 4px;
  white-space: nowrap;
}
.sq-pts {
  font-weight: 800;
  color: var(--color-primary);
  font-size: 0.84em;
  white-space: nowrap;
}
.sq-meta {
  font-size: 0.75em;
  color: var(--color-text-muted);
}
.sq-athletes {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.sq-ath-tag {
  background: var(--color-surface-subtle);
  border-radius: 4px;
  padding: 2px 6px;
  font-size: 0.72em;
  color: var(--color-text-secondary);
}
.sq-price {
  color: var(--color-warning-text);
  margin-left: 2px;
}
.sq-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
}
.btn-sq-apply {
  background: var(--color-primary-soft);
  color: var(--color-primary);
  border: none;
  border-radius: 5px;
  padding: 4px 8px;
  font-size: 0.75em;
  font-weight: 700;
  cursor: pointer;
}
.btn-sq-del {
  background: transparent;
  border: 1px solid var(--color-danger-border);
  color: var(--color-danger-text);
  border-radius: 5px;
  padding: 3px 7px;
  cursor: pointer;
}
.sq-corner-btns {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.btn-sq-edit {
  background: transparent;
  border: 1px solid var(--color-border-strong);
  color: var(--color-text-secondary);
  border-radius: 5px;
  padding: 3px 7px;
  cursor: pointer;
}
.btn-sq-edit:hover {
  background: var(--color-surface-subtle);
}
.btn-sq-save {
  background: var(--color-primary);
  color: #ffffff;
  border: none;
  border-radius: 5px;
  padding: 4px 10px;
  font-size: 0.75em;
  font-weight: 700;
  cursor: pointer;
}
.squad-card.editing {
  outline: 2px solid var(--color-primary);
}
.sq-edit-input {
  flex: 1;
  min-width: 0;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface-subtle);
  color: var(--color-text);
  border-radius: 6px;
  padding: 4px 8px;
  font-size: 0.82em;
  font-weight: 600;
}
.sq-edit-hint {
  margin: 0;
  font-size: 0.72em;
  color: var(--color-primary);
  line-height: 1.3;
}
.sq-ath-x {
  background: none;
  border: none;
  color: var(--color-text-muted);
  cursor: pointer;
  margin-left: 4px;
  padding: 0 2px;
  font-weight: 700;
}
.sq-ath-x:hover {
  color: var(--color-danger-text);
}
.drawer-empty {
  margin: 0;
  font-size: 0.82em;
  color: var(--color-text-muted);
}

/* FILTRY */
.filters-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.filter-search {
  flex: 1 1 160px;
  min-width: 135px;
  max-width: 220px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 6px 10px;
  font-size: 0.82em;
  color: var(--color-text);
  background: var(--color-surface);
}
.filter-search:focus,
.filter-select:focus {
  outline: none;
  border-color: var(--color-primary);
}
.filter-select {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 6px 8px;
  font-size: 0.82em;
  color: var(--color-text);
  background: var(--color-surface);
  font-weight: 600;
}
.filter-select-special.is-active,
.filter-select-top.is-active {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-weight: 700;
}
.quick-pills {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}
.quick-pill {
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text-secondary);
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 0.76em;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background 0.15s,
    border-color 0.15s,
    color 0.15s;
}
.quick-pill:hover {
  background: var(--color-surface-subtle);
  color: var(--color-text);
}
.quick-pill.active {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: #ffffff;
}
.btn-reset-filters {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border-radius: var(--radius-sm);
  padding: 4px 9px;
  font-size: 0.76em;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}
.btn-reset-filters:hover {
  color: var(--color-text);
  border-color: var(--color-border-strong);
}
.filters-right-group {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.btn-export-xlsx {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid var(--color-success-border, var(--color-border));
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border-radius: var(--radius-sm);
  padding: 5px 10px;
  font-size: 0.78em;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: filter 0.15s;
}
.btn-export-xlsx:hover:not(:disabled) {
  filter: brightness(0.95);
}
.btn-export-xlsx:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.export-err-msg {
  margin: -6px 0 0;
  font-size: 0.78em;
  font-weight: 700;
  color: var(--color-danger-text);
}
.filter-counter {
  font-size: 0.76em;
  color: var(--color-text-muted);
  font-weight: 600;
  white-space: nowrap;
}
.table-hints-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: -6px 0 -4px;
  flex-wrap: wrap;
}
.cell-click-hint {
  font-size: 0.72em;
  color: var(--color-text-muted);
}
.scroll-hint {
  font-size: 0.72em;
  color: var(--color-text-muted);
  display: none;
}

/* TABELA */
.table-scroll-wrap {
  width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  position: relative;
}
.weekend-table {
  border-collapse: separate;
  border-spacing: 0;
  width: max-content;
  min-width: 100%;
  font-size: 0.78rem;
}
.weekend-table th,
.weekend-table td {
  border-right: none;
  padding: 5px 6px;
}

/* Tryb Kompakt — maksymalna gęstość pod 1280px–1440px */
.weekend-table.density-compact {
  font-size: 0.72rem;
}
.weekend-table.density-compact th,
.weekend-table.density-compact td {
  padding: 3px 5px;
}
.weekend-table.density-compact .sticky-col {
  min-width: 162px;
  max-width: 185px;
}
.weekend-table.density-compact .td-data {
  min-width: 58px;
}
.weekend-table.density-compact .td-data.cell-total {
  min-width: 52px;
}
.weekend-table.density-compact .td-data.cell-wc_pts {
  min-width: 44px;
}
.weekend-table.density-compact .td-weekend-sum,
.weekend-table.density-compact .td-special-metric {
  min-width: 56px;
}
.weekend-table.density-compact .ath-info {
  gap: 0;
}
.weekend-table.density-compact .ath-sub-line {
  font-size: 0.76em;
}

.weekend-table thead th {
  background: var(--table-head-bg);
  color: var(--table-head-text);
  font-weight: 700;
  position: sticky;
  top: 0;
  z-index: 2;
  border-bottom: 1px solid var(--table-head-border);
}
.th-group {
  font-size: 0.7rem;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  text-align: center;
  padding: 5px 6px;
}
.th-group.grp-competition {
  box-shadow: inset 0 2px 0 var(--color-cyan);
}
.th-group.grp-qua {
  box-shadow: inset 0 2px 0 #60a5fa;
}
.th-group.grp-trial {
  box-shadow: inset 0 2px 0 #fbbf24;
}
.grp-head-inner {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}
.grp-date {
  font-weight: 600;
  color: var(--table-head-muted);
  font-size: 0.9em;
}
.th-sub {
  font-size: 0.69rem;
  text-align: center;
  background: var(--table-head-bg) !important;
  color: var(--table-head-muted) !important;
  white-space: nowrap;
  border-bottom: 2px solid var(--table-head-border) !important;
}
.th-sub.sub-total {
  color: #bae6fd !important;
}
.th-sub.sub-wc_pts {
  color: #86efac !important;
}
.th-weekend-sum {
  background: var(--table-head-bg) !important;
  color: #bae6fd !important;
  text-align: center;
  font-size: 0.71rem;
  min-width: 60px;
}
.th-special-metric {
  background: var(--table-head-bg) !important;
  color: #bae6fd !important;
  text-align: center;
  font-size: 0.71rem;
  min-width: 68px;
  white-space: nowrap;
}
.group-divider-left {
  border-left: 1px solid var(--color-border) !important;
}
.weekend-table thead .group-divider-left {
  border-left: 1px solid var(--table-head-border) !important;
}
.sortable {
  cursor: pointer;
  user-select: none;
}
.sortable:hover {
  background-color: var(--table-head-bg-hover) !important;
  color: #ffffff !important;
}
.sortable.sorted {
  background-color: var(--table-head-bg-active) !important;
  box-shadow: inset 0 -2px 0 var(--color-cyan);
}
.th-athlete-inner,
.th-sub-inner,
.th-sum-inner {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
}
.th-price-sort-btn {
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: rgba(255, 255, 255, 0.08);
  color: var(--table-head-muted);
  border-radius: 4px;
  padding: 1px 5px;
  font-size: 0.85em;
  font-weight: 700;
  cursor: pointer;
  margin-left: 4px;
  line-height: 1.2;
}
.th-price-sort-btn:hover {
  color: #ffffff;
  border-color: rgba(255, 255, 255, 0.45);
}
.th-price-sort-btn.active {
  background: var(--color-cyan);
  color: #0b1526;
  border-color: var(--color-cyan);
}
.sort-ind {
  font-size: 0.85em;
  color: var(--color-cyan);
}

/* STICKY FIRST COLUMN */
.sticky-col {
  position: sticky;
  left: 0;
  z-index: 3;
  background-color: var(--table-sticky-bg);
  box-shadow: var(--table-sticky-shadow);
  min-width: 178px;
  max-width: 210px;
}
.weekend-table tbody tr:nth-child(even) .sticky-col {
  background-color: var(--table-sticky-zebra-bg);
}
.weekend-table tbody tr:hover .sticky-col {
  background-color: var(--table-sticky-hover-bg);
}
.weekend-table thead .sticky-col {
  z-index: 5;
  background: var(--table-head-bg);
  color: var(--table-head-text);
  text-align: left;
  padding-left: 8px;
}
.td-athlete {
  cursor: pointer;
  padding: 4px 8px;
}
.row-selected .sticky-col,
.row-selected td {
  background: var(--color-primary-soft) !important;
}
.row-selected .sticky-col {
  box-shadow:
    inset 3px 0 0 var(--color-primary),
    var(--table-sticky-shadow);
}
.row-esm-starter:not(.row-selected) .sticky-col {
  box-shadow:
    inset 3px 0 0 var(--color-success),
    var(--table-sticky-shadow);
}
.row-esm-bench:not(.row-selected) .sticky-col {
  box-shadow:
    inset 3px 0 0 var(--color-warning),
    var(--table-sticky-shadow);
}
.weekend-table tbody tr:hover td {
  background: var(--table-hover-bg);
}

.ath-cell-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
}
.ath-check {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
  font-size: 0.74em;
  font-weight: 800;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.ath-check.checked {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: #ffffff;
}
.ath-info {
  min-width: 0;
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.ath-info-btn {
  width: 22px;
  height: 22px;
  min-width: 22px;
  border-radius: 50%;
  border: 1px solid transparent;
  background: transparent;
  color: var(--color-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition:
    background 0.15s,
    color 0.15s,
    border-color 0.15s;
}
.ath-info-btn:hover {
  background: var(--color-primary-soft);
  border-color: var(--color-border);
  color: var(--color-primary);
}
.ath-name-line {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.ath-name {
  font-weight: 700;
  color: var(--color-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.esm-mini {
  font-size: 0.65em;
  font-weight: 800;
  padding: 1px 4px;
  border-radius: 3px;
  flex-shrink: 0;
}
.esm-mini.starter {
  background: var(--color-success-soft);
  color: var(--color-success-text);
}
.esm-mini.bench {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}
.ath-sub-line {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 0.82em;
  color: var(--color-text-muted);
}
.ath-price {
  color: var(--color-text-muted);
  font-weight: 600;
  font-size: 0.9em;
  font-variant-numeric: tabular-nums;
}

/* KOMÓRKI DANYCH */
.td-data {
  text-align: center;
  min-width: 66px;
}
.td-data.cell-total {
  min-width: 58px;
  background: var(--color-bg);
}
.td-data.cell-wc_pts {
  min-width: 48px;
  background: var(--color-surface);
}
.td-data.cell-clickable {
  cursor: pointer;
  transition:
    background 0.12s,
    box-shadow 0.12s;
}
.td-data.cell-clickable:hover {
  background: var(--color-primary-soft) !important;
  box-shadow: inset 0 0 0 1px var(--color-primary);
}
.td-data.cell-podium .j-dist,
.td-data.cell-podium .t-pts {
  color: var(--color-primary);
}
.jump-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  line-height: 1.18;
  text-align: center;
}
.j-dist {
  font-weight: 700;
  color: var(--color-text);
  white-space: nowrap;
}
.j-pts {
  font-size: 0.84em;
  color: var(--color-text-muted);
  white-space: nowrap;
}
.j-status-pill {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  font-size: 0.72em;
  font-weight: 800;
  padding: 1px 5px;
  border-radius: 999px;
}
.j-empty {
  color: var(--color-border-strong);
}
.total-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  line-height: 1.18;
}
.t-pts {
  font-weight: 800;
  color: var(--color-text);
}
.t-rank {
  font-size: 0.8em;
  color: var(--color-text-muted);
  font-weight: 700;
}
.wc-cell strong,
.td-weekend-sum strong,
.td-special-metric strong {
  color: var(--color-text);
  font-weight: 800;
}
.wc-zero {
  color: var(--color-text-muted) !important;
  font-weight: 600 !important;
}
.td-weekend-sum {
  text-align: center;
  background: var(--color-primary-soft);
  min-width: 60px;
  font-size: 1.02em;
}
.td-special-metric {
  text-align: center;
  background: var(--color-info-soft);
  min-width: 68px;
  white-space: nowrap;
}
.special-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  line-height: 1.16;
}
.sp-series-count {
  font-size: 0.78em;
  font-weight: 700;
  color: var(--color-text-muted);
}

/* STANY PUSTE / BŁĘDU */
.state-card {
  background: var(--color-surface-subtle);
  border: none;
  border-radius: var(--radius-lg);
  padding: 28px 20px;
  text-align: center;
  color: var(--color-text-secondary);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.state-card.error {
  background: var(--color-danger-soft);
}
.error-msg {
  color: var(--color-danger-text);
  font-weight: 700;
  margin: 0;
}
.state-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.btn-primary {
  background: var(--color-primary);
  color: #ffffff;
  border: none;
  border-radius: var(--radius-sm);
  padding: 8px 14px;
  font-weight: 700;
  cursor: pointer;
}
.btn-secondary {
  background: var(--color-surface);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 8px 14px;
  font-weight: 700;
  cursor: pointer;
}

/* POPOVER / MOBILE BOTTOM-SHEET */
.popover-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(2, 6, 23, 0.58);
  z-index: 1200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}
.popover-sheet {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 14px;
  width: 100%;
  max-width: 440px;
  padding: 18px 20px;
  box-shadow: var(--shadow-elevated);
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-height: 90vh;
  overflow-y: auto;
}
.sheet-handle {
  display: none;
  width: 40px;
  height: 4px;
  background: var(--color-border-strong);
  border-radius: 999px;
  margin: -4px auto 2px;
}
.sheet-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 10px;
}
.sheet-ath-row {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  font-size: 1.08em;
  color: var(--color-text);
}
.sheet-sub {
  margin: 4px 0 0;
  font-size: 0.82em;
  color: var(--color-text-muted);
}
.sheet-session-line {
  margin: 6px 0 0;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.sheet-round-badge {
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-size: 0.76em;
  font-weight: 800;
  padding: 2px 8px;
  border-radius: 999px;
}
.sheet-hill {
  font-size: 0.76em;
  color: var(--color-text-secondary);
  font-weight: 700;
}
.sheet-close-btn {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 1em;
  cursor: pointer;
  flex-shrink: 0;
}
.sheet-hero-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.hero-metric {
  background: var(--color-surface-subtle);
  border: none;
  border-radius: 10px;
  padding: 10px 8px;
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.hero-metric span {
  font-size: 0.72em;
  color: var(--color-text-muted);
  font-weight: 700;
  text-transform: uppercase;
}
.hero-metric strong {
  font-size: 1.05em;
  color: var(--color-text);
}
.sheet-telemetry-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 8px;
}
.tel-item {
  background: var(--color-primary-soft);
  border: none;
  border-radius: var(--radius-md);
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.tel-item span {
  font-size: 0.72em;
  color: var(--color-primary);
  font-weight: 700;
}
.tel-item strong {
  font-size: 0.9em;
  color: var(--color-text);
}
.tel-comp {
  font-weight: 600;
  color: var(--color-text-secondary);
  margin-left: 3px;
}
.sheet-weather {
  background: var(--color-surface-subtle);
  border: none;
  border-radius: var(--radius-md);
  padding: 9px 11px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.sheet-section-lbl {
  font-size: 0.76em;
  font-weight: 800;
  color: var(--color-text-secondary);
}
.weather-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.weather-chip {
  background: var(--color-surface);
  border-radius: 999px;
  padding: 2px 8px;
  font-size: 0.78em;
  color: var(--color-text-secondary);
}
.sheet-footer {
  display: flex;
  justify-content: stretch;
}
.btn-open-session {
  width: 100%;
  text-align: center;
  background: var(--color-primary);
  color: #ffffff;
  text-decoration: none;
  padding: 10px 14px;
  border-radius: var(--radius-md);
  font-weight: 700;
  font-size: 0.88em;
}
.btn-open-session:hover {
  background: var(--color-primary-hover);
}

/* MODAL ZBIORCZY ZAWODNIKA */
.ath-modal-sheet {
  max-width: 680px;
}
.ath-modal-table-wrap {
  width: 100%;
  overflow-x: auto;
}
.ath-modal-table {
  font-size: 0.8em;
}
.ath-modal-table th.num,
.ath-modal-table td.num {
  text-align: right;
  white-space: nowrap;
}
.modal-sess-cell {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.modal-sess-cell strong {
  color: var(--color-text);
}
.modal-sess-cell small {
  font-size: 0.84em;
  color: var(--color-text-muted);
}
.modal-tel-cell {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.tel-chip {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border-radius: 4px;
  padding: 1px 6px;
  font-size: 0.85em;
  white-space: nowrap;
}

@media (max-width: 768px) {
  .weekend-page {
    padding: 12px;
    gap: 10px;
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
    overflow-x: clip;
  }
  .scroll-hint {
    display: block;
  }
  .filter-search {
    flex: 1 1 100%;
    max-width: 100%;
    min-width: 0;
    box-sizing: border-box;
  }
  .filter-select {
    max-width: 100%;
    min-width: 0;
    box-sizing: border-box;
  }
  .filter-select-special,
  .filter-select-top {
    flex: 1 1 100%;
    width: 100%;
  }

  .filters-right-group {
    margin-left: 0;
    width: 100%;
    justify-content: space-between;
  }
  .sticky-col {
    min-width: 148px;
    max-width: 168px;
  }
  .td-data {
    min-width: 62px;
  }
  .popover-backdrop {
    align-items: flex-end;
    padding: 0;
  }
  .popover-sheet,
  .ath-modal-sheet {
    max-width: 100%;
    border-radius: 18px 18px 0 0;
    padding: 12px 16px 24px;
    animation: sheetSlideUp 0.18s ease-out;
  }
  .sheet-handle {
    display: block;
  }
}

@keyframes sheetSlideUp {
  from {
    transform: translateY(100%);
  }
  to {
    transform: translateY(0);
  }
}
</style>
