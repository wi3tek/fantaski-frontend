<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, watch, nextTick } from 'vue'
import { useAuth } from '@/stores/auth'
import { useI18n } from '@/i18n'
import { buildFisSeasonOptions, getCurrentFisSeason, getFisSeasonRangeLabel } from '@/utils/season'

const auth = useAuth()
const { t, bcp47Locale, formatCategory, formatJumpersCount, formatHillType } = useI18n()
import SkiLoader from '@/components/SkiLoader.vue'
import CountryFlag from '@/components/CountryFlag.vue'
import AppSelect, { type AppSelectOption } from '@/components/AppSelect.vue'
import { api, formatApiErrorDetail } from '@/api/client'

interface Hill {
  hill_id: string
  place?: string | null
  country_code?: string | null
  size?: number | null
  unit?: string | null
  type?: string | null
}

interface WeatherState {
  temperature: number
  wind_speed: number
  wind_direction: number
  wind_gusts: number
  surface_pressure: number
  relative_humidity: number
  precipitation: number
  headwind_component: number
  source?: string
  is_forecast?: boolean
  wind_volatility_index?: number
  wind_trend_slope?: number
  direction_shift?: number
  temperature_drift?: number
  lottery_risk_level?: string
}

interface AvailableAthlete {
  fis_code: number | string
  full_name: string
  country_code: string
  price: number | null
  has_price: boolean
  has_wc: boolean
  scored_current_season?: boolean
}

interface OfficialStartListAthlete {
  fis_code: number | string
  full_name: string
  country_code: string
  price: number | null
  has_price: boolean
}

interface OfficialStartListResponse {
  found: boolean
  source_label: string
  count: number
  athletes: OfficialStartListAthlete[]
}

interface SeasonStartlistCompetition {
  session_id: string
  date: string
  time?: string
  title: string
  hill_size?: number | null
  hill_type?: string
  athletes_count: number
}

interface SeasonStartlistWeekend {
  weekend_key: string
  event_id?: string
  place: string
  country?: string
  min_date: string
  max_date: string
  weekend_session_id: string
  weekend_count: number
  competitions: SeasonStartlistCompetition[]
}

interface AthleteProfile {
  code: string
  icon: string
  label: string
  tag_class: string
  description: string
}

interface PredictedAthlete {
  fis_code: number | string
  name: string
  country: string
  price: number | null
  predicted_rank: number
  predicted_distance: number
  predicted_points: number
  podium_probability: number
  win_probability: number
  top10_probability: number
  top30_probability: number
  form_score: number
  recent_form_score?: number
  consistency_score: number
  conversion_delta: number
  hill_affinity_score: number
  venue_affinity_score: number
  current_season_active: number
  career_starts: number
  has_wc_experience: boolean
  is_tier_debutant?: boolean
  tier_starts_count?: number
  tier_experience_ratio?: number
  fc_gem?: boolean
  fc_gem_stats?: {
    fc_starts: number
    fc_top10_count: number
    fc_wins: number
    fc_best_rank: number | null
  }
  profiles: AthleteProfile[]
  sequence_index?: number
  effective_headwind?: number
  wind_profile?: string
  headwind_efficiency?: number
  tailwind_penalty?: number
  discipline_card?: {
    card?: 'yellow' | 'red' | null
    dsq_count?: number
    nps_count?: number
  } | null
}

interface WeatherCorridor {
  wind_volatility_index: number
  lottery_risk_level: string
  wind_trend_slope: number
  temperature_drift: number
  direction_shift: number
}

interface WeekendSessionInfo {
  id: string
  date: string
  time?: string
  type: string
  title: string
  jumpers_count: number
}

// --- Tryb prognozy: PŚ (WC) vs Puchar Kontynentalny (COC / PK) ---
const predictionMode = ref<'WC' | 'COC'>('WC')
const isPkMode = computed(() => predictionMode.value === 'COC')
let isSwitchingMode = false

// --- Stan Skoczni i Daty ---
const hills = ref<Hill[]>([])
const selectedHillId = ref<string>('ZAKOPANE_HS140')
const selectedCompetitionType = ref<string>('WC')
const isCustomHill = ref(false)
const customPlace = ref('Zakopane')
const customHillSize = ref(140)
const customHillType = ref('LARGE')

// Domyślnie data jutrzejsza
const tomorrow = new Date()
tomorrow.setDate(tomorrow.getDate() + 1)
const selectedDate = ref(tomorrow.toISOString().split('T')[0])
const selectedTime = ref('16:00')

// --- Stan Najbliższych Zawodów (Auto-detekcja z Kalendarza FIS) ---
const upcomingCompetition = ref<any>(null)
const isFetchingUpcoming = ref(false)
const isInitializing = ref(true)

const inferHillType = (size?: number | null, fallback?: string | null): string => {
  const n = Number(size)
  if (Number.isFinite(n) && n > 0) {
    if (n >= 185) return 'FLYING'
    if (n >= 110) return 'LARGE'
    if (n >= 85) return 'NORMAL'
    return 'SMALL'
  }
  return (fallback || 'LARGE').toUpperCase()
}

const applyHillFromCompetitionData = (data: any) => {
  const targetId = String(data?.hill_id || '').trim()
  const targetPlace = String(data?.place || '').trim()
  const targetSize = data?.hill_size ? Number(data.hill_size) : null
  const placeLow = targetPlace.toLowerCase()

  let matched = targetId ? hills.value.find(h => h.hill_id === targetId) : undefined
  if (!matched && placeLow) {
    const candidates = hills.value.filter(h => String(h.place || '').trim().toLowerCase() === placeLow)
    matched =
      (targetSize ? candidates.find(h => Number(h.size) === targetSize) : undefined) ||
      candidates[0]
  }

  if (matched) {
    selectedHillId.value = matched.hill_id
    isCustomHill.value = false
  } else if (targetPlace) {
    isCustomHill.value = true
    customPlace.value = targetPlace
    customHillSize.value = targetSize || 130
    customHillType.value = inferHillType(targetSize, data?.hill_type)
  } else if (hills.value.length > 0 && !hills.value.some(h => h.hill_id === selectedHillId.value)) {
    selectedHillId.value = hills.value[0]!.hill_id
    isCustomHill.value = false
  }
}

const fetchUpcomingCompetition = async () => {
  const mode = predictionMode.value
  try {
    isFetchingUpcoming.value = true
    const data = await api.get(`/prediction/next-competition?category=${encodeURIComponent(mode)}`)
    if (predictionMode.value !== mode) return
    if (data && data.found) {
      upcomingCompetition.value = data
      // Automatycznie ustaw najbliższy konkurs w formularzu (bez pustego selecta)
      applyHillFromCompetitionData(data)
      if (data.date) {
        selectedDate.value = data.date
      }
      if (data.time) {
        selectedTime.value = data.time
      }
      selectedCompetitionType.value = isPkMode.value ? 'COC' : (data.competition_type || 'WC')
    } else {
      upcomingCompetition.value = null
    }
  } catch (e) {
    console.error('Błąd pobierania najbliższych zawodów z kalendarza FIS:', e)
  } finally {
    isFetchingUpcoming.value = false
  }
}

const applyUpcomingCompetition = async () => {
  if (!upcomingCompetition.value) return
  const data = upcomingCompetition.value
  applyHillFromCompetitionData(data)
  if (data.date) selectedDate.value = data.date
  if (data.time) selectedTime.value = data.time
  selectedCompetitionType.value = isPkMode.value ? 'COC' : (data.competition_type || 'WC')
  selectedStartListSource.value = 'auto'
  historicalSourceLabel.value = ''
  await fetchOfficialStartList()
}

// --- Stan Pogody ---
const weather = ref<WeatherState>({
  temperature: -2.0,
  wind_speed: 1.5,
  wind_direction: 180,
  wind_gusts: 2.5,
  surface_pressure: 960.0,
  relative_humidity: 75,
  precipitation: 0.0,
  headwind_component: 0.6,
  source: t('pred.defaultSource'),
  is_forecast: true
})

const isFetchingWeather = ref(false)
const weatherMessage = ref<string | null>(null)
const weatherCorridor = ref<WeatherCorridor | null>(null)
const isCompactViewport = () =>
  typeof window !== 'undefined' &&
  (window.innerWidth <= 768 || (window.innerWidth <= 960 && window.innerHeight <= 520))
const isWeatherCollapsed = ref(isCompactViewport())
const showModelTechDetails = ref(false)

// --- Wybór zawodów z kalendarza FIS ---
const showCalendarModal = ref(false)
const calendarSeasonOptions = buildFisSeasonOptions(3)
const calendarSeason = ref(getCurrentFisSeason())
const calendarCategory = ref('WC')
const calendarEvents = ref<any[]>([])
const isLoadingCalendar = ref(false)
const calendarError = ref<string | null>(null)

const fetchCalendarForModal = async () => {
  isLoadingCalendar.value = true
  calendarError.value = null
  try {
    const data = await api.get<any>(
      `/stats/calendar?season=${encodeURIComponent(calendarSeason.value)}&category=${encodeURIComponent(calendarCategory.value)}`
    )
    calendarEvents.value = data.events || []
  } catch (e: any) {
    calendarError.value = formatApiErrorDetail(e?.detail ?? e?.message ?? e, t('pred.errFetchCal'))
  } finally {
    isLoadingCalendar.value = false
  }
}

const openCalendarModal = () => {
  showCalendarModal.value = true
  if (calendarEvents.value.length === 0) {
    fetchCalendarForModal()
  }
}

const applyCalendarEvent = async (ev: any) => {
  const place = String(ev?.place || '').trim()
  const sessions = Array.isArray(ev?.sessions) ? ev.sessions.filter((s: any) => !s?.is_cancelled) : []
  const targetSess =
    sessions.find((s: any) => s.session_type === 'COMPETITION') ||
    sessions.find((s: any) => s.session_type === 'QUA') ||
    sessions[0] ||
    null

  const targetHillSize = targetSess?.hillSize ? Number(targetSess.hillSize) : null
  const placeLow = place.toLowerCase()
  const candidates = hills.value.filter((h) => String(h.place || '').trim().toLowerCase() === placeLow)
  const matchedHill =
    (targetHillSize ? candidates.find((h) => Number(h.size) === targetHillSize) : null) ||
    candidates[0] ||
    null

  if (matchedHill) {
    selectedHillId.value = matchedHill.hill_id
    isCustomHill.value = false
  } else if (place) {
    isCustomHill.value = true
    customPlace.value = place
    customHillSize.value = targetHillSize || 140
    customHillType.value = (targetSess?.hillType || (targetHillSize && targetHillSize >= 185 ? 'FLYING' : 'LARGE')) as string
  }

  if (ev?.category_code) {
    selectedCompetitionType.value = isPkMode.value ? 'COC' : ev.category_code
  }
  if (targetSess?.date) {
    selectedDate.value = String(targetSess.date).slice(0, 10)
  } else if (ev?.end_date) {
    selectedDate.value = String(ev.end_date).slice(0, 10)
  }
  if (targetSess?.time) {
    selectedTime.value = String(targetSess.time).slice(0, 5)
  }

  showCalendarModal.value = false
  selectedStartListSource.value = 'auto'
  historicalSourceLabel.value = ''
  await Promise.all([fetchWeatherForecast(), fetchOfficialStartList()])
}

// --- Stan Listy Startowej (Zarządzanie skoczkami z wyceną) ---
const availableAthletes = ref<AvailableAthlete[]>([])
const selectedFisCodes = ref<string[]>([])
const showStartListManager = ref(false)
const athleteSearchQuery = ref('')
const showAutocomplete = ref(false)
const showLegendModal = ref(false)
const expandedPredRow = ref<string | null>(null)
const isTableFullScreen = ref(false)

// --- Stan Listy Zakwalifikowanych z QUA oraz historycznych list sezonu ---
const officialStartList = ref<OfficialStartListResponse>({
  found: false,
  source_label: '',
  count: 0,
  athletes: [],
})
const seasonStartlists = ref<SeasonStartlistWeekend[]>([])
const selectedStartListSource = ref<string>('auto')
const historicalSourceLabel = ref<string>('')
const isLoadingSeasonStartlists = ref(false)
const isFetchingStartList = ref(false)
const useOfficialStartList = ref(false)
let startListRequestSeq = 0
let startListDebounceTimer: ReturnType<typeof setTimeout> | null = null

const toggleExpandedPredRow = (code: string | number) => {
  const key = String(code)
  expandedPredRow.value = expandedPredRow.value === key ? null : key
}

// --- Stan Predykcji i Modelu ---
const isPredicting = ref(false)
const predictions = ref<PredictedAthlete[]>([])
const detectedWeekendSessions = ref<WeekendSessionInfo[]>([])
const modelMeta = ref<any>(null)
const errorMsg = ref<string | null>(null)

// Filtry tabeli
const tableSearch = ref('')
const filterMode = ref<'all' | 'top30' | 'pol' | 'podium' | 'clutch'>('all')

// Sortowanie tabeli i kart mobilnych
const sortKey = ref<string>('predicted_rank')
const sortOrder = ref<'asc' | 'desc'>('asc')
const mobileViewMode = ref<'cards' | 'table'>('cards')

const canSeePrices = computed(() => isPkMode.value || auth.hasEsm.value)

const mobileSortOptions = computed(() => [
  { key: 'predicted_rank', label: t('pred.sortRank') },
  { key: 'predicted_distance', label: t('pred.sortDist') },
  { key: 'predicted_points', label: t('pred.sortPts') },
  { key: 'top30_probability', label: t('pred.sortTop30') },
  { key: 'podium_probability', label: t('pred.sortPodium') },
  { key: 'form_score', label: t('pred.sortForm') },
  ...(canSeePrices.value ? [{ key: 'price', label: t('analytics.optPrice') }] : []),
  { key: 'consistency_score', label: t('pred.sortStab') },
  { key: 'name', label: t('analytics.optName') },
])

const onMobileSortKeyChange = (nextVal: string | number) => {
  const nextKey = String(nextVal)
  if (nextKey !== sortKey.value) {
    sortBy(nextKey)
  }
}

const mobileSortSelectOptions = computed<AppSelectOption[]>(() =>
  mobileSortOptions.value.map((opt) => ({ value: opt.key, label: opt.label })),
)

const hillsSelectOptions = computed<AppSelectOption[]>(() =>
  hills.value.map((h) => ({
    value: h.hill_id,
    label: `${h.place} (${h.unit || 'HS'}${h.size}) • ${formatHillType(inferHillType(h.size, h.type))} [${h.country_code}]`,
  })),
)

const customHillTypeOptions = computed<AppSelectOption[]>(() => [
  { value: 'NORMAL', label: t('pred.customNormalOpt') },
  { value: 'LARGE', label: t('pred.customLargeOpt') },
  { value: 'FLYING', label: t('pred.customFlyingOpt') },
])

const competitionTypeOptions = computed<AppSelectOption[]>(() => [
  ...(!isPkMode.value ? [{ value: 'WC', label: t('pred.tierWcOpt') }] : []),
  ...(!isPkMode.value ? [{ value: 'GP', label: t('pred.tierGpOpt') }] : []),
  { value: 'COC', label: t('pred.tierCocOpt') },
  ...(!isPkMode.value ? [{ value: 'FC', label: t('pred.tierFcOpt') }] : []),
])

const startListSourceOptions = computed<AppSelectOption[]>(() => {
  const opts: AppSelectOption[] = [
    {
      value: 'auto',
      label: officialStartList.value.found
        ? t('pred.startListSourceAutoFound', {
            count: officialStartList.value.count,
            source: officialStartList.value.source_label,
          })
        : t('pred.startListSourceAutoEmpty'),
    },
  ]
  for (const wk of seasonStartlists.value) {
    const grp = formatWeekendSourceGroup(wk)
    if (wk.weekend_count > 0 && wk.weekend_session_id) {
      opts.push({
        value: `weekend:${wk.weekend_session_id}`,
        label: t('pred.startListSourceWeekendOpt', { place: wk.place, count: wk.weekend_count }),
        group: grp,
      })
    }
    for (const comp of wk.competitions || []) {
      opts.push({
        value: `competition:${comp.session_id}`,
        label: formatCompSourceOpt(wk, comp),
        group: grp,
      })
    }
  }
  return opts
})

const calendarSeasonSelectOptions = computed<AppSelectOption[]>(() =>
  calendarSeasonOptions.map((seasonOpt) => ({
    value: seasonOpt,
    label: `${t('common.season')} ${getFisSeasonRangeLabel(seasonOpt)}`,
  })),
)

const calendarCategorySelectOptions = computed<AppSelectOption[]>(() => [
  ...(!isPkMode.value ? [{ value: 'WC', label: `${formatCategory('WC')} (WC)` }] : []),
  { value: 'COC', label: `${formatCategory('COC')} (COC)` },
  ...(!isPkMode.value ? [{ value: 'GP', label: `${formatCategory('GP')} (GP)` }] : []),
  ...(!isPkMode.value ? [{ value: 'WSC', label: `${formatCategory('WSC')} (WSC)` }] : []),
  ...(!isPkMode.value ? [{ value: 'OWG', label: `${formatCategory('OWG')} (OWG)` }] : []),
  ...(!isPkMode.value ? [{ value: 'SFWC', label: `${formatCategory('SFWC')} (SFWC)` }] : []),
])

const toggleSortOrder = () => {
  sortOrder.value = sortOrder.value === 'asc' ? 'desc' : 'asc'
}

const sortBy = (key: string) => {
  if (sortKey.value === key) {
    sortOrder.value = sortOrder.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortKey.value = key
    // Metryki, gdzie wyższa wartość jest lepsza / pożądana na początku: sortujemy domyślnie malejąco
    if ([
      'predicted_distance',
      'predicted_points',
      'top30_probability',
      'podium_probability',
      'form_score',
      'consistency_score',
      'price'
    ].includes(key)) {
      sortOrder.value = 'desc'
    } else {
      // Dla rankingu (1. miejsce jest najlepsze) oraz nazwiska: sortujemy rosnąco
      sortOrder.value = 'asc'
    }
  }
}

// Obliczenie aktualnej skoczni
const currentHill = computed(() => {
  if (isCustomHill.value) {
    return {
      place: customPlace.value,
      size: Number(customHillSize.value) || 130,
      type: customHillType.value,
      id: 'CUSTOM'
    }
  }
  const found = hills.value.find(h => h.hill_id === selectedHillId.value)
  if (found) {
    const resolvedSize = found.size || 130
    return {
      place: found.place || 'Zakopane',
      size: resolvedSize,
      type: inferHillType(resolvedSize, found.type),
      id: found.hill_id
    }
  }
  return {
    place: 'Zakopane',
    size: 140,
    type: 'LARGE',
    id: 'ZAKOPANE_HS140'
  }
})

// Autouzupełnianie skoczków do dodania
const filteredAvailableAthletes = computed(() => {
  if (!athleteSearchQuery.value.trim()) return []
  const q = athleteSearchQuery.value.toLowerCase().trim()
  return availableAthletes.value.filter(a => {
    const codeStr = String(a.fis_code)
    const matches = a.full_name.toLowerCase().includes(q) || a.country_code.toLowerCase().includes(q)
    const notSelected = !selectedFisCodes.value.includes(codeStr)
    return matches && notSelected
  }).slice(0, 8)
})

// Obiekt wybranych skoczków do wyświetlenia na liście
const selectedAthletesDetails = computed(() => {
  const map = new Map<string, AvailableAthlete>()
  for (const a of availableAthletes.value) {
    map.set(String(a.fis_code), a)
  }
  return selectedFisCodes.value.map(code => {
    return map.get(code) || {
      fis_code: code,
      full_name: `Skoczek #${code}`,
      country_code: '',
      price: null,
      has_price: false,
      has_wc: true
    }
  })
})

// Pobranie listy skoczni
const fetchHills = async () => {
  try {
    const data = await api.get('/hills/list', { cacheTtlMs: 60000 })
    hills.value = data
    hills.value.sort((a, b) => (a.place || '').localeCompare(b.place || ''))
    if (!hills.value.some(h => h.hill_id === selectedHillId.value) && hills.value.length > 0 && hills.value[0]) {
      selectedHillId.value = hills.value[0].hill_id
    }
  } catch (e) {
    console.error('Błąd pobierania skoczni:', e)
  }
}

// Pobranie listy dostępnych skoczków (z domyślnym filtrem price != null lub cen PK w trybie COC)
const fetchAvailableAthletes = async () => {
  const mode = predictionMode.value
  try {
    const data = await api.get(`/prediction/available-athletes?competition_type=${encodeURIComponent(mode)}`)
    if (predictionMode.value !== mode) return
    availableAthletes.value = data
    // Domyślnie załaduj dokładnie skoczków z wyceną (dla WC: price != null, dla PK: ceny PK z pk_athletes_prices)
    selectedFisCodes.value = availableAthletes.value
      .filter(a => a.has_price)
      .map(a => String(a.fis_code))
  } catch (e) {
    console.error('Błąd pobierania skoczków:', e)
  }
}

// Przełączanie trybu Puchar Świata (WC) <-> Puchar Kontynentalny (PK / COC)
const switchPredictionMode = async (mode: 'WC' | 'COC') => {
  if (predictionMode.value === mode) return
  isSwitchingMode = true
  try {
    predictionMode.value = mode
    selectedCompetitionType.value = mode
    calendarCategory.value = mode
    calendarEvents.value = []
    upcomingCompetition.value = null
    predictions.value = []
    detectedWeekendSessions.value = []
    weatherCorridor.value = null
    errorMsg.value = null
    highlightedFisCode.value = null
    filterMode.value = 'all'
    tableSearch.value = ''
    sortKey.value = 'predicted_rank'
    sortOrder.value = 'asc'
    currentPreset.value = 'priced'
    officialStartList.value = { found: false, source_label: '', count: 0, athletes: [] }
    seasonStartlists.value = []
    selectedStartListSource.value = 'auto'
    historicalSourceLabel.value = ''
    useOfficialStartList.value = false

    await Promise.all([
      fetchUpcomingCompetition(),
      fetchAvailableAthletes(),
      fetchSeasonStartlists(),
    ])
    await Promise.all([
      fetchWeatherForecast(),
      fetchOfficialStartList(),
    ])
  } finally {
    isSwitchingMode = false
  }
  await runPrediction()
}

// Zarządzanie listą startową
const addAthlete = (athlete: AvailableAthlete) => {
  const code = String(athlete.fis_code)
  if (!selectedFisCodes.value.includes(code)) {
    selectedFisCodes.value.push(code)
  }
  athleteSearchQuery.value = ''
  showAutocomplete.value = false
}

const removeAthlete = (fisCode: string | number) => {
  const code = String(fisCode)
  selectedFisCodes.value = selectedFisCodes.value.filter(c => c !== code)
  predictions.value = predictions.value.filter(p => String(p.fis_code) !== code)
  predictions.value.forEach((p, idx) => {
    p.predicted_rank = idx + 1
  })
}

const currentPreset = ref<'official' | 'historical' | 'priced' | 'scored' | 'top30' | 'pol' | 'clear' | 'custom'>('priced')
const scoredCount = computed(() => availableAthletes.value.filter(a => a.scored_current_season === true).length)

const formatWeekendSourceGroup = (wk: SeasonStartlistWeekend): string => {
  const span =
    wk.max_date && wk.min_date && wk.max_date !== wk.min_date
      ? `${wk.min_date} – ${wk.max_date}`
      : wk.min_date || wk.max_date || ''
  return span ? `${wk.place} (${span})` : wk.place
}

const formatCompSourceOpt = (wk: SeasonStartlistWeekend, comp: SeasonStartlistCompetition): string => {
  const hs = comp.hill_size ? `HS${comp.hill_size}` : ''
  const titlePart = hs || comp.title || ''
  return t('pred.startListSourceCompOpt', {
    date: comp.date,
    place: wk.place,
    extra: titlePart ? ` · ${titlePart}` : '',
    count: comp.athletes_count,
  })
}

const fetchSeasonStartlists = async () => {
  const mode = predictionMode.value
  isLoadingSeasonStartlists.value = true
  try {
    const data = await api.get<{ weekends?: SeasonStartlistWeekend[] }>(
      `/prediction/season-startlists?category=${encodeURIComponent(mode)}`
    )
    if (predictionMode.value !== mode) return
    seasonStartlists.value = Array.isArray(data?.weekends) ? data.weekends : []
  } catch (e) {
    console.warn('Nie udało się pobrać listy weekendów sezonu:', e)
    if (predictionMode.value === mode) {
      seasonStartlists.value = []
    }
  } finally {
    if (predictionMode.value === mode) {
      isLoadingSeasonStartlists.value = false
    }
  }
}

const applyOfficialStartList = () => {
  if (!officialStartList.value.found || officialStartList.value.athletes.length === 0) return
  selectedStartListSource.value = 'auto'
  historicalSourceLabel.value = ''
  currentPreset.value = 'official'
  useOfficialStartList.value = true
  selectedFisCodes.value = officialStartList.value.athletes.map(a => String(a.fis_code))
}

const resetStartListSourceToAuto = async () => {
  selectedStartListSource.value = 'auto'
  historicalSourceLabel.value = ''
  await fetchOfficialStartList()
}

const onStartListSourceChange = async () => {
  const val = selectedStartListSource.value
  if (!val || val === 'auto') {
    await resetStartListSourceToAuto()
    return
  }
  const sepIdx = val.indexOf(':')
  if (sepIdx <= 0) return
  const sourceMode = val.slice(0, sepIdx)
  const sessionId = val.slice(sepIdx + 1)
  if (!sessionId || (sourceMode !== 'weekend' && sourceMode !== 'competition')) return

  const reqId = ++startListRequestSeq
  isFetchingStartList.value = true
  useOfficialStartList.value = false
  try {
    const data = await api.get<OfficialStartListResponse>(
      `/prediction/start-list?source_session_id=${encodeURIComponent(sessionId)}&source_mode=${encodeURIComponent(sourceMode)}&competition_type=${encodeURIComponent(predictionMode.value)}`
    )
    if (reqId !== startListRequestSeq) return

    if (data && data.found && Array.isArray(data.athletes) && data.athletes.length > 0) {
      selectedFisCodes.value = data.athletes.map(a => String(a.fis_code))
      currentPreset.value = 'historical'
      historicalSourceLabel.value = data.source_label || ''
    } else {
      historicalSourceLabel.value = ''
    }
  } catch (e) {
    if (reqId !== startListRequestSeq) return
    console.warn('Nie udało się wczytać historycznej listy startowej:', e)
  } finally {
    if (reqId === startListRequestSeq) {
      isFetchingStartList.value = false
    }
  }
}

const onToggleOfficialStartList = () => {
  if (selectedStartListSource.value !== 'auto') return
  if (!officialStartList.value.found) {
    useOfficialStartList.value = false
    return
  }
  if (useOfficialStartList.value) {
    applyOfficialStartList()
  } else if (currentPreset.value === 'official') {
    applyAthletePreset('priced')
  }
}

const fetchOfficialStartList = async () => {
  if (selectedStartListSource.value !== 'auto') {
    return
  }
  const place = (currentHill.value.place || '').trim()
  const dateStr = (selectedDate.value || '').trim()
  const compType = (selectedCompetitionType.value || 'WC').trim()
  const hillType = (currentHill.value.type || 'LARGE').trim()
  if (!place || !dateStr) {
    officialStartList.value = { found: false, source_label: '', count: 0, athletes: [] }
    useOfficialStartList.value = false
    return
  }

  const reqId = ++startListRequestSeq
  isFetchingStartList.value = true
  try {
    const data = await api.get<OfficialStartListResponse>(
      `/prediction/start-list?hill_place=${encodeURIComponent(place)}&date=${encodeURIComponent(dateStr)}&competition_type=${encodeURIComponent(compType)}&hill_type=${encodeURIComponent(hillType)}`
    )
    if (reqId !== startListRequestSeq) return

    if (data && data.found && Array.isArray(data.athletes) && data.athletes.length > 0) {
      officialStartList.value = {
        found: true,
        source_label: data.source_label || 'QUA',
        count: data.count || data.athletes.length,
        athletes: data.athletes,
      }
      if (selectedStartListSource.value === 'auto') {
        useOfficialStartList.value = true
        selectedFisCodes.value = data.athletes.map(a => String(a.fis_code))
        currentPreset.value = 'official'
      }
    } else {
      officialStartList.value = { found: false, source_label: '', count: 0, athletes: [] }
      useOfficialStartList.value = false
      if (currentPreset.value === 'official') {
        selectedFisCodes.value = availableAthletes.value
          .filter(a => a.has_price)
          .map(a => String(a.fis_code))
        currentPreset.value = 'priced'
      }
    }
  } catch (e) {
    if (reqId !== startListRequestSeq) return
    console.warn('Nie udało się sprawdzić wyników kwalifikacji (QUA):', e)
    officialStartList.value = { found: false, source_label: '', count: 0, athletes: [] }
    useOfficialStartList.value = false
  } finally {
    if (reqId === startListRequestSeq) {
      isFetchingStartList.value = false
    }
  }
}

const scheduleFetchOfficialStartList = () => {
  if (selectedStartListSource.value !== 'auto') return
  if (startListDebounceTimer) clearTimeout(startListDebounceTimer)
  startListDebounceTimer = setTimeout(() => {
    fetchOfficialStartList()
  }, 350)
}

// Presety listy startowej
const applyAthletePreset = (preset: 'priced' | 'scored' | 'top30' | 'pol' | 'clear') => {
  selectedStartListSource.value = 'auto'
  historicalSourceLabel.value = ''
  currentPreset.value = preset
  useOfficialStartList.value = false
  if (preset === 'priced') {
    selectedFisCodes.value = availableAthletes.value
      .filter(a => a.has_price)
      .map(a => String(a.fis_code))
  } else if (preset === 'scored') {
    selectedFisCodes.value = availableAthletes.value
      .filter(a => a.scored_current_season)
      .map(a => String(a.fis_code))
  } else if (preset === 'top30') {
    selectedFisCodes.value = availableAthletes.value
      .filter(a => a.has_price)
      .slice(0, 30)
      .map(a => String(a.fis_code))
  } else if (preset === 'pol') {
    selectedFisCodes.value = availableAthletes.value
      .filter(a => a.country_code === 'POL')
      .map(a => String(a.fis_code))
  } else if (preset === 'clear') {
    selectedFisCodes.value = []
    predictions.value = []
  }
}

// Pobranie informacji o modelu
const fetchModelInfo = async () => {
  try {
    const data = await api.get('/prediction/model-info')
    modelMeta.value = data.metadata
  } catch (e) {
    console.error('Błąd pobierania info o modelu:', e)
  }
}

// Pobieranie prognozy pogody z Open-Meteo
const fetchWeatherForecast = async () => {
  isFetchingWeather.value = true
  weatherMessage.value = null
  try {
    const place = currentHill.value.place
    const data = await api.get(`/prediction/weather?place=${encodeURIComponent(place)}&date=${selectedDate.value}&time=${selectedTime.value}`)
    weather.value = {
      temperature: data.temperature,
      wind_speed: data.wind_speed,
      wind_direction: data.wind_direction,
      wind_gusts: data.wind_gusts,
      surface_pressure: data.surface_pressure,
      relative_humidity: data.relative_humidity,
      precipitation: data.precipitation,
      headwind_component: data.headwind_component,
      source: data.source,
      is_forecast: data.is_forecast,
      wind_volatility_index: data.wind_volatility_index,
      wind_trend_slope: data.wind_trend_slope,
      direction_shift: data.direction_shift,
      temperature_drift: data.temperature_drift,
      lottery_risk_level: data.lottery_risk_level
    }
    weatherMessage.value = t('pred.weatherFetched', { place, source: data.source || 'Open-Meteo' })
  } catch (e) {
    console.error('Błąd pobierania pogody:', e)
    weatherMessage.value = t('pred.weatherErr')
  } finally {
    isFetchingWeather.value = false
  }
}

// Uruchomienie predykcji
const runPrediction = async () => {
  if (!isPkMode.value && selectedFisCodes.value.length === 0) {
    errorMsg.value = t('pred.errEmptyRoster')
    return
  }

  isPredicting.value = true
  errorMsg.value = null
  try {
    const payload = {
      hill_place: currentHill.value.place,
      hill_size: currentHill.value.size,
      hill_type: currentHill.value.type,
      hill_id: currentHill.value.id,
      competition_type: isPkMode.value ? 'COC' : selectedCompetitionType.value,
      date: selectedDate.value,
      time: selectedTime.value,
      weather: weather.value,
      fis_codes: selectedFisCodes.value,
      use_official_start_list: useOfficialStartList.value,
      num_simulations: 100
    }

    const data = await api.post('/prediction/predict', payload)
    predictions.value = data.predictions
    detectedWeekendSessions.value = data.weekend_sessions_detected || []
    weatherCorridor.value = data.corridor || null
  } catch (err: any) {
    errorMsg.value = formatApiErrorDetail(err?.detail ?? err?.message ?? err, t('pred.errPredict'))
  } finally {
    isPredicting.value = false
  }
}

// Gotowe presety pogodowe
const applyWeatherPreset = (type: 'headwind' | 'tailwind' | 'calm' | 'thaw') => {
  if (type === 'headwind') {
    weather.value.headwind_component = 2.2
    weather.value.wind_speed = 3.0
    weather.value.wind_direction = 0
    weather.value.temperature = -3.0
    weather.value.surface_pressure = 955.0
    weather.value.source = t('pred.simHeadwind')
  } else if (type === 'tailwind') {
    weather.value.headwind_component = -1.8
    weather.value.wind_speed = 2.5
    weather.value.wind_direction = 180
    weather.value.temperature = -4.0
    weather.value.surface_pressure = 962.0
    weather.value.source = t('pred.simTailwind')
  } else if (type === 'calm') {
    weather.value.headwind_component = 0.2
    weather.value.wind_speed = 0.5
    weather.value.wind_direction = 90
    weather.value.temperature = -8.0
    weather.value.surface_pressure = 970.0
    weather.value.source = t('pred.simCalm')
  } else if (type === 'thaw') {
    weather.value.headwind_component = 0.5
    weather.value.wind_speed = 1.8
    weather.value.wind_direction = 240
    weather.value.temperature = 4.5
    weather.value.surface_pressure = 948.0
    weather.value.source = t('pred.simThaw')
  }
}

const profileTagKeyMap: Record<string, { labelKey: string; descKey: string }> = {
  lower_tier_gem: { labelKey: 'pred.profGem', descKey: 'pred.legendGemDesc' },
  fc_gem: { labelKey: 'pred.profFcGem', descKey: 'pred.legendFcGemDesc' },
  clutch: { labelKey: 'pred.profClutch', descKey: 'pred.legendClutchDesc' },
  training_champ: { labelKey: 'pred.profChoker', descKey: 'pred.legendChokerDesc' },
  balanced_pressure: { labelKey: 'pred.profBalanced', descKey: 'pred.legendBalancedDesc' },
  metronome: { labelKey: 'pred.profMetronome', descKey: 'pred.legendMetronomeDesc' },
  volatile: { labelKey: 'pred.profVolatile', descKey: 'pred.legendVolatileDesc' },
}

const formatProfileTag = (prof: AthleteProfile) => {
  const mapped = profileTagKeyMap[prof.code]
  return mapped ? t(mapped.labelKey) : `${prof.icon} ${prof.label}`
}

const formatProfileDesc = (prof: AthleteProfile) => {
  const mapped = profileTagKeyMap[prof.code]
  return mapped ? t(mapped.descKey) : prof.description
}

// Filtrowanie i sortowanie listy zawodników w tabeli wyników
const filteredPredictions = computed(() => {
  let list = predictions.value

  if (filterMode.value === 'top30') {
    list = list.slice(0, 30)
  } else if (filterMode.value === 'pol') {
    list = list.filter(a => a.country === 'POL')
  } else if (filterMode.value === 'podium') {
    list = list.filter(a => a.podium_probability >= 10.0)
  } else if (filterMode.value === 'clutch') {
    list = list.filter(a => a.profiles.some(p => p.code === 'clutch'))
  }

  if (tableSearch.value.trim()) {
    const q = tableSearch.value.toLowerCase().trim()
    list = list.filter(a =>
      a.name.toLowerCase().includes(q) ||
      a.country.toLowerCase().includes(q)
    )
  }

  // Sortowanie
  return [...list].sort((a, b) => {
    const valA = a[sortKey.value as keyof PredictedAthlete]
    const valB = b[sortKey.value as keyof PredictedAthlete]

    // Wartości null/undefined (np. cena) na sam koniec tabeli
    if (valA == null && valB == null) return 0
    if (valA == null) return 1
    if (valB == null) return -1

    if (typeof valA === 'string' && typeof valB === 'string') {
      return sortOrder.value === 'asc'
        ? valA.localeCompare(valB, 'pl')
        : valB.localeCompare(valA, 'pl')
    }

    const numA = Number(valA)
    const numB = Number(valB)
    return sortOrder.value === 'asc' ? numA - numB : numB - numA
  })
})

const podiumAthletes = computed(() => {
  return predictions.value.slice(0, 3)
})

interface RecommendationCard {
  key: 'safe' | 'value' | 'gem' | 'risk'
  tone: 'safe' | 'value' | 'gem' | 'risk'
  icon: string
  badge: string
  athlete: PredictedAthlete
  primaryMetric: string
  secondaryMeta: string
  extraCount?: number
}

const highlightedFisCode = ref<string | null>(null)
let highlightTimer: ReturnType<typeof setTimeout> | null = null

const wcRecommendations = computed<RecommendationCard[]>(() => {
  const list = predictions.value
  if (!list || list.length === 0) return []

  const cards: RecommendationCard[] = []
  const byRank = [...list].sort((a, b) => a.predicted_rank - b.predicted_rank)

  // 1. Pewniak (Najbezpieczniejszy): najwyższa łączna prognoza + powtarzalność / szansa na Top 10
  const maxPts = Math.max(...byRank.map(a => a.predicted_points || 0), 1)
  const safePool = byRank.slice(0, Math.min(15, byRank.length))
  const safePick = [...safePool].sort((a, b) => {
    const scoreA =
      0.45 * ((a.predicted_points || 0) / maxPts) * 100 +
      0.30 * (a.top10_probability ?? 0) +
      0.25 * (a.consistency_score ?? 0)
    const scoreB =
      0.45 * ((b.predicted_points || 0) / maxPts) * 100 +
      0.30 * (b.top10_probability ?? 0) +
      0.25 * (b.consistency_score ?? 0)
    return scoreB - scoreA
  })[0]

  if (safePick) {
    cards.push({
      key: 'safe',
      tone: 'safe',
      icon: '🛡️',
      badge: t('pred.recSafeTitle'),
      athlete: safePick,
      primaryMetric: `${safePick.predicted_points.toFixed(1)} ${t('common.pts')}`,
      secondaryMeta: t('pred.recSafeMeta', {
        rank: safePick.predicted_rank,
        top10: Math.round(safePick.top10_probability ?? 0),
        stab: Math.round(safePick.consistency_score ?? 0),
      }),
    })
  }

  // 2. Opłacalny wybór (pkt / cena): tylko gdy użytkownik ma dostęp do cen (PK lub podpięty ESM)
  const priced = canSeePrices.value
    ? list.filter(a => a.price !== null && a.price !== undefined && Number(a.price) > 0)
    : []
  if (priced.length > 0) {
    const pricedTop30 = priced.filter(a => a.predicted_rank <= 30)
    const valuePool = pricedTop30.length > 0 ? pricedTop30 : priced
    const valuePick = [...valuePool].sort((a, b) => {
      const ratioA = (a.predicted_points || 0) / Number(a.price)
      const ratioB = (b.predicted_points || 0) / Number(b.price)
      return ratioB - ratioA
    })[0]

    if (valuePick) {
      const ratio = (valuePick.predicted_points || 0) / Number(valuePick.price)
      cards.push({
        key: 'value',
        tone: 'value',
        icon: '💎',
        badge: t('pred.recValueTitle'),
        athlete: valuePick,
        primaryMetric: t('pred.recValueRatio', { ratio: ratio.toFixed(1) }),
        secondaryMeta: t(isPkMode.value ? 'pred.recValueMetaPk' : 'pred.recValueMeta', {
          rank: valuePick.predicted_rank,
          price: Number(valuePick.price).toFixed(1),
        }),
      })
    }
  }

  // 3. Czarny koń / Perełka (w trybie PK: „Perełka FC (FIS Cup)” na bazie flagi fc_gem)
  let excludedCodes = new Set<string>()
  if (priced.length > 8) {
    const topPriced = [...priced].sort((a, b) => Number(b.price) - Number(a.price)).slice(0, 8)
    excludedCodes = new Set(topPriced.map(a => String(a.fis_code)))
  } else {
    excludedCodes = new Set(byRank.slice(0, Math.min(3, byRank.length)).map(a => String(a.fis_code)))
  }

  const outsideTopPriced = byRank.filter(a => !excludedCodes.has(String(a.fis_code)))
  const fcGemTagged = isPkMode.value
    ? byRank.filter(a => a.fc_gem || a.profiles?.some(p => p.code === 'fc_gem'))
    : []
  const wcGemTagged = !isPkMode.value
    ? outsideTopPriced.filter(a => a.profiles?.some(p => p.code === 'lower_tier_gem'))
    : []
  const gemPick = isPkMode.value
    ? (fcGemTagged.length > 0 ? fcGemTagged : outsideTopPriced)[0]
    : (wcGemTagged.length > 0 ? wcGemTagged : outsideTopPriced)[0]

  if (gemPick) {
    const hasPrice = canSeePrices.value && gemPick.price !== null && gemPick.price !== undefined && Number(gemPick.price) > 0
    cards.push({
      key: 'gem',
      tone: 'gem',
      icon: isPkMode.value ? '💎' : '🚀',
      badge: isPkMode.value ? t('pred.recFcGemTitle') : t('pred.recGemTitle'),
      athlete: gemPick,
      primaryMetric: `#${gemPick.predicted_rank}`,
      secondaryMeta: hasPrice
        ? t(isPkMode.value ? 'pred.recFcGemMetaPrice' : 'pred.recGemMetaPrice', {
            pts: gemPick.predicted_points.toFixed(1),
            price: Number(gemPick.price).toFixed(1),
          })
        : t(isPkMode.value ? 'pred.recFcGemMetaNoPrice' : 'pred.recGemMetaNoPrice', {
            pts: gemPick.predicted_points.toFixed(1),
          }),
    })
  }

  // 4. Uwaga / Ryzyko: kartka FIS lub brak na oficjalnej liście PDF wśród faworytów (Top 10), ewentualnie wysoka zmienność
  const favorites = byRank.slice(0, Math.min(10, byRank.length))
  const startListSet =
    officialStartList.value.found && officialStartList.value.athletes.length > 0
      ? new Set(officialStartList.value.athletes.map(a => String(a.fis_code)))
      : null

  const cardFlagged = favorites.filter(a => a.discipline_card?.card === 'red' || a.discipline_card?.card === 'yellow')
  const missingFromPdf = startListSet ? favorites.filter(a => !startListSet.has(String(a.fis_code))) : []
  const volatileFavs = favorites
    .filter(a => a.profiles?.some(p => p.code === 'volatile') || (a.consistency_score ?? 100) < 55)
    .sort((a, b) => (a.consistency_score ?? 100) - (b.consistency_score ?? 100))

  if (cardFlagged.length > 0) {
    const redFirst = [...cardFlagged].sort((a, b) =>
      a.discipline_card?.card === 'red' ? -1 : b.discipline_card?.card === 'red' ? 1 : a.predicted_rank - b.predicted_rank
    )
    const first = redFirst[0]!
    const cardLabel = first.discipline_card?.card === 'red' ? t('pred.recRiskRedCard') : t('pred.recRiskYellowCard')
    cards.push({
      key: 'risk',
      tone: 'risk',
      icon: '⚠️',
      badge: t('pred.recRiskTitle'),
      athlete: first,
      primaryMetric: cardLabel,
      secondaryMeta: t(isPkMode.value ? 'pred.recCardMetaPk' : 'pred.recRiskCardMeta', { rank: first.predicted_rank }),
      extraCount: redFirst.length > 1 ? redFirst.length - 1 : undefined,
    })
  } else if (missingFromPdf.length > 0) {
    const first = missingFromPdf[0]!
    cards.push({
      key: 'risk',
      tone: 'risk',
      icon: '⚠️',
      badge: t('pred.recRiskTitle'),
      athlete: first,
      primaryMetric: t('pred.recRiskNotOnPdf'),
      secondaryMeta: t('pred.recRiskPdfMeta', { rank: first.predicted_rank }),
      extraCount: missingFromPdf.length > 1 ? missingFromPdf.length - 1 : undefined,
    })
  } else if (volatileFavs.length > 0) {
    const first = volatileFavs[0]!
    cards.push({
      key: 'risk',
      tone: 'risk',
      icon: '⚠️',
      badge: t('pred.recRiskTitle'),
      athlete: first,
      primaryMetric: t('pred.recRiskVolatile'),
      secondaryMeta: t('pred.recRiskVolatileMeta', {
        rank: first.predicted_rank,
        stab: Math.round(first.consistency_score ?? 0),
      }),
      extraCount: volatileFavs.length > 1 ? volatileFavs.length - 1 : undefined,
    })
  }

  return cards
})

const focusPredictedAthlete = async (fisCode: string | number) => {
  const code = String(fisCode)
  const visible = filteredPredictions.value.some(a => String(a.fis_code) === code)
  if (!visible) {
    filterMode.value = 'all'
    tableSearch.value = ''
  }

  highlightedFisCode.value = code
  if (highlightTimer) clearTimeout(highlightTimer)
  highlightTimer = setTimeout(() => {
    highlightedFisCode.value = null
  }, 2600)

  await nextTick()
  const targets = Array.from(document.querySelectorAll(`[data-pred-fis="${code}"]`)) as HTMLElement[]
  const visibleTarget = targets.find(el => el.offsetParent !== null) || targets[0]
  if (visibleTarget) {
    visibleTarget.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
}

const formattedTrainedDate = computed(() => {
  if (!modelMeta.value?.trained_at) return t('pred.recent')
  try {
    const d = new Date(modelMeta.value.trained_at)
    return d.toLocaleString(bcp47Locale.value, { dateStyle: 'short', timeStyle: 'short' })
  } catch {
    return modelMeta.value.trained_at
  }
})

watch([selectedHillId, isCustomHill], () => {
  if (!isSwitchingMode) {
    fetchWeatherForecast()
  }
})

watch(
  [selectedHillId, isCustomHill, customPlace, customHillSize, customHillType, selectedDate, selectedCompetitionType],
  () => {
    if (!isInitializing.value && !isSwitchingMode) {
      scheduleFetchOfficialStartList()
    }
  },
)

const onPredictionsKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape') {
    if (showCalendarModal.value) showCalendarModal.value = false
    if (showLegendModal.value) showLegendModal.value = false
  }
}

onUnmounted(() => {
  if (startListDebounceTimer) clearTimeout(startListDebounceTimer)
  if (highlightTimer) clearTimeout(highlightTimer)
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onPredictionsKeydown)
  }
})

onMounted(async () => {
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onPredictionsKeydown)
  }
  isInitializing.value = true
  try {
    await Promise.all([
      fetchHills(),
      fetchUpcomingCompetition(),
      fetchAvailableAthletes(),
      fetchSeasonStartlists(),
      fetchModelInfo(),
    ])
    await Promise.all([
      fetchWeatherForecast(),
      fetchOfficialStartList(),
    ])
    if (selectedFisCodes.value.length > 0) {
      isPredicting.value = true
    }
  } finally {
    isInitializing.value = false
  }
  await runPrediction()
})
</script>

<template>
  <div class="predictions-page">
    <SkiLoader v-if="isInitializing">
      {{ t('pred.loadingInit') }}
    </SkiLoader>
    <!-- HERO HEADER -->
    <header class="page-hero">
      <div class="hero-content">
        <div class="hero-top-row">
          <div class="hero-badge">
            <span class="badge-icon">{{ isPkMode ? '🏔️' : '🔮' }}</span>
            <span>{{ isPkMode ? t('pred.pkHeroBadge') : t('pred.heroBadge') }}</span>
          </div>

          <!-- Przełącznik trybu PŚ / PK -->
          <div class="pred-mode-switch" role="tablist" :aria-label="t('nav.predictions')">
            <button
              type="button"
              role="tab"
              class="pred-mode-btn"
              :class="{ active: !isPkMode }"
              :aria-selected="!isPkMode"
              @click="switchPredictionMode('WC')"
            >
              {{ t('pred.modeWc') }}
            </button>
            <button
              type="button"
              role="tab"
              class="pred-mode-btn"
              :class="{ active: isPkMode }"
              :aria-selected="isPkMode"
              @click="switchPredictionMode('COC')"
            >
              <span>{{ t('pred.modePk') }}</span>
              <span class="pred-mode-beta">{{ t('pred.modeBeta') }}</span>
            </button>
          </div>
        </div>
        <h1 class="hero-title">{{ t('nav.predictions') }}</h1>
        <p class="hero-desc">
          {{ isPkMode ? t('pred.pkHeroDesc') : t('pred.heroDesc') }}
        </p>

        <div class="hero-meta-toggle-row" v-if="modelMeta">
          <button
            type="button"
            class="hero-details-btn"
            @click="showModelTechDetails = !showModelTechDetails"
          >
            {{ showModelTechDetails ? t('pred.howItWorksHide') : t('pred.howItWorksShow') }}
          </button>
        </div>

        <div class="model-meta-bar" v-if="modelMeta && showModelTechDetails">
          <div class="meta-item">
            <span class="meta-label">{{ t('pred.metaHistory') }}</span>
            <strong class="meta-val">{{ modelMeta.sample_count?.toLocaleString() || '69 500+' }}</strong>
          </div>
          <div class="meta-divider">|</div>
          <div class="meta-item">
            <span class="meta-label">{{ t('pred.metaDist') }}</span>
            <strong class="meta-val">±{{ modelMeta.mae_distance_meters_approx }} m</strong>
          </div>
          <div class="meta-divider">|</div>
          <div class="meta-item">
            <span class="meta-label">{{ t('pred.metaFactors') }}</span>
            <strong class="meta-val">{{ t('pred.metaFactorsVal') }}</strong>
          </div>
          <div class="meta-divider">|</div>
          <div class="meta-item">
            <span class="meta-label">{{ t('pred.metaUpdate') }}</span>
            <strong class="meta-val">{{ formattedTrainedDate }}</strong>
          </div>
        </div>
      </div>
    </header>

    <div class="container main-layout">
      <!-- BANNER NAJBLIŻSZYCH ZAWODÓW (FIS CALENDAR AUTO-DETECTION) -->
      <div v-if="upcomingCompetition && upcomingCompetition.found" class="upcoming-comp-banner">
        <div class="upcoming-comp-left">
          <div class="upcoming-badge">
            <span class="pulse-indicator"></span>
            <strong>{{ isPkMode ? t('pred.pkUpcomingBadge') : t('pred.upcomingBadge') }}</strong>
          </div>
          <div class="upcoming-info">
            <span class="upcoming-event-title">
              📍 <strong>{{ upcomingCompetition.event_name || upcomingCompetition.place }}</strong>
              <span class="upcoming-hill-spec" v-if="upcomingCompetition.hill_size">
                ({{ upcomingCompetition.session_title || t('pred.upcomingHillDefault') }} &bull; HS{{ upcomingCompetition.hill_size }})
              </span>
            </span>
            <span class="upcoming-timing">
              {{ t('pred.upcomingCompDate') }} <strong>{{ upcomingCompetition.date }}</strong> {{ t('pred.upcomingTimePrefix') }} <strong>{{ upcomingCompetition.time }}</strong>
              <template v-if="upcomingCompetition.qualification">
                &bull; ⏱️ {{ t('pred.upcomingQuali') }} {{ upcomingCompetition.qualification.date }} {{ upcomingCompetition.qualification.time }}
              </template>
            </span>
          </div>
        </div>
        <div class="upcoming-comp-actions">
          <button
            class="btn-apply-upcoming"
            @click="applyUpcomingCompetition"
            :title="t('pred.upcomingSetTitle')"
          >
            {{ t('pred.upcomingSetEmojiBtn') }}
          </button>
        </div>
      </div>

      <!-- PANEL KONTROLNY (SKOCZNIA + POGODA + SYMULATOR) -->
      <section class="control-grid">
        <!-- KARTA 1: WYBÓR SKOCZNI I TERMINU -->
        <div class="card setup-card">
          <div class="card-header setup-header-wrap">
            <h3>{{ t('pred.hillHeader') }}</h3>
            <div class="setup-header-actions">
              <button type="button" class="btn-cal-picker" @click="openCalendarModal">
                {{ t('pred.pickFromCalBtn') }}
              </button>
              <button type="button" class="text-btn" @click="isCustomHill = !isCustomHill">
                {{ isCustomHill ? t('pred.pickFromDbBtn') : t('pred.customHillBtn') }}
              </button>
            </div>
          </div>

          <div class="card-body">
            <!-- Wybór z bazy -->
            <div class="form-group" v-if="!isCustomHill">
              <label>{{ t('pred.pickHillLabel') }}</label>
              <AppSelect
                v-model="selectedHillId"
                :title="t('pred.pickHillLabel')"
                :options="hillsSelectOptions"
              />
            </div>

            <!-- Własna konfiguracja skoczni -->
            <div v-else class="custom-hill-fields">
              <div class="form-group">
                <label>{{ t('pred.customPlaceLabel') }}</label>
                <input v-model="customPlace" type="text" class="custom-input" :placeholder="t('searchForm.placePh')" />
              </div>
              <div class="form-row">
                <div class="form-group half">
                  <label>{{ t('pred.customHsLabel') }}</label>
                  <input v-model.number="customHillSize" type="number" class="custom-input" min="60" max="250" />
                </div>
                <div class="form-group half">
                  <label>{{ t('pred.customTypeLabel') }}</label>
                  <AppSelect
                    v-model="customHillType"
                    :title="t('pred.customTypeLabel')"
                    :options="customHillTypeOptions"
                  />
                </div>
              </div>
            </div>

            <!-- Wybór rangi zawodów (Liga FIS) -->
            <div class="form-group">
              <label>{{ t('pred.compRankLabel') }}</label>
              <AppSelect
                v-model="selectedCompetitionType"
                class="tier-select"
                :disabled="isPkMode"
                :title="t('pred.compRankLabel')"
                :options="competitionTypeOptions"
              />
            </div>

            <!-- Data i Godzina -->
            <div class="form-row">
              <div class="form-group half">
                <label>{{ t('pred.compDateLabel') }}</label>
                <input v-model="selectedDate" type="date" class="custom-input" />
              </div>
              <div class="form-group half">
                <label>{{ t('pred.compTimeLabel') }}</label>
                <input v-model="selectedTime" type="time" class="custom-input" />
              </div>
            </div>

            <!-- Podsumowanie skoczni -->
            <div class="hill-summary-badge">
              <div class="h-badge-left">
                <span class="h-name">{{ currentHill.place }}</span>
                <span class="h-type">{{ formatHillType(currentHill.type) }}</span>
              </div>
              <div class="h-badge-right">
                <span class="h-hs">HS {{ currentHill.size }} m</span>
              </div>
            </div>

            <!-- Pasek Listy Startowej -->
            <div class="start-list-toggle-bar">
              <div class="start-list-info">
                <span class="sl-title">{{ t('pred.rosterTitle') }}</span>
                <strong class="sl-count">{{ selectedFisCodes.length }}</strong>
                <span class="sl-badge">{{ currentPreset === 'official' ? t('pred.badgeOfficial') : (currentPreset === 'historical' ? t('pred.badgeHistorical') : (currentPreset === 'scored' ? t('pred.presetScored') : (currentPreset === 'priced' ? t('pred.badgePriced') : (currentPreset === 'top30' ? 'TOP 30' : (currentPreset === 'pol' ? t('pred.badgePol') : t('pred.badgeCustom')))))) }}</span>
              </div>
              <div class="quick-preset-pills">
                <button
                  type="button"
                  class="pill-quick-btn"
                  :class="{ active: currentPreset === 'priced' }"
                  @click="applyAthletePreset('priced')"
                  :title="t('pred.pricedTitle')"
                >
                  {{ t('pred.badgePriced') }}
                </button>
                <button
                  type="button"
                  class="pill-quick-btn highlight-gold"
                  :class="{ active: currentPreset === 'scored' }"
                  @click="applyAthletePreset('scored')"
                  :title="t('pred.scoredTitle')"
                >
                  {{ t('pred.presetScored') }} ({{ scoredCount }})
                </button>
              </div>
              <button
                class="manage-list-btn"
                @click="showStartListManager = !showStartListManager"
              >
                {{ showStartListManager ? t('common.collapse') : t('pred.rosterPickOpen') }}
              </button>

              <!-- Zintegrowany wybór źródła listy startowej (Auto QUA + historyczne weekendy/konkursy sezonu) -->
              <div class="official-sl-row">
                <div class="sl-source-control">
                  <label class="sl-source-label" for="startListSourceSelect">
                    {{ t('pred.startListSourceLabel') }}
                  </label>
                  <AppSelect
                    id="startListSourceSelect"
                    v-model="selectedStartListSource"
                    size="sm"
                    class="sl-source-select"
                    :disabled="isFetchingStartList"
                    :title="t('pred.startListSourceLabel')"
                    :options="startListSourceOptions"
                    @change="onStartListSourceChange"
                  />
                </div>

                <div class="sl-source-status-row">
                  <label
                    v-if="selectedStartListSource === 'auto'"
                    class="official-sl-toggle"
                    :class="{ disabled: !officialStartList.found }"
                  >
                    <input
                      v-model="useOfficialStartList"
                      type="checkbox"
                      :disabled="!officialStartList.found || isFetchingStartList"
                      @change="onToggleOfficialStartList"
                    />
                    <span>{{ t('pred.officialStartListToggle') }}</span>
                  </label>

                  <span v-if="isFetchingStartList" class="official-sl-hint">
                    {{ t('pred.officialStartListChecking') }}
                  </span>
                  <template v-else-if="selectedStartListSource !== 'auto' && historicalSourceLabel">
                    <span class="official-sl-badge">
                      {{ t('pred.startListLoadedBadge', { count: selectedFisCodes.length, source: historicalSourceLabel }) }}
                    </span>
                    <button
                      type="button"
                      class="official-sl-load-btn"
                      @click="resetStartListSourceToAuto"
                    >
                      {{ t('pred.startListBackToAuto') }}
                    </button>
                  </template>
                  <template v-else-if="officialStartList.found">
                    <span class="official-sl-badge">
                      {{ t('pred.officialStartListBadge', { count: officialStartList.count, source: officialStartList.source_label }) }}
                    </span>
                    <button
                      type="button"
                      class="official-sl-load-btn"
                      @click="applyOfficialStartList"
                    >
                      {{ t('pred.officialStartListLoadBtn') }}
                    </button>
                  </template>
                  <span v-else class="official-sl-hint">
                    {{ isPkMode ? t('pred.officialStartListMissingPk') : t('pred.officialStartListMissing') }}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- ROZWIJANY PANEL ZARZĄDZANIA LISTĄ STARTOWĄ (od razu pod Skocznią na mobile!) -->
        <div v-if="showStartListManager" class="card start-list-manager-card">
          <div class="card-header">
            <h3>{{ t('pred.rosterHeader', { count: selectedFisCodes.length }) }}</h3>
            <div class="manager-presets">
              <button class="small-preset-btn" :class="{ active: currentPreset === 'priced' }" @click="applyAthletePreset('priced')">{{ t('pred.presetPriced') }}</button>
              <button class="small-preset-btn highlight-gold" :class="{ active: currentPreset === 'scored' }" @click="applyAthletePreset('scored')">{{ t('pred.presetScored') }} ({{ scoredCount }})</button>
              <button class="small-preset-btn" :class="{ active: currentPreset === 'top30' }" @click="applyAthletePreset('top30')">{{ t('pred.presetTop30') }}</button>
              <button class="small-preset-btn" :class="{ active: currentPreset === 'pol' }" @click="applyAthletePreset('pol')">{{ t('pred.presetPol') }}</button>
              <button class="small-preset-btn danger" @click="applyAthletePreset('clear')">{{ t('pred.presetClear') }}</button>
            </div>
          </div>

          <div class="card-body">
            <div class="official-sl-manager-box" :class="{ 'is-found': officialStartList.found }">
              <label class="official-sl-toggle" :class="{ disabled: !officialStartList.found }">
                <input
                  v-model="useOfficialStartList"
                  type="checkbox"
                  :disabled="!officialStartList.found || isFetchingStartList"
                  @change="onToggleOfficialStartList"
                />
                <span>{{ t('pred.officialStartListToggle') }}</span>
              </label>

              <span v-if="isFetchingStartList" class="official-sl-hint">
                {{ t('pred.officialStartListChecking') }}
              </span>
              <template v-else-if="officialStartList.found">
                <span class="official-sl-badge">
                  {{ t('pred.officialStartListBadge', { count: officialStartList.count, source: officialStartList.source_label }) }}
                </span>
                <button
                  type="button"
                  class="official-sl-load-btn"
                  @click="applyOfficialStartList"
                >
                  {{ t('pred.officialStartListLoadBtn') }}
                </button>
              </template>
              <span v-else class="official-sl-hint">
                {{ isPkMode ? t('pred.officialStartListMissingPk') : t('pred.officialStartListMissing') }}
              </span>
            </div>
            <div class="add-athlete-wrapper">
              <label>{{ t('pred.rosterAddLabel') }}</label>
              <div class="search-box-relative">
                <input
                  v-model="athleteSearchQuery"
                  @focus="showAutocomplete = true"
                  type="text"
                  class="custom-input"
                  :placeholder="t('pred.rosterAddPh')"
                />
                <div v-if="showAutocomplete && filteredAvailableAthletes.length > 0" class="autocomplete-dropdown">
                  <div
                    v-for="ath in filteredAvailableAthletes"
                    :key="ath.fis_code"
                    class="autocomplete-item"
                    @click="addAthlete(ath)"
                  >
                    <CountryFlag :code="ath.country_code" size="xs" />
                    <span class="ath-name">{{ ath.full_name }}</span>
                    <span class="ath-country">({{ ath.country_code }})</span>
                    <span v-if="canSeePrices && ath.price" class="ath-price-tag">💰 {{ Number(ath.price).toFixed(1) }}</span>
                    <span v-if="ath.has_wc" class="ath-wc-tag">WC</span>
                    <span class="ath-add-plus">{{ t('pred.addPlus') }}</span>
                  </div>
                </div>
              </div>
            </div>

            <div class="selected-chips-grid">
              <div
                v-for="ath in selectedAthletesDetails"
                :key="ath.fis_code"
                class="athlete-chip"
              >
                <CountryFlag :code="ath.country_code" size="xs" />
                <span class="chip-name">{{ ath.full_name }}</span>
                <span v-if="canSeePrices && ath.price" class="chip-price">💰 {{ Number(ath.price).toFixed(1) }}</span>
                <button
                  class="chip-remove"
                  @click.stop="removeAthlete(ath.fis_code)"
                  :title="t('pred.removeTitle')"
                >
                  ✕
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- KARTA 2: POGODA I SYMULATOR ("CO JEŚLI?") -->
        <div class="card weather-card">
          <div class="card-header weather-header-wrap">
            <div class="weather-title-col">
              <h3>{{ t('pred.weatherTitle') }}</h3>
              <span class="weather-mini-summary">
                {{ weather.headwind_component >= 0 ? '+' : '' }}{{ weather.headwind_component.toFixed(1) }} m/s · {{ weather.temperature.toFixed(1) }}°C · {{ Math.round(weather.surface_pressure) }} hPa
              </span>
            </div>
            <div class="weather-header-btns">
              <button
                class="refresh-weather-btn"
                @click="fetchWeatherForecast"
                :disabled="isFetchingWeather"
                :title="t('pred.refreshWeatherTitle')"
              >
                <span :class="{ spinning: isFetchingWeather }">🔄</span>
                <span class="rwb-txt">Open-Meteo</span>
              </button>
              <button
                type="button"
                class="weather-collapse-btn"
                @click="isWeatherCollapsed = !isWeatherCollapsed"
              >
                {{ isWeatherCollapsed ? t('common.expand') : t('common.collapse') }}
              </button>
            </div>
          </div>

          <div class="card-body">
            <div v-show="!isWeatherCollapsed" class="weather-collapsible-content">
              <!-- Pasek źródła -->
              <div class="weather-source-bar">
                <span class="source-tag">{{ weather.source || 'Open-Meteo API' }}</span>
                <span v-if="weatherMessage" class="source-msg">{{ weatherMessage }}</span>
              </div>

              <!-- Szybkie presety -->
              <div class="weather-presets">
                <span class="presets-label">{{ t('pred.weatherPresets') }}</span>
                <button class="preset-btn" @click="applyWeatherPreset('headwind')">{{ t('pred.presetHeadwind') }}</button>
                <button class="preset-btn" @click="applyWeatherPreset('tailwind')">{{ t('pred.presetTailwind') }}</button>
                <button class="preset-btn" @click="applyWeatherPreset('calm')">{{ t('pred.presetCalm') }}</button>
                <button class="preset-btn" @click="applyWeatherPreset('thaw')">{{ t('pred.presetThaw') }}</button>
              </div>

              <!-- Suwaki interaktywne -->
              <div class="sliders-container">
                <!-- Wiatr pod narty / w plecy (kluczowy parametr) -->
                <div class="slider-box highlight">
                  <div class="slider-header">
                    <span class="s-title">{{ t('pred.windComp') }}</span>
                    <span
                      class="s-value"
                      :class="{
                        positive: weather.headwind_component > 0,
                        negative: weather.headwind_component < 0
                      }"
                    >
                      {{ weather.headwind_component > 0 ? '+' : '' }}{{ weather.headwind_component.toFixed(1) }} m/s
                      <small>({{ weather.headwind_component > 0 ? t('pred.headwindWord') : weather.headwind_component < 0 ? t('pred.tailwindWord') : t('pred.calmWord') }})</small>
                    </span>
                  </div>
                  <input
                    type="range"
                    v-model.number="weather.headwind_component"
                    min="-2.5"
                    max="3.0"
                    step="0.1"
                    class="range-slider headwind-slider"
                  />
                  <div class="slider-scale">
                    <span>{{ t('pred.scaleTail') }}</span>
                    <span>{{ t('pred.scaleCalm') }}</span>
                    <span>{{ t('pred.scaleHead') }}</span>
                  </div>
                </div>

                <!-- Pozostałe parametry -->
                <div class="sliders-row">
                  <div class="slider-box mini">
                    <div class="slider-header">
                      <span>{{ t('pred.windSpeed') }}</span>
                      <strong>{{ weather.wind_speed.toFixed(1) }} m/s</strong>
                    </div>
                    <input type="range" v-model.number="weather.wind_speed" min="0" max="8" step="0.2" class="range-slider" />
                  </div>

                  <div class="slider-box mini">
                    <div class="slider-header">
                      <span>{{ t('pred.temp') }}</span>
                      <strong>{{ weather.temperature.toFixed(1) }} °C</strong>
                    </div>
                    <input type="range" v-model.number="weather.temperature" min="-20" max="15" step="0.5" class="range-slider" />
                  </div>

                  <div class="slider-box mini">
                    <div class="slider-header">
                      <span>{{ t('pred.pressure') }}</span>
                      <strong>{{ Math.round(weather.surface_pressure) }} hPa</strong>
                    </div>
                    <input type="range" v-model.number="weather.surface_pressure" min="900" max="1025" step="1" class="range-slider" />
                  </div>
                </div>
              </div>
            </div>

            <!-- Przycisk GENERUJ PREDYKCJE (zawsze widoczny nawet gdy pogoda zwinięta) -->
            <button
              class="run-prediction-btn"
              @click="runPrediction"
              :disabled="isPredicting"
            >
              <span v-if="!isPredicting">{{ t('pred.runBtn', { count: selectedFisCodes.length }) }}</span>
              <span v-else>{{ t('pred.runningBtn') }}</span>
            </button>
          </div>
        </div>
      </section>

      <!-- BANNER WYKRYTYCH SESJI BIEŻĄCEGO WEEKENDU -->
      <div v-if="detectedWeekendSessions.length > 0" class="weekend-context-banner">
        <div class="wcb-header">
          <span class="wcb-icon">⚡</span>
          <strong>{{ t('pred.weekendTitle') }}</strong>
        </div>
        <div class="wcb-tags">
          <span
            v-for="ws in detectedWeekendSessions"
            :key="ws.id"
            class="wcb-tag"
            :class="'tag-' + ws.type.toLowerCase()"
          >
            {{ ws.title }} ({{ ws.date }} {{ ws.time || '' }}) &bull; {{ formatJumpersCount(ws.jumpers_count) }}
          </span>
        </div>
      </div>

      <!-- KOMUNIKAT BŁĘDU -->
      <div v-if="errorMsg" class="error-banner">
        ⚠️ {{ errorMsg }}
      </div>

      <!-- LOADER PODCZAS GENEROWANIA -->
      <div v-if="isPredicting" class="loader-box">
        <SkiLoader>
          {{ t('pred.predictingLoader', { count: selectedFisCodes.length }) }}
        </SkiLoader>
      </div>

      <!-- WYNIKI PREDYKCJI -->
      <section v-if="!isPredicting && predictions.length > 0" class="results-section">
        <!-- SHOWCASE PODIUM (TOP 3) -->
        <div class="podium-section">
          <h2 class="section-title">{{ t('pred.podiumTitle') }}</h2>
          <div class="podium-grid">
            <!-- 2. MIEJSCE (SREBRO) -->
            <div class="podium-card silver" v-if="podiumAthletes[1]">
              <div class="podium-step">2</div>
              <div class="podium-flag-box">
                <CountryFlag :code="podiumAthletes[1].country" size="md" :show-code="true" />
                <span v-if="canSeePrices && podiumAthletes[1].price" class="p-price">💰 {{ Number(podiumAthletes[1].price).toFixed(1) }}</span>
              </div>
              <h4 class="p-name">{{ podiumAthletes[1].name }}</h4>
              <div class="p-metrics">
                <div class="metric-dist">
                  <span class="m-val">{{ podiumAthletes[1].predicted_distance.toFixed(1) }} m</span>
                  <span class="m-label">{{ t('pred.mobileDist') }}</span>
                </div>
                <div class="metric-pts">
                  <span class="m-val">{{ podiumAthletes[1].predicted_points.toFixed(1) }} {{ t('common.pts') }}</span>
                  <span class="m-label">{{ t('pred.mobileTotal') }}</span>
                </div>
              </div>
              <div class="p-badge">
                {{ t('pred.podiumLabel') }} <strong>{{ podiumAthletes[1].podium_probability ?? 0 }}%</strong> | Top 30: <strong>{{ podiumAthletes[1].top30_probability ?? 0 }}%</strong>
              </div>
            </div>

            <!-- 1. MIEJSCE (ZŁOTO - ŚRODEK, WIĘKSZE) -->
            <div class="podium-card gold" v-if="podiumAthletes[0]">
              <div class="gold-crown">👑</div>
              <div class="podium-step">1</div>
              <div class="podium-flag-box">
                <CountryFlag :code="podiumAthletes[0].country" size="lg" :show-code="true" />
                <span v-if="canSeePrices && podiumAthletes[0].price" class="p-price">💰 {{ Number(podiumAthletes[0].price).toFixed(1) }}</span>
              </div>
              <h3 class="p-name">{{ podiumAthletes[0].name }}</h3>
              <div class="p-metrics">
                <div class="metric-dist">
                  <span class="m-val">{{ podiumAthletes[0].predicted_distance.toFixed(1) }} m</span>
                  <span class="m-label">{{ t('pred.mobileDist') }}</span>
                </div>
                <div class="metric-pts">
                  <span class="m-val">{{ podiumAthletes[0].predicted_points.toFixed(1) }} {{ t('common.pts') }}</span>
                  <span class="m-label">{{ t('pred.mobileTotal') }}</span>
                </div>
              </div>
              <div class="p-badge win-badge">
                {{ t('pred.winLabel') }} <strong>{{ podiumAthletes[0].win_probability ?? 0 }}%</strong> | {{ t('pred.podiumLabel') }} <strong>{{ podiumAthletes[0].podium_probability ?? 0 }}%</strong> | Top 30: <strong>{{ podiumAthletes[0].top30_probability ?? 0 }}%</strong>
              </div>
            </div>

            <!-- 3. MIEJSCE (BRĄZ) -->
            <div class="podium-card bronze" v-if="podiumAthletes[2]">
              <div class="podium-step">3</div>
              <div class="podium-flag-box">
                <CountryFlag :code="podiumAthletes[2].country" size="md" :show-code="true" />
                <span v-if="canSeePrices && podiumAthletes[2].price" class="p-price">💰 {{ Number(podiumAthletes[2].price).toFixed(1) }}</span>
              </div>
              <h4 class="p-name">{{ podiumAthletes[2].name }}</h4>
              <div class="p-metrics">
                <div class="metric-dist">
                  <span class="m-val">{{ podiumAthletes[2].predicted_distance.toFixed(1) }} m</span>
                  <span class="m-label">{{ t('pred.mobileDist') }}</span>
                </div>
                <div class="metric-pts">
                  <span class="m-val">{{ podiumAthletes[2].predicted_points.toFixed(1) }} {{ t('common.pts') }}</span>
                  <span class="m-label">{{ t('pred.mobileTotal') }}</span>
                </div>
              </div>
              <div class="p-badge">
                {{ t('pred.podiumLabel') }} <strong>{{ podiumAthletes[2].podium_probability ?? 0 }}%</strong> | Top 30: <strong>{{ podiumAthletes[2].top30_probability ?? 0 }}%</strong>
              </div>
            </div>
          </div>
        </div>

        <!-- KORYTARZ POGODOWY I DYNAMIKA OKNA ZAWODÓW -->
        <div v-if="weatherCorridor" class="corridor-status-card">
          <div class="csc-left">
            <span
              class="corridor-pill"
              :class="`risk-${weatherCorridor.lottery_risk_level.toLowerCase()}`"
            >
              <span v-if="weatherCorridor.lottery_risk_level === 'HIGH'">{{ t('pred.riskHigh') }}</span>
              <span v-else-if="weatherCorridor.lottery_risk_level === 'MODERATE'">{{ t('pred.riskModerate') }}</span>
              <span v-else>{{ t('pred.riskLow') }}</span>
            </span>
            <div class="csc-metrics">
              <span>{{ t('pred.gustiness') }} <strong>{{ weatherCorridor.wind_volatility_index }}</strong></span>
              <span>{{ t('pred.windowTrend') }} <strong>{{ weatherCorridor.wind_trend_slope >= 0 ? '+' : '' }}{{ weatherCorridor.wind_trend_slope }} m/s</strong></span>
              <span>{{ t('pred.tempDrift') }} <strong>{{ weatherCorridor.temperature_drift }} °C</strong></span>
            </div>
          </div>
          <div class="csc-right">
            <span class="corridor-note">
              {{ t('pred.corridorNote') }}
            </span>
          </div>
        </div>

        <!-- REKOMENDACJE (PŚ lub PK) — SKAN W 1 SEKUNDĘ -->
        <div v-if="wcRecommendations.length > 0" class="wc-rec-section">
          <div class="wc-rec-header">
            <h3 class="wc-rec-title">{{ isPkMode ? t('pred.recHeadingPk') : t('pred.recHeading') }}</h3>
            <span class="wc-rec-sub">{{ isPkMode ? t('pred.recSubheadingPk') : t('pred.recSubheading') }}</span>
          </div>
          <div class="wc-rec-grid">
            <button
              v-for="rec in wcRecommendations"
              :key="rec.key"
              type="button"
              class="wc-rec-card"
              :class="`tone-${rec.tone}`"
              :title="t('pred.recClickHint')"
              @click="focusPredictedAthlete(rec.athlete.fis_code)"
            >
              <div class="wc-rec-top">
                <span class="wc-rec-badge">{{ rec.icon }} {{ rec.badge }}</span>
                <span v-if="rec.extraCount" class="wc-rec-extra">+{{ rec.extraCount }}</span>
              </div>
              <div class="wc-rec-body">
                <div class="wc-rec-athlete">
                  <CountryFlag :code="rec.athlete.country" size="sm" />
                  <span class="wc-rec-name">{{ rec.athlete.name }}</span>
                </div>
                <strong class="wc-rec-metric">{{ rec.primaryMetric }}</strong>
              </div>
              <div class="wc-rec-meta">
                <span>{{ rec.secondaryMeta }}</span>
                <span class="wc-rec-jump">→</span>
              </div>
            </button>
          </div>
        </div>

        <!-- TABELA PEŁNYCH WYNIKÓW -->
        <div class="card table-card">
          <div class="table-toolbar">
            <div class="toolbar-left">
              <div class="title-with-legend">
                <h3>{{ t('pred.tableTitle', { count: filteredPredictions.length }) }}</h3>
                <button class="legend-btn" @click="showLegendModal = !showLegendModal">
                  {{ t('pred.legendBtn') }}
                </button>
              </div>
              <div class="filter-pills">
                <button
                  class="pill-btn"
                  :class="{ active: filterMode === 'all' }"
                  @click="filterMode = 'all'"
                >
                  {{ t('pred.pillAll') }}
                </button>
                <button
                  class="pill-btn"
                  :class="{ active: filterMode === 'top30' }"
                  @click="filterMode = 'top30'"
                >
                  {{ t('pred.pillTop30') }}
                </button>
                <button
                  class="pill-btn"
                  :class="{ active: filterMode === 'pol' }"
                  @click="filterMode = 'pol'"
                >
                  {{ t('pred.pillPol') }}
                </button>
                <button
                  class="pill-btn"
                  :class="{ active: filterMode === 'podium' }"
                  @click="filterMode = 'podium'"
                >
                  {{ t('pred.pillPodium') }}
                </button>
                <button
                  class="pill-btn"
                  :class="{ active: filterMode === 'clutch' }"
                  @click="filterMode = 'clutch'"
                >
                  {{ t('pred.pillClutch') }}
                </button>
              </div>
            </div>

            <div class="toolbar-right">
              <input
                v-model="tableSearch"
                type="text"
                class="search-input"
                :placeholder="t('pred.searchPh')"
              />
            </div>
          </div>

          <!-- SŁOWNIK POJĘĆ, WSKAŹNIKÓW I PROFILI -->
          <div v-if="showLegendModal" class="legend-panel">
            <div class="legend-header-bar">
              <h4>{{ t('pred.legendTitle') }}</h4>
              <button class="legend-close-btn" @click="showLegendModal = false">✕ {{ t('common.close') }}</button>
            </div>

            <!-- SEKCJA 1: STATUSY ZAWODNIKA -->
            <div class="legend-section">
              <h5 class="legend-subheading">{{ t('pred.legendSec1') }}</h5>
              <div class="legend-grid">
                <div class="legend-item">
                  <span class="debutant-pill">{{ t('pred.debBadge') }}</span>
                  <p>{{ t('pred.legendDebDesc') }}</p>
                </div>
                <div class="legend-item">
                  <span class="badge-item badge-scored">{{ t('pred.scoredBadge') }}</span>
                  <p>{{ t('pred.legendScoredDesc') }}</p>
                </div>
                <div class="legend-item">
                  <span class="badge-item badge-active">{{ t('pred.activeWinterBadge') }}</span>
                  <p>{{ t('pred.legendActiveDesc') }}</p>
                </div>
                <div v-if="isPkMode || auth.hasEsm.value" class="legend-item">
                  <span class="badge-item badge-esm">{{ isPkMode ? t('pred.pkPriceHeader') : t('pred.esmPriceBadge') }}</span>
                  <p>{{ isPkMode ? t('pred.pkPriceTitle') : t('pred.legendEsmDesc') }}</p>
                </div>
              </div>
            </div>

            <!-- SEKCJA 2: WSKAŹNIKI ANALIZY AI I FORM -->
            <div class="legend-section">
              <h5 class="legend-subheading">{{ t('pred.legendSec2') }}</h5>
              <div class="legend-grid">
                <div class="legend-item">
                  <span class="badge-item badge-top30">{{ t('pred.top30Badge') }}</span>
                  <p>{{ t('pred.legendTop30Desc') }}</p>
                </div>
                <div class="legend-item">
                  <span class="badge-item badge-podium">{{ t('pred.podiumBadge') }}</span>
                  <p>{{ t('pred.legendPodiumDesc') }}</p>
                </div>
                <div class="legend-item">
                  <span class="badge-item badge-form">{{ t('pred.formBadge') }}</span>
                  <p>{{ t('pred.legendFormDesc') }}</p>
                </div>
                <div class="legend-item">
                  <span class="badge-item badge-venue">{{ t('pred.venueBadge') }}</span>
                  <p>{{ t('pred.legendVenueDesc') }}</p>
                </div>
              </div>
            </div>

            <!-- SEKCJA 3: PROFILE STYLU I PSYCHIKI -->
            <div class="legend-section">
              <h5 class="legend-subheading">{{ t('pred.legendSec3') }}</h5>
              <div class="legend-grid">
                <div class="legend-item">
                  <span class="badge-item badge-clutch">{{ t('pred.profClutch') }}</span>
                  <p>{{ t('pred.legendClutchDesc') }}</p>
                </div>
                <div class="legend-item">
                  <span class="badge-item badge-choker">{{ t('pred.profChoker') }}</span>
                  <p>{{ t('pred.legendChokerDesc') }}</p>
                </div>
                <div class="legend-item">
                  <span class="badge-item badge-metronome">{{ t('pred.profMetronome') }}</span>
                  <p>{{ t('pred.legendMetronomeDesc') }}</p>
                </div>
                <div class="legend-item">
                  <span class="badge-item badge-volatile">{{ t('pred.profVolatile') }}</span>
                  <p>{{ t('pred.legendVolatileDesc') }}</p>
                </div>
                <div class="legend-item">
                  <span class="badge-item badge-flying">{{ t('pred.profFlying') }}</span>
                  <p>{{ t('pred.legendFlyingDesc') }}</p>
                </div>
                <div v-if="isPkMode" class="legend-item">
                  <span class="badge-item badge-fc-gem">{{ t('pred.profFcGem') }}</span>
                  <p>{{ t('pred.legendFcGemDesc') }}</p>
                </div>
                <div class="legend-item">
                  <span class="badge-item badge-balanced">{{ t('pred.profBalanced') }}</span>
                  <p>{{ t('pred.legendBalancedDesc') }}</p>
                </div>
              </div>
            </div>
          </div>

          <!-- PASEK SORTOWANIA I TRYBU WIDOKU NA MOBILCE -->
          <div class="mobile-pred-controls mobile-only">
            <div class="mpc-sort-group">
              <label for="predMobileSort">{{ t('analytics.sortLabel') }}</label>
              <AppSelect
                id="predMobileSort"
                :model-value="sortKey"
                size="sm"
                class="mpc-select"
                :title="t('analytics.sortLabel')"
                :options="mobileSortSelectOptions"
                @update:model-value="onMobileSortKeyChange"
              />
              <button
                type="button"
                class="mpc-order-btn"
                @click="toggleSortOrder"
                :title="sortOrder === 'asc' ? t('pred.ascTitle') : t('pred.descTitle')"
              >
                {{ sortOrder === 'asc' ? t('analytics.orderAsc') : t('analytics.orderDesc') }}
              </button>
            </div>
            <div class="mpc-view-switch">
              <button
                type="button"
                class="mpc-switch-btn"
                :class="{ active: mobileViewMode === 'cards' }"
                @click="mobileViewMode = 'cards'"
              >
                {{ t('sessionDetail.modeCards') }}
              </button>
              <button
                type="button"
                class="mpc-switch-btn"
                :class="{ active: mobileViewMode === 'table' }"
                @click="mobileViewMode = 'table'"
              >
                {{ t('sessionDetail.modeTable') }}
              </button>
            </div>
          </div>

          <div class="mobile-desktop-hint mobile-only">
            {{ t('common.desktopHint') }}
          </div>

          <!-- CZYTELNE KARTY PROGNOZ NA MOBILCE (<= 768px) -->
          <div v-if="mobileViewMode === 'cards'" class="pred-mobile-list mobile-only">
            <div
              v-for="ath in filteredPredictions"
              :key="'m_' + ath.fis_code"
              :data-pred-fis="String(ath.fis_code)"
              class="pred-m-card"
              :class="{
                'row-gold': ath.predicted_rank === 1,
                'row-silver': ath.predicted_rank === 2,
                'row-bronze': ath.predicted_rank === 3,
                'row-top10': ath.predicted_rank > 3 && ath.predicted_rank <= 10,
                'row-rec-highlight': highlightedFisCode === String(ath.fis_code),
              }"
            >
              <div class="pmc-top">
                <div class="pmc-identity">
                  <span class="rank-badge" :class="'rank-' + ath.predicted_rank">
                    {{ ath.predicted_rank }}
                  </span>
                  <CountryFlag :code="ath.country" size="sm" />
                  <div class="pmc-name-wrap">
                    <RouterLink :to="'/athletes/' + ath.fis_code" class="athlete-link pmc-name">
                      {{ ath.name }}
                    </RouterLink>
                    <div class="pmc-sub-tags">
                      <span class="country-tag">{{ ath.country }}</span>
                      <span
                        v-if="ath.is_tier_debutant && selectedCompetitionType === 'WC'"
                        class="debutant-pill pmc-debut"
                      >
                        {{ t('pred.debBadge') }}
                      </span>
                    </div>
                  </div>
                </div>
                <div class="pmc-right-top">
                  <span v-if="canSeePrices && ath.price !== null && ath.price !== undefined" class="price-badge">
                    {{ Number(ath.price).toFixed(1) }}
                  </span>
                  <button
                    class="btn-row-remove pmc-remove"
                    @click="removeAthlete(ath.fis_code)"
                    :title="t('pred.removeTitle')"
                  >
                    ✕
                  </button>
                </div>
              </div>

              <div class="pmc-metrics-grid">
                <div class="pmc-metric">
                  <span class="pmc-m-label">{{ t('pred.thDist') }}</span>
                  <div class="pmc-dist-val">
                    <strong class="dist-num">{{ ath.predicted_distance.toFixed(1) }} m</strong>
                    <span
                      v-if="ath.effective_headwind !== undefined"
                      class="wind-micro-badge"
                      :class="ath.effective_headwind >= 0 ? 'wind-head' : 'wind-tail'"
                    >
                      {{ ath.effective_headwind >= 0 ? '↗+' : '↘' }}{{ ath.effective_headwind }}
                    </span>
                  </div>
                </div>

                <div class="pmc-metric">
                  <span class="pmc-m-label">{{ t('pred.thPts') }}</span>
                  <strong class="pts-bold">{{ ath.predicted_points.toFixed(1) }} <small class="pts-unit">{{ t('common.pts') }}</small></strong>
                </div>

                <div class="pmc-metric">
                  <span class="pmc-m-label">Top 30</span>
                  <span
                    class="top30-badge"
                    :class="{
                      'top30-high': (ath.top30_probability ?? 0) >= 80,
                      'top30-med': (ath.top30_probability ?? 0) >= 40 && (ath.top30_probability ?? 0) < 80,
                      'top30-low': (ath.top30_probability ?? 0) < 40
                    }"
                  >
                    {{ ath.top30_probability != null ? ath.top30_probability : 0 }}%
                  </span>
                </div>

                <div class="pmc-metric">
                  <span class="pmc-m-label">{{ t('pred.podiumLabel').replace(':', '') }}</span>
                  <strong class="chance-val" v-if="ath.podium_probability != null && ath.podium_probability > 0">
                    {{ ath.podium_probability }}%
                  </strong>
                  <span v-else class="chance-zero">&lt;1%</span>
                </div>
              </div>

              <div class="pmc-footer">
                <div class="pmc-form-stab">
                  <span class="pmc-mini-label">{{ t('pred.thForm') }}:</span>
                  <span
                    class="form-pill"
                    :class="{
                      'form-high': ath.form_score >= 95,
                      'form-med': ath.form_score >= 88 && ath.form_score < 95,
                      'form-low': ath.form_score < 88
                    }"
                  >
                    {{ ath.form_score }}%
                  </span>
                  <span
                    v-if="ath.recent_form_score"
                    class="recent-form-tag"
                    :class="ath.recent_form_score >= ath.form_score ? 'trend-up' : 'trend-down'"
                  >
                    {{ ath.recent_form_score >= ath.form_score ? '▲' : '▼' }}{{ ath.recent_form_score }}%
                  </span>
                  <span class="pmc-sep">&bull;</span>
                  <span class="pmc-mini-label">{{ t('pred.mobileStab') }}</span>
                  <span class="repeat-box">
                    <span
                      class="repeat-circle"
                      :style="{
                        background: ath.consistency_score >= 80 ? '#10b981' : ath.consistency_score >= 50 ? '#3b82f6' : '#f59e0b'
                      }"
                    ></span>
                    <span class="repeat-num">{{ ath.consistency_score.toFixed(0) }}%</span>
                  </span>
                </div>

                <div v-if="ath.profiles && ath.profiles.length > 0" class="profiles-flex">
                  <span
                    v-for="prof in ath.profiles"
                    :key="prof.code"
                    class="profile-tag"
                    :class="prof.tag_class"
                    :title="formatProfileDesc(prof)"
                  >
                    {{ formatProfileTag(prof) }}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div class="table-responsive sj-table-wrap" :class="{ 'desktop-only': mobileViewMode === 'cards' }">
            <table class="predictions-table sj-table">
              <thead>
                <tr>
                  <th
                    class="th-rank sortable-th"
                    :class="{ 'sorted-th': sortKey === 'predicted_rank' }"
                    @click="sortBy('predicted_rank')"
                    :title="t('pred.sortRankTitle')"
                  >
                    {{ t('pred.thPos') }}
                    <span v-if="sortKey === 'predicted_rank'" class="sort-indicator">
                      {{ sortOrder === 'asc' ? '▲' : '▼' }}
                    </span>
                  </th>
                  <th
                    class="th-athlete sortable-th"
                    :class="{ 'sorted-th': sortKey === 'name' }"
                    @click="sortBy('name')"
                    :title="t('analytics.sortNameTitle')"
                  >
                    {{ t('pred.thJumper') }}
                    <span v-if="sortKey === 'name'" class="sort-indicator">
                      {{ sortOrder === 'asc' ? '▲' : '▼' }}
                    </span>
                  </th>
                  <th
                    v-if="canSeePrices"
                    class="th-price sortable-th"
                    :class="{ 'sorted-th': sortKey === 'price' }"
                    @click="sortBy('price')"
                    :title="isPkMode ? t('pred.pkPriceTitle') : t('pred.sortPriceTitle')"
                  >
                    {{ isPkMode ? t('pred.pkPriceHeader') : t('common.price') }}
                    <span v-if="sortKey === 'price'" class="sort-indicator">
                      {{ sortOrder === 'asc' ? '▲' : '▼' }}
                    </span>
                  </th>
                  <th
                    class="th-dist sortable-th"
                    :class="{ 'sorted-th': sortKey === 'predicted_distance' }"
                    @click="sortBy('predicted_distance')"
                    :title="t('pred.sortDistTitle')"
                  >
                    {{ t('pred.thDist') }}
                    <span v-if="sortKey === 'predicted_distance'" class="sort-indicator">
                      {{ sortOrder === 'asc' ? '▲' : '▼' }}
                    </span>
                  </th>
                  <th
                    class="th-pts sortable-th"
                    :class="{ 'sorted-th': sortKey === 'predicted_points' }"
                    @click="sortBy('predicted_points')"
                    :title="t('pred.sortPtsTitle')"
                  >
                    {{ t('pred.thPts') }}
                    <span v-if="sortKey === 'predicted_points'" class="sort-indicator">
                      {{ sortOrder === 'asc' ? '▲' : '▼' }}
                    </span>
                  </th>
                  <th
                    class="th-top30 sortable-th"
                    :class="{ 'sorted-th': sortKey === 'top30_probability' }"
                    @click="sortBy('top30_probability')"
                    :title="t('pred.sortTop30Title')"
                  >
                    Top 30
                    <span v-if="sortKey === 'top30_probability'" class="sort-indicator">
                      {{ sortOrder === 'asc' ? '▲' : '▼' }}
                    </span>
                  </th>
                  <th
                    class="th-chance sortable-th"
                    :class="{ 'sorted-th': sortKey === 'podium_probability' }"
                    @click="sortBy('podium_probability')"
                    :title="t('pred.sortPodiumTitle')"
                  >
                    {{ t('pred.podiumLabel').replace(':', '') }}
                    <span v-if="sortKey === 'podium_probability'" class="sort-indicator">
                      {{ sortOrder === 'asc' ? '▲' : '▼' }}
                    </span>
                  </th>
                  <th
                    class="th-form sortable-th"
                    :class="{ 'sorted-th': sortKey === 'form_score' }"
                    @click="sortBy('form_score')"
                    :title="t('pred.sortFormTitle')"
                  >
                    {{ t('pred.thForm') }}
                    <span v-if="sortKey === 'form_score'" class="sort-indicator">
                      {{ sortOrder === 'asc' ? '▲' : '▼' }}
                    </span>
                  </th>
                  <th class="th-profiles">{{ t('pred.thProfile') }}</th>
                  <th
                    class="th-repeat sortable-th"
                    :class="{ 'sorted-th': sortKey === 'consistency_score' }"
                    @click="sortBy('consistency_score')"
                    :title="t('pred.sortStabTitle')"
                  >
                    {{ t('pred.thStab') }}
                    <span v-if="sortKey === 'consistency_score'" class="sort-indicator">
                      {{ sortOrder === 'asc' ? '▲' : '▼' }}
                    </span>
                  </th>
                  <th class="th-action">✕</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="ath in filteredPredictions"
                  :key="ath.fis_code"
                  :data-pred-fis="String(ath.fis_code)"
                  :class="{
                    'sj-podium-1': ath.predicted_rank === 1,
                    'sj-podium-2': ath.predicted_rank === 2,
                    'sj-podium-3': ath.predicted_rank === 3,
                    'row-rec-highlight': highlightedFisCode === String(ath.fis_code),
                  }"
                >
                  <!-- MIEJSCE -->
                  <td class="td-rank sj-rank">
                    <span
                      class="sj-rank-num"
                      :class="{
                        gold: ath.predicted_rank === 1,
                        silver: ath.predicted_rank === 2,
                        bronze: ath.predicted_rank === 3,
                      }"
                    >
                      {{ ath.predicted_rank }}.
                    </span>
                  </td>

                  <!-- SKOCZEK -->
                  <td class="td-athlete">
                    <div class="athlete-cell">
                      <CountryFlag :code="ath.country" size="sm" />
                      <RouterLink :to="'/athletes/' + ath.fis_code" class="athlete-link">
                        {{ ath.name }}
                      </RouterLink>
                      <span class="country-tag">{{ ath.country }}</span>
                      <span
                        v-if="ath.is_tier_debutant && selectedCompetitionType === 'WC'"
                        class="debutant-pill"
                        :title="t('pred.debTitle')"
                      >
                        {{ t('pred.debBadge') }}
                      </span>
                    </div>
                  </td>

                  <!-- CENA (jeśli null to '-') -->
                  <td v-if="canSeePrices" class="td-price sj-num">
                    <span v-if="ath.price !== null && ath.price !== undefined" class="price-text-clean">
                      {{ Number(ath.price).toFixed(1) }}
                    </span>
                    <span v-else class="price-null">-</span>
                  </td>

                  <!-- DYSTANS + PASEK WIZUALNY -->
                  <td class="td-dist">
                    <div class="dist-container">
                      <div class="dist-header-row">
                        <span class="dist-num">{{ ath.predicted_distance.toFixed(1) }} m</span>
                        <span
                          v-if="ath.effective_headwind !== undefined"
                          class="wind-micro-badge"
                          :class="ath.effective_headwind >= 0 ? 'wind-head' : 'wind-tail'"
                          :title="t('pred.windTooltip', { wind: `${ath.effective_headwind >= 0 ? '+' : ''}${ath.effective_headwind}` })"
                        >
                          {{ ath.effective_headwind >= 0 ? '↗' : '↘' }}{{ ath.effective_headwind >= 0 ? '+' : '' }}{{ ath.effective_headwind }}
                        </span>
                      </div>
                      <div class="dist-bar-track">
                        <div
                          class="dist-bar-fill"
                          :style="{
                            width: Math.min(100, Math.max(10, (ath.predicted_distance / currentHill.size) * 100)) + '%'
                          }"
                          :class="{
                            'bar-over-hs': ath.predicted_distance >= currentHill.size,
                            'bar-top': ath.predicted_distance >= currentHill.size * 0.95
                          }"
                        ></div>
                      </div>
                    </div>
                  </td>

                  <!-- PUNKTY -->
                  <td class="td-pts">
                    <strong class="pts-bold">{{ ath.predicted_points.toFixed(1) }}</strong> <small class="pts-unit">{{ t('common.pts') }}</small>
                  </td>

                  <!-- SZANSA NA TOP 30 (AWANS DO II SERII) -->
                  <td class="td-top30">
                    <div class="top30-badge" :class="{
                      'top30-high': (ath.top30_probability ?? 0) >= 80,
                      'top30-med': (ath.top30_probability ?? 0) >= 40 && (ath.top30_probability ?? 0) < 80,
                      'top30-low': (ath.top30_probability ?? 0) < 40
                    }">
                      {{ ath.top30_probability != null ? ath.top30_probability : 0 }}%
                    </div>
                  </td>

                  <!-- SZANSA PODIUM -->
                  <td class="td-chance">
                    <div class="chance-box" v-if="ath.podium_probability != null && ath.podium_probability > 0">
                      <div class="chance-bar">
                        <div
                          class="chance-fill"
                          :style="{ width: Math.min(100, ath.podium_probability) + '%' }"
                        ></div>
                      </div>
                      <span class="chance-val">{{ ath.podium_probability }}%</span>
                    </div>
                    <span v-else class="chance-zero">&lt;1%</span>
                  </td>

                  <!-- FORMA -->
                  <td class="td-form">
                    <div class="form-cell-wrapper" :title="ath.recent_form_score ? t('pred.formTooltipRecent', { recent: ath.recent_form_score, weighted: ath.form_score }) : t('pred.formTooltip', { score: ath.form_score })">
                      <span
                        class="form-pill"
                        :class="{
                          'form-high': ath.form_score >= 95,
                          'form-med': ath.form_score >= 88 && ath.form_score < 95,
                          'form-low': ath.form_score < 88
                        }"
                      >
                        {{ ath.form_score }}%
                      </span>
                      <span
                        v-if="ath.recent_form_score"
                        class="recent-form-tag"
                        :class="ath.recent_form_score >= ath.form_score ? 'trend-up' : 'trend-down'"
                      >
                        {{ ath.recent_form_score >= ath.form_score ? '▲' : '▼' }}{{ ath.recent_form_score }}%
                      </span>
                    </div>
                  </td>

                  <!-- PROFILE WIELOWYMIAROWE Z TOOLTIPAMI -->
                  <td class="td-profiles">
                    <div class="profiles-flex">
                      <span
                        v-for="prof in ath.profiles"
                        :key="prof.code"
                        class="profile-tag"
                        :class="prof.tag_class"
                        :title="formatProfileDesc(prof)"
                      >
                        {{ formatProfileTag(prof) }}
                      </span>
                    </div>
                  </td>

                  <!-- POWTARZALNOŚĆ -->
                  <td class="td-repeat">
                    <div class="repeat-box" :title="t('pred.stabTooltip', { score: ath.consistency_score })">
                      <div class="repeat-circle" :style="{
                        background: ath.consistency_score >= 80 ? '#10b981' : ath.consistency_score >= 50 ? '#3b82f6' : '#f59e0b'
                      }"></div>
                      <span class="repeat-num">{{ ath.consistency_score.toFixed(0) }}%</span>
                    </div>
                  </td>

                  <!-- AKCJA USUŃ Z LISTY -->
                  <td class="td-action">
                    <button
                      class="btn-row-remove"
                      @click="removeAthlete(ath.fis_code)"
                      :title="t('pred.removeTitle')"
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>

    <!-- MODAL WYBORU ZAWODÓW Z KALENDARZA FIS -->
    <div v-if="showCalendarModal" class="cal-modal-overlay" role="dialog" aria-modal="true" :aria-label="t('pred.calModalTitle')" @click.self="showCalendarModal = false">
      <div class="cal-modal">
        <div class="cal-modal-header">
          <h3>{{ t('pred.calModalTitle') }}</h3>
          <button type="button" class="cal-close-btn" @click="showCalendarModal = false">✕</button>
        </div>

        <div class="cal-modal-filters">
          <AppSelect
            v-model="calendarSeason"
            size="sm"
            :title="t('common.season')"
            :options="calendarSeasonSelectOptions"
            @change="fetchCalendarForModal"
          />
          <AppSelect
            v-model="calendarCategory"
            size="sm"
            :disabled="isPkMode"
            :title="t('common.category')"
            :options="calendarCategorySelectOptions"
            @change="fetchCalendarForModal"
          />
        </div>

        <div class="cal-modal-body">
          <div v-if="isLoadingCalendar" class="cal-status-box">{{ t('pred.calLoading') }}</div>
          <div v-else-if="calendarError" class="cal-status-box error">{{ calendarError }}</div>
          <div v-else-if="calendarEvents.length === 0" class="cal-status-box">{{ t('pred.calEmpty') }}</div>
          <div v-else class="cal-events-list">
            <button
              v-for="ev in calendarEvents"
              :key="ev.event_id || `${ev.place}_${ev.date_label}`"
              type="button"
              class="cal-event-item"
              :class="{ 'cal-cancelled': ev.status === 'CANCELLED' }"
              @click="applyCalendarEvent(ev)"
            >
              <div class="cal-ev-left">
                <CountryFlag :code="ev.country" size="sm" />
                <div>
                  <strong class="cal-ev-place">{{ ev.place }}</strong>
                  <span class="cal-ev-date">{{ ev.date_label }}</span>
                </div>
              </div>
              <span class="cal-ev-status" :class="`st-${(ev.status || '').toLowerCase()}`">
                {{
                  ev.status === 'COMPLETED'
                    ? t('pred.calEvDone')
                    : ev.status === 'IN_PROGRESS'
                      ? t('pred.calEvProgress')
                      : ev.status === 'CANCELLED'
                        ? t('pred.calEvCancelled')
                        : t('pred.calEvPlanned')
                }}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.predictions-page {
  min-height: 100vh;
  background-color: var(--color-bg);
  color: var(--color-text);
  padding-bottom: 60px;
}

/* HERO */
.page-hero {
  background: var(--color-hero-bg);
  color: var(--color-hero-text);
  padding: 48px 24px 40px;
  position: relative;
  overflow: hidden;
}

.hero-content {
  max-width: 1540px;
  margin: 0 auto;
}

.hero-badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  background: rgba(255, 255, 255, 0.12);
  border: 1px solid rgba(255, 255, 255, 0.2);
  padding: 6px 14px;
  border-radius: 9999px;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  margin-bottom: 16px;
  backdrop-filter: blur(8px);
}

.hero-title {
  font-size: 2.5rem;
  font-weight: 800;
  margin: 0 0 12px 0;
  letter-spacing: -0.02em;
}

.hero-desc {
  font-size: 1.05rem;
  line-height: 1.5;
  color: var(--color-hero-muted);
  max-width: 850px;
  margin: 0 0 24px 0;
}

.model-meta-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 16px;
  background: rgba(15, 23, 42, 0.55);
  border: 1px solid var(--color-hero-border);
  padding: 10px 18px;
  border-radius: 10px;
  max-width: 100%;
  box-sizing: border-box;
  font-size: 0.88rem;
}

.meta-divider {
  color: var(--color-hero-muted);
  opacity: 0.5;
}

.meta-label {
  color: var(--color-hero-muted);
  margin-right: 6px;
}

.meta-val {
  color: var(--color-cyan);
}

/* LAYOUT */
.container {
  max-width: 1540px;
  margin: 0 auto;
  padding: 0 24px;
}

.main-layout {
  margin-top: -24px;
  position: relative;
  z-index: 10;
}

/* CARDS */
.card {
  background: var(--color-surface);
  border-radius: 14px;
  box-shadow: var(--shadow-md);
  border: 1px solid var(--color-border);
  overflow: hidden;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 18px 22px;
  border-bottom: 1px solid var(--color-border-subtle);
  background: var(--color-surface);
}

.card-header h3 {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 700;
  color: var(--color-text);
}

.card-body {
  padding: 22px;
}

/* CONTROL GRID */
.control-grid {
  display: grid;
  grid-template-columns: 1fr 1.35fr;
  gap: 24px;
  margin-bottom: 24px;
}

.setup-card {
  order: 1;
}

.weather-card {
  order: 2;
}

.start-list-manager-card {
  order: 3;
  grid-column: 1 / -1;
}

@media (max-width: 900px) {
  .control-grid {
    grid-template-columns: 1fr;
  }
  .setup-card {
    order: 1;
  }
  .start-list-manager-card {
    order: 2;
  }
  .weather-card {
    order: 3;
  }
}

/* FORMS */
.form-group {
  margin-bottom: 16px;
}

.form-group label {
  display: block;
  font-size: 0.84rem;
  font-weight: 600;
  color: var(--color-text-secondary);
  margin-bottom: 6px;
}

.form-row {
  display: flex;
  gap: 14px;
}

.form-row .half {
  flex: 1;
}

.custom-select,
.custom-input {
  width: 100%;
  padding: 10px 14px;
  border: 1px solid var(--color-border-strong);
  border-radius: 8px;
  font-size: 0.92rem;
  color: var(--color-text);
  background: var(--color-surface);
  box-sizing: border-box;
  transition: border-color 0.2s, box-shadow 0.2s;
}

.custom-select:focus,
.custom-input:focus {
  outline: none;
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px var(--color-info-soft);
}

.text-btn {
  background: none;
  border: none;
  color: var(--color-primary);
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
}

.text-btn:hover {
  text-decoration: underline;
}

/* SKOCZNIA SUMMARY BADGE */
.hill-summary-badge {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  background: var(--color-success-soft);
  border: 1px solid var(--color-success-border);
  padding: 12px 14px;
  border-radius: 10px;
  margin-top: 14px;
  box-sizing: border-box;
}

.h-badge-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.h-name {
  font-weight: 700;
  color: var(--color-success-text);
  font-size: 1.05rem;
}

.h-type {
  background: var(--color-surface);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
  font-size: 0.75rem;
  padding: 2px 8px;
  border-radius: 6px;
  font-weight: 600;
}

.h-hs {
  font-size: 1.15rem;
  font-weight: 800;
  color: var(--color-success-text);
}

/* LISTA STARTOWA TOGGLE */
.start-list-toggle-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 16px;
  padding: 12px 14px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  border-radius: 10px;
  box-sizing: border-box;
}

.start-list-info {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.sl-title {
  font-size: 0.86rem;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.sl-count {
  font-size: 0.95rem;
  color: var(--color-primary);
  font-weight: 800;
}

.sl-badge {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
  font-size: 0.72rem;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 4px;
}

.manage-list-btn {
  background: var(--color-surface);
  border: 1px solid var(--color-border-strong);
  color: var(--color-primary);
  padding: 6px 14px;
  border-radius: 6px;
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s;
  white-space: nowrap;
  flex-shrink: 0;
}

.manage-list-btn:hover {
  background: var(--color-primary-soft);
  border-color: var(--color-info-border);
}

.official-sl-row {
  flex: 1 0 100%;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--color-border);
}

.sl-source-control {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.sl-source-label {
  font-size: 0.76rem;
  font-weight: 700;
  color: var(--color-text-secondary);
}

.sl-source-select {
  width: 100%;
}

.sl-source-status-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
}

.official-sl-manager-box {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 10px 12px;
  margin-bottom: 14px;
  border-radius: 8px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
}

.official-sl-manager-box.is-found {
  background: var(--color-info-soft);
  border-color: var(--color-info-border);
}

.official-sl-toggle {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--color-text);
  cursor: pointer;
}

.official-sl-toggle input[type='checkbox'] {
  accent-color: var(--color-primary);
  width: 15px;
  height: 15px;
  cursor: pointer;
}

.official-sl-toggle.disabled {
  color: var(--color-text-muted);
  cursor: not-allowed;
}

.official-sl-toggle.disabled input[type='checkbox'] {
  cursor: not-allowed;
}

.official-sl-badge {
  display: inline-flex;
  align-items: center;
  font-size: 0.74rem;
  font-weight: 700;
  color: var(--color-success-text);
  background: var(--color-success-soft);
  border: 1px solid var(--color-success-border);
  border-radius: 999px;
  padding: 2px 9px;
}

.official-sl-load-btn {
  background: var(--color-surface);
  border: 1px solid var(--color-info-border);
  color: var(--color-info-text);
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 0.75rem;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s;
}

.official-sl-load-btn:hover {
  background: var(--color-primary-soft);
  color: var(--color-primary);
}

.official-sl-hint {
  font-size: 0.76rem;
  color: var(--color-text-muted);
}

@media (max-width: 540px) {
  .start-list-toggle-bar {
    flex-direction: column;
    align-items: stretch;
  }
  .manage-list-btn {
    width: 100%;
    text-align: center;
  }
}

/* WEEKEND CONTEXT BANNER */
.weekend-context-banner {
  background: var(--color-info-soft);
  border: 1px solid var(--color-info-border);
  border-radius: 12px;
  padding: 14px 20px;
  margin-bottom: 24px;
}

.wcb-header {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.92rem;
  color: var(--color-info-text);
  margin-bottom: 8px;
}

.wcb-icon {
  font-size: 1.1rem;
}

.wcb-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.wcb-tag {
  background: var(--color-surface);
  border: 1px solid var(--color-info-border);
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--color-info-text);
}

.tag-qua {
  border-color: var(--color-warning-border);
  color: var(--color-warning-text);
}

.tag-competition {
  border-color: var(--color-success-border);
  color: var(--color-success-text);
}

/* START LIST MANAGER CARD */
.start-list-manager-card {
  margin-bottom: 24px;
  border-color: var(--color-info-border);
}

.manager-presets {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.small-preset-btn {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-strong);
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--color-text-secondary);
  cursor: pointer;
}

.small-preset-btn:hover {
  background: var(--color-border);
  color: var(--color-text);
}

.small-preset-btn.danger {
  color: var(--color-danger-text);
  border-color: var(--color-danger-border);
  background: var(--color-danger-soft);
}

.small-preset-btn.danger:hover {
  filter: brightness(0.95);
}

.add-athlete-wrapper {
  margin-bottom: 16px;
}

.add-athlete-wrapper label {
  display: block;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--color-text-secondary);
  margin-bottom: 6px;
}

.search-box-relative {
  position: relative;
}

.autocomplete-dropdown {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  background: var(--color-surface);
  border: 1px solid var(--color-border-strong);
  border-radius: 8px;
  box-shadow: var(--shadow-elevated);
  z-index: 100;
  margin-top: 4px;
  max-height: 250px;
  overflow-y: auto;
}

.autocomplete-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  cursor: pointer;
  border-bottom: 1px solid var(--color-border-subtle);
  color: var(--color-text);
  transition: background 0.15s;
}

.autocomplete-item:hover {
  background: var(--color-primary-soft);
}

.ath-name {
  font-weight: 700;
  font-size: 0.9rem;
}

.ath-country {
  font-size: 0.8rem;
  color: var(--color-text-muted);
}

.ath-price-tag {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
  font-size: 0.72rem;
  font-weight: 800;
  padding: 1px 6px;
  border-radius: 4px;
}

.ath-wc-tag {
  background: var(--color-info-soft);
  color: var(--color-info-text);
  border: 1px solid var(--color-info-border);
  font-size: 0.7rem;
  font-weight: 800;
  padding: 1px 5px;
  border-radius: 3px;
}

.ath-add-plus {
  margin-left: auto;
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--color-success-text);
}

.selected-chips-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  max-height: 200px;
  overflow-y: auto;
  padding: 10px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  border-radius: 8px;
}

.athlete-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--color-surface);
  border: 1px solid var(--color-border-strong);
  padding: 4px 8px;
  border-radius: 6px;
  font-size: 0.82rem;
  box-shadow: var(--shadow-card);
}

.chip-name {
  font-weight: 600;
  color: var(--color-text);
}

.chip-price {
  font-size: 0.72rem;
  color: var(--color-warning-text);
  font-weight: 800;
}

.chip-remove {
  background: none;
  border: none;
  color: var(--color-text-muted);
  font-weight: 800;
  font-size: 0.8rem;
  cursor: pointer;
  padding: 0 2px;
}

.chip-remove:hover {
  color: var(--color-danger);
}

/* WEATHER CARD */
.refresh-weather-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-strong);
  color: var(--color-text-secondary);
  padding: 6px 12px;
  border-radius: 7px;
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
}

.refresh-weather-btn:hover {
  background: var(--color-border);
  color: var(--color-text);
}

.refresh-weather-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.spinning {
  display: inline-block;
  animation: spin 1s infinite linear;
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.weather-source-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 14px;
}

.source-tag {
  background: var(--color-primary-soft);
  color: var(--color-primary);
  border: 1px solid var(--color-info-border);
  font-size: 0.75rem;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 6px;
}

.source-msg {
  font-size: 0.82rem;
  color: var(--color-text-muted);
}

.weather-presets {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 18px;
}

.presets-label {
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--color-text-muted);
}

.preset-btn {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--color-text-secondary);
  cursor: pointer;
  transition: all 0.15s;
}

.preset-btn:hover {
  background: var(--color-primary-soft);
  border-color: var(--color-info-border);
  color: var(--color-primary);
}

/* SLIDERS */
.sliders-container {
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin-bottom: 22px;
}

.slider-box {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  padding: 12px 16px;
  border-radius: 10px;
}

.slider-box.highlight {
  background: var(--color-info-soft);
  border: 1.5px solid var(--color-info-border);
}

.slider-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
  font-size: 0.86rem;
  font-weight: 600;
}

.s-title {
  color: var(--color-info-text);
}

.s-value {
  font-size: 0.95rem;
  font-weight: 700;
}

.s-value.positive {
  color: var(--color-success-text);
}

.s-value.negative {
  color: var(--color-danger-text);
}

.s-value small {
  font-size: 0.78rem;
  font-weight: 600;
}

.range-slider {
  width: 100%;
  accent-color: var(--color-primary);
  cursor: pointer;
}

.headwind-slider {
  accent-color: var(--color-success);
}

.slider-scale {
  display: flex;
  justify-content: space-between;
  font-size: 0.72rem;
  color: var(--color-text-muted);
  margin-top: 4px;
}

.sliders-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

@media (max-width: 600px) {
  .sliders-row {
    grid-template-columns: 1fr;
  }
}

.slider-box.mini {
  padding: 8px 12px;
}

.slider-box.mini .slider-header {
  font-size: 0.78rem;
  margin-bottom: 6px;
}

/* RUN PREDICTION BUTTON */
.run-prediction-btn {
  width: 100%;
  padding: 13px 16px;
  background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%);
  color: white;
  border: none;
  border-radius: 10px;
  font-size: 0.98rem;
  font-weight: 800;
  letter-spacing: 0.02em;
  line-height: 1.3;
  white-space: normal;
  word-break: break-word;
  text-align: center;
  cursor: pointer;
  box-shadow: 0 4px 14px rgba(2, 132, 199, 0.35);
  transition: all 0.2s;
}

.run-prediction-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 20px rgba(2, 132, 199, 0.45);
}

.run-prediction-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
  transform: none;
}

/* LOADER & ERROR */
.loader-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 20px;
}

.loader-txt {
  margin-top: 16px;
  font-size: 1rem;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.error-banner {
  background: var(--color-danger-soft);
  border: 1px solid var(--color-danger-border);
  color: var(--color-danger-text);
  padding: 14px 20px;
  border-radius: 10px;
  margin-bottom: 24px;
  font-weight: 600;
}

/* PODIUM SECTION */
.podium-section {
  margin-bottom: 40px;
}

.section-title {
  font-size: 1.45rem;
  font-weight: 800;
  margin-bottom: 20px;
  color: var(--color-text);
}

.podium-grid {
  display: grid;
  grid-template-columns: 1fr 1.15fr 1fr;
  align-items: end;
  gap: 20px;
}

@media (max-width: 880px) {
  .podium-grid {
    grid-template-columns: 1fr;
    align-items: stretch;
  }
  .podium-card.gold {
    order: 1;
  }
  .podium-card.silver {
    order: 2;
  }
  .podium-card.bronze {
    order: 3;
  }
}

.podium-card {
  background: var(--color-surface);
  border-radius: 16px;
  padding: 24px 20px;
  text-align: center;
  position: relative;
  box-shadow: var(--shadow-md);
  border: 2px solid var(--color-border);
  transition: transform 0.2s;
}

.podium-card:hover {
  transform: translateY(-4px);
}

.podium-card.gold {
  border-color: #f59e0b;
  background: linear-gradient(180deg, var(--color-warning-soft) 0%, var(--color-surface) 100%);
  padding: 32px 22px;
  box-shadow: 0 14px 30px -5px rgba(245, 158, 11, 0.18);
}

.podium-card.silver {
  border-color: var(--color-border-strong);
  background: linear-gradient(180deg, var(--color-surface-subtle) 0%, var(--color-surface) 100%);
}

.podium-card.bronze {
  border-color: #d97706;
  background: linear-gradient(180deg, rgba(217, 119, 6, 0.1) 0%, var(--color-surface) 100%);
}

.gold-crown {
  font-size: 2.2rem;
  margin-bottom: -10px;
}

.podium-step {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  font-weight: 900;
  font-size: 1.1rem;
  margin-bottom: 12px;
}

.gold .podium-step {
  background: #f59e0b;
  color: white;
}

.silver .podium-step {
  background: #94a3b8;
  color: white;
}

.bronze .podium-step {
  background: #b45309;
  color: white;
}

.podium-flag-box {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-bottom: 10px;
}

.p-flag {
  width: 24px;
  height: 16px;
  border-radius: 3px;
  object-fit: cover;
  box-shadow: 0 1px 3px rgba(0,0,0,0.2);
}

.p-country {
  font-size: 0.85rem;
  font-weight: 700;
  color: var(--color-text-secondary);
}

.p-price {
  font-size: 0.75rem;
  font-weight: 800;
  color: var(--color-warning-text);
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  padding: 2px 6px;
  border-radius: 4px;
}

.p-name {
  margin: 0 0 14px 0;
  font-weight: 800;
  color: var(--color-text);
}

.gold .p-name {
  font-size: 1.35rem;
}

.p-metrics {
  display: flex;
  justify-content: space-around;
  padding: 12px 0;
  border-top: 1px solid var(--color-border-subtle);
  border-bottom: 1px solid var(--color-border-subtle);
  margin-bottom: 14px;
}

.metric-dist .m-val {
  display: block;
  font-size: 1.3rem;
  font-weight: 800;
  color: var(--color-primary);
}

.metric-pts .m-val {
  display: block;
  font-size: 1.3rem;
  font-weight: 800;
  color: var(--color-text);
}

.m-label {
  font-size: 0.72rem;
  color: var(--color-text-muted);
  font-weight: 600;
}

.p-badge {
  font-size: 0.8rem;
  color: var(--color-text-secondary);
  background: var(--color-surface-subtle);
  padding: 6px 12px;
  border-radius: 8px;
}

.p-badge strong {
  color: var(--color-text);
}

.win-badge {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.win-badge strong {
  color: var(--color-warning-text);
}

/* TABLE CARD */
.table-card {
  margin-top: 20px;
}

.table-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 16px;
  padding: 18px 22px;
  border-bottom: 1px solid var(--color-border-subtle);
}

.title-with-legend {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-bottom: 8px;
}

.title-with-legend h3 {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 700;
  color: var(--color-text);
}

.legend-btn {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-strong);
  color: var(--color-primary);
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.15s;
}

.legend-btn:hover {
  background: var(--color-primary-soft);
}

/* SŁOWNIK POJĘĆ I PROFILI */
.legend-panel {
  background: var(--color-surface-subtle);
  border-bottom: 1px solid var(--color-border-strong);
  padding: 18px 24px;
}

.legend-header-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
  border-bottom: 1px solid var(--color-border);
  padding-bottom: 10px;
}

.legend-header-bar h4 {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 700;
  color: var(--color-text);
}

.legend-close-btn {
  background: var(--color-surface);
  border: 1px solid var(--color-border-strong);
  border-radius: 6px;
  padding: 4px 12px;
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--color-text-secondary);
  cursor: pointer;
  transition: all 0.15s;
}

.legend-close-btn:hover {
  background: var(--color-border);
  color: var(--color-text);
}

.legend-section {
  margin-bottom: 20px;
}

.legend-section:last-child {
  margin-bottom: 0;
}

.legend-subheading {
  margin: 0 0 10px 0;
  font-size: 0.84rem;
  font-weight: 700;
  color: var(--color-text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.legend-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
}

@media (max-width: 1200px) {
  .legend-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}

@media (max-width: 700px) {
  .legend-grid {
    grid-template-columns: 1fr;
  }
}

.legend-item {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  padding: 12px;
  border-radius: 8px;
  box-shadow: var(--shadow-card);
}

.legend-item p {
  margin: 8px 0 0 0;
  font-size: 0.78rem;
  color: var(--color-text-secondary);
  line-height: 1.45;
}

.badge-scored {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}

.badge-active {
  background: var(--color-info-soft);
  color: var(--color-info-text);
  border: 1px solid var(--color-info-border);
}

.badge-esm {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border-strong);
}

.badge-top30 {
  background: var(--color-info-soft);
  color: var(--color-info-text);
  border: 1px solid var(--color-info-border);
}

.badge-podium {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}

.badge-form {
  background: rgba(168, 85, 247, 0.14);
  color: #a855f7;
  border: 1px solid rgba(168, 85, 247, 0.3);
}

.badge-venue {
  background: rgba(20, 184, 166, 0.14);
  color: #0d9488;
  border: 1px solid rgba(20, 184, 166, 0.3);
}

.filter-pills {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.pill-btn {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  padding: 6px 14px;
  border-radius: 9999px;
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--color-text-secondary);
  cursor: pointer;
  transition: all 0.15s;
}

.pill-btn:hover {
  background: var(--color-border);
  color: var(--color-text);
}

.pill-btn.active {
  background: #0284c7;
  border-color: #0284c7;
  color: #ffffff;
}

.search-input {
  padding: 8px 14px;
  border: 1px solid var(--color-border-strong);
  border-radius: 8px;
  font-size: 0.88rem;
  width: 220px;
  background: var(--color-surface);
  color: var(--color-text);
}

.search-input:focus {
  outline: none;
  border-color: var(--color-primary);
}

.table-responsive {
  overflow-x: auto;
  width: 100%;
  -webkit-overflow-scrolling: touch;
}

.predictions-table {
  border-collapse: separate;
  border-spacing: 0;
  font-size: 0.82rem;
}

.sort-indicator {
  display: inline-block;
  margin-left: 4px;
  font-size: 0.72rem;
  color: var(--color-cyan);
  vertical-align: middle;
}

/* TH & TD SPECIFIC ALIGNMENTS AND SIZES */
.th-rank, .td-rank {
  width: 44px;
  text-align: center;
}

.th-athlete, .td-athlete {
  min-width: 170px;
  max-width: 220px;
}

.th-price, .td-price {
  width: 62px;
  text-align: right;
  white-space: nowrap;
}

.price-text-clean {
  font-weight: 700;
  color: var(--color-text);
  font-variant-numeric: tabular-nums;
}

.price-null {
  color: var(--color-text-muted);
  font-weight: 600;
  font-size: 0.85rem;
}

.th-dist, .td-dist {
  width: 100px;
}

.th-pts, .td-pts {
  width: 80px;
  text-align: right;
  white-space: nowrap;
}

.pts-bold {
  color: var(--color-text);
  font-size: 0.9rem;
  font-weight: 700;
}

.pts-unit {
  font-size: 0.7rem;
  color: var(--color-text-muted);
  font-weight: 500;
}

.th-top30, .td-top30 {
  width: 66px;
  text-align: right;
}

.th-chance, .td-chance {
  width: 80px;
}

.th-form, .td-form {
  width: 66px;
  text-align: center;
}

.th-profiles, .td-profiles {
  min-width: 150px;
}

.th-repeat, .td-repeat {
  width: 72px;
}

.th-action, .td-action {
  width: 34px;
  text-align: center;
}

.rank-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 5px;
  font-weight: 800;
  font-size: 0.78rem;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
}

.rank-1 {
  background: #f59e0b;
  color: white;
}

.rank-2 {
  background: #94a3b8;
  color: white;
}

.rank-3 {
  background: #b45309;
  color: white;
}

.athlete-cell {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow: hidden;
}

.mini-flag {
  width: 18px;
  height: 12px;
  border-radius: 2px;
  object-fit: cover;
  flex-shrink: 0;
  box-shadow: 0 1px 2px rgba(0,0,0,0.15);
}

.athlete-link {
  font-weight: 700;
  color: var(--color-text);
  text-decoration: none;
  font-size: 0.82rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.athlete-link:hover {
  color: var(--color-primary);
  text-decoration: underline;
}

.country-tag {
  font-size: 0.68rem;
  font-weight: 600;
  color: var(--color-text-muted);
  background: var(--color-surface-subtle);
  padding: 1px 4px;
  border-radius: 3px;
  flex-shrink: 0;
}

.row-price-tag {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  font-size: 0.72rem;
  font-weight: 800;
  padding: 2px 6px;
  border-radius: 4px;
}

/* DIST BAR */
.dist-container {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 85px;
}

.dist-num {
  font-weight: 700;
  color: var(--color-primary);
  font-size: 0.82rem;
}

.dist-bar-track {
  height: 4px;
  background: var(--color-border);
  border-radius: 9999px;
  overflow: hidden;
}

.dist-bar-fill {
  height: 100%;
  background: var(--color-cyan);
  border-radius: 9999px;
}

.bar-top {
  background: var(--color-primary);
}

.bar-over-hs {
  background: var(--color-success);
}

/* TOP 30 CLEAN TEXT */
.top30-badge {
  display: inline-block;
  font-size: 0.78rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.top30-high {
  color: var(--color-success-text);
}

.top30-med {
  color: var(--color-warning-text);
}

.top30-low {
  color: var(--color-text-muted);
}

/* CHANCE */
.chance-box {
  display: flex;
  align-items: center;
  gap: 6px;
}

.chance-bar {
  width: 36px;
  height: 4px;
  background: var(--color-border);
  border-radius: 9999px;
  overflow: hidden;
  flex-shrink: 0;
}

.chance-fill {
  height: 100%;
  background: #f59e0b;
  border-radius: 9999px;
}

.chance-val {
  font-size: 0.74rem;
  font-weight: 700;
  color: var(--color-warning-text);
  white-space: nowrap;
}

.chance-zero {
  font-size: 0.72rem;
  color: var(--color-text-muted);
}

/* FORM CLEAN TEXT */
.form-pill {
  font-size: 0.76rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.form-high {
  color: var(--color-success-text);
}

.form-med {
  color: var(--color-primary);
}

.form-low {
  color: var(--color-text-muted);
}

/* PROFILES FLEX (stone muted tags) */
.profiles-flex {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 3px;
}

.profile-tag, .badge-item {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 0.67rem;
  font-weight: 600;
  padding: 1px 5px;
  border-radius: 3px;
  cursor: help;
  white-space: nowrap;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
}

.badge-clutch {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border: 1px solid var(--color-danger-border);
}

.badge-choker {
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border-strong);
}

.badge-metronome {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
}

.badge-volatile {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}

.badge-flying {
  background: rgba(192, 38, 211, 0.14);
  color: #c026d3;
  border: 1px solid rgba(192, 38, 211, 0.3);
}

.badge-balanced {
  background: var(--color-info-soft);
  color: var(--color-info-text);
  border: 1px solid var(--color-info-border);
}

.badge-gem {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}

.badge-fc-gem {
  background: var(--color-info-soft);
  color: var(--color-info-text);
  border: 1px solid var(--color-info-border);
  font-weight: 700;
}

/* REPEAT BOX */
.repeat-box {
  display: flex;
  align-items: center;
  gap: 5px;
  cursor: help;
  white-space: nowrap;
}

.repeat-circle {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}

.repeat-num {
  font-weight: 700;
  font-size: 0.78rem;
  color: var(--color-text-secondary);
}

.btn-row-remove {
  background: none;
  border: none;
  color: var(--color-text-muted);
  font-size: 0.85rem;
  cursor: pointer;
  padding: 2px 5px;
  border-radius: 4px;
  line-height: 1;
}

.btn-row-remove:hover {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
}

/* ========================================================
   STYLES: KORYTARZ POGODOWY I DYNAMIKA OKNA ZAWODÓW
   ======================================================== */
.corridor-status-card {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  border-left: 4px solid var(--color-primary);
  border-radius: 8px;
  padding: 12px 18px;
  margin-bottom: 18px;
  box-shadow: var(--shadow-card);
}

.csc-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 16px;
}

.corridor-pill {
  font-size: 0.8rem;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 999px;
  white-space: nowrap;
}
.corridor-pill.risk-high {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border: 1px solid var(--color-danger-border);
}
.corridor-pill.risk-moderate {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}
.corridor-pill.risk-low {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
}

.csc-metrics {
  display: flex;
  align-items: center;
  gap: 14px;
  font-size: 0.82rem;
  color: var(--color-text-secondary);
}
.csc-metrics strong {
  color: var(--color-text);
}

.csc-right {
  font-size: 0.78rem;
  color: var(--color-text-muted);
  max-width: 380px;
  text-align: right;
  line-height: 1.35;
}

.dist-header-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
}

.wind-micro-badge {
  font-size: 0.68rem;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 4px;
  white-space: nowrap;
}
.wind-head {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
}
.wind-tail {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border: 1px solid var(--color-danger-border);
}

@media (max-width: 900px) {
  .corridor-status-card {
    flex-direction: column;
    align-items: flex-start;
  }
  .csc-right {
    text-align: left;
  }
}

/* ========================================================
   STYLES: RANGA ZAWODÓW (LIGA FIS) & SZYBKIE PRESETY
   ======================================================== */
.tier-select {
  font-weight: 600;
  color: var(--color-text);
  border-left: 4px solid #6366f1;
}

.quick-preset-pills {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.pill-quick-btn {
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border-strong);
  color: var(--color-text-secondary);
  font-size: 0.76rem;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: 999px;
  cursor: pointer;
  transition: all 0.15s ease;
}
.pill-quick-btn:hover {
  background: var(--color-border);
  color: var(--color-text);
}
.pill-quick-btn.active {
  background: #0284c7;
  border-color: #0284c7;
  color: #ffffff;
}

.pill-quick-btn.highlight-gold,
.small-preset-btn.highlight-gold {
  background: var(--color-warning-soft);
  border-color: var(--color-warning-border);
  color: var(--color-warning-text);
}
.pill-quick-btn.highlight-gold:hover,
.small-preset-btn.highlight-gold:hover {
  filter: brightness(0.95);
}
.pill-quick-btn.highlight-gold.active,
.small-preset-btn.highlight-gold.active {
  background: #eab308;
  border-color: #ca8a04;
  color: #0b1220;
}

.debutant-pill {
  font-size: 0.62rem;
  font-weight: 800;
  letter-spacing: 0.04em;
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
  padding: 1px 6px;
  border-radius: 4px;
  margin-left: 6px;
  white-space: nowrap;
}

.form-cell-wrapper {
  display: flex;
  align-items: center;
  gap: 5px;
}

.recent-form-tag {
  font-size: 0.68rem;
  font-weight: 700;
  padding: 1px 4px;
  border-radius: 4px;
  white-space: nowrap;
}
.recent-form-tag.trend-up {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
}
.recent-form-tag.trend-down {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border: 1px solid var(--color-danger-border);
}

/* --- BANER NAJBLIŻSZYCH ZAWODÓW (FIS CALENDAR) --- */
.upcoming-comp-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  box-sizing: border-box;
  background: var(--color-surface-subtle);
  border: 1px solid var(--color-border);
  border-left: 4px solid var(--color-primary);
  border-radius: 12px;
  padding: 14px 20px;
  margin-bottom: 24px;
  box-shadow: var(--shadow-card);
  gap: 16px;
  flex-wrap: wrap;
}

.upcoming-comp-left {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.upcoming-badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 0.72rem;
  letter-spacing: 0.05em;
  font-weight: 800;
  color: var(--color-primary);
  text-transform: uppercase;
}

.pulse-indicator {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--color-primary);
  box-shadow: 0 0 0 0 rgba(56, 189, 248, 0.7);
  animation: pulse-blue 2s infinite;
}

@keyframes pulse-blue {
  0% {
    transform: scale(0.95);
    box-shadow: 0 0 0 0 rgba(56, 189, 248, 0.7);
  }
  70% {
    transform: scale(1);
    box-shadow: 0 0 0 8px rgba(56, 189, 248, 0);
  }
  100% {
    transform: scale(0.95);
    box-shadow: 0 0 0 0 rgba(56, 189, 248, 0);
  }
}

.upcoming-info {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px;
  font-size: 0.92rem;
  color: var(--color-text-secondary);
}

.upcoming-event-title strong {
  color: var(--color-text);
  font-size: 1.02rem;
}

.upcoming-hill-spec {
  color: var(--color-text-muted);
  margin-left: 4px;
}

.upcoming-timing {
  color: var(--color-text-secondary);
}

.upcoming-timing strong {
  color: var(--color-primary);
}

.upcoming-comp-actions {
  display: flex;
  align-items: center;
}

.btn-apply-upcoming {
  background: #0284c7;
  color: #ffffff;
  border: 1px solid #0284c7;
  border-radius: 8px;
  padding: 8px 16px;
  font-size: 0.85rem;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.2s ease;
  white-space: nowrap;
}

.btn-apply-upcoming:hover {
  background: #0369a1;
  border-color: #0369a1;
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(2, 132, 199, 0.3);
}

/* ========================================================
   MOBILE UX & STICKY TABLE COLUMNS (PROGNOZY)
   ======================================================== */
.dist-num,
.pts-bold,
.price-badge,
.p-val,
.meta-val {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.mobile-only {
  display: none;
}

@media (max-width: 768px), (max-width: 960px) and (max-height: 520px) {
  .desktop-only {
    display: none !important;
  }
  .mobile-only {
    display: flex;
  }
  .page-hero {
    padding: 20px 14px 30px;
  }
  .hero-title {
    font-size: 1.7rem;
  }
  .hero-desc {
    font-size: 0.9rem;
    margin-bottom: 14px;
  }
  .model-meta-bar {
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    font-size: 0.8rem;
  }
  .meta-divider {
    display: none;
  }
  .container.main-layout {
    padding: 0 8px 36px;
    margin-top: -16px;
  }
  .card-header {
    padding: 14px;
    flex-wrap: wrap;
    gap: 8px;
  }
  .card-body {
    padding: 14px;
  }
  .legend-panel {
    padding: 12px;
  }
  .legend-grid {
    grid-template-columns: 1fr;
  }
  .upcoming-comp-banner {
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
    padding: 14px;
    margin-bottom: 16px;
  }
  .btn-apply-upcoming {
    width: 100%;
    justify-content: center;
  }
  .control-grid {
    gap: 14px;
    margin-bottom: 16px;
  }
  .table-toolbar {
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
    padding: 14px;
  }
  .toolbar-left,
  .toolbar-right {
    width: 100%;
  }
  .title-with-legend {
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }
  .filter-pills {
    flex-wrap: nowrap;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    padding-bottom: 6px;
  }
  .pill-btn {
    flex-shrink: 0;
    font-size: 0.74rem;
    padding: 5px 11px;
  }
  .search-input {
    width: 100%;
    box-sizing: border-box;
    font-size: 0.82rem;
    padding: 7px 10px;
  }

  /* Pasek sortowania i przełącznik Karty / Tabela na mobilce */
  .mobile-pred-controls {
    flex-direction: column;
    gap: 8px;
    padding: 9px 12px;
    background: var(--color-surface-subtle);
    border-top: 1px solid var(--color-border);
    border-bottom: 1px solid var(--color-border);
  }
  .mpc-sort-group {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
  }
  .mpc-sort-group label {
    font-size: 0.72rem;
    font-weight: 700;
    color: var(--color-text-secondary);
    white-space: nowrap;
  }
  .mpc-select {
    flex: 1;
    min-width: 0;
  }
  .mpc-order-btn {
    padding: 5px 9px;
    border: 1px solid var(--color-border-strong);
    border-radius: 6px;
    background: var(--color-surface);
    color: var(--color-primary);
    font-size: 0.74rem;
    font-weight: 700;
    min-height: 34px;
    flex-shrink: 0;
  }
  .mpc-view-switch {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    background: var(--color-border);
    padding: 3px;
    border-radius: 8px;
  }
  .mpc-switch-btn {
    border: none;
    background: transparent;
    color: var(--color-text-secondary);
    padding: 5px 8px;
    border-radius: 6px;
    font-size: 0.75rem;
    font-weight: 700;
    min-height: 32px;
    cursor: pointer;
  }
  .mpc-switch-btn.active {
    background: var(--color-surface);
    color: var(--color-primary);
    box-shadow: var(--shadow-card);
  }

  /* Karty prognoz mobilnych */
  .pred-mobile-list {
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    background: var(--color-bg);
  }
  .pred-m-card {
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: 10px;
    padding: 10px 11px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    box-shadow: var(--shadow-card);
  }
  .pmc-top {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 8px;
  }
  .pmc-identity {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    flex: 1;
  }
  .pmc-name-wrap {
    display: flex;
    flex-direction: column;
    min-width: 0;
    gap: 2px;
  }
  .pmc-name {
    font-size: 0.86rem;
    line-height: 1.25;
  }
  .pmc-sub-tags {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }
  .pmc-debut {
    margin-left: 0;
  }
  .pmc-right-top {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }
  .pmc-remove {
    padding: 4px 7px;
    min-height: 28px;
  }
  .pmc-metrics-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 8px;
    background: var(--color-surface-subtle);
    border: 1px solid var(--color-border);
    border-radius: 8px;
    padding: 8px 10px;
  }
  .pmc-metric {
    display: flex;
    flex-direction: column;
    gap: 2px;
    align-items: flex-start;
  }
  .pmc-m-label {
    font-size: 0.68rem;
    font-weight: 700;
    text-transform: uppercase;
    color: var(--color-text-muted);
    letter-spacing: 0.04em;
  }
  .pmc-dist-val {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }
  .pmc-footer {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 4px;
    border-top: 1px solid var(--color-border-subtle);
  }
  .pmc-form-stab {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
    font-size: 0.78rem;
  }
  .pmc-mini-label {
    color: var(--color-text-muted);
    font-weight: 600;
    font-size: 0.74rem;
  }
  .pmc-sep {
    color: var(--color-border-strong);
  }

  /* Zamrożone kolumny w trybie Tabela na mobilce (100% nieprzezroczyste tło bez prześwitywania) */
  .predictions-table th,
  .predictions-table td {
    position: relative;
    z-index: 1;
  }
  .predictions-table th.th-rank,
  .predictions-table td.td-rank {
    position: sticky;
    left: 0;
    z-index: 20;
    background-color: var(--table-sticky-bg);
    width: 40px;
    min-width: 40px;
    max-width: 40px;
    box-sizing: border-box;
    padding: 6px 4px;
  }
  .predictions-table th.th-rank {
    z-index: 30;
    background-color: var(--table-head-bg);
  }
  .predictions-table th.th-athlete,
  .predictions-table td.td-athlete {
    position: sticky;
    left: 40px;
    z-index: 20;
    background-color: var(--table-sticky-bg);
    min-width: 146px;
    max-width: 168px;
    box-sizing: border-box;
    box-shadow: var(--table-sticky-shadow);
    border-right: 1px solid var(--table-row-border);
  }
  .predictions-table th.th-athlete {
    z-index: 30;
    background-color: var(--table-head-bg);
  }
  .predictions-table tbody tr:nth-child(even) td.td-rank,
  .predictions-table tbody tr:nth-child(even) td.td-athlete {
    background-color: var(--table-sticky-zebra-bg);
  }
  .predictions-table tbody tr:hover td.td-rank,
  .predictions-table tbody tr:hover td.td-athlete {
    background-color: var(--table-sticky-hover-bg);
  }
}

@media (max-width: 600px) {
  .form-row {
    flex-direction: column;
    gap: 10px;
  }
  .sliders-row {
    grid-template-columns: 1fr !important;
  }
  .manager-presets {
    display: flex;
    overflow-x: auto;
    flex-wrap: nowrap;
    padding-bottom: 6px;
  }
  .small-preset-btn {
    flex-shrink: 0;
  }
}

/* NOWE STYLE: HERO META TOGGLE, KALENDARZ MODAL, ZWIJANA POGODA, KOMPAKTOWA LISTA MOBILNA */
.hero-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 16px;
}

.hero-top-row .hero-badge {
  margin-bottom: 0;
}

.pred-mode-switch {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  border-radius: 9999px;
  background: rgba(15, 23, 42, 0.48);
  border: 1px solid rgba(255, 255, 255, 0.18);
  backdrop-filter: blur(8px);
  max-width: 100%;
  box-sizing: border-box;
}

.pred-mode-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: none;
  background: transparent;
  color: rgba(255, 255, 255, 0.78);
  font-size: 0.8rem;
  font-weight: 700;
  padding: 6px 13px;
  border-radius: 9999px;
  cursor: pointer;
  white-space: nowrap;
  min-width: 0;
  transition: background-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
}

.pred-mode-btn:hover {
  color: #ffffff;
}

.pred-mode-btn.active {
  background: var(--color-surface);
  color: var(--color-text);
  box-shadow: var(--shadow-sm);
}

.pred-mode-beta {
  font-size: 0.62rem;
  font-weight: 800;
  letter-spacing: 0.05em;
  padding: 1px 5px;
  border-radius: 999px;
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
  flex-shrink: 0;
}

@media (max-width: 560px) {
  .pred-mode-switch {
    padding: 4px 5px;
    gap: 4px;
  }
  .pred-mode-btn {
    font-size: 0.72rem;
    padding: 6px 10px;
    gap: 5px;
  }
  .pred-mode-beta {
    font-size: 0.56rem;
    padding: 1px 4px;
  }
}

@media (max-width: 420px) {
  .pred-mode-switch {
    width: 100%;
    flex-wrap: wrap;
    border-radius: 14px;
    padding: 5px;
  }
  .pred-mode-btn {
    flex: 1 1 auto;
    padding: 6px 10px;
  }
}

.hero-meta-toggle-row {
  margin-top: 8px;
}

.hero-details-btn {
  background: rgba(255, 255, 255, 0.14);
  border: 1px solid rgba(255, 255, 255, 0.28);
  color: #e0f2fe;
  font-size: 0.78rem;
  font-weight: 700;
  padding: 5px 12px;
  border-radius: 999px;
  cursor: pointer;
}

.setup-header-wrap,
.weather-header-wrap {
  flex-wrap: wrap;
  gap: 8px;
}

.setup-header-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.btn-cal-picker {
  border: 1px solid var(--color-info-border);
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-size: 0.78rem;
  font-weight: 700;
  padding: 5px 10px;
  border-radius: 7px;
  cursor: pointer;
}

.weather-title-col {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.weather-mini-summary {
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--color-primary);
  font-variant-numeric: tabular-nums;
}

.weather-header-btns {
  display: flex;
  align-items: center;
  gap: 6px;
}

.weather-collapse-btn {
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  font-size: 0.76rem;
  font-weight: 700;
  padding: 5px 10px;
  border-radius: 7px;
  cursor: pointer;
}

.weather-collapsible-content {
  margin-bottom: 12px;
}

.mpc-fs-btn {
  width: 100%;
  border: 1px solid var(--color-info-border);
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-size: 0.74rem;
  font-weight: 700;
  padding: 6px 10px;
  border-radius: 7px;
  cursor: pointer;
}

.pml-col-head {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) 70px 68px;
  gap: 6px;
  padding: 4px 10px;
  font-size: 0.65rem;
  font-weight: 800;
  text-transform: uppercase;
  color: var(--color-text-muted);
}

.pml-h-right {
  text-align: right;
}

.pmc-compact-row {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) 70px 68px;
  align-items: center;
  gap: 6px;
}

.pmc-compact-ident {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.pmc-compact-ident .pmc-name {
  font-size: 0.8rem;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pmc-compact-chances,
.pmc-compact-dist {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  font-variant-numeric: tabular-nums;
}

.pmc-pod-sub,
.pmc-pts-sub {
  font-size: 0.67rem;
  color: var(--color-text-muted);
  font-weight: 600;
}

.pmc-compact-dist strong {
  font-size: 0.8rem;
  color: var(--color-text);
}

.pmc-expanded-details {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding-top: 7px;
  border-top: 1px dashed var(--color-border-strong);
}

.pmc-exp-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}

.pred-table-fullscreen {
  position: fixed;
  inset: 0;
  z-index: 10500;
  background: var(--color-surface);
  overflow: auto;
}

.pred-fs-bar {
  position: sticky;
  top: 0;
  left: 0;
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  background: #0f172a;
  color: #ffffff;
  font-size: 0.8rem;
}

.btn-pred-fs-close {
  border: 1px solid rgba(255, 255, 255, 0.35);
  background: rgba(255, 255, 255, 0.14);
  color: #ffffff;
  border-radius: 6px;
  padding: 4px 10px;
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
}

/* MODAL KALENDARZA */
.cal-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 11000;
  background: rgba(15, 23, 42, 0.65);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.cal-modal {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 14px;
  width: 100%;
  max-width: 540px;
  max-height: 82vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: var(--shadow-elevated);
}

.cal-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid var(--color-border);
}

.cal-modal-header h3 {
  margin: 0;
  font-size: 1rem;
  color: var(--color-text);
}

.cal-close-btn {
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  width: 30px;
  height: 30px;
  border-radius: 8px;
  font-weight: 700;
  cursor: pointer;
}

.cal-modal-filters {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  padding: 10px 16px;
  background: var(--color-surface-subtle);
  border-bottom: 1px solid var(--color-border);
}

.cal-modal-body {
  overflow-y: auto;
  padding: 12px 16px;
}

.cal-status-box {
  text-align: center;
  padding: 24px 12px;
  color: var(--color-text-muted);
  font-size: 0.88rem;
}

.cal-status-box.error {
  color: var(--color-danger-text);
}

.cal-events-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.cal-event-item {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: 10px;
  background: var(--color-surface);
  color: var(--color-text);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.cal-event-item:hover {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
}

.cal-event-item.cal-cancelled {
  opacity: 0.65;
}

.cal-ev-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.cal-ev-place {
  display: block;
  font-size: 0.9rem;
  color: var(--color-text);
}

.cal-ev-date {
  display: block;
  font-size: 0.76rem;
  color: var(--color-text-muted);
}

.cal-ev-status {
  font-size: 0.7rem;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 999px;
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
  white-space: nowrap;
}

.cal-ev-status.st-completed {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border: 1px solid var(--color-success-border);
}

.cal-ev-status.st-in_progress {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}

.cal-ev-status.st-upcoming {
  background: var(--color-info-soft);
  color: var(--color-info-text);
  border: 1px solid var(--color-info-border);
}

.cal-ev-status.st-cancelled {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
  border: 1px solid var(--color-danger-border);
}

/* REKOMENDACJE PUCHARU ŚWIATA */
.wc-rec-section {
  margin-bottom: 18px;
}

.wc-rec-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 14px;
  margin-bottom: 10px;
}

.wc-rec-title {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 800;
  color: var(--color-text);
  letter-spacing: -0.01em;
}

.wc-rec-sub {
  font-size: 0.78rem;
  color: var(--color-text-secondary);
}

.wc-rec-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(235px, 1fr));
  gap: 12px;
}

.wc-rec-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  text-align: left;
  width: 100%;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  box-shadow: var(--shadow-sm);
  cursor: pointer;
  color: var(--color-text);
  font-family: inherit;
  transition: transform 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
}

.wc-rec-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-md);
}

.wc-rec-card:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.wc-rec-card.tone-safe {
  border-top: 3px solid var(--color-success-border);
}

.wc-rec-card.tone-value {
  border-top: 3px solid var(--color-info-border);
}

.wc-rec-card.tone-gem {
  border-top: 3px solid var(--color-primary);
}

.wc-rec-card.tone-risk {
  border-top: 3px solid var(--color-warning-border);
}

.wc-rec-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.wc-rec-badge {
  font-size: 0.72rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--color-border);
  background: var(--color-surface-subtle);
  color: var(--color-text-secondary);
}

.tone-safe .wc-rec-badge {
  background: var(--color-success-soft);
  color: var(--color-success-text);
  border-color: var(--color-success-border);
}

.tone-value .wc-rec-badge {
  background: var(--color-info-soft);
  color: var(--color-info-text);
  border-color: var(--color-info-border);
}

.tone-gem .wc-rec-badge {
  background: var(--color-primary-soft);
  color: var(--color-primary);
  border-color: var(--color-info-border);
}

.tone-risk .wc-rec-badge {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border-color: var(--color-warning-border);
}

.wc-rec-extra {
  font-size: 0.7rem;
  font-weight: 800;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  border: 1px solid var(--color-warning-border);
}

.wc-rec-body {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.wc-rec-athlete {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.wc-rec-name {
  font-size: 0.92rem;
  font-weight: 700;
  color: var(--color-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.wc-rec-metric {
  font-size: 0.92rem;
  font-weight: 800;
  color: var(--color-text);
  white-space: nowrap;
  flex-shrink: 0;
}

.tone-risk .wc-rec-metric {
  color: var(--color-warning-text);
  font-size: 0.78rem;
}

.wc-rec-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 0.76rem;
  color: var(--color-text-secondary);
}

.wc-rec-jump {
  font-weight: 700;
  color: var(--color-primary);
  opacity: 0.8;
}

.row-rec-highlight {
  animation: recPulseHighlight 2.6s ease-out;
  box-shadow: inset 0 0 0 2px var(--color-primary);
}

@keyframes recPulseHighlight {
  0%, 35% {
    background-color: var(--color-info-soft);
  }
  100% {
    background-color: transparent;
  }
}

@media (max-width: 960px) {
  .wc-rec-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 560px) {
  .wc-rec-grid {
    grid-template-columns: 1fr;
    gap: 8px;
  }
  .wc-rec-card {
    padding: 10px 12px;
    gap: 6px;
  }
}

@media (max-width: 768px), (max-width: 960px) and (max-height: 520px) {
  .run-prediction-btn {
    font-size: 0.9rem;
    padding: 12px;
  }
  .pred-m-card {
    padding: 8px 10px !important;
    gap: 6px !important;
  }
  .rwb-txt {
    display: none;
  }
  .mobile-desktop-hint {
    background: var(--color-info-soft);
    color: var(--color-info-text);
    border: 1px solid var(--color-info-border);
    border-radius: 8px;
    padding: 8px 11px;
    margin: 8px 10px 2px;
    font-size: 0.76rem;
    font-weight: 600;
    line-height: 1.35;
  }
}
</style>
