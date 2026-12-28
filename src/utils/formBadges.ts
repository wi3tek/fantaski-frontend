import type { FormStripItem } from '@/components/FormStrip.vue'

export interface RecentFormEntry {
  rank: number | string | null
  date?: string
  place?: string
}

export interface DisciplineCardEvent {
  date?: string
  place?: string
  session_type?: string
  category_code?: string
  status?: string
}

export interface DisciplineCardInfo {
  card: 'yellow' | 'red'
  dsq_count: number
  nps_count: number
  events?: DisciplineCardEvent[]
}

export function buildFormStripItems(
  recentForm?: RecentFormEntry[] | null,
  recentRanks?: (number | string | null)[] | null,
  max = 5,
): FormStripItem[] {
  if (Array.isArray(recentForm) && recentForm.length > 0) {
    return recentForm.slice(-max).map((entry) => ({
      rank: entry.rank,
      date: entry.date,
      label: entry.place,
    }))
  }
  if (Array.isArray(recentRanks) && recentRanks.length > 0) {
    return recentRanks.slice(-max).map((rank) => ({ rank }))
  }
  return []
}

function parsePositiveRank(rank: number | string | null | undefined): number | null {
  if (rank === null || rank === undefined || rank === '') return null
  if (typeof rank === 'number') return Number.isFinite(rank) && rank > 0 ? rank : null
  const text = String(rank).trim().replace(/\.$/, '')
  if (/^\d+$/.test(text)) {
    const parsed = Number.parseInt(text, 10)
    return parsed > 0 ? parsed : null
  }
  return null
}

/**
 * Reguła badge'a "W formie": co najmniej 3 miejsca w Top 10 w ostatnich 5 konkursach.
 */
export function isHotForm(recentRanks?: (number | string | null)[] | null): boolean {
  if (!Array.isArray(recentRanks) || recentRanks.length === 0) return false
  const last5 = recentRanks.slice(-5)
  let top10Count = 0
  for (const r of last5) {
    const num = parsePositiveRank(r)
    if (num !== null && num <= 10) top10Count++
  }
  return top10Count >= 3
}
