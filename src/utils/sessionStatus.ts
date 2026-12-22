export type NormalizedResultsStatus = 'PENDING' | 'PROVISIONAL' | 'OFFICIAL' | 'CANCELLED'

export interface SessionStatusSource {
  is_cancelled?: boolean
  has_results?: boolean
  awaiting_results?: boolean
  results_status?: string | null
  last_checked?: string | null
  results_verified_at?: string | null
  results_first_seen_at?: string | null
  results_data?: {
    is_cancelled?: boolean
    results?: unknown[]
  } | null
}

/**
 * Normalizes session results status with full backward compatibility:
 * legacy sessions without `results_status` that already contain results
 * are treated as `OFFICIAL`.
 */
export function resolveResultsStatus(s?: SessionStatusSource | null): NormalizedResultsStatus {
  if (!s) return 'PENDING'
  if (s.is_cancelled || s.results_data?.is_cancelled) return 'CANCELLED'

  const raw = String(s.results_status || '').trim().toUpperCase()
  if (raw === 'CANCELLED') return 'CANCELLED'
  if (raw === 'PROVISIONAL') return 'PROVISIONAL'
  if (raw === 'OFFICIAL') return 'OFFICIAL'
  if (raw === 'PENDING') return 'PENDING'

  const hasResults =
    Boolean(s.has_results) ||
    (Array.isArray(s.results_data?.results) && s.results_data!.results!.length > 0)

  return hasResults ? 'OFFICIAL' : 'PENDING'
}

export function getLastCheckedRaw(s?: SessionStatusSource | null): string | null {
  if (!s) return null
  return s.results_verified_at || s.last_checked || s.results_first_seen_at || null
}

export function formatSessionTimestamp(raw: string | null | undefined, bcp47Locale: string): string {
  if (!raw) return ''
  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) return ''
  try {
    return new Intl.DateTimeFormat(bcp47Locale || 'pl-PL', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(parsed)
  } catch {
    return parsed.toISOString().slice(0, 16).replace('T', ' ')
  }
}
