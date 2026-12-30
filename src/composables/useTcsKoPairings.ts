import { computed, ref, watch, type Ref } from 'vue'
import { api } from '@/api/client'
import { useAuth } from '@/stores/auth'

export interface TcsKoJumper {
  qua_rank: number
  ko_seed?: number
  bib?: number | null
  fis_code: number | null
  name: string
  country: string
  qua_points: number | null
  qua_distance: number | null
  price: number | null
  recent_ranks: Array<number | string | null>
}

export interface TcsKoPair {
  pair_no: number
  seed_no: number
  challenger: TcsKoJumper
  favorite: TcsKoJumper
  qua_pts_gap: number | null
  is_close_duel: boolean
  lucky_loser_watch: boolean
}

export interface TcsKoPairingsResponse {
  ready: boolean
  place: string
  country?: string
  qua_session_id?: string
  qua_date?: string
  source?: 'official_startlist' | 'qua_calculated'
  startlist_url?: string | null
  message?: string
  pairs: TcsKoPair[]
}

export interface TcsKoPairLookup {
  pair: TcsKoPair
  pairNumber: number
  self: TcsKoJumper
  opponent: TcsKoJumper
  selfRole: 'challenger' | 'favorite'
}

export interface TcsKoContext {
  place?: string | null
  country?: string | null
  date?: string | null
  season?: string | number | null
  eventId?: string | null
  categoryCode?: string | null
  sessionType?: string | null
  roundCode?: string | null
  compType?: string | null
  title?: string | null
  gender?: string | null
  isTeam?: boolean
  isTcsKo?: boolean
  tournamentTag?: string | null
}

export interface KoAthleteIdentity {
  fis_code?: number | string | null
  name?: string | null
}

const TCS_VENUES = new Set([
  'oberstdorf',
  'garmisch-partenkirchen',
  'garmisch partenkirchen',
  'innsbruck',
  'bischofshofen',
])

export function normalizeKoName(name?: string | null): string {
  if (!name) return ''
  return String(name)
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .replace(/ø/g, 'o')
    .replace(/Ø/g, 'O')
    .replace(/æ/g, 'ae')
    .replace(/Æ/g, 'AE')
    .replace(/ß/g, 'ss')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

function sortedTokensKoName(normName: string): string {
  if (!normName) return ''
  const parts = normName.split(' ').filter(Boolean)
  if (parts.length <= 1) return normName
  return [...parts].sort().join(' ')
}

export function normalizeFisCode(raw?: number | string | null): string | null {
  if (raw === null || raw === undefined || raw === '') return null
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0) return null
  return String(Math.trunc(n))
}

export function isTcsKoCandidate(ctx?: TcsKoContext | null): boolean {
  if (!ctx) return false

  const st = String(ctx.sessionType || '').trim().toUpperCase()
  if (st === 'QUA' || st === 'QUALIFICATION') return false

  const rc = String(ctx.roundCode || '').trim().toLowerCase()
  if (rc === 'q' || rc === 'q1' || rc === 'qua' || rc === 'qualification') return false

  const cat = String(ctx.categoryCode || '').trim().toUpperCase()
  if (cat && cat !== 'WC') return false

  if (ctx.isTeam) return false

  const compType = String(ctx.compType || '').trim().toUpperCase()
  if (['TEAM', 'MIXED', 'MIXED_TEAM', 'SUPER_TEAM'].includes(compType)) return false

  const gender = String(ctx.gender || '').trim().toUpperCase()
  if (['L', 'W', 'F', 'WOMEN', 'LADIES'].includes(gender)) return false

  const titleLow = String(ctx.title || '').trim().toLowerCase()
  if (/team|mixed|duet|drużyn|two nights|ladies|women/.test(titleLow)) return false

  if (ctx.isTcsKo) return true

  const tourTag = String(ctx.tournamentTag || '').trim().toUpperCase()
  if (tourTag && tourTag !== 'TCS') return false

  const placeNorm = String(ctx.place || '').trim().toLowerCase()
  if (!TCS_VENUES.has(placeNorm)) return false

  const dateIso = String(ctx.date || '').trim().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
    return tourTag === 'TCS'
  }

  let seasonYr = Number(ctx.season)
  if (!Number.isFinite(seasonYr) || seasonYr <= 0) {
    const [yStr, mStr] = dateIso.split('-')
    const y = Number(yStr)
    const m = Number(mStr)
    if (!Number.isFinite(y) || !Number.isFinite(m) || y <= 0 || m <= 0) return false
    seasonYr = m >= 7 ? y + 1 : y
  }

  return dateIso >= `${seasonYr - 1}-12-27` && dateIso <= `${seasonYr}-01-08`
}

export function useTcsKoPairings(contextRef: Ref<TcsKoContext | null>) {
  const auth = useAuth()

  const loading = ref(false)
  const response = ref<TcsKoPairingsResponse | null>(null)
  let requestSeq = 0
  let lastLoadedKey = ''

  const effectiveContextKey = computed(() => {
    const ctx = contextRef.value
    if (!auth.isAuthenticated.value || !isTcsKoCandidate(ctx)) return ''
    const place = String(ctx?.place || '').trim().toLowerCase()
    const date = String(ctx?.date || '').trim().slice(0, 10)
    const season = String(ctx?.season || '').trim()
    const eventId = String(ctx?.eventId || '').trim()
    if (!place && !eventId) return ''
    return `${eventId}|${place}|${date}|${season}`
  })

  const loadPairings = async (ctx: TcsKoContext, key: string) => {
    const seq = ++requestSeq
    loading.value = true
    try {
      const params = new URLSearchParams()
      if (ctx.place) params.set('place', String(ctx.place).trim())
      if (ctx.date) params.set('date', String(ctx.date).trim().slice(0, 10))
      if (ctx.season != null && String(ctx.season).trim()) {
        params.set('season', String(ctx.season).trim())
      }
      if (ctx.eventId) params.set('event_id', String(ctx.eventId).trim())

      const data = await api.get<TcsKoPairingsResponse>(
        `/stats/tcs-ko-pairings?${params.toString()}`,
        { cacheTtlMs: 60000 },
      )
      if (seq !== requestSeq) return
      lastLoadedKey = key
      response.value = data
    } catch {
      if (seq !== requestSeq) return
      lastLoadedKey = key
      response.value = null
    } finally {
      if (seq === requestSeq) {
        loading.value = false
      }
    }
  }

  watch(
    effectiveContextKey,
    (key) => {
      if (!key) {
        requestSeq++
        lastLoadedKey = ''
        response.value = null
        loading.value = false
        return
      }
      if (key === lastLoadedKey && response.value) return
      const ctx = contextRef.value
      if (ctx) {
        loadPairings(ctx, key)
      }
    },
    { immediate: true },
  )

  const activePairs = computed<TcsKoPair[]>(() => {
    const resp = response.value
    if (!resp?.ready || !Array.isArray(resp.pairs) || resp.pairs.length === 0) {
      return []
    }
    const ctxDate = String(contextRef.value?.date || '').trim().slice(0, 10)
    const quaDate = String(resp.qua_date || '').trim().slice(0, 10)
    if (ctxDate && quaDate && ctxDate < quaDate) {
      return []
    }
    return resp.pairs
  })

  const hasKoPairs = computed(() => activePairs.value.length > 0)

  const lookupIndexes = computed(() => {
    const byFis = new Map<string, TcsKoPairLookup>()
    const byName = new Map<string, TcsKoPairLookup>()
    const bySortedName = new Map<string, TcsKoPairLookup>()

    for (const pair of activePairs.value) {
      const sides: Array<{
        self: TcsKoJumper
        opponent: TcsKoJumper
        role: 'challenger' | 'favorite'
      }> = [
        { self: pair.challenger, opponent: pair.favorite, role: 'challenger' },
        { self: pair.favorite, opponent: pair.challenger, role: 'favorite' },
      ]

      for (const side of sides) {
        const entry: TcsKoPairLookup = {
          pair,
          pairNumber: pair.pair_no,
          self: side.self,
          opponent: side.opponent,
          selfRole: side.role,
        }

        const fc = normalizeFisCode(side.self.fis_code)
        if (fc && !byFis.has(fc)) {
          byFis.set(fc, entry)
        }

        const norm = normalizeKoName(side.self.name)
        if (norm) {
          if (!byName.has(norm)) byName.set(norm, entry)
          const sorted = sortedTokensKoName(norm)
          if (sorted && !bySortedName.has(sorted)) {
            bySortedName.set(sorted, entry)
          }
        }
      }
    }

    return { byFis, byName, bySortedName }
  })

  const findPairForAthlete = (athlete?: KoAthleteIdentity | null): TcsKoPairLookup | null => {
    if (!athlete || activePairs.value.length === 0) return null
    const { byFis, byName, bySortedName } = lookupIndexes.value

    const fc = normalizeFisCode(athlete.fis_code)
    if (fc) {
      const hit = byFis.get(fc)
      if (hit) return hit
    }

    const norm = normalizeKoName(athlete.name)
    if (norm) {
      const direct = byName.get(norm)
      if (direct) return direct
      const sorted = sortedTokensKoName(norm)
      if (sorted) {
        const sortedHit = bySortedName.get(sorted)
        if (sortedHit) return sortedHit
      }
    }

    return null
  }

  return {
    loading,
    response,
    pairs: activePairs,
    hasKoPairs,
    findPairForAthlete,
  }
}
