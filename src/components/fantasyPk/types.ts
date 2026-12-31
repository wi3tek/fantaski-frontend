import type { RecentFormEntry } from '@/utils/formBadges'

export type PkBonusKey = 'FULL_SQUAD' | 'CAPTAIN' | 'WILDCARD'

export interface PkConfig {
  enabled: boolean
  beta?: boolean
  season?: string
  competition_mode?: string
  budget_start?: number
  price_min?: number
  price_max?: number
  price_step?: number
  squad_size?: number
  starters_count?: number
  bench_count?: number
  max_per_country?: number
  available_max_per_country?: number[]
  transfer_policy?: '1_bank_2' | '2_no_bank' | '2_bank_3' | string
  free_transfers_per_gw?: number
  max_banked_transfers?: number
  bank_enabled?: boolean
  transfer_penalty_pts?: number
  available_transfer_policies?: string[]
  deadline_basis?: 'COMPETITION' | 'QUA' | string
  deadline_offset_minutes?: number
  available_deadline_bases?: string[]
  available_deadline_offsets?: number[]
  max_private_leagues?: number
  bonus_limits?: Record<PkBonusKey, number>
}

export interface PkGameweek {
  id: string
  season: string
  event_id: string
  place: string
  country: string
  start_date: string
  deadline_utc: string | null
  deadline_basis_applied?: string | null
  deadline_offset_minutes?: number | null
  status: 'UPCOMING' | 'LOCKED' | 'SCORED' | string
  session_ids: string[]
  processed_at: string | null
  my_points?: number
}

export interface PkRecentPriceHistoryEntry {
  event_place?: string | null
  date?: string | null
  price: number
  delta: number
  actual_pts?: number | null
  source: string
}

export interface PkMarketAthlete {
  fis_code: number
  full_name: string
  country_code: string
  price: number
  previous_price: number
  price_delta: number
  price_updated_at?: string | null
  wc_bonus_flag?: boolean
  last_coc_points_avg?: number
  coc_pts_current?: number
  coc_pts_prev?: number
  coc_pts_prev2?: number
  recent_ranks?: (number | string | null)[]
  recent_form?: RecentFormEntry[]
  recent_ranks_wc?: (number | string | null)[]
  recent_form_wc?: RecentFormEntry[]
  recent_ranks_fc?: (number | string | null)[]
  recent_form_fc?: RecentFormEntry[]
  recent_price_history?: PkRecentPriceHistoryEntry[]
  on_start_list?: boolean
  ownership_pct?: number
  last_gw_pts?: number | null
}

export interface PkUpcomingFixture {
  id: string
  place: string
  country: string
  start_date: string
  deadline_utc: string | null
}

export interface PkLastGwMeta {
  id: string
  place: string
  country: string
  start_date: string
}

export interface PkStartListMeta {
  found: boolean
  source_label: string
  count: number
  gameweek_id?: string | null
}

export interface PkTransferMarketResponse {
  season_current?: string
  season_prev?: string
  season_prev2?: string
  total_clubs?: number
  last_gw_meta?: PkLastGwMeta | null
  upcoming_fixtures?: PkUpcomingFixture[]
  start_list: PkStartListMeta
  athletes: PkMarketAthlete[]
}

export interface PkClubAutoSub {
  in_fis: number
  out_fis: number
  pts: number
}

export interface PkHistoryEntry {
  gameweek_id: string
  raw_starters_pts: number
  auto_subs: PkClubAutoSub[]
  captain_bonus_pts?: number
  bench_pts_counted?: number
  gross_pts?: number
  transfer_penalty?: number
  extra_transfers?: number
  bonus_applied: PkBonusKey | null
  final_pts: number
  scored_at: string | null
}

export interface PkClub {
  id: string
  user_id: string
  name: string
  starters: number[]
  bench: number[]
  starters_details: PkMarketAthlete[]
  bench_details: PkMarketAthlete[]
  captain_fis_code: number | null
  active_bonus: PkBonusKey | null
  bonuses_used: Record<PkBonusKey, number>
  bonuses_remaining: Record<PkBonusKey, number>
  free_transfers_available: number
  free_transfers_budget_this_gw?: number
  pending_transfer_penalty?: number
  pending_extra_transfers?: number
  unlimited_transfers: boolean
  transfers_used_this_gw: number
  gw_start_squad: number[]
  bank_balance: number
  squad_value: number
  total_budget: number
  total_points: number
  best_gameweek_points: number
  effective_from_gameweek?: string | null
  created_at: string | null
  updated_at: string | null
}

export interface PkMyClubResponse {
  has_club: boolean
  club: PkClub | null
  history?: PkHistoryEntry[]
  is_locked: boolean
  can_create_club?: boolean
  can_edit_club?: boolean
  prices_pending_for_locked_gw?: boolean
  transfer_policy?: string
  free_transfers_per_gw?: number
  max_banked_transfers?: number
  bank_enabled?: boolean
  transfer_penalty_pts?: number
  deadline_basis?: 'COMPETITION' | 'QUA' | string
  deadline_offset_minutes?: number
  max_per_country?: number
  lock_reason: string
  next_gameweek: PkGameweek | null
  active_locked_gameweek: PkGameweek | null
  start_list?: PkStartListMeta
  bonus_limits: Record<PkBonusKey, number>
}

export interface PkStandingItem {
  rank: number
  club_id: string
  user_id: string
  club_name: string
  owner_name: string
  total_points: number
  best_gameweek_points: number
  created_at: string | null
}

export interface PkStandingsResponse {
  total_clubs: number
  items: PkStandingItem[]
  my_standing: {
    rank: number
    club_id: string
    club_name: string
    total_points: number
    best_gameweek_points: number
  } | null
}

export interface PkLeagueMember {
  rank: number
  user_id: string
  owner_name: string
  club_id: string
  club_name: string
  total_points: number
  best_gameweek_points: number
  has_played_gameweek?: boolean
  effective_from_gameweek?: string | null
  joined_at: string | null
}

export interface PkLeague {
  id: string
  name: string
  invite_code: string
  creator_id: string
  members_count: number
  members: PkLeagueMember[]
  created_at: string | null
}

export interface PkLeaguesResponse {
  created_count: number
  max_created_leagues: number
  leagues: PkLeague[]
}

export interface PkSnapshotAthlete {
  fis_code: number
  full_name: string
  country_code: string
  price: number
  gw_points?: number
}

export interface PkSnapshotGameweekOption {
  id: string
  place: string
  country: string
  start_date: string
  status: string
}

export interface PkClubSnapshotResponse {
  club_id: string
  club_name: string
  owner_name: string
  total_points: number
  best_gameweek_points: number
  available_gameweeks: PkSnapshotGameweekOption[]
  starts_from_gameweek?: PkGameweek | null
  has_snapshot: boolean
  reason: 'no_locked_gameweek' | 'club_joined_after_deadline' | string | null
  gameweek: PkGameweek | null
  snapshot: {
    starters: PkSnapshotAthlete[]
    bench: PkSnapshotAthlete[]
    captain_fis_code: number | null
    active_bonus: PkBonusKey | null
    transfer_penalty?: number
    extra_transfers?: number
    locked_at: string | null
  } | null
  score: {
    raw_starters_pts: number
    auto_subs: PkClubAutoSub[]
    captain_bonus_pts?: number
    bench_pts_counted?: number
    gross_pts?: number
    transfer_penalty?: number
    extra_transfers?: number
    bonus_applied: PkBonusKey | null
    final_pts: number
    scored_at: string | null
  } | null
  gw_stats?: {
    clubs_count: number
    avg_pts: number | null
    max_pts: number | null
  } | null
}

export interface CountrySuitTheme {
  suit: string
  stripe1: string
  stripe2: string
}

export const PK_POINTS_TABLE: number[] = [
  100, 80, 60, 50, 45, 40, 36, 32, 29, 26,
  24, 22, 20, 18, 16, 15, 14, 13, 12, 11,
  10, 9, 8, 7, 6, 5, 4, 3, 2, 1,
]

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
  SWE: { suit: '#1d4ed8', stripe1: '#facc15', stripe2: '#38bdf8' },
  KOR: { suit: '#1e293b', stripe1: '#ef4444', stripe2: '#3b82f6' },
  CHN: { suit: '#991b1b', stripe1: '#facc15', stripe2: '#ef4444' },
}

const DEFAULT_SUIT_THEME: CountrySuitTheme = {
  suit: '#0369a1',
  stripe1: '#38bdf8',
  stripe2: '#e2e8f0',
}

export function getSuitTheme(countryCode?: string | null): CountrySuitTheme {
  const code = String(countryCode || '').trim().toUpperCase()
  return COUNTRY_SUIT_THEMES[code] || DEFAULT_SUIT_THEME
}

export function roundPkMoney(val: number): number {
  return Math.round((Number(val) + Number.EPSILON) * 10) / 10
}

export function fmtPkPrice(val: number | null | undefined): string {
  if (val == null || !Number.isFinite(Number(val))) return '–'
  return roundPkMoney(Number(val)).toFixed(1)
}

export function fmtPkDelta(delta: number | null | undefined): string {
  const d = roundPkMoney(Number(delta || 0))
  if (d === 0) return '0.0'
  return d > 0 ? `+${d.toFixed(1)}` : d.toFixed(1)
}

function toTitleWord(word: string): string {
  return word
    .split('-')
    .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : ''))
    .join('-')
}

export function formatShortSurname(fullName: string): string {
  const tokens = String(fullName || '').trim().split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return ''
  if (tokens.length === 1) return toTitleWord(tokens[0] || '')
  const upperTokens = tokens.filter(
    (tok) => tok.length >= 2 && tok === tok.toUpperCase() && /[A-ZĄĆĘŁŃÓŚŹŻ]/.test(tok),
  )
  const hasLowerToken = tokens.some((tok) => tok !== tok.toUpperCase())
  if (upperTokens.length > 0 && hasLowerToken) {
    return upperTokens.map(toTitleWord).join(' ')
  }
  return toTitleWord(tokens[tokens.length - 1] || '')
}

export function getPlayerInitials(fullName: string): string {
  const tokens = String(fullName || '').trim().split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return '?'
  if (tokens.length === 1) return (tokens[0] || '').slice(0, 2).toUpperCase()
  return `${tokens[0]?.[0] || ''}${tokens[tokens.length - 1]?.[0] || ''}`.toUpperCase()
}
