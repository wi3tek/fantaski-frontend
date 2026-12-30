import { ref, computed, type Ref } from 'vue'
import { api, clearApiCache } from '@/api/client'
import { useAuth } from '@/stores/auth'
import { useI18n } from '@/i18n'
import { useFeedback } from '@/composables/useFeedback'
import { clearSquadCache } from '@/composables/useSquadCache'

export const ATHLETE_PACKAGES_STORAGE_KEY = 'fantaski_athlete_packages'
export const ESM_SCOPE_STORAGE_KEY = 'fantaski_esm_squad_scope'

export interface AthletePackage {
  id: string
  name: string
  athletes: string[] // Lista nazwisk zawodników (agnostyczna do konkursu)
}

export interface EsmPlayer {
  esm_id?: string | null
  esm_fullname?: string | null
  fis_code?: number | string | null
  fis_name?: string | null
  country?: string | null
  price?: number | null
  is_captain?: boolean
  group?: number
}

export interface EsmTeam {
  team_id: string
  team_name?: string | null
  league_id?: string | null
  value?: number | null
  income?: number | null
  total_points?: number | null
  starters: EsmPlayer[]
  bench: EsmPlayer[]
  all_players: EsmPlayer[]
  synced_at?: string | null
}

export interface EsmFriendTeam extends EsmTeam {
  id: string
  display_name: string
  source?: string
}

export interface EsmStatusResponse {
  connected: boolean
  has_token: boolean
  token_email?: string | null
  league_id: string
  team_id?: string | null
  my_team?: EsmTeam | null
  friends: EsmFriendTeam[]
  last_synced_at?: string | null
}

export interface ComparisonSquadCard {
  id: string
  name: string
  badge: string
  athletes: string[]
  removable: boolean
}

export interface UseAthletePackagesOptions {
  /** Reaktywna lista wyników sesji / LIVE / weekendu */
  results: Ref<any[]>
  /** Opcjonalny ekstraktor punktów z wiersza wyników (domyślnie competition_points) */
  getPointsFromRow?: (row: any) => number
  /** Maksymalna liczba zaznaczonych skoczków (domyślnie 8) */
  maxSelected?: number
}

export const normalizeAthName = (name?: string | null): string =>
  (name || '').trim().replace(/\s+/g, ' ').toUpperCase()

export function useAthletePackages(options: UseAthletePackagesOptions) {
  const auth = useAuth()
  const { t, formatJumpersCount } = useI18n()
  const { showToast } = useFeedback()

  const maxSelected = options.maxSelected ?? 8
  const extractPoints =
    options.getPointsFromRow ?? ((row: any) => Number(row?.competition_points) || 0)

  const selectedAthletes = ref<string[]>([])
  const newPackageName = ref('')
  const editingPackageId = ref<string | null>(null)
  const editingPackageName = ref('')
  const savedPackages = ref<AthletePackage[]>([])
  const showPackageDrawer = ref(false)
  const justSavedPackageId = ref<string | null>(null)
  const pricesMap = ref<Record<string, number>>({})

  const savedScope =
    typeof window !== 'undefined' ? localStorage.getItem(ESM_SCOPE_STORAGE_KEY) : null
  const esmStatus = ref<EsmStatusResponse | null>(null)
  const esmSquadScope = ref<'starters' | 'all'>(savedScope === 'all' ? 'all' : 'starters')
  // Domyślnie po wejściu na widok NIE podświetlamy składu ESM w tabeli.
  // Aktywuje się opcjonalnie z pływającego menu porównywarki (toggle lub wybór własnego składu ESM).
  const showEsmHighlight = ref(false)
  const isSyncingEsmInline = ref(false)
  const esmActionMessage = ref('')
  let esmMessageTimer: ReturnType<typeof setTimeout> | null = null
  let justSavedTimer: ReturnType<typeof setTimeout> | null = null

  const clearEsmMessageTimer = () => {
    if (esmMessageTimer) {
      clearTimeout(esmMessageTimer)
      esmMessageTimer = null
    }
  }

  const clearJustSavedTimer = () => {
    if (justSavedTimer) {
      clearTimeout(justSavedTimer)
      justSavedTimer = null
    }
  }

  const markJustSaved = (id: string) => {
    clearJustSavedTimer()
    justSavedPackageId.value = id
    justSavedTimer = setTimeout(() => {
      justSavedPackageId.value = null
      justSavedTimer = null
    }, 4500)
  }

  const fetchPrices = async () => {
    if (!auth.hasEsm.value) {
      pricesMap.value = {}
      return
    }
    try {
      const data: { name: string; fis_code: number; price: number }[] = await api.get(
        '/stats/athletes/with-prices',
        { cacheTtlMs: 60000 },
      )
      const map: Record<string, number> = {}
      for (const item of data) {
        if (item.fis_code != null) map[String(item.fis_code)] = item.price
        if (item.name) map[item.name.toLowerCase().trim()] = item.price
      }
      pricesMap.value = map
    } catch {
      // cichy fallback offline
    }
  }

  const getAthletePrice = (athlete: any): number | null => {
    if (athlete?.price != null) return Number(athlete.price)
    if (athlete?.fis_code != null && pricesMap.value[String(athlete.fis_code)] !== undefined) {
      return pricesMap.value[String(athlete.fis_code)] ?? null
    }
    const cleanName = athlete?.name?.toLowerCase().trim()
    if (cleanName && pricesMap.value[cleanName] !== undefined) {
      return pricesMap.value[cleanName] ?? null
    }
    return null
  }

  const resultPriceByName = computed<Record<string, number>>(() => {
    const map: Record<string, number> = {}
    for (const r of options.results.value || []) {
      if (r?.name && r?.price != null) {
        map[r.name.toLowerCase().trim()] = Number(r.price)
      }
    }
    return map
  })

  const getAthletePriceByName = (name: string): number | null => {
    if (!name) return null
    const cleanName = name.toLowerCase().trim()
    if (pricesMap.value[cleanName] !== undefined) return pricesMap.value[cleanName] ?? null
    return resultPriceByName.value[cleanName] ?? null
  }

  const calcPackagePrice = (athleteNames: string[]): number => {
    return athleteNames.reduce((acc, name) => {
      const p = getAthletePriceByName(name)
      return acc + (p || 0)
    }, 0)
  }

  const currentSelectionPrice = computed(() => calcPackagePrice(selectedAthletes.value))

  const loadPackagesFromStorage = () => {
    try {
      const raw = localStorage.getItem(ATHLETE_PACKAGES_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) {
          savedPackages.value = parsed
        }
      }
    } catch (e) {
      console.error('Błąd odczytu pakietów z localStorage:', e)
    }
  }

  const savePackagesToStorage = () => {
    try {
      localStorage.setItem(ATHLETE_PACKAGES_STORAGE_KEY, JSON.stringify(savedPackages.value))
    } catch (e) {
      console.error('Błąd zapisu pakietów do localStorage:', e)
    }
  }

  // Mapowanie punktów dla bieżącego zestawu wyników { [NAME]: pts }
  const sessionPointsMap = computed<Record<string, number>>(() => {
    const map: Record<string, number> = {}
    for (const r of options.results.value || []) {
      if (r?.name) {
        map[r.name.trim().toUpperCase()] = extractPoints(r)
      }
    }
    return map
  })

  const getAthletePts = (name: string): number => {
    if (!name) return 0
    return sessionPointsMap.value[name.trim().toUpperCase()] || 0
  }

  const calcPackagePoints = (athleteNames: string[]): number => {
    const sum = athleteNames.reduce((acc, name) => acc + getAthletePts(name), 0)
    return Math.round(sum * 100) / 100
  }

  const currentSelectionPoints = computed(() => calcPackagePoints(selectedAthletes.value))

  const toggleAthlete = (name: string) => {
    if (!name) return
    const idx = selectedAthletes.value.indexOf(name)
    if (idx !== -1) {
      selectedAthletes.value.splice(idx, 1)
    } else {
      if (selectedAthletes.value.length >= maxSelected) {
        showToast(t('sessionDetail.max8Alert'), 'info')
        return
      }
      selectedAthletes.value.push(name)
    }
  }

  const isAthleteSelected = (name: string): boolean => {
    return selectedAthletes.value.includes(name)
  }

  const clearSelection = () => {
    selectedAthletes.value = []
    showEsmHighlight.value = false
  }

  const customSavedPackages = computed(() =>
    auth.isPro.value ? savedPackages.value.filter((p) => !String(p.id).startsWith('esm_')) : [],
  )

  const saveCurrentPackage = () => {
    if (!auth.isPro.value) return
    if (selectedAthletes.value.length === 0) {
      showToast(t('sessionDetail.selectOneAlert'), 'info')
      return
    }

    const customCount = customSavedPackages.value.length
    const name =
      newPackageName.value.trim() ||
      `${t('sessionDetail.defaultPkgName', { n: customCount + 1 })} (${formatJumpersCount(selectedAthletes.value.length)})`

    const newPkg: AthletePackage = {
      id: 'pkg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      name,
      athletes: [...selectedAthletes.value],
    }

    savedPackages.value.push(newPkg)
    savePackagesToStorage()
    newPackageName.value = ''
    showPackageDrawer.value = true
    markJustSaved(newPkg.id)
    showToast(t('sessionDetail.pkgSavedToast', { name }), 'success')
  }

  const applyPackageToSelection = (athletes: string[], squadId?: string) => {
    selectedAthletes.value = [...athletes.slice(0, maxSelected)]
    if (squadId && squadId.startsWith('esm_my_')) {
      showEsmHighlight.value = true
    }
  }

  const removeSquadFromSelection = (athletes: string[], squadId?: string) => {
    const toRemove = new Set(athletes.map((name) => normalizeAthName(name)).filter(Boolean))
    if (toRemove.size > 0) {
      selectedAthletes.value = selectedAthletes.value.filter(
        (name) => !toRemove.has(normalizeAthName(name)),
      )
    }
    if (squadId && squadId.startsWith('esm_my_')) {
      showEsmHighlight.value = false
    }
  }

  const isSquadApplied = (athletes: string[]): boolean => {
    const normalizedSquad = Array.from(
      new Set(athletes.map((name) => normalizeAthName(name)).filter(Boolean)),
    )
    if (normalizedSquad.length === 0) return false
    const selectedSet = new Set(selectedAthletes.value.map((name) => normalizeAthName(name)))
    return normalizedSquad.every((name) => selectedSet.has(name))
  }

  const toggleEsmHighlight = () => {
    showEsmHighlight.value = !showEsmHighlight.value
  }

  const startEditPackage = (pkg: { id: string; name: string; athletes: string[] }) => {
    if (!auth.isPro.value) return
    editingPackageId.value = pkg.id
    editingPackageName.value = pkg.name
    selectedAthletes.value = [...pkg.athletes.slice(0, maxSelected)]
    showPackageDrawer.value = true
  }

  const cancelEditPackage = () => {
    editingPackageId.value = null
    editingPackageName.value = ''
  }

  const saveEditedPackage = () => {
    if (!auth.isPro.value || !editingPackageId.value) return
    if (selectedAthletes.value.length === 0) {
      showToast(t('sessionDetail.selectOneAlert'), 'info')
      return
    }
    const idx = savedPackages.value.findIndex((p) => p.id === editingPackageId.value)
    if (idx !== -1) {
      const current = savedPackages.value[idx]!
      savedPackages.value[idx] = {
        ...current,
        name: editingPackageName.value.trim() || current.name,
        athletes: [...selectedAthletes.value],
      }
      savePackagesToStorage()
      markJustSaved(current.id)
      showToast(t('sessionDetail.pkgUpdatedToast'), 'success')
    }
    editingPackageId.value = null
    editingPackageName.value = ''
    showPackageDrawer.value = true
  }

  const deletePackage = (id: string) => {
    if (!auth.isPro.value) return
    const target = savedPackages.value.find((p) => p.id === id)
    if (!target) return
    savedPackages.value = savedPackages.value.filter((p) => p.id !== id)
    if (editingPackageId.value === id) {
      editingPackageId.value = null
      editingPackageName.value = ''
    }
    if (justSavedPackageId.value === id) {
      justSavedPackageId.value = null
      clearJustSavedTimer()
    }
    savePackagesToStorage()
    showToast(t('sessionDetail.pkgDeletedToast', { name: target.name }), 'info')
  }

  // --- Integracja z esmManager ---
  const resolveEsmPlayerNameInSession = (player: EsmPlayer): string | null => {
    const results = options.results.value || []
    if (player.fis_code != null) {
      const byCode = results.find(
        (r: any) => r.fis_code != null && Number(r.fis_code) === Number(player.fis_code),
      )
      if (byCode?.name) return byCode.name
    }
    const candNames = [player.fis_name, player.esm_fullname]
      .filter(Boolean)
      .map((n) => normalizeAthName(n))
    if (candNames.length > 0) {
      const byName = results.find((r: any) => candNames.includes(normalizeAthName(r.name)))
      if (byName?.name) return byName.name
    }
    return player.fis_name || player.esm_fullname || null
  }

  const getTeamPlayersForScope = (
    team: EsmTeam,
    scope: 'starters' | 'all' = esmSquadScope.value,
  ): EsmPlayer[] => {
    if (scope === 'starters') {
      return Array.isArray(team.starters) && team.starters.length > 0
        ? team.starters
        : (team.all_players || []).slice(0, 4)
    }
    if (Array.isArray(team.all_players) && team.all_players.length > 0) {
      return team.all_players
    }
    return [...(team.starters || []), ...(team.bench || [])]
  }

  const resolveTeamAthleteNames = (
    team: EsmTeam,
    scope: 'starters' | 'all' = esmSquadScope.value,
  ): string[] => {
    const players = getTeamPlayersForScope(team, scope)
    const resolved = players
      .map((p) => resolveEsmPlayerNameInSession(p))
      .filter((name): name is string => Boolean(name))
    return Array.from(new Set(resolved)).slice(0, maxSelected)
  }

  const esmStarterLookup = computed(() => {
    const codes = new Set<number>()
    const names = new Set<string>()
    for (const p of esmStatus.value?.my_team?.starters || []) {
      if (p.fis_code != null) codes.add(Number(p.fis_code))
      if (p.fis_name) names.add(normalizeAthName(p.fis_name))
      if (p.esm_fullname) names.add(normalizeAthName(p.esm_fullname))
    }
    return { codes, names }
  })

  const esmBenchLookup = computed(() => {
    const codes = new Set<number>()
    const names = new Set<string>()
    for (const p of esmStatus.value?.my_team?.bench || []) {
      if (p.fis_code != null) codes.add(Number(p.fis_code))
      if (p.fis_name) names.add(normalizeAthName(p.fis_name))
      if (p.esm_fullname) names.add(normalizeAthName(p.esm_fullname))
    }
    return { codes, names }
  })

  const isEsmStarterRaw = (athlete: any): boolean => {
    if (athlete?.fis_code != null && esmStarterLookup.value.codes.has(Number(athlete.fis_code))) {
      return true
    }
    return esmStarterLookup.value.names.has(normalizeAthName(athlete?.name))
  }

  const isEsmBenchRaw = (athlete: any): boolean => {
    if (isEsmStarterRaw(athlete)) return false
    if (athlete?.fis_code != null && esmBenchLookup.value.codes.has(Number(athlete.fis_code))) {
      return true
    }
    return esmBenchLookup.value.names.has(normalizeAthName(athlete?.name))
  }

  const isEsmStarter = (athlete: any): boolean => {
    if (!showEsmHighlight.value) return false
    return isEsmStarterRaw(athlete)
  }

  const isEsmBench = (athlete: any): boolean => {
    if (!showEsmHighlight.value) return false
    return isEsmBenchRaw(athlete)
  }

  const setEsmSquadScope = (scope: 'starters' | 'all') => {
    esmSquadScope.value = scope
    try {
      localStorage.setItem(ESM_SCOPE_STORAGE_KEY, scope)
    } catch {
      // ignore storage errors
    }
  }

  const hasEsmTeams = computed(() =>
    Boolean(
      auth.hasEsm.value &&
        (esmStatus.value?.my_team ||
          (esmStatus.value?.friends || []).some((f) => f.all_players?.length || f.starters?.length)),
    ),
  )

  const allComparisonSquads = computed<ComparisonSquadCard[]>(() => {
    const cards: ComparisonSquadCard[] = []

    if (esmStatus.value?.my_team) {
      const myAth = resolveTeamAthleteNames(esmStatus.value.my_team, esmSquadScope.value)
      if (myAth.length > 0) {
        cards.push({
          id: `esm_my_${esmStatus.value.my_team.team_id}`,
          name: esmStatus.value.my_team.team_name || t('sessionDetail.myEsmFallback'),
          badge: t('sessionDetail.badgeMyEsm'),
          athletes: myAth,
          removable: false,
        })
      }
    }

    for (const fr of esmStatus.value?.friends || []) {
      const fAth = resolveTeamAthleteNames(fr, esmSquadScope.value)
      if (fAth.length > 0) {
        cards.push({
          id: `esm_friend_${fr.team_id || fr.id}`,
          name: fr.display_name || fr.team_name || t('sessionDetail.friendFallback'),
          badge: t('sessionDetail.badgeFriend'),
          athletes: fAth,
          removable: false,
        })
      }
    }

    for (const pkg of customSavedPackages.value) {
      cards.push({
        id: pkg.id,
        name: pkg.name,
        badge: t('sessionDetail.badgeCustom'),
        athletes: pkg.athletes,
        removable: true,
      })
    }

    return cards
  })

  const bestPackagePoints = computed(() => {
    if (allComparisonSquads.value.length === 0) return 0
    return Math.max(...allComparisonSquads.value.map((s) => calcPackagePoints(s.athletes)))
  })

  const fetchEsmStatus = async () => {
    if (!auth.isAuthenticated.value || !auth.hasEsm.value) {
      esmStatus.value = null
      return
    }
    try {
      esmStatus.value = await api.get('/esm/status')
    } catch {
      // Brak połączenia ESM – widok działa normalnie
    }
  }

  const syncEsmInline = async () => {
    if (!auth.isAuthenticated.value || isSyncingEsmInline.value) return
    isSyncingEsmInline.value = true
    esmActionMessage.value = ''
    clearEsmMessageTimer()
    try {
      const res = await api.post('/esm/sync', {})
      esmStatus.value = res
      clearApiCache('/esm/')
      clearSquadCache()
      esmActionMessage.value = t('sessionDetail.okEsmSync')
      esmMessageTimer = setTimeout(() => {
        esmActionMessage.value = ''
      }, 3500)
    } catch (e: any) {
      esmActionMessage.value = e?.message || t('sessionDetail.errEsmSync')
    } finally {
      isSyncingEsmInline.value = false
    }
  }

  const initPackages = () => {
    loadPackagesFromStorage()
    fetchPrices()
    fetchEsmStatus()
  }

  const cleanupPackages = () => {
    clearEsmMessageTimer()
    clearJustSavedTimer()
  }

  return {
    // constants
    STORAGE_KEY: ATHLETE_PACKAGES_STORAGE_KEY,
    ESM_SCOPE_STORAGE_KEY,
    // state
    selectedAthletes,
    newPackageName,
    editingPackageId,
    editingPackageName,
    savedPackages,
    showPackageDrawer,
    justSavedPackageId,
    pricesMap,
    esmStatus,
    esmSquadScope,
    showEsmHighlight,
    isSyncingEsmInline,
    esmActionMessage,
    // computed
    currentSelectionPrice,
    currentSelectionPoints,
    sessionPointsMap,
    bestPackagePoints,
    customSavedPackages,
    hasEsmTeams,
    allComparisonSquads,
    // helpers
    fetchPrices,
    getAthletePrice,
    getAthletePriceByName,
    calcPackagePrice,
    getAthletePts,
    calcPackagePoints,
    loadPackagesFromStorage,
    savePackagesToStorage,
    toggleAthlete,
    isAthleteSelected,
    clearSelection,
    saveCurrentPackage,
    applyPackageToSelection,
    removeSquadFromSelection,
    isSquadApplied,
    startEditPackage,
    cancelEditPackage,
    saveEditedPackage,
    deletePackage,
    isEsmStarter,
    isEsmBench,
    toggleEsmHighlight,
    setEsmSquadScope,
    fetchEsmStatus,
    syncEsmInline,
    initPackages,
    cleanupPackages,
  }
}
