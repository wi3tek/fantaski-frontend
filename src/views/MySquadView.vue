<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { api, clearApiCache } from '@/api/client'
import { useAuth } from '@/stores/auth'
import { useI18n } from '@/i18n'
import { useAthletePackages, normalizeAthName, type EsmPlayer, type EsmTeam } from '@/composables/useAthletePackages'
import {
  clearSquadCache,
  isSquadCacheFresh,
  readSquadCache,
  writeSquadCache,
  type SquadCacheSnapshot,
} from '@/composables/useSquadCache'
import { getCurrentFisSeason } from '@/utils/season'
import { buildFormStripItems, isHotForm, resolveWcRanks, type DisciplineCardInfo, type RecentFormEntry } from '@/utils/formBadges'
import CountryFlag from '@/components/CountryFlag.vue'
import FormStrip from '@/components/FormStrip.vue'
import AppIcon from '@/components/AppIcon.vue'
import SkiLoader from '@/components/SkiLoader.vue'
import SquadHistoryChart, { type SquadHistoryPoint } from '@/components/squad/SquadHistoryChart.vue'

interface AthleteCatalogItem {
  fis_code?: number | string | null
  full_name: string
  country_code?: string
  flagUrl?: string | null
  price?: number | null
  previous_price?: number | null
  price_delta?: number | null
  price_updated_at?: string | null
  isInjured?: boolean
  isDisabled?: boolean
  status?: string
  recent_ranks?: (number | string | null)[]
  recent_form?: RecentFormEntry[]
  recent_ranks_wc?: (number | string | null)[]
  recent_form_wc?: RecentFormEntry[]
  discipline_card?: DisciplineCardInfo | null
}

interface WeekendCell {
  type?: string
  points?: number | null
  rank?: number | null
  status?: string | null
}

interface WeekendAthleteRow {
  fis_code?: number | string | null
  name: string
  country?: string
  weekend_wc_points?: number
  best_rank?: number | null
  cells?: Record<string, WeekendCell>
}

interface WeekendSummaryPayload {
  event_key: string
  event_id?: string | null
  place: string
  country?: string
  season?: string
  category_code?: string
  date_range?: { min?: string; max?: string; label?: string }
  competitions_count?: number
  columns?: Array<{
    key: string
    group_type?: string
    sub_type?: string
    hill_size?: number | string | null
    hill_type?: string | null
    date?: string
  }>
  athletes: WeekendAthleteRow[]
}

interface SessionListItem {
  _id: string
  title?: string
  date?: string
  time?: string
  event_id?: string | number | null
  event_place?: string
  event_country?: string
  category_code?: string
  session_type?: string
  hillSize?: number | string | null
  hillType?: string
  season?: string
  has_results?: boolean
  is_cancelled?: boolean
}

interface LiveEntry {
  fis_code?: number | string | null
  name: string
  country?: string | null
  rank?: number | null
  total_points?: number | null
  competition_points?: number | null
  status?: string | null
}

interface LiveSnapshot {
  enabled: boolean
  state: 'LIVE' | 'STARTING_SOON' | 'FINISHED' | 'IDLE'
  event_place?: string | null
  round_code?: string | null
  status_label?: string | null
  entries?: LiveEntry[]
}

interface NextCompetition {
  found: boolean
  place?: string
  country?: string
  country_code?: string
  hill_size?: number | string | null
  hill_type?: string | null
  date?: string
  time?: string
  session_title?: string
  qualification?: {
    date?: string | null
    time?: string | null
    title?: string | null
  } | null
}

interface CalendarEvent {
  event_id?: string | number | null
  date_label?: string
  end_date?: string
  place: string
  country?: string
  tournament_tag?: 'TCS' | 'RAW_AIR' | 'PLANICA_7' | null
  status?: string
  sessions?: Array<{
    date?: string
    time?: string
    session_type?: string
    hillSize?: number | string | null
    hillType?: string | null
  }>
}

interface ResolvedSquadPlayer {
  slotIndex: number
  isStarter: boolean
  isCaptain: boolean
  fis_code: number | string | null
  name: string
  country: string
  price: number | null
  priceDelta: number | null
  previousPrice: number | null
  isInjured: boolean
  isDisabled: boolean
  recentRanks: (number | string | null)[]
  recentForm: RecentFormEntry[]
  weekendPts: number
  livePts: number | null
  displayPts: number
  readinessStatus: 'active' | 'injured' | 'dsq' | 'dns' | 'dnq'
  disciplineCard: DisciplineCardInfo | null
  badge: 'hot' | 'value' | null
  formScore: number
  hillFitBonus: number
  optimalScore: number
}

interface WeekendGroupMeta {
  key: string
  place: string
  country: string
  minDate: string
  maxDate: string
  hasCompResults: boolean
  hasAnyResults: boolean
  hillSize?: number | string | null
  hillType?: string | null
}

const auth = useAuth()
const { t, formatHillType, formatLocaleDate } = useI18n()
const formatShortDate = (raw?: string | null) =>
  formatLocaleDate(raw || '', { day: '2-digit', month: '2-digit' })
const currentSeason = getCurrentFisSeason()

// Loading & error state
const isLoading = ref(true)
const isBackgroundRefreshing = ref(false)
const loadError = ref('')
const isLoadingHistory = ref(false)
let currentDataVersion: string | null = null
let lastSilentSource: string | null = null
let activeLoadId = 0
let isMountedView = true

// Live clock for countdowns
const nowMs = ref(Date.now())
let clockTimer: ReturnType<typeof setInterval> | null = null

// Data sources
const weekendSummary = ref<WeekendSummaryPayload | null>(null)
const weekendRows = computed<WeekendAthleteRow[]>(() => weekendSummary.value?.athletes || [])

const {
  savedPackages,
  esmStatus,
  isSyncingEsmInline,
  esmActionMessage,
  loadPackagesFromStorage,
  fetchEsmStatus,
  syncEsmInline,
  cleanupPackages,
} = useAthletePackages({
  results: weekendRows,
  getPointsFromRow: (row: any) => Number(row?.weekend_wc_points) || 0,
  maxSelected: 8,
})

const selectedSquadSource = ref<string>('esm') // 'esm' or savedPackage.id
const catalogList = ref<AthleteCatalogItem[]>([])
const catalogByFis = ref<Record<string, AthleteCatalogItem>>({})
const catalogByName = ref<Record<string, AthleteCatalogItem>>({})
const nextComp = ref<NextCompetition>({ found: false })
const upcomingStartListCodes = ref<Set<number>>(new Set())
const upcomingStartListLabel = ref('')

const fetchUpcomingStartList = async () => {
  const place = nextComp.value.place
  const dateStr = nextComp.value.qualification?.date || nextComp.value.date
  if (!nextComp.value.found || !place || !dateStr) {
    upcomingStartListCodes.value = new Set()
    upcomingStartListLabel.value = ''
    return
  }
  try {
    const qs = new URLSearchParams({
      hill_place: place,
      date: String(dateStr).slice(0, 10),
      competition_type: 'WC',
    })
    const res = await api.get<{ found?: boolean; fis_codes?: number[]; source_label?: string }>(
      `/prediction/start-list?${qs.toString()}`,
      { cacheTtlMs: 120000 },
    )
    if (res?.found && Array.isArray(res.fis_codes) && res.fis_codes.length > 0) {
      upcomingStartListCodes.value = new Set(res.fis_codes.map((c) => Number(c)).filter((n) => Number.isFinite(n)))
      upcomingStartListLabel.value = res.source_label || 'Start List PDF'
    } else {
      upcomingStartListCodes.value = new Set()
      upcomingStartListLabel.value = ''
    }
  } catch {
    upcomingStartListCodes.value = new Set()
    upcomingStartListLabel.value = ''
  }
}
const liveStatus = ref<{ enabled: boolean; state: 'LIVE' | 'STARTING_SOON' | 'IDLE'; pulse_level?: string }>({
  enabled: false,
  state: 'IDLE',
})
const liveSnapshot = ref<LiveSnapshot | null>(null)
const seasonWeekends = ref<WeekendGroupMeta[]>([])
const historyPoints = ref<SquadHistoryPoint[]>([])
const upcomingCalendar = ref<CalendarEvent[]>([])
const athleteHillStats = ref<Record<string, Record<string, { starts: number; avgPoints: number | null; bestRank: number | null }>>>({})

// Mobile-friendly collapsible module states (open by default on desktop)
const isDesktop = () => (typeof window !== 'undefined' ? window.innerWidth >= 768 : true)
const ROSTER_VIEW_STORAGE_KEY = 'fantaski_my_squad_roster_view'
const loadStoredRosterView = (): 'hill' | 'list' => {
  try {
    const saved = localStorage.getItem(ROSTER_VIEW_STORAGE_KEY)
    if (saved === 'list' || saved === 'hill') return saved
  } catch {
    // ignore storage errors
  }
  return 'hill'
}
const rosterViewMode = ref<'hill' | 'list'>(loadStoredRosterView())
const setRosterViewMode = (mode: 'hill' | 'list') => {
  rosterViewMode.value = mode
  try {
    localStorage.setItem(ROSTER_VIEW_STORAGE_KEY, mode)
  } catch {
    // ignore storage errors
  }
}

const selectedArenaPlayer = ref<ResolvedSquadPlayer | null>(null)
const openArenaPlayerModal = (player: ResolvedSquadPlayer) => {
  selectedArenaPlayer.value = player
}
const closeArenaPlayerModal = () => {
  selectedArenaPlayer.value = null
}

const isExportingPng = ref(false)
const pngExportMsg = ref('')
let pngMsgTimer: ReturnType<typeof setTimeout> | null = null

// Selected candidate key in "Sprzedaż" to drive "Kupno" replacements
const selectedSellKey = ref<string>('')
const transferScope = ref<'wc' | 'all'>('wc')

interface CountrySuitTheme {
  suit: string
  stripe1: string
  stripe2: string
}

const COUNTRY_SUIT_THEMES: Record<string, CountrySuitTheme> = {
  POL: { suit: '#991b1b', stripe1: '#ffffff', stripe2: '#ef4444' },
  AUT: { suit: '#7f1d1d', stripe1: '#ef4444', stripe2: '#ffffff' },
  NOR: { suit: '#1e3a8a', stripe1: '#ef4444', stripe2: '#ffffff' },
  GER: { suit: '#18181b', stripe1: '#ef4444', stripe2: '#facc15' },
  JPN: { suit: '#1e293b', stripe1: '#ffffff', stripe2: '#dc2626' },
  SLO: { suit: '#1d4ed8', stripe1: '#ffffff', stripe2: '#22c55e' },
  SUI: { suit: '#991b1b', stripe1: '#ffffff', stripe2: '#ef4444' },
  FIN: { suit: '#1e40af', stripe1: '#ffffff', stripe2: '#38bdf8' },
  USA: { suit: '#1e3a8a', stripe1: '#ef4444', stripe2: '#ffffff' },
  BUL: { suit: '#166534', stripe1: '#ffffff', stripe2: '#ef4444' },
  FRA: { suit: '#1d4ed8', stripe1: '#ffffff', stripe2: '#ef4444' },
  ITA: { suit: '#15803d', stripe1: '#ffffff', stripe2: '#ef4444' },
  EST: { suit: '#1d4ed8', stripe1: '#0f172a', stripe2: '#ffffff' },
  KAZ: { suit: '#0284c7', stripe1: '#38bdf8', stripe2: '#facc15' },
  UKR: { suit: '#1d4ed8', stripe1: '#38bdf8', stripe2: '#facc15' },
  CZE: { suit: '#1e3a8a', stripe1: '#ffffff', stripe2: '#ef4444' },
  CAN: { suit: '#991b1b', stripe1: '#ffffff', stripe2: '#ef4444' },
  ROU: { suit: '#1e3a8a', stripe1: '#facc15', stripe2: '#ef4444' },
  TUR: { suit: '#991b1b', stripe1: '#ffffff', stripe2: '#ef4444' },
  SVK: { suit: '#1e3a8a', stripe1: '#ffffff', stripe2: '#ef4444' },
}

const DEFAULT_SUIT_THEME: CountrySuitTheme = {
  suit: '#0369a1',
  stripe1: '#38bdf8',
  stripe2: '#e2e8f0',
}

const getSuitTheme = (countryCode?: string | null): CountrySuitTheme => {
  const code = String(countryCode || '').trim().toUpperCase()
  return COUNTRY_SUIT_THEMES[code] || DEFAULT_SUIT_THEME
}

const getDisciplineCardTitle = (cardInfo?: DisciplineCardInfo | null): string => {
  if (!cardInfo) return ''
  const eventsText = (cardInfo.events || [])
    .map((ev) => [ev.place, ev.date, ev.status].filter(Boolean).join(' '))
    .filter(Boolean)
    .join(', ')
  const base =
    cardInfo.card === 'red'
      ? t('form.cardRedTitle', { dsq: cardInfo.dsq_count || 0, nps: cardInfo.nps_count || 0 })
      : t('form.cardYellowTitle', { count: cardInfo.dsq_count || 1 })
  return eventsText ? `${base} — ${eventsText}` : base
}

const openModules = ref<Record<string, boolean>>({
  optimal: isDesktop(),
  friends: true,
  transfers: isDesktop(),
  history: true,
  calendar: true,
})

const toggleModule = (key: string) => {
  openModules.value[key] = !openModules.value[key]
}

// Available saved custom squads (regardless of account tier, strictly no forbidden labels)
const customSquads = computed(() =>
  savedPackages.value.filter((p) => !String(p.id).startsWith('esm_') && Array.isArray(p.athletes) && p.athletes.length > 0),
)

const hasEsmMyTeam = computed(() => Boolean(esmStatus.value?.my_team))

const isViewingEsm = computed(() => {
  if (selectedSquadSource.value === 'esm' && hasEsmMyTeam.value) return true
  return false
})

const activeSavedSquad = computed(() => {
  if (isViewingEsm.value) return null
  if (selectedSquadSource.value !== 'esm') {
    const found = customSquads.value.find((p) => p.id === selectedSquadSource.value)
    if (found) return found
  }
  return customSquads.value[0] || null
})

const hasAnySquad = computed(() => hasEsmMyTeam.value || customSquads.value.length > 0)

const activeSquadTitle = computed(() => {
  if (isViewingEsm.value) {
    return esmStatus.value?.my_team?.team_name || t('mySquad.defaultTeamName')
  }
  if (activeSavedSquad.value) {
    return activeSavedSquad.value.name
  }
  return t('mySquad.defaultTeamName')
})

const isLiveSessionActive = computed(() =>
  Boolean(liveStatus.value.enabled && liveSnapshot.value?.state === 'LIVE' && (liveSnapshot.value?.entries || []).length > 0),
)

const liveSessionLabel = computed(() => {
  const s = liveSnapshot.value
  if (!s) return ''
  return [s.event_place, s.status_label || s.round_code].filter(Boolean).join(' · ')
})

const heroActionsCount = computed(() => {
  let count = 1
  if (liveStatus.value.enabled) count += 1
  if (weekendSummary.value?.event_key) count += 1
  return count
})

// ---- Helpers: scoring & lookup ----
const parsePositiveRank = (val: unknown): number | null => {
  if (val === null || val === undefined || val === '') return null
  if (typeof val === 'number') return Number.isFinite(val) && val > 0 ? Math.round(val) : null
  const text = String(val).trim().replace(/\.$/, '')
  if (/^\d+$/.test(text)) {
    const n = Number.parseInt(text, 10)
    return n > 0 ? n : null
  }
  return null
}

const WC_POINTS_TABLE = [
  100, 80, 60, 50, 45, 40, 36, 32, 29, 26,
  24, 22, 20, 18, 16, 15, 14, 13, 12, 11,
  10, 9, 8, 7, 6, 5, 4, 3, 2, 1,
]

const rankToScore = (val: unknown): number => {
  const r = parsePositiveRank(val)
  if (r === null) return 0
  if (r <= 30) return WC_POINTS_TABLE[r - 1] ?? 0
  return Math.max(0, 1 - (r - 30) * 0.03)
}

const computeFormScore = (recentRanks?: (number | string | null)[] | null): number => {
  if (!Array.isArray(recentRanks) || recentRanks.length === 0) return 0
  const last5 = recentRanks.slice(-5)
  let totalWeight = 0
  let weightedSum = 0
  last5.forEach((rank, idx) => {
    const weight = 0.75 + (idx / Math.max(last5.length - 1, 1)) * 0.5 // newer counts slightly more
    weightedSum += rankToScore(rank) * weight
    totalWeight += weight
  })
  return totalWeight > 0 ? Math.round((weightedSum / totalWeight) * 10) / 10 : 0
}

const fmtPrice = (val: number | null | undefined): string => {
  if (val == null || !Number.isFinite(val)) return '–'
  const rounded = Math.round(val * 100) / 100
  return Math.abs(rounded * 10 - Math.round(rounded * 10)) < 1e-6 ? rounded.toFixed(1) : rounded.toFixed(2)
}

const fmtDelta = (delta: number): string => {
  const abs = Math.abs(delta)
  const str = Math.abs(abs * 10 - Math.round(abs * 10)) < 1e-6 ? abs.toFixed(1) : abs.toFixed(2)
  return delta > 0 ? `↑ +${str}` : `↓ -${str}`
}

const fmtPts = (val: number | null | undefined): string => {
  if (val == null || !Number.isFinite(val)) return '0'
  const r = Math.round(val * 10) / 10
  return Number.isInteger(r) ? String(r) : r.toFixed(1)
}

const toTitleWord = (word: string): string =>
  word
    .split('-')
    .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : ''))
    .join('-')

const formatShortSurname = (fullName: string): string => {
  const tokens = String(fullName || '').trim().split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return ''
  if (tokens.length === 1) return toTitleWord(tokens[0] || '')
  const upperTokens = tokens.filter((tok) => tok.length >= 2 && tok === tok.toUpperCase() && /[A-ZĄĆĘŁŃÓŚŹŻ]/.test(tok))
  const hasLowerToken = tokens.some((tok) => tok !== tok.toUpperCase())
  if (upperTokens.length > 0 && hasLowerToken) {
    return upperTokens.map(toTitleWord).join(' ')
  }
  return toTitleWord(tokens[tokens.length - 1] || '')
}

const getPlayerInitials = (fullName: string): string => {
  const tokens = String(fullName || '').trim().split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return '?'
  if (tokens.length === 1) return (tokens[0] || '').slice(0, 2).toUpperCase()
  return `${tokens[0]?.[0] || ''}${tokens[tokens.length - 1]?.[0] || ''}`.toUpperCase()
}

const formatSyncedTime = (iso?: string | null): string => {
  if (!iso) return ''
  try {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return ''
    return new Intl.DateTimeFormat(undefined, {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d)
  } catch {
    return ''
  }
}

const lookupCatalogAthlete = (
  fisCode?: number | string | null,
  names?: Array<string | null | undefined>,
): AthleteCatalogItem | null => {
  if (fisCode != null && String(fisCode).trim() !== '') {
    const byCode = catalogByFis.value[String(fisCode).trim()]
    if (byCode) return byCode
  }
  for (const nm of names || []) {
    if (!nm) continue
    const byNm = catalogByName.value[normalizeAthName(nm)]
    if (byNm) return byNm
  }
  return null
}

const findWeekendRow = (
  rows: WeekendAthleteRow[],
  fisCode?: number | string | null,
  names?: Array<string | null | undefined>,
): WeekendAthleteRow | null => {
  if (fisCode != null && String(fisCode).trim() !== '') {
    const codeStr = String(fisCode).trim()
    const match = rows.find((r) => r.fis_code != null && String(r.fis_code).trim() === codeStr)
    if (match) return match
  }
  const candSet = new Set((names || []).filter(Boolean).map((n) => normalizeAthName(n)))
  if (candSet.size > 0) {
    const match = rows.find((r) => candSet.has(normalizeAthName(r.name)))
    if (match) return match
  }
  return null
}

const findLiveRow = (
  fisCode?: number | string | null,
  names?: Array<string | null | undefined>,
): LiveEntry | null => {
  const entries = liveSnapshot.value?.entries || []
  if (!entries.length) return null
  if (fisCode != null && String(fisCode).trim() !== '') {
    const codeStr = String(fisCode).trim()
    const match = entries.find((r) => r.fis_code != null && String(r.fis_code).trim() === codeStr)
    if (match) return match
  }
  const candSet = new Set((names || []).filter(Boolean).map((n) => normalizeAthName(n)))
  if (candSet.size > 0) {
    const match = entries.find((r) => candSet.has(normalizeAthName(r.name)))
    if (match) return match
  }
  return null
}

const extractLatestStatus = (row: WeekendAthleteRow | null, liveRow: LiveEntry | null): 'dsq' | 'dns' | 'dnq' | null => {
  const candidates: string[] = []
  if (liveRow?.status) candidates.push(String(liveRow.status))
  if (row?.cells) {
    const wcCols = Object.entries(row.cells)
      .filter(([, c]) => c?.type === 'wc_pts' || c?.type === 'total')
      .map(([, c]) => c?.status)
      .filter(Boolean) as string[]
    if (wcCols.length > 0) {
      candidates.push(wcCols[wcCols.length - 1]!)
    }
  }
  for (const raw of candidates) {
    const up = raw.trim().toUpperCase()
    if (up === 'DSQ' || up === 'DQ' || up === 'DNF' || up === 'NPS') return 'dsq'
    if (up === 'DNS') return 'dns'
    if (up === 'DNQ' || up === 'NQ') return 'dnq'
  }
  return null
}

// Value median ratio across catalog so Value badge is data-driven
const valueScoreThreshold = computed(() => {
  const ratios: number[] = []
  for (const a of catalogList.value) {
    if (!a.price || a.price <= 0 || a.isInjured || a.isDisabled) continue
    const fs = computeFormScore(a.recent_ranks)
    if (fs >= 12) {
      ratios.push(fs / a.price)
    }
  }
  if (ratios.length < 5) return 9999
  ratios.sort((a, b) => b - a)
  return ratios[Math.min(Math.floor(ratios.length * 0.25), ratios.length - 1)] ?? 9999
})

const upcomingHillType = computed(() => {
  const raw = (nextComp.value.hill_type || upcomingCalendar.value[0]?.sessions?.find((s) => s.hillType)?.hillType || '').toUpperCase().trim()
  if (raw.includes('FLY')) return 'FLYING'
  if (raw.includes('NORM')) return 'NORMAL'
  if (raw.includes('LARGE')) return 'LARGE'
  return ''
})

const upcomingHillLabel = computed(() => {
  const size = nextComp.value.hill_size || upcomingCalendar.value[0]?.sessions?.find((s) => s.hillSize)?.hillSize
  const typeText = upcomingHillType.value ? formatHillType(upcomingHillType.value) : ''
  const sizeText = size ? `HS${String(size).replace(/[^0-9]/g, '')}` : ''
  return [typeText, sizeText].filter(Boolean).join(' ')
})

const buildResolvedPlayer = (
  slotIndex: number,
  isStarter: boolean,
  raw: {
    fis_code?: number | string | null
    name: string
    altName?: string | null
    country?: string | null
    price?: number | null
    isCaptain?: boolean
  },
): ResolvedSquadPlayer => {
  const names = [raw.name, raw.altName].filter(Boolean) as string[]
  const cat = lookupCatalogAthlete(raw.fis_code, names)
  const fisCode = cat?.fis_code ?? raw.fis_code ?? null
  const wkRow = findWeekendRow(weekendRows.value, fisCode, [cat?.full_name, ...names])
  const liveRow = isLiveSessionActive.value ? findLiveRow(fisCode, [cat?.full_name, ...names]) : null

  const recentRanks = cat?.recent_ranks || []
  const recentForm = cat?.recent_form || []
  const wcRanks = resolveWcRanks(cat?.recent_ranks_wc, recentRanks)
  const formScore = computeFormScore(wcRanks)
  const price = cat?.price != null ? Number(cat.price) : raw.price != null ? Number(raw.price) : null
  const priceDelta = cat?.price_delta != null ? Number(cat.price_delta) : null
  const previousPrice = cat?.previous_price != null ? Number(cat.previous_price) : null
  const isInjured = Boolean(cat?.isInjured)
  const isDisabled = Boolean(cat?.isDisabled)

  const weekendPts = Math.round((Number(wkRow?.weekend_wc_points) || 0) * 10) / 10
  const livePts =
    liveRow != null
      ? Math.round((Number(liveRow.competition_points ?? liveRow.total_points) || 0) * 10) / 10
      : null
  const displayPts = isLiveSessionActive.value && livePts != null ? livePts : weekendPts

  let readinessStatus: ResolvedSquadPlayer['readinessStatus'] = 'active'
  if (isInjured || isDisabled) {
    readinessStatus = 'injured'
  } else {
    const sessStat = extractLatestStatus(wkRow, liveRow)
    if (sessStat) readinessStatus = sessStat
  }

  let disciplineCard: DisciplineCardInfo | null = cat?.discipline_card
    ? {
      card: cat.discipline_card.card,
      dsq_count: Number(cat.discipline_card.dsq_count) || 0,
      nps_count: Number(cat.discipline_card.nps_count) || 0,
      events: [...(cat.discipline_card.events || [])],
    }
    : null

  // Uwzględnij też świeże DSQ/NPS z bieżącego weekendu lub LIVE, jeśli jeszcze nie trafiły do agregacji
  if (readinessStatus === 'dsq' || liveRow?.status?.toUpperCase() === 'NPS') {
    const liveOrWkStatus = String(liveRow?.status || '').toUpperCase() === 'NPS' ? 'NPS' : 'DSQ'
    const currentPlace = (isLiveSessionActive.value ? liveSnapshot.value?.event_place : weekendSummary.value?.place) || ''
    const alreadyLogged = (disciplineCard?.events || []).some(
      (ev) =>
        ev.status === liveOrWkStatus &&
        currentPlace &&
        normalizeAthName(ev.place) === normalizeAthName(currentPlace),
    )
    if (!alreadyLogged) {
      const nextEvents = [
        ...(disciplineCard?.events || []),
        {
          place: currentPlace || undefined,
          status: liveOrWkStatus,
        },
      ]
      const nextDsq = (disciplineCard?.dsq_count || 0) + (liveOrWkStatus === 'DSQ' ? 1 : 0)
      const nextNps = (disciplineCard?.nps_count || 0) + (liveOrWkStatus === 'NPS' ? 1 : 0)
      disciplineCard = {
        card: nextDsq >= 2 || nextNps >= 1 ? 'red' : 'yellow',
        dsq_count: nextDsq,
        nps_count: nextNps,
        events: nextEvents,
      }
    }
  }

  const isSuspendedRedCard = disciplineCard?.card === 'red'

  // Max 1 badge per card (shown in List & Modal, hidden on Ski Hill Arena & PNG)
  let badge: 'hot' | 'value' | null = null
  if (isHotForm(wcRanks)) {
    badge = 'hot'
  } else if (
    !isInjured &&
    !isDisabled &&
    !isSuspendedRedCard &&
    price != null &&
    price > 0 &&
    formScore >= 12 &&
    formScore / price >= valueScoreThreshold.value
  ) {
    badge = 'value'
  }

  // Hill-type bonus from athlete career stats (hill_type_breakdown)
  let hillFitBonus = 0
  if (fisCode != null && upcomingHillType.value) {
    const stats = athleteHillStats.value[String(fisCode)]
    const hStat = stats?.[upcomingHillType.value]
    if (hStat && hStat.starts >= 3) {
      if (hStat.avgPoints != null && hStat.avgPoints > 0) {
        const baseRef = upcomingHillType.value === 'FLYING' ? 320 : 210
        hillFitBonus = Math.round(Math.max(-4, Math.min(8, (hStat.avgPoints - baseRef) * 0.08)) * 10) / 10
      } else if (hStat.bestRank != null && hStat.bestRank > 0) {
        hillFitBonus = Math.round(Math.max(-2, Math.min(6, (18 - hStat.bestRank) * 0.3)) * 10) / 10
      }
    }
  }

  const optimalScore = isInjured || isDisabled || isSuspendedRedCard ? -100 : Math.round((formScore + hillFitBonus) * 10) / 10

  return {
    slotIndex,
    isStarter,
    isCaptain: Boolean(raw.isCaptain),
    fis_code: fisCode,
    name: cat?.full_name || raw.name || raw.altName || '',
    country: (cat?.country_code || wkRow?.country || liveRow?.country || raw.country || '').toUpperCase(),
    price,
    priceDelta,
    previousPrice,
    isInjured,
    isDisabled,
    recentRanks,
    recentForm,
    weekendPts,
    livePts,
    displayPts,
    readinessStatus,
    disciplineCard,
    badge,
    formScore,
    hillFitBonus,
    optimalScore,
  }
}

const resolvedStarters = computed<ResolvedSquadPlayer[]>(() => {
  if (isViewingEsm.value && esmStatus.value?.my_team) {
    const team = esmStatus.value.my_team
    const list: EsmPlayer[] =
      Array.isArray(team.starters) && team.starters.length > 0
        ? team.starters.slice(0, 4)
        : (team.all_players || []).slice(0, 4)
    return list.map((p, idx) =>
      buildResolvedPlayer(idx, true, {
        fis_code: p.fis_code,
        name: p.fis_name || p.esm_fullname || '',
        altName: p.esm_fullname,
        country: p.country,
        price: p.price,
        isCaptain: p.is_captain,
      }),
    )
  }
  if (activeSavedSquad.value) {
    return activeSavedSquad.value.athletes.slice(0, 4).map((name, idx) =>
      buildResolvedPlayer(idx, true, { name }),
    )
  }
  return []
})

const resolvedBench = computed<ResolvedSquadPlayer[]>(() => {
  if (isViewingEsm.value && esmStatus.value?.my_team) {
    const team = esmStatus.value.my_team
    const list: EsmPlayer[] =
      Array.isArray(team.bench) && team.bench.length > 0
        ? team.bench.slice(0, 4)
        : (team.all_players || []).slice(4, 8)
    return list.map((p, idx) =>
      buildResolvedPlayer(idx + 4, false, {
        fis_code: p.fis_code,
        name: p.fis_name || p.esm_fullname || '',
        altName: p.esm_fullname,
        country: p.country,
        price: p.price,
        isCaptain: p.is_captain,
      }),
    )
  }
  if (activeSavedSquad.value) {
    return activeSavedSquad.value.athletes.slice(4, 8).map((name, idx) =>
      buildResolvedPlayer(idx + 4, false, { name }),
    )
  }
  return []
})

const allEight = computed(() => [...resolvedStarters.value, ...resolvedBench.value])

// ---- Hero KPIs ----
const totalSquadValue = computed(() => {
  const sum = allEight.value.reduce((acc, p) => acc + (p.price || 0), 0)
  if (sum > 0) return Math.round(sum * 100) / 100
  if (isViewingEsm.value && esmStatus.value?.my_team?.value != null) {
    return Number(esmStatus.value.my_team.value)
  }
  return null
})

const totalSquadDelta = computed(() => {
  let hasAny = false
  let sum = 0
  for (const p of allEight.value) {
    if (p.priceDelta != null && Number.isFinite(p.priceDelta)) {
      sum += p.priceDelta
      hasAny = true
    }
  }
  return hasAny ? Math.round(sum * 100) / 100 : null
})

const startersPointsSum = computed(() => {
  const sum = resolvedStarters.value.reduce((acc, p) => acc + p.displayPts, 0)
  return Math.round(sum * 10) / 10
})

const benchPointsSum = computed(() => {
  const sum = resolvedBench.value.reduce((acc, p) => acc + p.displayPts, 0)
  return Math.round(sum * 10) / 10
})

const esmSeasonTotalPts = computed(() =>
  isViewingEsm.value && esmStatus.value?.my_team?.total_points != null
    ? Number(esmStatus.value.my_team.total_points)
    : null,
)

// Countdown helper
const parseStartMs = (dateStr?: string | null, timeStr?: string | null): number | null => {
  if (!dateStr) return null
  const clean = String(dateStr).slice(0, 10)
  const parts = clean.split('-').map(Number)
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null
  const [y, m, d] = parts
  if (y == null || m == null || d == null) return null
  if (timeStr) {
    const match = String(timeStr).match(/(\d{1,2}):(\d{2})/)
    if (match) {
      return new Date(y, m - 1, d, Number(match[1]), Number(match[2]), 0).getTime()
    }
  }
  return new Date(y, m - 1, d, 16, 0, 0).getTime()
}

const formatCountdownParts = (targetMs: number | null) => {
  if (!targetMs) return null
  const diff = targetMs - nowMs.value
  if (diff <= 0) return null
  const totalSec = Math.floor(diff / 1000)
  const days = Math.floor(totalSec / 86400)
  const hours = Math.floor((totalSec % 86400) / 3600)
  const minutes = Math.floor((totalSec % 3600) / 60)
  const seconds = totalSec % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return { days, hours: pad(hours), minutes: pad(minutes), seconds: pad(seconds) }
}

const nextTargetInfo = computed(() => {
  if (!nextComp.value.found) return null
  const qual = nextComp.value.qualification
  const qualMs = qual?.date ? parseStartMs(qual.date, qual.time) : null
  const compMs = nextComp.value.date ? parseStartMs(nextComp.value.date, nextComp.value.time) : null
  if (qualMs && qualMs > nowMs.value) {
    return {
      kind: 'qual' as const,
      place: nextComp.value.place || '',
      country: nextComp.value.country_code || nextComp.value.country || '',
      date: qual?.date || '',
      time: qual?.time || '',
      countdown: formatCountdownParts(qualMs),
    }
  }
  if (compMs && compMs > nowMs.value) {
    return {
      kind: 'comp' as const,
      place: nextComp.value.place || '',
      country: nextComp.value.country_code || nextComp.value.country || '',
      date: nextComp.value.date || '',
      time: nextComp.value.time || '',
      countdown: formatCountdownParts(compMs),
    }
  }
  return null
})

// ---- Module 1: Optimal 4 Heuristic ----
const optimalRecommendation = computed(() => {
  if (resolvedStarters.value.length === 0) return null
  const pool = [...allEight.value]
  const sorted = [...pool].sort((a, b) => {
    if (b.optimalScore !== a.optimalScore) return b.optimalScore - a.optimalScore
    return b.displayPts - a.displayPts
  })
  const bestFour = sorted.slice(0, 4)
  const currentStarterNames = new Set(resolvedStarters.value.map((p) => normalizeAthName(p.name)))
  const bestFourNames = new Set(bestFour.map((p) => normalizeAthName(p.name)))

  const toIn = bestFour.filter((p) => !currentStarterNames.has(normalizeAthName(p.name)))
  const toOut = resolvedStarters.value
    .filter((p) => !bestFourNames.has(normalizeAthName(p.name)))
    .sort((a, b) => a.optimalScore - b.optimalScore)

  const swaps = toIn.map((inPlayer, idx) => {
    const outPlayer = toOut[idx]
    return outPlayer
      ? {
        inPlayer,
        outPlayer,
        reason:
          outPlayer.isInjured || outPlayer.isDisabled
            ? t('mySquad.optimalSwapReasonInjured')
            : t('mySquad.optimalSwapReasonForm'),
      }
      : null
  }).filter((s): s is NonNullable<typeof s> => Boolean(s))

  const injuredCount = pool.filter((p) => p.isInjured || p.isDisabled).length

  return {
    bestFour,
    swaps,
    isOptimal: swaps.length === 0,
    injuredCount,
  }
})

// ---- Module 2: Friends / ESM League comparison ----
const friendsComparisonRows = computed(() => {
  if (!isViewingEsm.value || !esmStatus.value?.my_team) return []
  const friends = esmStatus.value.friends || []
  if (friends.length === 0) return []

  const calcTeamPts = (team: EsmTeam) => {
    const startersList: EsmPlayer[] =
      Array.isArray(team.starters) && team.starters.length > 0
        ? team.starters.slice(0, 4)
        : (team.all_players || []).slice(0, 4)
    const benchList: EsmPlayer[] =
      Array.isArray(team.bench) && team.bench.length > 0
        ? team.bench.slice(0, 4)
        : (team.all_players || []).slice(4, 8)

    const scorePlayer = (p: EsmPlayer) => {
      if (isLiveSessionActive.value) {
        const lr = findLiveRow(p.fis_code, [p.fis_name, p.esm_fullname])
        if (lr) return Number(lr.competition_points ?? lr.total_points) || 0
      }
      const wr = findWeekendRow(weekendRows.value, p.fis_code, [p.fis_name, p.esm_fullname])
      return Number(wr?.weekend_wc_points) || 0
    }

    const sPts = Math.round(startersList.reduce((acc, p) => acc + scorePlayer(p), 0) * 10) / 10
    const bPts = Math.round(benchList.reduce((acc, p) => acc + scorePlayer(p), 0) * 10) / 10
    return { sPts, bPts, total8: Math.round((sPts + bPts) * 10) / 10 }
  }

  const mePts = calcTeamPts(esmStatus.value.my_team)
  const rows = [
    {
      id: `me_${esmStatus.value.my_team.team_id}`,
      name: esmStatus.value.my_team.team_name || t('mySquad.defaultTeamName'),
      isMe: true,
      startersPts: mePts.sPts,
      benchPts: mePts.bPts,
      total8Pts: mePts.total8,
      value: esmStatus.value.my_team.value ?? totalSquadValue.value,
      seasonPts: esmStatus.value.my_team.total_points ?? null,
    },
    ...friends.map((fr) => {
      const fp = calcTeamPts(fr)
      return {
        id: `fr_${fr.team_id || fr.id}`,
        name: fr.display_name || fr.team_name || '',
        isMe: false,
        startersPts: fp.sPts,
        benchPts: fp.bPts,
        total8Pts: fp.total8,
        value: fr.value ?? null,
        seasonPts: fr.total_points ?? null,
      }
    }),
  ]

  const hasWkPts = rows.some((r) => r.startersPts > 0)
  rows.sort((a, b) => {
    if (hasWkPts && b.startersPts !== a.startersPts) return b.startersPts - a.startersPts
    return (b.seasonPts ?? 0) - (a.seasonPts ?? 0)
  })
  return rows
})

// ---- Module 3: Transfer suggestions (Split: Sprzedaż / Kupno) ----
const getSellCandidateKey = (p: ResolvedSquadPlayer) =>
  `${p.slotIndex}_${p.fis_code ?? normalizeAthName(p.name)}`

const transferSuggestions = computed(() => {
  if (allEight.value.length === 0 || catalogList.value.length === 0) return null
  const squadCodes = new Set(allEight.value.map((p) => (p.fis_code != null ? String(p.fis_code) : '')).filter(Boolean))
  const squadNames = new Set(allEight.value.map((p) => normalizeAthName(p.name)).filter(Boolean))

  const getSellPriority = (p: ResolvedSquadPlayer) => {
    if (p.isInjured || p.isDisabled) return 0
    if (p.disciplineCard?.card === 'red') return 1
    return 2
  }

  const getSellReason = (p: ResolvedSquadPlayer) => {
    if (p.isInjured || p.isDisabled) return t('mySquad.transferReasonInjured')
    if (p.disciplineCard?.card === 'red') return t('mySquad.transferReasonSuspended')
    return t('mySquad.transferReasonForm')
  }

  const rankedSell = [...allEight.value]
    .sort((a, b) => {
      const pa = getSellPriority(a)
      const pb = getSellPriority(b)
      if (pa !== pb) return pa - pb
      if (a.formScore !== b.formScore) return a.formScore - b.formScore
      return a.displayPts - b.displayPts
    })
    .slice(0, 3)
    .map((player) => ({
      key: getSellCandidateKey(player),
      player,
      reason: getSellReason(player),
      isUrgent: player.isInjured || player.isDisabled || player.disciplineCard?.card === 'red',
    }))

  if (rankedSell.length === 0) return null

  const activeSellItem =
    rankedSell.find((item) => item.key === selectedSellKey.value) || rankedSell[0]!
  const target = activeSellItem.player

  const maxPrice = target.price != null && target.price > 0 ? target.price * 1.05 : null

  const pool = catalogList.value
    .filter((a) => {
      if (a.isInjured || a.isDisabled) return false
      if ((a as any).status && String((a as any).status) !== 'Active') return false
      if (a.discipline_card?.card === 'red') return false
      if (a.fis_code != null && squadCodes.has(String(a.fis_code))) return false
      if (squadNames.has(normalizeAthName(a.full_name))) return false
      if (a.price == null || a.price <= 0) return false
      return true
    })
    .map((a) => {
      const wcRanks = resolveWcRanks(a.recent_ranks_wc, a.recent_ranks)
      const wcForm = Array.isArray(a.recent_form_wc) ? a.recent_form_wc : (a.recent_form || [])
      const isWcMode = transferScope.value === 'wc'
      const activeRanks = isWcMode ? wcRanks : (a.recent_ranks || [])
      const activeForm = isWcMode ? wcForm : (a.recent_form || [])
      const onStartList =
        upcomingStartListCodes.value.size > 0 && a.fis_code != null
          ? upcomingStartListCodes.value.has(Number(a.fis_code))
          : true
      return {
        ...a,
        display_ranks: activeRanks,
        display_form: activeForm,
        hasWcStarts: wcRanks.length > 0,
        onStartList,
        formScore: computeFormScore(activeRanks),
        hot: isHotForm(wcRanks),
      }
    })
    .filter((a) => (transferScope.value === 'wc' ? a.hasWcStarts : true))
    .filter((a) => (upcomingStartListCodes.value.size > 0 ? a.onStartList : true))

  let eligible = maxPrice != null ? pool.filter((a) => (a.price ?? 0) <= maxPrice) : pool
  if (eligible.length < 3 && maxPrice != null) {
    eligible = [...pool]
      .sort((a, b) => Math.abs((a.price ?? 0) - (target.price ?? 0)) - Math.abs((b.price ?? 0) - (target.price ?? 0)))
      .slice(0, 12)
  }

  const replacements = [...eligible]
    .sort((a, b) => {
      if (b.formScore !== a.formScore) return b.formScore - a.formScore
      return (a.price ?? 0) - (b.price ?? 0)
    })
    .slice(0, 3)

  return {
    sellCandidates: rankedSell,
    activeSell: activeSellItem,
    target,
    replacements,
  }
})

const formatPriceDiff = (candidatePrice?: number | null, targetPrice?: number | null): string => {
  if (candidatePrice == null || targetPrice == null) return ''
  const diff = Math.round((candidatePrice - targetPrice) * 100) / 100
  if (Math.abs(diff) < 0.05) return t('mySquad.transferPriceDiffSame')
  if (diff < 0) return t('mySquad.transferPriceDiffCheaper', { diff: fmtPrice(Math.abs(diff)) })
  return t('mySquad.transferPriceDiffMore', { diff: fmtPrice(diff) })
}

const cleanCalendarDateLabel = (raw?: string | null): string => {
  if (!raw) return ''
  return String(raw)
    .replace(/\s+/g, ' ')
    .replace(/\blive\b/gi, '')
    .trim()
}

// ---- Module 5: Next 3 weekends calendar ----
const calendarCards = computed(() => {
  return upcomingCalendar.value.slice(0, 3).map((ev) => {
    const firstSession = (ev.sessions || []).find((s) => s.date) || null
    const hillSession = (ev.sessions || []).find((s) => s.hillSize || s.hillType) || null
    const targetMs = firstSession?.date ? parseStartMs(firstSession.date, firstSession.time) : parseStartMs(ev.end_date, '16:00')
    const isNextCompPlace =
      nextComp.value.found &&
      nextComp.value.place &&
      normalizeAthName(nextComp.value.place) === normalizeAthName(ev.place)

    const rawHillType = hillSession?.hillType || (isNextCompPlace ? nextComp.value.hill_type : null) || ''
    const rawHillSize = hillSession?.hillSize || (isNextCompPlace ? nextComp.value.hill_size : null) || null
    const hsDigits = rawHillSize ? String(rawHillSize).replace(/[^0-9]/g, '') : ''
    const hillLabel = [rawHillType ? formatHillType(rawHillType) : '', hsDigits ? `HS${hsDigits}` : ''].filter(Boolean).join(' ')

    const cd = formatCountdownParts(targetMs)
    const countdownText =
      ev.status === 'IN_PROGRESS'
        ? t('mySquad.calendarInProgress')
        : cd
          ? cd.days > 0
            ? `${cd.days}${t('mySquad.countdownDays')} ${cd.hours}${t('mySquad.countdownHours')}`
            : `${cd.hours}:${cd.minutes}:${cd.seconds}`
          : ''

    const tournamentLabel =
      ev.tournament_tag === 'TCS'
        ? t('mySquad.tournamentTcs')
        : ev.tournament_tag === 'RAW_AIR'
          ? t('mySquad.tournamentRawAir')
          : ev.tournament_tag === 'PLANICA_7'
            ? t('mySquad.tournamentPlanica')
            : ''

    const sanitizedDateLabel = cleanCalendarDateLabel(ev.date_label) || formatShortDate(ev.end_date)

    return {
      key: `${ev.event_id || ev.place}_${ev.end_date || ''}`,
      place: ev.place,
      country: ev.country || '',
      dateLabel: sanitizedDateLabel,
      hillLabel,
      tournamentLabel,
      inProgress: ev.status === 'IN_PROGRESS',
      countdownText,
      deadlineText: firstSession?.date
        ? `${formatShortDate(firstSession.date)}${firstSession.time ? ` · ${firstSession.time}` : ''}`
        : sanitizedDateLabel,
    }
  })
})

const getStatusLabel = (status: ResolvedSquadPlayer['readinessStatus']) => {
  switch (status) {
    case 'injured':
      return t('mySquad.statusInjured')
    case 'dsq':
      return t('mySquad.statusDsq')
    case 'dns':
      return t('mySquad.statusDns')
    case 'dnq':
      return t('mySquad.statusDnq')
    default:
      return t('mySquad.statusActive')
  }
}

// ---- Data Loading ----
const buildWeekendKey = (s: SessionListItem): string => {
  if (s.event_id != null && String(s.event_id).trim() !== '') {
    return String(s.event_id).trim()
  }
  const cleanPlace = String(s.event_place || '').trim().replace(/\s+/g, '_')
  const cleanDate = String(s.date || '').slice(0, 10)
  return `${cleanPlace}__${cleanDate}`
}

const groupSessionsIntoWeekends = (sessions: SessionListItem[]): WeekendGroupMeta[] => {
  const map = new Map<string, WeekendGroupMeta>()
  for (const s of sessions) {
    if (s.is_cancelled) continue
    const dStr = String(s.date || '').slice(0, 10)
    const key = buildWeekendKey(s)
    const existing = map.get(key)
    const isComp = String(s.session_type || '').toUpperCase() === 'COMPETITION'
    if (!existing) {
      map.set(key, {
        key,
        place: s.event_place || '',
        country: (s.event_country || '').toUpperCase(),
        minDate: dStr,
        maxDate: dStr,
        hasCompResults: Boolean(isComp && s.has_results),
        hasAnyResults: Boolean(s.has_results),
        hillSize: s.hillSize,
        hillType: s.hillType,
      })
    } else {
      if (dStr && (!existing.minDate || dStr < existing.minDate)) existing.minDate = dStr
      if (dStr && (!existing.maxDate || dStr > existing.maxDate)) existing.maxDate = dStr
      if (isComp && s.has_results) existing.hasCompResults = true
      if (s.has_results) existing.hasAnyResults = true
      if (!existing.hillSize && s.hillSize) existing.hillSize = s.hillSize
      if (!existing.hillType && s.hillType) existing.hillType = s.hillType
    }
  }
  return Array.from(map.values()).sort((a, b) => (b.maxDate || '').localeCompare(a.maxDate || ''))
}

const indexCatalog = (items: AthleteCatalogItem[]) => {
  const byFis: Record<string, AthleteCatalogItem> = {}
  const byName: Record<string, AthleteCatalogItem> = {}
  for (const item of items) {
    if (item.fis_code != null) byFis[String(item.fis_code).trim()] = item
    if (item.full_name) byName[normalizeAthName(item.full_name)] = item
  }
  catalogList.value = items
  catalogByFis.value = byFis
  catalogByName.value = byName
}

const fetchCatalogAndPrices = async (forceBypass = false) => {
  const collected: AthleteCatalogItem[] = []
  try {
    const page1 = await api.post<AthleteCatalogItem[]>(
      '/athletes/list',
      { status: 'ACTIVE', sort_by: 'price', sort_order: -1, limit: 100, skip: 0 },
    )
    if (Array.isArray(page1)) {
      collected.push(...page1)
      if (page1.length === 100 && (page1[99]?.price ?? 0) > 0) {
        const page2 = await api.post<AthleteCatalogItem[]>(
          '/athletes/list',
          { status: 'ACTIVE', sort_by: 'price', sort_order: -1, limit: 100, skip: 100 },
        )
        if (Array.isArray(page2)) collected.push(...page2)
      }
    }
  } catch {
    // ignore catalog fetch errors gracefully
  }

  if (auth.isPro.value) {
    try {
      const withPrices = await api.get<Array<{
        name: string
        fis_code: number
        price: number
        price_updated_at?: string | null
        recent_ranks?: (number | string | null)[]
        recent_form?: RecentFormEntry[]
        recent_ranks_wc?: (number | string | null)[]
        recent_form_wc?: RecentFormEntry[]
      }>>('/stats/athletes/with-prices', forceBypass ? undefined : { cacheTtlMs: 60000 })
      if (Array.isArray(withPrices)) {
        const existingCodes = new Set(collected.map((a) => String(a.fis_code ?? '')))
        for (const wp of withPrices) {
          const code = String(wp.fis_code ?? '')
          if (!existingCodes.has(code)) {
            collected.push({
              fis_code: wp.fis_code,
              full_name: wp.name,
              price: wp.price,
              price_updated_at: wp.price_updated_at,
              recent_ranks: wp.recent_ranks,
              recent_form: wp.recent_form,
              recent_ranks_wc: wp.recent_ranks_wc,
              recent_form_wc: wp.recent_form_wc,
              discipline_card: (wp as any).discipline_card ?? null,
            })
            existingCodes.add(code)
          }
        }
      }
    } catch {
      // silent fallback
    }
  }

  if (collected.length > 0 || catalogList.value.length === 0) {
    indexCatalog(collected)
  }
}

const fetchMissingSquadAthletes = async () => {
  const namesToLookup: string[] = []
  if (isViewingEsm.value && esmStatus.value?.my_team) {
    const team = esmStatus.value.my_team
    for (const p of [...(team.starters || []), ...(team.bench || []), ...(team.all_players || [])]) {
      const cat = lookupCatalogAthlete(p.fis_code, [p.fis_name, p.esm_fullname])
      if (!cat && (p.fis_name || p.esm_fullname)) {
        namesToLookup.push(p.fis_name || p.esm_fullname || '')
      }
    }
  } else if (activeSavedSquad.value) {
    for (const nm of activeSavedSquad.value.athletes) {
      if (!lookupCatalogAthlete(null, [nm])) namesToLookup.push(nm)
    }
  }
  const uniqueNames = Array.from(new Set(namesToLookup.filter(Boolean))).slice(0, 8)
  if (uniqueNames.length === 0) return

  const extras: AthleteCatalogItem[] = []
  await Promise.allSettled(
    uniqueNames.map(async (nm) => {
      const found = await api.post<AthleteCatalogItem[]>('/athletes/list', {
        search_name: nm.split(' ').slice(0, 2).join(' '),
        status: '',
        limit: 5,
        skip: 0,
      })
      if (Array.isArray(found) && found.length > 0) {
        const exact = found.find((a) => normalizeAthName(a.full_name) === normalizeAthName(nm)) || found[0]
        if (exact) extras.push(exact)
      }
    }),
  )
  if (extras.length > 0) {
    indexCatalog([...catalogList.value, ...extras])
  }
}

const fetchHillStatsForSquad = async (forceBypass = false) => {
  if (!upcomingHillType.value) return
  const codes = Array.from(
    new Set(
      allEight.value
        .map((p) => p.fis_code)
        .filter((c): c is number | string => c != null && String(c).trim() !== '')
        .map((c) => String(c)),
    ),
  )
  const missing = forceBypass ? codes : codes.filter((c) => !athleteHillStats.value[c])
  if (missing.length === 0) return

  const results = await Promise.allSettled(
    missing.map(async (code) => {
      const res = await api.get<any>(
        `/athletes/${encodeURIComponent(code)}/stats`,
        forceBypass ? undefined : { cacheTtlMs: 300000 },
      )
      const byHill: Record<string, { starts: number; avgPoints: number | null; bestRank: number | null }> = {}
      const hillData = res?.hill_type_breakdown || {}
      for (const hKey of ['FLYING', 'LARGE', 'NORMAL']) {
        const h = hillData[hKey]
        if (h) {
          byHill[hKey] = {
            starts: Number(h.starts) || 0,
            avgPoints: h.avg_points != null ? Number(h.avg_points) : null,
            bestRank: h.best_rank != null ? Number(h.best_rank) : null,
          }
        }
      }
      return { code, byHill }
    }),
  )
  const next = { ...athleteHillStats.value }
  for (const r of results) {
    if (r.status === 'fulfilled') {
      next[r.value.code] = r.value.byHill
    }
  }
  athleteHillStats.value = next
}

const fetchSquadHistory = async (forceBypass = false) => {
  const starters = resolvedStarters.value
  const bench = resolvedBench.value
  if (starters.length === 0 && bench.length === 0) {
    historyPoints.value = []
    return
  }
  const completed = seasonWeekends.value.filter((w) => w.hasCompResults).slice(0, 10).reverse()
  if (completed.length === 0) {
    historyPoints.value = []
    return
  }

  isLoadingHistory.value = true
  try {
    const collected: SquadHistoryPoint[] = []
    for (let i = 0; i < completed.length; i += 4) {
      const batch = completed.slice(i, i + 4)
      const responses = await Promise.allSettled(
        batch.map((wk) =>
          api.get<WeekendSummaryPayload>(
            `/stats/weekend/${encodeURIComponent(wk.key)}/summary?category=WC`,
            forceBypass ? undefined : { cacheTtlMs: 300000 },
          ),
        ),
      )
      responses.forEach((resp, idx) => {
        const wk = batch[idx]
        if (!wk || resp.status !== 'fulfilled' || !resp.value?.athletes) return
        const rows = resp.value.athletes
        const sPts = starters.reduce((acc, p) => {
          const row = findWeekendRow(rows, p.fis_code, [p.name])
          return acc + (Number(row?.weekend_wc_points) || 0)
        }, 0)
        const bPts = bench.reduce((acc, p) => {
          const row = findWeekendRow(rows, p.fis_code, [p.name])
          return acc + (Number(row?.weekend_wc_points) || 0)
        }, 0)
        const roundedS = Math.round(sPts * 10) / 10
        const roundedB = Math.round(bPts * 10) / 10
        collected.push({
          key: wk.key,
          place: resp.value.place || wk.place,
          label: resp.value.date_range?.label || wk.maxDate,
          date: wk.maxDate || wk.minDate,
          startersPts: roundedS,
          benchPts: roundedB,
          allPts: Math.round((roundedS + roundedB) * 10) / 10,
        })
      })
    }
    historyPoints.value = collected
  } finally {
    isLoadingHistory.value = false
  }
}

const setSquadSourceSilently = (val: string) => {
  if (selectedSquadSource.value === val) return
  lastSilentSource = val
  selectedSquadSource.value = val
}

const applySnapshotToState = (snap: SquadCacheSnapshot) => {
  if (snap.esmStatus) {
    esmStatus.value = snap.esmStatus
  }
  indexCatalog(snap.catalogList as AthleteCatalogItem[])
  weekendSummary.value = (snap.weekendSummary as WeekendSummaryPayload | null) ?? null
  nextComp.value = (snap.nextComp as NextCompetition) || { found: false }
  upcomingCalendar.value = snap.upcomingCalendar as CalendarEvent[]
  seasonWeekends.value = snap.seasonWeekends as WeekendGroupMeta[]
  historyPoints.value = snap.historyPoints
  athleteHillStats.value = snap.athleteHillStats
  currentDataVersion = snap.dataVersion ?? null
  if (snap.squadSource) {
    setSquadSourceSilently(snap.squadSource)
  }
}

const persistCurrentSnapshot = (userId: string | null | undefined, dataVersion: string | null) => {
  if (!userId || !isMountedView) return
  writeSquadCache(userId, selectedSquadSource.value, {
    dataVersion,
    esmStatus: esmStatus.value,
    catalogList: catalogList.value,
    weekendSummary: weekendSummary.value,
    nextComp: nextComp.value,
    upcomingCalendar: upcomingCalendar.value,
    seasonWeekends: seasonWeekends.value,
    historyPoints: historyPoints.value,
    athleteHillStats: athleteHillStats.value,
  })
}

const refreshLiveStateOnly = async (
  forceBypass: boolean,
  runId: number,
): Promise<string | null> => {
  try {
    const statusRes = await api.get<any>(
      '/stats/live-status',
      forceBypass ? undefined : { cacheTtlMs: 15000 },
    )
    if (!isMountedView || runId !== activeLoadId || !statusRes) return null

    liveStatus.value = {
      enabled: Boolean(statusRes.enabled),
      state: statusRes.state || 'IDLE',
      pulse_level: statusRes.pulse_level || 'none',
    }
    const remoteVersion =
      typeof statusRes.data_version === 'string' && statusRes.data_version.trim()
        ? statusRes.data_version.trim()
        : null

    if (
      liveStatus.value.enabled &&
      (liveStatus.value.state === 'LIVE' || liveStatus.value.state === 'STARTING_SOON')
    ) {
      try {
        const snap = await api.get<LiveSnapshot>('/stats/live-results')
        if (isMountedView && runId === activeLoadId) {
          liveSnapshot.value = snap
        }
      } catch {
        if (isMountedView && runId === activeLoadId) {
          liveSnapshot.value = null
        }
      }
    } else {
      liveSnapshot.value = null
    }
    return remoteVersion
  } catch {
    return null
  }
}

const loadAllData = async (options?: {
  forceBypass?: boolean
  keepVisible?: boolean
  skipEsmFetch?: boolean
}) => {
  const forceBypass = Boolean(options?.forceBypass)
  const keepVisible = Boolean(options?.keepVisible)
  const skipEsmFetch = Boolean(options?.skipEsmFetch)
  const runId = ++activeLoadId
  const userId = auth.user.value?.id || ''

  loadError.value = ''
  loadPackagesFromStorage()

  // 1. Natychmiastowy odczyt z cache (bez pełnego SkiLoader)
  const cached = !forceBypass && userId ? readSquadCache(userId) : null
  if (cached) {
    applySnapshotToState(cached)
    isLoading.value = false
  } else if (keepVisible) {
    isLoading.value = false
    isBackgroundRefreshing.value = true
  } else {
    isLoading.value = true
  }

  // 2. Lekki check /stats/live-status (~20-50ms, cache 15s) + data_version
  const remoteDataVersion = await refreshLiveStateOnly(forceBypass, runId)
  if (!isMountedView || runId !== activeLoadId) return

  // 3. Jeśli dataVersion zgadza się i cache ma < 5 min -> ZERO ciężkich refetchów!
  if (!forceBypass && cached && isSquadCacheFresh(cached, remoteDataVersion)) {
    currentDataVersion = remoteDataVersion
    isBackgroundRefreshing.value = false
    return
  }

  // 4. Stale / brak cache / forceBypass -> dociągnij świeże dane (w tle jeśli coś już widać)
  const isBg = Boolean(cached) || keepVisible
  if (isBg) {
    isBackgroundRefreshing.value = true
  }

  let hasLoadFailure = false
  try {
    const [, , dashRes, sessionsRes, calRes] = await Promise.allSettled([
      skipEsmFetch ? Promise.resolve() : fetchEsmStatus(),
      fetchCatalogAndPrices(forceBypass),
      api.get<any>('/stats/dashboard', forceBypass ? undefined : { cacheTtlMs: 60000 }),
      api.post<SessionListItem[]>('/stats/sessions', {
        category: 'WC',
        season: currentSeason,
        limit: 80,
        skip: 0,
      }),
      api.get<{ events?: CalendarEvent[] }>(
        `/stats/calendar?season=${encodeURIComponent(currentSeason)}&category=WC`,
        forceBypass ? undefined : { cacheTtlMs: 300000 },
      ),
    ])

    if (!isMountedView || runId !== activeLoadId) return

    if (hasEsmMyTeam.value) {
      if (!cached || selectedSquadSource.value === 'esm' || !customSquads.value.some((s) => s.id === selectedSquadSource.value)) {
        setSquadSourceSilently('esm')
      }
    } else if (customSquads.value.length > 0 && !customSquads.value.some((s) => s.id === selectedSquadSource.value)) {
      setSquadSourceSilently(customSquads.value[0]!.id)
    }

    if (dashRes.status === 'fulfilled' && dashRes.value?.next_competition) {
      nextComp.value = dashRes.value.next_competition
      fetchUpcomingStartList()
    }

    if (sessionsRes.status === 'fulfilled' && Array.isArray(sessionsRes.value)) {
      const grouped = groupSessionsIntoWeekends(sessionsRes.value)
      seasonWeekends.value = grouped
      const latestWithResults = grouped.find((w) => w.hasCompResults) || grouped.find((w) => w.hasAnyResults)
      if (latestWithResults) {
        try {
          const freshSummary = await api.get<WeekendSummaryPayload>(
            `/stats/weekend/${encodeURIComponent(latestWithResults.key)}/summary?category=WC`,
            forceBypass ? undefined : { cacheTtlMs: 60000 },
          )
          if (isMountedView && runId === activeLoadId) {
            weekendSummary.value = freshSummary
          }
        } catch {
          if (!isBg && isMountedView && runId === activeLoadId) {
            weekendSummary.value = null
          }
        }
      }
    }

    if (calRes.status === 'fulfilled' && Array.isArray(calRes.value?.events)) {
      const todayIso = new Date().toISOString().slice(0, 10)
      upcomingCalendar.value = calRes.value.events.filter((ev) => {
        if (ev.status === 'CANCELLED' || ev.status === 'COMPLETED') return false
        if (ev.end_date && ev.end_date < todayIso) return false
        return true
      })
    }

    await fetchMissingSquadAthletes()
    if (!isMountedView || runId !== activeLoadId) return
    currentDataVersion = remoteDataVersion
  } catch {
    hasLoadFailure = true
    if (!isBg) {
      loadError.value = t('mySquad.errorLoad')
    }
  } finally {
    if (isMountedView && runId === activeLoadId && !isBg) {
      isLoading.value = false
    }
  }

  try {
    if (hasAnySquad.value && isMountedView && runId === activeLoadId) {
      await Promise.allSettled([
        fetchSquadHistory(forceBypass),
        fetchHillStatsForSquad(forceBypass),
      ])
    }
    if (!hasLoadFailure && isMountedView && runId === activeLoadId && userId) {
      persistCurrentSnapshot(userId, remoteDataVersion)
    }
  } finally {
    if (isMountedView && runId === activeLoadId) {
      isLoading.value = false
      isBackgroundRefreshing.value = false
    }
  }
}

const handleSyncEsm = async () => {
  clearSquadCache()
  clearApiCache('/stats/')
  clearApiCache('/esm/')
  clearApiCache('/athletes/')
  await syncEsmInline()
  if (hasEsmMyTeam.value) {
    setSquadSourceSilently('esm')
  }
  await loadAllData({ forceBypass: true, keepVisible: true, skipEsmFetch: true })
}

watch(selectedSquadSource, async (newVal) => {
  if (newVal === lastSilentSource) {
    lastSilentSource = null
    return
  }
  selectedSellKey.value = ''
  clearSquadCache()
  if (!isLoading.value) {
    isBackgroundRefreshing.value = true
    try {
      await fetchMissingSquadAthletes()
      await Promise.allSettled([
        fetchSquadHistory(false),
        fetchHillStatsForSquad(false),
      ])
      persistCurrentSnapshot(auth.user.value?.id, currentDataVersion)
    } finally {
      isBackgroundRefreshing.value = false
    }
  }
})

const setPngFeedback = (msg: string) => {
  pngExportMsg.value = msg
  if (pngMsgTimer) clearTimeout(pngMsgTimer)
  pngMsgTimer = setTimeout(() => {
    pngExportMsg.value = ''
  }, 4000)
}

const exportArenaPng = async () => {
  if (isExportingPng.value || allEight.value.length === 0) return
  isExportingPng.value = true
  try {
    const W = 960
    const H = 760
    const canvas = document.createElement('canvas')
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas unavailable')

    const rRect = (x: number, y: number, w: number, h: number, r: number) => {
      const rr = Math.min(r, w / 2, h / 2)
      ctx.beginPath()
      ctx.moveTo(x + rr, y)
      ctx.arcTo(x + w, y, x + w, y + h, rr)
      ctx.arcTo(x + w, y + h, x, y + h, rr)
      ctx.arcTo(x, y + h, x, y, rr)
      ctx.arcTo(x, y, x + w, y, rr)
      ctx.closePath()
    }

    // 1. Night ski hill background
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H)
    bgGrad.addColorStop(0, '#071124')
    bgGrad.addColorStop(0.55, '#0d1d3a')
    bgGrad.addColorStop(1, '#11274a')
    ctx.fillStyle = bgGrad
    ctx.fillRect(0, 0, W, H)

    // Floodlights
    const gL = ctx.createRadialGradient(W * 0.14, 24, 10, W * 0.14, 24, 360)
    gL.addColorStop(0, 'rgba(56, 189, 248, 0.28)')
    gL.addColorStop(1, 'rgba(7, 17, 36, 0)')
    ctx.fillStyle = gL
    ctx.fillRect(0, 0, W, H)

    const gR = ctx.createRadialGradient(W * 0.86, 24, 10, W * 0.86, 24, 360)
    gR.addColorStop(0, 'rgba(14, 165, 233, 0.24)')
    gR.addColorStop(1, 'rgba(7, 17, 36, 0)')
    ctx.fillStyle = gR
    ctx.fillRect(0, 0, W, H)

    // Perspective inrun & HS arcs
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(W * 0.38, 108)
    ctx.lineTo(W * 0.62, 108)
    ctx.lineTo(W * 0.82, 468)
    ctx.lineTo(W * 0.18, 468)
    ctx.closePath()
    const inrunG = ctx.createLinearGradient(0, 108, 0, 468)
    inrunG.addColorStop(0, 'rgba(125, 211, 252, 0.16)')
    inrunG.addColorStop(1, 'rgba(56, 189, 248, 0.02)')
    ctx.fillStyle = inrunG
    ctx.fill()

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)'
    ctx.lineWidth = 1.5
    ctx.setLineDash([8, 6])
    ctx.beginPath()
    ctx.moveTo(36, 446)
    ctx.quadraticCurveTo(W / 2, 492, W - 36, 446)
    ctx.stroke()
    ctx.restore()

    // 2. Top Header Banner
    ctx.fillStyle = '#f8fafc'
    ctx.font = '800 32px Inter, Segoe UI, Arial, sans-serif'
    ctx.textBaseline = 'top'
    ctx.fillText(activeSquadTitle.value.slice(0, 32), 34, 28)

    const subText = weekendSummary.value?.place
      ? `${weekendSummary.value.place} · ${t('mySquad.rosterTitle')}`
      : t('mySquad.rosterTitle')
    ctx.fillStyle = '#94a3b8'
    ctx.font = '600 17px Inter, Segoe UI, Arial, sans-serif'
    ctx.fillText(subText, 34, 68)

    // Summary KPI pills on top-right
    const sPillText = `${t('mySquad.startersTitle')}: ${fmtPts(startersPointsSum.value)} ${t('common.ptsWc')}`
    const bPillText = `${t('mySquad.benchTitle')}: ${fmtPts(benchPointsSum.value)} ${t('common.ptsWc')}`
    ctx.font = '700 16px Inter, Segoe UI, Arial, sans-serif'
    const sW = ctx.measureText(sPillText).width + 28
    const bW = ctx.measureText(bPillText).width + 28
    rRect(W - 34 - sW, 24, sW, 34, 17)
    ctx.fillStyle = 'rgba(14, 165, 233, 0.24)'
    ctx.fill()
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)'
    ctx.lineWidth = 1.2
    ctx.stroke()
    ctx.fillStyle = '#7dd3fc'
    ctx.fillText(sPillText, W - 34 - sW + 14, 32)

    rRect(W - 34 - bW, 64, bW, 30, 15)
    ctx.fillStyle = 'rgba(148, 163, 184, 0.14)'
    ctx.fill()
    ctx.fillStyle = '#cbd5e1'
    ctx.font = '600 14px Inter, Segoe UI, Arial, sans-serif'
    ctx.fillText(bPillText, W - 34 - bW + 14, 72)

    const drawTile = (p: ResolvedSquadPlayer, x: number, y: number, w: number, h: number, isStarter: boolean) => {
      const isBad = p.readinessStatus === 'injured' || p.readinessStatus === 'dsq' || p.disciplineCard?.card === 'red'
      rRect(x, y, w, h, 16)
      ctx.fillStyle = isBad
        ? 'rgba(127, 29, 29, 0.38)'
        : isStarter
          ? 'rgba(15, 23, 42, 0.78)'
          : 'rgba(15, 23, 42, 0.55)'
      ctx.fill()
      ctx.strokeStyle = isBad
        ? 'rgba(244, 63, 94, 0.65)'
        : isStarter
          ? 'rgba(56, 189, 248, 0.48)'
          : 'rgba(148, 163, 184, 0.24)'
      ctx.lineWidth = isStarter ? 2 : 1.2
      ctx.stroke()

      // Country pill + status dot + card icon at top-left
      const cCode = (p.country || 'FIS').slice(0, 3)
      ctx.font = '800 13px Inter, Segoe UI, Arial, sans-serif'
      rRect(x + 10, y + 10, 42, 22, 6)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.1)'
      ctx.fill()
      ctx.fillStyle = '#e2e8f0'
      ctx.fillText(cCode, x + 17, y + 14)

      // Status dot
      ctx.beginPath()
      ctx.arc(x + 62, y + 21, 5, 0, Math.PI * 2)
      ctx.fillStyle =
        p.readinessStatus === 'injured' || p.readinessStatus === 'dsq'
          ? '#f43f5e'
          : p.readinessStatus === 'dns' || p.readinessStatus === 'dnq'
            ? '#f59e0b'
            : '#22c55e'
      ctx.fill()

      // Discipline card icon (Yellow / Red)
      if (p.disciplineCard?.card) {
        rRect(x + 73, y + 13, 12, 16, 2)
        ctx.fillStyle = p.disciplineCard.card === 'red' ? '#ef4444' : '#facc15'
        ctx.fill()
        ctx.strokeStyle = p.disciplineCard.card === 'red' ? '#991b1b' : '#ca8a04'
        ctx.lineWidth = 1
        ctx.stroke()
      }

      // Top-right badge: Captain only (W formie / VAL intentionally omitted on squad formation & PNG)
      if (p.isCaptain) {
        ctx.beginPath()
        ctx.arc(x + w - 20, y + 21, 11, 0, Math.PI * 2)
        ctx.fillStyle = '#d97706'
        ctx.fill()
        ctx.fillStyle = '#ffffff'
        ctx.font = '900 12px Inter, Segoe UI, Arial, sans-serif'
        ctx.textAlign = 'center'
        ctx.fillText(t('mySquad.captainShort'), x + w - 20, y + 14)
        ctx.textAlign = 'left'
      }

      // Ski Jumping Suit Top with national stripes + bib
      const theme = getSuitTheme(p.country)
      const cx = x + w / 2
      const sy = y + 48
      const sc = 1.68
      ctx.save()
      ctx.translate(cx - 32 * sc, sy)
      ctx.scale(sc, sc)

      // Collar
      ctx.beginPath()
      ctx.moveTo(25, 5)
      ctx.lineTo(39, 5)
      ctx.lineTo(41, 11)
      ctx.lineTo(23, 11)
      ctx.closePath()
      ctx.fillStyle = theme.suit
      ctx.fill()

      // Suit torso & sleeves
      ctx.beginPath()
      ctx.moveTo(23, 10)
      ctx.lineTo(11, 14)
      ctx.lineTo(3, 30)
      ctx.lineTo(10, 34)
      ctx.lineTo(17, 22)
      ctx.lineTo(17, 48)
      ctx.lineTo(47, 48)
      ctx.lineTo(47, 22)
      ctx.lineTo(54, 34)
      ctx.lineTo(61, 30)
      ctx.lineTo(53, 14)
      ctx.lineTo(41, 10)
      ctx.closePath()
      ctx.fillStyle = theme.suit
      ctx.fill()
      ctx.strokeStyle = 'rgba(255,255,255,0.28)'
      ctx.lineWidth = 0.8
      ctx.stroke()

      // Shoulder national stripes
      const drawPoly = (pts: number[][], fill: string) => {
        ctx.beginPath()
        pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px!, py!) : ctx.lineTo(px!, py!)))
        ctx.closePath()
        ctx.fillStyle = fill
        ctx.fill()
      }
      drawPoly([[22, 10.5], [11.5, 14], [9.2, 18.8], [20.5, 14.5]], theme.stripe1)
      drawPoly([[20.5, 14.5], [9.2, 18.8], [7.5, 22.3], [19.2, 17.5]], theme.stripe2)
      drawPoly([[42, 10.5], [52.5, 14], [54.8, 18.8], [43.5, 14.5]], theme.stripe1)
      drawPoly([[43.5, 14.5], [54.8, 18.8], [56.5, 22.3], [44.8, 17.5]], theme.stripe2)

      // Zipper
      ctx.beginPath()
      ctx.moveTo(32, 5.5)
      ctx.lineTo(32, 21)
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'
      ctx.lineWidth = 1.1
      ctx.stroke()

      // White bib / plastron
      rRect(20, 21, 24, 22, 3.5)
      ctx.fillStyle = '#f8fafc'
      ctx.fill()
      ctx.strokeStyle = 'rgba(15,23,42,0.28)'
      ctx.lineWidth = 0.8
      ctx.stroke()

      ctx.fillStyle = '#0f172a'
      ctx.font = '900 10px Inter, Segoe UI, Arial, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(getPlayerInitials(p.name), 32, 32.5)
      ctx.restore()

      // Nameplate
      rRect(x + 10, y + h - 72, w - 20, 30, 7)
      ctx.fillStyle = '#f8fafc'
      ctx.fill()
      ctx.fillStyle = '#0f172a'
      ctx.font = '800 16px Inter, Segoe UI, Arial, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const shortName = formatShortSurname(p.name)
      ctx.fillText(shortName.length > 14 ? `${shortName.slice(0, 13)}…` : shortName, x + w / 2, y + h - 57)

      // Footer points + price
      rRect(x + 10, y + h - 36, w - 20, 26, 7)
      ctx.fillStyle = 'rgba(2, 6, 23, 0.55)'
      ctx.fill()
      ctx.textAlign = 'left'
      ctx.fillStyle = isLiveSessionActive.value && p.livePts != null ? '#fda4af' : '#f8fafc'
      ctx.font = '800 15px Inter, Segoe UI, Arial, sans-serif'
      ctx.fillText(`${fmtPts(p.displayPts)} pkt`, x + 18, y + h - 23)
      ctx.textAlign = 'right'
      ctx.fillStyle = '#94a3b8'
      ctx.font = '700 13px Inter, Segoe UI, Arial, sans-serif'
      ctx.fillText(fmtPrice(p.price), x + w - 18, y + h - 23)
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
    }

    const colGap = 16
    const sidePad = 34
    const tileW = (W - sidePad * 2 - colGap * 3) / 4
    const tileH = 238

    // Draw starters row
    resolvedStarters.value.forEach((p, idx) => {
      drawTile(p, sidePad + idx * (tileW + colGap), 130, tileW, tileH, true)
    })

    // Divider pill
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)'
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(sidePad, 396)
    ctx.lineTo(W - sidePad, 396)
    ctx.stroke()

    const divLabel = t('mySquad.benchTitle').toUpperCase()
    ctx.font = '700 13px Inter, Segoe UI, Arial, sans-serif'
    const dw = ctx.measureText(divLabel).width + 26
    rRect((W - dw) / 2, 383, dw, 26, 13)
    ctx.fillStyle = '#0d1d3a'
    ctx.fill()
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)'
    ctx.stroke()
    ctx.fillStyle = '#cbd5e1'
    ctx.textAlign = 'center'
    ctx.fillText(divLabel, W / 2, 389)
    ctx.textAlign = 'left'

    // Draw bench row
    resolvedBench.value.forEach((p, idx) => {
      drawTile(p, sidePad + idx * (tileW + colGap), 426, tileW, tileH, false)
    })

    // Footer watermark
    ctx.fillStyle = '#64748b'
    ctx.font = '600 14px Inter, Segoe UI, Arial, sans-serif'
    ctx.fillText('FantaSKI · fantaski.pl', sidePad, H - 38)
    ctx.textAlign = 'right'
    ctx.fillText(formatLocaleDate(new Date().toISOString().slice(0, 10)), W - sidePad, H - 38)
    ctx.textAlign = 'left'

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('Blob failed')

    const slug = activeSquadTitle.value
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '_')
      .replace(/^_+|_+$/g, '') || 'sklad'
    const fileName = `fantaski_${slug}.png`
    const file = new File([blob], fileName, { type: 'image/png' })

    const navAny = navigator as Navigator & {
      canShare?: (data: ShareData) => boolean
    }
    if (typeof navAny.share === 'function' && typeof navAny.canShare === 'function' && navAny.canShare({ files: [file] })) {
      try {
        await navAny.share({
          files: [file],
          title: activeSquadTitle.value,
          text: `${activeSquadTitle.value} — ${fmtPts(startersPointsSum.value)} ${t('common.ptsWc')}`,
        })
        setPngFeedback(t('mySquad.exportPngSuccess'))
        return
      } catch (err: any) {
        if (err?.name === 'AbortError') return
      }
    }

    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    setPngFeedback(t('mySquad.exportPngSuccess'))
  } catch {
    setPngFeedback(t('mySquad.exportPngError'))
  } finally {
    isExportingPng.value = false
  }
}

const handleWindowKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && selectedArenaPlayer.value) {
    closeArenaPlayerModal()
  }
}

onMounted(() => {
  isMountedView = true
  loadAllData()
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', handleWindowKeydown)
  }
  clockTimer = setInterval(() => {
    nowMs.value = Date.now()
  }, 1000)
})

onUnmounted(() => {
  isMountedView = false
  activeLoadId += 1
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', handleWindowKeydown)
  }
  if (clockTimer) clearInterval(clockTimer)
  if (pngMsgTimer) clearTimeout(pngMsgTimer)
  cleanupPackages()
})
</script>

<template>
  <section class="my-squad-page">
    <div v-if="isLoading" class="squad-loading-box">
      <SkiLoader :label="t('mySquad.loading')" />
    </div>

    <template v-else>
      <!-- ERROR BANNER -->
      <div v-if="loadError" class="inline-alert alert-warning">
        <AppIcon name="info" :size="16" />
        <span>{{ loadError }}</span>
      </div>

      <!-- NOT CONNECTED TO ESM BANNER (shown above squad view when user previews a saved squad) -->
      <div v-if="!hasEsmMyTeam && hasAnySquad" class="connect-esm-banner">
        <div class="connect-banner-copy">
          <div class="connect-banner-title">
            <AppIcon name="users" :size="18" />
            <span>{{ t('mySquad.connectBannerTitle') }}</span>
          </div>
          <p>{{ t('mySquad.connectBannerDesc') }}</p>
        </div>
        <div class="connect-banner-actions">
          <RouterLink to="/profile" class="btn-connect-primary">
            <AppIcon name="external-link" :size="15" />
            <span>{{ t('mySquad.connectEsmBtn') }}</span>
          </RouterLink>
          <div v-if="customSquads.length > 0" class="squad-switcher-inline">
            <label for="squad-select-banner">{{ t('mySquad.squadSelectorLabel') }}:</label>
            <select id="squad-select-banner" v-model="selectedSquadSource" class="squad-select">
              <option v-for="sq in customSquads" :key="sq.id" :value="sq.id">
                {{ sq.name }} ({{ sq.athletes.length }})
              </option>
            </select>
          </div>
        </div>
      </div>

      <!-- EMPTY STATE: NEITHER ESM NOR SAVED SQUAD -->
      <div v-if="!hasAnySquad" class="empty-squad-card">
        <div class="empty-icon-wrap" aria-hidden="true">
          <AppIcon name="users" :size="28" />
        </div>
        <h1>{{ t('mySquad.emptySavedTitle') }}</h1>
        <p>{{ t('mySquad.emptySavedDesc') }}</p>
        <div class="empty-actions">
          <RouterLink to="/profile" class="btn-action-primary">
            <AppIcon name="users" :size="16" />
            <span>{{ t('mySquad.connectEsmBtn') }}</span>
          </RouterLink>
          <RouterLink to="/sessions" class="btn-action-secondary">
            <AppIcon name="calendar" :size="16" />
            <span>{{ t('mySquad.goToSessions') }}</span>
          </RouterLink>
          <RouterLink to="/stats" class="btn-action-secondary">
            <AppIcon name="bar-chart" :size="16" />
            <span>{{ t('mySquad.goToStats') }}</span>
          </RouterLink>
        </div>
      </div>

      <!-- MAIN COMMAND CENTER -->
      <template v-else>
        <!-- 1. SLIM & SYMMETRIC DARK HERO: „TWÓJ WEEKEND” -->
        <header class="squad-hero">
          <div class="hero-top-row">
            <div class="hero-eyebrow-wrap">
              <span class="hero-eyebrow">
                {{ isLiveSessionActive ? t('mySquad.eyebrowLive') : t('mySquad.eyebrow') }}
              </span>
              <span class="hero-source-pill">
                {{ isViewingEsm ? t('mySquad.esmBadge') : t('mySquad.savedSquadBadge') }}
              </span>
              <span v-if="isLiveSessionActive" class="hero-live-pill">
                <span class="live-dot" aria-hidden="true"></span>
                LIVE
              </span>
              <span v-if="isBackgroundRefreshing" class="hero-refresh-pill" role="status" aria-live="polite">
                <AppIcon name="refresh" :size="11" class="spinning" />
                <span>{{ t('common.refreshing') }}</span>
              </span>
            </div>

            <div class="hero-top-controls">
              <select
                v-if="(hasEsmMyTeam && customSquads.length > 0) || (!hasEsmMyTeam && customSquads.length > 1)"
                v-model="selectedSquadSource"
                class="hero-squad-select"
                :aria-label="t('mySquad.squadSelectorLabel')"
              >
                <option v-if="hasEsmMyTeam" value="esm">
                  {{ esmStatus?.my_team?.team_name || t('mySquad.defaultTeamName') }} (ESM)
                </option>
                <option v-for="sq in customSquads" :key="sq.id" :value="sq.id">
                  {{ sq.name }}
                </option>
              </select>

              <button
                v-if="hasEsmMyTeam"
                type="button"
                class="hero-sync-btn"
                :disabled="isSyncingEsmInline"
                :title="t('mySquad.syncEsm')"
                @click="handleSyncEsm"
              >
                <AppIcon name="refresh" :size="13" :class="{ spinning: isSyncingEsmInline }" />
                <span>{{ isSyncingEsmInline ? t('mySquad.syncingEsm') : t('mySquad.syncEsm') }}</span>
              </button>
            </div>
          </div>

          <div class="hero-main-grid">
            <div class="hero-identity">
              <h1 class="hero-team-title">{{ activeSquadTitle }}</h1>
              <div class="hero-meta-line">
                <span v-if="weekendSummary?.place" class="hero-meta-chip">
                  <CountryFlag v-if="weekendSummary.country" :code="weekendSummary.country" size="xs" />
                  {{ t('mySquad.kpiWeekendLabel', { place: weekendSummary.place }) }}
                </span>
                <span v-if="isLiveSessionActive && liveSessionLabel" class="hero-meta-chip chip-live">
                  {{ liveSessionLabel }}
                </span>
                <span v-if="isViewingEsm && esmStatus?.last_synced_at" class="hero-synced-text">
                  {{ t('mySquad.lastSynced', { time: formatSyncedTime(esmStatus.last_synced_at) }) }}
                </span>
              </div>
              <p v-if="esmActionMessage" class="hero-sync-msg">{{ esmActionMessage }}</p>
            </div>

            <!-- Slim horizontal countdown bar -->
            <div v-if="nextTargetInfo && nextTargetInfo.countdown" class="hero-countdown-box">
              <div class="cd-top">
                <span class="cd-label">
                  {{ nextTargetInfo.kind === 'qual' ? t('mySquad.countdownQual') : t('mySquad.countdownComp') }}
                </span>
                <span class="cd-place">
                  <CountryFlag v-if="nextTargetInfo.country" :code="nextTargetInfo.country" size="xs" />
                  {{ nextTargetInfo.place }}
                </span>
              </div>
              <div class="cd-digits tabular-nums">
                <span v-if="nextTargetInfo.countdown.days > 0" class="cd-unit">
                  <strong>{{ nextTargetInfo.countdown.days }}</strong>{{ t('mySquad.countdownDays') }}
                </span>
                <span class="cd-unit">
                  <strong>{{ nextTargetInfo.countdown.hours }}</strong>{{ t('mySquad.countdownHours') }}
                </span>
                <span class="cd-unit">
                  <strong>{{ nextTargetInfo.countdown.minutes }}</strong>{{ t('mySquad.countdownMinutes') }}
                </span>
                <span class="cd-unit">
                  <strong>{{ nextTargetInfo.countdown.seconds }}</strong>{{ t('mySquad.countdownSeconds') }}
                </span>
              </div>
            </div>
          </div>

          <!-- Symmetric KPI Strip -->
          <div class="hero-kpi-grid" :class="{ 'kpi-cols-3': esmSeasonTotalPts == null }">
            <div class="hero-kpi-card">
              <span class="hk-eyebrow">{{ t('mySquad.kpiSquadValue') }}</span>
              <div class="hk-value-row">
                <strong class="hk-num tabular-nums">{{ fmtPrice(totalSquadValue) }}</strong>
                <span
                  v-if="totalSquadDelta != null && totalSquadDelta !== 0"
                  class="hero-delta-pill tabular-nums"
                  :class="totalSquadDelta > 0 ? 'hd-up' : 'hd-down'"
                  :title="t('mySquad.kpiDeltaHint')"
                >
                  {{ fmtDelta(totalSquadDelta) }}
                </span>
              </div>
            </div>

            <div class="hero-kpi-card hk-highlight">
              <span class="hk-eyebrow">
                {{ isLiveSessionActive ? t('mySquad.kpiLivePts') : t('mySquad.kpiStartersPts') }}
              </span>
              <div class="hk-value-row">
                <strong class="hk-num tabular-nums">{{ fmtPts(startersPointsSum) }}</strong>
                <span class="hk-unit">{{ t('common.ptsWc') }}</span>
              </div>
            </div>

            <div class="hero-kpi-card">
              <span class="hk-eyebrow">{{ t('mySquad.kpiBenchPts') }}</span>
              <div class="hk-value-row">
                <strong class="hk-num tabular-nums">{{ fmtPts(benchPointsSum) }}</strong>
                <span class="hk-unit">{{ t('common.ptsWc') }}</span>
              </div>
            </div>

            <div v-if="esmSeasonTotalPts != null" class="hero-kpi-card">
              <span class="hk-eyebrow">{{ t('mySquad.kpiSeasonPts') }}</span>
              <div class="hk-value-row">
                <strong class="hk-num tabular-nums">{{ fmtPts(esmSeasonTotalPts) }}</strong>
                <span class="hk-unit">{{ t('common.pts') }}</span>
              </div>
            </div>
          </div>

          <!-- Symmetric Hero Quick Actions -->
          <div class="hero-actions" :class="`actions-count-${heroActionsCount}`">
            <RouterLink
              v-if="liveStatus.enabled"
              to="/live"
              class="hero-cta hero-cta-live"
            >
              <AppIcon name="radio" :size="14" />
              <span>{{ t('mySquad.ctaWatchLive') }}</span>
            </RouterLink>
            <RouterLink
              v-if="weekendSummary?.event_key"
              :to="`/sessions/weekend/${encodeURIComponent(weekendSummary.event_key)}`"
              class="hero-cta hero-cta-primary"
            >
              <AppIcon name="table" :size="14" />
              <span>{{ t('mySquad.ctaWeekendTable') }}</span>
            </RouterLink>
            <RouterLink to="/stats" class="hero-cta hero-cta-ghost">
              <AppIcon name="bar-chart" :size="14" />
              <span>{{ t('mySquad.ctaCompare') }}</span>
            </RouterLink>
          </div>
        </header>

        <!-- 2. SECTION: „TWOJA ÓSEMKA” (FULL-WIDTH, SHARE ICON IN TOP-RIGHT) -->
        <section class="squad-section-card">
          <div class="section-head">
            <div class="section-head-title">
              <h2>{{ t('mySquad.rosterTitle') }}</h2>
              <p class="section-sub">{{ t('mySquad.rosterSub') }}</p>
            </div>

            <div class="roster-head-controls">
              <div class="roster-view-toggle" role="tablist" :aria-label="t('mySquad.rosterTitle')">
                <button
                  type="button"
                  role="tab"
                  :aria-selected="rosterViewMode === 'hill'"
                  class="rv-btn"
                  :class="{ active: rosterViewMode === 'hill' }"
                  @click="setRosterViewMode('hill')"
                >
                  <AppIcon name="mountain" :size="14" />
                  <span>{{ t('mySquad.viewHill') }}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  :aria-selected="rosterViewMode === 'list'"
                  class="rv-btn"
                  :class="{ active: rosterViewMode === 'list' }"
                  @click="setRosterViewMode('list')"
                >
                  <AppIcon name="table" :size="14" />
                  <span>{{ t('mySquad.viewList') }}</span>
                </button>
              </div>

              <button
                type="button"
                class="rv-share-icon-btn"
                :disabled="isExportingPng || allEight.length === 0"
                :title="t('mySquad.exportPngTitle')"
                :aria-label="t('mySquad.exportPngTitle')"
                @click="exportArenaPng"
              >
                <AppIcon :name="isExportingPng ? 'clock' : 'share'" :size="16" :class="{ spinning: isExportingPng }" />
              </button>
            </div>
          </div>

          <p v-if="pngExportMsg" class="png-export-toast">{{ pngExportMsg }}</p>

          <!-- FPL-STYLE NIGHT SKI HILL FORMATION (ALL 8 VISIBLE ON 1 SCREEN) -->
          <div
            v-if="rosterViewMode === 'hill'"
            class="hill-arena"
            role="region"
            :aria-label="t('mySquad.arenaAria')"
          >
            <svg
              class="hill-arena-svg"
              viewBox="0 0 400 320"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <radialGradient id="floodlightLeft" cx="12%" cy="4%" r="55%">
                  <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.28" />
                  <stop offset="100%" stop-color="#0b1526" stop-opacity="0" />
                </radialGradient>
                <radialGradient id="floodlightRight" cx="88%" cy="4%" r="55%">
                  <stop offset="0%" stop-color="#0ea5e9" stop-opacity="0.24" />
                  <stop offset="100%" stop-color="#0b1526" stop-opacity="0" />
                </radialGradient>
                <linearGradient id="inrunGlow" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stop-color="#7dd3fc" stop-opacity="0.22" />
                  <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.02" />
                </linearGradient>
              </defs>
              <rect x="0" y="0" width="400" height="320" fill="url(#floodlightLeft)" />
              <rect x="0" y="0" width="400" height="320" fill="url(#floodlightRight)" />
              <polygon points="150,0 250,0 325,186 75,186" fill="url(#inrunGlow)" />
              <line x1="150" y1="0" x2="75" y2="186" stroke="#38bdf8" stroke-opacity="0.2" stroke-width="1" />
              <line x1="250" y1="0" x2="325" y2="186" stroke="#38bdf8" stroke-opacity="0.2" stroke-width="1" />
              <line x1="200" y1="0" x2="200" y2="186" stroke="#7dd3fc" stroke-opacity="0.14" stroke-dasharray="4 6" stroke-width="1" />
              <path d="M 18 112 Q 200 138 382 112" fill="none" stroke="#94a3b8" stroke-opacity="0.2" stroke-dasharray="3 5" stroke-width="1" />
              <path d="M 10 176 Q 200 206 390 176" fill="none" stroke="#38bdf8" stroke-opacity="0.34" stroke-dasharray="6 4" stroke-width="1.3" />
              <line x1="14" y1="196" x2="386" y2="196" stroke="#94a3b8" stroke-opacity="0.18" stroke-width="1" />
            </svg>

            <div class="arena-layer">
              <div class="arena-zone-head">
                <span class="az-title">
                  <span class="rb-dot dot-starter" aria-hidden="true"></span>
                  {{ t('mySquad.startersTitle') }}
                </span>
                <span class="az-sum tabular-nums">
                  {{ fmtPts(startersPointsSum) }} {{ t('common.ptsWc') }}
                </span>
              </div>

              <div class="arena-row">
                <button
                  v-for="player in resolvedStarters"
                  :key="`arena-s-${player.slotIndex}-${player.name}`"
                  type="button"
                  class="arena-tile is-starter"
                  :class="{
                    'tile-injured': player.readinessStatus === 'injured' || player.readinessStatus === 'dsq' || player.disciplineCard?.card === 'red',
                    'tile-warn': player.readinessStatus === 'dns' || player.readinessStatus === 'dnq',
                  }"
                  :title="player.name"
                  :aria-label="`${player.name} — ${fmtPts(player.displayPts)} ${t('common.ptsWc')}`"
                  @click="openArenaPlayerModal(player)"
                >
                  <div class="at-top">
                    <div class="at-flag-wrap">
                      <CountryFlag v-if="player.country" :code="player.country" size="xs" />
                      <span class="at-status-dot" :class="`dot-${player.readinessStatus}`" aria-hidden="true"></span>
                      <span
                        v-if="player.disciplineCard?.card"
                        class="at-card-icon"
                        :class="`card-${player.disciplineCard.card}`"
                        :title="getDisciplineCardTitle(player.disciplineCard)"
                      ></span>
                    </div>
                    <span v-if="player.isCaptain" class="at-cap-pill" :title="t('mySquad.captainTitle')">
                      {{ t('mySquad.captainShort') }}
                    </span>
                  </div>

                  <div class="at-bib-wrap" aria-hidden="true">
                    <svg class="at-suit-svg" viewBox="0 0 64 52">
                      <path
                        d="M25 5 L39 5 L41 11 L23 11 Z"
                        :fill="getSuitTheme(player.country).suit"
                        stroke="rgba(255,255,255,0.22)"
                        stroke-width="0.9"
                      />
                      <path
                        d="M23 10 L11 14 L3 30 L10 34 L17 22 L17 48 L47 48 L47 22 L54 34 L61 30 L53 14 L41 10 Z"
                        :fill="getSuitTheme(player.country).suit"
                        stroke="rgba(255,255,255,0.3)"
                        stroke-width="1"
                        stroke-linejoin="round"
                      />
                      <path d="M22 10.5 L11.5 14 L9.2 18.8 L20.5 14.5 Z" :fill="getSuitTheme(player.country).stripe1" opacity="0.95" />
                      <path d="M20.5 14.5 L9.2 18.8 L7.5 22.3 L19.2 17.5 Z" :fill="getSuitTheme(player.country).stripe2" opacity="0.92" />
                      <path d="M42 10.5 L52.5 14 L54.8 18.8 L43.5 14.5 Z" :fill="getSuitTheme(player.country).stripe1" opacity="0.95" />
                      <path d="M43.5 14.5 L54.8 18.8 L56.5 22.3 L44.8 17.5 Z" :fill="getSuitTheme(player.country).stripe2" opacity="0.92" />
                      <line x1="32" y1="5.5" x2="32" y2="21" stroke="rgba(255,255,255,0.55)" stroke-width="1.2" />
                      <line x1="23" y1="16" x2="23" y2="21" stroke="rgba(248,250,252,0.65)" stroke-width="1.3" />
                      <line x1="41" y1="16" x2="41" y2="21" stroke="rgba(248,250,252,0.65)" stroke-width="1.3" />
                      <rect x="20" y="21" width="24" height="22" rx="3.5" fill="#f8fafc" stroke="rgba(15,23,42,0.3)" stroke-width="0.9" />
                    </svg>
                    <span class="at-bib-initials">{{ getPlayerInitials(player.name) }}</span>
                  </div>

                  <div class="at-nameplate">
                    <span class="at-name">{{ formatShortSurname(player.name) }}</span>
                  </div>

                  <div class="at-scorebar tabular-nums">
                    <span class="at-pts" :class="{ 'is-live': isLiveSessionActive && player.livePts != null }">
                      {{ fmtPts(player.displayPts) }}
                    </span>
                    <span class="at-price">{{ fmtPrice(player.price) }}</span>
                  </div>
                </button>
              </div>

              <div v-if="resolvedBench.length > 0" class="arena-divider">
                <span class="arena-divider-pill tabular-nums">
                  <span class="rb-dot dot-bench" aria-hidden="true"></span>
                  {{ t('mySquad.benchTitle') }} · {{ fmtPts(benchPointsSum) }} {{ t('common.ptsWc') }}
                </span>
              </div>

              <div v-if="resolvedBench.length > 0" class="arena-row arena-bench-row">
                <button
                  v-for="player in resolvedBench"
                  :key="`arena-b-${player.slotIndex}-${player.name}`"
                  type="button"
                  class="arena-tile is-bench"
                  :class="{
                    'tile-injured': player.readinessStatus === 'injured' || player.readinessStatus === 'dsq' || player.disciplineCard?.card === 'red',
                    'tile-warn': player.readinessStatus === 'dns' || player.readinessStatus === 'dnq',
                  }"
                  :title="player.name"
                  :aria-label="`${player.name} — ${fmtPts(player.displayPts)} ${t('common.ptsWc')}`"
                  @click="openArenaPlayerModal(player)"
                >
                  <div class="at-top">
                    <div class="at-flag-wrap">
                      <CountryFlag v-if="player.country" :code="player.country" size="xs" />
                      <span class="at-status-dot" :class="`dot-${player.readinessStatus}`" aria-hidden="true"></span>
                      <span
                        v-if="player.disciplineCard?.card"
                        class="at-card-icon"
                        :class="`card-${player.disciplineCard.card}`"
                        :title="getDisciplineCardTitle(player.disciplineCard)"
                      ></span>
                    </div>
                  </div>

                  <div class="at-bib-wrap" aria-hidden="true">
                    <svg class="at-suit-svg" viewBox="0 0 64 52">
                      <path
                        d="M25 5 L39 5 L41 11 L23 11 Z"
                        :fill="getSuitTheme(player.country).suit"
                        stroke="rgba(255,255,255,0.22)"
                        stroke-width="0.9"
                      />
                      <path
                        d="M23 10 L11 14 L3 30 L10 34 L17 22 L17 48 L47 48 L47 22 L54 34 L61 30 L53 14 L41 10 Z"
                        :fill="getSuitTheme(player.country).suit"
                        stroke="rgba(255,255,255,0.3)"
                        stroke-width="1"
                        stroke-linejoin="round"
                      />
                      <path d="M22 10.5 L11.5 14 L9.2 18.8 L20.5 14.5 Z" :fill="getSuitTheme(player.country).stripe1" opacity="0.95" />
                      <path d="M20.5 14.5 L9.2 18.8 L7.5 22.3 L19.2 17.5 Z" :fill="getSuitTheme(player.country).stripe2" opacity="0.92" />
                      <path d="M42 10.5 L52.5 14 L54.8 18.8 L43.5 14.5 Z" :fill="getSuitTheme(player.country).stripe1" opacity="0.95" />
                      <path d="M43.5 14.5 L54.8 18.8 L56.5 22.3 L44.8 17.5 Z" :fill="getSuitTheme(player.country).stripe2" opacity="0.92" />
                      <line x1="32" y1="5.5" x2="32" y2="21" stroke="rgba(255,255,255,0.55)" stroke-width="1.2" />
                      <line x1="23" y1="16" x2="23" y2="21" stroke="rgba(248,250,252,0.65)" stroke-width="1.3" />
                      <line x1="41" y1="16" x2="41" y2="21" stroke="rgba(248,250,252,0.65)" stroke-width="1.3" />
                      <rect x="20" y="21" width="24" height="22" rx="3.5" fill="#f8fafc" stroke="rgba(15,23,42,0.3)" stroke-width="0.9" />
                    </svg>
                    <span class="at-bib-initials">{{ getPlayerInitials(player.name) }}</span>
                  </div>

                  <div class="at-nameplate">
                    <span class="at-name">{{ formatShortSurname(player.name) }}</span>
                  </div>

                  <div class="at-scorebar tabular-nums">
                    <span class="at-pts" :class="{ 'is-live': isLiveSessionActive && player.livePts != null }">
                      {{ fmtPts(player.displayPts) }}
                    </span>
                    <span class="at-price">{{ fmtPrice(player.price) }}</span>
                  </div>
                </button>
              </div>

              <p class="arena-hint">{{ t('mySquad.tapDetailsHint') }}</p>
            </div>
          </div>

          <!-- SLIM 2-LINE LIST VIEW (OPTION 5A) -->
          <template v-else>
            <div class="roster-block starters-block">
              <div class="roster-block-head">
                <span class="rb-title">
                  <span class="rb-dot dot-starter" aria-hidden="true"></span>
                  {{ t('mySquad.startersTitle') }}
                </span>
                <span class="rb-sum tabular-nums">
                  {{ fmtPts(startersPointsSum) }} {{ t('common.ptsWc') }}
                </span>
              </div>

              <div class="slim-players-grid">
                <article
                  v-for="player in resolvedStarters"
                  :key="`s-${player.slotIndex}-${player.name}`"
                  class="slim-player-row starter-row"
                  :class="{ 'row-injured': player.readinessStatus === 'injured' || player.disciplineCard?.card === 'red' }"
                >
                  <div class="spr-line-top">
                    <div class="spr-identity">
                      <CountryFlag v-if="player.country" :code="player.country" size="sm" />
                      <RouterLink
                        v-if="player.fis_code != null"
                        :to="`/athletes/${player.fis_code}`"
                        class="spr-name-link"
                      >
                        {{ player.name }}
                      </RouterLink>
                      <span v-else class="spr-name-text">{{ player.name }}</span>
                      <span v-if="player.isCaptain" class="captain-badge" :title="t('mySquad.captainTitle')">
                        {{ t('mySquad.captainShort') }}
                      </span>
                      <span
                        v-if="player.disciplineCard?.card"
                        class="at-card-icon"
                        :class="`card-${player.disciplineCard.card}`"
                        :title="getDisciplineCardTitle(player.disciplineCard)"
                      ></span>
                    </div>

                    <div class="spr-numbers tabular-nums">
                      <span class="spr-price-chip">
                        {{ fmtPrice(player.price) }}
                        <span
                          v-if="player.priceDelta != null && player.priceDelta !== 0"
                          class="spr-delta"
                          :class="player.priceDelta > 0 ? 'delta-up' : 'delta-down'"
                        >
                          {{ fmtDelta(player.priceDelta) }}
                        </span>
                      </span>
                      <strong class="spr-pts" :class="{ 'is-live': isLiveSessionActive && player.livePts != null }">
                        {{ fmtPts(player.displayPts) }}
                        <small>{{ isLiveSessionActive && player.livePts != null ? t('mySquad.colLivePts') : t('common.pts') }}</small>
                      </strong>
                    </div>
                  </div>

                  <div class="spr-line-bottom">
                    <div class="spr-tags">
                      <span class="status-pill" :class="`st-${player.readinessStatus}`">
                        {{ getStatusLabel(player.readinessStatus) }}
                      </span>
                      <span
                        v-if="player.badge === 'hot'"
                        class="signal-badge badge-hot"
                        :title="t('mySquad.badgeHotTitle')"
                      >
                        {{ t('mySquad.badgeHot') }}
                      </span>
                      <span
                        v-else-if="player.badge === 'value'"
                        class="signal-badge badge-value"
                        :title="t('mySquad.badgeValueTitle')"
                      >
                        {{ t('mySquad.badgeValue') }}
                      </span>
                    </div>
                    <div class="spr-form">
                      <FormStrip
                        v-if="buildFormStripItems(player.recentForm, player.recentRanks).length > 0"
                        :items="buildFormStripItems(player.recentForm, player.recentRanks)"
                        :max="5"
                      />
                      <span v-else class="pc-no-form">–</span>
                    </div>
                  </div>
                </article>
              </div>
            </div>

            <div v-if="resolvedBench.length > 0" class="roster-block bench-block">
              <div class="roster-block-head">
                <span class="rb-title">
                  <span class="rb-dot dot-bench" aria-hidden="true"></span>
                  {{ t('mySquad.benchTitle') }}
                </span>
                <span class="rb-sum tabular-nums">
                  {{ fmtPts(benchPointsSum) }} {{ t('common.ptsWc') }}
                </span>
              </div>

              <div class="slim-players-grid">
                <article
                  v-for="player in resolvedBench"
                  :key="`b-${player.slotIndex}-${player.name}`"
                  class="slim-player-row bench-row"
                  :class="{ 'row-injured': player.readinessStatus === 'injured' || player.disciplineCard?.card === 'red' }"
                >
                  <div class="spr-line-top">
                    <div class="spr-identity">
                      <CountryFlag v-if="player.country" :code="player.country" size="sm" />
                      <RouterLink
                        v-if="player.fis_code != null"
                        :to="`/athletes/${player.fis_code}`"
                        class="spr-name-link"
                      >
                        {{ player.name }}
                      </RouterLink>
                      <span v-else class="spr-name-text">{{ player.name }}</span>
                      <span
                        v-if="player.disciplineCard?.card"
                        class="at-card-icon"
                        :class="`card-${player.disciplineCard.card}`"
                        :title="getDisciplineCardTitle(player.disciplineCard)"
                      ></span>
                    </div>

                    <div class="spr-numbers tabular-nums">
                      <span class="spr-price-chip">
                        {{ fmtPrice(player.price) }}
                        <span
                          v-if="player.priceDelta != null && player.priceDelta !== 0"
                          class="spr-delta"
                          :class="player.priceDelta > 0 ? 'delta-up' : 'delta-down'"
                        >
                          {{ fmtDelta(player.priceDelta) }}
                        </span>
                      </span>
                      <strong class="spr-pts" :class="{ 'is-live': isLiveSessionActive && player.livePts != null }">
                        {{ fmtPts(player.displayPts) }}
                        <small>{{ isLiveSessionActive && player.livePts != null ? t('mySquad.colLivePts') : t('common.pts') }}</small>
                      </strong>
                    </div>
                  </div>

                  <div class="spr-line-bottom">
                    <div class="spr-tags">
                      <span class="status-pill" :class="`st-${player.readinessStatus}`">
                        {{ getStatusLabel(player.readinessStatus) }}
                      </span>
                      <span
                        v-if="player.badge === 'hot'"
                        class="signal-badge badge-hot"
                        :title="t('mySquad.badgeHotTitle')"
                      >
                        {{ t('mySquad.badgeHot') }}
                      </span>
                      <span
                        v-else-if="player.badge === 'value'"
                        class="signal-badge badge-value"
                        :title="t('mySquad.badgeValueTitle')"
                      >
                        {{ t('mySquad.badgeValue') }}
                      </span>
                    </div>
                    <div class="spr-form">
                      <FormStrip
                        v-if="buildFormStripItems(player.recentForm, player.recentRanks).length > 0"
                        :items="buildFormStripItems(player.recentForm, player.recentRanks)"
                        :max="5"
                      />
                      <span v-else class="pc-no-form">–</span>
                    </div>
                  </div>
                </article>
              </div>
            </div>
          </template>
        </section>

        <!-- 3. ANALYTICS MODULES (FPL-STYLE, COLLAPSIBLE ON MOBILE) -->
        <div class="modules-grid">
          <!-- A. Sugerowana optymalna 4-ka -->
          <section v-if="optimalRecommendation" class="module-card">
            <button type="button" class="module-header-btn" @click="toggleModule('optimal')">
              <div class="mh-copy">
                <h3>{{ t('mySquad.optimalTitle') }}</h3>
                <p>
                  {{
                    t('mySquad.optimalSub', {
                      hillNote: upcomingHillLabel
                        ? t('mySquad.optimalHillNote', { hill: upcomingHillLabel })
                        : '',
                    })
                  }}
                </p>
              </div>
              <span class="module-chevron" :class="{ open: openModules.optimal }">▾</span>
            </button>

            <div v-show="openModules.optimal" class="module-body">
              <div v-if="optimalRecommendation.isOptimal" class="optimal-verdict verdict-good">
                <AppIcon name="sparkles" :size="18" />
                <div>
                  <strong>{{ t('mySquad.optimalOkTitle') }}</strong>
                  <p>{{ t('mySquad.optimalOkDesc') }}</p>
                </div>
              </div>
              <div v-else class="optimal-verdict verdict-swap">
                <AppIcon name="refresh" :size="18" />
                <div>
                  <strong>{{ t('mySquad.optimalSwapTitle') }}</strong>
                  <ul class="swap-list">
                    <li v-for="(sw, idx) in optimalRecommendation.swaps" :key="idx">
                      <span class="swap-action">
                        {{ t('mySquad.optimalSwapAction', { inName: sw.inPlayer.name, outName: sw.outPlayer.name }) }}
                      </span>
                      <span class="swap-reason">— {{ sw.reason }}</span>
                    </li>
                  </ul>
                </div>
              </div>

              <div class="optimal-list">
                <div
                  v-for="(p, idx) in optimalRecommendation.bestFour"
                  :key="`opt-${p.name}`"
                  class="optimal-row"
                >
                  <span class="opt-rank tabular-nums">{{ idx + 1 }}</span>
                  <CountryFlag v-if="p.country" :code="p.country" size="xs" />
                  <RouterLink v-if="p.fis_code != null" :to="`/athletes/${p.fis_code}`" class="opt-name">
                    {{ p.name }}
                  </RouterLink>
                  <span v-else class="opt-name">{{ p.name }}</span>
                  <span v-if="!p.isStarter" class="opt-from-bench">↑ {{ t('mySquad.benchTitle') }}</span>
                  <span class="opt-score tabular-nums">
                    {{ t('mySquad.optimalScoreLabel') }}: <strong>{{ p.optimalScore > -50 ? p.optimalScore.toFixed(1) : '–' }}</strong>
                  </span>
                </div>
              </div>
            </div>
          </section>

          <!-- B. Podpowiedzi transferowe (Rozdzielone: Sprzedaż / Kupno) -->
          <section class="module-card">
            <button type="button" class="module-header-btn" @click="toggleModule('transfers')">
              <div class="mh-copy">
                <h3>{{ t('mySquad.transferTitle') }}</h3>
                <p>{{ t('mySquad.transferSub') }}</p>
              </div>
              <span class="module-chevron" :class="{ open: openModules.transfers }">▾</span>
            </button>

            <div v-show="openModules.transfers" class="module-body">
              <template v-if="transferSuggestions">
                <!-- PODSEKCJA 1: SPRZEDAŻ -->
                <div class="transfer-subblock sell-block">
                  <div class="tsb-head">
                    <span class="tsb-pill pill-sell">
                      <AppIcon name="trending-down" :size="13" />
                      {{ t('mySquad.transferSellTitle') }}
                    </span>
                    <span class="tsb-hint">{{ t('mySquad.transferSellHint') }}</span>
                  </div>

                  <div class="sell-candidates-list">
                    <button
                      v-for="cand in transferSuggestions.sellCandidates"
                      :key="cand.key"
                      type="button"
                      class="sell-cand-btn"
                      :class="{
                        active: transferSuggestions.activeSell.key === cand.key,
                        urgent: cand.isUrgent,
                      }"
                      @click="selectedSellKey = cand.key"
                    >
                      <div class="scb-left">
                        <CountryFlag v-if="cand.player.country" :code="cand.player.country" size="xs" />
                        <strong class="scb-name">{{ cand.player.name }}</strong>
                        <span class="scb-reason" :class="{ urgent: cand.isUrgent }">{{ cand.reason }}</span>
                      </div>
                      <span class="scb-price tabular-nums">{{ fmtPrice(cand.player.price) }}</span>
                    </button>
                  </div>
                </div>

                <!-- PODSEKCJA 2: KUPNO -->
                <div class="transfer-subblock buy-block">
                  <div class="tsb-head">
                    <span class="tsb-pill pill-buy">
                      <AppIcon name="trending-up" :size="13" />
                      {{ t('mySquad.transferBuyTitle') }}
                    </span>
                    <div class="transfer-scope-toggle" role="group">
                      <button
                        type="button"
                        class="tst-btn"
                        :class="{ active: transferScope === 'wc' }"
                        @click="transferScope = 'wc'"
                      >
                        {{ t('mySquad.transferScopeWc') }}
                      </button>
                      <button
                        type="button"
                        class="tst-btn"
                        :class="{ active: transferScope === 'all' }"
                        @click="transferScope = 'all'"
                      >
                        {{ t('mySquad.transferScopeAll') }}
                      </button>
                    </div>
                    <span class="tsb-hint">
                      {{ t('mySquad.transferBuyFor', { name: transferSuggestions.target.name }) }}
                    </span>
                    <span v-if="upcomingStartListCodes.size > 0" class="tsb-sl-pill" :title="upcomingStartListLabel">
                      PDF: {{ upcomingStartListCodes.size }}
                    </span>
                  </div>

                  <div v-if="transferSuggestions.replacements.length > 0" class="replacements-list">
                    <div
                      v-for="cand in transferSuggestions.replacements"
                      :key="`rep-${cand.fis_code ?? cand.full_name}`"
                      class="replacement-row"
                    >
                      <div class="rep-main">
                        <CountryFlag v-if="cand.country_code" :code="cand.country_code" size="xs" />
                        <RouterLink v-if="cand.fis_code != null" :to="`/athletes/${cand.fis_code}`" class="rep-name">
                          {{ cand.full_name }}
                        </RouterLink>
                        <span v-else class="rep-name">{{ cand.full_name }}</span>
                        <span v-if="cand.hot" class="signal-badge badge-hot">{{ t('mySquad.badgeHot') }}</span>
                      </div>
                      <div class="rep-meta">
                        <span class="rep-price tabular-nums">
                          <strong>{{ fmtPrice(cand.price) }}</strong>
                          <span class="rep-diff">{{ formatPriceDiff(cand.price, transferSuggestions.target.price) }}</span>
                        </span>
                        <FormStrip
                          v-if="buildFormStripItems(cand.display_form, cand.display_ranks).length > 0"
                          :items="buildFormStripItems(cand.display_form, cand.display_ranks)"
                          :max="5"
                        />
                      </div>
                    </div>
                  </div>
                  <p v-else class="module-empty">{{ t('mySquad.transferNoBuyForTarget') }}</p>
                </div>

                <RouterLink to="/stats" class="module-footer-link">
                  <AppIcon name="bar-chart" :size="14" />
                  <span>{{ t('mySquad.transferCompareLink') }}</span>
                  <AppIcon name="chevron-right" :size="14" />
                </RouterLink>
              </template>
              <p v-else class="module-empty">{{ t('mySquad.transferNoData') }}</p>
            </div>
          </section>

          <!-- C. Porównanie ze znajomymi / ligą ESM -->
          <section v-if="friendsComparisonRows.length > 0" class="module-card module-span-2">
            <button type="button" class="module-header-btn" @click="toggleModule('friends')">
              <div class="mh-copy">
                <h3>{{ t('mySquad.friendsTitle') }}</h3>
                <p>
                  {{
                    t('mySquad.friendsSub', {
                      label: isLiveSessionActive && liveSessionLabel ? liveSessionLabel : weekendSummary?.place || 'WC',
                    })
                  }}
                </p>
              </div>
              <span class="module-chevron" :class="{ open: openModules.friends }">▾</span>
            </button>

            <div v-show="openModules.friends" class="module-body">
              <div class="table-responsive">
                <table class="friends-table">
                  <thead>
                  <tr>
                    <th>#</th>
                    <th>{{ t('mySquad.friendsColPlayer') }}</th>
                    <th class="num-col">{{ t('mySquad.friendsColStarters') }}</th>
                    <th class="num-col">{{ t('mySquad.friendsColBench') }}</th>
                    <th class="num-col">{{ t('mySquad.friendsColTotal8') }}</th>
                    <th class="num-col">{{ t('mySquad.friendsColValue') }}</th>
                    <th class="num-col">{{ t('mySquad.friendsColSeason') }}</th>
                  </tr>
                  </thead>
                  <tbody>
                  <tr
                    v-for="(row, idx) in friendsComparisonRows"
                    :key="row.id"
                    :class="{ 'row-me': row.isMe }"
                  >
                    <td class="tabular-nums">{{ idx + 1 }}</td>
                    <td class="fr-name-cell">
                      <strong>{{ row.name }}</strong>
                      <span v-if="row.isMe" class="me-tag">{{ t('mySquad.friendsMeTag') }}</span>
                    </td>
                    <td class="num-col tabular-nums"><strong>{{ fmtPts(row.startersPts) }}</strong></td>
                    <td class="num-col tabular-nums text-muted">{{ fmtPts(row.benchPts) }}</td>
                    <td class="num-col tabular-nums">{{ fmtPts(row.total8Pts) }}</td>
                    <td class="num-col tabular-nums">{{ fmtPrice(row.value) }}</td>
                    <td class="num-col tabular-nums">{{ row.seasonPts != null ? fmtPts(row.seasonPts) : '–' }}</td>
                  </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <!-- D. Historia mojego składu kolejka po kolejce (SVG) -->
          <section class="module-card module-span-2">
            <button type="button" class="module-header-btn" @click="toggleModule('history')">
              <div class="mh-copy">
                <h3>{{ t('mySquad.historyTitle') }}</h3>
                <p>{{ t('mySquad.historySub') }}</p>
              </div>
              <span class="module-chevron" :class="{ open: openModules.history }">▾</span>
            </button>

            <div v-show="openModules.history" class="module-body">
              <div v-if="isLoadingHistory" class="history-loading">
                <SkiLoader :label="t('common.loading')" />
              </div>
              <template v-else-if="historyPoints.length > 0">
                <SquadHistoryChart :points="historyPoints" />
                <p class="history-disclaimer">
                  <AppIcon name="info" :size="14" />
                  <span>{{ t('mySquad.historyDisclaimer') }}</span>
                </p>
              </template>
              <p v-else class="module-empty">{{ t('mySquad.historyNoData') }}</p>
            </div>
          </section>

          <!-- E. Kalendarz najbliższych 3 weekendów -->
          <section class="module-card module-span-2">
            <button type="button" class="module-header-btn" @click="toggleModule('calendar')">
              <div class="mh-copy">
                <h3>{{ t('mySquad.calendarTitle') }}</h3>
                <p>{{ t('mySquad.calendarSub') }}</p>
              </div>
              <span class="module-chevron" :class="{ open: openModules.calendar }">▾</span>
            </button>

            <div v-show="openModules.calendar" class="module-body">
              <div v-if="calendarCards.length > 0" class="calendar-grid">
                <article v-for="ev in calendarCards" :key="ev.key" class="cal-card">
                  <div class="cal-top">
                    <div class="cal-place">
                      <CountryFlag v-if="ev.country" :code="ev.country" size="sm" />
                      <strong>{{ ev.place }}</strong>
                    </div>
                    <span v-if="ev.tournamentLabel" class="cal-tournament-pill">
                      {{ ev.tournamentLabel }}
                    </span>
                  </div>
                  <div class="cal-details">
                    <span class="cal-date">{{ ev.dateLabel }}</span>
                    <span v-if="ev.hillLabel" class="cal-hill">{{ ev.hillLabel }}</span>
                  </div>
                  <div class="cal-bottom">
                    <span class="cal-deadline">
                      <AppIcon name="clock" :size="13" />
                      {{ t('mySquad.calendarDeadline') }}: {{ ev.deadlineText }}
                    </span>
                    <span
                      v-if="ev.countdownText"
                      class="cal-countdown tabular-nums"
                      :class="{ 'is-live': ev.inProgress }"
                    >
                      {{ ev.countdownText }}
                    </span>
                  </div>
                </article>
              </div>
              <p v-else class="module-empty">{{ t('mySquad.calendarNoUpcoming') }}</p>

              <RouterLink to="/sessions" class="module-footer-link">
                <AppIcon name="calendar" :size="14" />
                <span>{{ t('mySquad.calendarFullBtn') }}</span>
                <AppIcon name="chevron-right" :size="14" />
              </RouterLink>
            </div>
          </section>
        </div>

        <!-- PLAYER DETAIL MODAL / BOTTOM SHEET (FROM SKI HILL ARENA) -->
        <div
          v-if="selectedArenaPlayer"
          class="arena-modal-backdrop"
          role="dialog"
          aria-modal="true"
          :aria-label="selectedArenaPlayer.name"
          @click.self="closeArenaPlayerModal"
        >
          <div class="arena-modal-sheet">
            <div class="ams-handle" aria-hidden="true"></div>
            <div class="ams-head">
              <div class="ams-identity">
                <CountryFlag v-if="selectedArenaPlayer.country" :code="selectedArenaPlayer.country" size="md" />
                <div>
                  <h3 class="ams-name">{{ selectedArenaPlayer.name }}</h3>
                  <div class="ams-pills">
                    <span class="ams-role-pill" :class="selectedArenaPlayer.isStarter ? 'role-starter' : 'role-bench'">
                      {{ selectedArenaPlayer.isStarter ? t('mySquad.modalRoleStarter') : t('mySquad.modalRoleBench') }}
                    </span>
                    <span v-if="selectedArenaPlayer.isCaptain" class="captain-badge" :title="t('mySquad.captainTitle')">
                      {{ t('mySquad.captainShort') }}
                    </span>
                    <span class="status-pill" :class="`st-${selectedArenaPlayer.readinessStatus}`">
                      {{ getStatusLabel(selectedArenaPlayer.readinessStatus) }}
                    </span>
                    <span
                      v-if="selectedArenaPlayer.disciplineCard?.card"
                      class="card-pill"
                      :class="`cp-${selectedArenaPlayer.disciplineCard.card}`"
                      :title="getDisciplineCardTitle(selectedArenaPlayer.disciplineCard)"
                    >
                      <span class="at-card-icon" :class="`card-${selectedArenaPlayer.disciplineCard.card}`"></span>
                      {{ selectedArenaPlayer.disciplineCard.card === 'red' ? t('form.cardRed') : t('form.cardYellow') }}
                    </span>
                    <span
                      v-if="selectedArenaPlayer.badge === 'hot'"
                      class="signal-badge badge-hot"
                      :title="t('mySquad.badgeHotTitle')"
                    >
                      {{ t('mySquad.badgeHot') }}
                    </span>
                    <span
                      v-else-if="selectedArenaPlayer.badge === 'value'"
                      class="signal-badge badge-value"
                      :title="t('mySquad.badgeValueTitle')"
                    >
                      {{ t('mySquad.badgeValue') }}
                    </span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                class="ams-close-btn"
                :aria-label="t('common.close')"
                @click="closeArenaPlayerModal"
              >
                <AppIcon name="x" :size="18" />
              </button>
            </div>

            <div class="ams-stats-grid">
              <div class="ams-stat-box">
                <span class="ams-stat-lbl">
                  {{ isLiveSessionActive && selectedArenaPlayer.livePts != null ? t('mySquad.colLivePts') : t('mySquad.colWeekendPts') }}
                </span>
                <strong class="ams-stat-val tabular-nums">
                  {{ fmtPts(selectedArenaPlayer.displayPts) }} {{ t('common.ptsWc') }}
                </strong>
              </div>
              <div class="ams-stat-box">
                <span class="ams-stat-lbl">{{ t('mySquad.colPrice') }}</span>
                <div class="ams-price-wrap tabular-nums">
                  <strong class="ams-stat-val">{{ fmtPrice(selectedArenaPlayer.price) }}</strong>
                  <span
                    v-if="selectedArenaPlayer.priceDelta != null && selectedArenaPlayer.priceDelta !== 0"
                    class="pc-delta"
                    :class="selectedArenaPlayer.priceDelta > 0 ? 'delta-up' : 'delta-down'"
                  >
                    {{ fmtDelta(selectedArenaPlayer.priceDelta) }}
                  </span>
                </div>
              </div>
            </div>

            <div class="ams-form-row">
              <span class="ams-stat-lbl">{{ t('mySquad.colForm5') }}</span>
              <FormStrip
                v-if="buildFormStripItems(selectedArenaPlayer.recentForm, selectedArenaPlayer.recentRanks).length > 0"
                :items="buildFormStripItems(selectedArenaPlayer.recentForm, selectedArenaPlayer.recentRanks)"
                :max="5"
              />
              <span v-else class="pc-no-form">–</span>
            </div>

            <div
              v-if="selectedArenaPlayer.disciplineCard?.events?.length"
              class="ams-cards-box"
              :class="`cp-${selectedArenaPlayer.disciplineCard.card}`"
            >
              <span class="ams-stat-lbl">{{ t('mySquad.modalCardLabel') }}</span>
              <div class="ams-card-events">
                <span
                  v-for="(ev, idx) in selectedArenaPlayer.disciplineCard.events"
                  :key="idx"
                  class="ams-card-ev"
                >
                  {{ [ev.place, ev.date, ev.status].filter(Boolean).join(' · ') }}
                </span>
              </div>
            </div>

            <div class="ams-actions">
              <RouterLink
                v-if="selectedArenaPlayer.fis_code != null"
                :to="`/athletes/${selectedArenaPlayer.fis_code}`"
                class="ams-profile-btn"
                @click="closeArenaPlayerModal"
              >
                <AppIcon name="external-link" :size="15" />
                <span>{{ t('mySquad.openProfileBtn') }}</span>
              </RouterLink>
              <button type="button" class="ams-cancel-btn" @click="closeArenaPlayerModal">
                {{ t('common.close') }}
              </button>
            </div>
          </div>
        </div>
      </template>
    </template>
  </section>
</template>

<style scoped>
.my-squad-page {
  width: 100%;
  max-width: 100%;
  margin: 0 auto;
  padding: 4px 0 36px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  box-sizing: border-box;
}

.squad-loading-box {
  padding: 60px 16px;
  display: flex;
  justify-content: center;
}

.inline-alert {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 0.86rem;
  font-weight: 600;
}

.alert-warning {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}

/* --- CONNECT BANNER (no ESM linked) --- */
.connect-esm-banner {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-left: 4px solid var(--color-primary);
  border-radius: 14px;
  padding: 14px 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  box-shadow: var(--shadow-sm);
}

.connect-banner-copy {
  flex: 1 1 320px;
  min-width: 0;
}

.connect-banner-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
  color: var(--color-text);
  margin-bottom: 4px;
}

.connect-banner-title :deep(.app-icon) {
  color: var(--color-primary);
}

.connect-banner-copy p {
  margin: 0;
  font-size: 0.85rem;
  color: var(--color-text-secondary);
  line-height: 1.45;
}

.connect-banner-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.btn-connect-primary {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--color-primary);
  color: #ffffff;
  padding: 8px 14px;
  border-radius: 9px;
  font-size: 0.84rem;
  font-weight: 700;
  transition: background-color 0.16s ease;
}

.btn-connect-primary:hover {
  background: var(--color-primary-hover);
}

.squad-switcher-inline {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.squad-select {
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface-subtle);
  color: var(--color-text);
  font-size: 0.82rem;
  font-weight: 600;
}

/* --- EMPTY STATE --- */
.empty-squad-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 16px;
  padding: 40px 24px;
  text-align: center;
  max-width: 560px;
  margin: 12px auto;
  box-shadow: var(--shadow-sm);
}

.empty-icon-wrap {
  width: 56px;
  height: 56px;
  border-radius: 14px;
  margin: 0 auto 14px;
  background: var(--color-primary-soft);
  color: var(--color-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.empty-squad-card h1 {
  margin: 0 0 8px;
  font-size: 1.35rem;
}

.empty-squad-card p {
  margin: 0 0 22px;
  color: var(--color-text-secondary);
  font-size: 0.9rem;
}

.empty-actions {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 10px;
}

.btn-action-primary,
.btn-action-secondary {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 9px 16px;
  border-radius: 9px;
  font-size: 0.86rem;
  font-weight: 600;
}

.btn-action-primary {
  background: var(--color-primary);
  color: #ffffff;
}

.btn-action-secondary {
  background: var(--color-surface-subtle);
  color: var(--color-text);
  border: 1px solid var(--color-border-strong);
}

/* --- SLIM & SYMMETRIC HERO --- */
.squad-hero {
  background: var(--color-hero-bg);
  color: var(--color-hero-text);
  border: 1px solid var(--color-hero-border);
  border-radius: 14px;
  padding: 14px 18px;
  box-shadow: var(--shadow-elevated);
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.hero-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.hero-eyebrow-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.hero-eyebrow {
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-hero-muted);
}

.hero-source-pill {
  font-size: 0.64rem;
  font-weight: 700;
  padding: 1.5px 7px;
  border-radius: 999px;
  background: rgba(56, 189, 248, 0.16);
  border: 1px solid rgba(56, 189, 248, 0.32);
  color: #bae6fd;
}

.hero-live-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.64rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  padding: 1.5px 8px;
  border-radius: 999px;
  background: rgba(225, 29, 72, 0.22);
  border: 1px solid rgba(244, 63, 94, 0.5);
  color: #fecdd3;
}

.hero-refresh-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.64rem;
  font-weight: 700;
  padding: 1.5px 8px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.16);
  border: 1px solid rgba(148, 163, 184, 0.34);
  color: #e2e8f0;
}

.live-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-live);
  animation: livePulse 1.5s ease-in-out infinite;
}

@keyframes livePulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.4; transform: scale(0.82); }
}

.hero-top-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: nowrap;
}
.squad-hero .hero-squad-select {
  background: rgba(255, 255, 255, 0.08);
  color: #f8fafc;
  border: 1px solid var(--color-hero-border);
  border-radius: 8px;
  padding: 5px 8px;
  font-size: 0.74rem;
  font-weight: 600;
  max-width: 190px;
  min-width: 0;
  text-overflow: ellipsis;
  box-sizing: border-box;
}

.squad-hero .hero-squad-select option {
  background: #0f172a;
  color: #f8fafc;
}

.squad-hero .hero-sync-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  background: rgba(255, 255, 255, 0.09);
  color: #f8fafc;
  border: 1px solid var(--color-hero-border);
  border-radius: 8px;
  padding: 5px 9px;
  font-size: 0.72rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  box-sizing: border-box;
  transition: background-color 0.15s ease;
}

.hero-sync-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.17);
}

.hero-sync-btn:disabled {
  opacity: 0.65;
  cursor: wait;
}

.spinning {
  animation: spin 0.9s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.hero-main-grid {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.hero-identity {
  flex: 1 1 260px;
  min-width: 0;
}

.hero-team-title {
  margin: 0;
  font-size: clamp(1.22rem, 2.5vw, 1.65rem);
  font-weight: 800;
  letter-spacing: -0.025em;
  line-height: 1.12;
  color: #ffffff;
}

.hero-meta-line {
  margin-top: 5px;
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.hero-meta-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid var(--color-hero-border);
  font-size: 0.72rem;
  font-weight: 600;
  color: #e2e8f0;
}

.hero-meta-chip.chip-live {
  background: rgba(225, 29, 72, 0.16);
  border-color: rgba(244, 63, 94, 0.4);
  color: #fecdd3;
}

.hero-synced-text {
  font-size: 0.7rem;
  color: var(--color-hero-muted);
}

.hero-sync-msg {
  margin: 4px 0 0;
  font-size: 0.74rem;
  color: #7dd3fc;
}

/* Slim horizontal countdown */
.hero-countdown-box {
  background: rgba(15, 23, 42, 0.48);
  border: 1px solid var(--color-hero-border);
  border-radius: 10px;
  padding: 7px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.cd-top {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.cd-label {
  font-size: 0.62rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--color-hero-muted);
  font-weight: 700;
}

.cd-place {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.78rem;
  font-weight: 700;
  color: #f8fafc;
  white-space: nowrap;
}

.cd-digits {
  display: flex;
  align-items: baseline;
  gap: 6px;
  color: #38bdf8;
  font-size: 0.9rem;
  flex-shrink: 0;
}

.cd-unit strong {
  color: #ffffff;
  font-size: 1.06rem;
  margin-right: 1px;
}

/* Symmetric KPI Grid */
.hero-kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.hero-kpi-grid.kpi-cols-3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.hero-kpi-card {
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid var(--color-hero-border);
  border-radius: 10px;
  padding: 8px 11px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 2px;
  min-width: 0;
}

.hero-kpi-card.hk-highlight {
  background: rgba(14, 165, 233, 0.16);
  border-color: rgba(56, 189, 248, 0.42);
}

.hk-eyebrow {
  font-size: 0.64rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-hero-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hk-value-row {
  display: flex;
  align-items: baseline;
  gap: 5px;
  flex-wrap: wrap;
}

.hk-num {
  font-size: clamp(1.08rem, 2vw, 1.32rem);
  font-weight: 800;
  color: #ffffff;
  line-height: 1.1;
}

.hk-unit {
  font-size: 0.7rem;
  font-weight: 600;
  color: var(--color-hero-muted);
}

.hero-delta-pill {
  font-size: 0.66rem;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 999px;
}

.hd-up {
  background: rgba(34, 197, 94, 0.22);
  color: #86efac;
}

.hd-down {
  background: rgba(244, 63, 94, 0.22);
  color: #fda4af;
}

/* Symmetric Hero Quick Actions */
.hero-actions {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.hero-actions.actions-count-2 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.hero-actions.actions-count-1 {
  grid-template-columns: minmax(0, 1fr);
}

.hero-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 7px 10px;
  border-radius: 8px;
  font-size: 0.76rem;
  font-weight: 700;
  text-align: center;
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
  transition: transform 0.12s ease, background-color 0.15s ease;
}

.hero-cta span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}


.hero-cta:hover {
  transform: translateY(-1px);
}

.hero-cta-live {
  background: #e11d48;
  color: #ffffff;
}

.hero-cta-primary {
  background: #0ea5e9;
  color: #ffffff;
}

.hero-cta-ghost {
  background: rgba(255, 255, 255, 0.1);
  color: #f8fafc;
  border: 1px solid var(--color-hero-border);
}

/* --- ROSTER: „TWOJA ÓSEMKA” (FULL-WIDTH) --- */
.squad-section-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 14px;
  padding: 14px 16px;
  box-shadow: var(--shadow-sm);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.section-head-title {
  min-width: 0;
}

.section-head h2 {
  margin: 0;
  font-size: 1.12rem;
  font-weight: 800;
  color: var(--color-text);
  line-height: 1.2;
}

.section-sub {
  margin: 2px 0 0;
  font-size: 0.8rem;
  color: var(--color-text-muted);
}

.roster-head-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

/* Icon-only share button in top-right corner of squad section */
.rv-share-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border-radius: 9px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  cursor: pointer;
  flex-shrink: 0;
  transition: border-color 0.15s ease, color 0.15s ease, background-color 0.15s ease;
}

.rv-share-icon-btn:hover:not(:disabled) {
  border-color: var(--color-primary);
  color: var(--color-primary);
  background: var(--color-primary-soft);
}

.rv-share-icon-btn:disabled {
  opacity: 0.55;
  cursor: wait;
}

.png-export-toast {
  margin: 0;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--color-primary);
}

.roster-view-toggle {
  display: inline-flex;
  align-items: center;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  border-radius: 10px;
  padding: 3px;
  gap: 3px;
  flex-shrink: 0;
}

.rv-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--color-text-muted);
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.rv-btn.active {
  background: var(--color-surface);
  color: var(--color-primary);
  box-shadow: var(--shadow-sm);
}

/* --- FPL-STYLE NIGHT SKI HILL ARENA --- */
.hill-arena {
  position: relative;
  overflow: hidden;
  border-radius: 12px;
  background: linear-gradient(180deg, #071124 0%, #0d1d3a 52%, #11274a 100%);
  border: 1px solid rgba(56, 189, 248, 0.25);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), var(--shadow-md);
  color: #f8fafc;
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
  padding: 14px 14px 10px;
  display: flex;
  flex-direction: column;
  gap: 11px;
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
}

.az-sum {
  font-size: 0.78rem;
  font-weight: 800;
  color: #7dd3fc;
}

.arena-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.arena-tile {
  position: relative;
  appearance: none;
  border: 1px solid rgba(148, 163, 184, 0.24);
  border-radius: 12px;
  background: rgba(15, 23, 42, 0.66);
  backdrop-filter: blur(6px);
  padding: 8px 7px 7px;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 7px;
  color: #f8fafc;
  cursor: pointer;
  min-width: 0;
  text-align: center;
  transition: transform 0.14s ease, border-color 0.14s ease, background-color 0.14s ease;
}

.arena-tile:hover {
  transform: translateY(-2px);
  border-color: #38bdf8;
  background: rgba(15, 23, 42, 0.82);
}

.arena-tile.is-starter {
  border-top: 2px solid #38bdf8;
}

.arena-tile.is-bench {
  background: rgba(15, 23, 42, 0.45);
  border-color: rgba(148, 163, 184, 0.16);
}

.arena-tile.tile-injured {
  border-color: rgba(244, 63, 94, 0.55);
  background: rgba(127, 29, 29, 0.28);
}

.arena-tile.tile-warn {
  border-color: rgba(245, 158, 11, 0.5);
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

.at-status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}

.dot-active {
  background: #22c55e;
}

.dot-injured,
.dot-dsq {
  background: #f43f5e;
}

.dot-dns,
.dot-dnq {
  background: #f59e0b;
}

.at-cap-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #d97706;
  color: #ffffff;
  font-size: 0.62rem;
  font-weight: 900;
  flex-shrink: 0;
}

.at-card-icon {
  display: inline-block;
  width: 8px;
  height: 11px;
  border-radius: 1.5px;
  flex-shrink: 0;
  box-shadow: 0 1px 2px rgba(2, 6, 23, 0.45);
}

.at-card-icon.card-yellow {
  background: #facc15;
  border: 1px solid #ca8a04;
}

.at-card-icon.card-red {
  background: #ef4444;
  border: 1px solid #991b1b;
}

.card-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 0.66rem;
  font-weight: 700;
  border: 1px solid transparent;
}

.card-pill.cp-yellow {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border-color: var(--color-warning-border);
}

.card-pill.cp-red {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border-color: var(--color-danger-border);
}

.ams-cards-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid transparent;
}

.ams-cards-box.cp-yellow {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border-color: var(--color-warning-border);
}

.ams-cards-box.cp-red {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border-color: var(--color-danger-border);
}

.ams-card-events {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 0.78rem;
  font-weight: 600;
}

.at-bib-wrap {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 48px;
}

.arena-tile.is-bench .at-bib-wrap {
  opacity: 0.88;
}

.at-suit-svg {
  width: 58px;
  height: 48px;
  filter: drop-shadow(0 3px 6px rgba(2, 6, 23, 0.5));
}

.at-bib-initials {
  position: absolute;
  top: 61%;
  left: 50%;
  transform: translate(-50%, -50%);
  font-size: 0.72rem;
  font-weight: 900;
  letter-spacing: 0.03em;
  color: #0f172a;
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

.at-pts {
  font-weight: 800;
  color: #f8fafc;
}

.at-pts.is-live {
  color: #fda4af;
}

.at-price {
  font-weight: 600;
  color: #94a3b8;
  font-size: 0.64rem;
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
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.arena-hint {
  margin: 2px 0 0;
  text-align: center;
  font-size: 0.7rem;
  color: #94a3b8;
}

/* --- SLIM 2-LINE LIST VIEW --- */
.roster-block {
  border-radius: 12px;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
}

.starters-block {
  background: linear-gradient(180deg, rgba(2, 132, 199, 0.06) 0%, var(--color-surface-subtle) 100%);
  border-color: rgba(2, 132, 199, 0.24);
}

.bench-block {
  background: var(--color-surface-subtle);
}

.roster-block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
}

.rb-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 0.8rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text);
}

.rb-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.dot-starter {
  background: var(--color-primary);
}

.dot-bench {
  background: var(--color-text-muted);
}

.rb-sum {
  font-size: 0.82rem;
  font-weight: 800;
  color: var(--color-text-secondary);
}

.slim-players-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
}

.slim-player-row {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 10px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  transition: border-color 0.15s ease;
}

.slim-player-row:hover {
  border-color: var(--color-primary);
}

.starter-row {
  border-left: 3px solid var(--color-primary);
}

.bench-row {
  border-left: 3px solid var(--color-border-strong);
}

.slim-player-row.row-injured {
  border-color: var(--color-danger-border);
  border-left-color: var(--color-danger);
  background: linear-gradient(90deg, rgba(220, 38, 38, 0.05) 0%, var(--color-surface) 40%);
}

.spr-line-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.spr-identity {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1 1 auto;
}

.spr-name-link,
.spr-name-text {
  font-size: 0.84rem;
  font-weight: 700;
  color: var(--color-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.spr-name-link:hover {
  color: var(--color-primary);
  text-decoration: underline;
}

.spr-numbers {
  display: inline-flex;
  align-items: baseline;
  gap: 8px;
  flex-shrink: 0;
}

.spr-price-chip {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  font-size: 0.74rem;
  font-weight: 700;
  color: var(--color-text-muted);
  background: var(--color-surface-subtle);
  padding: 1px 6px;
  border-radius: 6px;
}

.spr-delta {
  font-size: 0.66rem;
  font-weight: 700;
}

.spr-pts {
  font-size: 0.94rem;
  font-weight: 800;
  color: var(--color-text);
  min-width: 44px;
  text-align: right;
}

.spr-pts.is-live {
  color: var(--color-live);
}

.spr-pts small {
  font-size: 0.64rem;
  font-weight: 600;
  color: var(--color-text-muted);
  margin-left: 1px;
}

.spr-line-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 5px;
  border-top: 1px solid var(--color-border-subtle);
}

.spr-tags {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  min-width: 0;
}

.spr-form {
  flex-shrink: 0;
}

.captain-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 17px;
  height: 17px;
  border-radius: 50%;
  background: var(--color-gold);
  color: #ffffff;
  font-size: 0.64rem;
  font-weight: 900;
  flex-shrink: 0;
}

.status-pill {
  font-size: 0.65rem;
  font-weight: 700;
  padding: 1.5px 6px;
  border-radius: 999px;
  border: 1px solid transparent;
}

.st-active {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border-color: var(--color-success-border);
}

.st-injured,
.st-dsq {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border-color: var(--color-danger-border);
}

.st-dns,
.st-dnq {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border-color: var(--color-warning-border);
}

.signal-badge {
  display: inline-flex;
  align-items: center;
  padding: 1.5px 6px;
  border-radius: 999px;
  font-size: 0.64rem;
  font-weight: 800;
  letter-spacing: 0.02em;
  border: 1px solid transparent;
}

.badge-hot {
  background: rgba(234, 88, 12, 0.14);
  color: #c2410c;
  border-color: rgba(234, 88, 12, 0.3);
}

.badge-value {
  background: var(--color-info-soft);
  color: var(--color-info-text);
  border-color: var(--color-info-border);
}

:global(:root[data-theme="dark"]) .badge-hot {
  background: rgba(251, 146, 60, 0.18);
  color: #fdba74;
  border-color: rgba(251, 146, 60, 0.35);
}

.pc-delta {
  font-size: 0.7rem;
  font-weight: 700;
}

.delta-up {
  color: var(--color-success);
}

.delta-down {
  color: var(--color-danger);
}

.pc-no-form {
  font-size: 0.76rem;
  color: var(--color-text-muted);
}

/* --- ARENA PLAYER MODAL / BOTTOM SHEET --- */
.arena-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  background: rgba(2, 6, 23, 0.65);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.arena-modal-sheet {
  width: 100%;
  max-width: 440px;
  background: var(--color-surface);
  color: var(--color-text);
  border: 1px solid var(--color-border);
  border-radius: 18px;
  padding: 16px 18px 18px;
  box-shadow: var(--shadow-elevated);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.ams-handle {
  display: none;
  width: 36px;
  height: 4px;
  border-radius: 999px;
  background: var(--color-border-strong);
  margin: -4px auto 2px;
}

.ams-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.ams-identity {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
}

.ams-name {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 800;
  color: var(--color-text);
  line-height: 1.2;
}

.ams-pills {
  margin-top: 6px;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ams-role-pill {
  font-size: 0.68rem;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 999px;
}

.role-starter {
  background: var(--color-primary-soft);
  color: var(--color-primary);
}

.role-bench {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
}

.ams-close-btn {
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  width: 32px;
  height: 32px;
  border-radius: 9px;
  cursor: pointer;
  flex-shrink: 0;
}

.ams-stats-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.ams-stat-box {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: 10px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.ams-stat-lbl {
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-muted);
}

.ams-stat-val {
  font-size: 1.05rem;
  font-weight: 800;
  color: var(--color-text);
}

.ams-price-wrap {
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
}

.ams-form-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: 10px;
}

.ams-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ams-profile-btn {
  flex: 1 1 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--color-accent);
  color: #ffffff;
  font-size: 0.86rem;
  font-weight: 700;
}

.ams-cancel-btn {
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.86rem;
  font-weight: 600;
  cursor: pointer;
}

/* --- ANALYTICS MODULES GRID --- */
.modules-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.module-span-2 {
  grid-column: span 2;
}

.module-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 14px;
  box-shadow: var(--shadow-sm);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.module-header-btn {
  width: 100%;
  background: transparent;
  border: none;
  padding: 13px 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  text-align: left;
  cursor: pointer;
  white-space: normal;
  color: var(--color-text);
}

.module-header-btn:hover {
  background: var(--color-surface-subtle);
}

.mh-copy {
  min-width: 0;
}

.mh-copy h3 {
  margin: 0;
  font-size: 0.98rem;
  font-weight: 800;
  color: var(--color-text);
}

.mh-copy p {
  margin: 2px 0 0;
  font-size: 0.77rem;
  color: var(--color-text-muted);
}

.module-chevron {
  font-size: 1rem;
  color: var(--color-text-muted);
  transition: transform 0.16s ease;
  flex-shrink: 0;
}

.module-chevron.open {
  transform: rotate(180deg);
}

.module-body {
  flex: 1 1 auto;
  padding: 12px 16px 15px;
  border-top: 1px solid var(--color-border-subtle);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.module-empty {
  margin: 0;
  font-size: 0.84rem;
  color: var(--color-text-muted);
}

.module-footer-link {
  margin-top: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--color-primary);
  align-self: flex-start;
}

.module-footer-link:hover {
  text-decoration: underline;
}

/* Optimal 4 */
.optimal-verdict {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  font-size: 0.83rem;
}

.optimal-verdict p {
  margin: 2px 0 0;
  font-size: 0.78rem;
}

.verdict-good {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
}

.verdict-swap {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}

.swap-list {
  margin: 4px 0 0;
  padding-left: 16px;
  font-size: 0.8rem;
}

.swap-action {
  font-weight: 700;
}

.swap-reason {
  opacity: 0.9;
}

.optimal-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.optimal-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 8px;
  background: var(--color-surface-subtle);
  font-size: 0.82rem;
  flex-wrap: wrap;
}

.opt-rank {
  width: 20px;
  height: 20px;
  border-radius: 6px;
  background: var(--color-primary-soft);
  color: var(--color-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 0.72rem;
  font-weight: 800;
}

.opt-name {
  font-weight: 700;
  color: var(--color-text);
}

.opt-from-bench {
  font-size: 0.68rem;
  font-weight: 700;
  color: var(--color-warning-text);
  background: var(--color-warning-soft);
  padding: 1px 6px;
  border-radius: 999px;
}

.opt-score {
  margin-left: auto;
  font-size: 0.74rem;
  color: var(--color-text-muted);
}

/* Transfers: Split Sprzedaż / Kupno */
.transfer-subblock {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 11px;
  border-radius: 10px;
  border: 1px solid var(--color-border-subtle);
  background: var(--color-surface-subtle);
}

.transfer-subblock.sell-block {
  border-left: 3px solid var(--color-danger);
}

.transfer-subblock.buy-block {
  border-left: 3px solid var(--color-success);
}

.tsb-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.transfer-scope-toggle {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border-radius: 999px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  gap: 2px;
}

.tst-btn {
  border: none;
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 0.7rem;
  font-weight: 700;
  padding: 3px 9px;
  border-radius: 999px;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
  white-space: nowrap;
}

.tst-btn:hover {
  color: var(--color-text-primary);
}

.tst-btn.active {
  background: var(--color-primary);
  color: #fff;
}

.tsb-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.7rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.pill-sell {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border: 1px solid var(--color-danger-border);
}

.pill-buy {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
}

.tsb-hint {
  font-size: 0.72rem;
  color: var(--color-text-muted);
  font-weight: 600;
}

.sell-candidates-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sell-cand-btn {
  width: 100%;
  appearance: none;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 9px;
  padding: 8px 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.sell-cand-btn:hover {
  border-color: var(--color-border-strong);
}

.sell-cand-btn.active {
  border-color: var(--color-danger);
  background: var(--color-danger-soft);
}

.scb-left {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}

.scb-name {
  font-size: 0.83rem;
  font-weight: 700;
  color: var(--color-text);
}

.scb-reason {
  font-size: 0.71rem;
  font-weight: 600;
  color: var(--color-text-muted);
}

.scb-reason.urgent {
  color: var(--color-danger-text);
}

.scb-price {
  font-size: 0.8rem;
  font-weight: 800;
  color: var(--color-text-secondary);
  flex-shrink: 0;
}

.replacements-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.replacement-row {
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: 9px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.rep-main {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.rep-name {
  font-size: 0.84rem;
  font-weight: 700;
  color: var(--color-text);
}

.rep-name:hover {
  color: var(--color-primary);
  text-decoration: underline;
}

.rep-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.rep-price {
  font-size: 0.8rem;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.rep-diff {
  font-size: 0.7rem;
  color: var(--color-text-muted);
}

/* Friends table */
.friends-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.84rem;
}

.friends-table th,
.friends-table td {
  padding: 9px 10px;
  border-bottom: 1px solid var(--color-border-subtle);
  text-align: left;
  white-space: nowrap;
}

.friends-table th {
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: uppercase;
  color: var(--color-text-muted);
  background: var(--color-surface-subtle);
}

.friends-table .num-col {
  text-align: right;
}

.friends-table tr.row-me {
  background: var(--color-primary-soft);
}

.fr-name-cell {
  display: flex;
  align-items: center;
  gap: 7px;
}

.me-tag {
  font-size: 0.65rem;
  font-weight: 800;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--color-primary);
  color: #ffffff;
}

.text-muted {
  color: var(--color-text-muted);
}

/* History */
.history-loading {
  padding: 24px 0;
  display: flex;
  justify-content: center;
}

.history-disclaimer {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.76rem;
  color: var(--color-text-muted);
  background: var(--color-surface-subtle);
  padding: 8px 10px;
  border-radius: 8px;
}

/* Calendar */
.calendar-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.cal-card {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-subtle);
  border-radius: 12px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cal-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.cal-place {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 0.92rem;
  color: var(--color-text);
}

.cal-tournament-pill {
  font-size: 0.64rem;
  font-weight: 800;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(217, 119, 6, 0.16);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}

.cal-details {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 0.8rem;
  color: var(--color-text-secondary);
}

.cal-hill {
  font-weight: 700;
  color: var(--color-primary);
}

.cal-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding-top: 8px;
  border-top: 1px solid var(--color-border);
}

.cal-deadline {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.72rem;
  color: var(--color-text-muted);
}

.cal-countdown {
  font-size: 0.74rem;
  font-weight: 800;
  color: var(--color-text);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  padding: 2px 8px;
  border-radius: 999px;
}

.cal-countdown.is-live {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border-color: var(--color-danger-border);
}

/* --- RESPONSIVE BREAKPOINTS --- */
@media (min-width: 768px) {
  .squad-hero {
    padding: 16px 20px;
    gap: 12px;
  }

  .hero-kpi-card {
    padding: 7px 12px;
    gap: 1px;
  }

  .hero-actions,
  .hero-actions.actions-count-2,
  .hero-actions.actions-count-1 {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
  }

  .hero-cta {
    flex: 0 0 auto;
    padding: 7px 14px;
    font-size: 0.78rem;
  }

  .hill-arena {
    max-width: 820px;
    width: 100%;
    margin: 0 auto;
  }

  .arena-layer {
    padding: 18px 20px 14px;
    gap: 14px;
  }

  .arena-row {
    gap: 14px;
  }

  .arena-tile {
    padding: 10px 8px 8px;
    gap: 8px;
  }

  .at-bib-wrap {
    height: 60px;
  }

  .at-suit-svg {
    width: 72px;
    height: 60px;
  }

  .at-bib-initials {
    font-size: 0.82rem;
  }

  .at-nameplate {
    padding: 4px 6px;
  }

  .at-name {
    font-size: 0.84rem;
  }

  .at-scorebar {
    padding: 4px 7px;
    font-size: 0.74rem;
  }

  .at-price {
    font-size: 0.7rem;
  }

  .modules-grid {
    align-items: stretch;
  }
}

@media (max-width: 1023px) {
  /* Break out of App.vue .app-content 12px side padding for full-width squad readability */
  .my-squad-page {
    margin: 0 -12px;
    width: calc(100% + 24px);
    max-width: none;
    padding: 0 8px 28px;
    gap: 10px;
  }
}

@media (max-width: 820px) {
  .modules-grid {
    grid-template-columns: 1fr;
  }
  .module-span-2 {
    grid-column: span 1;
  }
  .calendar-grid {
    grid-template-columns: 1fr;
  }
  .slim-players-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 640px) {
  .my-squad-page {
    padding: 0 4px 28px;
    gap: 9px;
  }
  .squad-hero {
    padding: 10px;
    gap: 8px;
    border-radius: 12px;
  }
  .hero-top-controls {
    width: 100%;
    gap: 6px;
  }
  .squad-hero .hero-squad-select {
    flex: 1 1 0;
    max-width: none;
    min-width: 0;
    font-size: 0.72rem;
    padding: 5px 6px;
  }
  .squad-hero .hero-sync-btn {
    font-size: 0.7rem;
    padding: 5px 8px;
  }
  .hero-identity {
    flex: 1 1 100%;
  }
  .hero-team-title {
    font-size: 1.15rem;
  }
  .hero-meta-chip {
    font-size: 0.68rem;
    padding: 2px 7px;
  }
  .hero-synced-text {
    font-size: 0.66rem;
  }
  .hero-countdown-box {
    width: 100%;
    padding: 6px 9px;
    gap: 8px;
    box-sizing: border-box;
  }
  .cd-place {
    font-size: 0.74rem;
  }
  .cd-digits {
    font-size: 0.82rem;
    gap: 4px;
  }
  .cd-unit strong {
    font-size: 0.96rem;
  }
  .hero-kpi-grid,
  .hero-kpi-grid.kpi-cols-3 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }
  .hero-kpi-card {
    padding: 7px 9px;
  }
  .hk-eyebrow {
    font-size: 0.6rem;
  }
  .hk-num {
    font-size: 1.05rem;
  }
  .hk-unit {
    font-size: 0.66rem;
  }
  .hero-actions {
    gap: 6px;
  }
  .hero-actions.actions-count-3 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .hero-actions.actions-count-3 > :first-child {
    grid-column: 1 / -1;
  }
  .hero-cta {
    padding: 7px 8px;
    font-size: 0.72rem;
    gap: 5px;
  }

  /* Edge-to-edge full width for squad section on mobile */
  .squad-section-card {
    margin: 0 -4px;
    width: calc(100% + 8px);
    box-sizing: border-box;
    border-radius: 0;
    border-left: none;
    border-right: none;
    padding: 10px 6px;
    gap: 9px;
  }
  .section-head {
    padding: 0 2px;
  }
  .section-head h2 {
    font-size: 1.02rem;
  }
  .section-sub {
    display: none;
  }
  .rv-btn {
    padding: 4px 8px;
    font-size: 0.74rem;
  }
  .rv-share-icon-btn {
    width: 32px;
    height: 32px;
  }
  .hill-arena {
    border-radius: 10px;
  }
  .arena-layer {
    padding: 10px 4px 8px;
    gap: 8px;
  }
  .arena-row {
    gap: 4px;
  }
  .arena-tile {
    padding: 6px 3px 5px;
    gap: 5px;
    border-radius: 9px;
  }
  .at-top {
    min-height: 15px;
  }
  .at-bib-wrap {
    height: 38px;
  }
  .at-suit-svg {
    width: 46px;
    height: 38px;
  }
  .at-bib-initials {
    font-size: 0.62rem;
  }
  .at-nameplate {
    padding: 2.5px 2px;
    border-radius: 5px;
  }
  .at-name {
    font-size: 0.64rem;
    letter-spacing: -0.02em;
  }
  .at-scorebar {
    padding: 2px 3px;
    font-size: 0.64rem;
  }
  .at-price {
    font-size: 0.58rem;
  }
  .roster-block {
    padding: 8px;
  }
  .slim-player-row {
    padding: 7px 8px;
    gap: 5px;
  }
  .spr-name-link,
  .spr-name-text {
    font-size: 0.8rem;
  }
  .spr-pts {
    font-size: 0.88rem;
    min-width: 38px;
  }
  .arena-modal-backdrop {
    align-items: flex-end;
    padding: 0;
  }
  .arena-modal-sheet {
    border-radius: 20px 20px 0 0;
    padding-bottom: calc(18px + env(safe-area-inset-bottom, 0px));
  }
  .ams-handle {
    display: block;
  }
}
</style>
