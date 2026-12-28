<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '@/api/client'
import { useAuth } from '@/stores/auth'
import { useNotifications } from '@/stores/notifications'
import { useFeedback } from '@/composables/useFeedback'
import { useI18n } from '@/i18n'
import { PICKS_COUNT_OPTIONS, SEASON_OPTIONS, useDraftUiHelpers } from '@/utils/draftUi'
import { getCurrentFisSeason } from '@/utils/season'
import SkiLoader from '@/components/SkiLoader.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import DraftProgressChart from '@/components/draft/DraftProgressChart.vue'
import AthleteEventsChart from '@/components/draft/AthleteEventsChart.vue'
import DraftCompetitionsBreakdown from '@/components/draft/DraftCompetitionsBreakdown.vue'

const auth = useAuth()
const route = useRoute()
const router = useRouter()
const { t, formatJumpersCount } = useI18n()
const { fetchNotifications, lastDraftEvent } = useNotifications()
const feedback = useFeedback()
const {
  tournamentOptions,
  categoryLabels,
  statusLabels,
  formatCutoffOptionLabel,
  getSelectedCutoffCompLabel,
  getAthleteInitials,
} = useDraftUiHelpers()

const myUserId = computed(() => auth.user.value?.id || '')
const leagueId = computed(() => String(route.params.id || '').trim())

const isLoadingDetail = ref(true)
const isBusy = ref(false)
const errorMsg = ref('')
const successMsg = ref('')
const codeCopied = ref(false)

const myLeaguesMini = ref<any[]>([])
const selectedLeague = ref<any>(null)

// Kontekstowe zakładki pokoju ligi
const activeRoomTab = ref<string>('main')
const leagueCalendarEvents = ref<any[]>([])
const isLoadingCalendar = ref(false)
const calendarFilterMode = ref<'all' | 'completed' | 'upcoming'>('all')

// Konfigurator Lobby (Host)
const lobbyForm = ref({
  name: '',
  category_code: 'WC',
  season: getCurrentFisSeason(),
  picks_per_player: 6,
  order_mode: 'CUSTOM',
  scoring_from_date: '',
  scoring_to_date: '',
})
const lobbyCutoffPreview = ref<{
  finished_competitions: any[]
  upcoming_competitions: any[]
  competition_options: any[]
  recommended_scoring_from_date: string
  recommended_scoring_to_date: string
}>({
  finished_competitions: [],
  upcoming_competitions: [],
  competition_options: [],
  recommended_scoring_from_date: '',
  recommended_scoring_to_date: '',
})
const lobbyShowCustomDates = ref(false)

// Zapraszanie graczy
const inviteQuery = ref('')
const inviteCandidates = ref<any[]>([])
const isSearchingUsers = ref(false)
let inviteDebounce: ReturnType<typeof setTimeout> | null = null

// Pula skoczków (ACTIVE_DRAFT)
const POOL_PAGE_SIZE = 30
const athleteQuery = ref('')
const selectedCountries = ref<string[]>([])
const availableCountries = ref<Array<{ code: string; count: number }>>([])
const showCountryDropdown = ref(false)
const countrySearchQuery = ref('')
const countryDropdownRef = ref<HTMLElement | null>(null)
const showPickedAthletes = ref(false)
const athleteSortBy = ref<'wc_points' | 'price' | 'name'>('wc_points')
const showMobileFilters = ref(false)
const visiblePoolLimit = ref(POOL_PAGE_SIZE)
const activeAthletes = ref<any[]>([])
const isLoadingAthletes = ref(false)
const pendingPickAthlete = ref<any>(null)
const failedAthleteAvatars = ref<Record<string, boolean>>({})
let athleteSearchDebounce: ReturnType<typeof setTimeout> | null = null
let activeAthletesAbortController: AbortController | null = null

// Tabela & Modal punktów
const expandedStandingUserIds = ref<string[]>([])
const detailsModalPlayer = ref<any | null>(null)
const expandedModalAthletes = ref<Record<string, boolean>>({})
let fallbackPollTimer: ReturnType<typeof setInterval> | null = null

const roundPts = (val: number): number => {
  const r = Math.round(val * 10) / 10
  return Math.abs(r) < 1e-9 ? 0 : r
}

const formatPts = (val: number): string => {
  const r = roundPts(val)
  return Number.isInteger(r) ? String(r) : r.toFixed(1)
}

const getResultTier = (rank: number | null | undefined, points: number): 'podium' | 'top10' | 'top30' | 'zero' => {
  if (points <= 0) return 'zero'
  if (typeof rank === 'number' && rank >= 1 && rank <= 3) return 'podium'
  if (typeof rank === 'number' && rank > 0 && rank <= 10) return 'top10'
  return 'top30'
}

const formatPriceDelta = (delta: number): string => {
  const abs = Math.abs(delta)
  const formatted = Math.abs(abs * 10 - Math.round(abs * 10)) < 1e-6 ? abs.toFixed(1) : abs.toFixed(2)
  return delta > 0 ? `↑ +${formatted}` : `↓ -${formatted}`
}

const getPriceDeltaTitle = (ath: any): string => {
  if (ath?.previous_price != null) {
    return t('common.previousPrice', { price: Number(ath.previous_price).toFixed(1) })
  }
  return ''
}

const getAthleteAvatarUrl = (ath: any): string | null => {
  if (!ath) return null
  const key = String(ath.fis_code || ath.full_name || '')
  if (key && failedAthleteAvatars.value[key]) return null
  if (ath.competitor_id_from_url) {
    return `https://data.fis-ski.com/general/load-competitor-picture/${ath.competitor_id_from_url}.html`
  }
  return null
}

const markAthleteAvatarFailed = (ath: any) => {
  const key = String(ath?.fis_code || ath?.full_name || '')
  if (key) {
    failedAthleteAvatars.value = { ...failedAthleteAvatars.value, [key]: true }
  }
}

const openPlayerDetailsModal = (row: any) => {
  detailsModalPlayer.value = row
  expandedModalAthletes.value = {}
}

const closePlayerDetailsModal = () => {
  detailsModalPlayer.value = null
}

const toggleModalAthlete = (fisCode: string | number) => {
  const key = String(fisCode)
  expandedModalAthletes.value = {
    ...expandedModalAthletes.value,
    [key]: !expandedModalAthletes.value[key],
  }
}

const isStandingExpanded = (userId: string) => expandedStandingUserIds.value.includes(userId)
const toggleStandingRow = (userId: string) => {
  expandedStandingUserIds.value = isStandingExpanded(userId)
    ? expandedStandingUserIds.value.filter((id) => id !== userId)
    : [...expandedStandingUserIds.value, userId]
}
const expandAllStandings = () => {
  expandedStandingUserIds.value = (selectedLeague.value?.standings || []).map((r: any) => r.user_id)
}
const collapseAllStandings = () => {
  expandedStandingUserIds.value = []
}

const myParticipant = computed(() => {
  if (!selectedLeague.value) return null
  return (selectedLeague.value.participants || []).find((p: any) => p.user_id === myUserId.value) || null
})

const isCreator = computed(() => Boolean(selectedLeague.value && selectedLeague.value.creator_id === myUserId.value))

const isMyTurn = computed(() =>
  Boolean(
    selectedLeague.value &&
      selectedLeague.value.status === 'ACTIVE_DRAFT' &&
      selectedLeague.value.current_turn_user_id === myUserId.value
  )
)

const currentTurnPlayerName = computed(() => {
  if (!selectedLeague.value?.current_turn_user_id) return ''
  const p = (selectedLeague.value.participants || []).find(
    (x: any) => x.user_id === selectedLeague.value.current_turn_user_id
  )
  return p?.name || t('draft.playerFallback')
})

const acceptedParticipantsInOrder = computed(() => {
  if (!selectedLeague.value) return []
  const orderIds: string[] = selectedLeague.value.draft_order_user_ids || []
  const map = new Map<string, any>()
  for (const p of selectedLeague.value.participants || []) {
    if (p.status === 'ACCEPTED') map.set(p.user_id, p)
  }
  const ordered: any[] = []
  for (const uid of orderIds) {
    if (map.has(uid)) {
      ordered.push(map.get(uid))
      map.delete(uid)
    }
  }
  for (const p of map.values()) ordered.push(p)
  return ordered
})

const invitedParticipants = computed(() =>
  (selectedLeague.value?.participants || []).filter((p: any) => p.status === 'INVITED')
)

const phaseStepIndex = computed(() => {
  const st = selectedLeague.value?.status
  if (st === 'LOBBY') return 1
  if (st === 'ACTIVE_DRAFT' || st === 'DRAFT_FINISHED') return 2
  return 3
})

const isLeagueStandingsPhase = computed(() =>
  ['LEAGUE_ACTIVE', 'COMPLETED'].includes(selectedLeague.value?.status || '')
)

const countedCompetitionsCount = computed(() => (selectedLeague.value?.counted_competitions || []).length)

const latestCompetition = computed<any | null>(() => {
  const comps = selectedLeague.value?.counted_competitions || []
  if (comps.length === 0) return null
  return comps[comps.length - 1] || null
})

const leaderRow = computed<any | null>(() => {
  const rows = selectedLeague.value?.standings || []
  return rows.length > 0 ? rows[0] : null
})

const leaderPoints = computed(() => (leaderRow.value ? Number(leaderRow.value.total_points || 0) : 0))

const myStandingSummary = computed<{ row: any; rank: number; total: number } | null>(() => {
  const rows = selectedLeague.value?.standings || []
  const idx = rows.findIndex((r: any) => r.user_id === myUserId.value)
  if (idx < 0) return null
  return { row: rows[idx], rank: idx + 1, total: rows.length }
})

const getManagerLastEventPoints = (row: any): number | null => {
  const latest = latestCompetition.value
  if (!latest || !row) return null
  let sum = 0
  for (const pk of row.picks || []) {
    for (const ev of pk.events || []) {
      if (String(ev.session_id || '') === String(latest.id)) {
        sum += Number(ev.points || 0)
      }
    }
  }
  return roundPts(sum)
}

const latestEventBestScore = computed(() => {
  const rows = selectedLeague.value?.standings || []
  let max = 0
  for (const r of rows) {
    const pts = getManagerLastEventPoints(r)
    if (pts !== null && pts > max) max = pts
  }
  return max
})

const getPickLastEvent = (
  pk: any
): { points: number; rank: number | null; started: boolean; tier: 'podium' | 'top10' | 'top30' | 'zero' } | null => {
  const latest = latestCompetition.value
  if (!latest || !pk) return null
  let pts = 0
  let bestRank: number | null = null
  let started = false
  for (const ev of pk.events || []) {
    if (String(ev.session_id || '') !== String(latest.id)) continue
    started = true
    pts = roundPts(pts + Number(ev.points || 0))
    if (typeof ev.rank === 'number' && ev.rank > 0) {
      if (bestRank === null || ev.rank < bestRank) bestRank = ev.rank
    }
  }
  return {
    points: pts,
    rank: bestRank,
    started,
    tier: getResultTier(bestRank, pts),
  }
}

// Najświeższy konkurs zawsze na górze w tabeli szczegółów skoczka
const getSortedPickEventsNewestFirst = (events: any[] | undefined): any[] => {
  if (!events || events.length === 0) return []
  return events
    .map((ev, origIdx) => ({ ev, origIdx }))
    .sort((a, b) => {
      const dateCmp = String(b.ev.date || '').localeCompare(String(a.ev.date || ''))
      if (dateCmp !== 0) return dateCmp
      return b.origIdx - a.origIdx
    })
    .map((x) => x.ev)
}

const filteredDropdownCountries = computed(() => {
  const q = countrySearchQuery.value.trim().toLowerCase()
  if (!q) return availableCountries.value
  return availableCountries.value.filter((c) => c.code.toLowerCase().includes(q))
})

const activeFiltersCount = computed(() => {
  let count = 0
  if (selectedCountries.value.length > 0) count += 1
  if (athleteSortBy.value !== 'wc_points') count += 1
  if (showPickedAthletes.value) count += 1
  return count
})

const displayedPoolAthletes = computed(() => {
  let list = [...activeAthletes.value]
  if (!showPickedAthletes.value) {
    list = list.filter((a) => !isAthleteAlreadyPicked(a.fis_code))
  }
  if (athleteSortBy.value === 'name') {
    list.sort((a, b) => String(a.full_name || '').localeCompare(String(b.full_name || '')))
  } else if (athleteSortBy.value === 'price') {
    list.sort(
      (a, b) =>
        Number(b.price ?? -1) - Number(a.price ?? -1) ||
        Number(b.wc_points ?? 0) - Number(a.wc_points ?? 0)
    )
  } else {
    list.sort(
      (a, b) =>
        Number(b.wc_points ?? 0) - Number(a.wc_points ?? 0) ||
        Number(b.price ?? -1) - Number(a.price ?? -1) ||
        String(a.full_name || '').localeCompare(String(b.full_name || ''))
    )
  }
  return list
})

const visiblePoolAthletes = computed(() =>
  displayedPoolAthletes.value.slice(0, visiblePoolLimit.value)
)

const remainingPoolAthletes = computed(() =>
  Math.max(0, displayedPoolAthletes.value.length - visiblePoolLimit.value)
)

const showMorePoolAthletes = () => {
  visiblePoolLimit.value += POOL_PAGE_SIZE
}

const mySquadSlots = computed(() => {
  const n = Number(selectedLeague.value?.picks_per_player || 6)
  const picks = myParticipant.value?.picks || []
  const slots: Array<{ slotNum: number; pick: any | null }> = []
  for (let i = 0; i < n; i++) {
    slots.push({ slotNum: i + 1, pick: picks[i] || null })
  }
  return slots
})

const snakeMatrixRows = computed(() => {
  const lg = selectedLeague.value
  const mgrs = acceptedParticipantsInOrder.value
  if (!lg || mgrs.length === 0) return []
  const roundsCount = Number(lg.picks_per_player || 6)
  const n = mgrs.length
  const rows: Array<{ round: number; isReverse: boolean; cells: any[] }> = []
  for (let r = 1; r <= roundsCount; r++) {
    const isReverse = r % 2 === 0
    const cells = mgrs.map((mgr, colIdx) => {
      const pick = (mgr.picks || []).find((pk: any) => Number(pk.round) === r) || null
      const orderInRound = isReverse ? n - 1 - colIdx : colIdx
      const pickNum = (r - 1) * n + orderInRound + 1
      const isCurrent = lg.status === 'ACTIVE_DRAFT' && pickNum - 1 === Number(lg.current_pick_index || 0)
      return {
        managerId: mgr.user_id,
        pickNum,
        pick,
        isCurrent,
      }
    })
    rows.push({ round: r, isReverse, cells })
  }
  return rows
})

const ensureValidActiveTab = () => {
  const st = selectedLeague.value?.status
  if (st === 'ACTIVE_DRAFT') {
    if (!['pool', 'grid', 'calendar'].includes(activeRoomTab.value)) {
      activeRoomTab.value = 'pool'
    }
  } else if (st === 'LEAGUE_ACTIVE' || st === 'COMPLETED') {
    if (!['standings', 'competitions', 'squads', 'calendar'].includes(activeRoomTab.value)) {
      activeRoomTab.value = 'standings'
    }
  } else {
    if (!['main', 'calendar'].includes(activeRoomTab.value)) {
      activeRoomTab.value = 'main'
    }
  }
}

const fetchLeagueCalendar = async () => {
  if (!leagueId.value) return
  isLoadingCalendar.value = true
  try {
    const data = await api.get<any>(`/draft/leagues/${encodeURIComponent(leagueId.value)}/calendar`)
    leagueCalendarEvents.value = data.events || []
  } catch (e: any) {
    errorMsg.value = e.message || t('draft.errCalendar')
  } finally {
    isLoadingCalendar.value = false
  }
}

const openCalendarTab = async () => {
  activeRoomTab.value = 'calendar'
  await fetchLeagueCalendar()
}

const scoringStartDisplay = computed(() => {
  const fromDt = selectedLeague.value?.scoring_from_date
  if (!fromDt) return t('draft.calSubStart')
  const exactOpt = (lobbyCutoffPreview.value?.competition_options || []).find((o: any) => o.date === fromDt)
  if (exactOpt) return `${exactOpt.place} (${exactOpt.date_label || exactOpt.date})`
  const counted = selectedLeague.value?.counted_competitions || []
  if (counted.length > 0 && counted[0].date >= fromDt) {
    return `${counted[0].event_place} (${counted[0].date})`
  }
  return fromDt
})

const getCalendarEventDateKey = (ev: any): string => {
  if (ev?.start_date) return String(ev.start_date)
  if (ev?.date) return String(ev.date)
  if (ev?.end_date) return String(ev.end_date)
  if (Array.isArray(ev?.sessions) && ev.sessions.length > 0) {
    const dates = ev.sessions.map((s: any) => String(s.date || '')).filter(Boolean).sort()
    if (dates.length > 0) return dates[dates.length - 1]!
  }
  return String(ev?.date_label || '')
}

// Kalendarz: Zakończone & Wszystkie -> najświeższy na górze; Nadchodzące -> najbliższy na górze
const filteredLeagueCalendarEvents = computed(() => {
  const raw = leagueCalendarEvents.value.map((ev, idx) => ({ ev, idx }))
  let filtered = raw
  if (calendarFilterMode.value === 'completed') {
    filtered = raw.filter(({ ev }) => ev.status === 'COMPLETED')
  } else if (calendarFilterMode.value === 'upcoming') {
    filtered = raw.filter(({ ev }) => ev.status !== 'COMPLETED' && ev.status !== 'CANCELLED')
  }

  const newestFirst = calendarFilterMode.value !== 'upcoming'
  return filtered
    .sort((a, b) => {
      const ka = getCalendarEventDateKey(a.ev)
      const kb = getCalendarEventDateKey(b.ev)
      const cmp = newestFirst ? kb.localeCompare(ka) : ka.localeCompare(kb)
      if (cmp !== 0) return cmp
      return newestFirst ? b.idx - a.idx : a.idx - b.idx
    })
    .map(({ ev }) => ({
      ...ev,
      sessions: Array.isArray(ev.sessions)
        ? [...ev.sessions].sort((s1: any, s2: any) =>
            newestFirst
              ? String(s2.date || '').localeCompare(String(s1.date || ''))
              : String(s1.date || '').localeCompare(String(s2.date || ''))
          )
        : [],
    }))
})

const loadCutoffPreview = async (season: string, categoryCode: string) => {
  try {
    const data = await api.get<any>(
      `/draft/cutoff-preview?season=${encodeURIComponent(season)}&category_code=${encodeURIComponent(categoryCode)}`
    )
    lobbyCutoffPreview.value = {
      finished_competitions: data.finished_competitions || [],
      upcoming_competitions: data.upcoming_competitions || [],
      competition_options: data.competition_options || [],
      recommended_scoring_from_date: data.recommended_scoring_from_date || '',
      recommended_scoring_to_date: data.recommended_scoring_to_date || '',
    }
  } catch {
    // ignore
  }
}

const syncLobbyFormFromLeague = (lg: any) => {
  if (!lg) return
  lobbyForm.value = {
    name: lg.name || '',
    category_code: lg.category_code || 'WC',
    season: String(lg.season || getCurrentFisSeason()),
    picks_per_player: Number(lg.picks_per_player || 6),
    order_mode: lg.order_mode || 'CUSTOM',
    scoring_from_date: lg.scoring_from_date || '',
    scoring_to_date: lg.scoring_to_date || '',
  }
  loadCutoffPreview(lobbyForm.value.season, lobbyForm.value.category_code)
}

watch(
  () => [lobbyForm.value.season, lobbyForm.value.category_code],
  ([s, c]) => {
    if (selectedLeague.value?.status === 'LOBBY' && isCreator.value && s && c) {
      api
        .get<any>(`/draft/cutoff-preview?season=${encodeURIComponent(String(s))}&category_code=${encodeURIComponent(String(c))}`)
        .then((data) => {
          lobbyCutoffPreview.value = data
          if (String(c) !== selectedLeague.value?.category_code || String(s) !== String(selectedLeague.value?.season)) {
            lobbyForm.value.scoring_from_date = data.recommended_scoring_from_date || ''
            lobbyForm.value.scoring_to_date = data.recommended_scoring_to_date || ''
          }
        })
        .catch(() => {})
    }
  }
)

const onCutoffCompetitionChange = (ev: Event) => {
  const val = (ev.target as HTMLSelectElement).value
  if (val === '__CUSTOM__') {
    lobbyShowCustomDates.value = true
    return
  }
  lobbyForm.value.scoring_from_date = val
}

const fetchSwitcherLeagues = async () => {
  try {
    const data = await api.get<any>('/draft/leagues')
    myLeaguesMini.value = data.leagues || []
  } catch {
    // ignore
  }
}

const fetchLeagueDetail = async (silent = false) => {
  if (!leagueId.value) return
  if (!silent) isLoadingDetail.value = true
  try {
    const data = await api.get<any>(`/draft/leagues/${encodeURIComponent(leagueId.value)}`)
    selectedLeague.value = data
    ensureValidActiveTab()
    if (data.status === 'LOBBY') {
      syncLobbyFormFromLeague(data)
    } else if (data.status === 'ACTIVE_DRAFT' && activeAthletes.value.length === 0) {
      await Promise.all([
        fetchActiveAthletes(),
        availableCountries.value.length === 0 ? fetchAvailableCountries() : Promise.resolve(),
      ])
    }
  } catch (e: any) {
    if (!silent) errorMsg.value = e.message || t('draft.errLoadDetail')
  } finally {
    if (!silent) isLoadingDetail.value = false
  }
}

const switchToOtherLeague = (ev: Event) => {
  const val = (ev.target as HTMLSelectElement).value
  if (val && val !== leagueId.value) {
    router.push(`/draft/league/${encodeURIComponent(val)}`)
  }
}

const copyInviteCode = async (code: string) => {
  if (!code) return
  try {
    await navigator.clipboard.writeText(code)
    codeCopied.value = true
    setTimeout(() => {
      codeCopied.value = false
    }, 2200)
  } catch {
    errorMsg.value = t('draft.errClipboard', { code })
  }
}

const searchUsersToInvite = async () => {
  isSearchingUsers.value = true
  try {
    inviteCandidates.value = await api.get<any[]>(
      `/draft/users/search?q=${encodeURIComponent(inviteQuery.value.trim())}`
    )
  } catch (e: any) {
    errorMsg.value = e.message || t('draft.errSearchUsers')
  } finally {
    isSearchingUsers.value = false
  }
}

const onInviteSearchInput = () => {
  if (inviteDebounce) clearTimeout(inviteDebounce)
  inviteDebounce = setTimeout(() => searchUsersToInvite(), 220)
}

const inviteUser = async (userId: string) => {
  if (!selectedLeague.value) return
  errorMsg.value = ''
  successMsg.value = ''
  isBusy.value = true
  try {
    selectedLeague.value = await api.post<any>(`/draft/leagues/${selectedLeague.value.id}/invite`, { user_id: userId })
    successMsg.value = t('draft.okInvited')
    await searchUsersToInvite()
  } catch (e: any) {
    errorMsg.value = e.message || t('draft.errInvite')
  } finally {
    isBusy.value = false
  }
}

const respondToInvite = async (action: 'accept' | 'decline') => {
  if (!selectedLeague.value) return
  errorMsg.value = ''
  successMsg.value = ''
  isBusy.value = true
  try {
    const updated = await api.post<any>(`/draft/leagues/${selectedLeague.value.id}/respond`, { action })
    await fetchNotifications()
    if (action === 'decline') {
      router.replace('/draft')
    } else {
      selectedLeague.value = updated
      successMsg.value = t('draft.okJoinedSimple')
    }
  } catch (e: any) {
    errorMsg.value = e.message || t('draft.errRespond')
  } finally {
    isBusy.value = false
  }
}

const removeLobbyParticipant = async (userId: string) => {
  if (!selectedLeague.value) return
  isBusy.value = true
  try {
    selectedLeague.value = await api.delete<any>(
      `/draft/leagues/${selectedLeague.value.id}/participants/${encodeURIComponent(userId)}`
    )
  } catch (e: any) {
    errorMsg.value = e.message || t('draft.errRemovePlayer')
  } finally {
    isBusy.value = false
  }
}

const saveLobbyConfig = async (customOrder?: string[]) => {
  if (!selectedLeague.value) return
  errorMsg.value = ''
  successMsg.value = ''
  isBusy.value = true
  try {
    const payload: any = {
      name: lobbyForm.value.name.trim(),
      category_code: lobbyForm.value.category_code,
      season: lobbyForm.value.season,
      picks_per_player: Number(lobbyForm.value.picks_per_player || 6),
      order_mode: lobbyForm.value.order_mode,
      scoring_from_date: lobbyForm.value.scoring_from_date || '',
      scoring_to_date: lobbyForm.value.scoring_to_date || '',
    }
    if (customOrder) payload.ordered_user_ids = customOrder
    const updated = await api.put<any>(`/draft/leagues/${selectedLeague.value.id}/config`, payload)
    selectedLeague.value = updated
    syncLobbyFormFromLeague(updated)
    successMsg.value = t('draft.okSavedConfig')
  } catch (e: any) {
    errorMsg.value = e.message || t('draft.errSaveConfig')
  } finally {
    isBusy.value = false
  }
}

const moveOrder = async (idx: number, delta: -1 | 1) => {
  const list = acceptedParticipantsInOrder.value.map((p: any) => p.user_id)
  const target = idx + delta
  if (target < 0 || target >= list.length) return
  const tmp = list[idx]!
  list[idx] = list[target]!
  list[target] = tmp
  lobbyForm.value.order_mode = 'CUSTOM'
  await saveLobbyConfig(list)
}

const randomizeOrderPreview = async () => {
  const list = acceptedParticipantsInOrder.value.map((p: any) => p.user_id)
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = list[i]!
    list[i] = list[j]!
    list[j] = tmp
  }
  lobbyForm.value.order_mode = 'CUSTOM'
  await saveLobbyConfig(list)
}

const startDraft = async () => {
  if (!selectedLeague.value) return
  const ok = await feedback.confirmDialog({
    title: t('draft.confirmTitleStartDraft'),
    message: t('draft.confirmStartDraft'),
    confirmText: t('draft.confirmBtnStart'),
    cancelText: t('common.cancel'),
  })
  if (!ok) return
  errorMsg.value = ''
  successMsg.value = ''
  isBusy.value = true
  try {
    const updated = await api.post<any>(`/draft/leagues/${selectedLeague.value.id}/start`, {})
    selectedLeague.value = updated
    activeRoomTab.value = 'pool'
    successMsg.value = t('draft.okDraftStarted')
    feedback.showToast(t('draft.okDraftStarted'), 'success')
    await Promise.all([
      fetchActiveAthletes(),
      availableCountries.value.length === 0 ? fetchAvailableCountries() : Promise.resolve(),
    ])
    await fetchNotifications()
  } catch (e: any) {
    errorMsg.value = e.message || t('draft.errStartDraft')
    feedback.showToast(errorMsg.value, 'error')
  } finally {
    isBusy.value = false
  }
}

const launchSeasonLeague = async () => {
  if (!selectedLeague.value) return
  const ok = await feedback.confirmDialog({
    title: t('draft.confirmTitleStartLeague'),
    message: t('draft.confirmStartLeague'),
    confirmText: t('draft.confirmBtnStart'),
    cancelText: t('common.cancel'),
  })
  if (!ok) return
  errorMsg.value = ''
  successMsg.value = ''
  isBusy.value = true
  try {
    const updated = await api.post<any>(`/draft/leagues/${selectedLeague.value.id}/launch-league`, {})
    selectedLeague.value = updated
    activeRoomTab.value = 'standings'
    successMsg.value = t('draft.okLeagueStarted')
    feedback.showToast(t('draft.okLeagueStarted'), 'success')
    await fetchNotifications()
  } catch (e: any) {
    errorMsg.value = e.message || t('draft.errStartLeague')
    feedback.showToast(errorMsg.value, 'error')
  } finally {
    isBusy.value = false
  }
}

const deleteLeague = async () => {
  if (!selectedLeague.value) return
  const ok = await feedback.confirmDialog({
    title: t('draft.confirmTitleDeleteLeague'),
    message: t('draft.confirmDeleteLeague', { name: selectedLeague.value.name }),
    confirmText: t('draft.confirmBtnDelete'),
    cancelText: t('common.cancel'),
    danger: true,
  })
  if (!ok) return
  isBusy.value = true
  try {
    await api.delete(`/draft/leagues/${selectedLeague.value.id}`)
    await fetchNotifications()
    router.replace('/draft')
  } catch (e: any) {
    errorMsg.value = e.message || t('draft.errDeleteLeague')
    feedback.showToast(errorMsg.value, 'error')
  } finally {
    isBusy.value = false
  }
}

const leaveLeague = async () => {
  if (!selectedLeague.value || isCreator.value) return
  const ok = await feedback.confirmDialog({
    title: t('draft.confirmTitleLeaveLeague'),
    message: t('draft.confirmLeaveLeague', { name: selectedLeague.value.name }),
    confirmText: t('draft.confirmBtnLeave'),
    cancelText: t('common.cancel'),
    danger: true,
  })
  if (!ok) return
  errorMsg.value = ''
  isBusy.value = true
  try {
    await api.post(`/draft/leagues/${selectedLeague.value.id}/leave`, {})
    await fetchNotifications()
    router.replace('/draft')
  } catch (e: any) {
    errorMsg.value = e.message || t('draft.errLeaveLeague')
    feedback.showToast(errorMsg.value, 'error')
  } finally {
    isBusy.value = false
  }
}

const fetchAvailableCountries = async () => {
  try {
    availableCountries.value = await api.get<Array<{ code: string; count: number }>>('/draft/athletes/countries')
  } catch {
    // ignore
  }
}

const fetchActiveAthletes = async () => {
  if (activeAthletesAbortController) {
    activeAthletesAbortController.abort()
  }
  const controller = new AbortController()
  activeAthletesAbortController = controller
  isLoadingAthletes.value = true
  try {
    const params = new URLSearchParams()
    if (athleteQuery.value.trim()) params.set('q', athleteQuery.value.trim())
    if (selectedCountries.value.length > 0) params.set('countries', selectedCountries.value.join(','))
    params.set('sort_by', athleteSortBy.value)
    const result = await api.get<any[]>(`/draft/athletes/active?${params.toString()}`, {
      signal: controller.signal,
    })
    if (controller.signal.aborted) return
    activeAthletes.value = result
  } catch (e: any) {
    if (e?.name === 'AbortError' || controller.signal.aborted) return
    // ignore
  } finally {
    if (activeAthletesAbortController === controller) {
      activeAthletesAbortController = null
      isLoadingAthletes.value = false
    }
  }
}

const onAthleteSearchInput = () => {
  visiblePoolLimit.value = POOL_PAGE_SIZE
  if (athleteSearchDebounce) clearTimeout(athleteSearchDebounce)
  athleteSearchDebounce = setTimeout(() => {
    fetchActiveAthletes()
  }, 250)
}

const onAthleteSortChange = () => {
  visiblePoolLimit.value = POOL_PAGE_SIZE
  fetchActiveAthletes()
}

watch(showPickedAthletes, () => {
  visiblePoolLimit.value = POOL_PAGE_SIZE
})

const toggleCountrySelection = (cc: string) => {
  visiblePoolLimit.value = POOL_PAGE_SIZE
  if (selectedCountries.value.includes(cc)) {
    selectedCountries.value = selectedCountries.value.filter((c) => c !== cc)
  } else {
    selectedCountries.value = [...selectedCountries.value, cc]
  }
  fetchActiveAthletes()
}

const clearSelectedCountries = () => {
  if (selectedCountries.value.length === 0) return
  visiblePoolLimit.value = POOL_PAGE_SIZE
  selectedCountries.value = []
  fetchActiveAthletes()
}

const handleCountryDropdownOutsideClick = (event: MouseEvent) => {
  if (!showCountryDropdown.value) return
  const target = event.target as HTMLElement | null
  if (countryDropdownRef.value && target && !countryDropdownRef.value.contains(target)) {
    showCountryDropdown.value = false
  }
}

const isAthleteAlreadyPicked = (fisCode: number | string): string | null => {
  const map = selectedLeague.value?.picked_athletes_map || {}
  return map[String(fisCode)] || null
}

const requestPickConfirmation = (ath: any) => {
  if (!selectedLeague.value || !isMyTurn.value || isBusy.value) return
  pendingPickAthlete.value = ath
}

const cancelPickConfirmation = () => {
  pendingPickAthlete.value = null
}

const confirmPickAthlete = async () => {
  const ath = pendingPickAthlete.value
  if (!ath || !selectedLeague.value || !isMyTurn.value) return
  pendingPickAthlete.value = null
  errorMsg.value = ''
  successMsg.value = ''
  isBusy.value = true
  try {
    selectedLeague.value = await api.post<any>(`/draft/leagues/${selectedLeague.value.id}/pick`, {
      fis_code: ath.fis_code,
    })
    ensureValidActiveTab()
    successMsg.value = t('draft.okPicked', { name: ath.full_name })
    await fetchNotifications()
  } catch (e: any) {
    errorMsg.value = e.message || t('draft.errPick')
  } finally {
    isBusy.value = false
  }
}

watch(lastDraftEvent, (ev) => {
  if (!ev) return
  if (ev.event === 'league_deleted' && ev.league_id === leagueId.value) {
    router.replace('/draft')
    return
  }
  fetchLeagueDetail(true)
})

watch(leagueId, async () => {
  errorMsg.value = ''
  successMsg.value = ''
  expandedStandingUserIds.value = []
  leagueCalendarEvents.value = []
  await fetchLeagueDetail(false)
  if (selectedLeague.value?.status === 'LOBBY') {
    await searchUsersToInvite()
  }
})

onMounted(async () => {
  document.addEventListener('click', handleCountryDropdownOutsideClick)
  await Promise.all([fetchLeagueDetail(false), fetchSwitcherLeagues()])
  if (selectedLeague.value?.status === 'LOBBY') {
    await searchUsersToInvite()
  }
  fallbackPollTimer = setInterval(() => {
    if (selectedLeague.value && selectedLeague.value.status === 'ACTIVE_DRAFT') {
      fetchLeagueDetail(true)
    }
  }, 15000)
})

const isAnyModalOpen = computed(() => Boolean(detailsModalPlayer.value || pendingPickAthlete.value))
let savedBodyOverflow: string | null = null

const syncBodyScrollLock = (locked: boolean) => {
  if (typeof document === 'undefined') return
  if (locked) {
    if (savedBodyOverflow === null) {
      savedBodyOverflow = document.body.style.overflow
    }
    document.body.style.overflow = 'hidden'
  } else if (savedBodyOverflow !== null) {
    document.body.style.overflow = savedBodyOverflow
    savedBodyOverflow = null
  }
}

watch(isAnyModalOpen, (open) => {
  syncBodyScrollLock(open)
})

onUnmounted(() => {
  syncBodyScrollLock(false)
  document.removeEventListener('click', handleCountryDropdownOutsideClick)
  if (fallbackPollTimer) clearInterval(fallbackPollTimer)
  if (inviteDebounce) clearTimeout(inviteDebounce)
  if (athleteSearchDebounce) clearTimeout(athleteSearchDebounce)
  if (activeAthletesAbortController) activeAthletesAbortController.abort()
})
</script>

<template>
  <div class="league-room-page">
    <div class="league-room-container">
      <!-- GÓRNY PASEK NAWIGACJI KONTEKSTU LIGI -->
      <div class="room-top-nav">
        <RouterLink to="/draft" class="btn-back-hub">{{ t('draft.backToHub') }}</RouterLink>
        <div class="room-top-right">
          <select
            v-if="myLeaguesMini.length > 1"
            class="league-switcher-select"
            :value="leagueId"
            @change="switchToOtherLeague($event)"
          >
            <option value="" disabled>{{ t('draft.switchLeaguePlaceholder') }}</option>
            <option v-for="ml in myLeaguesMini" :key="ml.id" :value="ml.id">
              {{ ml.name }} ({{ ml.category_code }} {{ ml.season }})
            </option>
          </select>
        </div>
      </div>

      <SkiLoader v-if="isLoadingDetail" :text="t('draft.loadingLeagues')" />

      <div v-else-if="errorMsg && !selectedLeague" class="alert-box error">
        <span>❌</span> {{ errorMsg }}
      </div>

      <template v-else-if="selectedLeague">
        <div v-if="errorMsg" class="alert-box error"><span>❌</span> {{ errorMsg }}</div>
        <div v-if="successMsg" class="alert-box success"><span>✅</span> {{ successMsg }}</div>

        <!-- BANER ZAPROSZENIA DLA ZAPROSZONEGO GRACZA -->
        <div v-if="myParticipant?.status === 'INVITED'" class="invite-banner">
          <div>
            <h3>{{ t('draft.inviteBannerTitle', { name: selectedLeague.name }) }}</h3>
            <p>
              {{ t('draft.creatorLabel') }} <strong>{{ selectedLeague.creator_name }}</strong> •
              {{ t('draft.tournamentLabel') }} <strong>{{ categoryLabels[selectedLeague.category_code] || selectedLeague.category_code }} {{ selectedLeague.season }}</strong> •
              {{ t('draft.squadLabel') }} <strong>{{ formatJumpersCount(selectedLeague.picks_per_player) }}</strong> •
              {{ t('draft.fromLabel') }} <strong>{{ selectedLeague.scoring_from_date || t('draft.allFeminine') }}</strong>
            </p>
          </div>
          <div class="invite-banner-actions">
            <button type="button" class="btn-accept" :disabled="isBusy" @click="respondToInvite('accept')">
              {{ t('draft.acceptInvite') }}
            </button>
            <button type="button" class="btn-decline" :disabled="isBusy" @click="respondToInvite('decline')">
              {{ t('draft.declineInvite') }}
            </button>
          </div>
        </div>

        <!-- GŁÓWNY MASTHEAD LIGI (FPL DRAFT INSPIRATION W KOLORACH FANTASKI) -->
        <header class="league-masthead">
          <div class="lm-top-row">
            <div class="lm-title-col">
              <div class="lm-stepper">
                <span class="step-pill" :class="{ done: phaseStepIndex > 1, active: phaseStepIndex === 1 }">
                  1. {{ t('draft.stepLobby') }}
                </span>
                <span class="step-sep">→</span>
                <span class="step-pill" :class="{ done: phaseStepIndex > 2, active: phaseStepIndex === 2 }">
                  2. {{ t('draft.stepDraft') }}
                </span>
                <span class="step-sep">→</span>
                <span class="step-pill" :class="{ active: phaseStepIndex === 3 }">
                  3. {{ t('draft.stepLeague') }}
                </span>
              </div>

              <h1>{{ selectedLeague.name }}</h1>

              <div class="lm-badges-line">
                <span class="status-pill" :class="String(selectedLeague.status || '').toLowerCase()">
                  {{ statusLabels[selectedLeague.status] || selectedLeague.status }}
                </span>
                <span class="meta-pill">{{ categoryLabels[selectedLeague.category_code] || selectedLeague.category_code }}</span>
                <span class="meta-pill">{{ t('common.season') }} {{ selectedLeague.season }}</span>
                <span class="meta-pill">{{ formatJumpersCount(selectedLeague.picks_per_player) }}</span>
              </div>
              <small class="lm-sub">
                {{ t('draft.hostLabel') }} <strong>{{ selectedLeague.creator_name }}</strong> •
                {{ t('draft.countedFrom') }} <strong>{{ selectedLeague.scoring_from_date || t('draft.allFeminine') }}</strong>
                <template v-if="selectedLeague.scoring_to_date"> {{ t('draft.toPrefix') }} <strong>{{ selectedLeague.scoring_to_date }}</strong></template>
              </small>
            </div>

            <div class="lm-actions-col">
              <button
                v-if="selectedLeague.status === 'LOBBY' && selectedLeague.invite_code"
                type="button"
                class="btn-glass-code"
                @click="copyInviteCode(selectedLeague.invite_code)"
                :title="t('draft.copyCode')"
              >
                🔑 <code>{{ selectedLeague.invite_code }}</code>
                <span>{{ codeCopied ? '✓' : '📋' }}</span>
              </button>
              <button type="button" class="btn-glass" @click="fetchLeagueDetail(false)">
                {{ t('common.refresh') }}
              </button>
              <button
                v-if="myParticipant?.status === 'ACCEPTED' && !isCreator"
                type="button"
                class="btn-glass-danger"
                :disabled="isBusy"
                @click="leaveLeague"
              >
                {{ t('draft.leaveBtn') }}
              </button>
              <button
                v-if="isCreator || auth.isAdmin.value"
                type="button"
                class="btn-glass-danger"
                :disabled="isBusy"
                @click="deleteLeague"
              >
                {{ t('draft.deleteBtn') }}
              </button>
            </div>
          </div>

          <!-- Pasek Zakładek Kontekstowych wewnątrz Ligi -->
          <nav class="lm-tabs-bar" :class="{ 'four-tabs': isLeagueStandingsPhase }">
            <template v-if="selectedLeague.status === 'ACTIVE_DRAFT'">
              <button
                type="button"
                class="lm-tab-btn"
                :class="{ active: activeRoomTab === 'pool' }"
                @click="activeRoomTab = 'pool'"
              >
                {{ t('draft.subTabPool') }}
              </button>
              <button
                type="button"
                class="lm-tab-btn"
                :class="{ active: activeRoomTab === 'grid' }"
                @click="activeRoomTab = 'grid'"
              >
                {{ t('draft.subTabGrid') }}
              </button>
            </template>

            <template v-else-if="isLeagueStandingsPhase">
              <button
                type="button"
                class="lm-tab-btn"
                :class="{ active: activeRoomTab === 'standings' }"
                @click="activeRoomTab = 'standings'"
              >
                {{ t('draft.subTabTable') }}
              </button>
              <button
                type="button"
                class="lm-tab-btn"
                :class="{ active: activeRoomTab === 'competitions' }"
                @click="activeRoomTab = 'competitions'"
              >
                {{ t('draft.subTabCompetitions') }}
                <span v-if="countedCompetitionsCount > 0" class="lm-tab-badge">{{ countedCompetitionsCount }}</span>
              </button>
              <button
                type="button"
                class="lm-tab-btn"
                :class="{ active: activeRoomTab === 'squads' }"
                @click="activeRoomTab = 'squads'"
              >
                {{ t('draft.subTabSquads', { count: acceptedParticipantsInOrder.length }) }}
              </button>
            </template>

            <template v-else>
              <button
                type="button"
                class="lm-tab-btn"
                :class="{ active: activeRoomTab === 'main' }"
                @click="activeRoomTab = 'main'"
              >
                {{ t('draft.subTabFlow') }}
              </button>
            </template>

            <button
              type="button"
              class="lm-tab-btn"
              :class="{ active: activeRoomTab === 'calendar' }"
              @click="openCalendarTab"
            >
              {{ t('draft.subTabCal') }}
            </button>
          </nav>
        </header>

        <!-- ========================================== -->
        <!-- ZAKŁADKA WSPÓLNA: KALENDARZ TURNIEJU       -->
        <!-- ========================================== -->
        <div v-if="activeRoomTab === 'calendar'" class="card calendar-league-card">
          <div class="card-header flex-between">
            <div>
              <h3>{{ t('draft.calHeader', { title: `${categoryLabels[selectedLeague.category_code] || selectedLeague.category_code} ${selectedLeague.season}` }) }}</h3>
              <p class="subtitle">
                {{ t('draft.calSimpleSubHint') }} • {{ t('draft.scoringFromPrefix') }} <strong>{{ scoringStartDisplay }}</strong><template v-if="selectedLeague.scoring_to_date"> {{ t('draft.scoringToPrefix') }} <strong>{{ selectedLeague.scoring_to_date }}</strong></template>.
              </p>
            </div>
            <button type="button" class="btn-secondary" :disabled="isLoadingCalendar" @click="fetchLeagueCalendar">
              {{ t('draft.calRefresh') }}
            </button>
          </div>
          <div class="card-body">
            <div class="cal-filter-pills">
              <button type="button" class="cal-filter-btn" :class="{ active: calendarFilterMode === 'all' }" @click="calendarFilterMode = 'all'">
                {{ t('draft.calFilterAll', { count: leagueCalendarEvents.length }) }}
              </button>
              <button type="button" class="cal-filter-btn" :class="{ active: calendarFilterMode === 'completed' }" @click="calendarFilterMode = 'completed'">
                {{ t('draft.calFilterDone', { count: leagueCalendarEvents.filter((e) => e.status === 'COMPLETED').length }) }}
              </button>
              <button type="button" class="cal-filter-btn" :class="{ active: calendarFilterMode === 'upcoming' }" @click="calendarFilterMode = 'upcoming'">
                {{ t('draft.calFilterFuture', { count: leagueCalendarEvents.filter((e) => e.status !== 'COMPLETED' && e.status !== 'CANCELLED').length }) }}
              </button>
            </div>

            <SkiLoader v-if="isLoadingCalendar" :text="t('draft.calLoading')" />
            <div v-else-if="filteredLeagueCalendarEvents.length === 0" class="empty-side">{{ t('draft.calEmpty') }}</div>
            <div v-else class="cal-events-list">
              <div
                v-for="ev in filteredLeagueCalendarEvents"
                :key="ev.event_id"
                class="cal-event-item"
                :class="{ 'cal-in-scope': ev.status === 'COMPLETED', 'cal-excluded': ev.status === 'CANCELLED' }"
              >
                <div class="cal-ev-main">
                  <div class="cal-ev-top">
                    <CountryFlag v-if="ev.country" :code="ev.country" size="sm" />
                    <strong class="cal-ev-place">{{ ev.place }}</strong>
                    <span class="cal-ev-dates">{{ ev.date_label }}</span>
                  </div>
                  <div class="cal-ev-badges">
                    <span v-if="ev.status === 'COMPLETED'" class="cal-pill active-done">
                      {{ t('draft.calStatusDone') }}
                    </span>
                    <span v-else-if="ev.status === 'CANCELLED'" class="cal-pill excluded">
                      {{ t('draft.calPillCancelled') }}
                    </span>
                    <span v-else class="cal-pill active-future">
                      {{ t('draft.calStatusFuture') }}
                    </span>
                  </div>
                </div>
                <div v-if="ev.sessions?.length" class="cal-ev-sessions">
                  <RouterLink v-for="s in ev.sessions" :key="s.id" :to="`/sessions/${s.id}`" class="cal-session-link">
                    {{ t('draft.calResultsLink', { date: s.date }) }}
                  </RouterLink>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- ========================================== -->
        <!-- FAZA 1: LOBBY                              -->
        <!-- ========================================== -->
        <div v-else-if="selectedLeague.status === 'LOBBY'" class="lobby-grid">
          <!-- LEWA KOLUMNA: KONFIGURATOR (HOST) LUB KARTY ZASAD (GOŚĆ) -->
          <div class="card">
            <div class="card-header">
              <h3>{{ isCreator ? t('draft.lobbyTitle') : t('draft.rulesSummaryTitle') }}</h3>
            </div>

            <div v-if="isCreator" class="card-body form-stack">
              <div class="form-row-2">
                <div class="form-group">
                  <label>{{ t('draft.leagueName') }}</label>
                  <input v-model="lobbyForm.name" type="text" class="form-input" />
                </div>
                <div class="form-group">
                  <label>{{ t('draft.tournamentShort') }}</label>
                  <select v-model="lobbyForm.category_code" class="form-select">
                    <option v-for="tOpt in tournamentOptions" :key="tOpt.code" :value="tOpt.code">
                      {{ tOpt.label }}
                    </option>
                  </select>
                </div>
              </div>
              <div class="form-row-2">
                <div class="form-group">
                  <label>{{ t('common.season') }}</label>
                  <select v-model="lobbyForm.season" class="form-select">
                    <option v-for="yr in SEASON_OPTIONS" :key="yr" :value="yr">{{ yr }}</option>
                  </select>
                </div>
                <div class="form-group">
                  <label>{{ t('draft.picksRangeLabel') }}</label>
                  <select v-model.number="lobbyForm.picks_per_player" class="form-select">
                    <option v-for="cnt in PICKS_COUNT_OPTIONS" :key="cnt" :value="cnt">
                      {{ cnt === 6 ? t('draft.picksDefault', { n: cnt }) : t('draft.picksOpt', { n: cnt }) }}
                    </option>
                  </select>
                </div>
              </div>
              <div class="form-row-2">
                <div class="form-group">
                  <label>{{ t('draft.snakeShort') }}</label>
                  <select v-model="lobbyForm.order_mode" class="form-select">
                    <option value="CUSTOM">{{ t('draft.hostDecides') }}</option>
                    <option value="RANDOM">{{ t('draft.randomOnStart') }}</option>
                  </select>
                </div>
                <div class="form-group">
                  <label>{{ t('draft.countFrom') }}</label>
                  <select
                    class="form-select"
                    :value="lobbyCutoffPreview.competition_options.some((o) => o.date === lobbyForm.scoring_from_date) ? lobbyForm.scoring_from_date : '__CUSTOM__'"
                    @change="onCutoffCompetitionChange($event)"
                  >
                    <option value="">{{ t('draft.allTournaments') }}</option>
                    <option v-for="opt in lobbyCutoffPreview.competition_options" :key="opt.key" :value="opt.date">
                      {{ formatCutoffOptionLabel(opt) }}
                    </option>
                    <option value="__CUSTOM__">{{ t('draft.customDateOpt') }}</option>
                  </select>
                </div>
              </div>
              <div v-if="lobbyShowCustomDates || !lobbyCutoffPreview.competition_options.length" class="form-row-2">
                <div class="form-group">
                  <label>{{ t('draft.dateFromExact') }}</label>
                  <input v-model="lobbyForm.scoring_from_date" type="date" class="form-input" />
                </div>
                <div class="form-group">
                  <label>{{ t('draft.dateToExact') }}</label>
                  <input v-model="lobbyForm.scoring_to_date" type="date" class="form-input" />
                </div>
              </div>
              <div class="cutoff-toggle-line">
                <small class="hint-text">
                  {{ t('draft.scoringStartLabel') }} <strong>{{ getSelectedCutoffCompLabel(lobbyForm.scoring_from_date, lobbyCutoffPreview.competition_options) }}</strong>
                </small>
                <button type="button" class="btn-link-xs" @click="lobbyShowCustomDates = !lobbyShowCustomDates">
                  {{ lobbyShowCustomDates ? t('draft.hideManualDates') : t('draft.adjustManualDates') }}
                </button>
              </div>

              <div class="snake-hint-box">{{ t('draft.snakeRule') }}</div>

              <div class="cutoff-info-box info-clean">
                <span>
                  {{ t('draft.scoringFromPrefix') }} <strong>{{ scoringStartDisplay }}</strong>
                  <template v-if="selectedLeague.scoring_to_date"> {{ t('draft.scoringToPrefix') }} <strong>{{ selectedLeague.scoring_to_date }}</strong></template>
                </span>
              </div>

              <div class="lobby-actions-row">
                <button type="button" class="btn-secondary" :disabled="isBusy" @click="saveLobbyConfig()">
                  {{ t('draft.saveConfig') }}
                </button>
                <button
                  type="button"
                  class="btn-start-draft"
                  :disabled="isBusy || acceptedParticipantsInOrder.length < 2"
                  @click="startDraft"
                >
                  {{ t('draft.startDraftCount', { count: acceptedParticipantsInOrder.length }) }}
                </button>
              </div>
              <small v-if="acceptedParticipantsInOrder.length < 2" class="hint-text">{{ t('draft.minPlayersHint') }}</small>
            </div>

            <!-- Czysty widok zasad dla zaproszonego / uczestnika -->
            <div v-else class="card-body form-stack">
              <div class="rules-summary-grid">
                <div class="rule-tile">
                  <span>{{ t('draft.ruleTournament') }}</span>
                  <strong>{{ categoryLabels[selectedLeague.category_code] || selectedLeague.category_code }}</strong>
                </div>
                <div class="rule-tile">
                  <span>{{ t('draft.ruleSeason') }}</span>
                  <strong>{{ selectedLeague.season }}</strong>
                </div>
                <div class="rule-tile">
                  <span>{{ t('draft.ruleSquadSize') }}</span>
                  <strong>{{ formatJumpersCount(selectedLeague.picks_per_player) }}</strong>
                </div>
                <div class="rule-tile">
                  <span>{{ t('draft.ruleOrder') }}</span>
                  <strong>{{ selectedLeague.order_mode === 'RANDOM' ? t('draft.randomOnStart') : t('draft.hostDecides') }}</strong>
                </div>
                <div class="rule-tile">
                  <span>{{ t('draft.ruleScoringFrom') }}</span>
                  <strong>{{ selectedLeague.scoring_from_date || t('draft.allFeminine') }}</strong>
                </div>
              </div>
              <div class="snake-hint-box">{{ t('draft.snakeRule') }}</div>
              <div class="cutoff-info-box info-clean">
                <span>
                  {{ t('draft.scoringFromPrefix') }} <strong>{{ scoringStartDisplay }}</strong>
                  <template v-if="selectedLeague.scoring_to_date"> {{ t('draft.scoringToPrefix') }} <strong>{{ selectedLeague.scoring_to_date }}</strong></template>
                </span>
              </div>
            </div>
          </div>

          <!-- PRAWA KOLUMNA: MENEDŻEROWIE I ZAPROSZENIA -->
          <div class="card">
            <div class="card-header flex-between">
              <h3>{{ t('draft.participantsTitle', { count: acceptedParticipantsInOrder.length }) }}</h3>
              <button
                v-if="isCreator && acceptedParticipantsInOrder.length >= 2"
                type="button"
                class="btn-secondary"
                :disabled="isBusy"
                @click="randomizeOrderPreview"
              >
                {{ t('draft.shuffleOrder') }}
              </button>
            </div>
            <div class="card-body form-stack">
              <div class="participants-list">
                <div v-for="(p, idx) in acceptedParticipantsInOrder" :key="p.user_id" class="participant-row">
                  <span class="order-num">#{{ idx + 1 }}</span>
                  <img v-if="p.picture" :src="p.picture" class="p-avatar" alt="Avatar" />
                  <div class="p-info">
                    <strong>{{ p.name }}</strong>
                    <small>{{ p.user_id === selectedLeague.creator_id ? t('draft.roleHost') : t('draft.roleAccepted') }}</small>
                  </div>
                  <div v-if="isCreator" class="order-btns">
                    <button type="button" class="btn-tiny" :disabled="idx === 0 || isBusy" @click="moveOrder(idx, -1)">↑</button>
                    <button
                      type="button"
                      class="btn-tiny"
                      :disabled="idx === acceptedParticipantsInOrder.length - 1 || isBusy"
                      @click="moveOrder(idx, 1)"
                    >
                      ↓
                    </button>
                    <button
                      v-if="p.user_id !== selectedLeague.creator_id"
                      type="button"
                      class="btn-tiny danger"
                      :disabled="isBusy"
                      @click="removeLobbyParticipant(p.user_id)"
                    >
                      ✕
                    </button>
                  </div>
                </div>

                <div v-for="p in invitedParticipants" :key="p.user_id" class="participant-row invited">
                  <span class="order-num">⏳</span>
                  <img v-if="p.picture" :src="p.picture" class="p-avatar" alt="Avatar" />
                  <div class="p-info">
                    <strong>{{ p.name }}</strong>
                    <small>{{ t('draft.awaitingInvite') }}</small>
                  </div>
                  <button
                    v-if="isCreator"
                    type="button"
                    class="btn-tiny danger"
                    :disabled="isBusy"
                    @click="removeLobbyParticipant(p.user_id)"
                  >
                    {{ t('draft.revoke') }}
                  </button>
                </div>
              </div>

              <!-- Kod zaproszenia do ligi -->
              <div v-if="selectedLeague.invite_code" class="invite-code-box">
                <div class="invite-code-meta">
                  <strong>{{ t('draft.inviteCodeTitle') }}</strong>
                  <small>{{ t('draft.inviteCodeSub') }}</small>
                </div>
                <div class="invite-code-actions">
                  <code class="invite-code-pill">{{ selectedLeague.invite_code }}</code>
                  <button type="button" class="btn-copy-code" @click="copyInviteCode(selectedLeague.invite_code)">
                    {{ codeCopied ? t('draft.codeCopied') : t('draft.copyCode') }}
                  </button>
                </div>
              </div>

              <!-- Wyszukiwarka graczy -->
              <div v-if="isCreator" class="invite-search-box">
                <h4>{{ t('draft.inviteTitle') }}</h4>
                <div class="search-bar-row">
                  <input
                    v-model="inviteQuery"
                    type="text"
                    class="form-input"
                    :placeholder="t('draft.invitePh')"
                    @input="onInviteSearchInput"
                    @keyup.enter="searchUsersToInvite"
                  />
                  <button type="button" class="btn-secondary" :disabled="isSearchingUsers" @click="searchUsersToInvite">
                    {{ t('common.search') }}
                  </button>
                </div>
                <div class="invite-results">
                  <div v-for="u in inviteCandidates" :key="u.user_id" class="invite-user-row">
                    <div class="u-left">
                      <img v-if="u.picture" :src="u.picture" class="p-avatar" alt="Avatar" />
                      <div>
                        <strong>{{ u.name }}</strong>
                        <small v-if="!u.eligible" class="hint-text">{{ u.ineligible_reason }}</small>
                      </div>
                    </div>
                    <button
                      type="button"
                      class="btn-invite-sm"
                      :disabled="
                        !u.eligible ||
                        isBusy ||
                        selectedLeague.participants?.some((x: any) => x.user_id === u.user_id)
                      "
                      @click="inviteUser(u.user_id)"
                    >
                      {{
                        selectedLeague.participants?.some((x: any) => x.user_id === u.user_id)
                          ? t('draft.inLeague')
                          : u.eligible
                            ? t('draft.inviteBtn')
                            : t('draft.unavailable')
                      }}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- ========================================== -->
        <!-- FAZA 2: ACTIVE DRAFT (FPL DRAFT ROOM)      -->
        <!-- ========================================== -->
        <div v-else-if="selectedLeague.status === 'ACTIVE_DRAFT'" class="active-draft-section">
          <!-- ON-THE-CLOCK BANNER -->
          <div class="turn-banner" :class="{ 'my-turn': isMyTurn }">
            <div class="tb-top-row">
              <div>
                <span class="round-tag">
                  {{ t('draft.snakeRoundInfo', { round: selectedLeague.current_round, picks: selectedLeague.picks_per_player, pick: selectedLeague.current_pick_index + 1, total: selectedLeague.total_picks }) }}
                </span>
                <h2 v-if="isMyTurn">{{ t('draft.yourTurn') }}</h2>
                <h2 v-else>{{ t('draft.otherTurnPrefix') }} <strong>{{ currentTurnPlayerName }}</strong> {{ t('draft.otherTurnHint') }}</h2>
              </div>
            </div>
            <div class="turn-progress-bar">
              <div
                class="turn-progress-fill"
                :style="{ width: `${Math.round((selectedLeague.current_pick_index / Math.max(1, selectedLeague.total_picks)) * 100)}%` }"
              ></div>
            </div>
            <div v-if="selectedLeague.upcoming_turns?.length" class="snake-queue-strip">
              <span class="queue-label">{{ t('draft.snakeQueue') }}</span>
              <span
                v-for="tItem in selectedLeague.upcoming_turns"
                :key="tItem.pick_number"
                class="queue-pill"
                :class="{ current: tItem.is_current, me: tItem.user_id === myUserId }"
              >
                R{{ tItem.round }}.{{ tItem.pick_number }}: {{ tItem.name }}
              </span>
            </div>
          </div>

          <!-- WIDOK A: PULA SKOCZKÓW + TWÓJ SKŁAD -->
          <div v-if="activeRoomTab === 'pool'" class="draft-board-grid">
            <div class="card pool-card">
              <div class="card-header pool-header-stack">
                <div class="flex-between pool-title-row">
                  <h3>{{ t('draft.poolTitle') }}</h3>
                  <button
                    type="button"
                    class="pool-filters-toggle-btn"
                    :class="{ active: showMobileFilters || activeFiltersCount > 0 }"
                    :aria-expanded="showMobileFilters"
                    @click="showMobileFilters = !showMobileFilters"
                  >
                    {{ t('draft.poolFiltersBtn') }}<template v-if="activeFiltersCount > 0"> ({{ activeFiltersCount }})</template>
                  </button>
                </div>
                <div class="pool-filters-bar">
                  <div class="pool-search-row">
                    <input
                      v-model="athleteQuery"
                      type="text"
                      class="form-input"
                      :placeholder="t('draft.poolSearchPh')"
                      @input="onAthleteSearchInput"
                    />
                  </div>
                  <div class="pool-collapsible-filters" :class="{ 'is-open': showMobileFilters }">
                    <div ref="countryDropdownRef" class="country-dropdown-wrap">
                      <button
                        type="button"
                        class="country-dd-trigger"
                        :class="{ active: selectedCountries.length > 0 }"
                        @click="showCountryDropdown = !showCountryDropdown"
                      >
                        <span v-if="selectedCountries.length === 0" class="country-dd-placeholder">
                          🌍 {{ t('draft.countryDropdownBtn') }}: {{ t('draft.poolAllCountries') }}
                        </span>
                        <span v-else class="country-dd-selected-tags">
                          <span v-for="cc in selectedCountries.slice(0, 3)" :key="cc" class="country-dd-mini-tag">
                            <CountryFlag :code="cc" size="xs" /> {{ cc }}
                          </span>
                          <span v-if="selectedCountries.length > 3" class="country-dd-more">
                            +{{ selectedCountries.length - 3 }}
                          </span>
                        </span>
                        <span class="country-dd-caret">▾</span>
                      </button>

                      <div v-if="showCountryDropdown" class="country-dd-menu">
                        <div class="country-dd-header">
                          <input
                            v-model="countrySearchQuery"
                            type="text"
                            class="country-dd-search"
                            :placeholder="t('draft.countrySearchPh')"
                            @click.stop
                          />
                          <button
                            v-if="selectedCountries.length > 0"
                            type="button"
                            class="country-dd-clear-btn"
                            @click.stop="clearSelectedCountries"
                          >
                            {{ t('draft.countryClearBtn') }}
                          </button>
                        </div>
                        <div v-if="selectedCountries.length > 0" class="country-dd-summary">
                          {{ t('draft.countrySelectedCount', { count: selectedCountries.length }) }}
                        </div>
                        <div class="country-dd-list">
                          <div v-if="filteredDropdownCountries.length === 0" class="country-dd-empty">
                            {{ t('draft.countryEmptySearch') }}
                          </div>
                          <label
                            v-for="c in filteredDropdownCountries"
                            :key="c.code"
                            class="country-dd-item"
                            :class="{ checked: selectedCountries.includes(c.code) }"
                          >
                            <input
                              type="checkbox"
                              :checked="selectedCountries.includes(c.code)"
                              @change="toggleCountrySelection(c.code)"
                            />
                            <CountryFlag :code="c.code" size="xs" />
                            <span class="country-dd-code">{{ c.code }}</span>
                            <span class="country-dd-count">{{ c.count }}</span>
                          </label>
                        </div>
                      </div>
                    </div>
                    <select v-model="athleteSortBy" class="form-select sort-select-sm" @change="onAthleteSortChange">
                      <option value="wc_points">{{ t('draft.poolSortWcPoints') }}</option>
                      <option value="price">{{ t('draft.poolSortPrice') }}</option>
                      <option value="name">{{ t('draft.poolSortName') }}</option>
                    </select>
                    <label class="hide-picked-toggle">
                      <input type="checkbox" v-model="showPickedAthletes" />
                      <span>{{ t('draft.poolShowPicked') }}</span>
                    </label>
                  </div>
                </div>
              </div>

              <div class="card-body pool-list">
                <SkiLoader v-if="isLoadingAthletes" :text="t('draft.poolLoading')" />
                <div v-else-if="displayedPoolAthletes.length === 0" class="empty-side">
                  {{ t('draft.poolEmptyFilter') }}
                </div>
                <template v-else>
                  <div
                    v-for="ath in visiblePoolAthletes"
                    :key="ath.fis_code"
                    class="pool-athlete-row"
                    :class="{ 'is-picked': Boolean(isAthleteAlreadyPicked(ath.fis_code)) }"
                  >
                    <div class="ath-meta">
                      <CountryFlag :code="ath.country_code" size="sm" />
                      <span class="ath-mini-avatar-wrap">
                        <img
                          v-if="getAthleteAvatarUrl(ath)"
                          :src="getAthleteAvatarUrl(ath)!"
                          :alt="ath.full_name"
                          class="ath-mini-avatar"
                          width="34"
                          height="34"
                          loading="lazy"
                          decoding="async"
                          @error="markAthleteAvatarFailed(ath)"
                        />
                        <span v-else class="ath-mini-avatar-fallback">{{ getAthleteInitials(ath.full_name) }}</span>
                      </span>
                      <div class="ath-text-col">
                        <strong>{{ ath.full_name }}</strong>
                        <small class="hint-text">
                          FIS {{ ath.fis_code }}
                          • <span class="wc-pts-pill">{{ t('draft.poolWcPtsBadge', { pts: ath.wc_points ?? 0 }) }}</span>
                          <template v-if="ath.price != null"> • <span class="esm-price-pill">{{ Number(ath.price).toFixed(1) }}</span><span v-if="ath.price_delta != null && ath.price_delta !== 0" class="price-delta" :class="ath.price_delta > 0 ? 'delta-up' : 'delta-down'" :title="getPriceDeltaTitle(ath)">{{ formatPriceDelta(ath.price_delta) }}</span></template>
                        </small>
                      </div>
                    </div>
                    <div class="ath-action-col">
                      <span v-if="isAthleteAlreadyPicked(ath.fis_code)" class="picked-by-tag">
                        {{ isAthleteAlreadyPicked(ath.fis_code) }}
                      </span>
                      <button
                        v-else
                        type="button"
                        class="btn-pick"
                        :disabled="!isMyTurn || isBusy"
                        @click="requestPickConfirmation(ath)"
                      >
                        {{ t('draft.pickBtn') }}
                      </button>
                    </div>
                  </div>
                  <div v-if="remainingPoolAthletes > 0" class="pool-show-more-bar">
                    <small class="hint-text">
                      {{ t('draft.poolShowingCount', { shown: visiblePoolAthletes.length, total: displayedPoolAthletes.length }) }}
                    </small>
                    <button type="button" class="btn-secondary btn-show-more" @click="showMorePoolAthletes">
                      {{ t('draft.poolShowMore', { count: Math.min(POOL_PAGE_SIZE, remainingPoolAthletes) }) }}
                    </button>
                  </div>
                </template>
              </div>
            </div>

            <!-- PRAWA KOLUMNA STICKY: TWÓJ SKŁAD (SLOTY 1..N) + POSTĘP -->
            <div class="draft-side-stack">
              <div class="card my-squad-card">
                <div class="card-header">
                  <h3>{{ t('draft.mySquadTitle', { filled: myParticipant?.picks?.length || 0, total: selectedLeague.picks_per_player }) }}</h3>
                </div>
                <div class="card-body my-squad-slots">
                  <div
                    v-for="slot in mySquadSlots"
                    :key="slot.slotNum"
                    class="squad-slot-row"
                    :class="{ filled: Boolean(slot.pick), empty: !slot.pick }"
                  >
                    <span class="slot-index">{{ slot.slotNum }}</span>
                    <template v-if="slot.pick">
                      <span class="ath-mini-avatar-wrap small">
                        <img
                          v-if="getAthleteAvatarUrl(slot.pick)"
                          :src="getAthleteAvatarUrl(slot.pick)!"
                          :alt="slot.pick.full_name"
                          class="ath-mini-avatar"
                          loading="lazy"
                          @error="markAthleteAvatarFailed(slot.pick)"
                        />
                        <span v-else class="ath-mini-avatar-fallback">{{ getAthleteInitials(slot.pick.full_name) }}</span>
                      </span>
                      <CountryFlag :code="slot.pick.country_code" size="xs" />
                      <strong class="slot-ath-name">{{ slot.pick.full_name }}</strong>
                      <span class="slot-round-tag">R{{ slot.pick.round }}</span>
                    </template>
                    <span v-else class="slot-empty-text">{{ t('draft.emptySlotLabel', { slot: slot.slotNum }) }}</span>
                  </div>
                </div>
              </div>

              <div class="card">
                <div class="card-header">
                  <h3>{{ t('draft.allManagersTitle') }}</h3>
                </div>
                <div class="card-body live-rosters">
                  <div
                    v-for="p in acceptedParticipantsInOrder"
                    :key="p.user_id"
                    class="roster-box"
                    :class="{ 'is-on-clock': p.user_id === selectedLeague.current_turn_user_id }"
                  >
                    <div class="roster-top">
                      <strong>{{ p.name }}</strong>
                      <span>{{ p.picks?.length || 0 }}/{{ selectedLeague.picks_per_player }}</span>
                    </div>
                    <div class="roster-chips">
                      <span v-for="pk in p.picks" :key="pk.fis_code" class="pick-chip">
                        <span class="pick-r">R{{ pk.round }}.</span>
                        <span class="ath-mini-avatar-wrap xs">
                          <img
                            v-if="getAthleteAvatarUrl(pk)"
                            :src="getAthleteAvatarUrl(pk)!"
                            :alt="pk.full_name"
                            class="ath-mini-avatar"
                            loading="lazy"
                            @error="markAthleteAvatarFailed(pk)"
                          />
                          <span v-else class="ath-mini-avatar-fallback">{{ getAthleteInitials(pk.full_name) }}</span>
                        </span>
                        <CountryFlag :code="pk.country_code" size="xs" />
                        <span>{{ pk.full_name }}</span>
                      </span>
                      <small v-if="!p.picks?.length" class="hint-text">{{ t('draft.noPicksYet') }}</small>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- WIDOK B: TABLICA DRAFTA (FPL SNAKE MATRIX) -->
          <div v-else-if="activeRoomTab === 'grid'" class="card matrix-card">
            <div class="card-header">
              <h3>{{ t('draft.subTabGrid') }}</h3>
            </div>
            <div class="card-body table-responsive">
              <table class="draft-matrix-table">
                <thead>
                  <tr>
                    <th class="th-round">{{ t('draft.matrixRoundCol') }}</th>
                    <th v-for="(mgr, mIdx) in acceptedParticipantsInOrder" :key="mgr.user_id">
                      <div class="matrix-mgr-head" :class="{ me: mgr.user_id === myUserId }">
                        <span>#{{ mIdx + 1 }} {{ mgr.name }}</span>
                      </div>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in snakeMatrixRows" :key="row.round">
                    <td class="td-round">
                      <strong>R{{ row.round }}</strong>
                      <span class="snake-dir">{{ row.isReverse ? '←' : '→' }}</span>
                    </td>
                    <td
                      v-for="cell in row.cells"
                      :key="`${row.round}_${cell.managerId}`"
                      class="matrix-cell"
                      :class="{ filled: Boolean(cell.pick), active: cell.isCurrent }"
                    >
                      <div v-if="cell.pick" class="matrix-pick-card">
                        <div class="mpc-top">
                          <span class="mpc-num">#{{ cell.pickNum }}</span>
                          <CountryFlag :code="cell.pick.country_code" size="xs" />
                        </div>
                        <strong class="mpc-name">{{ cell.pick.full_name }}</strong>
                      </div>
                      <div v-else-if="cell.isCurrent" class="matrix-now-badge">
                        🎯 {{ t('draft.matrixPickNow') }} (#{{ cell.pickNum }})
                      </div>
                      <div v-else class="matrix-pending-slot">
                        #{{ cell.pickNum }} • {{ t('draft.matrixEmptySlot') }}
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <!-- ========================================== -->
        <!-- FAZA 3: DRAFT ZAKOŃCZONY                   -->
        <!-- ========================================== -->
        <div v-else-if="selectedLeague.status === 'DRAFT_FINISHED'" class="draft-finished-section">
          <div class="launch-banner">
            <div>
              <h3>{{ t('draft.finishedBannerTitle', { count: selectedLeague.picks_per_player }) }}</h3>
              <p v-if="isCreator">{{ t('draft.finishedCreatorHint', { season: selectedLeague.season }) }}</p>
              <p v-else>{{ t('draft.finishedGuestHint', { host: selectedLeague.creator_name }) }}</p>
            </div>
            <button v-if="isCreator" type="button" class="btn-start-draft" :disabled="isBusy" @click="launchSeasonLeague">
              {{ t('draft.startLeagueBtn') }}
            </button>
          </div>

          <div class="card">
            <div class="card-header">
              <h3>{{ t('draft.finalRosters') }}</h3>
            </div>
            <div class="card-body finished-rosters-grid">
              <div v-for="p in acceptedParticipantsInOrder" :key="p.user_id" class="roster-box">
                <div class="roster-top">
                  <strong>{{ p.name }}</strong>
                  <span>{{ p.picks?.length || 0 }}/{{ selectedLeague.picks_per_player }}</span>
                </div>
                <div class="roster-chips">
                  <span v-for="pk in p.picks" :key="pk.fis_code" class="pick-chip">
                    <span class="pick-r">{{ pk.round }}.</span>
                    <span class="ath-mini-avatar-wrap xs">
                      <img
                        v-if="getAthleteAvatarUrl(pk)"
                        :src="getAthleteAvatarUrl(pk)!"
                        :alt="pk.full_name"
                        class="ath-mini-avatar"
                        loading="lazy"
                        @error="markAthleteAvatarFailed(pk)"
                      />
                      <span v-else class="ath-mini-avatar-fallback">{{ getAthleteInitials(pk.full_name) }}</span>
                    </span>
                    <CountryFlag :code="pk.country_code" size="xs" />
                    <span>{{ pk.full_name }}</span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- ========================================== -->
        <!-- FAZA 4: LIGA AKTYWNA (FPL DRAFT DASHBOARD) -->
        <!-- ========================================== -->
        <div v-else-if="isLeagueStandingsPhase" class="dashboard-section">
          <!-- ZAKŁADKA: KONKURSY (ZBIORCZA LISTA ROZWIJANYCH KONKURSÓW, NAJNOWSZY NA GÓRZE) -->
          <DraftCompetitionsBreakdown
            v-if="activeRoomTab === 'competitions'"
            :standings="selectedLeague.standings || []"
            :counted-competitions="selectedLeague.counted_competitions || []"
            :current-user-id="myUserId"
            @select-player="openPlayerDetailsModal"
          />

          <!-- ZAKŁADKA: SKŁADY MENEDŻERÓW -->
          <div v-else-if="activeRoomTab === 'squads'" class="squads-comparison-grid">
            <div
              v-for="(row, rIdx) in (selectedLeague.standings as any[])"
              :key="row.user_id"
              class="squad-manager-card"
              :class="{ 'me-squad': row.user_id === myUserId }"
            >
              <div class="smc-header">
                <div class="u-left">
                  <span class="smc-rank">#{{ rIdx + 1 }}</span>
                  <img v-if="row.picture" :src="row.picture" class="p-avatar" alt="Avatar" />
                  <div class="smc-name-col">
                    <strong>{{ row.name }}</strong>
                    <small v-if="rIdx === 0" class="gap-leader">{{ t('draft.gapLeader') }}</small>
                    <small v-else class="gap-behind">{{ t('draft.gapBehind', { pts: formatPts(leaderPoints - row.total_points) }) }}</small>
                  </div>
                </div>
                <div class="smc-total-pts">
                  <strong>{{ formatPts(row.total_points || 0) }}</strong> <span>{{ t('common.pts') }}</span>
                  <div v-if="getManagerLastEventPoints(row) !== null" class="smc-last-sub">
                    {{ t('draft.lastEventShort') }}: +{{ formatPts(getManagerLastEventPoints(row) || 0) }}
                  </div>
                </div>
              </div>

              <div class="smc-roster-list">
                <div v-if="!row.picks?.length" class="empty-side">{{ t('draft.noSquadPicks') }}</div>
                <div v-for="pk in row.picks" :key="pk.fis_code" class="smc-athlete-row">
                  <div class="u-left smc-ath-left">
                    <span class="ath-mini-avatar-wrap small">
                      <img
                        v-if="getAthleteAvatarUrl(pk)"
                        :src="getAthleteAvatarUrl(pk)!"
                        :alt="pk.full_name"
                        class="ath-mini-avatar"
                        loading="lazy"
                        @error="markAthleteAvatarFailed(pk)"
                      />
                      <span v-else class="ath-mini-avatar-fallback">{{ getAthleteInitials(pk.full_name) }}</span>
                    </span>
                    <CountryFlag :code="pk.country_code" size="xs" />
                    <span class="smc-ath-name">{{ pk.full_name }}</span>
                  </div>
                  <div class="smc-ath-metrics">
                    <span
                      v-if="getPickLastEvent(pk)"
                      class="last-ev-pill"
                      :class="`tier-${getPickLastEvent(pk)!.tier}`"
                    >
                      {{ getPickLastEvent(pk)!.points > 0 ? `+${formatPts(getPickLastEvent(pk)!.points)}` : '0' }}
                    </span>
                    <strong class="smc-ath-pts">{{ formatPts(pk.points || 0) }} {{ t('common.pts') }}</strong>
                  </div>
                </div>
              </div>

              <div class="smc-footer">
                <button type="button" class="details-modal-link" @click="openPlayerDetailsModal(row)">
                  {{ t('draft.viewEventsBtn') }}
                </button>
              </div>
            </div>
          </div>

          <!-- ZAKŁADKA: TABELA LIGI -->
          <div v-else class="standings-tab-stack">
            <!-- PASEK PODSUMOWANIA FPL DRAFT -->
            <div class="fpl-kpi-grid">
              <div class="fpl-kpi-card is-accent">
                <span class="kpi-label">{{ t('draft.kpiYourRank') }}</span>
                <template v-if="myStandingSummary">
                  <strong class="kpi-value">#{{ myStandingSummary.rank }} <span>/ {{ myStandingSummary.total }}</span></strong>
                  <small class="kpi-sub">
                    {{ formatPts(myStandingSummary.row.total_points || 0) }} {{ t('common.pts') }}
                    <template v-if="getManagerLastEventPoints(myStandingSummary.row) !== null">
                      • {{ t('draft.lastEventShort') }}: +{{ formatPts(getManagerLastEventPoints(myStandingSummary.row) || 0) }}
                    </template>
                  </small>
                </template>
                <template v-else>
                  <strong class="kpi-value">—</strong>
                </template>
              </div>

              <div class="fpl-kpi-card">
                <span class="kpi-label">{{ t('draft.kpiLeader') }}</span>
                <template v-if="leaderRow">
                  <strong class="kpi-value kpi-truncate">{{ leaderRow.name }}</strong>
                  <small class="kpi-sub kpi-green">{{ formatPts(leaderPoints) }} {{ t('common.pts') }}</small>
                </template>
                <template v-else>
                  <strong class="kpi-value">—</strong>
                </template>
              </div>

              <div class="fpl-kpi-card">
                <span class="kpi-label">{{ t('draft.kpiEventsPlayed') }}</span>
                <strong class="kpi-value">{{ countedCompetitionsCount }}</strong>
                <small class="kpi-sub">{{ categoryLabels[selectedLeague.category_code] || selectedLeague.category_code }} {{ selectedLeague.season }}</small>
              </div>

              <button
                type="button"
                class="fpl-kpi-card is-clickable"
                @click="activeRoomTab = 'competitions'"
              >
                <span class="kpi-label">{{ t('draft.kpiLatestEvent') }}</span>
                <template v-if="latestCompetition">
                  <strong class="kpi-value kpi-place-line">
                    <CountryFlag v-if="latestCompetition.country" :code="latestCompetition.country" size="xs" />
                    <span class="kpi-truncate">{{ latestCompetition.event_place }}</span>
                  </strong>
                  <small class="kpi-sub kpi-link">{{ latestCompetition.date }} • {{ t('draft.kpiViewAllComps') }} →</small>
                </template>
                <template v-else>
                  <strong class="kpi-value">—</strong>
                  <small class="kpi-sub">{{ t('draft.kpiNoEventsYet') }}</small>
                </template>
              </button>
            </div>

            <!-- KARTA TABELI LIGI + WYKRES POSTĘPU -->
            <div class="card standings-showcase-card">
              <div class="standings-showcase-header flex-between">
                <div>
                  <div class="showcase-eyebrow">{{ t('draft.standingsEyebrow') }}</div>
                  <h3>{{ categoryLabels[selectedLeague.category_code] || selectedLeague.category_code }} • {{ t('common.season') }} {{ selectedLeague.season }}</h3>
                  <p class="showcase-sub">
                    {{ t('draft.standingsSubStart') }} {{ selectedLeague.scoring_from_date || t('draft.calSubStart') }}
                    <template v-if="selectedLeague.scoring_to_date"> {{ t('draft.toPrefix') }} {{ selectedLeague.scoring_to_date }}</template>.
                    {{ t('draft.standingsTieHint') }}
                  </p>
                </div>
                <div class="league-top-actions">
                  <button type="button" class="btn-dark-ghost" @click="expandAllStandings">{{ t('draft.expandAll') }}</button>
                  <button v-if="expandedStandingUserIds.length > 0" type="button" class="btn-dark-ghost" @click="collapseAllStandings">
                    {{ t('draft.collapseBtn') }}
                  </button>
                </div>
              </div>

              <div class="standings-showcase-body">
                <div class="standings-table-wrap">
                  <table class="standings-table dark-table">
                    <thead>
                      <tr>
                        <th class="col-rank-th">{{ t('draft.thPos') }}</th>
                        <th>{{ t('draft.thPlayer') }}</th>
                        <th class="col-roster-th">{{ t('draft.thSquad') }}</th>
                        <th v-if="latestCompetition" class="col-last-th th-pts">{{ t('draft.thLastEvent') }}</th>
                        <th class="th-pts">{{ t('draft.thSumPts') }}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <template v-for="(row, rIdx) in (selectedLeague.standings as any[])" :key="row.user_id">
                        <tr
                          class="dark-standing-row"
                          :class="{ 'me-row': row.user_id === myUserId, expanded: isStandingExpanded(row.user_id) }"
                          @click="toggleStandingRow(row.user_id)"
                        >
                          <td class="td-rank">
                            <span v-if="rIdx === 0" class="rank-pill gold">🥇 1</span>
                            <span v-else-if="rIdx === 1" class="rank-pill silver">🥈 2</span>
                            <span v-else-if="rIdx === 2" class="rank-pill bronze">🥉 3</span>
                            <span v-else class="rank-pill rest">{{ rIdx + 1 }}</span>
                          </td>
                          <td class="td-player">
                            <div class="u-left">
                              <img v-if="row.picture" :src="row.picture" class="p-avatar" alt="Avatar" />
                              <div class="player-name-stack">
                                <strong class="player-name-text">
                                  {{ row.name }}
                                  <span v-if="row.user_id === myUserId" class="me-tag">{{ t('draft.youTag') }}</span>
                                </strong>
                                <div class="mobile-sub-meta">
                                  <span class="mobile-roster-pill">
                                    {{ formatJumpersCount(row.picks_count) }} {{ isStandingExpanded(row.user_id) ? '▴' : '▾' }}
                                  </span>
                                  <span
                                    v-if="getManagerLastEventPoints(row) !== null"
                                    class="mobile-last-pill"
                                    :class="{ 'is-top': latestEventBestScore > 0 && getManagerLastEventPoints(row) === latestEventBestScore }"
                                  >
                                    {{ t('draft.lastEventShort') }}: +{{ formatPts(getManagerLastEventPoints(row) || 0) }}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </td>
                          <td class="td-roster-toggle">
                            <span class="roster-expand-pill dark">
                              {{ formatJumpersCount(row.picks_count) }} {{ isStandingExpanded(row.user_id) ? '▴' : '▾' }}
                            </span>
                          </td>
                          <td v-if="latestCompetition" class="td-last-ev">
                            <span
                              class="last-ev-manager-badge"
                              :class="{
                                'is-top': latestEventBestScore > 0 && getManagerLastEventPoints(row) === latestEventBestScore,
                                'is-zero': (getManagerLastEventPoints(row) || 0) <= 0,
                              }"
                            >
                              +{{ formatPts(getManagerLastEventPoints(row) || 0) }}
                            </span>
                          </td>
                          <td class="td-total-pts">
                            <strong>{{ formatPts(row.total_points || 0) }}</strong> <span class="pts-unit">{{ t('common.pts') }}</span>
                            <div v-if="rIdx > 0" class="pts-gap-sub">
                              {{ t('draft.gapBehind', { pts: formatPts(leaderPoints - row.total_points) }) }}
                            </div>
                          </td>
                        </tr>
                        <tr v-if="isStandingExpanded(row.user_id)" class="dark-breakdown">
                          <td :colspan="latestCompetition ? 5 : 4">
                            <div class="breakdown-panel">
                              <div class="breakdown-top-bar">
                                <span class="breakdown-title">{{ t('draft.squadLabel') }} <strong>{{ row.name }}</strong></span>
                                <button type="button" class="details-modal-link" @click.stop="openPlayerDetailsModal(row)">
                                  {{ t('draft.scoringDetails') }}
                                </button>
                              </div>
                              <table class="roster-points-table">
                                <thead>
                                  <tr>
                                    <th class="rp-col-flag">{{ t('common.country') }}</th>
                                    <th>{{ t('draft.thAthlete') }}</th>
                                    <th v-if="latestCompetition" class="rp-col-last">{{ t('draft.thLastEvent') }}</th>
                                    <th class="rp-spark-th">{{ t('draft.chartColForm') }}</th>
                                    <th class="rp-col-pts">{{ t('common.points') }}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  <tr v-for="pk in row.picks" :key="pk.fis_code">
                                    <td><CountryFlag :code="pk.country_code" size="xs" /></td>
                                    <td class="rp-name">
                                      <div class="rp-ath-cell">
                                        <span class="ath-mini-avatar-wrap small">
                                          <img
                                            v-if="getAthleteAvatarUrl(pk)"
                                            :src="getAthleteAvatarUrl(pk)!"
                                            :alt="pk.full_name"
                                            class="ath-mini-avatar"
                                            loading="lazy"
                                            @error="markAthleteAvatarFailed(pk)"
                                          />
                                          <span v-else class="ath-mini-avatar-fallback">{{ getAthleteInitials(pk.full_name) }}</span>
                                        </span>
                                        <div class="rp-ath-text">
                                          <span class="rp-ath-fullname">{{ pk.full_name }}</span>
                                          <span
                                            v-if="getPickLastEvent(pk)"
                                            class="rp-last-mobile"
                                            :class="`tier-${getPickLastEvent(pk)!.tier}`"
                                          >
                                            {{ t('draft.lastEventShort') }}:
                                            <template v-if="getPickLastEvent(pk)!.started">
                                              {{ getPickLastEvent(pk)!.points > 0 ? `+${formatPts(getPickLastEvent(pk)!.points)}` : '0' }}
                                              <template v-if="getPickLastEvent(pk)!.rank"> (#{{ getPickLastEvent(pk)!.rank }})</template>
                                            </template>
                                            <template v-else>{{ t('draft.lastEventNoStart') }}</template>
                                          </span>
                                        </div>
                                      </div>
                                    </td>
                                    <td v-if="latestCompetition" class="rp-last-td">
                                      <span
                                        v-if="getPickLastEvent(pk)"
                                        class="last-ev-pill"
                                        :class="`tier-${getPickLastEvent(pk)!.tier}`"
                                      >
                                        <template v-if="getPickLastEvent(pk)!.started">
                                          {{ getPickLastEvent(pk)!.points > 0 ? `+${formatPts(getPickLastEvent(pk)!.points)}` : '0' }}
                                          <small v-if="getPickLastEvent(pk)!.rank">#{{ getPickLastEvent(pk)!.rank }}</small>
                                        </template>
                                        <template v-else>{{ t('draft.lastEventNoStart') }}</template>
                                      </span>
                                    </td>
                                    <!-- Sparkline widoczny wyłącznie na desktopie (>= 1100px) -->
                                    <td class="rp-spark-td">
                                      <AthleteEventsChart
                                        mode="sparkline"
                                        :events="pk.events || []"
                                        :counted-competitions="selectedLeague.counted_competitions || []"
                                      />
                                    </td>
                                    <td class="rp-pts">+{{ formatPts(pk.points || 0) }} {{ t('common.pts') }}</td>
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

                <DraftProgressChart
                  :standings="selectedLeague.standings || []"
                  :counted-competitions="selectedLeague.counted_competitions || []"
                  :current-user-id="myUserId"
                />

                <div class="scope-box dark-scope-summary">
                  <div class="scope-head-row">
                    <div>
                      <h5>{{ t('draft.scoringRangeTitle') }}</h5>
                      <p>
                        {{ t('draft.scoringFromPrefix') }} <strong>{{ scoringStartDisplay }}</strong>
                        <template v-if="selectedLeague.scoring_to_date"> • {{ t('draft.scoringToPrefix') }} <strong>{{ selectedLeague.scoring_to_date }}</strong></template>
                      </p>
                    </div>
                    <button type="button" class="btn-dark-link" @click="openCalendarTab">{{ t('draft.fullCalLink') }}</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>
    </div>

    <!-- MODAL POTWIERDZENIA WYBORU (MISCLICK GUARD) -->
    <div v-if="pendingPickAthlete" class="confirm-overlay" @click.self="cancelPickConfirmation">
      <div class="confirm-modal">
        <h3>{{ t('draft.pickConfirmTitle') }}</h3>
        <p class="confirm-player-line">
          {{ t('draft.confirmPickText') }}
          <CountryFlag :code="pendingPickAthlete.country_code" size="sm" :show-code="true" />
          <span class="ath-mini-avatar-wrap small">
            <img
              v-if="getAthleteAvatarUrl(pendingPickAthlete)"
              :src="getAthleteAvatarUrl(pendingPickAthlete)!"
              :alt="pendingPickAthlete.full_name"
              class="ath-mini-avatar"
              @error="markAthleteAvatarFailed(pendingPickAthlete)"
            />
            <span v-else class="ath-mini-avatar-fallback">{{ getAthleteInitials(pendingPickAthlete.full_name) }}</span>
          </span>
          <strong>{{ pendingPickAthlete.full_name }}</strong>
          {{ t('draft.confirmFisCode', { code: pendingPickAthlete.fis_code }) }}
        </p>
        <p class="confirm-sub">{{ t('draft.confirmPickSub') }}</p>
        <div class="confirm-actions">
          <button type="button" class="btn-secondary" :disabled="isBusy" @click="cancelPickConfirmation">
            ✕ {{ t('common.cancel') }}
          </button>
          <button type="button" class="btn-start-draft" :disabled="isBusy" @click="confirmPickAthlete">
            {{ t('draft.confirmPickYes') }}
          </button>
        </div>
      </div>
    </div>

    <!-- MODAL SZCZEGÓŁÓW PUNKTACJI GRACZA (NAJŚWIEŻSZY KONKURS NA GÓRZE) -->
    <div v-if="detailsModalPlayer" class="confirm-overlay" @click.self="closePlayerDetailsModal">
      <div class="score-details-modal">
        <div class="sdm-header">
          <div>
            <h3>{{ t('draft.scoreDetailsTitle', { name: detailsModalPlayer.name }) }}</h3>
            <small class="sdm-sub">
              {{ t('draft.scoreDetailsTotal') }} <strong>{{ formatPts(detailsModalPlayer.total_points || 0) }} {{ t('common.pts') }}</strong> • {{ t('draft.scoreDetailsClickHint') }}
            </small>
          </div>
          <button type="button" class="sdm-close-btn" @click="closePlayerDetailsModal" :aria-label="t('common.close')">&times;</button>
        </div>
        <div class="sdm-body">
          <div v-for="pk in detailsModalPlayer.picks" :key="pk.fis_code" class="sdm-athlete-item">
            <button type="button" class="sdm-athlete-toggle" @click="toggleModalAthlete(pk.fis_code)">
              <span class="sdm-ath-left">
                <span class="ath-mini-avatar-wrap small">
                  <img
                    v-if="getAthleteAvatarUrl(pk)"
                    :src="getAthleteAvatarUrl(pk)!"
                    :alt="pk.full_name"
                    class="ath-mini-avatar"
                    loading="lazy"
                    @error="markAthleteAvatarFailed(pk)"
                  />
                  <span v-else class="ath-mini-avatar-fallback">{{ getAthleteInitials(pk.full_name) }}</span>
                </span>
                <CountryFlag :code="pk.country_code" size="xs" />
                <strong>{{ pk.full_name }}</strong>
              </span>
              <span class="sdm-ath-right">
                <strong class="sdm-ath-pts">+{{ formatPts(pk.points || 0) }} {{ t('common.pts') }}</strong>
                <span class="sdm-arrow">{{ expandedModalAthletes[String(pk.fis_code)] ? '▴' : '▾' }}</span>
              </span>
            </button>
            <div v-if="expandedModalAthletes[String(pk.fis_code)]" class="sdm-athlete-events">
              <AthleteEventsChart
                v-if="(selectedLeague?.counted_competitions?.length || 0) > 0 || (pk.events?.length || 0) > 0"
                mode="full"
                :events="pk.events || []"
                :counted-competitions="selectedLeague?.counted_competitions || []"
              />
              <div v-if="pk.events?.length" class="sdm-events-table-wrap">
                <table class="sdm-events-table">
                  <thead>
                    <tr>
                      <th>{{ t('common.hill') }}</th>
                      <th class="sdm-col-date">{{ t('common.date') }}</th>
                      <th style="text-align: center">{{ t('draft.thPos') }}</th>
                      <th class="sdm-col-pts" style="text-align: right">{{ t('common.pts') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(ev, eIdx) in getSortedPickEventsNewestFirst(pk.events)" :key="`${ev.session_id}_${eIdx}`">
                      <td>{{ ev.event_place }}</td>
                      <td class="sdm-col-date">{{ ev.date }}</td>
                      <td style="text-align: center">
                        <span
                          v-if="ev.rank"
                          class="sdm-rank-pill"
                          :class="`tier-${getResultTier(ev.rank, Number(ev.points || 0))}`"
                        >
                          #{{ ev.rank }}
                        </span>
                        <span v-else>-</span>
                      </td>
                      <td class="sdm-col-pts" style="text-align: right">
                        <span class="sdm-pts-val" :class="`tier-${getResultTier(ev.rank, Number(ev.points || 0))}`">
                          +{{ formatPts(Number(ev.points || 0)) }}
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p v-else class="sdm-no-events">{{ t('draft.noEventPoints') }}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.league-room-page {
  padding: 18px 16px 48px;
  background: var(--color-surface-subtle);
  min-height: calc(100vh - 70px);
}

.league-room-container {
  max-width: 1320px;
  width: 100%;
  min-width: 0;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  box-sizing: border-box;
}

.lobby-grid > *,
.draft-board-grid > *,
.card,
.pool-card,
.draft-side-stack {
  min-width: 0;
}

.room-top-nav {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.btn-back-hub {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--color-surface);
  color: var(--color-text);
  border: 1px solid var(--color-border);
  border-radius: 9px;
  padding: 7px 13px;
  font-size: 0.85rem;
  font-weight: 700;
  text-decoration: none;
  transition: border-color 0.14s, color 0.14s;
}

.btn-back-hub:hover {
  border-color: #0284c7;
  color: #0284c7;
}

.league-switcher-select {
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text);
  border-radius: 9px;
  padding: 7px 12px;
  font-size: 0.84rem;
  font-weight: 700;
}

/* Masthead Ligi */
.league-masthead {
  background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%);
  color: #ffffff;
  border-radius: 16px;
  padding: 20px 24px 0;
  box-shadow: 0 12px 28px rgba(15, 23, 42, 0.14);
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.lm-top-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  flex-wrap: wrap;
  gap: 16px;
}

.lm-stepper {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}

.step-pill {
  font-size: 0.72rem;
  font-weight: 700;
  padding: 3px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.1);
  color: #94a3b8;
}

.step-pill.done {
  background: rgba(34, 197, 94, 0.22);
  color: #86efac;
}

.step-pill.active {
  background: #38bdf8;
  color: var(--color-text);
  font-weight: 800;
}

.step-sep {
  color: var(--color-text-muted);
  font-size: 0.78rem;
}

.lm-title-col h1 {
  margin: 0 0 8px;
  font-size: 1.55rem;
}

.lm-badges-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 6px;
}

.meta-pill {
  background: rgba(255, 255, 255, 0.14);
  color: #e2e8f0;
  font-size: 0.76rem;
  font-weight: 700;
  padding: 3px 9px;
  border-radius: 7px;
}

.lm-sub {
  color: #cbd5e1;
  font-size: 0.82rem;
}

.lm-actions-col {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.btn-glass,
.btn-glass-code,
.btn-glass-danger {
  background: rgba(255, 255, 255, 0.14);
  color: #ffffff;
  border: 1px solid rgba(255, 255, 255, 0.28);
  border-radius: 8px;
  padding: 7px 12px;
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: background 0.14s;
}

.btn-glass:hover,
.btn-glass-code:hover {
  background: rgba(255, 255, 255, 0.22);
}

.btn-glass-code code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  letter-spacing: 0.1em;
}

.btn-glass-danger {
  background: rgba(239, 68, 68, 0.2);
  border-color: rgba(252, 165, 165, 0.4);
  color: #fecaca;
}

.lm-tabs-bar {
  display: flex;
  gap: 6px;
  border-top: 1px solid rgba(255, 255, 255, 0.14);
  padding-top: 10px;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
}

.lm-tab-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  background: transparent;
  border: none;
  border-bottom: 3px solid transparent;
  color: #cbd5e1;
  padding: 9px 16px 12px;
  font-size: 0.88rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.14s, border-color 0.14s, background 0.14s;
}

.lm-tab-btn:hover {
  color: #ffffff;
}

.lm-tab-btn.active {
  color: #ffffff;
  border-bottom-color: #38bdf8;
}

.lm-tab-badge {
  background: rgba(56, 189, 248, 0.24);
  color: #7dd3fc;
  font-size: 0.7rem;
  font-weight: 800;
  padding: 1px 6px;
  border-radius: 999px;
  font-variant-numeric: tabular-nums;
}

.lm-tab-btn.active .lm-tab-badge {
  background: #38bdf8;
  color: var(--color-text);
}

/* Status pills */
.status-pill {
  font-size: 0.74rem;
  font-weight: 800;
  padding: 3px 10px;
  border-radius: 999px;
}
.status-pill.lobby { background: var(--color-warning-soft); color: var(--color-warning-text); }
.status-pill.active_draft { background: #bae6fd; color: #0c4a6e; }
.status-pill.draft_finished { background: #f3e8ff; color: #6b21a8; }
.status-pill.league_active, .status-pill.completed { background: #bbf7d0; color: #14532d; }

/* Alerts & Banners */
.alert-box { padding: 11px 14px; border-radius: 10px; font-size: 0.88rem; font-weight: 600; display: flex; align-items: center; gap: 8px; }
.alert-box.error { background: var(--color-danger-soft); border: 1px solid #fecaca; color: var(--color-danger-text); }
.alert-box.success { background: var(--color-success-soft); border: 1px solid #bbf7d0; color: var(--color-success-text); }

.invite-banner,
.launch-banner {
  background: var(--color-info-soft);
  border: 1.5px solid #93c5fd;
  border-radius: 14px;
  padding: 16px 20px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.launch-banner { background: #faf5ff; border-color: #d8b4fe; }
.invite-banner h3, .launch-banner h3 { margin: 0 0 4px; color: #1e3a8a; }
.launch-banner h3 { color: #6b21a8; }

.invite-banner-actions { display: flex; gap: 8px; }
.btn-accept { background: #16a34a; color: #ffffff; border: none; border-radius: 8px; padding: 9px 14px; font-weight: 700; cursor: pointer; }
.btn-decline { background: var(--color-surface); color: var(--color-danger-text); border: 1px solid #fecaca; border-radius: 8px; padding: 9px 14px; font-weight: 700; cursor: pointer; }

/* Karty wspólne */
.card {
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: 14px;
  box-shadow: 0 3px 10px rgba(15, 23, 42, 0.04);
  overflow: hidden;
  min-width: 0;
}
.card-header { padding: 14px 18px; border-bottom: 1px solid var(--color-border-subtle); background: var(--color-surface-subtle); }
.card-header h3 { margin: 0; font-size: 1rem; color: var(--color-text); }
.subtitle { margin: 4px 0 0; font-size: 0.82rem; color: var(--color-text-muted); }
.card-body { padding: 16px 18px; }
.flex-between { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.form-stack { display: flex; flex-direction: column; gap: 12px; }
.form-row-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
.form-group { display: flex; flex-direction: column; gap: 5px; }
.form-group label { font-size: 0.8rem; font-weight: 700; color: var(--color-text-secondary); }
.form-input, .form-select { width: 100%; border: 1px solid var(--color-border); border-radius: 8px; padding: 8px 10px; font-size: 0.88rem; background: var(--color-surface); box-sizing: border-box; }
.hint-text { font-size: 0.78rem; color: var(--color-text-muted); }
.btn-secondary { background: var(--color-surface-subtle); color: var(--color-text-secondary); border: 1px solid var(--color-border); border-radius: 8px; padding: 8px 13px; font-weight: 700; font-size: 0.82rem; cursor: pointer; }
.btn-start-draft { background: linear-gradient(135deg, #16a34a, #22c55e); color: #ffffff; border: none; border-radius: 9px; padding: 10px 16px; font-weight: 800; font-size: 0.88rem; cursor: pointer; }
.btn-start-draft:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-link-xs { background: none; border: none; color: #0284c7; font-size: 0.78rem; font-weight: 700; cursor: pointer; padding: 0; }
.cutoff-toggle-line { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }

/* Lobby */
.lobby-grid { display: grid; grid-template-columns: 1.15fr 1fr; gap: 16px; align-items: start; }
.rules-summary-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
.rule-tile { background: var(--color-surface-subtle); border: 1px solid var(--color-border-subtle); border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; }
.rule-tile span { font-size: 0.72rem; font-weight: 700; text-transform: uppercase; color: var(--color-text-muted); }
.rule-tile strong { font-size: 0.92rem; color: var(--color-text); }
.snake-hint-box { background: var(--color-success-soft); border: 1px solid #bbf7d0; color: var(--color-success-text); padding: 10px 12px; border-radius: 9px; font-size: 0.82rem; font-weight: 600; }
.cutoff-info-box { background: var(--color-info-soft); border: 1px solid #bfdbfe; color: #1e3a8a; padding: 10px 12px; border-radius: 9px; font-size: 0.8rem; display: flex; flex-direction: column; gap: 3px; }
.lobby-actions-row { display: flex; gap: 10px; flex-wrap: wrap; }

.participants-list { display: flex; flex-direction: column; gap: 8px; }
.participant-row { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border: 1px solid var(--color-border-subtle); border-radius: 10px; background: var(--color-surface-subtle); }
.participant-row.invited { border-style: dashed; background: var(--color-warning-soft); }
.order-num { font-weight: 800; color: #0284c7; min-width: 24px; }
.p-avatar { width: 32px; height: 32px; border-radius: 50%; object-fit: cover; flex-shrink: 0; }
.p-info { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.p-info small { color: var(--color-text-muted); font-size: 0.74rem; }
.order-btns { display: flex; gap: 4px; }
.btn-tiny { border: 1px solid var(--color-border); background: var(--color-surface); border-radius: 6px; padding: 4px 8px; font-weight: 800; cursor: pointer; }
.btn-tiny.danger { color: var(--color-danger-text); border-color: #fecaca; }

.invite-code-box { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; background: var(--color-info-soft); border: 1px dashed #60a5fa; border-radius: 10px; padding: 10px 12px; }
.invite-code-meta { display: flex; flex-direction: column; gap: 2px; }
.invite-code-meta strong { font-size: 0.86rem; color: var(--color-text); }
.invite-code-meta small { font-size: 0.75rem; color: var(--color-text-muted); }
.invite-code-actions { display: flex; align-items: center; gap: 8px; }
.invite-code-pill { background: #0f172a; color: #f8fafc; padding: 5px 11px; border-radius: 7px; font-family: ui-monospace, monospace; font-size: 0.95rem; font-weight: 800; letter-spacing: 0.1em; }
.btn-copy-code { background: var(--color-surface); color: var(--color-info-text); border: 1px solid #93c5fd; border-radius: 7px; padding: 6px 10px; font-size: 0.78rem; font-weight: 700; cursor: pointer; }

.invite-search-box h4 { margin: 0 0 8px; font-size: 0.9rem; color: var(--color-text); }
.search-bar-row { display: flex; gap: 8px; margin-bottom: 10px; }
.invite-results { display: flex; flex-direction: column; gap: 6px; max-height: 240px; overflow-y: auto; }
.invite-user-row { display: flex; justify-content: space-between; align-items: center; padding: 7px 10px; border: 1px solid var(--color-border-subtle); border-radius: 8px; }
.u-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
.btn-invite-sm { background: #0284c7; color: #ffffff; border: none; border-radius: 7px; padding: 6px 10px; font-size: 0.78rem; font-weight: 700; cursor: pointer; }
.btn-invite-sm:disabled { background: var(--color-border); color: var(--color-text-muted); cursor: not-allowed; }

/* FAZA 2: FPL DRAFT ROOM */
.active-draft-section { display: flex; flex-direction: column; gap: 16px; }

.turn-banner {
  background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
  color: #ffffff;
  border-radius: 14px;
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  border: 2px solid #334155;
}
.turn-banner.my-turn {
  background: linear-gradient(135deg, #064e3b 0%, #0f172a 100%);
  border-color: #22c55e;
  box-shadow: 0 8px 24px rgba(34, 197, 94, 0.22);
}
.round-tag { display: inline-block; font-size: 0.75rem; font-weight: 800; color: #38bdf8; text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 4px; }
.turn-banner.my-turn .round-tag { color: #86efac; }
.turn-banner h2 { margin: 0; font-size: 1.18rem; }

.turn-progress-bar { height: 7px; background: rgba(255, 255, 255, 0.14); border-radius: 999px; overflow: hidden; }
.turn-progress-fill { height: 100%; background: linear-gradient(90deg, #38bdf8, #22c55e); border-radius: 999px; transition: width 0.3s ease; }

.snake-queue-strip { display: flex; align-items: center; gap: 6px; overflow-x: auto; padding-bottom: 2px; }
.queue-label { font-size: 0.75rem; font-weight: 700; color: #94a3b8; white-space: nowrap; }
.queue-pill { background: rgba(255, 255, 255, 0.1); color: #e2e8f0; border-radius: 7px; padding: 4px 9px; font-size: 0.74rem; font-weight: 700; white-space: nowrap; }
.queue-pill.current { background: #38bdf8; color: var(--color-text); font-weight: 800; }
.queue-pill.me { border: 1px solid #22c55e; }

.draft-board-grid { display: grid; grid-template-columns: 1.55fr 1fr; gap: 16px; align-items: start; }
.pool-card { overflow: visible; }
.pool-card > .card-header { border-radius: 14px 14px 0 0; }
.pool-header-stack { display: flex; flex-direction: column; gap: 10px; }
.pool-filters-toggle-btn {
  display: none;
  background: var(--color-surface);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 6px 11px;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}
.pool-filters-toggle-btn.active { border-color: #0284c7; background: var(--color-info-soft); color: var(--color-info-text); }
.hide-picked-toggle { display: inline-flex; align-items: center; gap: 5px; font-size: 0.78rem; font-weight: 700; color: var(--color-text-secondary); cursor: pointer; white-space: nowrap; }
.sort-select-sm { width: auto; padding: 6px 8px; font-size: 0.78rem; }
.pool-filters-bar { display: flex; flex-direction: column; gap: 8px; }
.pool-search-row { display: flex; width: 100%; }
.pool-collapsible-filters { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.country-dropdown-wrap { position: relative; }
.country-dd-trigger {
  display: inline-flex; align-items: center; justify-content: space-between; gap: 8px;
  min-width: 190px; max-width: 280px; padding: 8px 11px;
  background: var(--color-surface); color: var(--color-text-secondary); border: 1px solid var(--color-border); border-radius: 9px;
  font-size: 0.82rem; font-weight: 700; cursor: pointer; transition: border-color 0.14s, background 0.14s;
}
.country-dd-trigger:hover { border-color: #94a3b8; background: var(--color-surface-subtle); }
.country-dd-trigger.active { border-color: #0284c7; background: var(--color-info-soft); color: var(--color-text); }
.country-dd-placeholder { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.country-dd-selected-tags { display: inline-flex; align-items: center; gap: 5px; flex-wrap: nowrap; overflow: hidden; }
.country-dd-mini-tag { display: inline-flex; align-items: center; gap: 3px; background: var(--color-info-soft); color: var(--color-info-text); border-radius: 5px; padding: 1px 5px; font-size: 0.74rem; font-weight: 800; }
.country-dd-more { font-size: 0.74rem; color: var(--color-info-text); font-weight: 800; }
.country-dd-caret { font-size: 0.72rem; color: var(--color-text-muted); flex-shrink: 0; }
.country-dd-menu {
  position: absolute; top: calc(100% + 6px); right: 0; z-index: 40;
  width: 270px; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: 12px;
  box-shadow: 0 14px 32px rgba(15, 23, 42, 0.16); padding: 8px; display: flex; flex-direction: column; gap: 6px;
}
.country-dd-header { display: flex; align-items: center; gap: 6px; }
.country-dd-search {
  flex: 1; min-width: 0; padding: 6px 9px; font-size: 0.78rem;
  border: 1px solid var(--color-border); border-radius: 7px; outline: none;
}
.country-dd-search:focus { border-color: #0284c7; }
.country-dd-clear-btn {
  background: var(--color-danger-soft); color: var(--color-danger-text); border: 1px solid #fecaca; border-radius: 7px;
  padding: 5px 8px; font-size: 0.72rem; font-weight: 800; cursor: pointer; white-space: nowrap;
}
.country-dd-summary { font-size: 0.72rem; font-weight: 700; color: var(--color-info-text); padding: 0 4px; }
.country-dd-list { max-height: 240px; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; }
.country-dd-empty { padding: 12px 8px; text-align: center; font-size: 0.78rem; color: var(--color-text-muted); }
.country-dd-item {
  display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 7px;
  font-size: 0.8rem; font-weight: 700; color: var(--color-text-secondary); cursor: pointer; transition: background 0.1s;
}
.country-dd-item:hover { background: var(--color-surface-subtle); }
.country-dd-item.checked { background: var(--color-info-soft); color: var(--color-text); }
.country-dd-code { font-weight: 800; letter-spacing: 0.02em; }
.country-dd-count { margin-left: auto; font-size: 0.72rem; color: var(--color-text-muted); font-weight: 600; }
.wc-pts-pill { background: var(--color-success-soft); color: var(--color-success-text); font-weight: 800; padding: 1px 6px; border-radius: 5px; }

.pool-list { max-height: 64vh; overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; gap: 6px; }
.pool-athlete-row {
  display: flex; justify-content: space-between; align-items: center; gap: 10px;
  padding: 9px 12px; border: 1px solid var(--color-border-subtle); border-radius: 10px; transition: border-color 0.14s;
  flex-shrink: 0; content-visibility: auto; contain-intrinsic-size: 62px;
}
.pool-athlete-row:hover { border-color: #93c5fd; background: var(--color-surface-subtle); }
.pool-athlete-row.is-picked { background: var(--color-surface-subtle); border-color: var(--color-border-subtle); opacity: 0.62; color: var(--color-text-muted); }
.pool-athlete-row.is-picked:hover { border-color: var(--color-border); background: var(--color-surface-subtle); }
.pool-show-more-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
  padding: 10px 4px 2px; border-top: 1px solid var(--color-border-subtle); margin-top: 4px;
}
.btn-show-more { padding: 8px 14px; }
.ath-meta { display: flex; align-items: center; gap: 10px; min-width: 0; }
.ath-text-col { display: flex; flex-direction: column; min-width: 0; }
.esm-price-pill { background: var(--color-info-soft); color: var(--color-info-text); font-weight: 800; padding: 1px 6px; border-radius: 5px; }
.price-delta { font-size: 0.72em; font-weight: 700; margin-left: 4px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.price-delta.delta-up { color: #16a34a; }
.price-delta.delta-down { color: #dc2626; }

.ath-mini-avatar-wrap {
  width: 34px; height: 34px; border-radius: 50%; overflow: hidden; flex-shrink: 0;
  border: 1px solid var(--color-border); background: var(--color-surface-subtle); display: inline-flex; align-items: center; justify-content: center;
}
.ath-mini-avatar-wrap.small { width: 28px; height: 28px; border: 1.5px solid var(--color-border); }
.ath-mini-avatar-wrap.xs { width: 20px; height: 20px; border: 1px solid var(--color-border); }
.ath-mini-avatar-wrap.xs .ath-mini-avatar-fallback { font-size: 0.56rem; }
.ath-mini-avatar { width: 100%; height: 100%; object-fit: cover; }
.ath-mini-avatar-fallback { font-size: 0.72rem; font-weight: 800; color: #1e3a8a; }

.picked-by-tag { background: var(--color-surface-subtle); color: var(--color-text-muted); padding: 5px 10px; border-radius: 7px; font-size: 0.75rem; font-weight: 700; }
.btn-pick { background: #0284c7; color: #ffffff; border: none; border-radius: 8px; padding: 7px 14px; font-weight: 800; font-size: 0.82rem; cursor: pointer; }
.btn-pick:disabled { opacity: 0.4; cursor: not-allowed; }

/* Sticky Your Squad Panel */
.draft-side-stack { display: flex; flex-direction: column; gap: 16px; position: sticky; top: 82px; }
.my-squad-slots { display: flex; flex-direction: column; gap: 6px; }
.squad-slot-row { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 9px; font-size: 0.84rem; }
.squad-slot-row.filled { background: var(--color-success-soft); border: 1px solid #bbf7d0; }
.squad-slot-row.empty { background: var(--color-surface-subtle); border: 1px dashed var(--color-border); color: #94a3b8; }
.slot-index { width: 22px; height: 22px; border-radius: 6px; background: #0f172a; color: #ffffff; font-size: 0.72rem; font-weight: 800; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
.squad-slot-row.empty .slot-index { background: var(--color-border); color: var(--color-text-muted); }
.slot-ath-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
.slot-round-tag { background: var(--color-success-soft); color: var(--color-success-text); font-size: 0.72rem; font-weight: 800; padding: 2px 6px; border-radius: 5px; }

.live-rosters { display: flex; flex-direction: column; gap: 8px; max-height: 360px; overflow-y: auto; }
.roster-box { border: 1px solid var(--color-border-subtle); border-radius: 10px; padding: 10px 12px; background: var(--color-surface-subtle); }
.roster-box.is-on-clock { border-color: #2563eb; background: var(--color-info-soft); }
.roster-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; font-size: 0.84rem; }
.roster-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.pick-chip { display: inline-flex; align-items: center; gap: 4px; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: 999px; padding: 3px 8px; font-size: 0.74rem; font-weight: 700; }
.pick-r { color: #0284c7; }

/* Tablica Drafta Matrix */
.table-responsive { width: 100%; overflow-x: auto; }
.draft-matrix-table { width: 100%; border-collapse: separate; border-spacing: 6px; min-width: 680px; }
.draft-matrix-table th { text-align: left; font-size: 0.8rem; color: var(--color-text-muted); padding: 6px 8px; }
.th-round { width: 76px; }
.matrix-mgr-head { background: var(--color-surface-subtle); border-radius: 8px; padding: 6px 10px; font-weight: 800; color: var(--color-text); }
.matrix-mgr-head.me { background: #0f172a; color: #38bdf8; }
.td-round { background: var(--color-surface-subtle); border-radius: 8px; padding: 8px; text-align: center; font-size: 0.82rem; color: var(--color-text); }
.snake-dir { display: block; color: #0284c7; font-size: 0.9rem; }
.matrix-cell { background: var(--color-surface-subtle); border: 1px dashed var(--color-border); border-radius: 9px; padding: 8px 10px; min-width: 145px; vertical-align: middle; }
.matrix-cell.filled { background: var(--color-info-soft); border: 1px solid #93c5fd; }
.matrix-cell.active { background: var(--color-success-soft); border: 2px solid #16a34a; }
.mpc-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px; }
.mpc-num { font-size: 0.7rem; font-weight: 800; color: #0284c7; }
.mpc-name { font-size: 0.82rem; color: var(--color-text); }
.matrix-now-badge { font-size: 0.78rem; font-weight: 800; color: var(--color-success-text); }
.matrix-pending-slot { font-size: 0.75rem; color: #94a3b8; }

.finished-rosters-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }

/* FAZA 4: FPL KPI STRIP & TABELA LIGI */
.standings-tab-stack {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.fpl-kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.fpl-kpi-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: 13px;
  padding: 13px 15px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  text-align: left;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04);
  min-width: 0;
}

.fpl-kpi-card.is-accent {
  background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%);
  border-color: #1e3a8a;
  color: #ffffff;
}

.fpl-kpi-card.is-accent .kpi-label {
  color: #7dd3fc;
}

.fpl-kpi-card.is-accent .kpi-value {
  color: #ffffff;
}

.fpl-kpi-card.is-accent .kpi-value span {
  font-size: 0.86rem;
  color: #94a3b8;
  font-weight: 700;
}

.fpl-kpi-card.is-accent .kpi-sub {
  color: #cbd5e1;
}

.fpl-kpi-card.is-clickable {
  cursor: pointer;
  transition: border-color 0.14s, transform 0.14s, box-shadow 0.14s;
}

.fpl-kpi-card.is-clickable:hover {
  border-color: #38bdf8;
  transform: translateY(-1px);
  box-shadow: 0 6px 16px rgba(2, 132, 199, 0.1);
}

.kpi-label {
  font-size: 0.7rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--color-text-muted);
}

.kpi-value {
  font-size: 1.15rem;
  font-weight: 800;
  color: var(--color-text);
  font-variant-numeric: tabular-nums;
}

.kpi-place-line {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.kpi-truncate {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kpi-sub {
  font-size: 0.75rem;
  color: var(--color-text-muted);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.kpi-green {
  color: var(--color-success-text);
  font-weight: 800;
}

.kpi-link {
  color: #0284c7;
  font-weight: 700;
}

.standings-showcase-card {
  background: linear-gradient(180deg, #0f172a 0%, #172554 100%);
  color: #f8fafc;
  border-color: #1e3a8a;
}

.standings-showcase-header {
  padding: 20px 22px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.22);
}

.showcase-eyebrow {
  font-size: 0.74rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: #38bdf8;
  margin-bottom: 4px;
}

.standings-showcase-header h3 {
  margin: 0 0 4px;
  font-size: 1.2rem;
  color: #ffffff;
}

.showcase-sub {
  margin: 0;
  font-size: 0.82rem;
  color: #cbd5e1;
}

.league-top-actions {
  display: flex;
  gap: 8px;
}

.btn-dark-ghost {
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.24);
  color: #f8fafc;
  border-radius: 8px;
  padding: 6px 11px;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
}

.standings-showcase-body {
  padding: 18px 22px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.standings-table-wrap {
  overflow-x: auto;
}

.standings-table.dark-table {
  width: 100%;
  border-collapse: collapse;
}

.standings-table.dark-table th {
  text-align: left;
  font-size: 0.74rem;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #94a3b8;
  padding: 8px 10px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.22);
}

.th-pts {
  text-align: right !important;
}

.dark-standing-row {
  cursor: pointer;
  transition: background 0.14s;
}

.dark-standing-row:hover {
  background: rgba(255, 255, 255, 0.05);
}

.dark-standing-row.me-row {
  background: rgba(56, 189, 248, 0.12);
}

.dark-standing-row td {
  padding: 12px 10px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.14);
}

.rank-pill {
  display: inline-block;
  font-size: 0.78rem;
  font-weight: 800;
  padding: 3px 9px;
  border-radius: 999px;
  white-space: nowrap;
}

.rank-pill.gold { background: var(--color-success-soft); color: var(--color-success-text); }
.rank-pill.silver { background: var(--color-border); color: var(--color-text-secondary); }
.rank-pill.bronze { background: var(--color-info-soft); color: #0c4a6e; }
.rank-pill.rest { background: rgba(255, 255, 255, 0.12); color: #e2e8f0; }

.player-name-stack {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.player-name-text {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}

.me-tag {
  background: #38bdf8;
  color: var(--color-text);
  font-size: 0.68rem;
  font-weight: 900;
  padding: 1px 6px;
  border-radius: 5px;
}

.mobile-sub-meta {
  display: none;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 3px;
}

.mobile-roster-pill {
  font-size: 0.72rem;
  color: #94a3b8;
  font-weight: 600;
}

.mobile-last-pill {
  font-size: 0.7rem;
  font-weight: 800;
  color: #34d399;
  background: rgba(52, 211, 153, 0.14);
  padding: 1px 6px;
  border-radius: 5px;
  font-variant-numeric: tabular-nums;
}

.mobile-last-pill.is-top {
  color: #86efac;
  background: rgba(22, 163, 74, 0.28);
}

.roster-expand-pill.dark {
  background: rgba(255, 255, 255, 0.1);
  color: #e2e8f0;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 0.76rem;
  font-weight: 700;
  white-space: nowrap;
}

.td-last-ev {
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.last-ev-manager-badge {
  display: inline-block;
  font-size: 0.82rem;
  font-weight: 800;
  color: #34d399;
  background: rgba(52, 211, 153, 0.14);
  padding: 3px 8px;
  border-radius: 7px;
}

.last-ev-manager-badge.is-top {
  background: rgba(22, 163, 74, 0.34);
  color: #86efac;
  border: 1px solid rgba(134, 239, 172, 0.35);
}

.last-ev-manager-badge.is-zero {
  background: rgba(148, 163, 184, 0.12);
  color: #94a3b8;
  font-weight: 600;
}

.td-total-pts {
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.td-total-pts strong {
  font-size: 1.08rem;
  color: #38bdf8;
}

.pts-unit {
  font-size: 0.76rem;
  color: #94a3b8;
}

.pts-gap-sub {
  font-size: 0.7rem;
  color: #94a3b8;
  margin-top: 2px;
}

/* Rozwinięty skład w tabeli */
.breakdown-panel {
  background: var(--color-surface);
  color: var(--color-text);
  border-radius: 10px;
  padding: 12px 14px;
  margin: 6px 0;
}

.breakdown-top-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
  flex-wrap: wrap;
  gap: 8px;
}

.details-modal-link {
  background: var(--color-info-soft);
  color: var(--color-info-text);
  border: none;
  border-radius: 7px;
  padding: 5px 10px;
  font-size: 0.78rem;
  font-weight: 800;
  cursor: pointer;
}

.details-modal-link:hover {
  background: #bae6fd;
}

.roster-points-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.84rem;
}

.roster-points-table th {
  text-align: left;
  color: var(--color-text-muted);
  font-size: 0.72rem;
  border-bottom: 1px solid var(--color-border-subtle);
  padding: 5px 6px;
}

.roster-points-table td {
  padding: 7px 6px;
  border-bottom: 1px solid var(--color-border-subtle);
  vertical-align: middle;
}

.rp-col-flag { width: 42px; }
.rp-col-last { text-align: right !important; width: 108px; }
.rp-col-pts { text-align: right !important; width: 96px; }
.rp-spark-th { text-align: right !important; width: 146px; }
.rp-spark-td { text-align: right; vertical-align: middle; }
.rp-last-td { text-align: right; white-space: nowrap; }

.rp-ath-cell {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.rp-ath-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.rp-ath-fullname {
  font-weight: 700;
  color: var(--color-text);
}

.rp-last-mobile {
  display: none;
  font-size: 0.7rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.rp-last-mobile.tier-podium { color: var(--color-success-text); }
.rp-last-mobile.tier-top10 { color: #059669; }
.rp-last-mobile.tier-top30 { color: #0284c7; }
.rp-last-mobile.tier-zero { color: var(--color-text-muted); }

.last-ev-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 6px;
  font-size: 0.75rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.last-ev-pill small {
  font-size: 0.66rem;
  opacity: 0.85;
  font-weight: 700;
}

.last-ev-pill.tier-podium {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid #86efac;
}

.last-ev-pill.tier-top10 {
  background: var(--color-success-soft);
  color: #059669;
  border: 1px solid #a7f3d0;
}

.last-ev-pill.tier-top30 {
  background: var(--color-info-soft);
  color: var(--color-info-text);
  border: 1px solid #bae6fd;
}

.last-ev-pill.tier-zero {
  background: var(--color-surface-subtle);
  color: var(--color-text-muted);
  font-weight: 600;
}

.rp-pts {
  text-align: right;
  color: var(--color-success-text);
  font-weight: 800;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.scope-box {
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(148, 163, 184, 0.2);
  border-radius: 10px;
  padding: 12px 14px;
  font-size: 0.8rem;
}

.scope-box h5 { margin: 0 0 6px; font-size: 0.84rem; color: #e2e8f0; }
.scope-box p { margin: 0; color: #cbd5e1; line-height: 1.45; }
.scope-head-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.btn-dark-link { background: none; border: none; color: #38bdf8; font-size: 0.78rem; font-weight: 700; cursor: pointer; padding: 0; }

/* Porównanie Składów */
.squads-comparison-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(310px, 1fr));
  gap: 14px;
}

.squad-manager-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border-subtle);
  border-radius: 14px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  box-shadow: 0 3px 10px rgba(15, 23, 42, 0.04);
}

.squad-manager-card.me-squad {
  border: 2px solid #0284c7;
}

.smc-header {
  background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%);
  color: #ffffff;
  padding: 12px 14px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}

.smc-name-col {
  min-width: 0;
}

.smc-rank {
  background: rgba(255, 255, 255, 0.16);
  padding: 3px 8px;
  border-radius: 6px;
  font-weight: 800;
  font-size: 0.8rem;
  flex-shrink: 0;
}

.smc-header small { display: block; font-size: 0.72rem; }
.gap-leader { color: #86efac; font-weight: 700; }
.gap-behind { color: #cbd5e1; }
.smc-total-pts { text-align: right; flex-shrink: 0; font-variant-numeric: tabular-nums; }
.smc-total-pts strong { font-size: 1.15rem; color: #38bdf8; }
.smc-total-pts span { font-size: 0.72rem; color: #cbd5e1; }
.smc-last-sub { font-size: 0.7rem; color: #86efac; font-weight: 700; margin-top: 1px; }

.smc-roster-list {
  padding: 10px 14px;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.smc-athlete-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 0.84rem;
  padding: 5px 0;
  border-bottom: 1px solid var(--color-border-subtle);
}

.smc-athlete-row:last-child {
  border-bottom: none;
}

.smc-ath-left {
  min-width: 0;
  overflow: hidden;
}

.smc-ath-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
  color: var(--color-text);
}

.smc-ath-metrics {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.smc-ath-pts {
  color: var(--color-success-text);
  font-weight: 800;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.smc-footer {
  padding: 10px 14px;
  background: var(--color-surface-subtle);
  border-top: 1px solid var(--color-border-subtle);
  display: flex;
  justify-content: flex-end;
}

/* Kalendarz */
.cal-filter-pills { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.cal-filter-btn { background: var(--color-surface-subtle); color: var(--color-text-muted); border: 1px solid var(--color-border); border-radius: 999px; padding: 6px 12px; font-size: 0.78rem; font-weight: 700; cursor: pointer; }
.cal-filter-btn.active { background: #0f172a; color: #ffffff; border-color: var(--color-text); }
.cal-events-list { display: flex; flex-direction: column; gap: 8px; }
.cal-event-item { border: 1px solid var(--color-border-subtle); border-radius: 10px; padding: 10px 12px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; }
.cal-event-item.cal-in-scope { border-left: 4px solid #16a34a; }
.cal-event-item.cal-excluded { border-left: 4px solid #94a3b8; opacity: 0.78; }
.cal-ev-top { display: flex; align-items: center; gap: 8px; margin-bottom: 3px; flex-wrap: wrap; }
.cal-ev-dates { font-size: 0.78rem; color: var(--color-text-muted); }
.cal-pill { font-size: 0.72rem; font-weight: 800; padding: 2px 8px; border-radius: 999px; }
.cal-pill.active-done { background: var(--color-success-soft); color: var(--color-success-text); }
.cal-pill.active-future { background: var(--color-info-soft); color: var(--color-info-text); }
.cal-pill.excluded { background: var(--color-surface-subtle); color: var(--color-text-muted); }
.cal-ev-sessions { display: flex; flex-wrap: wrap; gap: 6px; }
.cal-session-link { background: var(--color-info-soft); color: var(--color-info-text); text-decoration: none; padding: 4px 9px; border-radius: 6px; font-size: 0.76rem; font-weight: 700; }

/* Modale */
.confirm-overlay { position: fixed; inset: 0; background: rgba(15, 23, 42, 0.56); backdrop-filter: blur(3px); display: flex; align-items: center; justify-content: center; padding: 16px; z-index: 1300; }
.confirm-modal, .score-details-modal { background: var(--color-surface); border-radius: 14px; padding: 20px 22px; width: 100%; max-width: 520px; box-shadow: 0 24px 48px rgba(15, 23, 42, 0.28); }
.confirm-player-line { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-size: 0.94rem; }
.confirm-sub { color: var(--color-text-muted); font-size: 0.84rem; }
.confirm-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 16px; }

.score-details-modal {
  max-width: 600px;
  padding: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  max-height: 90vh;
  max-height: 90dvh;
}

.sdm-header {
  background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%);
  color: #ffffff;
  padding: 14px 18px;
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  flex-shrink: 0;
}

.sdm-header h3 { margin: 0 0 3px; font-size: 1.05rem; }
.sdm-sub { color: #cbd5e1; font-size: 0.8rem; }
.sdm-close-btn { background: rgba(255, 255, 255, 0.16); color: #ffffff; border: none; width: 28px; height: 28px; border-radius: 7px; font-size: 1.15rem; cursor: pointer; flex-shrink: 0; }

.sdm-body {
  padding: 14px 18px;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sdm-athlete-item {
  border: 1px solid var(--color-border-subtle);
  border-radius: 10px;
  overflow: hidden;
  flex-shrink: 0;
  min-width: 0;
}

.sdm-athlete-toggle { width: 100%; background: var(--color-surface-subtle); border: none; padding: 10px 12px; display: flex; justify-content: space-between; align-items: center; cursor: pointer; gap: 8px; }
.sdm-ath-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
.sdm-ath-right { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.sdm-ath-pts { color: var(--color-success-text); white-space: nowrap; font-variant-numeric: tabular-nums; }
.sdm-events-table-wrap { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; }
.sdm-events-table { width: 100%; border-collapse: collapse; font-size: 0.82rem; }
.sdm-events-table th { text-align: left; color: var(--color-text-muted); font-size: 0.72rem; padding: 6px 10px; border-bottom: 1px solid var(--color-border-subtle); }
.sdm-events-table td { padding: 7px 10px; border-bottom: 1px solid var(--color-border-subtle); }
.sdm-col-date, .sdm-col-pts { white-space: nowrap; font-variant-numeric: tabular-nums; }

.sdm-rank-pill {
  display: inline-block;
  font-size: 0.72rem;
  font-weight: 800;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
}
.sdm-rank-pill.tier-podium { background: var(--color-success-soft); color: var(--color-success-text); }
.sdm-rank-pill.tier-top10 { background: var(--color-success-soft); color: #059669; }
.sdm-rank-pill.tier-top30 { background: var(--color-info-soft); color: var(--color-info-text); }

.sdm-pts-val { font-weight: 800; }
.sdm-pts-val.tier-podium { color: var(--color-success-text); }
.sdm-pts-val.tier-top10 { color: #059669; }
.sdm-pts-val.tier-top30 { color: #0284c7; }
.sdm-pts-val.tier-zero { color: #94a3b8; font-weight: 600; }

.sdm-no-events { padding: 10px 12px; margin: 0; color: var(--color-text-muted); font-size: 0.82rem; }
.empty-side { padding: 20px; text-align: center; color: var(--color-text-muted); }

/* Sparkline ukryty na wszystkich urządzeniach poniżej 1100px (tablet Lenovo 11" + telefon S24) */
@media (max-width: 1099px) {
  .rp-spark-th,
  .rp-spark-td {
    display: none;
  }

  .fpl-kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

/* Tablet (Lenovo 11": ~641px - 1099px) */
@media (min-width: 641px) and (max-width: 1099px) {
  .lobby-grid { grid-template-columns: 1fr; gap: 14px; }
  .form-row-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .lm-tabs-bar { gap: 4px; padding-top: 10px; }
  .lm-tab-btn { padding: 9px 12px 11px; font-size: 0.85rem; }
  .standings-table.dark-table th { padding: 8px 7px; font-size: 0.72rem; }
  .dark-standing-row td { padding: 10px 7px; font-size: 0.86rem; }
  .squads-comparison-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (max-width: 960px) {
  .lobby-grid, .draft-board-grid { grid-template-columns: 1fr; }
  .draft-side-stack { position: static; }
  .pool-list { max-height: none; overflow-y: visible; overscroll-behavior: auto; }
}

/* Mobile (Samsung S24: <= 640px) */
@media (max-width: 640px) {
  .league-room-page { padding: 10px 8px 36px; overflow-x: clip; }
  .room-top-nav { flex-direction: column; align-items: stretch; gap: 8px; }
  .league-switcher-select { width: 100%; max-width: 100%; }
  .form-row-2, .rules-summary-grid { grid-template-columns: 1fr; }
  .finished-rosters-grid, .squads-comparison-grid { grid-template-columns: 1fr; }
  .card-header, .card-body { padding: 12px; }
  .participant-row, .cal-event-item { flex-wrap: wrap; gap: 8px; }
  .invite-code-box { flex-direction: column; align-items: stretch; }
  .turn-banner { padding: 12px 14px; gap: 7px; border-radius: 12px; }
  .turn-banner h2 { font-size: 1rem; line-height: 1.3; }
  .round-tag { font-size: 0.68rem; margin-bottom: 2px; }
  .snake-queue-strip { flex-wrap: nowrap; overflow-x: auto; -webkit-overflow-scrolling: touch; scrollbar-width: thin; }

  .pool-title-row { flex-wrap: nowrap; align-items: center; gap: 8px; }
  .pool-title-row h3 { font-size: 0.96rem; }
  .pool-filters-toggle-btn { display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; }
  .pool-collapsible-filters { display: none; flex-direction: column; align-items: stretch; gap: 8px; padding-top: 2px; }
  .pool-collapsible-filters.is-open { display: flex; }
  .pool-collapsible-filters .sort-select-sm { width: 100%; }
  .pool-athlete-row { padding: 8px 10px; gap: 8px; }
  .ath-meta { gap: 7px; overflow: hidden; }
  .ath-text-col strong { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 0.9rem; }
  .ath-action-col { flex-shrink: 0; }
  .picked-by-tag { max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-block; padding: 4px 8px; font-size: 0.72rem; }
  .btn-pick { padding: 6px 11px; font-size: 0.78rem; }
  .pool-show-more-bar { flex-direction: column; align-items: stretch; }
  .btn-show-more { width: 100%; }
  .country-dd-trigger { width: 100%; max-width: none; }
  .country-dd-menu { left: 0; right: auto; width: 100%; }

  .league-masthead { padding: 14px 12px 12px; gap: 12px; }
  .lm-title-col h1 { font-size: 1.25rem; word-break: break-word; }
  .lm-actions-col { width: 100%; }
  .lm-tabs-bar {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    overflow-x: visible;
    padding-top: 10px;
  }
  .lm-tab-btn {
    min-height: 42px;
    padding: 8px 8px;
    font-size: 0.79rem;
    border: 1px solid rgba(255, 255, 255, 0.2);
    border-radius: 9px;
    text-align: center;
    white-space: normal;
    line-height: 1.2;
  }
  .lm-tab-btn.active {
    background: rgba(56, 189, 248, 0.2);
    border-color: #38bdf8;
    border-bottom-color: #38bdf8;
  }

  .fpl-kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .fpl-kpi-card {
    padding: 10px 11px;
  }
  .kpi-value {
    font-size: 1rem;
  }

  .standings-showcase-header { padding: 14px 12px; }
  .standings-showcase-body { padding: 12px 8px; }
  .standings-table.dark-table th { padding: 6px 4px; font-size: 0.68rem; }
  .dark-standing-row td { padding: 10px 4px; font-size: 0.84rem; }
  .col-roster-th, .td-roster-toggle, .col-last-th, .td-last-ev { display: none; }
  .mobile-sub-meta { display: flex; }

  .breakdown-panel { padding: 10px; }
  .rp-col-last, .rp-last-td { display: none; }
  .rp-last-mobile { display: inline-block; }
  .roster-points-table td { padding: 7px 4px; }
  .rp-col-flag { width: 32px; }
  .rp-col-pts { width: 78px; }
  .rp-pts { font-size: 0.8rem; }

  .confirm-overlay { padding: 10px; }
  .sdm-body { padding: 10px 12px; }
}
</style>
