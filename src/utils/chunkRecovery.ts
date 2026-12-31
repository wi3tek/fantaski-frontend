const CHUNK_RELOAD_STORAGE_KEY = 'fantaski_chunk_reload_at'
const CHUNK_RELOAD_COOLDOWN_MS = 15000

const CHUNK_ERROR_MARKERS = [
  'failed to fetch dynamically imported module',
  'importing a module script failed',
  'error loading dynamically imported module',
  'unable to preload css',
  'chunkloaderror',
  'loading chunk',
]

export function isChunkLoadError(error: unknown): boolean {
  const msg =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : String(error || '')
  const low = msg.toLowerCase()
  return CHUNK_ERROR_MARKERS.some((marker) => low.includes(marker))
}

/**
 * Po nowym deployu starsza otwarta karta może próbować pobrać nieistniejący już hash chunka JS/CSS.
 * Wykonuje maksymalnie jedno automatyczne przeładowanie w oknie 15 s (ochrona przed pętlą offline).
 */
export function recoverFromChunkError(targetPath?: string): boolean {
  if (typeof window === 'undefined') return false
  try {
    const now = Date.now()
    const lastRaw = window.sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY)
    const lastTs = lastRaw ? Number(lastRaw) : 0
    if (Number.isFinite(lastTs) && lastTs > 0 && now - lastTs < CHUNK_RELOAD_COOLDOWN_MS) {
      return false
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now))

    const nextUrl =
      targetPath && targetPath.startsWith('/')
        ? new URL(targetPath, window.location.origin).toString()
        : window.location.href
    window.location.assign(nextUrl)
    return true
  } catch {
    return false
  }
}
