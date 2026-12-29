<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onUnmounted, watch } from 'vue'
import CountryFlag from '@/components/CountryFlag.vue'
import SkiLoader from '@/components/SkiLoader.vue'
import AppIcon from '@/components/AppIcon.vue'
import TcsKoModal, { type TcsKoTarget } from '@/components/TcsKoModal.vue'
import MediaStatsModal from '@/components/MediaStatsModal.vue'
import { api } from '@/api/client'
import { useAuth } from '@/stores/auth'
import { useI18n } from '@/i18n'
import { useAthletePackages } from '@/composables/useAthletePackages'

const props = withDefaults(
  defineProps<{
    sessionId?: string | null
    initialSession?: Record<string, any> | null
    embedded?: boolean
  }>(),
  {
    sessionId: null,
    initialSession: null,
    embedded: false,
  },
)

const emit = defineEmits<{
  (e: 'session-finished'): void
}>()

interface LiveJump {
  round?: number | string | null
  distance?: number | null
  distance_points?: number | null
  points?: number | null
  judge_points?: number | null
  judge_scores?: Array<number | null>
  rank?: number | null
  speed?: number | null
  wind?: number | null
  wind_comp?: number | null
  gate?: number | string | null
  gate_comp?: number | null
}

interface LiveJumperRef {
  bib?: number | null
  fis_code?: string | number | null
  name?: string | null
  country?: string | null
  price?: number | null
  rank?: number | null
  distance?: number | null
  distance_points?: number | null
  points?: number | null
  judge_points?: number | null
  judge_scores?: Array<number | null>
  speed?: number | null
  wind?: number | null
  wind_comp?: number | null
  gate?: number | string | null
  gate_comp?: number | null
  status?: string | null
}

interface LiveEntry {
  rank?: number | null
  r1_rank?: number | null
  rank_change?: number | null
  bib?: number | null
  start_order?: number | null
  fis_code?: string | number | null
  name: string
  country?: string | null
  price?: number | null
  jumps: LiveJump[]
  total_points?: number | null
  diff_points?: number | null
  competition_points?: number | null
  status?: string | null
  eliminated?: boolean
}

interface LiveAvailableSession {
  id: string
  event_place?: string | null
  title?: string | null
  session_type?: string | null
  date?: string | null
  time?: string | null
  training_date?: string | null
  training_time?: string | null
  trial_date?: string | null
  trial_time?: string | null
  codex?: string | number | null
  has_results?: boolean
  results_status?: string | null
}

interface LiveRaceInfo {
  discipline?: string | null
  mvalue?: number | null
  gender?: string | null
  team?: boolean
  judges?: any[]
}

interface LiveDocument {
  type: string
  url: string
}

interface LiveSessionSummary {
  id?: string | null
  event_id?: string | null
  event_place?: string | null
  event_country?: string | null
  category_code?: string | null
  title?: string | null
  session_type?: string | null
  type?: string | null
  hill_size?: number | null
  hill_type?: string | null
  season?: string | null
  date?: string | null
  time?: string | null
  training_date?: string | null
  training_time?: string | null
  trial_date?: string | null
  trial_time?: string | null
  codex?: string | number | null
  round_code?: string | null
  has_results?: boolean
  results_status?: string | null
  documents?: LiveDocument[]
  race_url?: string | null
  is_tcs_ko?: boolean
  tournament_tag?: string | null
  tournament_season?: string | null
}

interface LiveSnapshot {
  enabled: boolean
  state: 'LIVE' | 'STARTING_SOON' | 'FINISHED' | 'IDLE'
  session_id?: string | null
  codex?: string | number | null
  event_place?: string | null
  date?: string | null
  time?: string | null
  round_code?: string | null
  status_label?: string | null
  available_states?: any[]
  available_sessions?: LiveAvailableSession[]
  session_summary?: LiveSessionSummary | null
  messages: any[]
  current_jumper?: LiveJumperRef | null
  next_jumper?: LiveJumperRef | null
  start_light?: 'green' | 'yellow' | 'red' | null
  has_session_jumps?: boolean
  to_beat?: number | null
  startlist_count?: number
  raceinfo?: LiveRaceInfo | null
  entries: LiveEntry[]
  updated_at?: string | null
  source_used?: 'primary' | 'fallback' | 'none'
  can_finish?: boolean
  finish_block_reason?: string | null
}

interface LiveStatusPayload {
  enabled: boolean
  state: 'LIVE' | 'STARTING_SOON' | 'IDLE'
  pulse_level: 'strong' | 'soft' | 'none'
  active_session?: LiveSessionSummary | null
  next_session?: LiveSessionSummary | null
}

const POLL_INTERVAL_MS = 4000

const auth = useAuth()
const {
  t,
  bcp47Locale,
  formatSessionType,
  formatHillType,
  formatJumpersCount,
  formatCompetitionTitle,
  formatTournamentLabel,
} = useI18n()

const snapshot = ref<LiveSnapshot | null>(null)
const liveStatus = ref<LiveStatusPayload | null>(null)
const loading = ref(true)
const isRefreshing = ref(false)
const fetchError = ref('')
const autoRefresh = ref(true)
const lastClientUpdatedAt = ref<Date | null>(null)
const isTabVisible = ref(typeof document !== 'undefined' ? document.visibilityState === 'visible' : true)

// ADMIN ręczny codex + lekkie zwijane opcje
const codexPanelOpen = ref(false)
const codexInput = ref('')
const activeCodexOverride = ref<string | null>(null)
const optionsOpen = ref(false)
const menuTab = ref<'tools' | 'info' | 'judges'>('tools')
const showSquadTools = ref(false)

const openHamburgerTab = (tab: 'tools' | 'info' | 'judges') => {
  menuTab.value = tab
  optionsOpen.value = true
}

const toggleHamburgerMenu = () => {
  optionsOpen.value = !optionsOpen.value
  if (optionsOpen.value) {
    menuTab.value = 'tools'
  }
}

const nationsCount = computed<number>(() => {
  const set = new Set<string>()
  for (const e of liveEntries.value) {
    const c = String(e.country || '').trim().toUpperCase()
    if (c) set.add(c)
  }
  return set.size
})

const splitJumperName = (raw?: string | null): { surname: string; given: string } => {
  const full = String(raw || '').trim()
  if (!full) return { surname: '-', given: '' }
  const parts = full.split(/\s+/)
  if (parts.length <= 1) return { surname: full, given: '' }
  const upperParts: string[] = []
  let idx = 0
  while (idx < parts.length && parts[idx] && parts[idx] === parts[idx]!.toUpperCase() && /[A-ZĄĆĘŁŃÓŚŹŻÄÖÜ]/.test(parts[idx]!)) {
    upperParts.push(parts[idx]!)
    idx++
  }
  if (upperParts.length > 0 && idx < parts.length) {
    return { surname: upperParts.join(' '), given: parts.slice(idx).join(' ') }
  }
  return { surname: parts[0] || full, given: parts.slice(1).join(' ') }
}
const isFinishingSession = ref(false)
const finishMessage = ref('')
const confirmFinishOpen = ref(false)
const koModalTarget = ref<TcsKoTarget | null>(null)
const mediaStatsModal = ref<{ open: boolean; sessionId: string | null; place: string | null; fallbackUrl: string | null }>({
  open: false,
  sessionId: null,
  place: null,
  fallbackUrl: null,
})

// Tryby tabeli LIVE
type FisTab = 'ranking' | 'speed' | 'judges' | 'distance' | 'startlist'
const fisTab = ref<FisTab>('ranking')

// Dane wyników dla współdzielonego useAthletePackages
const liveEntries = computed<LiveEntry[]>(() => snapshot.value?.entries || [])
const hasCompetitionPoints = computed(() =>
  liveEntries.value.some((e) => Number(e.competition_points || 0) > 0),
)
const activeScoreUnit = computed(() =>
  hasCompetitionPoints.value ? t('common.ptsWc') : t('common.pts'),
)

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
  results: liveEntries,
  getPointsFromRow: (row: LiveEntry) => {
    if (hasCompetitionPoints.value) return Number(row?.competition_points) || 0
    return Number(row?.total_points) || 0
  },
})

let pollTimer: ReturnType<typeof setInterval> | null = null
let countdownTimer: ReturnType<typeof setInterval> | null = null
const countdownNow = ref<number>(Date.now())
let isUnmounted = false
let requestSeq = 0

const startCountdownTimer = () => {
  if (countdownTimer) return
  countdownTimer = setInterval(() => {
    countdownNow.value = Date.now()
  }, 1000)
}

const stopCountdownTimer = () => {
  if (countdownTimer) {
    clearInterval(countdownTimer)
    countdownTimer = null
  }
}

const parseWarsawDateTimeMs = (dateStr?: string | null, timeStr?: string | null): number | null => {
  const d = String(dateStr || '').trim().slice(0, 10)
  const tm = String(timeStr || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !tm) return null
  const [y, m, day] = d.split('-').map(Number)
  const hh = Number(tm[1])
  const mm = Number(tm[2])
  const ss = Number(tm[3] || 0)
  if (
    !Number.isFinite(y) ||
    !Number.isFinite(m) ||
    !Number.isFinite(day) ||
    !Number.isFinite(hh) ||
    !Number.isFinite(mm) ||
    !Number.isFinite(ss)
  ) {
    return null
  }
  const naiveUtc = Date.UTC(y!, m! - 1, day!, hh, mm, ss)
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Europe/Warsaw',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
    const parts = formatter.formatToParts(new Date(naiveUtc))
    const getPart = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0)
    const tzYear = getPart('year')
    const tzMonth = getPart('month')
    const tzDay = getPart('day')
    const tzHour = getPart('hour') === 24 ? 0 : getPart('hour')
    const tzMin = getPart('minute')
    const tzSec = getPart('second')
    const asUtc = Date.UTC(tzYear, tzMonth - 1, tzDay, tzHour, tzMin, tzSec)
    const offsetMs = asUtc - naiveUtc
    return naiveUtc - offsetMs
  } catch {
    return naiveUtc
  }
}

const formatCountdownRemaining = (targetMs: number | null, nowMs: number): string => {
  if (targetMs == null) return ''
  const diffSec = Math.floor((targetMs - nowMs) / 1000)
  if (diffSec <= 0) return t('live.countdownStarting')
  const days = Math.floor(diffSec / 86400)
  const hours = Math.floor((diffSec % 86400) / 3600)
  const mins = Math.floor((diffSec % 3600) / 60)
  const secs = diffSec % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  if (days > 0) {
    return `${days}${t('live.countdownDays')} ${pad(hours)}:${pad(mins)}:${pad(secs)}`
  }
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}`
}

const isValidDisplayCountry = (code?: string | null): boolean => {
  const norm = String(code || '').trim().toUpperCase()
  return Boolean(norm && norm !== 'FIS')
}

const isGenericTourPlace = (place?: string | null): boolean => {
  const norm = String(place || '').trim().toLowerCase()
  if (!norm) return true
  return /four hills tournament|vierschanzentournee|raw air|planica\s*7|willinger\s*5/i.test(norm)
}

const hillTypeLabel = (type?: string | null): string => (type ? formatHillType(type) : '')

const isCodexOverrideActive = computed(() =>
  Boolean(auth.isAdmin.value && activeCodexOverride.value),
)

const isLivePollingState = computed(() => {
  const st = snapshot.value?.state
  return st === 'LIVE' || st === 'STARTING_SOON'
})

const shouldPollNow = computed(
  () => autoRefresh.value && isTabVisible.value && isLivePollingState.value,
)

const stopPolling = () => {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

const syncPolling = () => {
  stopPolling()
  if (isUnmounted || !shouldPollNow.value) return
  pollTimer = setInterval(() => {
    if (!isUnmounted && shouldPollNow.value && !isRefreshing.value) {
      fetchLiveSnapshot({ silent: true })
    }
  }, POLL_INTERVAL_MS)
}

const buildLiveResultsEndpoint = (): string => {
  const params = new URLSearchParams()
  if (auth.isAdmin.value && activeCodexOverride.value) {
    params.set('codex_override', activeCodexOverride.value)
  } else if (props.sessionId) {
    params.set('session_id', String(props.sessionId))
  }
  const qs = params.toString()
  return qs ? `/stats/live-results?${qs}` : '/stats/live-results'
}

const allJumpersFinished = computed<boolean>(() => {
  const activeEntries = liveEntries.value.filter((e) => !e.eliminated)
  if (!hasSessionJumps.value || activeEntries.length === 0) return false
  if (snapshot.value?.state === 'FINISHED') return true
  if (snapshot.value?.next_jumper) return false
  const rc = String(snapshot.value?.round_code || '').trim().toLowerCase()
  if (rc === 'r1' || rc === '1') {
    const st = String(resolvedLiveSession.value?.session_type || '').toUpperCase()
    if (st === 'COMPETITION') return false
  }
  return activeEntries.every(
    (e) =>
      e.total_points != null ||
      ['DNS', 'DSQ', 'DNF', 'NPS', 'SCR'].includes(String(e.status || '').toUpperCase()),
  )
})

const canFinishLiveSession = computed<boolean>(() => {
  if (!auth.isAdmin.value || !snapshot.value) return false
  if (typeof snapshot.value.can_finish === 'boolean') {
    return snapshot.value.can_finish
  }
  return allJumpersFinished.value
})

const finishBlockedReason = computed<string>(() => {
  if (!snapshot.value || canFinishLiveSession.value) return ''
  if (snapshot.value.finish_block_reason) return snapshot.value.finish_block_reason
  if (liveEntries.value.length === 0) return t('live.finishBlockedNoStartlist')
  if (!hasSessionJumps.value) return t('live.finishBlockedNotStarted')
  return t('live.finishBlockedInProgress')
})

const openFinishConfirmModal = () => {
  if (!auth.isAdmin.value || !canFinishLiveSession.value || isFinishingSession.value) return
  confirmFinishOpen.value = true
}

const closeFinishConfirmModal = () => {
  if (isFinishingSession.value) return
  confirmFinishOpen.value = false
}

const handleFinishLiveSession = async () => {
  if (!auth.isAdmin.value || !canFinishLiveSession.value || isFinishingSession.value) return
  isFinishingSession.value = true
  finishMessage.value = ''
  try {
    const params = new URLSearchParams()
    if (snapshot.value?.session_id) params.set('session_id', snapshot.value.session_id)
    if (activeCodexOverride.value) params.set('codex_override', activeCodexOverride.value)
    const qs = params.toString()
    const res = await api.post<{ status?: string; saved?: boolean }>(
      qs ? `/stats/live-results/finish?${qs}` : '/stats/live-results/finish',
      {},
    )
    activeCodexOverride.value = null
    confirmFinishOpen.value = false
    if (res?.saved) {
      finishMessage.value = t('live.finishSuccess')
    } else if (res?.status === 'skipped_already_exists' || res?.status === 'skipped_official') {
      finishMessage.value = t('live.finishAlreadyExists')
    } else {
      finishMessage.value = t('live.finishDone')
    }
    // Wyczyść wyniki poprzedniej sesji od razu i przejdź w oczekiwanie na następną sesję z kalendarza FIS
    snapshot.value = null
    optionsOpen.value = false
    emit('session-finished')
    if (!props.embedded) {
      await fetchLiveStatus()
    }
    await fetchLiveSnapshot({ silent: false })
  } catch (e: any) {
    confirmFinishOpen.value = false
    fetchError.value = e?.message || t('live.finishError')
  } finally {
    isFinishingSession.value = false
  }
}

const fetchLiveStatus = async () => {
  try {
    const res = await api.get<LiveStatusPayload>('/stats/live-status')
    if (!isUnmounted) {
      liveStatus.value = res
    }
  } catch {
    // status pomocniczy dla stanu IDLE / STARTING_SOON
  }
}

const fetchLiveSnapshot = async (opts: { silent?: boolean } = {}) => {
  if (isUnmounted) return
  const seq = ++requestSeq
  if (!opts.silent) {
    if (!snapshot.value) loading.value = true
    isRefreshing.value = true
  } else {
    isRefreshing.value = true
  }
  try {
    const res = await api.get<LiveSnapshot>(buildLiveResultsEndpoint())
    if (isUnmounted || seq !== requestSeq) return
    snapshot.value = res
    fetchError.value = ''
    lastClientUpdatedAt.value = new Date()
    if (props.embedded && res.session_summary?.has_results) {
      emit('session-finished')
      return
    }
    if (!props.embedded && (res.state === 'IDLE' || !res.enabled || (!liveStatus.value && res.state === 'STARTING_SOON'))) {
      fetchLiveStatus()
    }
  } catch (e: any) {
    if (isUnmounted || seq !== requestSeq) return
    fetchError.value = e?.message || t('live.loadError')
  } finally {
    if (!isUnmounted && seq === requestSeq) {
      loading.value = false
      isRefreshing.value = false
      syncPolling()
    }
  }
}

const handleManualRefresh = () => {
  fetchLiveSnapshot({ silent: false })
  if (
    !snapshot.value ||
    snapshot.value.state === 'IDLE' ||
    snapshot.value.state === 'STARTING_SOON' ||
    !snapshot.value.enabled
  ) {
    fetchLiveStatus()
  }
}

const applyCodexOverride = () => {
  if (!auth.isAdmin.value) return
  const clean = codexInput.value.trim().replace(/[^0-9]/g, '')
  if (!clean) {
    activeCodexOverride.value = null
  } else {
    activeCodexOverride.value = clean
    codexInput.value = clean
  }
  fetchLiveSnapshot({ silent: false })
}

const resetCodexOverride = () => {
  codexInput.value = ''
  activeCodexOverride.value = null
  fetchLiveSnapshot({ silent: false })
}

const handleVisibilityChange = () => {
  if (typeof document === 'undefined') return
  const visible = document.visibilityState === 'visible'
  isTabVisible.value = visible
  if (visible && autoRefresh.value && isLivePollingState.value && !isRefreshing.value) {
    fetchLiveSnapshot({ silent: true })
  }
  syncPolling()
}

watch(autoRefresh, () => {
  syncPolling()
})

watch(isLivePollingState, () => {
  syncPolling()
})

// Formatowanie serii / stanu
const formattedRoundLabel = computed(() => {
  const code = String(snapshot.value?.round_code || '').trim().toLowerCase()
  const trainMatch = code.match(/^t([1-9])$/)
  if (trainMatch) return t('live.roundTraining', { n: trainMatch[1] || '1' })
  if (code === 'tr' || code === 'trial') return t('live.roundTrial')
  if (code === 'q' || code === 'q1' || code === 'qua' || code === 'qualification') {
    return t('live.roundQuali')
  }
  const compMatch = code.match(/^r([1-9])$/) || code.match(/^([1-9])$/)
  if (compMatch) return t('live.roundComp', { n: compMatch[1] || '1' })
  if (code === 'official' || code === 'final') return t('live.roundOfficial')
  if (snapshot.value?.status_label) return snapshot.value.status_label
  return code ? code.toUpperCase() : t('live.roundPending')
})

const stateBadgeLabel = computed(() => {
  const st = snapshot.value?.state
  if (st === 'LIVE') return t('live.stateLive')
  if (st === 'STARTING_SOON') return t('live.stateStartingSoon')
  if (st === 'FINISHED') return t('live.stateFinished')
  return t('live.stateIdle')
})

const lastUpdatedLabel = computed(() => {
  const raw = snapshot.value?.updated_at
  const dt = raw ? new Date(raw) : lastClientUpdatedAt.value
  if (!dt || Number.isNaN(dt.getTime())) return ''
  try {
    return dt.toLocaleTimeString(bcp47Locale.value, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  } catch {
    return dt.toISOString().slice(11, 19)
  }
})

const jumperCount = computed(() => {
  const sl = Number(snapshot.value?.startlist_count || 0)
  const en = liveEntries.value.length
  return Math.max(sl, en)
})

const maxRoundsCount = computed(() => {
  let maxR = 1
  for (const e of liveEntries.value) {
    if (Array.isArray(e.jumps) && e.jumps.length > maxR) {
      maxR = e.jumps.length
    }
  }
  return maxR
})

const initialSessionSummary = computed<LiveSessionSummary | null>(() => {
  const s = props.initialSession
  if (!s) return null
  const docs = Array.isArray(s.documents)
    ? s.documents
        .filter((d: any) => d && d.url)
        .slice(0, 6)
        .map((d: any) => ({ type: String(d.type || 'PDF'), url: String(d.url) }))
    : []
  return {
    id: String(s._id || s.id || ''),
    event_id: s.event_id || '',
    event_place: s.event_place || '',
    event_country: s.event_country || '',
    category_code: s.category_code || '',
    title: s.title || '',
    session_type: s.session_type || '',
    type: s.type || '',
    hill_size: s.hillSize ?? s.hill_size ?? null,
    hill_type: s.hillType || s.hill_type || '',
    season: s.season || '',
    date: String(s.date || '').slice(0, 10),
    time: s.time || '',
    codex: s.codex != null ? String(s.codex) : null,
    has_results: Boolean(
      s.has_results || (Array.isArray(s.results_data?.results) && s.results_data.results.length > 0),
    ),
    results_status: s.results_status || null,
    documents: docs,
    race_url: s.raceUrl || s.race_url || null,
    is_tcs_ko: Boolean(s.is_tcs_ko),
    tournament_tag: s.tournament_tag || null,
    tournament_season: s.tournament_season || null,
  }
})

const isIdleView = computed(() => {
  if (!snapshot.value) return true
  if (auth.isAdmin.value && activeCodexOverride.value) {
    return false
  }
  if (!snapshot.value.enabled) return true
  if (props.embedded && initialSessionSummary.value) {
    return false
  }
  return (
    snapshot.value.state === 'IDLE' &&
    liveEntries.value.length === 0 &&
    !snapshot.value.current_jumper &&
    !snapshot.value.next_jumper
  )
})

const upcomingSession = computed<LiveSessionSummary | null>(
  () => liveStatus.value?.active_session || liveStatus.value?.next_session || initialSessionSummary.value || null,
)

// Dopasowanie bogatszych metadanych z bazy (/stats/live-status lub /stats/live-results.session_summary)
const resolvedLiveSession = computed<LiveSessionSummary | null>(() => {
  if (isCodexOverrideActive.value) return null
  const snapSummary = snapshot.value?.session_summary || null
  const active = liveStatus.value?.active_session || null
  const next = liveStatus.value?.next_session || null
  const sid = snapshot.value?.session_id
    ? String(snapshot.value.session_id)
    : props.sessionId
      ? String(props.sessionId)
      : ''

  let primary: LiveSessionSummary | null = null
  if (snapSummary && (!sid || !snapSummary.id || String(snapSummary.id) === sid)) {
    primary = snapSummary
  } else if (initialSessionSummary.value) {
    primary = initialSessionSummary.value
  } else if (sid && active?.id && String(active.id) === sid) {
    primary = active
  } else if (sid && next?.id && String(next.id) === sid) {
    primary = next
  } else {
    primary = active || next
  }

  if (!primary) return null

  const fallbackPeer = primary === active ? next : active
  const primaryDate = String(primary.date || '').slice(0, 10)
  const peerDate = String(fallbackPeer?.date || '').slice(0, 10)
  const sameDayPeer = Boolean(fallbackPeer && primaryDate && peerDate && primaryDate === peerDate)

  return {
    ...primary,
    event_place:
      !isGenericTourPlace(primary.event_place)
        ? primary.event_place
        : sameDayPeer && !isGenericTourPlace(fallbackPeer?.event_place)
          ? fallbackPeer?.event_place
          : primary.event_place,
    event_country:
      isValidDisplayCountry(primary.event_country)
        ? primary.event_country
        : sameDayPeer && isValidDisplayCountry(fallbackPeer?.event_country)
          ? fallbackPeer?.event_country
          : primary.event_country,
    time: primary.time || (sameDayPeer ? fallbackPeer?.time : null) || null,
    hill_size: primary.hill_size ?? (sameDayPeer ? fallbackPeer?.hill_size : null) ?? null,
    hill_type: primary.hill_type || (sameDayPeer ? fallbackPeer?.hill_type : null) || null,
  }
})

const matchedAvailableSession = computed<LiveAvailableSession | null>(() => {
  const list = snapshot.value?.available_sessions || []
  if (list.length === 0) return null
  const sid = snapshot.value?.session_id ? String(snapshot.value.session_id) : ''
  if (sid) {
    const byId = list.find((s) => String(s.id) === sid)
    if (byId) return byId
  }
  return null
})

// Miejsce, flaga, data i godzina wyświetlane w topbarze oraz karcie oczekiwania (4A)
const displayEventPlace = computed<string>(() => {
  const snapPlace = String(snapshot.value?.event_place || '').trim()
  const dbPlace = String(resolvedLiveSession.value?.event_place || '').trim()
  if (isCodexOverrideActive.value) {
    return snapPlace || dbPlace || t('live.defaultTitle')
  }
  if (dbPlace && !isGenericTourPlace(dbPlace)) return dbPlace
  if (snapPlace && !isGenericTourPlace(snapPlace)) return snapPlace
  return dbPlace || snapPlace || t('live.defaultTitle')
})

const displayEventCountry = computed<string>(() => {
  if (isCodexOverrideActive.value) return ''
  const code = String(resolvedLiveSession.value?.event_country || '').trim().toUpperCase()
  return isValidDisplayCountry(code) ? code : ''
})

const displayEventDate = computed<string>(() => {
  if (isCodexOverrideActive.value) {
    return String(snapshot.value?.date || '').slice(0, 10)
  }
  return String(
    resolvedLiveSession.value?.date ||
    matchedAvailableSession.value?.date ||
    snapshot.value?.date ||
    '',
  ).slice(0, 10)
})

const displayEventTime = computed<string>(() => {
  if (isCodexOverrideActive.value) {
    return String(snapshot.value?.time || '').trim()
  }
  return String(
    resolvedLiveSession.value?.time ||
    matchedAvailableSession.value?.time ||
    snapshot.value?.time ||
    '',
  ).trim()
})

const resolvedTournamentLabel = computed<string>(() => {
  if (isCodexOverrideActive.value || !resolvedLiveSession.value) return ''
  return formatTournamentLabel(
    resolvedLiveSession.value.tournament_tag,
    resolvedLiveSession.value.tournament_season,
    resolvedLiveSession.value.category_code,
  )
})

const resolvedLocalizedTitle = computed<string>(() => {
  if (isCodexOverrideActive.value || !resolvedLiveSession.value) return ''
  return formatCompetitionTitle({
    sessionType: resolvedLiveSession.value.session_type,
    title: resolvedLiveSession.value.title,
    type: resolvedLiveSession.value.type,
    hillSize: resolvedLiveSession.value.hill_size,
    hillType: resolvedLiveSession.value.hill_type,
  })
})

const upcomingTournamentLabel = computed<string>(() => {
  if (!upcomingSession.value) return ''
  return formatTournamentLabel(
    upcomingSession.value.tournament_tag,
    upcomingSession.value.tournament_season,
    upcomingSession.value.category_code,
  )
})

const upcomingLocalizedTitle = computed<string>(() => {
  if (!upcomingSession.value) return ''
  return formatCompetitionTitle({
    sessionType: upcomingSession.value.session_type,
    title: upcomingSession.value.title,
    type: upcomingSession.value.type,
    hillSize: upcomingSession.value.hill_size,
    hillType: upcomingSession.value.hill_type,
  })
})

const formatShortDate = (iso?: string | null): string => {
  if (!iso) return ''
  const clean = String(iso).slice(0, 10)
  const parts = clean.split('-')
  if (parts.length !== 3) return clean
  return `${parts[2]}.${parts[1]}.${parts[0]}`
}

const upcomingSessionStartMs = computed<number | null>(() => {
  if (!upcomingSession.value) return null
  return parseWarsawDateTimeMs(upcomingSession.value.date, upcomingSession.value.time)
})

const upcomingPrelimInfo = computed(() => {
  const s = upcomingSession.value
  if (!s) return null
  if (s.training_time) {
    const ms = parseWarsawDateTimeMs(s.training_date || s.date, s.training_time)
    return { kind: 'training' as const, time: s.training_time, date: s.training_date || s.date, ms }
  }
  if (s.trial_time) {
    const ms = parseWarsawDateTimeMs(s.trial_date || s.date, s.trial_time)
    return { kind: 'trial' as const, time: s.trial_time, date: s.trial_date || s.date, ms }
  }
  return null
})

const upcomingPrelimHintLabel = computed<string>(() => {
  const s = upcomingSession.value
  if (!s || upcomingPrelimInfo.value) return ''
  const st = String(s.session_type || '').toUpperCase()
  if (st === 'QUA' || st === 'QUALIFICATION') return t('live.prelimTrainingNote')
  if (st === 'COMPETITION') return t('live.prelimTrialNote')
  return ''
})

const upcomingIsCountingToPrelim = computed<boolean>(() => {
  const pMs = upcomingPrelimInfo.value?.ms
  const mainMs = upcomingSessionStartMs.value
  return Boolean(pMs && pMs > countdownNow.value && (!mainMs || pMs < mainMs))
})

const upcomingCountdownText = computed<string>(() => {
  const targetMs = upcomingIsCountingToPrelim.value
    ? (upcomingPrelimInfo.value?.ms ?? null)
    : upcomingSessionStartMs.value
  return formatCountdownRemaining(targetMs, countdownNow.value)
})

const activeSessionStartMs = computed<number | null>(() => {
  if (!displayEventDate.value || !displayEventTime.value) return null
  return parseWarsawDateTimeMs(displayEventDate.value, displayEventTime.value)
})

const activePrelimInfo = computed(() => {
  const s = resolvedLiveSession.value
  if (!s) return null
  if (s.training_time) {
    const ms = parseWarsawDateTimeMs(s.training_date || displayEventDate.value, s.training_time)
    return { kind: 'training' as const, time: s.training_time, date: s.training_date || displayEventDate.value, ms }
  }
  if (s.trial_time) {
    const ms = parseWarsawDateTimeMs(s.trial_date || displayEventDate.value, s.trial_time)
    return { kind: 'trial' as const, time: s.trial_time, date: s.trial_date || displayEventDate.value, ms }
  }
  return null
})

const activeIsCountingToPrelim = computed<boolean>(() => {
  const pMs = activePrelimInfo.value?.ms
  const mainMs = activeSessionStartMs.value
  return Boolean(pMs && pMs > countdownNow.value && (!mainMs || pMs < mainMs))
})

const startingSoonCountdownText = computed<string>(() => {
  if (snapshot.value?.state !== 'STARTING_SOON') return ''
  const targetMs = activeIsCountingToPrelim.value
    ? (activePrelimInfo.value?.ms ?? null)
    : activeSessionStartMs.value
  return formatCountdownRemaining(targetMs, countdownNow.value)
})

// Kafelki odliczania w stylu DashboardView (2A)
const waitingHeroCountdown = computed(() => {
  const targetMs = activeIsCountingToPrelim.value
    ? (activePrelimInfo.value?.ms ?? null)
    : activeSessionStartMs.value
  if (targetMs == null) return null
  const diffMs = targetMs - countdownNow.value
  if (diffMs <= 0) {
    return {
      isStarting: true,
      days: 0,
      hours: '00',
      minutes: '00',
      seconds: '00',
    }
  }
  const totalSec = Math.floor(diffMs / 1000)
  const days = Math.floor(totalSec / 86400)
  const hours = Math.floor((totalSec % 86400) / 3600)
  const minutes = Math.floor((totalSec % 3600) / 60)
  const seconds = totalSec % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    isStarting: false,
    days,
    hours: pad(hours),
    minutes: pad(minutes),
    seconds: pad(seconds),
  }
})

// Karta oczekiwania HERO (1A): tylko gdy STARTING_SOON / LIVE (lub embedded IDLE dla danej sesji) oraz brak wpisów (0 skoczków)
const showWaitingHeroCard = computed<boolean>(() => {
  if (!snapshot.value || isIdleView.value) return false
  const st = snapshot.value.state
  const validWaitingState = st === 'STARTING_SOON' || st === 'LIVE' || (props.embedded && st === 'IDLE')
  if (!validWaitingState) return false
  return liveEntries.value.length === 0 && !lastJumpRef.value
})

const hasSavedSessionResults = computed<boolean>(() =>
  Boolean(
    resolvedLiveSession.value?.has_results ||
    matchedAvailableSession.value?.has_results,
  ),
)

const canOpenFullSessionDetails = computed<boolean>(() =>
  Boolean(!props.embedded && snapshot.value?.session_id && hasSavedSessionResults.value),
)

const canShowKoBtn = computed<boolean>(() =>
  Boolean(!props.embedded && !isCodexOverrideActive.value && resolvedLiveSession.value?.is_tcs_ko),
)

const sessionDocuments = computed<LiveDocument[]>(() => {
  if (props.embedded || isCodexOverrideActive.value) return []
  return resolvedLiveSession.value?.documents || []
})

const isMediaStatsDoc = (doc?: LiveDocument | null): boolean =>
  Boolean(doc && /media/i.test(String(doc.type || '')))

const openMediaStatsFromLive = (doc: LiveDocument) => {
  const sid = snapshot.value?.session_id || resolvedLiveSession.value?.id || props.sessionId || null
  if (!sid) return
  mediaStatsModal.value = {
    open: true,
    sessionId: String(sid),
    place: displayEventPlace.value || null,
    fallbackUrl: doc.url || null,
  }
}

const openKoModalFromLive = () => {
  const s = resolvedLiveSession.value
  if (!s) return
  koModalTarget.value = {
    place: s.event_place || displayEventPlace.value,
    country: s.event_country || displayEventCountry.value,
    date: s.date || displayEventDate.value,
    season: s.season || null,
    event_id: s.event_id || null,
  }
}

const formatSigned = (val?: number | null, digits = 1): string => {
  if (val == null || Number.isNaN(Number(val))) return ''
  const n = Number(val)
  const sign = n > 0 ? '+' : ''
  return `${sign}${n.toFixed(digits)}`
}

const formatNumber = (val?: number | null, digits = 1): string => {
  if (val == null || Number.isNaN(Number(val))) return ''
  return Number(val).toFixed(digits)
}

const latestMessages = computed(() => {
  const msgs = snapshot.value?.messages
  if (!Array.isArray(msgs)) return []
  return msgs
    .map((m, idx) => {
      if (typeof m === 'string') {
        const text = m.trim()
        return text ? { id: `m_${idx}`, time: '', text } : null
      }
      if (m && typeof m === 'object') {
        const text = String(m.text || m.message || m.msg || m.content || m.title || '').trim()
        const time = String(m.time || m.timestamp || m.created_at || '').trim()
        return text ? { id: `m_${idx}`, time, text } : null
      }
      return null
    })
    .filter((x): x is { id: string; time: string; text: string } => Boolean(x))
    .slice(-5)
    .reverse()
})

const hasAnyTelemetry = (jump?: LiveJump | LiveJumperRef | null): boolean => {
  if (!jump) return false
  return (
    jump.speed != null ||
    jump.wind != null ||
    jump.wind_comp != null ||
    jump.gate != null ||
    jump.gate_comp != null
  )
}

const formatPtsValue = (val: number): string => {
  if (hasCompetitionPoints.value) return String(Math.round(val))
  return Number.isInteger(val) ? String(val) : val.toFixed(1)
}

const mobileViewMode = ref<'cards' | 'table'>('cards')

// Oddzielne sesje weekendu (T1, T2, Próbna, QUA, Konkurs)
const availableSessions = computed<LiveAvailableSession[]>(() => snapshot.value?.available_sessions || [])

const formatSessionChipLabel = (s: LiveAvailableSession, idx: number): string => {
  const st = String(s.session_type || '').toUpperCase()
  const titleLow = String(s.title || '').toLowerCase()
  if (st === 'TRAINING') {
    const m = titleLow.match(/training\s*(\d+)/) || titleLow.match(/trening\s*(\d+)/)
    return m ? `T${m[1]}` : `${t('live.chipTraining')} ${idx + 1}`
  }
  if (st === 'TRIAL') return t('live.chipTrial')
  if (st === 'QUA' || st === 'QUALIFICATION') return t('live.chipQuali')
  if (st === 'COMPETITION') {
    return formatSessionType(st)
  }
  return s.title || formatSessionType(st)
}

// Czy w bieżącej sesji padł już jakikolwiek skok (blokuje pokazywanie starego skoku z poprzedniej sesji!)
const hasSessionJumps = computed<boolean>(() => {
  if (typeof snapshot.value?.has_session_jumps === 'boolean') {
    if (snapshot.value.has_session_jumps) return true
  }
  return liveEntries.value.some(
    (e) =>
      e.total_points != null ||
      (Array.isArray(e.jumps) && e.jumps.some((j) => j?.distance != null || j?.points != null)),
  )
})

const stickyLastJumpRef = ref<{ key: string; jumper: LiveJumperRef } | null>(null)

watch(
  [
    () => snapshot.value?.session_id,
    () => snapshot.value?.codex,
    () => snapshot.value?.round_code,
    () => snapshot.value?.current_jumper,
    () => hasSessionJumps.value,
  ],
  ([sid, codex, rCode, cur, hasJumps]) => {
    const sessKey = `${sid || ''}|${codex || ''}|${rCode || ''}`
    if (!hasJumps) {
      stickyLastJumpRef.value = null
      return
    }
    if (cur && (cur.distance != null || cur.points != null)) {
      stickyLastJumpRef.value = { key: sessKey, jumper: cur }
    } else if (stickyLastJumpRef.value && stickyLastJumpRef.value.key !== sessKey) {
      stickyLastJumpRef.value = null
    }
  },
  { immediate: true },
)

const activeJumpRef = computed<LiveJumperRef | null>(() => {
  if (!hasSessionJumps.value) return null
  const cur = snapshot.value?.current_jumper
  if (cur && cur.bib != null && cur.distance == null && cur.points == null) {
    return cur
  }
  return null
})

const activeJumpingBib = computed<number | null>(() => activeJumpRef.value?.bib ?? null)

const lastJumpRef = computed<LiveJumperRef | null>(() => {
  if (!hasSessionJumps.value) return null
  const cur = snapshot.value?.current_jumper
  if (cur && (cur.distance != null || cur.points != null)) {
    return cur
  }
  if (stickyLastJumpRef.value) {
    return stickyLastJumpRef.value.jumper
  }
  return cur || null
})

const nextJumpRef = computed<LiveJumperRef | null>(() => {
  if (snapshot.value?.next_jumper) return snapshot.value.next_jumper
  if (!hasSessionJumps.value && liveEntries.value.length > 0) {
    const firstScheduled = [...liveEntries.value]
      .filter((e) => !e.eliminated)
      .sort((a, b) => (a.start_order ?? a.bib ?? 9999) - (b.start_order ?? b.bib ?? 9999))[0]
    if (firstScheduled) {
      return {
        bib: firstScheduled.bib,
        fis_code: firstScheduled.fis_code,
        name: firstScheduled.name,
        country: firstScheduled.country,
        price: firstScheduled.price,
      }
    }
  }
  return null
})

const lastJumpedBib = computed<number | null>(() => lastJumpRef.value?.bib ?? null)

const isEntryOnBar = (entry: LiveEntry): boolean =>
  activeJumpingBib.value != null &&
  entry.bib === activeJumpingBib.value &&
  entry.status !== 'DNS' &&
  entry.status !== 'DSQ'

const isEntryNext = (entry: LiveEntry): boolean =>
  !isEntryOnBar(entry) &&
  nextJumpRef.value?.bib != null &&
  entry.bib === nextJumpRef.value.bib &&
  entry.total_points == null &&
  entry.status !== 'DNS' &&
  entry.status !== 'DSQ'

const isEntryFinished = (entry: LiveEntry): boolean =>
  fisTab.value === 'startlist' && entry.total_points != null && !entry.eliminated

const hasRound2RankChanges = computed<boolean>(() =>
  liveEntries.value.some((e) => typeof e.rank_change === 'number'),
)

const qualifiedCutoff = computed<number>(() => {
  const rc = String(snapshot.value?.round_code || '').trim().toLowerCase()
  const st = String(resolvedLiveSession.value?.session_type || '').trim().toUpperCase()
  if (['t1', 't2', 't3', 't4', 'tr', 'trial'].includes(rc) || st === 'TRAINING' || st === 'TRIAL') {
    return 0
  }
  if (['q', 'q1', 'qua', 'qualification'].includes(rc) || st === 'QUA' || st === 'QUALIFICATION') {
    const hs = Number(resolvedLiveSession.value?.hill_size || 0)
    return hs >= 185 ? 40 : 50
  }
  const isTeam = Boolean(
    snapshot.value?.raceinfo?.team || String(resolvedLiveSession.value?.type || '').toUpperCase() === 'TEAM',
  )
  if (isTeam) {
    const titleLow = String(resolvedLiveSession.value?.title || snapshot.value?.raceinfo?.discipline || '').toLowerCase()
    return /super|duet|pair/.test(titleLow) ? 12 : 8
  }
  return 30
})

const isEntryQualified = (entry: LiveEntry): boolean => {
  if (entry.eliminated) return false
  const cutoff = qualifiedCutoff.value
  if (cutoff <= 0) return false
  return typeof entry.rank === 'number' && entry.rank > 0 && entry.rank <= cutoff
}

const formatRankChangeText = (rc?: number | null): string => {
  if (typeof rc !== 'number') return ''
  if (rc > 0) return `▲${rc}`
  if (rc < 0) return `▼${Math.abs(rc)}`
  return '▸0'
}

const getLatestJump = (entry: LiveEntry): LiveJump | null => {
  if (!Array.isArray(entry.jumps) || entry.jumps.length === 0) return null
  for (let i = entry.jumps.length - 1; i >= 0; i--) {
    const j = entry.jumps[i]
    if (j && (j.distance != null || j.points != null || j.speed != null)) return j
  }
  return entry.jumps[0] ?? null
}

// Które noty sędziowskie są odrzucone (najniższa i najwyższa — standard FIS)
const getDroppedJudgeIndexes = (scores?: Array<number | null>): Set<number> => {
  const dropped = new Set<number>()
  if (!Array.isArray(scores)) return dropped
  const valid = scores
    .map((val, idx) => ({ val, idx }))
    .filter((x): x is { val: number; idx: number } => typeof x.val === 'number' && !Number.isNaN(x.val))
  if (valid.length < 3) return dropped
  let minItem = valid[0]!
  let maxItem = valid[0]!
  for (const item of valid) {
    if (item.val < minItem.val) minItem = item
    if (item.val > maxItem.val) maxItem = item
  }
  dropped.add(minItem.idx)
  if (maxItem.idx !== minItem.idx) dropped.add(maxItem.idx)
  return dropped
}

const lastJumpDroppedJudges = computed(() => getDroppedJudgeIndexes(lastJumpRef.value?.judge_scores))

const hasJudgesColumn = computed(() =>
  liveEntries.value.some((e) => {
    const lj = getLatestJump(e)
    return Boolean(lj && (lj.judge_points != null || (lj.judge_scores?.length || 0) > 0))
  }),
)

const leaderPoints = computed<number | null>(() => {
  let maxP: number | null = null
  for (const e of liveEntries.value) {
    if (typeof e.total_points === 'number') {
      if (maxP == null || e.total_points > maxP) maxP = e.total_points
    }
  }
  return maxP
})

const getEntryDiff = (e: LiveEntry): number | null => {
  if (typeof e.diff_points === 'number') return e.diff_points
  if (typeof e.total_points === 'number' && leaderPoints.value != null) {
    return e.total_points - leaderPoints.value
  }
  return null
}

const formatCombinedWGComp = (ref?: LiveJumperRef | LiveJump | null): string => {
  if (!ref) return '—'
  const w = ref.wind_comp != null ? formatSigned(ref.wind_comp, 1) : '—'
  const g = ref.gate_comp != null ? formatSigned(ref.gate_comp, 1) : '—'
  if (w === '—' && g === '—') return '—'
  return `${w}/${g}`
}

const displayedEntries = computed<LiveEntry[]>(() => {
  const list = [...liveEntries.value]
  if (fisTab.value === 'startlist') {
    return list.sort(
      (a, b) =>
        Number(Boolean(a.eliminated)) - Number(Boolean(b.eliminated)) ||
        (a.start_order ?? a.bib ?? 9999) - (b.start_order ?? b.bib ?? 9999),
    )
  }
  if (fisTab.value === 'speed') {
    return list.sort((a, b) => {
      const elimDiff = Number(Boolean(a.eliminated)) - Number(Boolean(b.eliminated))
      if (elimDiff !== 0) return elimDiff
      const sa = getLatestJump(a)?.speed ?? -1
      const sb = getLatestJump(b)?.speed ?? -1
      return sb - sa || (a.rank ?? 9999) - (b.rank ?? 9999)
    })
  }
  if (fisTab.value === 'judges') {
    return list.sort((a, b) => {
      const elimDiff = Number(Boolean(a.eliminated)) - Number(Boolean(b.eliminated))
      if (elimDiff !== 0) return elimDiff
      const ja = getLatestJump(a)?.judge_points ?? -1
      const jb = getLatestJump(b)?.judge_points ?? -1
      return jb - ja || (a.rank ?? 9999) - (b.rank ?? 9999)
    })
  }
  if (fisTab.value === 'distance') {
    return list.sort((a, b) => {
      const elimDiff = Number(Boolean(a.eliminated)) - Number(Boolean(b.eliminated))
      if (elimDiff !== 0) return elimDiff
      const da = getLatestJump(a)?.distance ?? -1
      const db = getLatestJump(b)?.distance ?? -1
      return db - da || (a.rank ?? 9999) - (b.rank ?? 9999)
    })
  }
  return list
})

const openComparisonDrawer = async () => {
  showSquadTools.value = true
  showPackageDrawer.value = true
  await nextTick()
  const drawerEl = document.getElementById('live-squad-drawer')
  if (drawerEl) {
    drawerEl.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
}

watch(
  () => props.sessionId,
  (nextSid, prevSid) => {
    if (nextSid !== prevSid && !isUnmounted) {
      snapshot.value = null
      fetchLiveSnapshot({ silent: false })
    }
  },
)

onMounted(() => {
  initPackages()
  startCountdownTimer()
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange)
  }
  if (!props.embedded) {
    fetchLiveStatus()
  }
  fetchLiveSnapshot({ silent: false })
})

onUnmounted(() => {
  isUnmounted = true
  stopPolling()
  stopCountdownTimer()
  cleanupPackages()
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', handleVisibilityChange)
  }
})
</script>

<template>
  <div class="live-page" :class="{ 'has-floating-bar': selectedAthletes.length > 0 }">
    <div v-if="fetchError" class="live-error-banner">
      <span>⚠️ {{ fetchError }}</span>
      <button type="button" class="btn-retry-inline" @click="handleManualRefresh">
        {{ t('common.retry') }}
      </button>
    </div>

    <SkiLoader v-if="loading">{{ t('live.loading') }}</SkiLoader>

    <!-- STAN IDLE / BRAK TRANSMISJI -->
    <section v-else-if="isIdleView" class="live-idle-card">
      <div class="idle-top-bar">
        <div class="live-state-pill" :class="`st-${(snapshot?.state || 'IDLE').toLowerCase()}`">
          <span class="state-dot"></span>
          <span>{{ stateBadgeLabel }}</span>
        </div>
        <div class="live-topbar-controls">
          <button
            type="button"
            class="btn-live-icon"
            :disabled="isRefreshing"
            :title="t('live.refreshNow')"
            :aria-label="t('live.refreshNow')"
            @click="handleManualRefresh"
          >
            <span :class="{ spin: isRefreshing }" aria-hidden="true">↻</span>
          </button>
          <button
            type="button"
            class="btn-live-icon"
            :class="{ active: !autoRefresh }"
            :title="autoRefresh ? t('live.pauseAutoRefresh') : t('live.resumeAutoRefresh')"
            :aria-label="autoRefresh ? t('live.pauseAutoRefresh') : t('live.resumeAutoRefresh')"
            @click="autoRefresh = !autoRefresh"
          >
            <span aria-hidden="true">{{ autoRefresh ? '⏸' : '▶' }}</span>
          </button>
          <button
            type="button"
            class="btn-live-burger"
            :class="{ open: optionsOpen }"
            :aria-expanded="optionsOpen"
            :title="t('live.menuBtnTitle')"
            :aria-label="t('live.menuBtnTitle')"
            @click="toggleHamburgerMenu"
          >
            <span aria-hidden="true">{{ optionsOpen ? '✕' : '☰' }}</span>
          </button>
        </div>
      </div>

      <!-- ZWINIĘTY PANEL MENU HAMBURGER (IDLE) -->
      <div v-if="optionsOpen" class="live-options-drawer in-panel">
        <div class="lo-row">
          <label class="auto-refresh-toggle">
            <input type="checkbox" v-model="autoRefresh" />
            <span class="toggle-track" aria-hidden="true">
              <span class="toggle-thumb"></span>
            </span>
            <span class="toggle-text">{{ t('live.autoRefresh') }}</span>
          </label>
          <RouterLink to="/sessions" class="lo-chip-link">
            {{ t('live.goToSessions') }}
          </RouterLink>
        </div>
        <div v-if="lastUpdatedLabel" class="lo-meta">
          <span class="live-updated-label">
            {{ t('live.lastUpdated', { time: lastUpdatedLabel }) }}
          </span>
        </div>
        <details v-if="auth.isAdmin.value" class="admin-codex-box nested" :open="codexPanelOpen || Boolean(activeCodexOverride)">
          <summary @click.prevent="codexPanelOpen = !codexPanelOpen">
            <span>🛠️ {{ t('live.adminCodexTitle') }}</span>
            <span v-if="activeCodexOverride" class="codex-active-tag">
              {{ t('live.adminCodexActive', { codex: activeCodexOverride }) }}
            </span>
          </summary>
          <form class="admin-codex-form" @submit.prevent="applyCodexOverride">
            <input
              v-model="codexInput"
              type="text"
              inputmode="numeric"
              class="codex-input"
              :placeholder="t('live.adminCodexPh')"
            />
            <button type="submit" class="btn-codex-apply">{{ t('live.adminCodexApply') }}</button>
            <button
              v-if="activeCodexOverride"
              type="button"
              class="btn-codex-reset"
              @click="resetCodexOverride"
            >
              {{ t('live.adminCodexReset') }}
            </button>
          </form>
        </details>
      </div>

      <div class="idle-icon" aria-hidden="true">📡</div>
      <h2>{{ snapshot && !snapshot.enabled ? t('live.disabledTitle') : t('live.idleTitle') }}</h2>
      <p class="idle-sub">
        {{ snapshot && !snapshot.enabled ? t('live.disabledSub') : t('live.idleSub') }}
      </p>

      <div v-if="upcomingSession" class="idle-next-event">
        <span class="idle-next-eyebrow">{{ t('live.nextEventLabel') }}</span>
        <span v-if="upcomingTournamentLabel" class="idle-tour-label">
          {{ upcomingTournamentLabel }}
        </span>
        <div class="idle-next-main">
          <div class="idle-place-row">
            <CountryFlag
              v-if="isValidDisplayCountry(upcomingSession.event_country)"
              :code="upcomingSession.event_country"
              size="sm"
            />
            <strong>{{ upcomingSession.event_place || t('common.noPlace') }}</strong>
            <span v-if="upcomingSession.category_code" class="idle-cat-chip">
              {{ upcomingSession.category_code }}
            </span>
          </div>
          <span v-if="upcomingLocalizedTitle" class="idle-next-title">{{ upcomingLocalizedTitle }}</span>
        </div>
        <div
          v-if="upcomingSession.date || upcomingSession.time || upcomingPrelimInfo || upcomingPrelimHintLabel"
          class="idle-next-meta"
          :class="{ 'is-pair': Boolean(upcomingSession.date && upcomingSession.time) }"
        >
          <span v-if="upcomingSession.date" class="idle-meta-chip tabular-nums">
            📅 {{ formatShortDate(upcomingSession.date) }}
          </span>
          <span v-if="upcomingPrelimInfo" class="idle-meta-chip is-trial tabular-nums">
            🎯
            {{
              upcomingPrelimInfo.kind === 'training'
                ? t('live.trainingTimeChip', { time: upcomingPrelimInfo.time })
                : t('live.trialTimeChip', { time: upcomingPrelimInfo.time })
            }}
          </span>
          <span v-else-if="upcomingPrelimHintLabel" class="idle-meta-chip is-prelim-note">
            ℹ️ {{ upcomingPrelimHintLabel }}
          </span>
          <span v-if="upcomingSession.time" class="idle-meta-chip tabular-nums">
            🕒 {{ upcomingSession.time }}
          </span>
        </div>
        <div v-if="upcomingCountdownText" class="idle-countdown-box">
          <span class="idle-countdown-label">
            {{
              upcomingIsCountingToPrelim
                ? upcomingPrelimInfo?.kind === 'training'
                  ? t('live.countdownToTraining')
                  : t('live.countdownToTrial')
                : t('live.countdownLabel')
            }}
          </span>
          <strong class="idle-countdown-value font-mono">{{ upcomingCountdownText }}</strong>
        </div>
      </div>

      <div class="idle-actions">
        <RouterLink to="/sessions" class="btn-idle-primary">
          {{ t('live.goToSessions') }}
        </RouterLink>
        <button type="button" class="btn-idle-secondary" @click="handleManualRefresh">
          {{ t('live.refreshNow') }}
        </button>
      </div>
    </section>

    <!-- AKTYWNY WIDOK LIVE / STARTING_SOON / FINISHED -->
    <template v-else-if="snapshot">
      <div v-if="finishMessage" class="live-finish-banner">
        ✓ {{ finishMessage }}
      </div>

      <div v-if="auth.isAdmin.value && canFinishLiveSession" class="live-finish-cta">
        <span>{{ t('live.allJumpedHint') }}</span>
        <button
          type="button"
          class="lo-chip-btn finish"
          :disabled="isFinishingSession"
          @click="openFinishConfirmModal"
        >
          {{ isFinishingSession ? t('common.saving') : t('live.finishSessionBtn') }}
        </button>
      </div>

      <!-- ZJEDNOCZONA KARTA OCZEKIWANIA HERO (status + kontrolki + zawody + zegar w 1 panelu) -->
      <section
        v-if="showWaitingHeroCard"
        class="live-waiting-hero"
        role="region"
        :aria-label="t('dash.ariaNextComp')"
      >
        <div class="lwh-top-row">
          <div class="lwh-top-left">
            <div class="live-state-pill" :class="`st-${(snapshot?.state || 'IDLE').toLowerCase()}`">
              <span class="state-dot" :class="{ pulsing: snapshot?.state === 'LIVE' }"></span>
              <span>{{ stateBadgeLabel }}</span>
            </div>
            <span class="lwh-eyebrow">{{ t('dash.nextCompEyebrow') }}</span>
            <span
              v-if="resolvedLiveSession?.hill_size"
              class="lwh-hill-pill tabular-nums"
            >
              <AppIcon name="mountain" :size="13" />
              <span>
                HS {{ resolvedLiveSession.hill_size }}
                <template v-if="hillTypeLabel(resolvedLiveSession.hill_type)">
                  · {{ hillTypeLabel(resolvedLiveSession.hill_type) }}
                </template>
              </span>
            </span>
          </div>

          <div class="live-topbar-controls">
            <button
              type="button"
              class="btn-live-icon is-hero"
              :disabled="isRefreshing"
              :title="t('live.refreshNow')"
              :aria-label="t('live.refreshNow')"
              @click="handleManualRefresh"
            >
              <span :class="{ spin: isRefreshing }" aria-hidden="true">↻</span>
            </button>
            <button
              type="button"
              class="btn-live-icon is-hero"
              :class="{ active: !autoRefresh }"
              :title="autoRefresh ? t('live.pauseAutoRefresh') : t('live.resumeAutoRefresh')"
              :aria-label="autoRefresh ? t('live.pauseAutoRefresh') : t('live.resumeAutoRefresh')"
              @click="autoRefresh = !autoRefresh"
            >
              <span aria-hidden="true">{{ autoRefresh ? '⏸' : '▶' }}</span>
            </button>
            <button
              type="button"
              class="btn-live-burger is-hero"
              :class="{ open: optionsOpen }"
              :aria-expanded="optionsOpen"
              :title="t('live.menuBtnTitle')"
              :aria-label="t('live.menuBtnTitle')"
              @click="toggleHamburgerMenu"
            >
              <span aria-hidden="true">{{ optionsOpen ? '✕' : '☰' }}</span>
            </button>
          </div>
        </div>

        <div v-if="optionsOpen" class="live-options-drawer live-menu-panel in-hero">
          <div class="lm-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              class="lm-tab"
              :class="{ active: menuTab === 'tools' }"
              @click="menuTab = 'tools'"
            >
              {{ t('live.menuTabTools') }}
            </button>
            <button
              type="button"
              role="tab"
              class="lm-tab"
              :class="{ active: menuTab === 'info' }"
              @click="menuTab = 'info'"
            >
              {{ t('live.menuTabInfo') }}
            </button>
            <button
              type="button"
              role="tab"
              class="lm-tab"
              :class="{ active: menuTab === 'judges' }"
              @click="menuTab = 'judges'"
            >
              {{ t('live.menuTabJudges') }}
              <span v-if="latestMessages.length > 0" class="lm-badge">{{ latestMessages.length }}</span>
            </button>
          </div>

          <template v-if="menuTab === 'tools'">
          <div class="lo-row">
            <label class="auto-refresh-toggle">
              <input type="checkbox" v-model="autoRefresh" />
              <span class="toggle-track" aria-hidden="true">
                <span class="toggle-thumb"></span>
              </span>
              <span class="toggle-text">{{ t('live.autoRefresh') }}</span>
            </label>

            <button
              type="button"
              class="lo-chip-btn"
              :class="{ active: showSquadTools }"
              @click="showSquadTools = !showSquadTools"
            >
              {{ t('live.squadToolsBtn') }} ({{ selectedAthletes.length }}/8)
            </button>

            <button
              v-if="auth.isAdmin.value"
              type="button"
              class="lo-chip-btn finish"
              :disabled="isFinishingSession || !canFinishLiveSession"
              :title="finishBlockedReason || t('live.finishSessionBtn')"
              @click="openFinishConfirmModal"
            >
              {{ isFinishingSession ? t('common.saving') : t('live.finishSessionBtn') }}
            </button>

            <button
              v-if="canShowKoBtn"
              type="button"
              class="lo-chip-btn"
              :title="t('sessions.koBtnTitle')"
              @click="openKoModalFromLive"
            >
              ⚔️ {{ t('sessions.koBtnLabel') }}
            </button>

            <template v-for="doc in sessionDocuments.slice(0, 4)" :key="doc.url">
              <button
                v-if="isMediaStatsDoc(doc)"
                type="button"
                class="lo-chip-btn trivia"
                @click="openMediaStatsFromLive(doc)"
              >
                ✨ {{ t('mediaStats.btnLabel') }}
              </button>
              <a
                v-else
                :href="doc.url"
                target="_blank"
                rel="noopener noreferrer"
                class="lo-chip-link"
              >
                📄 {{ doc.type }} ↗
              </a>
            </template>

            <RouterLink
              v-if="canOpenFullSessionDetails"
              :to="`/sessions/${snapshot.session_id}`"
              class="lo-chip-link"
            >
              {{ t('live.openSessionDetails') }}
            </RouterLink>
            <RouterLink v-if="!props.embedded" to="/sessions" class="lo-chip-link">
              {{ t('live.goToSessions') }}
            </RouterLink>
          </div>

          <div class="lo-meta">
            <span v-if="lastUpdatedLabel" class="live-updated-label">
              {{ t('live.lastUpdated', { time: lastUpdatedLabel }) }}
            </span>
            <span v-if="snapshot?.codex" class="live-updated-label">
              #{{ snapshot.codex }}
            </span>
            <span v-if="displayEventDate" class="live-updated-label">
              {{ displayEventDate }}
            </span>
            <span v-if="snapshot?.state && isLivePollingState && !isTabVisible" class="live-paused-chip">
              {{ t('live.pausedBg') }}
            </span>
          </div>

          <details v-if="auth.isAdmin.value" class="admin-codex-box nested" :open="codexPanelOpen || Boolean(activeCodexOverride)">
            <summary @click.prevent="codexPanelOpen = !codexPanelOpen">
              <span>🛠️ {{ t('live.adminCodexTitle') }}</span>
              <span v-if="activeCodexOverride" class="codex-active-tag">
                {{ t('live.adminCodexActive', { codex: activeCodexOverride }) }}
              </span>
            </summary>
            <form class="admin-codex-form" @submit.prevent="applyCodexOverride">
              <input
                v-model="codexInput"
                type="text"
                inputmode="numeric"
                class="codex-input"
                :placeholder="t('live.adminCodexPh')"
              />
              <button type="submit" class="btn-codex-apply">{{ t('live.adminCodexApply') }}</button>
              <button
                v-if="activeCodexOverride"
                type="button"
                class="btn-codex-reset"
                @click="resetCodexOverride"
              >
                {{ t('live.adminCodexReset') }}
              </button>
            </form>
          </details>
          </template>

          <div v-else-if="menuTab === 'info'" class="lm-info-grid">
            <div class="lm-info-item">
              <span class="lm-info-lbl">{{ t('live.menuInfoLocation') }}</span>
              <strong>{{ displayEventPlace }}<template v-if="displayEventCountry"> ({{ displayEventCountry }})</template></strong>
            </div>
            <div v-if="resolvedLocalizedTitle" class="lm-info-item">
              <span class="lm-info-lbl">{{ t('common.competition') }}</span>
              <strong>{{ resolvedLocalizedTitle }}</strong>
            </div>
            <div v-if="resolvedLiveSession?.hill_size" class="lm-info-item">
              <span class="lm-info-lbl">{{ t('live.menuInfoHill') }}</span>
              <strong>HS {{ resolvedLiveSession.hill_size }} m<template v-if="hillTypeLabel(resolvedLiveSession.hill_type)"> · {{ hillTypeLabel(resolvedLiveSession.hill_type) }}</template></strong>
            </div>
            <div v-if="snapshot.raceinfo?.mvalue" class="lm-info-item">
              <span class="lm-info-lbl">{{ t('live.menuInfoMeterVal') }}</span>
              <strong>{{ snapshot.raceinfo.mvalue }} pkt/m</strong>
            </div>
            <div v-if="displayEventDate || displayEventTime" class="lm-info-item">
              <span class="lm-info-lbl">{{ t('live.menuInfoStart') }}</span>
              <strong>{{ formatShortDate(displayEventDate) }} {{ displayEventTime }}</strong>
            </div>
            <div v-if="jumperCount > 0" class="lm-info-item">
              <span class="lm-info-lbl">{{ t('live.menuInfoAthletes') }}</span>
              <strong>{{ jumperCount }}<template v-if="nationsCount > 0"> ({{ t('live.menuInfoNations') }}: {{ nationsCount }})</template></strong>
            </div>
          </div>

          <div v-else-if="menuTab === 'judges'" class="lm-judges-pane">
            <div v-if="snapshot.raceinfo?.judges?.length" class="lm-judges-list">
              <span v-for="(j, jIdx) in snapshot.raceinfo.judges" :key="jIdx" class="lm-judge-chip">
                J{{ jIdx + 1 }}: {{ typeof j === 'string' ? j : (j.name || j.nation || j.country || '—') }}
              </span>
            </div>
            <p v-else class="lm-empty-note">{{ t('live.menuNoJudges') }}</p>
            <div v-if="latestMessages.length > 0" class="lm-jury-list">
              <div v-for="msg in latestMessages" :key="msg.id" class="lm-jury-row">
                <span v-if="msg.time" class="jury-time font-mono">{{ msg.time }}</span>
                <span>{{ msg.text }}</span>
              </div>
            </div>
            <p v-else class="lm-empty-note">{{ t('live.menuNoJuryMsgs') }}</p>
          </div>
        </div>

        <div class="lwh-grid">
          <div class="lwh-main">
            <div v-if="resolvedTournamentLabel" class="lwh-tour-row">
              <span class="lwh-tour-label">{{ resolvedTournamentLabel }}</span>
            </div>

            <div class="lwh-place-row">
              <CountryFlag v-if="displayEventCountry" :code="displayEventCountry" size="lg" />
              <div class="lwh-place-copy">
                <h2 class="lwh-title">{{ displayEventPlace }}</h2>
                <p class="lwh-sub">
                  {{ resolvedLocalizedTitle || formattedRoundLabel || t('dash.mainComp') }}
                </p>
              </div>
            </div>

            <div v-if="displayEventDate || displayEventTime || activePrelimInfo" class="lwh-datetime tabular-nums">
              <AppIcon name="calendar" :size="17" />
              <span v-if="displayEventDate" class="lwh-date-val">
                {{ formatShortDate(displayEventDate) }}
              </span>
              <span v-if="displayEventTime" class="lwh-time-val">
                {{ displayEventTime }}
              </span>
              <span v-if="activePrelimInfo" class="lwh-trial-chip">
                {{
                  activePrelimInfo.kind === 'training'
                    ? t('live.trainingTimeChip', { time: activePrelimInfo.time })
                    : t('live.trialTimeChip', { time: activePrelimInfo.time })
                }}
              </span>
            </div>
          </div>

          <div v-if="waitingHeroCountdown" class="lwh-side">
            <div class="lwh-countdown" role="timer" :aria-label="t('dash.countdownLabel')">
              <span class="lwh-countdown-eyebrow">
                {{
                  activeIsCountingToPrelim
                    ? activePrelimInfo?.kind === 'training'
                      ? t('live.countdownToTraining')
                      : t('live.countdownToTrial')
                    : t('dash.countdownLabel')
                }}
              </span>
              <div v-if="waitingHeroCountdown.isStarting" class="lwh-starting-pill">
                <AppIcon name="clock" :size="14" />
                <span>{{ t('live.countdownStarting') }}</span>
              </div>
              <div v-else class="lwh-countdown-units tabular-nums">
                <div v-if="waitingHeroCountdown.days > 0" class="lwh-cd-unit">
                  <span class="lwh-cd-num">{{ waitingHeroCountdown.days }}</span>
                  <span class="lwh-cd-lbl">{{ t('dash.countdownDays') }}</span>
                </div>
                <div class="lwh-cd-unit">
                  <span class="lwh-cd-num">{{ waitingHeroCountdown.hours }}</span>
                  <span class="lwh-cd-lbl">{{ t('dash.unitH') }}</span>
                </div>
                <div class="lwh-cd-unit">
                  <span class="lwh-cd-num">{{ waitingHeroCountdown.minutes }}</span>
                  <span class="lwh-cd-lbl">{{ t('dash.unitM') }}</span>
                </div>
                <div v-if="waitingHeroCountdown.days === 0" class="lwh-cd-unit">
                  <span class="lwh-cd-num">{{ waitingHeroCountdown.seconds }}</span>
                  <span class="lwh-cd-lbl">{{ t('dash.unitS') }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="lwh-waiting-footer">
          <span class="lwh-waiting-dot" aria-hidden="true"></span>
          <span>{{ t('live.sessionNotStartedMsg') }}</span>
        </div>
      </section>

      <!-- ZJEDNOCZONY PANEL LIVE + TICKER SKOKÓW (status, zawody, odśwież/opcje i aktualny/następny skoczek) -->
      <section v-else class="alpine-ticker" role="region" :aria-label="t('live.scoreboardAria')">
        <div class="at-header">
          <div class="at-header-left">
            <div class="live-state-pill" :class="`st-${(snapshot?.state || 'IDLE').toLowerCase()}`">
              <span class="state-dot" :class="{ pulsing: snapshot?.state === 'LIVE' }"></span>
              <span>{{ stateBadgeLabel }}</span>
            </div>
            <span class="tb-title-inline">
              <CountryFlag v-if="displayEventCountry" :code="displayEventCountry" size="xs" />
              <strong>{{ displayEventPlace }}</strong>
              <span v-if="resolvedTournamentLabel" class="tb-tour-chip">{{ resolvedTournamentLabel }}</span>
              <span class="tb-round-chip">{{ formattedRoundLabel }}</span>
              <span v-if="resolvedLiveSession?.hill_size" class="tb-hill-chip tabular-nums">
                HS {{ resolvedLiveSession.hill_size }}
              </span>
              <small v-if="displayEventTime" class="tb-time-inline tabular-nums">{{ displayEventTime }}</small>
            <span v-if="startingSoonCountdownText" class="tb-countdown-chip font-mono">
                ⏳ {{ startingSoonCountdownText }}
              </span>
            </span>
            <button
              v-if="latestMessages.length > 0"
              type="button"
              class="tb-jury-pill"
              :title="t('live.juryMessages')"
              @click="openHamburgerTab('judges')"
            >
              📢 {{ latestMessages.length }}
            </button>
          </div>

          <div class="live-topbar-controls">
            <button
              type="button"
              class="btn-live-icon"
              :disabled="isRefreshing"
              :title="t('live.refreshNow')"
              :aria-label="t('live.refreshNow')"
              @click="handleManualRefresh"
            >
              <span :class="{ spin: isRefreshing }" aria-hidden="true">↻</span>
            </button>
            <button
              type="button"
              class="btn-live-icon"
              :class="{ active: !autoRefresh }"
              :title="autoRefresh ? t('live.pauseAutoRefresh') : t('live.resumeAutoRefresh')"
              :aria-label="autoRefresh ? t('live.pauseAutoRefresh') : t('live.resumeAutoRefresh')"
              @click="autoRefresh = !autoRefresh"
            >
              <span aria-hidden="true">{{ autoRefresh ? '⏸' : '▶' }}</span>
            </button>
            <button
              type="button"
              class="btn-live-burger"
              :class="{ open: optionsOpen }"
              :aria-expanded="optionsOpen"
              :title="t('live.menuBtnTitle')"
              :aria-label="t('live.menuBtnTitle')"
              @click="toggleHamburgerMenu"
            >
              <span aria-hidden="true">{{ optionsOpen ? '✕' : '☰' }}</span>
            </button>
          </div>
        </div>

        <div v-if="optionsOpen" class="live-options-drawer live-menu-panel in-ticker">
          <div class="lm-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              class="lm-tab"
              :class="{ active: menuTab === 'tools' }"
              @click="menuTab = 'tools'"
            >
              {{ t('live.menuTabTools') }}
            </button>
            <button
              type="button"
              role="tab"
              class="lm-tab"
              :class="{ active: menuTab === 'info' }"
              @click="menuTab = 'info'"
            >
              {{ t('live.menuTabInfo') }}
            </button>
            <button
              type="button"
              role="tab"
              class="lm-tab"
              :class="{ active: menuTab === 'judges' }"
              @click="menuTab = 'judges'"
            >
              {{ t('live.menuTabJudges') }}
              <span v-if="latestMessages.length > 0" class="lm-badge">{{ latestMessages.length }}</span>
            </button>
          </div>

          <template v-if="menuTab === 'tools'">
          <div class="lo-row">
            <label class="auto-refresh-toggle">
              <input type="checkbox" v-model="autoRefresh" />
              <span class="toggle-track" aria-hidden="true">
                <span class="toggle-thumb"></span>
              </span>
              <span class="toggle-text">{{ t('live.autoRefresh') }}</span>
            </label>

            <button
              type="button"
              class="lo-chip-btn"
              :class="{ active: showSquadTools }"
              @click="showSquadTools = !showSquadTools"
            >
              {{ t('live.squadToolsBtn') }} ({{ selectedAthletes.length }}/8)
            </button>

            <button
              v-if="auth.isAdmin.value"
              type="button"
              class="lo-chip-btn finish"
              :disabled="isFinishingSession || !canFinishLiveSession"
              :title="finishBlockedReason || t('live.finishSessionBtn')"
              @click="openFinishConfirmModal"
            >
              {{ isFinishingSession ? t('common.saving') : t('live.finishSessionBtn') }}
            </button>

            <button
              v-if="canShowKoBtn"
              type="button"
              class="lo-chip-btn"
              :title="t('sessions.koBtnTitle')"
              @click="openKoModalFromLive"
            >
              ⚔️ {{ t('sessions.koBtnLabel') }}
            </button>

            <template v-for="doc in sessionDocuments.slice(0, 4)" :key="doc.url">
              <button
                v-if="isMediaStatsDoc(doc)"
                type="button"
                class="lo-chip-btn trivia"
                @click="openMediaStatsFromLive(doc)"
              >
                ✨ {{ t('mediaStats.btnLabel') }}
              </button>
              <a
                v-else
                :href="doc.url"
                target="_blank"
                rel="noopener noreferrer"
                class="lo-chip-link"
              >
                📄 {{ doc.type }} ↗
              </a>
            </template>

            <RouterLink
              v-if="canOpenFullSessionDetails"
              :to="`/sessions/${snapshot.session_id}`"
              class="lo-chip-link"
            >
              {{ t('live.openSessionDetails') }}
            </RouterLink>
            <RouterLink v-if="!props.embedded" to="/sessions" class="lo-chip-link">
              {{ t('live.goToSessions') }}
            </RouterLink>
          </div>

          <div class="lo-meta">
            <span v-if="lastUpdatedLabel" class="live-updated-label">
              {{ t('live.lastUpdated', { time: lastUpdatedLabel }) }}
            </span>
            <span v-if="snapshot?.codex" class="live-updated-label">
              #{{ snapshot.codex }}
            </span>
            <span v-if="displayEventDate" class="live-updated-label">
              {{ displayEventDate }}
            </span>
            <span v-if="jumperCount > 0" class="live-updated-label">
              {{ formatJumpersCount(jumperCount) }}
            </span>
            <span v-if="snapshot?.state && isLivePollingState && !isTabVisible" class="live-paused-chip">
              {{ t('live.pausedBg') }}
            </span>
          </div>

          <details v-if="auth.isAdmin.value" class="admin-codex-box nested" :open="codexPanelOpen || Boolean(activeCodexOverride)">
            <summary @click.prevent="codexPanelOpen = !codexPanelOpen">
              <span>🛠️ {{ t('live.adminCodexTitle') }}</span>
              <span v-if="activeCodexOverride" class="codex-active-tag">
                {{ t('live.adminCodexActive', { codex: activeCodexOverride }) }}
              </span>
            </summary>
            <form class="admin-codex-form" @submit.prevent="applyCodexOverride">
              <input
                v-model="codexInput"
                type="text"
                inputmode="numeric"
                class="codex-input"
                :placeholder="t('live.adminCodexPh')"
              />
              <button type="submit" class="btn-codex-apply">{{ t('live.adminCodexApply') }}</button>
              <button
                v-if="activeCodexOverride"
                type="button"
                class="btn-codex-reset"
                @click="resetCodexOverride"
              >
                {{ t('live.adminCodexReset') }}
              </button>
            </form>
          </details>
          </template>

          <div v-else-if="menuTab === 'info'" class="lm-info-grid">
            <div class="lm-info-item">
              <span class="lm-info-lbl">{{ t('live.menuInfoLocation') }}</span>
              <strong>{{ displayEventPlace }}<template v-if="displayEventCountry"> ({{ displayEventCountry }})</template></strong>
            </div>
            <div v-if="resolvedLocalizedTitle" class="lm-info-item">
              <span class="lm-info-lbl">{{ t('common.competition') }}</span>
              <strong>{{ resolvedLocalizedTitle }}</strong>
            </div>
            <div v-if="resolvedLiveSession?.hill_size" class="lm-info-item">
              <span class="lm-info-lbl">{{ t('live.menuInfoHill') }}</span>
              <strong>HS {{ resolvedLiveSession.hill_size }} m<template v-if="hillTypeLabel(resolvedLiveSession.hill_type)"> · {{ hillTypeLabel(resolvedLiveSession.hill_type) }}</template></strong>
            </div>
            <div v-if="snapshot.raceinfo?.mvalue" class="lm-info-item">
              <span class="lm-info-lbl">{{ t('live.menuInfoMeterVal') }}</span>
              <strong>{{ snapshot.raceinfo.mvalue }} pkt/m</strong>
            </div>
            <div v-if="displayEventDate || displayEventTime" class="lm-info-item">
              <span class="lm-info-lbl">{{ t('live.menuInfoStart') }}</span>
              <strong>{{ formatShortDate(displayEventDate) }} {{ displayEventTime }}</strong>
            </div>
            <div v-if="jumperCount > 0" class="lm-info-item">
              <span class="lm-info-lbl">{{ t('live.menuInfoAthletes') }}</span>
              <strong>{{ jumperCount }}<template v-if="nationsCount > 0"> ({{ t('live.menuInfoNations') }}: {{ nationsCount }})</template></strong>
            </div>
          </div>

          <div v-else-if="menuTab === 'judges'" class="lm-judges-pane">
            <div v-if="snapshot.raceinfo?.judges?.length" class="lm-judges-list">
              <span v-for="(j, jIdx) in snapshot.raceinfo.judges" :key="jIdx" class="lm-judge-chip">
                J{{ jIdx + 1 }}: {{ typeof j === 'string' ? j : (j.name || j.nation || j.country || '—') }}
              </span>
            </div>
            <p v-else class="lm-empty-note">{{ t('live.menuNoJudges') }}</p>
            <div v-if="latestMessages.length > 0" class="lm-jury-list">
              <div v-for="msg in latestMessages" :key="msg.id" class="lm-jury-row">
                <span v-if="msg.time" class="jury-time font-mono">{{ msg.time }}</span>
                <span>{{ msg.text }}</span>
              </div>
            </div>
            <p v-else class="lm-empty-note">{{ t('live.menuNoJuryMsgs') }}</p>
          </div>
        </div>

        <div class="at-main">
          <!-- ON BAR / ACTIVE -->
          <div v-if="activeJumpRef" class="at-row is-active">
            <span class="at-tag active">
              <span
                class="start-light-dot"
                :class="snapshot.start_light ? `is-${snapshot.start_light}` : 'is-green'"
                aria-hidden="true"
              ></span>
              {{ t('live.statusOnBar') }}
            </span>
            <span class="at-bib font-mono">{{ activeJumpRef.bib ?? '—' }}</span>
            <CountryFlag v-if="activeJumpRef.country" :code="activeJumpRef.country" size="xs" />
            <RouterLink
              v-if="activeJumpRef.fis_code"
              :to="`/athletes/${activeJumpRef.fis_code}`"
              class="at-name strong"
            >
              {{ activeJumpRef.name || '-' }}
            </RouterLink>
            <strong v-else class="at-name strong">{{ activeJumpRef.name || '-' }}</strong>
            <span class="at-nsa">{{ activeJumpRef.country || '' }}</span>
            <span v-if="snapshot.to_beat != null" class="at-tobeat font-mono">
              <span class="tb-dot-sky" aria-hidden="true"></span>
              {{ formatNumber(snapshot.to_beat, 1) }} m
            </span>
          </div>

          <!-- NEXT -->
          <div v-if="nextJumpRef" class="at-row is-next">
            <span class="at-tag">{{ t('live.nextLabelShort') }}</span>
            <span class="at-bib font-mono">{{ nextJumpRef.bib ?? '—' }}</span>
            <CountryFlag v-if="nextJumpRef.country" :code="nextJumpRef.country" size="xs" />
            <RouterLink
              v-if="nextJumpRef.fis_code"
              :to="`/athletes/${nextJumpRef.fis_code}`"
              class="at-name"
            >
              {{ nextJumpRef.name || '-' }}
            </RouterLink>
            <span v-else class="at-name">{{ nextJumpRef.name || '-' }}</span>
            <span class="at-nsa">{{ nextJumpRef.country || '' }}</span>
            <span v-if="snapshot.to_beat != null && hasSessionJumps && !activeJumpRef" class="at-tobeat font-mono">
              <span
                class="start-light-dot"
                :class="snapshot.start_light ? `is-${snapshot.start_light}` : 'is-sky'"
                aria-hidden="true"
              ></span>
              {{ formatNumber(snapshot.to_beat, 1) }} m
            </span>
          </div>

          <!-- LAST JUMP (wyłącznie dla bieżącej sesji) -->
          <div v-if="lastJumpRef" class="at-row is-last">
            <span class="at-tag last">{{ t('live.lastJumpShort') }}</span>
            <span class="at-bib font-mono">{{ lastJumpRef.bib ?? '—' }}</span>
            <CountryFlag v-if="lastJumpRef.country" :code="lastJumpRef.country" size="xs" />
            <RouterLink
              v-if="lastJumpRef.fis_code"
              :to="`/athletes/${lastJumpRef.fis_code}`"
              class="at-name strong"
            >
              {{ lastJumpRef.name || '-' }}
            </RouterLink>
            <strong v-else class="at-name strong">{{ lastJumpRef.name || '-' }}</strong>
            <div class="at-result font-mono">
              <span class="at-dist">{{ lastJumpRef.distance != null ? `${formatNumber(lastJumpRef.distance, 1)} m` : '—' }}</span>
              <strong class="at-pts">{{ lastJumpRef.points != null ? formatNumber(lastJumpRef.points, 1) : '—' }}</strong>
              <span v-if="lastJumpRef.rank != null" class="at-rk">#{{ lastJumpRef.rank }}</span>
            </div>
          </div>
          <div v-else class="at-waiting">
            <span>{{ t('live.sessionNotStartedMsg') }}</span>
          </div>
        </div>

        <!-- KOMPAKTOWA TELEMETRIA (1 pasek, tylko gdy są dane w bieżącej sesji) -->
        <div v-if="lastJumpRef && hasAnyTelemetry(lastJumpRef)" class="at-metrics">
          <div class="at-m">
            <span>{{ t('live.speed') }}</span>
            <strong class="font-mono">{{ lastJumpRef.speed != null ? formatNumber(lastJumpRef.speed, 1) : '—' }}</strong>
          </div>
          <div class="at-m">
            <span>{{ t('live.wind') }}</span>
            <strong class="font-mono">{{ lastJumpRef.wind != null ? formatSigned(lastJumpRef.wind, 2) : '—' }}</strong>
          </div>
          <div class="at-m">
            <span>{{ t('live.gate') }}</span>
            <strong class="font-mono">{{ lastJumpRef.gate ?? '—' }}</strong>
          </div>
          <div class="at-m">
            <span>{{ t('live.wgCompShort') }}</span>
            <strong class="font-mono">{{ formatCombinedWGComp(lastJumpRef) }}</strong>
          </div>
          <div class="at-m">
            <span>{{ t('live.distPtsShort') }}</span>
            <strong class="font-mono">{{ lastJumpRef.distance_points != null ? formatNumber(lastJumpRef.distance_points, 1) : '—' }}</strong>
          </div>
          <div v-if="lastJumpRef.judge_points != null" class="at-m">
            <span>{{ t('live.judPtsShort') }}</span>
            <strong class="font-mono">{{ formatNumber(lastJumpRef.judge_points, 1) }}</strong>
          </div>
        </div>

        <!-- NOTY SĘDZIOWSKIE (dyskretna linijka pod telemetrią) -->
        <div v-if="lastJumpRef && (lastJumpRef.judge_scores?.length || 0) > 0" class="at-judges">
          <span
            v-for="(score, jIdx) in lastJumpRef.judge_scores"
            :key="jIdx"
            class="at-j font-mono"
            :class="{ dropped: lastJumpDroppedJudges.has(jIdx) }"
          >
            {{ score != null ? formatNumber(score, 1) : '—' }}
          </span>
        </div>
      </section>

      <!-- KOMUNIKATY JURY PRZENIESIONE DO MENU ☰ (aby nie obciążać widoku głównego) -->

      <!-- WSPÓŁDZIELONA PORÓWNYWARKA SKŁADÓW — domyślnie ukryta, otwierana z menu ☰ lub paska „Porównaj” -->
      <section v-if="showSquadTools" id="live-squad-drawer" class="smart-package-hub">
        <div class="hub-main-bar">
          <div class="hub-left">
            <div class="hub-title">
              <span>🎿</span>
              <strong>{{ t('sessionDetail.squadCompTitle') }}</strong>
            </div>
            <div
              class="selection-pill"
              :class="{ active: selectedAthletes.length > 0, full: selectedAthletes.length >= 8 }"
            >
              <span class="dots-meter">
                <span
                  v-for="i in 8"
                  :key="i"
                  class="dot"
                  :class="{ filled: i <= selectedAthletes.length }"
                ></span>
              </span>
              <span class="count-text">{{ selectedAthletes.length }}/8</span>
            </div>
          </div>

          <div class="hub-center">
            <div v-if="selectedAthletes.length > 0" class="active-score">
              <span class="score-caption">{{ activeScoreUnit }}:</span>
              <span class="score-val">+{{ formatPtsValue(currentSelectionPoints) }}</span>
              <span v-if="currentSelectionPrice > 0" class="score-price">
                ({{ t('common.cost') }}: {{ currentSelectionPrice.toFixed(1) }})
              </span>
            </div>
            <span v-else class="hub-hint">
              {{ t('sessionDetail.hintPick') }}
            </span>
          </div>

          <div class="hub-right">
            <button
              v-if="allComparisonSquads.length > 0"
              type="button"
              class="btn-toggle-drawer"
              :class="{ open: showPackageDrawer }"
              @click="showPackageDrawer = !showPackageDrawer"
            >
              {{ t('sessionDetail.compareBtn', { count: allComparisonSquads.length }) }}
              <span class="arrow-icon">{{ showPackageDrawer ? '▴' : '▾' }}</span>
            </button>
            <RouterLink
              v-else-if="auth.hasEsm.value && !esmStatus?.connected"
              to="/profile"
              class="btn-esm-connect-link"
            >
              {{ t('sessionDetail.esmInProfile') }}
            </RouterLink>
            <button
              v-if="selectedAthletes.length > 0"
              type="button"
              class="btn-clear-micro"
              @click="clearSelection"
            >
              ✕ {{ t('common.clear') }}
            </button>
          </div>
        </div>

        <div v-if="selectedAthletes.length > 0" class="selection-detail-strip">
          <div class="selected-chips-scroll">
            <span v-for="athName in selectedAthletes" :key="athName" class="athlete-micro-chip">
              <span class="chip-name">{{ athName }}</span>
              <span v-if="getAthletePriceByName(athName) != null" class="chip-price">
                {{ getAthletePriceByName(athName)!.toFixed(1) }}
              </span>
              <strong class="chip-pts">+{{ formatPtsValue(getAthletePts(athName)) }}</strong>
              <button
                type="button"
                class="chip-x"
                :title="t('sessionDetail.removeFromSquad')"
                @click="toggleAthlete(athName)"
              >
                ✕
              </button>
            </span>
          </div>

          <div v-if="auth.isPro.value" class="quick-save-form">
            <template v-if="editingPackageId">
              <input
                v-model="editingPackageName"
                type="text"
                :placeholder="t('sessionDetail.squadNamePh')"
                class="save-input-compact"
                @keyup.enter="saveEditedPackage"
                @keyup.escape="cancelEditPackage"
              />
              <button type="button" class="btn-save-compact" @click="saveEditedPackage">
                {{ t('sessionDetail.saveEditedSquad') }}
              </button>
              <button
                type="button"
                class="btn-clear-micro"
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
                :placeholder="t('sessionDetail.squadNamePh')"
                class="save-input-compact"
                @keyup.enter="saveCurrentPackage"
              />
              <button type="button" class="btn-save-compact" @click="saveCurrentPackage">
                {{ t('sessionDetail.saveAsSquad') }}
              </button>
            </template>
          </div>
        </div>

        <div v-if="showPackageDrawer && allComparisonSquads.length > 0" class="drawer-content">
          <div class="drawer-header drawer-header-flex">
            <div>
              <span class="drawer-title">
                {{ t('live.drawerTitle', { place: displayEventPlace || '' }) }}
              </span>
              <small class="drawer-subtitle">
                {{ auth.hasEsm.value ? t('live.drawerSub') : t('live.drawerSubNoEsm') }}
              </small>
            </div>
            <div v-if="hasEsmTeams" class="drawer-esm-controls">
              <div class="esm-scope-switch" :title="t('sessionDetail.scopeTitle')">
                <button
                  type="button"
                  class="scope-btn"
                  :class="{ active: esmSquadScope === 'starters' }"
                  @click="setEsmSquadScope('starters')"
                >
                  {{ t('sessionDetail.starters4') }}
                </button>
                <button
                  type="button"
                  class="scope-btn"
                  :class="{ active: esmSquadScope === 'all' }"
                  @click="setEsmSquadScope('all')"
                >
                  {{ t('sessionDetail.all8') }}
                </button>
              </div>
              <button
                type="button"
                class="btn-esm-action"
                :disabled="isSyncingEsmInline"
                @click="syncEsmInline"
              >
                {{ isSyncingEsmInline ? `⏳ ${t('common.refreshing')}` : t('sessionDetail.refreshEsm') }}
              </button>
            </div>
          </div>

          <p v-if="esmActionMessage" class="esm-action-msg">{{ esmActionMessage }}</p>

          <div class="packages-compact-grid">
            <div
              v-for="sq in allComparisonSquads"
              :key="sq.id"
              class="pkg-compact-card"
              :class="{
                'is-leader': calcPackagePoints(sq.athletes) === bestPackagePoints && bestPackagePoints > 0,
                'is-editing': editingPackageId === sq.id,
              }"
            >
              <div class="card-top">
                <template v-if="editingPackageId === sq.id">
                  <input
                    v-model="editingPackageName"
                    type="text"
                    class="pkg-edit-input"
                    :placeholder="t('sessionDetail.squadNamePh')"
                    @keyup.enter="saveEditedPackage"
                    @keyup.escape="cancelEditPackage"
                  />
                  <div class="card-corner-actions">
                    <button
                      type="button"
                      class="btn-apply-micro btn-save-edit-micro"
                      :title="t('sessionDetail.saveEditedSquad')"
                      @click="saveEditedPackage"
                    >
                      💾
                    </button>
                    <button
                      type="button"
                      class="btn-delete-micro"
                      :title="t('sessionDetail.cancelEditSquad')"
                      @click="cancelEditPackage"
                    >
                      ✕
                    </button>
                  </div>
                </template>
                <template v-else>
                  <div class="title-with-actions">
                    <span class="squad-origin-tag">{{ sq.badge }}</span>
                    <strong class="pkg-label">{{ sq.name }}</strong>
                  </div>
                  <div class="card-corner-actions">
                    <button
                      type="button"
                      class="btn-apply-micro"
                      @click="applyPackageToSelection(sq.athletes)"
                    >
                      {{ t('sessionDetail.showInTable') }}
                    </button>
                    <button
                      v-if="sq.removable"
                      type="button"
                      class="btn-edit-micro"
                      :title="t('sessionDetail.editSquadTitle')"
                      @click="startEditPackage(sq)"
                    >
                      ✏️
                    </button>
                    <button
                      v-if="sq.removable"
                      type="button"
                      class="btn-delete-micro"
                      :title="t('sessionDetail.delSquadTitle')"
                      @click="deletePackage(sq.id)"
                    >
                      🗑️
                    </button>
                  </div>
                </template>
              </div>

              <div class="card-score-row">
                <div class="score-cluster">
                  <span class="pts-big">
                    +{{ formatPtsValue(calcPackagePoints(editingPackageId === sq.id ? selectedAthletes : sq.athletes)) }}
                  </span>
                  <span class="pts-unit">{{ activeScoreUnit }}</span>
                </div>
                <div class="score-meta">
                  <span
                    v-if="editingPackageId !== sq.id && calcPackagePoints(sq.athletes) === bestPackagePoints && bestPackagePoints > 0"
                    class="leader-badge"
                  >
                    {{ t('sessionDetail.leader') }}
                  </span>
                  <span
                    v-else-if="editingPackageId !== sq.id && bestPackagePoints > calcPackagePoints(sq.athletes)"
                    class="delta-badge"
                  >
                    {{ formatPtsValue(calcPackagePoints(sq.athletes) - bestPackagePoints) }} {{ t('common.pts') }}
                  </span>
                  <span class="count-tag">
                    {{ formatJumpersCount((editingPackageId === sq.id ? selectedAthletes : sq.athletes).length) }}
                  </span>
                  <span
                    v-if="calcPackagePrice(editingPackageId === sq.id ? selectedAthletes : sq.athletes) > 0"
                    class="price-tag"
                  >
                    {{ t('common.cost') }}:
                    {{ calcPackagePrice(editingPackageId === sq.id ? selectedAthletes : sq.athletes).toFixed(1) }}
                  </span>
                </div>
              </div>

              <p v-if="editingPackageId === sq.id" class="pkg-edit-hint">
                {{ t('sessionDetail.editSquadHint') }}
              </p>

              <div class="compact-athletes-list">
                <div
                  v-for="ath in (editingPackageId === sq.id ? selectedAthletes : sq.athletes)"
                  :key="ath"
                  class="ath-pill"
                >
                  <span class="ath-pill-name" :title="ath">{{ ath }}</span>
                  <span v-if="getAthletePriceByName(ath) != null" class="ath-pill-price">
                    {{ getAthletePriceByName(ath)!.toFixed(1) }}
                  </span>
                  <span class="ath-pill-pts" :class="{ zero: getAthletePts(ath) === 0 }">
                    +{{ formatPtsValue(getAthletePts(ath)) }}
                  </span>
                  <button
                    v-if="editingPackageId === sq.id"
                    type="button"
                    class="ath-pill-remove"
                    :title="t('sessionDetail.removeFromSquad')"
                    @click="toggleAthlete(ath)"
                  >
                    ✕
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- LEKKA TABELA WYNIKÓW LIVE (desktop: pełne kolumny, mobile 360px: ultra-czysta 5-kolumnowa lista) -->
      <section class="live-results-card lite">
        <div class="at-tabs-row">
          <nav class="at-tabs desktop-only-flex" role="tablist">
            <button
              v-for="tab in ([
                { key: 'ranking', label: t('live.tabRanking') },
                { key: 'speed', label: t('live.tabSpeed') },
                ...(hasJudgesColumn ? [{ key: 'judges', label: t('live.tabJudges') }] : []),
                { key: 'distance', label: t('live.tabDistance') },
                { key: 'startlist', label: t('live.tabStartlist') },
              ] as Array<{ key: FisTab; label: string }>)"
              :key="tab.key"
              type="button"
              role="tab"
              class="at-tab-btn"
              :class="{ active: fisTab === tab.key }"
              @click="fisTab = tab.key"
            >
              {{ tab.label }}
            </button>
          </nav>

          <select v-model="fisTab" class="at-tab-select mobile-only-block" :aria-label="t('live.scoreboardAria')">
            <option value="ranking">{{ t('live.tabRanking') }}</option>
            <option value="speed">{{ t('live.tabSpeed') }}</option>
            <option v-if="hasJudgesColumn" value="judges">{{ t('live.tabJudges') }}</option>
            <option value="distance">{{ t('live.tabDistance') }}</option>
            <option value="startlist">{{ t('live.tabStartlist') }}</option>
          </select>

          <span class="at-count tabular-nums">{{ formatJumpersCount(liveEntries.length) }}</span>
        </div>

        <div v-if="displayedEntries.length === 0" class="live-empty-entries">
          <p>{{ t('live.waitingResults') }}</p>
        </div>

        <!-- LEKKA LISTA MOBILNA (mieści się czysto na 360px bez poziomego scrolla) -->
        <div
          v-else
          class="at-mobile-table mobile-only-block"
          :class="{ 'has-pr': hasRound2RankChanges && fisTab === 'ranking' }"
        >
          <div class="amt-head">
            <span class="amt-rk">{{ fisTab === 'startlist' ? t('live.thStartOrder') : t('sessionDetail.thRank') }}</span>
            <span class="amt-bib">{{ t('sessionDetail.thBib') }}</span>
            <span class="amt-name">{{ t('sessionDetail.thName') }}</span>
            <span class="amt-nsa">{{ t('common.country') }}</span>
            <span class="amt-val">
              {{
                fisTab === 'speed'
                  ? 'km/h'
                  : fisTab === 'distance'
                    ? 'm'
                    : fisTab === 'judges'
                      ? t('live.judPtsShort')
                      : t('common.points')
              }}
            </span>
          </div>
          <div
            v-for="(athlete, aIdx) in displayedEntries"
            :key="'lm_' + (athlete.fis_code || `${athlete.name}_${aIdx}`)"
            class="amt-row"
            :class="{
              'row-on-bar': isEntryOnBar(athlete),
              'row-last-jumped': lastJumpedBib != null && athlete.bib === lastJumpedBib,
              'row-selected': isAthleteSelected(athlete.name),
              'row-eliminated': Boolean(athlete.eliminated),
            }"
            @click="toggleAthlete(athlete.name)"
          >
            <span
              class="amt-rk font-mono"
              :class="{
                'is-top': athlete.rank && athlete.rank <= 3,
                'is-qualified': fisTab !== 'startlist' && isEntryQualified(athlete),
              }"
            >
              {{ fisTab === 'startlist' ? (athlete.start_order ?? aIdx + 1) : (athlete.rank ?? '—') }}
            </span>
            <span class="amt-bib font-mono">{{ athlete.bib ?? '—' }}</span>
            <span class="amt-name">
              <span class="amt-link">
                <strong class="ath-surname">{{ splitJumperName(athlete.name).surname }}</strong>
                <template v-if="splitJumperName(athlete.name).given"> {{ splitJumperName(athlete.name).given }}</template>
              </span>
              <span v-if="isEntryOnBar(athlete)" class="live-state-pill is-onbar compact">{{ t('live.statusOnBar') }}</span>
              <span v-else-if="isEntryNext(athlete)" class="live-state-pill is-next compact">{{ t('live.statusNext') }}</span>
              <span v-if="athlete.eliminated" class="elim-badge">{{ t('live.eliminatedR1Tag') }}</span>
              <span v-if="isEsmStarter(athlete)" class="esm-dot-mini" :title="t('sessionDetail.esmStarterTitle')">★</span>
            </span>
            <span class="amt-nsa">
              <CountryFlag v-if="athlete.country" :code="athlete.country" size="xs" />
            </span>
            <span class="amt-val font-mono">
              <template v-if="fisTab === 'speed'">
                {{ getLatestJump(athlete)?.speed != null ? formatNumber(getLatestJump(athlete)!.speed, 1) : '—' }}
              </template>
              <template v-else-if="fisTab === 'distance'">
                {{ getLatestJump(athlete)?.distance != null ? formatNumber(getLatestJump(athlete)!.distance, 1) : '—' }}
              </template>
              <template v-else-if="fisTab === 'judges'">
                {{ getLatestJump(athlete)?.judge_points != null ? formatNumber(getLatestJump(athlete)!.judge_points, 1) : '—' }}
              </template>
              <template v-else>
                <span class="amt-pts-pr">
                  <strong>{{ athlete.total_points != null ? formatNumber(athlete.total_points, 1) : '—' }}</strong>
                  <span
                    v-if="hasRound2RankChanges && fisTab === 'ranking' && typeof athlete.rank_change === 'number'"
                    class="pr-badge compact"
                    :class="athlete.rank_change > 0 ? 'is-up' : athlete.rank_change < 0 ? 'is-down' : 'is-flat'"
                  >
                    {{ formatRankChangeText(athlete.rank_change) }}
                  </span>
                </span>
              </template>
            </span>
          </div>
        </div>

        <!-- TABELA DESKTOP -->
        <div
          v-if="displayedEntries.length > 0"
          class="table-responsive sj-table-wrap desktop-only"
        >
          <table class="results-table fis-table sj-table">
            <thead>
            <tr>
              <th v-if="showSquadTools" class="th-pkg" :title="t('sessionDetail.thPkgTitle')">📦</th>
              <th class="th-rank sj-rank">{{ fisTab === 'startlist' ? t('live.thStartOrder') : t('sessionDetail.thRank') }}</th>
              <th class="th-bib sj-num">{{ t('sessionDetail.thBib') }}</th>
              <th class="th-name">{{ t('sessionDetail.thName') }}</th>
              <th class="th-country sj-center">{{ t('common.country') }}</th>
              <th v-if="showSquadTools" class="th-price sj-num">{{ t('common.price') }}</th>
              <th v-if="fisTab === 'ranking' || fisTab === 'speed'" class="th-num">{{ t('live.speed') }}</th>
              <th v-if="fisTab === 'ranking' || fisTab === 'distance'" class="th-num">{{ t('live.wind') }}</th>
              <th v-if="fisTab === 'ranking'" class="th-num">{{ t('live.gate') }}</th>
              <th v-if="fisTab === 'ranking'" class="th-num">{{ t('live.wgCompShort') }}</th>
              <template v-if="fisTab === 'judges'">
                <th v-for="jIdx in 5" :key="'jh_' + jIdx" class="th-num th-judge">
                  {{ t('live.colJudgeN', { n: jIdx }) }}
                </th>
              </template>
              <th v-if="fisTab === 'ranking' || fisTab === 'judges'" class="th-num">{{ t('live.judPtsShort') }}</th>
              <th v-if="fisTab === 'ranking' || fisTab === 'distance'" class="th-num">{{ t('live.distPtsShort') }}</th>
              <th v-for="rNum in maxRoundsCount" :key="rNum" class="th-jump">
                {{ t('common.round') }} {{ rNum }}
              </th>
              <th class="th-total sj-num">{{ t('sessionDetail.thTotalNote') }}</th>
              <th class="th-num">{{ t('live.diffShort') }}</th>
              <th
                v-if="hasRound2RankChanges"
                class="th-pr sj-center"
                :title="t('live.colRankChangeTitle')"
              >
                {{ t('live.colRankChange') }}
              </th>
              <th v-if="hasCompetitionPoints && showSquadTools" class="th-points sj-num">{{ t('sessionDetail.thWcPts') }}</th>
            </tr>
            </thead>
            <tbody>
            <tr
              v-for="(athlete, aIdx) in displayedEntries"
              :key="'ld_' + (athlete.fis_code || `${athlete.name}_${aIdx}`)"
              :class="{
                  'row-selected': isAthleteSelected(athlete.name),
                  'row-on-bar': isEntryOnBar(athlete),
                  'row-last-jumped': lastJumpedBib != null && athlete.bib === lastJumpedBib,
                  'row-eliminated': Boolean(athlete.eliminated),
                  'row-esm-starter': isEsmStarter(athlete),
                  'row-esm-bench': isEsmBench(athlete),
                  'sj-podium-1': athlete.rank === 1,
                  'sj-podium-2': athlete.rank === 2,
                  'sj-podium-3': athlete.rank === 3,
                }"
              @click="toggleAthlete(athlete.name)"
            >
              <td v-if="showSquadTools" class="td-pkg" @click.stop>
                <input
                  type="checkbox"
                  :checked="isAthleteSelected(athlete.name)"
                  @change="toggleAthlete(athlete.name)"
                  :disabled="!isAthleteSelected(athlete.name) && selectedAthletes.length >= 8"
                  class="smart-checkbox"
                  :aria-label="t('sessionDetail.pickAria', { name: athlete.name })"
                />
              </td>
              <td
                class="td-rank sj-rank"
                :class="{ 'is-qualified': fisTab !== 'startlist' && isEntryQualified(athlete) }"
                :title="fisTab !== 'startlist' && isEntryQualified(athlete) ? t('live.qualifiedTitle') : undefined"
              >
                <template v-if="fisTab === 'startlist'">
                  <span class="sj-rank-num">{{ athlete.start_order ?? aIdx + 1 }}</span>
                </template>
                <template v-else>
                  <span v-if="athlete.rank === 1" class="sj-rank-num gold">1.</span>
                  <span v-else-if="athlete.rank === 2" class="sj-rank-num silver">2.</span>
                  <span v-else-if="athlete.rank === 3" class="sj-rank-num bronze">3.</span>
                  <span v-else class="sj-rank-num">{{ athlete.rank ? `${athlete.rank}.` : '-' }}</span>
                </template>
              </td>
              <td class="td-bib sj-num">
                <span class="bib-clean">{{ athlete.bib ?? '-' }}</span>
              </td>
              <td class="td-name">
                <RouterLink
                  v-if="athlete.fis_code"
                  :to="`/athletes/${athlete.fis_code}`"
                  class="athlete-link"
                  @click.stop
                >
                  <strong class="ath-surname">{{ splitJumperName(athlete.name).surname }}</strong>
                  <template v-if="splitJumperName(athlete.name).given"> {{ splitJumperName(athlete.name).given }}</template>
                </RouterLink>
                <span v-else class="athlete-name-plain">
                  <strong class="ath-surname">{{ splitJumperName(athlete.name).surname }}</strong>
                  <template v-if="splitJumperName(athlete.name).given"> {{ splitJumperName(athlete.name).given }}</template>
                </span>
                <span v-if="isEntryOnBar(athlete)" class="live-state-pill is-onbar">
                  {{ t('live.statusOnBar') }}
                </span>
                <span v-else-if="isEntryNext(athlete)" class="live-state-pill is-next">
                  {{ t('live.statusNext') }}
                </span>
                <span v-else-if="isEntryFinished(athlete)" class="live-state-pill is-done">
                  {{ t('live.statusFinished') }}
                </span>
                <span v-if="athlete.eliminated" class="elim-badge">
                  {{ t('live.eliminatedR1Tag') }}
                </span>
                <span
                  v-if="athlete.status && athlete.status !== 'OK' && athlete.status !== 'Classified'"
                  class="status-dns"
                >
                    {{ athlete.status }}
                  </span>
                <span
                  v-if="isEsmStarter(athlete)"
                  class="sj-micro-tag esm-tag-inline"
                  :title="t('sessionDetail.esmStarterTitle')"
                >
                    {{ t('sessionDetail.esmShort') }}
                  </span>
                <span
                  v-else-if="isEsmBench(athlete)"
                  class="sj-micro-tag esm-tag-inline muted"
                  :title="t('sessionDetail.esmBenchTitle')"
                >
                    {{ t('sessionDetail.esmBenchShort') }}
                  </span>
              </td>
              <td class="td-country sj-center">
                <CountryFlag v-if="athlete.country" :code="athlete.country" size="sm" />
                <span v-else class="dim-dash">-</span>
              </td>
              <td v-if="showSquadTools" class="td-price sj-num">
                  <span v-if="getAthletePrice(athlete) != null" class="price-clean">
                    {{ getAthletePrice(athlete)!.toFixed(1) }}
                  </span>
                <span v-else class="dim-dash">-</span>
              </td>
              <td v-if="fisTab === 'ranking' || fisTab === 'speed'" class="td-num font-mono">
                {{ getLatestJump(athlete)?.speed != null ? formatNumber(getLatestJump(athlete)!.speed, 1) : '-' }}
              </td>
              <td v-if="fisTab === 'ranking' || fisTab === 'distance'" class="td-num font-mono">
                {{ getLatestJump(athlete)?.wind != null ? formatSigned(getLatestJump(athlete)!.wind, 2) : '-' }}
              </td>
              <td v-if="fisTab === 'ranking'" class="td-num font-mono">
                {{ getLatestJump(athlete)?.gate ?? '-' }}
              </td>
              <td v-if="fisTab === 'ranking'" class="td-num font-mono">
                {{ formatCombinedWGComp(getLatestJump(athlete)) }}
              </td>
              <template v-if="fisTab === 'judges'">
                <td
                  v-for="jIdx in 5"
                  :key="'jd_' + jIdx"
                  class="td-num font-mono td-judge"
                  :class="{
                    'is-dropped': getDroppedJudgeIndexes(getLatestJump(athlete)?.judge_scores).has(jIdx - 1),
                  }"
                >
                  {{
                    getLatestJump(athlete)?.judge_scores?.[jIdx - 1] != null
                      ? formatNumber(getLatestJump(athlete)!.judge_scores![jIdx - 1], 1)
                      : '-'
                  }}
                </td>
              </template>
              <td v-if="fisTab === 'ranking' || fisTab === 'judges'" class="td-num font-mono">
                {{ getLatestJump(athlete)?.judge_points != null ? formatNumber(getLatestJump(athlete)!.judge_points, 1) : '-' }}
              </td>
              <td v-if="fisTab === 'ranking' || fisTab === 'distance'" class="td-num font-mono">
                {{ getLatestJump(athlete)?.distance_points != null ? formatNumber(getLatestJump(athlete)!.distance_points, 1) : '-' }}
              </td>
              <td v-for="rNum in maxRoundsCount" :key="rNum" class="td-jump">
                <div v-if="athlete.jumps?.[rNum - 1]" class="jump-block">
                    <span class="distance-main font-mono">
                      {{ athlete.jumps[rNum - 1]?.distance != null ? `${formatNumber(athlete.jumps[rNum - 1]!.distance, 1)} m` : '—' }}
                    </span>
                  <span class="jump-sub">
                      <template v-if="athlete.jumps[rNum - 1]?.points != null">
                        {{ formatNumber(athlete.jumps[rNum - 1]!.points, 1) }} {{ t('common.pts') }}
                      </template>
                      <template v-if="athlete.jumps[rNum - 1]?.rank != null">
                        ({{ athlete.jumps[rNum - 1]!.rank }}.)
                      </template>
                    </span>
                  <span v-if="hasAnyTelemetry(athlete.jumps[rNum - 1])" class="jump-telemetry">
                      <span v-if="athlete.jumps[rNum - 1]?.speed != null">
                        {{ formatNumber(athlete.jumps[rNum - 1]!.speed, 1) }} km/h
                      </span>
                      <span v-if="athlete.jumps[rNum - 1]?.wind != null">
                        {{ formatSigned(athlete.jumps[rNum - 1]!.wind, 2) }} m/s
                      </span>
                      <span v-if="athlete.jumps[rNum - 1]?.gate != null">
                        B{{ athlete.jumps[rNum - 1]!.gate }}
                      </span>
                    </span>
                </div>
                <span v-else class="dim-dash">-</span>
              </td>
              <td class="td-total font-mono">
                <strong>{{ athlete.total_points != null ? formatNumber(athlete.total_points, 1) : '-' }}</strong>
              </td>
              <td class="td-num font-mono td-diff">
                <template v-if="getEntryDiff(athlete) != null && getEntryDiff(athlete)! < 0">
                  {{ formatSigned(getEntryDiff(athlete), 1) }}
                </template>
                <span v-else-if="getEntryDiff(athlete) === 0" class="dim-dash">0.0</span>
                <span v-else class="dim-dash">-</span>
              </td>
              <td v-if="hasRound2RankChanges" class="td-pr font-mono">
                <span
                  v-if="typeof athlete.rank_change === 'number'"
                  class="pr-badge"
                  :class="athlete.rank_change > 0 ? 'is-up' : athlete.rank_change < 0 ? 'is-down' : 'is-flat'"
                  :title="t('live.colRankChangeTitle')"
                >
                  {{ formatRankChangeText(athlete.rank_change) }}
                </span>
                <span v-else class="dim-dash">-</span>
              </td>
              <td v-if="hasCompetitionPoints && showSquadTools" class="td-points font-mono">
                  <span
                    class="comp-pts-chip"
                    :class="{ active: (athlete.competition_points || 0) > 0 }"
                  >
                    {{ (athlete.competition_points || 0) > 0 ? `+${athlete.competition_points}` : '-' }}
                  </span>
              </td>
            </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>

    <!-- PŁYWAJĄCY PASEK SUMY PKT / CENY -->
    <div v-if="selectedAthletes.length > 0 && !isIdleView" class="floating-squad-bar" role="region" :aria-label="t('sessionDetail.squadCompTitle')">
      <div class="fsb-stats">
        <span class="fsb-count">{{ selectedAthletes.length }}/8</span>
        <span class="fsb-pts">+{{ formatPtsValue(currentSelectionPoints) }} {{ activeScoreUnit }}</span>
        <span v-if="currentSelectionPrice > 0" class="fsb-price">
          {{ t('common.cost') }}: {{ currentSelectionPrice.toFixed(1) }}
        </span>
      </div>
      <div class="fsb-actions">
        <button
          v-if="allComparisonSquads.length > 0"
          type="button"
          class="fsb-btn primary"
          @click="openComparisonDrawer"
        >
          {{ t('live.floatingCompare') }}
        </button>
        <button type="button" class="fsb-btn ghost" @click="clearSelection">
          {{ t('common.clear') }}
        </button>
      </div>
    </div>

    <TcsKoModal
      :open="Boolean(koModalTarget)"
      :target="koModalTarget"
      @close="koModalTarget = null"
    />

    <MediaStatsModal
      :open="mediaStatsModal.open"
      :session-id="mediaStatsModal.sessionId"
      :place="mediaStatsModal.place"
      :fallback-doc-url="mediaStatsModal.fallbackUrl"
      @close="mediaStatsModal.open = false"
    />

    <Teleport to="body">
      <div
        v-if="confirmFinishOpen"
        class="live-confirm-backdrop"
        @click.self="closeFinishConfirmModal"
      >
        <div
          class="live-confirm-modal"
          role="dialog"
          aria-modal="true"
          :aria-label="t('live.confirmFinishTitle')"
        >
          <h4>{{ t('live.confirmFinishTitle') }}</h4>
          <p class="live-confirm-meta">
            <strong>{{ displayEventPlace }}</strong>
            <template v-if="formattedRoundLabel"> · {{ formattedRoundLabel }}</template>
            <template v-if="jumperCount > 0"> · {{ formatJumpersCount(jumperCount) }}</template>
          </p>
          <p class="live-confirm-desc">{{ t('live.confirmFinishDesc') }}</p>
          <div class="live-confirm-actions">
            <button
              type="button"
              class="btn-confirm-cancel"
              :disabled="isFinishingSession"
              @click="closeFinishConfirmModal"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="button"
              class="btn-confirm-submit"
              :disabled="isFinishingSession"
              @click="handleFinishLiveSession"
            >
              {{ isFinishingSession ? t('common.saving') : t('live.confirmFinishBtn') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.live-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.live-page.has-floating-bar {
  padding-bottom: 84px;
}

/* TOPBAR */
.live-topbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  background: #0f172a;
  color: #f8fafc;
  border: 1px solid #1e293b;
  border-radius: 10px;
  padding: 10px 14px;
}

.live-topbar-left,
.live-topbar-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.live-state-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 0.76rem;
  font-weight: 800;
  letter-spacing: 0.04em;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
}

.live-state-pill.st-live {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border-color: var(--color-danger-border);
}

.live-state-pill.st-starting_soon {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border-color: var(--color-warning-border);
}

.live-state-pill.st-finished {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border-color: var(--color-success-border);
}

.live-waiting-hero .live-state-pill {
  background: rgba(255, 255, 255, 0.08);
  color: #cbd5e1;
  border-color: rgba(148, 163, 184, 0.35);
}

.live-waiting-hero .live-state-pill.st-live {
  background: rgba(239, 68, 68, 0.2);
  color: #fecaca;
  border-color: rgba(239, 68, 68, 0.6);
}

.live-waiting-hero .live-state-pill.st-starting_soon {
  background: rgba(245, 158, 11, 0.2);
  color: #fde68a;
  border-color: rgba(245, 158, 11, 0.55);
}

.live-waiting-hero .live-state-pill.st-finished {
  background: rgba(16, 185, 129, 0.2);
  color: #a7f3d0;
  border-color: rgba(16, 185, 129, 0.5);
}

.state-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentColor;
}

.state-dot.pulsing {
  background: #ef4444;
  animation: liveDotPulse 1.4s ease-in-out infinite;
}

@keyframes liveDotPulse {
  0%, 100% {
    transform: scale(1);
    box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.7);
  }
  50% {
    transform: scale(1.15);
    box-shadow: 0 0 0 6px rgba(239, 68, 68, 0);
  }
}

.live-updated-label {
  font-size: 0.78rem;
  color: #94a3b8;
}

.live-paused-chip {
  font-size: 0.72rem;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  background: #334155;
  color: #e2e8f0;
}

.auto-refresh-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  font-size: 0.82rem;
  color: var(--color-text-secondary);
  user-select: none;
}

.auto-refresh-toggle input {
  position: absolute;
  opacity: 0;
  width: 0;
  height: 0;
}

.toggle-track {
  position: relative;
  width: 36px;
  height: 20px;
  border-radius: 999px;
  background: #334155;
  transition: background-color 0.2s;
  flex-shrink: 0;
}

.toggle-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #ffffff;
  transition: transform 0.2s;
}

.auto-refresh-toggle input:checked + .toggle-track {
  background: #0284c7;
}

.auto-refresh-toggle input:checked + .toggle-track .toggle-thumb {
  transform: translateX(16px);
}

.btn-live-refresh {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: #0284c7;
  color: #ffffff;
  border: none;
  border-radius: 7px;
  padding: 6px 12px;
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 0.15s;
}

.btn-live-refresh:hover:not(:disabled) {
  background: #0369a1;
}

.btn-live-refresh:disabled {
  opacity: 0.65;
  cursor: not-allowed;
}

.spin {
  display: inline-block;
  animation: liveSpin 0.9s linear infinite;
}

@keyframes liveSpin {
  to { transform: rotate(360deg); }
}

/* ADMIN CODEX */
.admin-codex-box {
  background: var(--color-surface-subtle);
  border-bottom: 1px solid var(--color-border-subtle);
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 0.84rem;
}

.admin-codex-box summary {
  cursor: pointer;
  font-weight: 700;
  color: var(--color-text-secondary);
  display: flex;
  align-items: center;
  gap: 8px;
  list-style: none;
}

.codex-active-tag {
  background: var(--color-info-soft);
  color: var(--color-info-text);
  font-size: 0.72rem;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 999px;
}

.admin-codex-form {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}

.codex-input {
  background: var(--color-surface);
  color: var(--color-text);
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 6px 10px;
  font-size: 0.84rem;
  width: 170px;
  max-width: 100%;
}

.btn-codex-apply,
.btn-codex-reset {
  border: none;
  border-radius: 6px;
  padding: 6px 12px;
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
}

.btn-codex-apply {
  background: var(--color-primary);
  color: #ffffff;
}

.btn-codex-reset {
  background: var(--color-border);
  color: var(--color-text-secondary);
}

/* ERROR */
.live-error-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border: 1px solid var(--color-danger-border);
  border-radius: 8px;
  padding: 10px 14px;
  font-size: 0.86rem;
  font-weight: 600;
}

.btn-retry-inline {
  background: var(--color-danger);
  color: #ffffff;
  border: none;
  border-radius: 6px;
  padding: 5px 10px;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
}

/* IDLE CARD */
.live-idle-card {
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border-subtle);
  border-radius: 12px;
  padding: 36px 24px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  box-shadow: var(--shadow-card);
}

.idle-icon {
  font-size: 2.6rem;
}

.live-idle-card h2 {
  margin: 0;
  font-size: 1.35rem;
  color: var(--color-text);
}

.idle-sub {
  margin: 0;
  color: var(--color-text-muted);
  max-width: 540px;
  font-size: 0.92rem;
  line-height: 1.5;
}

.idle-next-event {
  width: 100%;
  max-width: 480px;
  background: var(--color-surface-subtle);
  border-bottom: 1px solid var(--color-border-subtle);
  border-radius: 10px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 6px;
}

.idle-next-eyebrow {
  font-size: 0.72rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--color-primary);
}

.idle-tour-label {
  font-size: 0.76rem;
  font-weight: 700;
  color: var(--color-text-secondary);
  letter-spacing: 0.02em;
}

.idle-next-main {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 1.05rem;
  color: var(--color-text);
}

.idle-place-row {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
}

.idle-cat-chip {
  font-size: 0.7rem;
  font-weight: 800;
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--color-info-soft);
  color: var(--color-info-text);
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.idle-next-title {
  font-size: 0.88rem;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.idle-next-meta {
  display: flex;
  justify-content: center;
  align-items: center;
  flex-wrap: nowrap;
  gap: 8px;
  margin-top: 6px;
}

.idle-next-meta.is-pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  width: 100%;
  max-width: 280px;
  margin-left: auto;
  margin-right: auto;
}

.idle-countdown-box {
  margin-top: 10px;
  padding: 10px 14px;
  border-radius: 8px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.idle-countdown-label {
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--color-text-muted);
}

.idle-countdown-value {
  font-size: 1.35rem;
  font-weight: 800;
  color: var(--color-primary);
  letter-spacing: 0.02em;
  font-variant-numeric: tabular-nums;
}

.tb-countdown-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: 6px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-size: 0.78rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.idle-meta-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  color: var(--color-text);
  font-size: 0.78rem;
  font-weight: 700;
  padding: 5px 10px;
  border-radius: 999px;
  white-space: nowrap;
}

.idle-meta-chip.is-trial {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.idle-meta-chip.is-prelim-note {
  font-weight: 600;
  color: var(--color-text-secondary);
}

.idle-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
  margin-top: 6px;
}

.btn-idle-primary,
.btn-idle-secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 9px 16px;
  border-radius: 8px;
  font-size: 0.88rem;
  font-weight: 700;
  text-decoration: none;
  cursor: pointer;
}

.btn-idle-primary {
  background: var(--color-primary);
  color: #ffffff;
  border: none;
}

.btn-idle-primary:hover {
  background: var(--color-primary-hover);
}

.btn-idle-secondary {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
}

/* KARTA OCZEKIWANIA HERO (styl spójny z DashboardView.vue) */
.live-waiting-hero {
  background: var(--color-hero-bg);
  color: var(--color-hero-text);
  border: 1px solid var(--color-hero-border);
  border-radius: 16px;
  padding: 1.25rem 1.4rem 1rem;
  box-shadow: var(--shadow-elevated);
}

.lwh-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.65rem;
  flex-wrap: wrap;
  margin-bottom: 0.9rem;
}

.lwh-top-left {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  flex-wrap: wrap;
  min-width: 0;
}

.idle-top-bar {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--color-border-subtle);
}

.at-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 9px 14px;
  border-bottom: 1px solid var(--color-border-subtle);
  background: var(--color-surface);
}

.at-header-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.live-options-drawer.in-panel {
  width: 100%;
  text-align: left;
  border-radius: 10px;
}

.live-options-drawer.in-hero {
  margin-bottom: 1rem;
  background: rgba(15, 23, 42, 0.72);
  border-color: var(--color-hero-border);
  color: var(--color-hero-text);
}

.live-options-drawer.in-hero .auto-refresh-toggle,
.live-options-drawer.in-hero .toggle-text {
  color: var(--color-hero-text);
}

.live-options-drawer.in-ticker {
  border: none;
  border-bottom: 1px solid var(--color-border-subtle);
  border-radius: 0;
  background: var(--color-surface-subtle);
}

.btn-live-icon.is-hero,
.btn-live-options.is-hero {
  background: rgba(255, 255, 255, 0.08);
  border-color: var(--color-hero-border);
  color: var(--color-hero-text);
}

.btn-live-icon.is-hero:hover:not(:disabled),
.btn-live-options.is-hero:hover,
.btn-live-options.is-hero.open {
  background: rgba(56, 189, 248, 0.22);
  border-color: rgba(56, 189, 248, 0.55);
  color: #ffffff;
}

.lwh-eyebrow {
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-hero-muted);
}

.lwh-hill-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.25rem 0.7rem;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid var(--color-hero-border);
  color: var(--color-hero-text);
  font-size: 0.75rem;
  font-weight: 600;
}

.lwh-grid {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 1.25rem;
  flex-wrap: wrap;
}

.lwh-main {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  min-width: 0;
  flex: 1 1 300px;
}

.lwh-tour-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.lwh-tour-label {
  display: inline-flex;
  align-items: center;
  font-size: 0.74rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--color-cyan);
}

.lwh-place-row {
  display: flex;
  align-items: center;
  gap: 0.85rem;
}

.lwh-place-copy {
  min-width: 0;
}

.lwh-title {
  margin: 0;
  font-size: clamp(1.35rem, 3.2vw, 1.9rem);
  font-weight: 800;
  letter-spacing: -0.03em;
  line-height: 1.1;
  color: var(--color-hero-text);
}

.lwh-sub {
  margin: 0.2rem 0 0;
  font-size: 0.86rem;
  color: var(--color-hero-muted);
}

.lwh-datetime {
  display: inline-flex;
  align-items: baseline;
  gap: 0.5rem;
  flex-wrap: wrap;
  color: var(--color-hero-text);
  margin-top: 0.1rem;
}

.lwh-datetime :deep(.app-icon) {
  align-self: center;
  color: var(--color-cyan);
}

.lwh-date-val {
  font-size: clamp(1.05rem, 2.2vw, 1.3rem);
  font-weight: 700;
  letter-spacing: -0.02em;
}

.lwh-time-val {
  font-size: clamp(1rem, 2vw, 1.2rem);
  font-weight: 600;
  color: var(--color-cyan);
}

.lwh-trial-chip {
  font-size: 0.78rem;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(56, 189, 248, 0.16);
  border: 1px solid rgba(56, 189, 248, 0.38);
  color: var(--color-cyan);
}

.lwh-side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  flex: 0 0 auto;
}

.lwh-countdown {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.35rem;
}

.lwh-countdown-eyebrow {
  font-size: 0.68rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.07em;
  color: var(--color-hero-muted);
}

.lwh-countdown-units {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

.lwh-cd-unit {
  display: inline-flex;
  align-items: baseline;
  gap: 0.18rem;
  padding: 0.35rem 0.6rem;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.07);
  border: 1px solid var(--color-hero-border);
}

.lwh-cd-num {
  font-size: 1.08rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--color-hero-text);
}

.lwh-cd-lbl {
  font-size: 0.68rem;
  font-weight: 600;
  color: var(--color-hero-muted);
}

.lwh-starting-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.38rem 0.78rem;
  border-radius: 8px;
  background: rgba(245, 158, 11, 0.16);
  border: 1px solid rgba(245, 158, 11, 0.42);
  color: #fde68a;
  font-size: 0.84rem;
  font-weight: 700;
}

.lwh-waiting-footer {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  margin-top: 1.05rem;
  padding-top: 0.78rem;
  border-top: 1px solid rgba(255, 255, 255, 0.09);
  font-size: 0.82rem;
  color: var(--color-hero-muted);
  text-align: center;
}

.lwh-waiting-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-cyan);
  opacity: 0.85;
  flex-shrink: 0;
}

/* HEADER CARD */
.live-header-card {
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border-subtle);
  border-radius: 10px;
  padding: 16px 20px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  box-shadow: var(--shadow-card);
}

.live-header-place-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.live-header-place-row h1 {
  margin: 0;
  font-size: 1.45rem;
  font-weight: 800;
  color: var(--color-text);
}

.live-round-badge {
  background: var(--color-primary);
  color: #ffffff;
  font-size: 0.78rem;
  font-weight: 800;
  padding: 3px 10px;
  border-radius: 999px;
}

.live-meta-badge {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.76rem;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 6px;
}

.live-header-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 6px;
  font-size: 0.84rem;
  color: var(--color-text-secondary);
}

.live-team-chip {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  font-size: 0.72rem;
  font-weight: 700;
  padding: 1px 7px;
  border-radius: 999px;
}

.live-header-links {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.btn-session-link {
  background: var(--color-primary-soft);
  color: var(--color-primary);
  border: 1px solid var(--color-info-border);
  padding: 6px 12px;
  border-radius: 7px;
  font-size: 0.8rem;
  font-weight: 700;
  text-decoration: none;
}

.btn-session-link.ghost {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border-color: var(--color-border);
}

/* SPOTLIGHT: TERAZ / OSTATNI + NASTĘPNY */
.live-spotlight-grid {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(240px, 1fr);
  gap: 12px;
}

.spotlight-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: 12px;
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  box-shadow: var(--shadow-card);
}

.spotlight-card.current {
  background: var(--color-hero-bg);
  color: var(--color-hero-text);
  border: 1px solid var(--color-hero-border);
  border-left: 4px solid var(--color-live);
  box-shadow: var(--shadow-elevated);
}

.spotlight-card.next {
  border-left: 4px solid var(--color-primary);
}

.spotlight-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 0.72rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--color-hero-muted);
}

.spotlight-eyebrow.next {
  color: var(--color-primary);
}

.eyebrow-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--color-live);
}

.spotlight-athlete-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.spotlight-identity {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.spotlight-bib {
  background: rgba(255, 255, 255, 0.12);
  color: var(--color-hero-text);
  border: 1px solid var(--color-hero-border);
  font-size: 0.8rem;
  font-weight: 800;
  padding: 3px 8px;
  border-radius: 6px;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.spotlight-bib.next {
  background: var(--color-primary-soft);
  color: var(--color-primary);
  border-color: transparent;
}

.spotlight-name {
  font-size: 1.2rem;
  font-weight: 800;
  color: var(--color-hero-text);
  text-decoration: none;
}

.spotlight-name.next {
  font-size: 1rem;
  color: var(--color-text);
}

.spotlight-name.link:hover {
  color: var(--color-cyan);
  text-decoration: underline;
}

.spotlight-name.next.link:hover {
  color: var(--color-primary);
}

.spotlight-rank-chip {
  background: rgba(245, 158, 11, 0.2);
  color: #fde68a;
  border: 1px solid rgba(245, 158, 11, 0.45);
  border-radius: 999px;
  padding: 3px 10px;
  font-size: 0.8rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.spotlight-metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 8px;
}

.metric-tile {
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid var(--color-hero-border);
  border-radius: 8px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.metric-tile.primary {
  background: rgba(14, 165, 233, 0.14);
  border-color: rgba(56, 189, 248, 0.35);
}

.metric-label {
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-hero-muted);
}

.metric-value {
  font-size: 1rem;
  color: var(--color-hero-text);
  font-variant-numeric: tabular-nums lining-nums;
}

.metric-sub {
  font-size: 0.74rem;
  font-weight: 600;
  color: var(--color-hero-muted);
  margin-left: 3px;
}

.next-meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.next-meta-chip {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.76rem;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  font-variant-numeric: tabular-nums;
}

/* KOMUNIKATY JURY */
.jury-messages-bar {
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  border-radius: 10px;
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.jury-label {
  font-size: 0.74rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--color-warning-text);
}

.jury-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.jury-item {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 0.84rem;
  color: var(--color-warning-text);
}

.jury-time {
  font-size: 0.74rem;
  font-weight: 700;
  background: rgba(217, 119, 6, 0.14);
  padding: 1px 6px;
  border-radius: 4px;
  flex-shrink: 0;
}

/* PORÓWNYWARKA SKŁADÓW */
.smart-package-hub {
  background: #0f172a;
  border: 1px solid #334155;
  border-radius: 10px;
  color: #ffffff;
  overflow: hidden;
  box-shadow: 0 4px 12px -2px rgba(15, 23, 42, 0.2);
}

.hub-main-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 16px;
  background: #1e293b;
  border-bottom: 1px solid #334155;
  gap: 12px;
  flex-wrap: wrap;
}

.hub-left,
.hub-center,
.hub-right {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.hub-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.94rem;
  color: #38bdf8;
}

.selection-pill {
  display: flex;
  align-items: center;
  gap: 6px;
  background: #0f172a;
  padding: 3px 8px;
  border-radius: 12px;
  border: 1px solid #334155;
}

.selection-pill.active {
  border-color: #38bdf8;
}

.selection-pill.full {
  border-color: #f59e0b;
}

.dots-meter {
  display: flex;
  gap: 3px;
}

.dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #475569;
}

.dot.filled {
  background: #38bdf8;
}

.selection-pill.full .dot.filled {
  background: #f59e0b;
}

.count-text {
  font-size: 0.78rem;
  font-weight: 700;
  color: #cbd5e1;
}

.active-score {
  display: flex;
  align-items: baseline;
  gap: 6px;
  background: #0f172a;
  padding: 4px 12px;
  border-radius: 6px;
  border: 1px solid rgba(56, 189, 248, 0.3);
}

.score-caption {
  font-size: 0.72rem;
  color: #94a3b8;
  text-transform: uppercase;
}

.score-val {
  font-size: 1.1rem;
  font-weight: 800;
  color: #38bdf8;
}

.score-price {
  font-size: 0.78rem;
  color: #cbd5e1;
}

.hub-hint {
  color: #94a3b8;
  font-size: 0.8rem;
}

.btn-toggle-drawer {
  background: #0284c7;
  color: #ffffff;
  border: none;
  padding: 6px 12px;
  border-radius: 6px;
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.btn-toggle-drawer:hover,
.btn-toggle-drawer.open {
  background: #0369a1;
}

.btn-esm-connect-link {
  border: 1px solid #38bdf8;
  background: rgba(56, 189, 248, 0.14);
  color: #bae6fd;
  font-size: 0.78rem;
  font-weight: 700;
  padding: 5px 10px;
  border-radius: 6px;
  text-decoration: none;
}

.btn-clear-micro {
  background: none;
  border: 1px solid #475569;
  color: #94a3b8;
  padding: 5px 10px;
  border-radius: 6px;
  font-size: 0.76rem;
  cursor: pointer;
}

.btn-clear-micro:hover {
  color: #f87171;
  border-color: #f87171;
}

.selection-detail-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 16px;
  background: #0b132b;
  border-bottom: 1px solid #1e293b;
  flex-wrap: wrap;
}

.selected-chips-scroll {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  flex: 1;
}

.athlete-micro-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  background: #1e293b;
  border: 1px solid #334155;
  color: #e2e8f0;
  padding: 3px 8px;
  border-radius: 12px;
  font-size: 0.78rem;
}

.chip-name {
  max-width: 130px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chip-price {
  color: #94a3b8;
  font-size: 0.74rem;
}

.chip-pts {
  color: #38bdf8;
}

.chip-x {
  background: none;
  border: none;
  color: #94a3b8;
  cursor: pointer;
  padding: 0 1px;
}

.quick-save-form {
  display: flex;
  gap: 6px;
  align-items: center;
}

.save-input-compact {
  background: #1e293b;
  border: 1px solid #475569;
  border-radius: 4px;
  color: #ffffff;
  padding: 5px 9px;
  font-size: 0.8rem;
  min-width: 170px;
}

.btn-save-compact {
  background: #10b981;
  color: #064e3b;
  font-weight: 700;
  border: none;
  padding: 5px 10px;
  border-radius: 4px;
  font-size: 0.8rem;
  cursor: pointer;
  white-space: nowrap;
}

.drawer-content {
  padding: 14px 16px;
}

.drawer-header-flex {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 12px;
}

.drawer-title {
  display: block;
  font-weight: 700;
  color: #e2e8f0;
  font-size: 0.9rem;
}

.drawer-subtitle {
  color: #94a3b8;
  font-size: 0.78rem;
}

.drawer-esm-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}

.esm-scope-switch {
  display: inline-flex;
  background: #1e293b;
  border: 1px solid #334155;
  border-radius: 8px;
  padding: 2px;
  gap: 2px;
}

.scope-btn {
  border: none;
  background: transparent;
  color: #cbd5e1;
  font-size: 0.76rem;
  font-weight: 700;
  padding: 4px 8px;
  border-radius: 6px;
  cursor: pointer;
}

.scope-btn.active {
  background: #0284c7;
  color: #ffffff;
}

.btn-esm-action {
  border: 1px solid #38bdf8;
  background: rgba(56, 189, 248, 0.14);
  color: #e0f2fe;
  font-size: 0.78rem;
  font-weight: 700;
  padding: 5px 10px;
  border-radius: 7px;
  cursor: pointer;
}

.esm-action-msg {
  margin: 0 0 10px;
  font-size: 0.82rem;
  color: #bae6fd;
  background: rgba(2, 132, 199, 0.25);
  padding: 6px 10px;
  border-radius: 6px;
}

.packages-compact-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(270px, 1fr));
  gap: 12px;
}

.pkg-compact-card {
  background: #1e293b;
  border: 1px solid #334155;
  border-radius: 6px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pkg-compact-card.is-leader {
  border-color: #eab308;
  background: linear-gradient(180deg, rgba(234, 179, 8, 0.1) 0%, #1e293b 100%);
}

.card-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}

.title-with-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.squad-origin-tag {
  font-size: 0.68rem;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 5px;
  background: #334155;
  color: #e2e8f0;
  white-space: nowrap;
}

.pkg-label {
  color: #38bdf8;
  font-size: 0.86rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.card-corner-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.btn-apply-micro {
  background: #334155;
  color: #e2e8f0;
  border: none;
  padding: 3px 7px;
  border-radius: 4px;
  font-size: 0.72rem;
  font-weight: 600;
  cursor: pointer;
}

.btn-delete-micro {
  background: none;
  border: none;
  cursor: pointer;
  font-size: 0.82rem;
}

.btn-edit-micro {
  background: none;
  border: none;
  cursor: pointer;
  font-size: 0.8rem;
  opacity: 0.8;
}

.btn-edit-micro:hover {
  opacity: 1;
}

.btn-save-edit-micro {
  background: #2563eb;
  color: #ffffff;
}

.pkg-compact-card.is-editing {
  border: 1px solid #3b82f6;
}

.pkg-edit-input {
  flex: 1;
  min-width: 0;
  background: #0f172a;
  color: #f8fafc;
  border: 1px solid #475569;
  border-radius: 4px;
  padding: 3px 7px;
  font-size: 0.8rem;
  font-weight: 600;
}

.pkg-edit-hint {
  margin: 2px 0 0;
  font-size: 0.72rem;
  color: #93c5fd;
  line-height: 1.3;
}

.ath-pill-remove {
  background: none;
  border: none;
  color: #94a3b8;
  cursor: pointer;
  font-size: 0.78rem;
  padding: 0 2px;
}

.ath-pill-remove:hover {
  color: #f87171;
}

.card-score-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: #0f172a;
  padding: 6px 10px;
  border-radius: 4px;
  gap: 6px;
  flex-wrap: wrap;
}

.score-cluster {
  display: flex;
  align-items: baseline;
  gap: 4px;
}

.pts-big {
  font-size: 1.2rem;
  font-weight: 800;
  color: #22c55e;
}

.pts-unit {
  font-size: 0.74rem;
  color: #94a3b8;
}

.score-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.leader-badge {
  background: rgba(234, 179, 8, 0.2);
  color: #facc15;
  font-size: 0.72rem;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 4px;
}

.delta-badge,
.count-tag,
.price-tag {
  font-size: 0.74rem;
  color: #94a3b8;
}

.compact-athletes-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
  max-height: 150px;
  overflow-y: auto;
}

.ath-pill {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.76rem;
  padding: 3px 6px;
  background: #0f172a;
  border-radius: 3px;
  gap: 6px;
}

.ath-pill-name {
  color: #cbd5e1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex: 1;
}

.ath-pill-price {
  color: #94a3b8;
}

.ath-pill-pts {
  color: #22c55e;
  font-weight: 700;
}

.ath-pill-pts.zero {
  color: #64748b;
  font-weight: 400;
}

/* TABELA WYNIKÓW */
.live-results-card {
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border-subtle);
  border-radius: 10px;
  padding: 16px 18px;
  box-shadow: var(--shadow-card);
}

.results-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 12px;
}

.toolbar-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.toolbar-left h2 {
  margin: 0;
  font-size: 1.1rem;
  color: var(--color-text);
}

.results-count {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.74rem;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
}

.toolbar-right {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.table-tip {
  color: var(--color-text-muted);
  font-size: 0.78rem;
}

.live-empty-entries {
  text-align: center;
  color: var(--color-text-muted);
  padding: 28px 16px;
  background: var(--color-surface-subtle);
  border-radius: 8px;
  border: 1px dashed var(--color-border);
}

.table-responsive {
  overflow-x: auto;
}

.results-table tbody tr {
  cursor: pointer;
}

.results-table tr.row-esm-starter:not(.row-selected) { background: rgba(245, 158, 11, 0.06); }
.results-table tr.row-esm-bench:not(.row-selected) { background: var(--color-surface-subtle); }
.results-table tr.row-selected { background: var(--color-primary-soft) !important; }
.results-table tr.row-selected td:first-child { box-shadow: inset 3px 0 0 var(--color-primary); }

.bib-clean {
  color: var(--color-text-muted);
  font-size: 0.84em;
}
.price-clean {
  font-weight: 600;
  color: var(--color-text-secondary);
}
.esm-tag-inline {
  margin-left: 6px;
}
.esm-tag-inline.muted {
  opacity: 0.72;
}

.smart-checkbox {
  width: 16px;
  height: 16px;
  accent-color: var(--color-primary);
  cursor: pointer;
}

.rank-badge {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 0.78rem;
  font-weight: 800;
  padding: 2px 6px;
  border-radius: 6px;
}

.rank-badge.gold { background: var(--color-warning-soft); color: var(--color-warning-text); }
.rank-badge.silver { background: var(--color-surface-subtle); color: var(--color-text-secondary); }
.rank-badge.bronze { background: rgba(234, 88, 12, 0.16); color: #ea580c; }

.bib-tag {
  display: inline-block;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.72rem;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 4px;
}

.athlete-link {
  color: var(--color-text);
  font-weight: 700;
  text-decoration: none;
}

.athlete-link:hover {
  color: var(--color-primary);
  text-decoration: underline;
}

.athlete-name-plain {
  font-weight: 700;
  color: var(--color-text);
}

.status-dns {
  margin-left: 6px;
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  font-size: 0.68rem;
  font-weight: 800;
  padding: 1px 5px;
  border-radius: 4px;
}

.esm-badge {
  display: inline-flex;
  align-items: center;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 0.7rem;
  font-weight: 700;
}

.esm-badge.esm-starter {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}

.esm-badge.esm-bench {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
}

.price-chip {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.74rem;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 6px;
}

.jump-block {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.distance-main {
  font-weight: 700;
  color: var(--color-text);
}

.jump-sub {
  font-size: 0.74rem;
  color: var(--color-text-muted);
}

.jump-telemetry {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 0.68rem;
  color: var(--color-text-secondary);
}

.comp-pts-chip {
  font-weight: 600;
  color: var(--color-text-muted);
}

.comp-pts-chip.active {
  color: var(--color-primary);
  font-weight: 700;
}

.dim-dash {
  color: var(--color-text-muted);
}

.font-mono {
  font-variant-numeric: tabular-nums;
}

/* MOBILE VIEW SWITCH & CARDS */
.mobile-only {
  display: none;
}

.s-view-switch {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 2px;
  gap: 2px;
}

.s-switch-btn {
  border: none;
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 0.74rem;
  font-weight: 700;
  padding: 4px 8px;
  border-radius: 6px;
  cursor: pointer;
}

.s-switch-btn.active {
  background: var(--color-primary);
  color: #ffffff;
}

.session-mobile-list {
  flex-direction: column;
  gap: 8px;
}

.live-m-card {
  border-bottom: 1px solid var(--color-border-subtle);
  border-radius: 10px;
  padding: 10px 11px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: var(--color-surface);
  cursor: pointer;
}

.live-m-card.podium-gold { background: rgba(245, 158, 11, 0.1); }
.live-m-card.podium-silver { background: rgba(148, 163, 184, 0.08); }
.live-m-card.podium-bronze { background: rgba(234, 88, 12, 0.08); }
.live-m-card.row-esm-starter:not(.row-selected) { background: rgba(245, 158, 11, 0.08); }
.live-m-card.row-selected {
  background: var(--color-primary-soft);
  border-color: var(--color-primary);
}

.lm-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
}

.lm-left {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  min-width: 0;
  flex: 1;
}

.lm-name-wrap {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.lm-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}

.lm-tags .esm-badge,
.lm-tags .status-dns {
  margin-left: 0;
}

.lm-right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  flex-shrink: 0;
}

.lm-jumps-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(84px, 1fr));
  gap: 6px;
  background: var(--color-surface-subtle);
  border-radius: 8px;
  padding: 7px 8px;
}

.lm-jump-box {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.lm-jump-box.total {
  align-items: flex-end;
  text-align: right;
}

.lm-j-label {
  font-size: 0.65rem;
  font-weight: 700;
  text-transform: uppercase;
  color: var(--color-text-muted);
}

.lm-total-val {
  font-size: 0.88rem;
  color: var(--color-text);
}

/* FLOATING BOTTOM BAR */
.floating-squad-bar {
  position: fixed;
  left: 50%;
  bottom: 14px;
  transform: translateX(-50%);
  z-index: 9500;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  background: #0f172a;
  color: #f8fafc;
  border: 1px solid #38bdf8;
  border-radius: 999px;
  padding: 8px 14px;
  box-shadow: 0 14px 30px rgba(15, 23, 42, 0.35);
  max-width: calc(100vw - 24px);
}

.fsb-stats {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 0.84rem;
  white-space: nowrap;
}

.fsb-count {
  background: #1e293b;
  color: #38bdf8;
  font-weight: 800;
  padding: 2px 8px;
  border-radius: 999px;
}

.fsb-pts {
  font-weight: 800;
  color: #22c55e;
}

.fsb-price {
  color: #cbd5e1;
  font-size: 0.78rem;
}

.fsb-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.fsb-btn {
  border-radius: 999px;
  padding: 6px 12px;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}

.fsb-btn.primary {
  background: #0284c7;
  color: #ffffff;
  border: none;
}

.fsb-btn.ghost {
  background: transparent;
  color: #cbd5e1;
  border: 1px solid #475569;
}

/* RESPONSYWNOŚĆ */
@media (max-width: 900px) {
  .live-spotlight-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 768px) {
  .mobile-only {
    display: flex;
  }

  .desktop-only {
    display: none;
  }

  .live-results-card {
    padding: 12px;
  }

  .live-header-card {
    padding: 12px 14px;
  }

  .live-header-place-row h1 {
    font-size: 1.2rem;
  }

  .live-waiting-hero {
    padding: 1.05rem 1.1rem 0.9rem;
    border-radius: 14px;
  }

  .lwh-grid {
    flex-direction: column;
    align-items: stretch;
    gap: 1rem;
  }

  .lwh-main {
    flex: 0 0 auto;
    width: 100%;
  }

  .lwh-side {
    align-items: stretch;
    width: 100%;
  }

  .lwh-countdown {
    align-items: flex-start;
  }

  .lwh-countdown-units {
    width: 100%;
    flex-wrap: nowrap;
  }

  .lwh-cd-unit {
    flex: 1 1 0;
    justify-content: center;
  }

  .floating-squad-bar {
    left: 10px;
    right: 10px;
    transform: none;
    border-radius: 14px;
    flex-wrap: wrap;
    justify-content: space-between;
  }

  .fsb-price {
    display: none;
  }

  .quick-save-form {
    width: 100%;
  }

  .save-input-compact {
    flex: 1;
    min-width: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .state-dot.pulsing,
  .spin {
    animation: none !important;
  }
}

/* ================================
   FIS-LIVE BOARD & TABS
   ================================ */
.live-sessions-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  padding: 2px 0 4px;
}

.live-sess-pill {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text-secondary);
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.14s ease;
}

.live-sess-pill.active {
  background: #0a2a7a;
  color: #ffffff;
  border-color: #0a2a7a;
}

:global(:root[data-theme="dark"]) .live-sess-pill.active {
  background: #1d4ed8;
  border-color: #3b82f6;
}

.ls-time {
  opacity: 0.75;
  font-size: 0.7rem;
  font-weight: 600;
}

.ls-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: #10b981;
}

.fis-board {
  border-radius: 12px;
  overflow: hidden;
  border: 2px solid #0a2a7a;
  background: var(--color-surface);
  box-shadow: 0 8px 24px rgba(10, 42, 122, 0.12);
}

:global(:root[data-theme="dark"]) .fis-board {
  border-color: #2563eb;
}

.fis-board-head,
.fis-board-row {
  display: grid;
  grid-template-columns: 54px 44px minmax(0, 1fr) 74px 62px 68px 42px;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
}

.fis-board-head {
  background: #0a2a7a;
  color: rgba(255, 255, 255, 0.9);
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.fis-board-row {
  font-size: 0.86rem;
  color: var(--color-text);
  border-bottom: 1px solid var(--color-border-subtle);
}

.fis-board-row.row-next {
  background: rgba(14, 165, 233, 0.06);
}

.fis-board-row.row-last {
  background: var(--color-surface);
  font-weight: 700;
}

.fb-lbl {
  font-size: 0.74rem;
  font-weight: 800;
  text-transform: uppercase;
  color: #0a2a7a;
}

:global(:root[data-theme="dark"]) .fb-lbl {
  color: #60a5fa;
}

.fb-link {
  color: inherit;
  text-decoration: none;
}

.fb-link:hover {
  text-decoration: underline;
}

.fb-nsa {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.74rem;
  font-weight: 700;
  color: var(--color-text-secondary);
}

.fb-num,
.fb-rk {
  text-align: right;
}

.fb-pts {
  color: #0a2a7a;
  font-weight: 800;
}

:global(:root[data-theme="dark"]) .fb-pts {
  color: #38bdf8;
}

.fis-board-waiting {
  padding: 12px 14px;
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--color-text-muted);
  text-align: center;
  border-bottom: 1px solid var(--color-border-subtle);
}

.fis-board-tobeat {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  background: rgba(250, 204, 21, 0.14);
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--color-text);
  border-bottom: 1px solid var(--color-border-subtle);
}

.tb-dot {
  width: 10px;
  height: 10px;
  border-radius: 999px;
  background: #facc15;
  border: 1px solid #ca8a04;
}

.fis-telemetry-strip {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  background: #64748b;
  color: #ffffff;
  border-bottom: 1px solid rgba(255, 255, 255, 0.16);
}

.fis-judges-strip {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  background: #e2e8f0;
  color: #0f172a;
}

:global(:root[data-theme="dark"]) .fis-judges-strip {
  background: #1e293b;
  color: #f8fafc;
}

.ft-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 6px 4px;
  border-right: 1px solid rgba(148, 163, 184, 0.25);
  font-size: 0.78rem;
}

.ft-cell:last-child {
  border-right: none;
}

.ft-lbl {
  font-size: 0.65rem;
  font-weight: 700;
  opacity: 0.85;
  text-transform: uppercase;
}

.ft-cell.dropped strong {
  text-decoration: line-through;
  opacity: 0.55;
}

.ft-cell.total strong {
  font-weight: 900;
}

.fis-tabs-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  border-bottom: 2px solid var(--color-border-subtle);
  margin-bottom: 10px;
}

.fis-tab-btn {
  flex: 0 0 auto;
  padding: 9px 14px;
  border: none;
  border-bottom: 3px solid transparent;
  margin-bottom: -2px;
  background: transparent;
  color: var(--color-text-muted);
  font-size: 0.76rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  cursor: pointer;
  transition: color 0.14s ease, border-color 0.14s ease;
}

.fis-tab-btn.active {
  color: #0a2a7a;
  border-bottom-color: #0a2a7a;
}

:global(:root[data-theme="dark"]) .fis-tab-btn.active {
  color: #60a5fa;
  border-bottom-color: #3b82f6;
}

.fis-table th.th-num,
.fis-table td.td-num {
  text-align: right;
  white-space: nowrap;
  font-size: 0.82rem;
}

.td-diff {
  color: var(--color-text-muted);
}

tr.row-last-jumped:not(.row-selected) td {
  background: rgba(245, 158, 11, 0.12) !important;
}

tr.row-last-jumped:not(.row-selected) td:first-child {
  box-shadow: inset 3px 0 0 #f59e0b;
}

tr.row-on-bar:not(.row-selected) td {
  background: rgba(16, 185, 129, 0.12) !important;
}

tr.row-on-bar:not(.row-selected) td:first-child {
  box-shadow: inset 3px 0 0 #10b981;
}

.td-judge.is-dropped {
  text-decoration: line-through;
  opacity: 0.5;
}

.live-state-pill {
  display: inline-flex;
  align-items: center;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 0.66rem;
  font-weight: 800;
  line-height: 1.35;
  vertical-align: middle;
}

.live-state-pill.compact {
  margin-left: 2px;
  padding: 0 5px;
  font-size: 0.6rem;
  flex-shrink: 0;
}

.live-state-pill.is-onbar {
  background: rgba(16, 185, 129, 0.18);
  color: #047857;
  border: 1px solid rgba(16, 185, 129, 0.4);
}

:global(:root[data-theme="dark"]) .live-state-pill.is-onbar {
  color: #34d399;
}

.live-state-pill.is-next {
  background: rgba(2, 132, 199, 0.14);
  color: #0369a1;
  border: 1px solid rgba(2, 132, 199, 0.35);
}

:global(:root[data-theme="dark"]) .live-state-pill.is-next {
  color: #38bdf8;
}

.live-state-pill.is-done {
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
  border: 1px solid var(--color-border-subtle);
}

/* ===================================
   FANTASKI ALPINE LITE LIVE DESIGN
   =================================== */
.live-topbar.lite {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 12px;
  border: 1px solid var(--color-border-subtle);
  background: var(--color-surface);
}

.tb-title-inline {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 0.9rem;
  color: var(--color-text);
}

.tb-title-inline strong {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tb-round-chip {
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--color-primary-soft);
  color: var(--color-primary-hover);
  font-size: 0.7rem;
  font-weight: 800;
  white-space: nowrap;
}

.tb-time-inline {
  font-size: 0.74rem;
  color: var(--color-text-muted);
  white-space: nowrap;
}

.btn-live-icon {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text);
  font-size: 1rem;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.btn-live-options {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 10px;
  border-radius: 9px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}

.btn-live-options.open {
  border-color: var(--color-primary);
  color: var(--color-primary-hover);
  background: var(--color-primary-soft);
}

.opt-caret {
  font-size: 0.65rem;
}

.live-options-drawer {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
}

.lo-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.lo-chip-btn,
.lo-chip-link {
  display: inline-flex;
  align-items: center;
  padding: 6px 11px;
  border-radius: 8px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.78rem;
  font-weight: 700;
  text-decoration: none;
  cursor: pointer;
}

.lo-chip-btn.active {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary-hover);
}

.lo-chip-btn.finish {
  border-color: rgba(16, 185, 129, 0.45);
  background: rgba(16, 185, 129, 0.14);
  color: #059669;
}

.lo-chip-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.live-confirm-backdrop {
  position: fixed;
  inset: 0;
  z-index: 10650;
  background: rgba(8, 13, 24, 0.72);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.live-confirm-modal {
  width: min(440px, 100%);
  background: var(--color-surface);
  color: var(--color-text);
  border-radius: 14px;
  border: 1px solid var(--color-border);
  box-shadow: 0 22px 54px rgba(0, 0, 0, 0.45);
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.live-confirm-modal h4 {
  margin: 0;
  font-size: 1rem;
  font-weight: 800;
}

.live-confirm-meta {
  margin: 0;
  font-size: 0.84rem;
  color: var(--color-primary);
}

.live-confirm-desc {
  margin: 0;
  font-size: 0.84rem;
  line-height: 1.45;
  color: var(--color-text-secondary);
}

.live-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 6px;
}

.btn-confirm-cancel,
.btn-confirm-submit {
  padding: 8px 14px;
  border-radius: 8px;
  font-size: 0.84rem;
  font-weight: 700;
  cursor: pointer;
}

.btn-confirm-cancel {
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
}

.btn-confirm-submit {
  border: 1px solid #059669;
  background: #059669;
  color: #fff;
}

.btn-confirm-submit:disabled,
.btn-confirm-cancel:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.live-finish-banner {
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid rgba(16, 185, 129, 0.35);
  background: rgba(16, 185, 129, 0.12);
  color: #059669;
  font-size: 0.82rem;
  font-weight: 700;
}

.live-finish-cta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.lo-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 0.74rem;
  color: var(--color-text-muted);
}

.admin-codex-box.nested {
  margin: 0;
}

.alpine-ticker {
  border-radius: 14px;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-top: 3px solid var(--color-primary);
  background: var(--color-surface);
  box-shadow: var(--shadow-sm);
}

.at-main {
  display: flex;
  flex-direction: column;
}

.at-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 14px;
  border-bottom: 1px solid var(--color-border-subtle);
  font-size: 0.88rem;
}

.at-row.is-active {
  background: rgba(16, 185, 129, 0.08);
}

.at-row.is-next {
  background: var(--color-surface-subtle);
}

.at-row.is-last {
  background: rgba(245, 158, 11, 0.06);
}

.at-tag {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 40px;
  padding: 2px 6px;
  border-radius: 6px;
  background: rgba(100, 116, 139, 0.14);
  color: var(--color-text-secondary);
  font-size: 0.68rem;
  font-weight: 800;
  text-transform: uppercase;
  text-align: center;
}

.at-tag.active {
  background: rgba(16, 185, 129, 0.16);
  color: #047857;
}

:global(:root[data-theme="dark"]) .at-tag.active {
  color: #34d399;
}

.at-tag.last {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.start-light-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  flex-shrink: 0;
}

.start-light-dot.is-green {
  background: #10b981;
  box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.25);
}

.start-light-dot.is-yellow {
  background: #f59e0b;
  box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.25);
}

.start-light-dot.is-red {
  background: #ef4444;
  box-shadow: 0 0 0 2px rgba(239, 68, 68, 0.25);
}

.start-light-dot.is-sky {
  background: var(--color-primary);
}

.at-bib {
  flex: 0 0 auto;
  min-width: 24px;
  font-size: 0.8rem;
  color: var(--color-text-muted);
  text-align: right;
}

.at-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-text);
  text-decoration: none;
  font-weight: 600;
}

.at-name.strong {
  font-weight: 800;
}

.at-nsa {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--color-text-muted);
}

.at-tobeat {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--color-primary-soft);
  color: var(--color-primary-hover);
  font-size: 0.74rem;
  font-weight: 800;
  white-space: nowrap;
}

.tb-dot-sky {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--color-primary);
}

.at-result {
  display: inline-flex;
  align-items: baseline;
  gap: 8px;
  white-space: nowrap;
}

.at-dist {
  font-size: 0.82rem;
  color: var(--color-text-secondary);
}

.at-pts {
  font-size: 0.96rem;
  font-weight: 800;
  color: var(--color-primary-hover);
}

.at-rk {
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  font-size: 0.74rem;
  font-weight: 700;
  color: var(--color-text);
}

.at-waiting {
  padding: 12px 14px;
  font-size: 0.82rem;
  color: var(--color-text-muted);
  text-align: center;
}

.at-metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(66px, 1fr));
  gap: 1px;
  background: var(--color-border-subtle);
}

.at-m {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  padding: 6px 4px;
  background: var(--color-surface-subtle);
  font-size: 0.78rem;
}

.at-m span {
  font-size: 0.64rem;
  font-weight: 700;
  color: var(--color-text-muted);
  text-transform: uppercase;
}

.at-judges {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 5px 10px;
  background: var(--color-surface);
  border-top: 1px solid var(--color-border-subtle);
}

.at-j {
  font-size: 0.76rem;
  font-weight: 700;
  color: var(--color-text-secondary);
}

.at-j.dropped {
  text-decoration: line-through;
  opacity: 0.45;
}

.jury-messages-bar.lite {
  padding: 7px 12px;
  border-radius: 10px;
  font-size: 0.78rem;
}

.jury-messages-bar.lite summary {
  cursor: pointer;
  margin-bottom: 0;
}

.jury-messages-bar.lite[open] summary {
  margin-bottom: 6px;
}

.live-results-card.lite {
  padding: 8px 10px;
  border-radius: 12px;
}

/* Lekka gęstość FIS / skijumping.pl na desktopie (wiersze ~28px) */
.live-results-card.lite .fis-table thead th {
  padding: 6px 7px;
  font-size: 0.72rem;
  letter-spacing: 0.03em;
}

.live-results-card.lite .fis-table tbody td {
  padding: 4px 7px;
  font-size: 0.8rem;
  line-height: 1.25;
}

.live-results-card.lite .fis-table tbody tr:nth-child(odd) {
  background: var(--table-zebra-bg);
}

.ath-surname {
  font-weight: 700;
}

.athlete-link,
.athlete-name-plain {
  font-weight: 400;
}

.btn-live-icon.active {
  border-color: var(--color-warning);
  color: var(--color-warning-text);
  background: var(--color-warning-soft);
}

.btn-live-burger {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: 1px solid var(--color-primary);
  background: var(--color-primary);
  color: #fff;
  font-size: 1rem;
  font-weight: 700;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: filter 0.15s ease;
}

.btn-live-burger:hover,
.btn-live-burger.open {
  filter: brightness(1.08);
}

.btn-live-burger.is-hero {
  background: rgba(56, 189, 248, 0.22);
  border-color: rgba(56, 189, 248, 0.5);
  color: #fff;
}

.tb-jury-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--color-warning-border);
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  font-size: 0.7rem;
  font-weight: 700;
  cursor: pointer;
}

.live-menu-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.lm-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  border-bottom: 1px solid var(--color-border-subtle);
  padding-bottom: 6px;
}

.lm-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--color-text-muted);
  font-size: 0.75rem;
  font-weight: 700;
  cursor: pointer;
}

.lm-tab.active {
  background: var(--color-primary-soft);
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.in-hero .lm-tab {
  color: var(--color-hero-muted);
}

.in-hero .lm-tab.active {
  background: rgba(56, 189, 248, 0.2);
  border-color: rgba(56, 189, 248, 0.5);
  color: #fff;
}

.lm-badge {
  padding: 0 5px;
  border-radius: 999px;
  background: var(--color-warning);
  color: #111827;
  font-size: 0.66rem;
  font-weight: 800;
}

.lm-info-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
  gap: 8px 14px;
}

.lm-info-item {
  display: flex;
  flex-direction: column;
  gap: 1px;
  font-size: 0.8rem;
}

.lm-info-lbl {
  font-size: 0.68rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-muted);
  font-weight: 700;
}

.in-hero .lm-info-lbl {
  color: var(--color-hero-muted);
}

.lm-judges-pane {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.lm-judges-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.lm-judge-chip {
  padding: 3px 8px;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  font-size: 0.76rem;
  font-weight: 600;
}

.lm-jury-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.lm-jury-row {
  display: flex;
  gap: 8px;
  font-size: 0.78rem;
  padding: 4px 8px;
  border-radius: 6px;
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.lm-empty-note {
  margin: 0;
  font-size: 0.78rem;
  color: var(--color-text-muted);
}

.tb-tour-chip,
.tb-hill-chip {
  font-size: 0.7rem;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
}

.row-eliminated {
  opacity: 0.54;
}

.row-eliminated:hover {
  opacity: 0.78;
}

.elim-badge {
  display: inline-block;
  margin-left: 5px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 0.66rem;
  font-weight: 700;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text-muted);
  vertical-align: middle;
}

.at-tabs-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
}

.at-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  border-bottom: 1px solid var(--color-border-subtle);
}

.at-tab-btn {
  padding: 7px 12px;
  border: none;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  background: transparent;
  color: var(--color-text-muted);
  font-size: 0.76rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  cursor: pointer;
}

.at-tab-btn.active {
  color: var(--color-primary-hover);
  border-bottom-color: var(--color-primary);
}

.at-tab-select {
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text);
  font-size: 0.8rem;
  font-weight: 700;
}

.at-count {
  font-size: 0.74rem;
  font-weight: 700;
  color: var(--color-text-muted);
  white-space: nowrap;
}

.desktop-only-flex {
  display: flex;
}

.mobile-only-block {
  display: none;
}

/* Ultra-lekka tabela mobilna (360px ready) */
.at-mobile-table {
  display: none;
  flex-direction: column;
}

.amt-head,
.amt-row {
  display: grid;
  grid-template-columns: 30px 30px minmax(0, 1fr) 28px 56px;
  align-items: center;
  gap: 6px;
  padding: 7px 4px;
}

.amt-head {
  background: var(--table-head-bg);
  color: var(--table-head-text);
  border-bottom: 2px solid var(--table-head-border);
  border-radius: var(--radius-sm) var(--radius-sm) 0 0;
  padding: 6px 6px;
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
}

.amt-row {
  padding: 4px 6px;
  min-height: 28px;
  border-bottom: 1px solid var(--table-row-border);
  font-size: 0.78rem;
  color: var(--color-text);
}

.amt-row:nth-child(odd) {
  background: var(--table-zebra-bg);
}

.amt-row.row-on-bar:not(.row-selected) {
  background: rgba(16, 185, 129, 0.12);
  box-shadow: inset 3px 0 0 #10b981;
}

.amt-row.row-last-jumped:not(.row-selected) {
  background: rgba(245, 158, 11, 0.12);
  box-shadow: inset 3px 0 0 #f59e0b;
}

.amt-row.row-selected {
  background: var(--color-primary-soft);
  box-shadow: inset 3px 0 0 var(--color-primary);
}

.amt-rk {
  text-align: center;
  font-weight: 700;
  color: var(--color-text-secondary);
}

.amt-rk.is-top {
  color: var(--color-primary-hover);
  font-weight: 900;
}

.amt-bib {
  text-align: right;
  font-size: 0.74rem;
  color: var(--color-text-muted);
}

.amt-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  display: flex;
  align-items: center;
  gap: 4px;
}

.amt-link {
  color: inherit;
  text-decoration: none;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.esm-dot-mini {
  color: #f59e0b;
  font-size: 0.72rem;
  flex: 0 0 auto;
}

.amt-nsa {
  display: inline-flex;
  justify-content: center;
}

.td-rank.is-qualified,
.amt-rk.is-qualified {
  box-shadow: inset 3px 0 0 rgba(16, 185, 129, 0.85);
  background: rgba(16, 185, 129, 0.08);
}

.td-pr,
.th-pr {
  text-align: center;
  white-space: nowrap;
}

.pr-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 0.72rem;
  font-weight: 800;
  padding: 1px 5px;
  border-radius: 5px;
  font-variant-numeric: tabular-nums;
}

.pr-badge.compact {
  font-size: 0.64rem;
  padding: 0 3px;
  border-radius: 4px;
}

.pr-badge.is-up {
  color: #059669;
  background: rgba(16, 185, 129, 0.12);
}

:global(:root[data-theme="dark"]) .pr-badge.is-up {
  color: #34d399;
}

.pr-badge.is-down {
  color: #dc2626;
  background: rgba(239, 68, 68, 0.12);
}

:global(:root[data-theme="dark"]) .pr-badge.is-down {
  color: #f87171;
}

.pr-badge.is-flat {
  color: var(--color-text-muted);
  background: transparent;
  font-weight: 600;
}

.at-mobile-table.has-pr .amt-head,
.at-mobile-table.has-pr .amt-row {
  grid-template-columns: 28px 26px minmax(0, 1fr) 24px 82px;
}

.amt-pts-pr {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 3px;
}

.amt-val {
  text-align: right;
  white-space: nowrap;
  font-size: 0.82rem;
}

@media (max-width: 640px) {
  .desktop-only-flex,
  .desktop-only {
    display: none !important;
  }

  .mobile-only-block {
    display: block;
  }

  .at-mobile-table {
    display: flex;
  }

  .tb-time-inline,
  .at-nsa {
    display: none;
  }

  .at-row {
    padding: 8px 10px;
    font-size: 0.82rem;
  }

  .live-results-card.lite {
    padding: 8px 8px;
  }
}
</style>
