import type { SquadHistoryPoint } from '@/components/squad/SquadHistoryChart.vue'
import type { EsmStatusResponse } from '@/composables/useAthletePackages'

export const SQUAD_CACHE_TTL_MS = 5 * 60 * 1000 // 5 minut
const STORAGE_PREFIX = 'fantaski_squad_cache_v1:'
const LAST_SOURCE_PREFIX = 'fantaski_squad_cache_last_v1:'

export interface SquadCacheSnapshot {
  userId: string
  squadSource: string
  savedAt: number
  dataVersion: string | null
  esmStatus: EsmStatusResponse | null
  catalogList: any[]
  weekendSummary: any | null
  nextComp: any
  upcomingCalendar: any[]
  seasonWeekends: any[]
  historyPoints: SquadHistoryPoint[]
  athleteHillStats: Record<
    string,
    Record<string, { starts: number; avgPoints: number | null; bestRank: number | null }>
  >
}

// Singleton modułowy w pamięci RAM (natychmiastowy odczyt bez JSON.parse)
const ramCache = new Map<string, SquadCacheSnapshot>()
const lastSourceByUser = new Map<string, string>()

const buildKey = (userId: string, squadSource: string): string =>
  `${STORAGE_PREFIX}${userId}:${squadSource}`

const buildLastSourceKey = (userId: string): string => `${LAST_SOURCE_PREFIX}${userId}`

const getSessionStorage = (): Storage | null => {
  if (typeof window === 'undefined') return null
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

const isValidSnapshot = (value: unknown): value is SquadCacheSnapshot => {
  if (!value || typeof value !== 'object') return false
  const s = value as Record<string, unknown>
  return (
    typeof s.userId === 'string' &&
    typeof s.squadSource === 'string' &&
    typeof s.savedAt === 'number' &&
    Number.isFinite(s.savedAt) &&
    Array.isArray(s.catalogList) &&
    Array.isArray(s.upcomingCalendar) &&
    Array.isArray(s.seasonWeekends) &&
    Array.isArray(s.historyPoints) &&
    typeof s.athleteHillStats === 'object' &&
    s.athleteHillStats !== null
  )
}

export const getLastCachedSquadSource = (userId?: string | null): string | null => {
  const uid = String(userId || '').trim()
  if (!uid) return null

  const inRam = lastSourceByUser.get(uid)
  if (inRam) return inRam

  const storage = getSessionStorage()
  if (!storage) return null
  try {
    const raw = storage.getItem(buildLastSourceKey(uid))
    if (raw) {
      lastSourceByUser.set(uid, raw)
      return raw
    }
  } catch {
    // ignore private mode / quota errors
  }
  return null
}

export const readSquadCache = (
  userId?: string | null,
  squadSource?: string | null,
): SquadCacheSnapshot | null => {
  const uid = String(userId || '').trim()
  if (!uid) return null

  const resolvedSource = String(squadSource || '').trim() || getLastCachedSquadSource(uid) || 'esm'
  const key = buildKey(uid, resolvedSource)

  const inRam = ramCache.get(key)
  if (inRam) return inRam

  const storage = getSessionStorage()
  if (!storage) return null
  try {
    const raw = storage.getItem(key)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!isValidSnapshot(parsed) || parsed.userId !== uid) {
      storage.removeItem(key)
      return null
    }
    ramCache.set(key, parsed)
    lastSourceByUser.set(uid, parsed.squadSource)
    return parsed
  } catch {
    return null
  }
}

export const writeSquadCache = (
  userId: string | null | undefined,
  squadSource: string,
  payload: Omit<SquadCacheSnapshot, 'userId' | 'squadSource' | 'savedAt'>,
): void => {
  const uid = String(userId || '').trim()
  const src = String(squadSource || '').trim() || 'esm'
  if (!uid) return

  const snapshot: SquadCacheSnapshot = {
    ...payload,
    userId: uid,
    squadSource: src,
    savedAt: Date.now(),
  }

  const key = buildKey(uid, src)
  ramCache.set(key, snapshot)
  lastSourceByUser.set(uid, src)

  const storage = getSessionStorage()
  if (!storage) return
  try {
    storage.setItem(key, JSON.stringify(snapshot))
    storage.setItem(buildLastSourceKey(uid), src)
  } catch {
    // ignore private mode / quota exceeded
  }
}

export const clearSquadCache = (userId?: string | null, squadSource?: string | null): void => {
  const uid = String(userId || '').trim()
  const src = String(squadSource || '').trim()

  if (!uid) {
    ramCache.clear()
    lastSourceByUser.clear()
  } else if (src) {
    ramCache.delete(buildKey(uid, src))
    if (lastSourceByUser.get(uid) === src) {
      lastSourceByUser.delete(uid)
    }
  } else {
    const userPrefix = `${STORAGE_PREFIX}${uid}:`
    for (const key of Array.from(ramCache.keys())) {
      if (key.startsWith(userPrefix)) ramCache.delete(key)
    }
    lastSourceByUser.delete(uid)
  }

  const storage = getSessionStorage()
  if (!storage) return
  try {
    if (!uid) {
      const toRemove: string[] = []
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i)
        if (k && (k.startsWith(STORAGE_PREFIX) || k.startsWith(LAST_SOURCE_PREFIX))) {
          toRemove.push(k)
        }
      }
      for (const k of toRemove) storage.removeItem(k)
    } else if (src) {
      storage.removeItem(buildKey(uid, src))
      if (storage.getItem(buildLastSourceKey(uid)) === src) {
        storage.removeItem(buildLastSourceKey(uid))
      }
    } else {
      const userPrefix = `${STORAGE_PREFIX}${uid}:`
      const toRemove: string[] = []
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i)
        if (k && (k.startsWith(userPrefix) || k === buildLastSourceKey(uid))) {
          toRemove.push(k)
        }
      }
      for (const k of toRemove) storage.removeItem(k)
    }
  } catch {
    // ignore storage errors
  }
}

export const isSquadCacheFresh = (
  snapshot: SquadCacheSnapshot | null | undefined,
  remoteDataVersion: string | null | undefined,
  nowMs: number = Date.now(),
): boolean => {
  if (!snapshot) return false
  if (nowMs - snapshot.savedAt >= SQUAD_CACHE_TTL_MS) return false
  const localVer = String(snapshot.dataVersion || '').trim()
  const remoteVer = String(remoteDataVersion || '').trim()
  return Boolean(localVer && remoteVer && localVer === remoteVer)
}
